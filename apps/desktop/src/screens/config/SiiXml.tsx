// El XML de una factura para la casilla de intercambio del cliente (D-SII-13): enviarlo y recordar la
// casilla en su ficha. Con la casilla anotada, sale automáticamente apenas el SII acepta la factura.
import { useEffect, useState } from "react";
import { MailCheck, Send } from "lucide-react";
import { errorMessage, useBackend, type MailDraft, type SiiDocument } from "../../data";
import { formatDate } from "../../lib/format";
import { useSession } from "../../lib/session";
import { Badge, Button, Checkbox, Field, Notice, Spinner } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";

/** Fecha del reclamo como la entrega el SII (DD-MM-AAAA HH:MM:SS), sin la hora. */
const day = (s: string | null | undefined) => (s ?? "").slice(0, 10);

/** Se le puede enviar al cliente: documento real, aceptado por el SII y que no es boleta. */
export const canSendXml = (d: SiiDocument) => d.ambiente === "produccion" && (d.estado === "aceptado" || d.estado === "reparos") && ![39, 41].includes(d.tipo);

export function SiiXmlDialog({ doc, onClose, onSent }: { doc: SiiDocument | null; onClose: () => void; onSent: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [draft, setDraft] = useState<MailDraft | null>(null);
  const [known, setKnown] = useState("");
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = doc?.id;

  useEffect(() => {
    setDraft(null); setErr(null); setRemember(true);
    if (id === undefined) return;
    let alive = true;
    backend.siiXmlDraft(id).then((d) => { if (alive) { setDraft(d); setKnown(d.to); } }).catch((e) => { if (alive) setErr(errorMessage(e)); });
    return () => { alive = false; };
  }, [backend, id]);

  const changed = !!draft && draft.to.trim().toLowerCase() !== known.trim().toLowerCase();
  const send = async () => {
    if (!doc || !draft) return;
    setBusy(true); setErr(null);
    try {
      const row = await backend.mailSend(draft);
      if (row.status !== "enviado") throw new Error(row.error ?? "El correo no salió.");
      toast("success", `XML de ${doc.tipo_nombre.toLowerCase()} N° ${doc.folio} enviado a ${row.to_addr}.`);
      // Se anota después de enviar: una casilla que no sirve no queda en la ficha.
      if (changed && remember && can("clientes.editar")) await backend.siiSetCasilla(doc.id, draft.to).catch((e) => toast("warning", `El XML salió, pero la casilla no quedó en la ficha: ${errorMessage(e)}`));
      onSent(); onClose();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={!!doc} onClose={onClose} title={doc ? `Enviar el XML de ${doc.tipo_nombre.toLowerCase()} N° ${doc.folio}` : "Enviar el XML"}
      footer={<><Button variant="ghost" onClick={onClose}>Cerrar</Button><Button icon={Send} onClick={() => void send()} disabled={busy || !draft?.to.trim()}>{busy ? "Enviando…" : "Enviar"}</Button></>}>
      <div className="flex flex-col gap-3 text-sm">
        <p>Es el archivo con que el sistema del cliente recibe la factura. El PDF no lo reemplaza.</p>
        {doc?.xml_sent_at && <Notice tone="info">Ya se envió el {formatDate(doc.xml_sent_at.slice(0, 10))} a {doc.xml_sent_to}.</Notice>}
        {doc?.claim === "reclamada" && <Notice tone="warning" title="El cliente la reclamó en el SII">Enviar el XML ahora no quita el reclamo: hay que anularla con nota de crédito y emitir otra.</Notice>}
        {err && <Notice tone="danger">{err}</Notice>}
        {!draft && !err && <Spinner />}
        {draft && (
          <>
            <Field label="Casilla del cliente" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} placeholder="recepcion@cliente.cl"
              hint="Suele venir en la orden de compra. Si son varias, sepáralas con coma." />
            {changed && can("clientes.editar") && <Checkbox label="Recordarla en la ficha del cliente" checked={remember} onChange={setRemember} hint="Las próximas facturas se le envían automáticamente, apenas el SII las acepta." />}
            <p className="text-xs text-muted">Asunto: {draft.subject}</p>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Estado de la entrega al cliente, para la lista de documentos y la venta. */
export function XmlBadge({ doc }: { doc: SiiDocument }) {
  if (doc.claim === "reclamada") return <span title={[doc.claim_text, day(doc.claim_at)].filter(Boolean).join(" · ")}><Badge tone="danger">Reclamada</Badge></span>;
  if (doc.xml_needed) return <span title={doc.xml_to ? `Falta enviarla a ${doc.xml_to}` : "Falta la casilla del cliente"}><Badge tone="warning">Falta el XML</Badge></span>;
  if (doc.xml_sent_at) return <span title={`XML enviado a ${doc.xml_sent_to ?? "el cliente"}`}><Badge tone="success" icon={MailCheck}>XML {formatDate(doc.xml_sent_at.slice(0, 10)).slice(0, 5)}</Badge></span>;
  if (doc.claim === "aceptada") return <span title={[doc.claim_text, day(doc.claim_at)].filter(Boolean).join(" · ")}><Badge tone="success">Recibida</Badge></span>;
  return null;
}

/** En la venta: si el cliente reclamó la factura o todavía no recibe el XML, qué hacer. */
export function SaleXmlNotice({ saleUid }: { saleUid: string }) {
  const backend = useBackend();
  const [docs, setDocs] = useState<SiiDocument[]>([]);
  const [sending, setSending] = useState<SiiDocument | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    let alive = true;
    backend.siiDocuments(500).then((all) => { if (alive) setDocs(all.filter((d) => d.sale_uid === saleUid)); }).catch(() => {});
    return () => { alive = false; };
  }, [backend, saleUid, v]);
  const claimed = docs.find((d) => d.claim === "reclamada" && !(d.related ?? "").startsWith("ANULADA"));
  const waiting = docs.find((d) => d.xml_needed);
  if (!claimed && !waiting) return null;
  return (
    <div className="mb-6">
      {claimed ? (
        <Notice tone="danger" title={`El cliente reclamó la factura N° ${claimed.folio} en el SII`}>
          {[claimed.claim_text, day(claimed.claim_at)].filter(Boolean).join(" · ")}. Una factura reclamada no se paga: anúlala con nota de crédito y emite otra. {claimed.xml_sent_at ? "" : "El XML nunca se le envió: anota antes su casilla para que la nueva le llegue."}
        </Notice>
      ) : waiting ? (
        <Notice tone="warning" title={`Al cliente le falta el XML de la factura N° ${waiting.folio}`}>
          <div className="flex flex-col items-start gap-2">
            <span>{waiting.xml_to ? `Todavía no sale a ${waiting.xml_to}.` : "Compra con orden de Mercado Público y no tiene casilla anotada. Sin el XML, el organismo reclama la factura automáticamente y no la paga."}</span>
            <Button size="sm" variant="secondary" icon={Send} onClick={() => setSending(waiting)}>Enviar el XML</Button>
          </div>
        </Notice>
      ) : null}
      <SiiXmlDialog doc={sending} onClose={() => setSending(null)} onSent={() => setV((n) => n + 1)} />
    </div>
  );
}
