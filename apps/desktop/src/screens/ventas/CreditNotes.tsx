// Notas de crédito que ya existen en el SII y falta registrar: qué factura corrige cada una y qué cambia.
import { useState } from "react";
import { Ban } from "lucide-react";
import { useBackend, errorMessage, type CreditNoteCandidate, type NoteSiiStatus, type VoidMoney } from "../../data";
import { formatDate, formatMoney } from "../../lib/format";
import { useSession } from "../../lib/session";
import { Badge, Button, EmptyState, Field, Notice } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { MoneyFatePicker } from "./Balances";

const SII: Record<NoteSiiStatus, string> = { firmado: "Sin enviar al SII", enviado: "Esperando al SII", aceptado: "Aceptada por el SII", reparos: "Aceptada con reparos", rechazado: "Rechazada por el SII", registro: "En el registro del SII" };

export function CreditNotesDialog({ open, notes, onClose, onDone }: { open: boolean; notes: CreditNoteCandidate[]; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [busy, setBusy] = useState<number | null>(null);
  const [folio, setFolio] = useState<Record<number, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [money, setMoney] = useState<Record<number, VoidMoney | null>>({});
  async function register(n: CreditNoteCandidate) {
    setBusy(n.folio); setErr(null);
    try {
      const typed = Number((folio[n.folio] ?? "").replace(/\D/g, "")) || null;
      const r = await backend.registerCreditNote({ folio: n.folio, issue_date: n.issue_date, sale_uid: n.sale_uid, invoice_folio: n.sale_uid ? null : n.ref_folio ?? typed, total_minor: n.total_minor, reason: n.reason, money: money[n.folio] ?? null });
      toast("success", `Nota ${n.folio}: ${r.changes.join("; ")}.`);
      onDone();
    } catch (e) { setErr(`Nota ${n.folio}: ${errorMessage(e)}`); } finally { setBusy(null); }
  }
  return (
    <Dialog open={open} onClose={onClose} title="Notas de crédito por registrar" footer={<Button variant="ghost" onClick={onClose}>Cerrar</Button>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Estas notas ya están emitidas en el SII. Al registrarlas, NÚCLEO anula o rebaja la factura que corrigen; no se borra nada ni se emite nada nuevo.</p>
        {err && <Notice tone="danger">{err}</Notice>}
        {!notes.length && <EmptyState icon={Ban} title="No hay notas de crédito por registrar" />}
        <ul className="divide-y divide-line">
          {notes.map((n) => (
            <li key={n.folio} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">Nota N.º {n.folio} · {formatDate(n.issue_date)} · <span className="num">{formatMoney(n.total_minor)}</span>{n.sii_status && <> <Badge tone={n.ready ? "success" : n.sii_status === "rechazado" ? "danger" : "warning"}>{SII[n.sii_status]}</Badge></>}</p>
                <p className="text-muted">{[n.counterpart, n.reason, n.effect].filter(Boolean).join(" · ")}</p>
                {n.ready && n.paid_minor > 0 && n.sale_uid && <div className="mt-3 max-w-md"><MoneyFatePicker customer={n.counterpart ?? ""} saleUid={n.sale_uid} amount={n.paid_minor} onChange={(m) => setMoney((x) => ({ ...x, [n.folio]: m }))} /></div>}
              </div>
              {!n.sale_uid && !n.ref_folio && <Field aria-label={`Factura que corrige la nota ${n.folio}`} inputMode="numeric" placeholder="N.º de factura" value={folio[n.folio] ?? ""} onChange={(e) => setFolio({ ...folio, [n.folio]: e.target.value })} className="w-32" />}
              <Button size="sm" onClick={() => register(n)} disabled={busy !== null || !n.ready || (n.paid_minor > 0 && !money[n.folio]) || !can("ventas.anular") || (!n.sale_uid && !n.ref_folio && !folio[n.folio]?.trim())}>{busy === n.folio ? "Registrando…" : "Registrar"}</Button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
