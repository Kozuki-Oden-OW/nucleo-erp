// Respuestas automáticas de correo y WhatsApp (D-AG-26). El programa lleva el trabajo y la IA solo lee
// y redacta (`brain.ts`): encontrar lo que nadie ha contestado, reconocer a quien escribe, juntar los
// datos de NÚCLEO, armar la cotización o buscar el documento, revisar el texto y enviarlo. Todo lo que
// no se puede contestar con certeza queda esperando a la persona, con el borrador escrito y el motivo.
import type { AgentLevel, ToolResult } from "../agent/tools";
import { ownIdentity } from "../agent/tools";
import { productsFor } from "../agent/equipo";
import { codesIn, docsOf, FREE_MAIL, etaOf, identify, isPublicBuying, isVerified, matchProduct, orderFact, productFact, type Known } from "../agent/facts";
import { sortMail, type OwnIdentity, type SortedMail } from "../agent/inbox";
import { leadSubject } from "../agent/leads";
import { asuntoBase, normalizar, recortar, sinCita, textoLimpio } from "../agent/mailText";
import { answeredBy, answeredByTeam, examplesFrom, Grounding, ownWords, reviewReply, sentByUs, wroteAfter } from "../agent/replies";
import type { WaChat, WaMessage } from "../agent/whatsappWeb";
import { errorMessage, type AutoReply, type AutoReplySettings, type Backend, type InboxFetch, type InboxMail, type Product, type QuoteDetail, type ReplyExample } from "../data";
import { addDays, formatDate, formatMoney, todayIso } from "../lib/format";
import { isClosing, type Brain, type Draft, type Reading, type Topic, type Turn } from "./brain";

type Business = Awaited<ReturnType<Backend["business"]>>;
const pesos = (n: number) => formatMoney(Math.round(n));
const ok = async <T,>(p: Promise<T>, or: T): Promise<T> => p.catch(() => or);
const ms = (iso: string) => { const t = Date.parse(iso); return Number.isNaN(t) ? 0 : t; };

/* ───────── Lo que llega ───────── */

export interface Incoming {
  channel: "correo" | "whatsapp";
  reference: string; account: string;
  /** Correo o chat de quien escribió, y su teléfono si se sabe. */
  contact: string; phone: string; name: string;
  subject: string; text: string; at: string; attachments: string[];
  thread: Turn[];
  /** Con qué se responde: los datos fijos de la herramienta de envío. */
  to: Record<string, unknown>;
  mail?: InboxMail; lead?: boolean;
  /** Por qué lo tiene que ver la persona: no se entiende sin verlo (audio, foto), o puede estar ya contestado. */
  unclear?: string;
}
export interface AutoCtx {
  backend: Backend; settings: AutoReplySettings; brain: Brain; level: AgentLevel;
  exec(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
  stopped(): boolean;
  today?: string;
  /** Ensayo: no crea cotizaciones, no guarda y no envía. */
  dry?: boolean;
  onStep?(what: string): void;
}

const clean = (m: InboxMail) => sinCita(textoLimpio({ text: m.text, html: m.html })).texto || textoLimpio({ text: m.text, html: m.html });
const hash = (t: string) => { let h = 5381; for (const c of t) h = ((h << 5) + h) ^ c.charCodeAt(0); return (h >>> 0).toString(36); };
const refOf = (m: InboxMail, account: string) => m.message_id || `${account.toLowerCase()}:${m.uid}`;

/** Lo que salió desde «Respuestas»: contestar una pregunta no deja contestada otra de la misma persona. */
async function repliedHere(backend: Backend): Promise<(s: InboxMail) => boolean> {
  const rows = (await ok(backend.autoReplyBoard("enviadas", 100), null))?.rows ?? [];
  const subject = (r: AutoReply) => { try { return String((JSON.parse(r.call) as { args?: { asunto?: string } }).args?.asunto ?? r.subject); } catch { return r.subject; } };
  const keys = new Set(rows.filter((r) => r.channel === "correo").map((r) => `${r.contact.toLowerCase()}|${asuntoBase(subject(r))}`));
  return (s) => [...s.to, ...s.cc].some((t) => keys.has(`${t.toLowerCase()}|${asuntoBase(s.subject)}`));
}

/** Los correos de clientes que nadie ha contestado, desde que se encendió. El más antiguo primero. */
export async function pendingMails(c: Pick<AutoCtx, "backend" | "settings">, opts: { since?: string; answered?: boolean; days?: number } = {}): Promise<{ list: Incoming[]; copies: Incoming[]; real: Map<string, string>; failed: string[] }> {
  const { backend, settings } = c;
  const st = await backend.mailStatus();
  const boxes = [st.from_email, ...st.extra_inboxes.map((x) => x.email)].filter(Boolean);
  const since = ms(opts.since ?? settings.mail_since) || Date.now() - 86_400_000;
  const days = opts.days ?? Math.min(7, Math.max(2, Math.ceil((Date.now() - since) / 86_400_000) + 1));
  const out: Incoming[] = [], copies: Incoming[] = [], failed: string[] = [];
  const real = new Map<string, string>();
  const taken = new Map<string, Incoming>();
  const read: { box: string; got: InboxFetch; own: OwnIdentity; rows: SortedMail[] }[] = [];
  for (const box of boxes) {
    let got;
    try { got = await backend.mailInbox({ days, limit: 60, account: box === st.from_email ? null : box }); } catch (e) { failed.push(`${box}: ${errorMessage(e)}`); continue; }
    const own = await ownIdentity(backend, got.account, boxes);
    let rows: SortedMail[] = got.mails.map((m) => sortMail(m, own)).filter((s) => s.kind === "cliente" && ms(s.mail.date) >= since);
    const known = new Set(await backend.autoReplyKnown("correo", rows.map((s) => refOf(s.mail, got.account))));
    if (!opts.answered) rows = rows.filter((s) => !known.has(refOf(s.mail, got.account)));
    read.push({ box, got, own, rows });
  }
  if (!read.some((x) => x.rows.length)) return { list: [], copies, real, failed };
  // Lo que llegó a una casilla se puede haber contestado desde otra: se mira lo enviado por todas.
  const { mails: sent, failed: blind } = await sentByUs(backend, boxes, { days, limit: 80 });
  const inbox = read.flatMap((x) => x.got.mails);
  const ours = await repliedHere(backend);
  const others = sent.filter((x) => !ours(x));
  if (!opts.answered) await backend.replyExamplesAdd(examplesFrom(sent, inbox)).catch(() => undefined);
  for (const { box, got, own, rows } of read) {
    if (!rows.length) continue;
    // Sin poder mirar lo enviado no se sabe qué ya se contestó: no se arriesga una segunda respuesta.
    const dark = [box, boxes[0]!].find((b) => blind.includes(b));
    if (dark) { failed.push(`${box}: no se pudo leer lo enviado desde ${dark}`); continue; }
    for (const s of rows) {
      const m = s.mail;
      const contact = (s.lead?.email ?? (m.reply_to || m.from_email)).toLowerCase();
      const done = answeredBy(m, sent, s.lead?.email) ?? answeredByTeam(m, inbox, settings.team);
      if (done ? !opts.answered : opts.answered) continue;
      const newer = got.mails.some((x) => x !== m && x.from_email === m.from_email && ms(x.date) > ms(m.date) && asuntoBase(x.subject) === asuntoBase(m.subject) && sortMail(x, own).kind === "cliente");
      const sameThread = (x: InboxMail) => asuntoBase(x.subject) === asuntoBase(m.subject);
      const thread: Turn[] = [...got.mails.filter((x) => x !== m && x.from_email === m.from_email && sameThread(x) && ms(x.date) < ms(m.date)).map((x) => ({ at: ms(x.date), us: false, text: recortar(clean(x), 900) })), ...sent.filter((x) => sameThread(x) && ms(x.date) < ms(m.date) && [...x.to, ...x.cc].some((t) => t.toLowerCase() === contact)).map((x) => ({ at: ms(x.date), us: true, text: recortar(ownWords(x), 900) }))].sort((a, b) => a.at - b.at).slice(-6);
      const domain = contact.split("@")[1] ?? "";
      // En un correo gratuito el dominio no dice nada de quién es la copia: ahí se contesta solo a quien escribió.
      const cc = (FREE_MAIL.test(contact) ? [] : m.cc).filter((x) => x.toLowerCase().endsWith(`@${domain}`) && x.toLowerCase() !== contact && !boxes.some((b) => b.toLowerCase() === x.toLowerCase())).slice(0, 5);
      const subject = s.lead ? leadSubject(s.lead) : /^\s*(re|rv)\s*:/i.test(m.subject) ? m.subject : `RE: ${m.subject || "(sin asunto)"}`;
      const it: Incoming = {
        channel: "correo", reference: refOf(m, got.account), account: got.account, contact, phone: s.lead?.phone ?? "", name: s.lead?.name || m.from_name, subject: m.subject, text: s.text, at: m.date, attachments: m.attachments.map((x) => x.name).filter((x) => !/^(?:image|logo|firma)[\w-]*\.(?:png|jpe?g|gif)$/i.test(x)), thread, mail: m, lead: !!s.lead,
        to: { para: [contact, ...cc].join(", "), asunto: subject, desde: got.account, ...(m.message_id && !s.lead ? { responde_a: m.message_id } : {}) },
      };
      // La página le entregó sola su cotización: no preguntó nada. Hacerle seguimiento es de la persona.
      if (s.lead?.quote) it.unclear = `se hizo la cotización ${s.lead.quote} en tu página web y no preguntó nada: falta el seguimiento`;
      // Después se le escribió con otro asunto (su factura, su despacho): puede que ya esté contestado.
      const later = done ? null : wroteAfter(m, others, contact);
      if (later) it.unclear = `después de este correo ya se le escribió «${recortar(later.subject, 70)}»: revisa si con eso quedó contestado`;
      // Escribió otra vez en la misma conversación: se contesta el último, que lo incluye en el hilo.
      if (newer && !opts.answered) { copies.push(it); continue; }
      // El mismo correo a dos casillas del negocio se contesta una vez.
      const key = `${contact}|${asuntoBase(m.subject)}|${hash(normalizar(s.text).replace(/\s+/g, " ").slice(0, 600))}`;
      if (taken.has(key)) { copies.push(it); continue; }
      taken.set(key, it);
      if (done) real.set(it.reference, ownWords(done));
      out.push(it);
    }
  }
  return { list: out.sort((a, b) => ms(a.at) - ms(b.at)), copies, real, failed };
}

const WEEK = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
/** Desde qué momento es un chat, por lo que muestra la lista («9:55», «Ayer», «lunes», «07-12-2026»). */
export function chatTime(t: string, now: Date): Date | null {
  const x = normalizar(t).trim();
  const day = (back: number) => { const d = new Date(now); d.setDate(d.getDate() - back); d.setHours(23, 59, 0, 0); return d; };
  const c = /^(\d{1,2}):(\d{2})(?:\s?([ap])\.?\s?m\.?)?$/.exec(x);
  if (c) { const d = new Date(now); const h = Number(c[1]) % (c[3] ? 12 : 24) + (c[3] === "p" ? 12 : 0); d.setHours(h, Number(c[2]), 0, 0); if (d.getTime() > now.getTime() + 60_000) d.setDate(d.getDate() - 1); return d; }
  if (/^(ayer|yesterday)$/.test(x)) return day(1);
  const w = WEEK.indexOf(x);
  if (w >= 0) return day(((now.getDay() - w + 7) % 7) || 7);
  const f = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(x);
  if (f) return new Date(Number(f[3]!.length === 2 ? `20${f[3]}` : f[3]), Number(f[2]) - 1, Number(f[1]), 23, 59);
  return null;
}

/** Los chats con mensajes sin leer que ya se pueden contestar. `settle`: segundos de calma desde el último. */
export function chatsToAnswer(list: WaChat[], since: string, now: Date, settle = 60): WaChat[] {
  const from = ms(since) || now.getTime();
  return list.filter((c) => {
    if (c.unread <= 0) return false;
    const at = chatTime(c.time, now);
    // La hora viene sin segundos: con menos de un minuto puede seguir escribiendo.
    return !!at && at.getTime() + 59_000 >= from && now.getTime() - at.getTime() >= settle * 1000;
  });
}
/** Los grupos que ya se vieron: no se vuelven a abrir, para que sigan sin leer en el teléfono. */
const GROUPS = "nucleo:wsp-grupos";
export const groups = {
  all(): string[] { try { return JSON.parse(window.localStorage.getItem(GROUPS) ?? "[]") as string[]; } catch { return []; } },
  add(name: string): void { try { window.localStorage.setItem(GROUPS, JSON.stringify([name, ...groups.all().filter((x) => x !== name)].slice(0, 200))); } catch { /* sin almacenamiento se vuelve a mirar */ } },
};
/** Un chat abierto → lo que falta contestar: todo lo que escribió desde la última respuesta del negocio. */
export function chatIncoming(name: string, msgs: WaMessage[], today: string): Incoming | null {
  let i = msgs.length;
  while (i > 0 && msgs[i - 1]!.who !== "nosotros") i -= 1;
  const tail = msgs.slice(i);
  if (msgs.length && !tail.length) return null;
  const text = tail.map((m) => m.text).join("\n").trim();
  const phone = /\p{L}/u.test(name) ? "" : name.replace(/\D/g, "");
  const media = !text || /^(?:\d{1,2}:\d{2}|foto|imagen|audio|video|sticker|documento|mensaje de voz)$/i.test(text);
  return {
    channel: "whatsapp", reference: `${normalizar(name)}|${today}|${hash(text || String(msgs.length))}`, account: "", contact: name, phone, name: phone ? "" : name, subject: "", text: text || "(mandó un audio, una foto o un archivo)", at: new Date().toISOString(), attachments: [],
    thread: msgs.slice(Math.max(0, i - 8), i).map((m) => ({ us: m.who === "nosotros", text: recortar(m.text, 600) })), to: { chat: name },
    ...(media ? { unclear: "mandó un audio, una foto o un archivo: hay que verlo en WhatsApp" } : tail.some((m) => m.who === "sin confirmar") ? { unclear: "no se distingue bien quién escribió cada mensaje" } : {}),
  };
}

/* ───────── Juntar los datos ───────── */

export interface Gathered {
  facts: string[]; approved: string[]; examples: ReplyExample[];
  /** Nombres de lo que va adjunto, y con qué parámetros se adjunta. */
  files: string[]; attach: Record<string, unknown>;
  /** Por qué no puede salir sin la persona. */
  blocks: string[];
  who: Known; quote: string | null;
}

const folios = (t: string) => [...t.matchAll(/(?:factura|boleta|gu[ií]a)\D{0,16}?(\d{1,8})\b/gi)].map((m) => Number(m[1]));
const COT = /\b(?:cot|cotizaci[oó]n)\s*(?:n[°ºo.]*\s*)?-?\s*(\d{2,6}[a-z]?)\b/i;

const WORDS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, par: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, docena: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100 };
/** La cantidad que leyó la IA, solo si el mensaje la dice. Una unidad no necesita decirse. */
export function saidQty(qty: number | null, text: string): number | null {
  if (!qty || qty === 1) return qty;
  const t = normalizar(text);
  return [...t.matchAll(/(?<![\w-])\d{1,3}(?:\.\d{3})+(?!\d)|(?<![\w-])\d+/g)].some((m) => Number(m[0].replace(/\./g, "")) === qty) || t.split(/[^a-z]+/).some((w) => WORDS[w] === qty) ? qty : null;
}

async function catalogFor(backend: Backend, text: string): Promise<Product[]> {
  const all = await ok(backend.searchProducts(""), [] as Product[]);
  return all.length <= 120 ? all : productsFor(backend, text, 40);
}

export async function gather(m: Incoming, r: Reading, products: Product[], c: AutoCtx, biz: Business): Promise<Gathered> {
  const { backend, settings } = c;
  const today = c.today ?? todayIso();
  const all = `${m.subject}\n${m.text}`;
  const who = await identify(backend, { email: m.channel === "correo" ? m.contact : "", phone: m.phone, name: r.company || m.name });
  const sure = isVerified(who);
  const g: Gathered = { facts: [], approved: [], examples: [], files: [], attach: {}, blocks: [], who, quote: null };
  const iva = biz.tax_enabled ? (biz.tax_rate_ppm ?? null) : null;
  const q = await backend.quoteDocSettings().catch(() => null);

  g.facts.push(`El negocio: ${[biz.name, biz.address ? `dirección ${biz.address}` : "", biz.phone ? `teléfono ${biz.phone}` : ""].filter(Boolean).join(", ")}.`);
  g.facts.push(who.customer ? `Quien escribe es ${sure ? "" : "probablemente "}el cliente ${who.customer.name}${sure && who.customer.credit_enabled ? `, con crédito a ${who.customer.payment_terms_days} días` : ""}.` : "Quien escribe no está entre los clientes: es alguien nuevo.");
  if (q?.terms.payment) g.facts.push(`Forma de pago habitual: ${q.terms.payment}.`);
  if (q?.terms.delivery) g.facts.push(`Entrega habitual: ${q.terms.delivery}.`);
  if (q?.terms.warranty) g.facts.push(`Garantía: ${q.terms.warranty}.`);

  /* Productos */
  const lines: { product: Product; qty: number | null; sure: boolean; said: string }[] = [];
  const lost: string[] = [];
  const heard = `${all}\n${m.thread.filter((t) => !t.us).map((t) => t.text).join("\n")}`;
  for (const x of r.items) {
    const it = { ...x, qty: saidQty(x.qty, heard) };
    const by = matchProduct(it.text, products);
    const sku = it.sku ? products.find((p) => p.sku.toLowerCase() === it.sku.toLowerCase()) : undefined;
    // El código escrito manda sobre lo que eligió la IA. Sin código, su elección es una recomendación.
    if (by?.sure) lines.push({ product: by.product, qty: it.qty, sure: true, said: it.text });
    else if (by && sku && sku.uid === by.product.uid) lines.push({ product: sku, qty: it.qty, sure: true, said: it.text });
    else if (sku) lines.push({ product: sku, qty: it.qty, sure: false, said: it.text });
    else if (by) lines.push({ product: by.product, qty: it.qty, sure: false, said: it.text });
    else if (it.text) lost.push(it.text);
  }
  if (!lines.length && !lost.length && (r.topic === "consulta" || r.topic === "cotizacion")) { const by = matchProduct(all, products); if (by) lines.push({ product: by.product, qty: null, sure: by.sure, said: by.product.name }); }
  const eta = await etaOf(backend, lines.filter((l) => l.product.on_hand_milli < (l.qty ?? 1) * 1000).map((l) => l.product.uid), today);
  for (const l of lines) g.facts.push(productFact(l.product, iva, l.qty, eta.get(l.product.uid) ?? null));
  const minus = lines.filter((l) => l.product.kind !== "servicio" && l.product.on_hand_milli < 0 && !eta.get(l.product.uid));
  if (minus.length) g.blocks.push(`el stock de ${minus.map((l) => l.product.name).join(", ")} está en negativo en NÚCLEO: corrige el inventario para poder decir si queda`);
  const unsure = lines.filter((l) => !l.sure);
  if (unsure.length) g.blocks.push(`no nombró un modelo exacto: le recomendé ${unsure.map((l) => l.product.name).join(", ")}`);
  if (lost.length) g.blocks.push(`no encuentro en tus productos: ${lost.slice(0, 4).join("; ")}`);

  /* Cotización */
  if (r.topic === "cotizacion") {
    const noQty = lines.filter((l) => !l.qty && l.product.kind !== "servicio");
    const noPrice = lines.filter((l) => l.product.price_minor <= 0);
    if (r.discount) g.blocks.push("pide un descuento o un mejor precio");
    if (r.credit && !(sure && who.customer!.credit_enabled)) g.facts.push("Pide crédito: se evalúa aparte; la compra es al contado.");
    if (!lines.length) { if (!lost.length) g.facts.push("Falta saber qué producto necesita: pregúntaselo."); }
    else if (noPrice.length) g.blocks.push(`sin precio de lista: ${noPrice.map((l) => l.product.name).join(", ")}`);
    else if (noQty.length) g.facts.push(`Falta saber cuántas unidades necesita de ${noQty.map((l) => l.product.name).join(", ")}: pregúntaselo y dile que con eso le envías la cotización.`);
    else if (!unsure.length && !lost.length) {
      const units = lines.reduce((n, l) => n + (l.product.kind === "servicio" ? 0 : l.qty!), 0);
      const net = lines.reduce((n, l) => n + l.product.price_minor * (l.qty ?? 1), 0);
      const total = net + (iva ? lines.reduce((n, l) => n + (l.product.taxable ? (l.product.price_minor * (l.qty ?? 1) * iva) / 1_000_000 : 0), 0) : 0);
      if (settings.quote_max_minor > 0 && total > settings.quote_max_minor) g.blocks.push(`la cotización suma ${pesos(total)}, más que tu tope de ${pesos(settings.quote_max_minor)}`);
      if (settings.quote_max_units > 0 && units > settings.quote_max_units) g.blocks.push(`son ${units} unidades, más que tu tope de ${settings.quote_max_units}`);
      if (c.dry) { g.facts.push(`Cotización por ${lines.map((l) => `${l.qty ?? 1} ${l.product.name}`).join(", ")}: neto ${pesos(net)}, total ${pesos(total)} IVA incluido, válida por 15 días.`); g.files.push("la cotización en PDF"); }
      else {
        const made = await makeQuote(m, r, lines.map((l) => ({ product: l.product, qty: l.qty ?? 1 })), who, c, today);
        g.quote = made.number;
        g.attach.cotizaciones = [made.number];
        g.files.push(`cotización ${made.number} en PDF`);
        g.facts.push(`Cotización ${made.number}${made.reused ? " (la misma que ya se le había hecho)" : ""} por ${lines.map((l) => `${l.qty ?? 1} ${l.product.name}`).join(", ")}: neto ${pesos(made.net)}, total ${pesos(made.total)} IVA incluido${made.until ? `, válida hasta el ${formatDate(made.until)}` : ""}.`);
      }
    }
  }

  /* Sus pedidos */
  if (r.topic === "estado" || r.topic === "pedido" || r.topic === "reclamo" || r.topic === "soporte") {
    if (sure) {
      const mine = (await ok(backend.deskOrders(null), [])).filter((o) => o.customer_name === who.customer!.name && o.commercial_state !== "anulada").slice(0, 4);
      mine.forEach((o) => g.facts.push(orderFact(o)));
      if (r.topic === "estado" && !mine.length) g.blocks.push(`${who.customer!.name} no tiene pedidos recientes`);
      if (r.topic === "estado" && mine.length && !mine[0]!.tracking && mine[0]!.shipping.state === "pendiente") g.blocks.push(`su pedido ${mine[0]!.number} todavía no se despacha`);
    } else if (r.topic === "estado") g.blocks.push("no reconozco a quien escribe por su correo o teléfono, así que no le doy datos de un pedido");
  }

  /* Documentos */
  const docs = new Set(r.docs);
  if (r.topic === "documento" && !docs.size) g.blocks.push("no me queda claro qué documento pide");
  for (const kind of docs) {
    if (kind === "datos_bancarios") {
      if (q?.bank.account) g.facts.push(`Datos para transferir: ${[q.bank.holder, q.bank.rut ? `RUT ${q.bank.rut}` : "", q.bank.bank, q.bank.account_type, `N° ${q.bank.account}`, q.bank.email].filter(Boolean).join(", ")}.`);
      else g.blocks.push("pide los datos para transferir y no están en Configuración → Cotizaciones");
    } else if (kind === "factura" || kind === "guia") {
      // Con «cotizacion» o «consulta» suele decir que necesita factura, no que se la manden.
      if (r.topic !== "documento" && r.topic !== "estado") continue;
      if (!sure) { g.blocks.push(`pide una ${kind === "guia" ? "guía" : "factura"} y no reconozco su correo o teléfono: no se la mando sin que lo confirmes`); continue; }
      const st = await ok(backend.siiStatus(), null);
      const mine = docsOf(who, await ok(backend.siiDocuments(400), []), st?.ambiente ?? "produccion").filter((d) => (kind === "guia" ? d.tipo === 52 : d.tipo !== 52));
      const asked = [...folios(all), Number(r.docNumber.replace(/\D/g, "")) || 0].filter(Boolean);
      const pick = asked.length ? mine.filter((d) => asked.includes(d.folio)) : mine.filter((d) => ms(today) - ms(d.fecha) < 60 * 86_400_000);
      if (!pick.length) { g.blocks.push(asked.length ? `pide la ${kind === "guia" ? "guía" : "factura"} ${asked[0]} y no es un documento vigente de ${who.customer!.name}` : `no veo una ${kind === "guia" ? "guía" : "factura"} de los últimos 60 días para ${who.customer!.name}`); continue; }
      if (!asked.length && pick.length > 1) { g.blocks.push(`tiene ${pick.length} documentos recientes (${pick.slice(0, 4).map((d) => d.folio).join(", ")}) y no dijo cuál`); continue; }
      const d = pick[0]!;
      const label = `${d.tipo_nombre} N° ${d.folio}`;
      g.facts.push(`${label} del ${formatDate(d.fecha)} por ${pesos(d.total_minor)}: va adjunta.`);
      g.files.push(`${label} en PDF`);
      if (m.channel === "correo") g.attach.facturas = [...((g.attach.facturas as string[] | undefined) ?? []), `${d.tipo}-${d.folio}`];
      else {
        const f = (await ok(backend.docList("sii", null, `${d.tipo}-${d.folio}`), null))?.entries.find((e) => !e.dir && /\.pdf$/i.test(e.name));
        if (f) g.attach.archivos = [...((g.attach.archivos as object[] | undefined) ?? []), { carpeta: "sii", archivo: f.name }];
        else g.blocks.push(`el PDF de la ${label} no está guardado`);
      }
    } else if (kind === "cotizacion") {
      if (r.topic === "cotizacion") continue;
      const num = COT.exec(all)?.[1] ?? "";
      const list = (await ok(backend.listQuotes(num || (who.customer?.name ?? "")), [])).filter((x) => x.status !== "anulada" && (num ? x.number.toLowerCase().includes(num.toLowerCase()) : true));
      const mine = sure ? list.filter((x) => x.customer_name === who.customer!.name) : [];
      if (!mine.length) g.blocks.push(`pide la cotización ${num || "que se le envió"} y no puedo comprobar que sea suya`);
      else { g.attach.cotizaciones = [mine[0]!.number]; g.files.push(`cotización ${mine[0]!.number} en PDF`); g.facts.push(`Cotización ${mine[0]!.number} del ${formatDate(mine[0]!.issue_date)} por ${pesos(mine[0]!.total_minor)}: va adjunta.`); }
    } else {
      // Fichas y certificados de ejemplo: solo de la carpeta que la persona marcó como pública.
      const what = kind === "ficha" ? "la ficha técnica" : "el certificado de ejemplo";
      if (!settings.share_folder) { g.blocks.push(`pide ${what} y no has elegido la carpeta de documentos que se pueden enviar`); continue; }
      const found = await sharedFile(backend, settings.share_folder, kind, lines.map((l) => l.product), products, all);
      if (!found) { g.blocks.push(`pide ${what}${lines[0] ? ` de ${lines[0].product.name}` : ""} y no está en «${settings.share_folder}»`); continue; }
      g.attach.archivos = [...((g.attach.archivos as object[] | undefined) ?? []), { carpeta: settings.share_folder, archivo: found }];
      g.files.push(found.split("/").pop()!);
      g.facts.push(`Va adjunto: ${found.split("/").pop()}.`);
    }
  }
  if (g.files.length > (m.channel === "whatsapp" ? 3 : 8)) g.blocks.push("son demasiados archivos para un solo mensaje");

  /* Lo que el negocio ya respondió */
  const saved = await ok(backend.libraryList("respuesta"), []);
  g.approved = saved.filter((x) => x.body.aprobado === true && !/\{[a-z0-9_]+\}/.test(String(x.body.texto)) && (!x.body.canal || x.body.canal === "ambos" || x.body.canal === m.channel) && !(typeof x.body.vence === "string" && x.body.vence && x.body.vence < today)).map((x) => `${x.about || x.name}: ${String(x.body.texto).replace(/\s*\n\s*/g, " ").slice(0, 600)}`);
  g.examples = await ok(backend.replyExamplesFind(all, m.contact, m.channel, 3), []);
  return g;
}

/** El archivo público que calza con lo pedido, por su nombre. */
async function sharedFile(backend: Backend, folder: string, kind: "ficha" | "certificado", asked: Product[], products: Product[], text: string): Promise<string | null> {
  const list = (await ok(backend.docList(folder, null, null), null))?.entries ?? [];
  const deep = await Promise.all(list.filter((e) => e.dir).slice(0, 12).map((e) => ok(backend.docList(folder, e.name, null), null).then((d) => (d?.entries ?? []).filter((x) => !x.dir).map((x) => (x.name.includes("/") ? x.name : `${e.name}/${x.name}`)))));
  const files = [...list.filter((e) => !e.dir).map((e) => e.name), ...deep.flat()].filter((f) => /\.(pdf|docx?|png|jpe?g)$/i.test(f));
  const isCert = (f: string) => /certificad/i.test(normalizar(f));
  const pool = files.filter((f) => (kind === "certificado" ? isCert(f) : !isCert(f)));
  const want = asked.length ? asked : [matchProduct(text, products)?.product].filter((p): p is Product => !!p);
  for (const p of want) {
    const hits = pool.map((f) => ({ f, m: matchProduct(f.split("/").pop()!.replace(/[_.]/g, " "), [p]) })).filter((x) => x.m).map((x) => x.f);
    // Entre varias: la del modelo exacto («RC-51H» no es «RC-51»), la que dice «ficha» y la de nombre más corto.
    const suffix = codesIn(p.name)[0]?.suffix ?? "";
    const exact = (f: string) => Number(codesIn(f.split("/").pop()!.replace(/[_.]/g, " ")).some((x) => x.suffix === suffix));
    if (hits.length) return hits.sort((a, b) => exact(b) - exact(a) || Number(/ficha/i.test(b)) - Number(/ficha/i.test(a)) || a.length - b.length)[0]!;
  }
  return kind === "certificado" ? (pool.find((f) => /ejemplo|muestra/i.test(f)) ?? null) : null;
}

/** Crea y emite la cotización, o reutiliza la misma si se le hizo hace poco. */
async function makeQuote(m: Incoming, r: Reading, lines: { product: Product; qty: number }[], who: Known, c: AutoCtx, today: string): Promise<{ number: string; net: number; total: number; until: string | null; reused: boolean }> {
  const { backend } = c;
  const name = who.customer && isVerified(who) ? who.customer.name : r.company || r.name || m.name || m.contact;
  const same = (d: QuoteDetail) => d.lines.length === lines.length && lines.every((l) => d.lines.some((x) => x.product_uid === l.product.uid && x.qty_milli === l.qty * 1000 && x.unit_price_minor === l.product.price_minor));
  for (const s of (await ok(backend.listQuotes(name), [])).filter((x) => x.customer_name === name && x.status !== "anulada" && x.issue_date >= addDays(today, -10)).slice(0, 4)) {
    const d = await ok(backend.quote(s.uid), null as QuoteDetail | null);
    if (d && same(d)) return { number: d.number, net: d.totals.net_minor, total: d.total_minor, until: d.valid_until, reused: true };
  }
  const args: Record<string, unknown> = { ...(who.customer && isVerified(who) ? { cliente: who.customer.rut || who.customer.name } : { prospecto: name }), lineas: lines.map((l) => ({ producto: l.product.sku || l.product.name, cantidad: l.qty })), ...(r.rut && !isVerified(who) ? { observaciones: `RUT informado: ${r.rut}` } : {}) };
  const a = await c.exec("crear_cotizacion", args);
  if (a.isError) throw new Error(a.content[0]?.text ?? "no se pudo crear la cotización");
  const q = a.data as QuoteDetail;
  const b = await c.exec("emitir_cotizacion", { cotizacion: q.number });
  if (b.isError) throw new Error(b.content[0]?.text ?? "no se pudo emitir la cotización");
  return { number: q.number, net: q.totals.net_minor, total: q.total_minor, until: q.valid_until, reused: false };
}

/* ───────── Un mensaje, de principio a fin ───────── */

export interface Outcome {
  topic: Topic; state: "enviada" | "espera" | "omitida" | "fallo"; why: string;
  answer: string; tool: string; args: Record<string, unknown>; facts: string[]; files: string[];
  engine: string; cost: number; customer_uid: string | null;
}
const LABEL: Partial<Record<Topic, string>> = {
  pedido: "es una compra o una orden de compra", pago: "avisa un pago", soporte: "es un problema con un equipo", reclamo: "es un reclamo", proveedor: "parece de un proveedor", otro: "no calza con lo que contesto solo", publico: "es de Mercado Público",
};
const why = (b: string[]) => { const t = b.join("; "); return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : ""; };

/** Lo que se sabe de un mensaje antes de trabajarlo: a quién y con qué se le contesta. */
const seed = (m: Incoming): Outcome => ({ topic: "otro", state: "espera", why: "", answer: "", tool: m.channel === "whatsapp" ? "whatsapp_enviar" : m.lead ? "enviar_correo" : "correo_responder", args: { ...m.to }, facts: [], files: [], engine: "", cost: 0, customer_uid: null });

/** Decide, redacta y revisa. No envía: devuelve qué corresponde hacer. */
export async function workOut(m: Incoming, c: AutoCtx): Promise<Outcome> {
  const { backend, brain, settings } = c;
  const out = seed(m);
  if (m.unclear) return { ...out, why: why([m.unclear]) };
  if (isClosing(m.text) && !m.attachments.length) return { ...out, topic: "cierre", state: "omitida", why: "Agradece o confirma: no espera respuesta." };
  const pub = settings.skip_public && isPublicBuying(`${m.subject}\n${m.text}\n${m.attachments.join(" ")}\n${m.thread.map((t) => t.text).join("\n")}`, m.channel === "correo" ? m.contact : "");
  if (pub) return { ...out, topic: "publico", why: why([LABEL.publico!]) };

  c.onStep?.("leyendo");
  const products = await catalogFor(backend, `${m.subject}\n${m.text}`);
  const pre = await identify(backend, { email: m.channel === "correo" ? m.contact : "", phone: m.phone });
  const read = await brain.read({ channel: m.channel, subject: m.subject, text: m.text, thread: m.thread, known: !!pre.customer }, products.filter((p) => p.sku).map((p) => ({ sku: p.sku, name: p.name })));
  const r = read.value;
  out.topic = r.topic; out.cost += read.cost; out.engine = read.engine;
  if ((r.topic === "cierre" || r.topic === "spam") && r.confidence >= 0.7) return { ...out, state: "omitida", why: r.topic === "spam" ? "Es publicidad." : "Agradece o confirma: no espera respuesta." };
  if (r.topic === "proveedor" && r.confidence >= 0.7) return { ...out, why: why([LABEL.proveedor!]) };

  c.onStep?.("buscando los datos");
  const biz = await backend.business();
  const g = await gather(m, r, products, c, biz);
  out.facts = g.facts; out.files = g.files; out.customer_uid = isVerified(g.who) ? g.who.customer!.uid : null;
  out.args = { ...m.to, ...g.attach };
  const blocks = [...g.blocks];
  if (r.upset && r.topic !== "reclamo") blocks.push("está molesto");
  if (LABEL[r.topic]) blocks.unshift(LABEL[r.topic]!);
  else if (!settings.topics.includes(r.topic)) blocks.unshift("ese tema elegiste contestarlo tú");
  if (r.confidence < 0.6) blocks.push("no estoy seguro de qué pide");
  if (m.attachments.length && (r.topic === "cotizacion" || r.topic === "consulta")) blocks.push(`trae un adjunto que no leí (${m.attachments.slice(0, 2).join(", ")})`);

  c.onStep?.("redactando");
  const seen = new Grounding();
  const own = [biz.name, biz.legal_name, biz.rut, biz.address, biz.phone, biz.email].filter((x): x is string => !!x);
  [m.subject, m.text, ...m.thread.map((t) => t.text), ...g.facts, ...g.approved, ...g.files, ...own].forEach((t) => seen.add(t));
  const tone = (await ok(backend.assistantStatus(), null))?.tone ?? "";
  const ask = { channel: m.channel, topic: r.topic, message: `${m.subject && !m.lead ? `${m.subject}\n` : ""}${m.text}`, thread: m.thread, who: r.name || m.name, facts: g.facts, approved: g.approved, examples: g.examples, files: g.files, tone };
  let d: Draft | null = null;
  let fix = "";
  let doubt: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    if (c.stopped()) throw new Error("Se detuvo la tarea.");
    const w = await brain.write({ ...ask, ...(fix ? { fix } : {}) });
    out.cost += w.cost; out.engine = w.engine; d = w.value;
    if (!d.text) { fix = "la respuesta llegó vacía"; continue; }
    const v = reviewReply(d.text, { channel: m.channel, seen, ivaPpm: biz.tax_enabled ? (biz.tax_rate_ppm ?? null) : null, own });
    const odd = promises(d.text, g, r);
    doubt = [...v.hard, ...v.soft, ...odd, ...(d.blocked ? ["trae cifras o enlaces sin respaldo"] : [])];
    if (!doubt.length) break;
    fix = doubt.join("; ");
  }
  out.answer = d?.text ?? "";
  if (!out.answer) return { ...out, why: why([...blocks, "no se pudo redactar"]) };
  blocks.push(...doubt);
  if (d!.missing.length) blocks.push(`falta un dato: ${d!.missing.join(", ")}`);
  if (!brain.check && d!.confidence < 0.8) blocks.push("la IA no quedó segura de la respuesta");

  if (!blocks.length && brain.check) {
    c.onStep?.("revisando");
    const v = await brain.check({ message: ask.message, facts: g.facts, approved: g.approved, answer: out.answer, files: g.files });
    out.cost += v.cost;
    if (!v.value.ok) blocks.push(v.value.why || "la revisión no la aprobó");
  }
  out.why = why(blocks);
  out.state = blocks.length ? "espera" : "enviada";
  return out;
}

/** Cosas que el programa puede notar en el texto sin depender de la IA. */
export function promises(t: string, g: Pick<Gathered, "files" | "facts" | "approved">, r: Pick<Reading, "topic">): string[] {
  const x = normalizar(t);
  const out: string[] = [];
  const facts = normalizar([...g.facts, ...g.approved].join(" "));
  if (/\b(?:adjunt[oa]s?|adjuntamos|adjunto|te mando el pdf|va adjunt)/.test(x) && !g.files.length) out.push("dice que adjunta algo y no hay ningún archivo");
  if (g.files.length && !/adjunt|envi|mand|archivo|pdf|aqui (?:va|esta)|le dejo/.test(x)) out.push(`no menciona lo que va adjunto (${g.files.join(", ")})`);
  for (const w of ["descuento", "gratis", "devolucion", "reembolso", "credito"]) if (new RegExp(`\\b${w}`).test(x) && !facts.includes(w)) out.push(`habla de «${w}» y eso no está en los datos`);
  if (/\b(?:reserv(?:o|amos|ado)|le guardo|te guardo|apartamos)\b/.test(x) && !/reserv/.test(facts)) out.push("promete una reserva");
  void r;
  return out;
}

/* ───────── La ronda ───────── */

export interface RoundReport { answered: number; waiting: number; skipped: number; failed: string[]; cost: number }

const blankRow = (m: Incoming): AutoReply => ({
  uid: "", channel: m.channel, reference: m.reference, account: m.account, contact: m.contact, contact_name: m.name, customer_uid: null, subject: m.subject, question: m.text, topic: "otro", state: "trabajando", why: "", answer: "", call: "", facts: "", files: "", engine: "", cost_nano: 0,
  received_at: m.at, created_at: "", decided_at: null, decided_by: "", verdict: "", fixed: "",
});

/** ¿Alguien lo contestó mientras se redactaba, o siguió escribiendo? */
async function stillWaiting(m: Incoming, c: AutoCtx): Promise<string | Incoming | null> {
  if (m.channel === "correo") {
    const st = await c.backend.mailStatus();
    const boxes = [st.from_email, ...st.extra_inboxes.map((x) => x.email)].filter(Boolean);
    const sent = await sentByUs(c.backend, boxes, { to: m.contact, days: 7, limit: 20 });
    if (sent.failed.some((b) => b === m.account || b === st.from_email)) return "no pude comprobar si ya se le había contestado";
    if (answeredBy(m.mail!, sent.mails, m.lead ? m.contact : undefined)) return "ya se le contestó";
    const ours = await repliedHere(c.backend);
    const later = wroteAfter(m.mail!, sent.mails.filter((x) => !ours(x)), m.contact);
    return later ? `recién se le escribió «${recortar(later.subject, 70)}»: revisa si con eso quedó contestado` : null;
  }
  const r = await c.exec("whatsapp_leer", { chat: m.contact, marcar_leido: true, limite: 30 });
  if (r.isError) return r.content[0]?.text ?? "no pude volver a mirar el chat";
  const now = chatIncoming(m.contact, (r.data as { messages: WaMessage[] }).messages, c.today ?? todayIso());
  return !now ? "ya se le contestó" : now.reference !== m.reference ? now : null;
}

/** Trabaja un mensaje y deja anotado qué pasó. */
export async function handle(m: Incoming, c: AutoCtx, again = 0): Promise<AutoReply | null> {
  const row = await c.backend.autoReplyOpen(blankRow(m));
  if (!row) return null;
  const put = (o: { state: AutoReply["state"]; why?: string }, base: Outcome | null) => {
    const x = { ...(base ?? seed(m)), ...o };
    return c.backend.autoReplySave({ ...row, topic: x.topic, state: x.state, why: x.why, answer: x.answer, call: x.tool ? JSON.stringify({ tool: x.tool, args: x.args }) : "", facts: x.facts.join("\n"), files: x.files.join(", "), engine: x.engine, cost_nano: Math.round(x.cost), customer_uid: x.customer_uid });
  };
  let o: Outcome | null = null;
  try {
    o = await workOut(m, c);
    if (o.state !== "enviada") {
      const saved = await put({ state: o.state }, o);
      if (o.topic === "publico" && c.settings.public_to) await c.backend.teamNoteSend(c.settings.public_to, `${m.name || m.contact} escribió por ${m.channel === "correo" ? "correo" : "WhatsApp"}${m.subject ? ` («${recortar(m.subject, 80)}»)` : ""}: ${recortar(m.text.replace(/\s+/g, " "), 300)}`, "Mercado Público").catch(() => undefined);
      return saved;
    }
    await put({ state: "trabajando" }, o);
    const gone = await stillWaiting(m, c);
    if (gone && typeof gone !== "string") {
      // En WhatsApp se escribe por partes: se contesta todo junto. Si no para, lo ve la persona.
      if (again >= 2) return await put({ state: "espera", why: "Siguió escribiendo mientras le respondía." }, o);
      await put({ state: "omitida", why: "Siguió escribiendo: se le contesta todo junto." }, o);
      return await handle(gone, c, again + 1);
    }
    if (gone) return await put({ state: gone === "ya se le contestó" ? "omitida" : "espera", why: why([gone]) }, o);
    if (c.stopped()) return await put({ state: "espera", why: "La detuviste antes de enviarla." }, o);
    try { await c.backend.autoReplySend(row.uid); } catch (e) { return await put({ state: "espera", why: why([errorMessage(e)]) }, o); }
    c.onStep?.("enviando");
    const r = await c.exec(o.tool, { ...o.args, texto: o.answer }).catch((e) => ({ content: [{ type: "text" as const, text: errorMessage(e) }], isError: true }));
    const said = r.content.map((x) => x.text).join("\n");
    return await put(r.isError ? { state: "fallo", why: `No salió: ${said}`.slice(0, 500) } : { state: "enviada", why: /No se pudo adjuntar/.test(said) ? said.slice(0, 400) : "" }, o);
  } catch (e) {
    return await put({ state: "fallo", why: `No se pudo contestar: ${errorMessage(e)}`.slice(0, 500) }, o).catch(() => null);
  }
}

/** Una vuelta: lo que falta contestar en los canales encendidos. */
export async function autoRound(c: AutoCtx, on: { mail: boolean; whatsapp: boolean; /** Los correos ya leídos en esta vuelta. */ read?: Awaited<ReturnType<typeof pendingMails>> }, max = 12): Promise<RoundReport> {
  const rep: RoundReport = { answered: 0, waiting: 0, skipped: 0, failed: [], cost: 0 };
  const count = (r: AutoReply | null) => { if (!r) return; rep.cost += r.cost_nano; if (r.state === "enviada") rep.answered += 1; else if (r.state === "espera" || r.state === "fallo") rep.waiting += 1; else rep.skipped += 1; };
  let left = max;
  if (on.mail && !c.stopped()) {
    c.onStep?.("revisando los correos");
    const p = on.read ?? await pendingMails(c);
    rep.failed.push(...p.failed);
    for (const m of p.copies) { const row = await c.backend.autoReplyOpen(blankRow(m)); if (row) await c.backend.autoReplySave({ ...row, state: "omitida", why: "Es copia de otro mensaje de la misma persona: se contesta uno solo." }); }
    for (const m of p.list) { if (c.stopped() || left <= 0) break; left -= 1; count(await handle(m, c)); }
  }
  if (on.whatsapp && !c.stopped() && left > 0) {
    c.onStep?.("revisando WhatsApp");
    const l = await c.exec("whatsapp_chats", { solo_no_leidos: true, limite: 40 });
    if (l.isError) rep.failed.push(`WhatsApp: ${l.content[0]?.text ?? "no se pudo leer"}`);
    else for (const chat of chatsToAnswer((l.data as WaChat[]) ?? [], c.settings.whatsapp_since, new Date()).filter((x) => !groups.all().includes(x.name))) {
      if (c.stopped() || left <= 0) break;
      left -= 1;
      const r = await c.exec("whatsapp_leer", { chat: chat.name, marcar_leido: true, limite: 30 });
      if (r.isError) { rep.failed.push(`WhatsApp de ${chat.name}: ${r.content[0]?.text ?? "no se pudo abrir"}`); continue; }
      const got = r.data as { messages: WaMessage[]; group?: boolean };
      // En un grupo no se contesta: lo que se diga ahí lo leen todos.
      if (got.group) { groups.add(chat.name); continue; }
      const m = chatIncoming(chat.name, got.messages, c.today ?? todayIso());
      if (m) count(await handle(m, c));
    }
  }
  return rep;
}

/* ───────── Ensayo ───────── */

export interface Rehearsal { m: Incoming; real: string; out: Outcome }
/** Contesta mensajes que la persona ya contestó, sin enviar nada, para comparar. */
export async function rehearse(c: AutoCtx, max: number, onOne: (r: Rehearsal) => void): Promise<number> {
  const p = await pendingMails(c, { answered: true, since: new Date(Date.now() - 30 * 86_400_000).toISOString(), days: 30 });
  let n = 0;
  for (const m of p.list.reverse()) {
    if (n >= max || c.stopped()) break;
    if (isClosing(m.text) || (c.settings.skip_public && isPublicBuying(`${m.subject}\n${m.text}\n${m.attachments.join(" ")}`, m.contact))) continue;
    onOne({ m, real: p.real.get(m.reference) ?? "", out: await workOut(m, { ...c, dry: true }) });
    n += 1;
  }
  return n;
}
