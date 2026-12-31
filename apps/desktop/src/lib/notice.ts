// Aviso al cliente de la Mesa de pedidos: el correo sale con la factura del pedido adjunta (el PDF se
// arma aquí, igual que «Guardar PDF») y el WhatsApp se abre con el texto listo.
import type { Backend, MailDraft, MailLogRow, NoticeDraft, ScheduledMail } from "../data";
import { buildDtePdf } from "./dtePdf";

/** PDF del ejemplar tributario del documento, en base64, para adjuntarlo al aviso. */
export async function invoicePdf(backend: Backend, siiDocId: number): Promise<string> {
  const [data, biz] = await Promise.all([backend.siiPrintData(siiDocId), backend.business()]);
  const pdf = buildDtePdf(data, { copia: "tributario", logo: biz.logo ?? null });
  let bin = "";
  for (let i = 0; i < pdf.length; i += 0x8000) bin += String.fromCharCode(...pdf.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Envía el aviso por correo con la factura adjunta (si la venta tiene documento del SII). */
export async function sendNotice(backend: Backend, n: NoticeDraft, mail: MailDraft = n.mail): Promise<MailLogRow> {
  const sii_pdfs = n.sii_doc_id ? [{ sii_doc_id: n.sii_doc_id, pdf_base64: await invoicePdf(backend, n.sii_doc_id) }] : [];
  const row = await backend.mailSend({ ...mail, sii_pdfs });
  if (row.status !== "enviado") throw new Error(row.error ?? "el correo no salió");
  return row;
}

/** Programa el aviso (con la factura adjunta) para que salga solo a la hora `sendAt`. */
export async function scheduleNotice(backend: Backend, n: NoticeDraft, sendAt: string, mail: MailDraft = n.mail): Promise<ScheduledMail> {
  const sii_pdfs = n.sii_doc_id ? [{ sii_doc_id: n.sii_doc_id, pdf_base64: await invoicePdf(backend, n.sii_doc_id) }] : [];
  return backend.mailSchedule({ ...mail, sii_pdfs }, sendAt);
}

/** «2026-12-09T08:37» (hora de este computador) → ISO en UTC; un texto con zona queda igual. */
export function localToIso(local: string): string | null {
  const v = local.trim();
  if (!v) return null;
  const d = /[zZ]|[+-]\d\d:?\d\d$/.test(v) ? new Date(v) : new Date(v.length === 16 ? `${v}:00` : v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Mañana a las 9:00 en la hora de este computador, en el formato del campo «datetime-local». */
export function tomorrowMorning(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T09:00`;
}

/** Celular chileno para el enlace de WhatsApp: 9 dígitos → con el 56 adelante. */
export function waPhone(phone: string | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "");
  if (d.length === 9 && d.startsWith("9")) return `56${d}`;
  if (d.length === 11 && d.startsWith("569")) return d;
  return d.length >= 8 ? d : null;
}

