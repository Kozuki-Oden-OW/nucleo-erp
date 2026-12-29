// El dinero de una venta anulada (D-SALDO-01): qué pasa con lo cobrado, y los saldos de clientes que
// quedan por devolver o a favor.
import { useEffect, useState } from "react";
import { ArrowLeftRight, HandCoins, Undo2, Wallet } from "lucide-react";
import { useBackend, errorMessage, type CustomerBalance, type MoneyFate, type SaleSummary, type VoidMoney } from "../../data";
import { formatDate, formatMoney, todayIso } from "../../lib/format";
import { navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Badge, Button, EmptyState, Field, Notice, Select, cx } from "../../ui/kit";
import { MoneyField } from "../../ui/doc";
import { Dialog, useToast } from "../../ui/overlay";
import { AccountSelect } from "../dinero/common";

const FATES: { value: MoneyFate; label: string; hint: string }[] = [
  { value: "otra_venta", label: "Paga otra venta", hint: "La que reemplaza a esta, por ejemplo. Lo que sobre queda a favor del cliente." },
  { value: "a_favor", label: "Queda a favor del cliente", hint: "Sigue en tu cuenta y lo descuentas de su próxima compra." },
  { value: "devolver", label: "Se lo voy a devolver", hint: "Queda en la lista de dinero por devolver hasta que anotes la devolución." },
  { value: "anular", label: "Ese dinero nunca llegó", hint: "El cobro se anotó por error: se anula junto con la venta." },
];

/** Ventas por cobrar para elegir cuál paga el dinero: primero las del mismo cliente. */
function useOpenSales(customer: string, except: string, enabled: boolean): SaleSummary[] {
  const backend = useBackend();
  const [list, setList] = useState<SaleSummary[]>([]);
  useEffect(() => {
    if (!enabled) return;
    backend.listSales({ view: "por_cobrar" }).then((l) => {
      const open = l.filter((s) => s.uid !== except && s.commercial_state === "efectuada" && !s.guide && !s.billed_by);
      setList([...open.filter((s) => s.customer_name === customer), ...open.filter((s) => s.customer_name !== customer)]);
    }).catch(() => setList([]));
  }, [backend, customer, except, enabled]);
  return list;
}
const saleOption = (s: SaleSummary) => ({ value: s.uid, label: `${s.number} · ${s.customer_name} · debe ${formatMoney(s.total_minor - s.paid_minor)}` });

/** Pregunta qué pasa con lo cobrado. `value` queda en `null` mientras falte decidir. */
export function MoneyFatePicker({ customer, saleUid, amount, fates = ["otra_venta", "a_favor", "devolver", "anular"], onChange }: {
  customer: string; saleUid: string; amount: number; fates?: MoneyFate[]; onChange: (m: VoidMoney | null) => void;
}) {
  const [fate, setFate] = useState<MoneyFate | null>(null);
  const [to, setTo] = useState("");
  const sales = useOpenSales(customer, saleUid, fates.includes("otra_venta"));
  const pick = (f: MoneyFate, dest: string) => { setFate(f); setTo(dest); onChange(f === "otra_venta" ? (dest ? { fate: f, to_sale_uid: dest } : null) : { fate: f }); };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-[13px] font-medium text-ink">El cliente ya pagó {formatMoney(amount)}. ¿Qué pasa con ese dinero?</legend>
      <div role="radiogroup" aria-label="Qué pasa con el dinero cobrado" className="flex flex-col gap-1.5">
        {FATES.filter((f) => fates.includes(f.value)).map((f) => (
          <button key={f.value} type="button" role="radio" aria-checked={fate === f.value} onClick={() => pick(f.value, to)}
            className={cx("rounded-lg border px-3 py-2 text-left transition-colors", fate === f.value ? "border-accent bg-accent-soft" : "border-line hover:border-accent/50")}>
            <span className="block text-sm font-medium text-ink">{f.label}</span>
            <span className="block text-xs text-muted">{f.hint}</span>
          </button>
        ))}
      </div>
      {fate === "otra_venta" && (sales.length
        ? <Select label="Venta que paga" value={to} onChange={(e) => pick("otra_venta", e.target.value)} options={[{ value: "", label: "Elige una venta por cobrar…" }, ...sales.map(saleOption)]} />
        : <p className="text-xs text-muted">No hay ventas por cobrar. Déjalo a favor del cliente y aplícalo cuando registres la otra venta.</p>)}
    </fieldset>
  );
}

/** Decidir el dinero de una venta que ya está anulada. */
export function SettleMoneyDialog({ sale, amount, canVoid, onClose, onDone }: { sale: SaleSummary; amount: number; canVoid: boolean; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [money, setMoney] = useState<VoidMoney | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!money) return;
    setBusy(true); setErr(null);
    try { await backend.settleVoidMoney(sale.uid, money); toast("success", "Quedó anotado qué pasa con ese dinero."); onDone(); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} size="sm" title={`Dinero de ${sale.number}`} footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={go} disabled={busy || !money}>Guardar</Button></>}>
      <div className="flex flex-col gap-4">
        <MoneyFatePicker customer={sale.customer_name} saleUid={sale.uid} amount={amount} fates={canVoid ? undefined : ["otra_venta", "a_favor", "devolver"]} onChange={setMoney} />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}

/** Dinero de clientes por devolver o a favor: aplicarlo a una venta o anotar que se devolvió. */
export function CustomerBalancesDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const { can } = useSession();
  const [rows, setRows] = useState<CustomerBalance[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [act, setAct] = useState<{ b: CustomerBalance; kind: "apply" | "refund" } | null>(null);
  const load = () => backend.customerBalances(null, false).then(setRows).catch((e) => setErr(errorMessage(e)));
  useEffect(() => { if (open) void load(); }, [backend, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => { setAct(null); void load(); onDone(); };
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="Saldos de clientes" footer={<Button variant="ghost" onClick={onClose}>Cerrar</Button>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Dinero que un cliente ya pagó y que hoy no paga ninguna venta, porque la suya se anuló o una nota de crédito la rebajó. Sigue en tu cuenta hasta que lo uses o lo devuelvas.</p>
        {err && <Notice tone="danger">{err}</Notice>}
        {rows && !rows.length && <EmptyState icon={Wallet} title="No hay saldos de clientes" />}
        <ul className="divide-y divide-line">
          {(rows ?? []).map((b) => (
            <li key={b.uid} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium text-ink">{b.customer_name} · <span className="num">{formatMoney(b.left_minor)}</span>
                  <Badge tone={b.intent === "devolver" ? "warning" : "info"}>{b.intent === "devolver" ? "Por devolver" : "A favor"}</Badge></p>
                <p className="text-muted">De <button className="text-accent hover:underline" onClick={() => navigate(`/ventas/${b.sale_uid}`)}>{b.sale_number}</button> · {b.payment_number} del {formatDate(b.payment_date)} en {b.account}</p>
              </div>
              {can("cobros.registrar") && <Button size="sm" variant="secondary" icon={ArrowLeftRight} onClick={() => setAct({ b, kind: "apply" })}>Pagar una venta</Button>}
              {can("dinero.registrar") && <Button size="sm" variant="secondary" icon={Undo2} onClick={() => setAct({ b, kind: "refund" })}>Ya lo devolví</Button>}
            </li>
          ))}
        </ul>
      </div>
      {act?.kind === "apply" && <ApplyDialog b={act.b} onClose={() => setAct(null)} onDone={done} />}
      {act?.kind === "refund" && <RefundDialog b={act.b} onClose={() => setAct(null)} onDone={done} />}
    </Dialog>
  );
}

function ApplyDialog({ b, onClose, onDone }: { b: CustomerBalance; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const sales = useOpenSales(b.customer_name, b.sale_uid, true);
  const [to, setTo] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setErr(null);
    try { const s = await backend.applyCustomerBalance(b.uid, to); toast("success", `El saldo pagó ${s.number}.`); onDone(); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} size="sm" title={`Usar ${formatMoney(b.left_minor)} de ${b.customer_name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={HandCoins} onClick={go} disabled={busy || !to}>Pagar la venta</Button></>}>
      <div className="flex flex-col gap-4">
        <Select label="Venta que paga" value={to} onChange={(e) => setTo(e.target.value)} options={[{ value: "", label: sales.length ? "Elige una venta por cobrar…" : "No hay ventas por cobrar" }, ...sales.map(saleOption)]}
          hint="Se usa lo que alcance; el resto sigue como saldo." />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}

function RefundDialog({ b, onClose, onDone }: { b: CustomerBalance; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [amount, setAmount] = useState<number | null>(b.left_minor);
  const [date, setDate] = useState(todayIso());
  const [account, setAccount] = useState(b.account_uid);
  const [ref, setRef] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setErr(null);
    try { await backend.refundCustomerBalance(b.uid, { amount_minor: amount, date, method: "Transferencia", account_uid: account || null, reference: ref.trim() || null }); toast("success", "Devolución anotada: salió de la cuenta."); onDone(); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} size="sm" title={`Devolución a ${b.customer_name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={Undo2} onClick={go} disabled={busy || !amount || !date}>Anotar la devolución</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">NÚCLEO no transfiere dinero: anota aquí lo que ya devolviste para que salga de la cuenta.</p>
        <MoneyField label="Monto" value={amount} onValue={setAmount} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Fecha" type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
          <Field label="N.º de operación" optional value={ref} onChange={(e) => setRef(e.target.value)} />
        </div>
        <AccountSelect value={account} onChange={setAccount} method="Transferencia" />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}
