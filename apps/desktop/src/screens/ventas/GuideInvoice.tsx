// Guía de despacho (D-GUIA-01): cuando el cliente recibe, «Emitir factura de la guía» crea la
// factura con los datos de la guía, la referencia a la guía (52) y la orden de compra si la hay.
// La factura cobra pero no vuelve a descontar stock: salió con la guía.
import { useCallback, useEffect, useState } from "react";
import { CreditCard, FileText, HandCoins, Receipt } from "lucide-react";
import { errorMessage, useBackend, type GuideStatus, type SaleDetail } from "../../data";
import { addDays, formatDate, formatMoney, todayIso } from "../../lib/format";
import { navigate } from "../../lib/router";
import { Button, Field, Notice, Segmented, Select } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { AccountSelect } from "../dinero/common";
import { PAYMENT_METHODS } from "../../data/catalogs";

/** Kinds de traslado que son venta y se facturan. */
const INVOICEABLE = [1, 2, 9];

export function GuideActions({ sale }: { sale: SaleDetail }) {
  const backend = useBackend();
  const [st, setSt] = useState<GuideStatus | null>(null);
  const [open, setOpen] = useState(false);
  const isGuide = sale.terms?.document === "guia";
  const load = useCallback(() => {
    if (isGuide) backend.guideStatus(sale.uid).then(setSt).catch(() => setSt(null));
  }, [backend, sale.uid, isGuide]);
  useEffect(load, [load]);
  const effected = sale.commercial_state === "efectuada" || sale.commercial_state === "cerrada";
  if (!isGuide || !st || !effected) return null;
  if (st.invoice_uid) {
    return <Button variant="secondary" icon={FileText} onClick={() => navigate(`/ventas/${st.invoice_uid}`)}>Ver factura {st.invoice_number}</Button>;
  }
  if (!INVOICEABLE.includes(st.transfer_kind ?? 1)) return null;
  return (
    <>
      <Button icon={Receipt} onClick={() => setOpen(true)} disabled={!st.folio} title={st.folio ? undefined : "Primero emite la guía en el SII"}>
        Emitir factura de la guía
      </Button>
      {open && st.folio && <GuideInvoiceDialog sale={sale} folio={st.folio} folioDate={st.folio_date} onClose={() => setOpen(false)} />}
    </>
  );
}

function GuideInvoiceDialog({ sale, folio, folioDate, onClose }: { sale: SaleDetail; folio: number; folioDate: string | null; onClose: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const oc = sale.terms?.references.find((r) => r.kind === "801");
  const [poFolio, setPoFolio] = useState(oc?.folio ?? "");
  const [poDate, setPoDate] = useState(oc?.date ?? "");
  const [mode, setMode] = useState<"contado" | "credito">("credito");
  const [method, setMethod] = useState("Transferencia");
  const [account, setAccount] = useState("");
  const [due, setDue] = useState(addDays(todayIso(), 30));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function go() {
    setBusy(true); setErr(null);
    try {
      const f = await backend.invoiceFromGuide(sale.uid, {
        po_folio: poFolio.trim() || null, po_date: poDate || null, mode, method,
        due_date: mode === "credito" ? due : null, account_uid: mode === "contado" && account ? account : null,
      });
      toast("success", `Factura ${f.number} creada con los datos de la guía. Revísala y pulsa «Emitir en el SII».`);
      onClose();
      navigate(`/ventas/${f.uid}`);
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <Dialog open onClose={onClose} title="Emitir factura de la guía"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={Receipt} onClick={go} disabled={busy}>{busy ? "Creando…" : "Crear factura"}</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          La factura toma el cliente, el receptor, las líneas y las series de la guía <b>N° {folio}</b>{folioDate ? ` del ${formatDate(folioDate)}` : ""}, y la cita como referencia.
          No vuelve a descontar stock: salió con la guía. Queda lista para «Emitir en el SII».
        </p>
        <div className="rounded-lg bg-surface-2 px-4 py-3 text-sm">
          <div className="flex justify-between"><span className="text-muted">{sale.number} · {sale.customer_name}</span><span className="num font-semibold text-ink">{formatMoney(sale.total_minor)}</span></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Orden de compra" optional value={poFolio} onChange={(e) => setPoFolio(e.target.value)} placeholder="Ej. 22.112" />
          <Field label="Fecha de la OC" optional type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} />
        </div>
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
          <Field label="Fecha en que te pagará" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        )}
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}
