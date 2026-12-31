// Consultas que llegan por el formulario de la página web (D-CORREO-ENTRADA-04). El correo lo manda la
// propia página, desde una casilla del negocio o una «no responder»: quien pregunta viene escrito
// adentro («Nombre:», «Correo:», «Mensaje:») o en la dirección de respuesta. Sin esto parecían copias
// propias y nadie las veía.
import type { InboxMail } from "../data/types";
import { normalizar, textoLimpio } from "./mailText";

export interface FormLead {
  name: string; company: string; rut: string; email: string; phone: string; product: string; message: string;
  /** La página le armó sola una cotización (su número): nadie le escribió nada todavía. */
  quote: string;
}

const FIELD: [Exclude<keyof FormLead, "quote">, RegExp][] = [
  ["name", /^(?:nombre(?: completo| y apellido)?|name|contacto|su nombre|tu nombre|cliente)$/], ["company", /^(?:empresa|razon social|institucion|organizacion|compania|company)$/], ["rut", /^rut(?: empresa)?$/],
  ["email", /^(?:correo(?: electronico)?|e-?mail|email|su correo|tu correo)$/], ["phone", /^(?:telefono|fono|celular|whatsapp|phone|numero de contacto)$/],
  ["product", /^(?:producto|modelo|servicio|equipo|product)$/], ["message", /^(?:mensaje|consulta|comentarios?|message|detalle|descripcion)$/],
];
const EMAIL = /[^\s@<>()"']+@[^\s@<>(),;"']+\.[a-z]{2,}/i;
const WEB_QUOTE = /\b(?:nueva|se genero una(?: nueva)?) cotizacion\b/;
const END = /^(?:--|__+|enviado desde|este (?:correo|mensaje) (?:se|fue) envi|this e-?mail was sent)/i;

/** Quién escribió por el formulario, si este correo es uno. `own`: las casillas del negocio. */
export function formLead(mail: InboxMail, own: string[]): FormLead | null {
  const mine = new Set(own.map((x) => x.toLowerCase()));
  const from = mail.from_email.toLowerCase();
  const robot = mine.has(from) || /^(?:wordpress|no-?reply|noresponder|formulario|web|contacto-?web|info-?web)\b/.test(from.split("@")[0] ?? "");
  if (!robot || mail.is_reply) return null;
  const out: FormLead = { name: "", company: "", rut: "", email: "", phone: "", product: "", message: "", quote: "" };
  const lines = textoLimpio({ text: mail.text, html: mail.html }).split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i]!.trim();
    const m = /^([\p{L}][\p{L}\s./-]{2,28}?)\s*[:*]\s*(.*)$/u.exec(l);
    if (!m) continue;
    const key = FIELD.find(([, re]) => re.test(normalizar(m[1]).trim()))?.[0];
    if (!key || out[key]) continue;
    let v = m[2]!.trim();
    if (key === "message") {
      const rest: string[] = v ? [v] : [];
      for (let j = i + 1; j < lines.length && !END.test(lines[j]!.trim()); j += 1) rest.push(lines[j]!);
      out.message = rest.join("\n").trim();
      break;
    }
    // Algunos formularios ponen el valor en la línea de abajo.
    if (!v && lines[i + 1] && !/^[\p{L}][\p{L}\s./-]{2,28}\s*:/u.test(lines[i + 1]!.trim())) { v = lines[i + 1]!.trim(); i += 1; }
    out[key] = v;
  }
  const inside = EMAIL.exec(out.email)?.[0]?.toLowerCase() ?? "";
  const reply = (mail.reply_to ?? "").toLowerCase();
  out.email = inside && !mine.has(inside) ? inside : reply && reply !== from && !mine.has(reply) ? reply : "";
  if (!out.message && WEB_QUOTE.test(normalizar(mail.subject))) out.quote = /\b([a-z]{2,6}-?\d{2,8})\b/i.exec(mail.subject)?.[1]?.toUpperCase() ?? "de la página";
  return out.email && (out.message || out.product || out.name) ? out : null;
}

/** Lo que preguntó, en un texto que se entiende solo. */
export const leadText = (l: FormLead): string => [l.quote ? `Se hizo una cotización en la página web: ${l.quote}. El detalle viene en el PDF adjunto.` : "", l.product ? `Producto: ${l.product}` : "", l.message, [l.company ? `Empresa: ${l.company}` : "", l.rut ? `RUT: ${l.rut}` : "", l.phone ? `Teléfono: ${l.phone}` : ""].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
/** El asunto con que se le contesta: él nunca vio el correo del formulario. */
export const leadSubject = (l: FormLead): string => (l.quote ? `Su cotización ${l.quote}` : l.product ? `Su consulta por ${l.product}` : "Su consulta en nuestra página web");
