// Diálogos del ciclo de venta: efectuar, cobrar, documentar, corregir y anular.
import { useState } from "react";
import { BadgeCheck, Ban, CreditCard, HandCoins, PencilLine } from "lucide-react";
import { useBackend, errorMessage, type SaleDetail, type VoidMoney } from "../../data";
import { EXTERNAL_DOC_KINDS, PAYMENT_METHODS } from "../../data/catalogs";
import { methodLabel, paymentText } from "../../data/saleTerms";
import { formatDate } from "../../lib/format";
import { addDays, formatMoney, todayIso } from "../../lib/format";
import { MoneyField } from "../../ui/doc";
import { Button, Field, Notice, Segmented, Select, TextArea } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { AccountSelect } from "../dinero/common";
import { useCreditWarning } from "../clientes/credit";
import { MoneyFatePicker } from "./Balances";

type Done = (s: SaleDetail) => void;

export function EffectDialog({ sale, open, onClose, onDone }: { sale: SaleDetail; open: boolean; onClose: () => void; onDone: Done }) {
  const backend = useBackend();
  const toast = useToast();
  // Lo que se anotó en la forma de pago del documento llega ya elegido.
  const t = sale.terms;
  const [mode, setMode] = useState<"contado" | "credito">(t?.payment === "credito" ? "credito" : "contado");
  const [method, setMethod] = useState(methodLabel(t) ?? PAYMENT_METHODS[0]!);
  const [account, setAccount] = useState("");
  const [due, setDue] = useState(t?.payment === "credito" && t.due_date ? t.due_date : addDays(todayIso(), 30));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const creditWarn = useCreditWarning(sale.customer_uid, sale.total_minor, open && mode === "credito");
  const guide = t?.document === "guia";
  const kind = t?.transfer_kind ?? 1;
  const guideMovesStock = [1, 2, 3, 4, 8, 9].includes(kind);
  async function go() {
    setBusy(true); setErr(null);
    try {
      // La guía no se cobra: la forma de pago va en su factura.
      const input = guide
        ? { mode: "contado" as const, method: "Transferencia", due_date: null, account_uid: null }
        : { mode, method, due_date: mode === "credito" ? due : null, account_uid: mode === "contado" && account ? account : null };
      const s = await backend.effectSale(sale.uid, input);
      toast("success", guide
        ? `Guía ${s.number} confirmada.${guideMovesStock ? " Salió el stock." : ""} Ahora emítela en el SII.`
        : `${s.number} efectuada.${s.documentation_state === "pendiente" ? " Quedó pendiente de documentación tributaria." : ""}`);
      onDone(s); onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  if (guide) {
    return (
      <Dialog open={open} onClose={onClose} title="Confirmar guía de despacho"
        footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={BadgeCheck} onClick={go} disabled={busy}>{busy ? "Registrando…" : "Confirmar guía"}</Button></>}>
        <div className="flex flex-col gap-4">
          <div className="rounded-lg bg-surface-2 px-4 py-3 text-sm">
            <div className="flex justify-between"><span className="text-muted">{sale.number} · {sale.customer_name}</span><span className="num font-semibold text-ink">{formatMoney(sale.total_minor)}</span></div>
          </div>
          <p className="text-sm text-muted">
            {guideMovesStock
              ? "Al confirmar sale el stock de los productos (la mercadería deja la bodega). La guía no genera cobro: se cobra con su factura, que no vuelve a descontar stock."
              : "Este tipo de traslado no es una venta: no mueve stock ni genera cobro."}
            {" "}Después pulsa «Emitir en el SII» para timbrar y enviar la guía.
          </p>
          {err && <Notice tone="danger">{err}</Notice>}
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Marcar venta como efectuada"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={BadgeCheck} onClick={go} disabled={busy}>{busy ? "Registrando…" : "Confirmar venta"}</Button></>}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Al confirmar se descuenta el stock, se fijan el costo y la ganancia de cada línea y se registra el cobro o la deuda del cliente.
          Los montos ya no se podrán editar (solo anular).
        </p>
        <div className="rounded-lg bg-surface-2 px-4 py-3 text-sm">
          <div className="flex justify-between"><span className="text-muted">{sale.number} · {sale.customer_name}</span><span className="num font-semibold text-ink">{formatMoney(sale.total_minor)}</span></div>
        </div>
        {t?.payment && <p className="text-sm text-muted">Forma de pago anotada en el documento: <strong className="text-ink">{paymentText(t, formatDate)}</strong>. Puedes cambiarla aquí.</p>}
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">¿Cómo te paga?</span>
          <Segmented label="Forma de pago" value={mode} onChange={setMode} options={[{ value: "contado", label: "Al contado", icon: HandCoins }, { value: "credito", label: "A crédito", icon: CreditCard }]} />
        </div>
        {mode === "contado" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Medio de pago" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} />
            <AccountSelect value={account} onChange={setAccount} method={method} label="Entra a la cuenta" />
          </div>
        ) : (
          <Field label="Fecha en que te pagará" type="date" value={due} onChange={(e) => setDue(e.target.value)} hint="Aparecerá en “Dinero que te deben” y en el calendario de cobros." />
        )}
        {mode === "credito" && creditWarn && <Notice tone="warning">{creditWarn}</Notice>}
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}

export function PaymentDialog({ sale, open, onClose, onDone }: { sale: SaleDetail; open: boolean; onClose: () => void; onDone: Done }) {
  const backend = useBackend();
  const toast = useToast();
  const due = sale.total_minor - sale.paid_minor;
  const [amount, setAmount] = useState<number | null>(due);
  const [method, setMethod] = useState(PAYMENT_METHODS[1]!);
  const [account, setAccount] = useState("");
  const [date, setDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    if (!amount) return;
    setBusy(true); setErr(null);
    try {
      const s = await backend.registerPayment(sale.uid, amount, method, date, account || undefined);
      toast("success", amount === due ? "Pago registrado: la venta quedó pagada." : `Abono de ${formatMoney(amount)} registrado.`);
      onDone(s); onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Registrar pago" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={HandCoins} onClick={go} disabled={busy || !amount}>Registrar</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Saldo pendiente de {sale.number}: <strong className="num text-ink">{formatMoney(due)}</strong>. Puedes registrar un abono menor.</p>
        <MoneyField label="Monto recibido" value={amount} onValue={setAmount} data-autofocus />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Medio de pago" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))} />
          <Field label="Fecha" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <AccountSelect value={account} onChange={setAccount} method={method} label="Entra a la cuenta" />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}

export function DocumentDialog({ sale, open, onClose, onDone }: { sale: SaleDetail; open: boolean; onClose: () => void; onDone: Done }) {
  const backend = useBackend();
  const toast = useToast();
  // Se propone el documento que se eligió al crear la venta.
  const [kind, setKind] = useState(() => ({ factura: "Factura", boleta: "Boleta", guia: "Guía de despacho" } as Record<string, string>)[sale.terms?.document ?? ""] ?? EXTERNAL_DOC_KINDS[0]!);
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(todayIso());
  const [obs, setObs] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true); setErr(null);
    try {
      const s = await backend.markDocumented(sale.uid, { doc_kind: kind, external_number: number || undefined, issue_date: date || undefined, observation: obs || undefined });
      toast("success", `${s.number} quedó documentada.`);
      onDone(s); onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Marcar como documentada" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={BadgeCheck} onClick={go} disabled={busy}>Guardar</Button></>}>
      <div className="flex flex-col gap-4">
        <Notice tone="info">
          Anota el documento que emitiste en el sistema oficial. <strong>Todos los campos son opcionales.</strong> NÚCLEO solo guarda esta referencia:
          no emite, no envía nada y no se conecta con ningún sistema tributario.
        </Notice>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Tipo de documento" value={kind} onChange={(e) => setKind(e.target.value)} options={EXTERNAL_DOC_KINDS.map((k) => ({ value: k, label: k }))} />
          <Field label="Número o folio externo" optional value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Ej. 563" data-autofocus />
          <Field label="Fecha de emisión" optional type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <TextArea label="Observación" optional value={obs} onChange={(e) => setObs(e.target.value)} />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}

/** Anular una venta. Si su factura ya existe, lo que la deja sin efecto es una nota de crédito: con su
 *  folio, la nota queda registrada y enlazada, y si es por menos del total solo rebaja la deuda. */
export function VoidDialog({ sale, open, onClose, onDone, creditNote = false }: { sale: SaleDetail; open: boolean; onClose: () => void; onDone: Done; creditNote?: boolean }) {
  const backend = useBackend();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [ncFolio, setNcFolio] = useState("");
  const [ncDate, setNcDate] = useState(todayIso());
  const [ncTotal, setNcTotal] = useState("");
  const withNote = creditNote || sale.documentation_state === "documentada";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const effected = sale.commercial_state === "efectuada" || sale.commercial_state === "cerrada";
  const folio = Number(ncFolio.replace(/\D/g, ""));
  const noted = withNote && folio > 0;
  const total = Number(ncTotal.replace(/\D/g, "")) || sale.total_minor;
  const partial = noted && total < sale.total_minor;
  // Con cobros, hay que decir qué pasa con ese dinero antes de anular (D-SALDO-01).
  const [money, setMoney] = useState<VoidMoney | null>(null);
  const paid = sale.payments.reduce((a, p) => a + p.amount_minor, 0);
  const askMoney = effected && paid > 0 && !partial;
  async function go() {
    setBusy(true); setErr(null);
    try {
      const fate = askMoney ? money : null;
      if (noted) {
        const r = await backend.registerCreditNote({ sale_uid: sale.uid, folio, issue_date: ncDate, total_minor: total, reason: reason.trim() || null, money: fate });
        toast("info", `Nota de crédito ${folio}: ${r.changes.join("; ")}.`);
        onDone(r.sale);
      } else {
        const s = await backend.voidSale(sale.uid, reason.trim(), fate);
        toast("info", `${s.number} anulada.`);
        onDone(s);
      }
      onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title={creditNote || noted ? `Nota de crédito para ${sale.number}` : `Anular ${sale.number}`} size="sm" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button variant="danger" icon={Ban} onClick={go} disabled={busy || (askMoney && !money) || (noted ? !ncDate : creditNote || !reason.trim())}>{noted ? (partial ? "Registrar la nota" : "Registrar y anular") : "Anular venta"}</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          {partial ? `La venta sigue vigente y baja en ${formatMoney(total)}: también lo que te deben.` : <>
            {effected ? "Se devolverá el stock y la venta dejará de contar en tus números. " : ""}
            La venta no se borra: queda anulada, con su motivo, en la auditoría.
          </>}
          {withNote && !noted ? " Su factura solo queda sin efecto en el SII con una nota de crédito: anota aquí su número." : ""}
        </p>
        {withNote && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="N.º de nota de crédito" optional={!creditNote} inputMode="numeric" value={ncFolio} onChange={(e) => setNcFolio(e.target.value)} placeholder="Ej. 24" hint="El folio que le dio el SII." />
            <Field label="Fecha" type="date" value={ncDate} onChange={(e) => setNcDate(e.target.value)} />
            <Field label="Monto con IVA" optional inputMode="numeric" value={ncTotal} onChange={(e) => setNcTotal(e.target.value)} placeholder={formatMoney(sale.total_minor)} hint="Vacío si corrige la factura completa." />
          </div>
        )}
        <TextArea label="Motivo" optional={noted} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej. el cliente desistió de la compra" data-autofocus />
        {askMoney && <MoneyFatePicker customer={sale.customer_name} saleUid={sale.uid} amount={paid} onChange={setMoney} />}
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}

/** Corregir una venta confirmada que aún no se envía al SII: vuelve a borrador y abre el editor. */
export function CorrectDialog({ sale, open, onClose, onDone }: { sale: SaleDetail; open: boolean; onClose: () => void; onDone: Done }) {
  const backend = useBackend();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const contado = sale.payment_method !== "Crédito" && sale.paid_minor > 0;
  async function go() {
    setBusy(true); setErr(null);
    try {
      const s = await backend.reopenSale(sale.uid, reason.trim());
      toast("info", `${s.number} volvió a borrador: corrígela y confírmala otra vez.`);
      onDone(s); onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Corregir ${sale.number}`} size="sm" footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={PencilLine} onClick={go} disabled={busy || !reason.trim()}>{busy ? "Abriendo…" : "Volver a borrador y corregir"}</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          La venta vuelve a borrador con su mismo número para que cambies líneas, descripción, referencias o forma de pago. El stock vuelve a bodega
          {contado ? ", el cobro del contado se anula" : ""} y todo se aplica otra vez al confirmarla. Las series y los envíos siguen anotados.
        </p>
        <Notice tone="info">Si ya se timbró la factura pero no se envió al SII, esa factura se descarta y su folio se usa en la próxima. Una factura ya enviada al SII se corrige con nota de crédito.</Notice>
        <TextArea label="Qué vas a corregir" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej. formato de las series en la descripción" data-autofocus />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}
