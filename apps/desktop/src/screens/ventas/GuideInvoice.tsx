// Guía de despacho (D-GUIA-01, D-GUIA-02): cuando el cliente recibe, «Emitir factura de la guía»
// crea la factura con los datos de la guía, la referencia a la guía (52) y la orden de compra si la
// hay. La guía no es una venta: la venta es su factura. La mercadería sale del stock una sola vez:
// con la guía o, si la guía fue un traslado que no lo movió, con la factura.
import { useCallback, useEffect, useState } from "react";
import { CreditCard, FileText, HandCoins, Receipt } from "lucide-react";
import { errorMessage, useBackend, type GuideStatus, type SaleDetail } from "../../data";
import { addDays, formatDate, formatMoney, todayIso } from "../../lib/format";
import { navigate } from "../../lib/router";
import { Button, Field, Notice, Segmented, Select } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { AccountSelect } from "../dinero/common";
import { PAYMENT_METHODS } from "../../data/catalogs";

export function GuideActions({ sale }: { sale: SaleDetail }) {
  const backend = useBackend();
  const [st, setSt] = useState<GuideStatus | null>(null);
  const [open, setOpen] = useState(false);
  const effected = sale.commercial_state === "efectuada" || sale.commercial_state === "cerrada";
  const load = useCallback(() => {
    if (effected) backend.guideStatus(sale.uid).then(setSt).catch(() => setSt(null));
  }, [backend, sale.uid, effected]);
  useEffect(load, [load]);
  if (!st?.is_guide || !effected) return null;
  if (st.invoice_uid) {
    return <Button variant="secondary" icon={FileText} onClick={() => navigate(`/ventas/${st.invoice_uid}`)}>Ver factura {st.invoice_number}</Button>;
  }
  if (!st.invoiceable) return null;
  return (
    <>
      <Button icon={Receipt} onClick={() => setOpen(true)} disabled={!st.folio} title={st.folio ? undefined : "Primero emite la guía en el SII"}>
        Emitir factura de la guía
      </Button>
      {open && st.folio && <GuideInvoiceDialog sale={sale} folio={st.folio} folioDate={st.folio_date} movesStock={st.invoice_moves_stock} onClose={() => setOpen(false)} />}
    </>
  );
}

function GuideInvoiceDialog({ sale, folio, folioDate, movesStock, onClose }: { sale: SaleDetail; folio: number; folioDate: string | null; movesStock: boolean; onClose: () => void }) {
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
          {movesStock
            ? "La guía fue un traslado que no descontó stock: la mercadería sale del stock con esta factura."
            : "No vuelve a descontar stock: salió con la guía."}{" "}
          La guía no se cuenta como venta: la venta es esta factura. Queda lista para «Emitir en el SII».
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
