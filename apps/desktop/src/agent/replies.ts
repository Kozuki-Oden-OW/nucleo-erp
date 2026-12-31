// Responder bien (D-AG-21). Tres cosas que decide el programa y no el modelo:
//  1. qué correos ya se respondieron (cruzando la bandeja con la carpeta de enviados);
//  2. de qué respuestas anteriores aprende (lo que el cliente preguntó y lo que el negocio contestó);
//  3. si un texto está listo para salir: sin espacios por llenar, sin palabras internas y sin montos,
//     enlaces, teléfonos o números de documento que no aparezcan en lo que se consultó.
import type { Backend } from "../data";
import type { InboxAsk, InboxMail, ReplyExample } from "../data/types";
import { asuntoBase, normalizar, sinCita, textoLimpio } from "./mailText";

/* ───────── Lo ya respondido ───────── */

const at = (m: InboxMail) => { const t = Date.parse(m.date); return Number.isNaN(t) ? 0 : t; };

/**
 * Lo que el negocio escribió desde cualquiera de sus casillas (la principal va primero). Se miran todas
 * porque un correo que llegó a una se puede haber contestado desde otra. `failed`: las que no se pudieron leer.
 */
export async function sentByUs(backend: Pick<Backend, "mailInbox">, boxes: string[], ask: Omit<InboxAsk, "sent" | "account">): Promise<{ mails: InboxMail[]; failed: string[] }> {
  const failed: string[] = [];
  const got = await Promise.all(boxes.map((b, i) => backend.mailInbox({ ...ask, sent: true, account: i ? b : null }).then((r) => r.mails, () => { failed.push(b); return [] as InboxMail[]; })));
  const seen = new Set<string>();
  return { failed, mails: got.flat().filter((m) => !m.message_id || (!seen.has(m.message_id) && !!seen.add(m.message_id))) };
}

/** Un correo que se le escribió después a la misma persona, sin ser respuesta a este: puede que con eso ya quedara contestado. */
export function wroteAfter(mail: InboxMail, sent: InboxMail[], contact: string): InboxMail | null {
  return sent.filter((s) => at(s) > at(mail) && [...s.to, ...s.cc].some((t) => t.toLowerCase() === contact.toLowerCase())).sort((a, b) => at(a) - at(b))[0] ?? null;
}

/** El correo enviado que contesta a `mail`: por su identificador o, si no lo trae, por asunto y destinatario. */
export function answeredBy(mail: InboxMail, sent: InboxMail[], /** Quien escribió por el formulario de la página: se le contesta en un correo nuevo. */ lead?: string): InboxMail | null {
  if (lead) return sent.filter((s) => at(s) >= at(mail) - 60_000 && [...s.to, ...s.cc].some((t) => t.toLowerCase() === lead.toLowerCase())).sort((a, b) => at(a) - at(b))[0] ?? null;
  const id = mail.message_id ?? "";
  const from = (mail.reply_to || mail.from_email).toLowerCase();
  const subject = asuntoBase(mail.subject);
  const hits = sent.filter((s) => (!id || s.message_id !== id) && at(s) >= at(mail) - 60_000 && ((id && s.replies_to?.includes(id)) || (!!subject && asuntoBase(s.subject) === subject && [...s.to, ...s.cc].some((t) => t.toLowerCase() === from || t.toLowerCase() === mail.from_email.toLowerCase()))));
  return hits.sort((a, b) => at(a) - at(b))[0] ?? null;
}

/** Lo que contestó alguien del negocio desde su propio correo, con copia a la casilla. */
export function answeredByTeam(mail: InboxMail, inbox: InboxMail[], team: string[]): InboxMail | null {
  if (!team.length) return null;
  const who = new Set(team.map((t) => t.toLowerCase()));
  const subject = asuntoBase(mail.subject);
  return inbox.filter((m) => who.has(m.from_email.toLowerCase()) && at(m) > at(mail) && ((!!mail.message_id && m.replies_to?.includes(mail.message_id)) || (!!subject && asuntoBase(m.subject) === subject))).sort((a, b) => at(a) - at(b))[0] ?? null;
}

/** Lo que el negocio escribió en un correo enviado: hasta su despedida, sin firma ni citas. */
export function ownWords(m: InboxMail): string {
  const own = sinCita(textoLimpio({ text: m.text, html: m.html })).texto;
  const lines = own.split("\n");
  const end = lines.findIndex((l, i) => i > 0 && /^\s*(saludos|atentamente|cordialmente|muchas gracias y saludos|quedo atent|atte)\b/i.test(l));
  return (end > 0 ? lines.slice(0, end + 1) : lines).join("\n").trim().slice(0, 1500);
}

/** Lo que se contestaba: el primer mensaje citado, sin encabezados ni «>». */
function quotedWords(m: InboxMail): string {
  const full = textoLimpio({ text: m.text, html: m.html });
  const own = sinCita(full).texto;
  const rest = full.slice(full.indexOf(own) + own.length).split("\n")
    .map((l) => l.replace(/^[>\s]+/, "").trim())
    .filter((l) => l && !/^(el|on)\b.*(escribi[oó]|wrote)\s*:?$/i.test(l) && !/^(de|from|para|to|cc|enviado(?: el)?|sent|fecha|date|asunto|subject)\s*:/i.test(l) && !/^[-_]{3,}/.test(l) && !/^(escribi[oó]|wrote)\s*:?$/i.test(l));
  return sinCita(rest.join("\n")).texto.slice(0, 1500).trim();
}

/** Respuestas del negocio con su pregunta, para aprender su trato. */
export function examplesFrom(sent: InboxMail[], inbox: InboxMail[] = []): ReplyExample[] {
  const byId = new Map(inbox.filter((m) => m.message_id).map((m) => [m.message_id!, m]));
  const out: ReplyExample[] = [];
  for (const s of sent) {
    if (!s.message_id || s.auto || !(s.is_reply || s.replies_to?.length || /^\s*re\s*:/i.test(s.subject))) continue;
    const src = (s.replies_to ?? []).map((id) => byId.get(id)).find(Boolean);
    const question = src ? sinCita(textoLimpio({ text: src.text, html: src.html })).texto.slice(0, 1500) : quotedWords(s);
    const answer = ownWords(s);
    if (question.length < 4 || answer.length < 25) continue;
    out.push({ channel: "correo", reference: s.message_id, contact: s.to[0] ?? "", subject: asuntoBase(s.subject).slice(0, 200), question, answer, at: s.date });
  }
  return out;
}

/** Pares «cliente pregunta → el negocio contesta» de un chat a la vista. */
export function chatExamples(chat: string, msgs: { who: string; text: string; time: string; day?: string | null }[]): ReplyExample[] {
  const out: ReplyExample[] = [];
  let asked: string[] = [];
  let said: typeof msgs = [];
  const close = () => {
    const answer = said.map((m) => m.text).join("\n").trim();
    const question = asked.join("\n").trim();
    if (question.length >= 4 && answer.length >= 25) out.push({ channel: "whatsapp", reference: `wsp:${normalizar(chat)}:${normalizar(answer).slice(0, 120)}`, contact: chat, subject: "", question: question.slice(0, 1500), answer: answer.slice(0, 1500), at: new Date().toISOString() });
    asked = []; said = [];
  };
  for (const m of msgs) {
    if (m.who === "cliente") { if (said.length) close(); asked.push(m.text); }
    else if (m.who === "nosotros" && asked.length) said.push(m);
  }
  if (said.length) close();
  return out;
}

/* ───────── Revisión antes de enviar ───────── */

const digits = (s: string) => s.replace(/\D/g, "");

/** Lo que se vio en esta tarea: de ahí tienen que salir los datos de una respuesta. */
export class Grounding {
  private numbers = new Set<string>();
  private text = "";
  add(t: string): void {
    if (!t) return;
    for (const m of t.matchAll(/\d[\d.,]*/g)) { const d = digits(m[0]); if (d) this.numbers.add(d); }
    // Teléfonos y seguimientos escritos con espacios o guiones.
    for (const m of t.matchAll(/\+?\d[\d\s-]{6,20}\d/g)) this.numbers.add(digits(m[0]));
    this.text = `${this.text}\n${t.toLowerCase()}`.slice(-600_000);
  }
  hasText(s: string): boolean { return this.text.includes(s.toLowerCase()); }
  hasNumber(s: string): boolean { return this.numbers.has(digits(s)); }
  /** Un monto que se vio, o que sale de uno visto: con IVA o multiplicado por una cantidad vista. */
  hasAmount(n: number, ivaPpm: number | null): boolean {
    if (this.numbers.has(String(n))) return true;
    const seen = [...this.numbers].map(Number).filter((x) => x > 0 && x <= n && Number.isSafeInteger(x));
    const rate = ivaPpm ? 1 + ivaPpm / 1_000_000 : 1;
    const near = (a: number, b: number) => Math.abs(a - b) <= 2;
    if (rate > 1 && [...this.numbers].some((x) => near(Number(x) * rate, n) || near(Number(x) / rate, n))) return true;
    return seen.some((x) => x >= 100 && [1, rate].some((k) => { const q = n / (x * k); return q >= 2 && q <= 1000 && near(Math.round(q) * x * k, n) && this.numbers.has(String(Math.round(q))); }));
  }
}

export interface ReplyIssues { /** No puede salir así. */ hard: string[]; /** Dudoso: hay que comprobarlo. */ soft: string[] }

const INTERNAL = /\b(n[uú]cleo(?: erp)?|borrador|conciliaci[oó]n|mesa de pedidos|como (?:una )?(?:ia|inteligencia artificial)|modelo de lenguaje|asistente virtual|propuesta n\.?º|[a-z]+_[a-z_]+)\b/i;
const HOLES: [RegExp, string][] = [
  [/\[[^\]\n]{2,60}\](?!\()/, "un espacio por llenar"], [/\{[a-z0-9_ ]{2,40}\}/i, "un campo de plantilla sin llenar"],
  [/<\s*(?:insert|nombre|fecha|monto|dato|n[uú]mero|completar)[^>\n]{0,40}>/i, "un espacio por llenar"], [/\bx{3,}\b/i, "un dato con «XXX»"], [/_{3,}/, "una línea en blanco por llenar"], [/\b(por definir|por confirmar|tbd|lorem ipsum)\b/i, "algo por definir"],
];

export function reviewReply(body: string, o: { channel: "correo" | "whatsapp"; seen?: Grounding; ivaPpm?: number | null; own?: string[] }): ReplyIssues {
  const hard: string[] = [], soft: string[] = [];
  const t = body.trim();
  if (t.length < 2) return { hard: ["el mensaje está vacío"], soft };
  for (const [re, what] of HOLES) { const m = re.exec(t); if (m) hard.push(`quedó ${what}: «${m[0].slice(0, 60)}»`); }
  const inner = INTERNAL.exec(t);
  // «Borrador» puede ser lo que la persona pidió mandar, y el negocio puede llamarse así: se pregunta, no se frena.
  if (inner && !(o.own ?? []).join(" ").toLowerCase().includes(inner[0].toLowerCase())) soft.push(`usa una palabra interna que el cliente no entiende: «${inner[0]}»`);
  if (/(\*\*[^*\n]+\*\*|^#{1,4}\s|^\|.+\|$|```)/m.test(t)) hard.push("tiene formato Markdown: se envía como texto simple");
  if (o.channel === "whatsapp" && t.length > 900) hard.push(`es muy largo para WhatsApp (${t.length} caracteres): déjalo en una a cuatro líneas`);
  if (o.channel === "correo" && t.length > 6000) soft.push("es muy largo para una respuesta");
  const g = o.seen;
  if (g) {
    const own = (o.own ?? []).join(" ").toLowerCase();
    const known = (s: string) => own.includes(s.toLowerCase()) || g.hasText(s);
    const ownNum = (s: string) => digits(own).includes(digits(s));
    for (const m of new Set([...t.matchAll(/\$\s?(\d[\d.]*)/g)].map((x) => x[1]!.replace(/\.$/, "")))) { const n = Number(digits(m)); if (n >= 100 && !g.hasAmount(n, o.ivaPpm ?? null)) soft.push(`el monto $${m} no aparece en nada de lo que se consultó`); }
    for (const u of new Set(t.match(/https?:\/\/[^\s)>,]+/g) ?? [])) if (!known(u.replace(/[.]$/, ""))) soft.push(`el enlace ${u} no aparece en nada de lo que se consultó`);
    for (const e of new Set(t.match(/[^\s@<>()]+@[^\s@<>(),;]+\.[a-z]{2,}/gi) ?? [])) if (!known(e)) soft.push(`la dirección ${e} no aparece en nada de lo que se consultó`);
    for (const p of new Set(t.match(/\+?\d[\d\s-]{7,18}\d/g) ?? [])) { const d = digits(p); if (d.length >= 8 && d.length <= 16 && !g.hasNumber(d) && !g.hasNumber(d.slice(-9)) && !g.hasNumber(d.slice(-8)) && !ownNum(d.slice(-8)) && !new RegExp(`\\$\\s?${p.trim().slice(0, 6).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t)) soft.push(`el número ${p.trim()} no aparece en nada de lo que se consultó`); }
    for (const m of t.matchAll(/\b(factura|boleta|gu[ií]a|cotizaci[oó]n|orden de compra|oc|pedido|seguimiento)\s+(?:de despacho\s+)?(?:n[°ºo.]*\s*)?((?:cot-|ven-|gd-|fv-)?\d[\d-]{1,20})/gi)) if (digits(m[2]!).length < 8 && !g.hasNumber(m[2]!) && !(/[a-z-]/i.test(m[2]!) && g.hasText(m[2]!))) soft.push(`${m[1]!.toLowerCase()} ${m[2]} no aparece en nada de lo que se consultó`);
  }
  return { hard: [...new Set(hard)], soft: [...new Set(soft)].slice(0, 6) };
}
