// WhatsApp por WhatsApp Web en el Navegador de NÚCLEO. Aquí está lo que las herramientas de
// WhatsApp hacen sobre la página: abrirla, leer la lista de chats, abrir un chat con el buscador,
// escribir en el cuadro de mensaje y pulsar «Enviar». No hay puente ni servicio aparte: es la misma
// página que vería la persona, y cada paso se comprueba leyendo la página otra vez.
//
// La página se reconoce por lo que muestra (rótulos en español o en inglés), no por su código
// interno, que cambia seguido. Si un paso no se puede comprobar, se dice; nunca se da por hecho.
import type { Backend } from "../data/backend";
import type { BrowserControl, BrowserRead } from "../data/types";

export const WHATSAPP_URL = "https://web.whatsapp.com/";

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Esperas entre pasos (ms). Las pruebas las dejan en cero. */
export const waits = { step: 1200, open: 1800, sent: 1500, file: 2500, load: 1500, loadTries: 20 };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const digits = (s: string) => s.replace(/\D/g, "");

/** Hora o día con que WhatsApp Web fecha un chat o un mensaje: «9:55 a.m.», «Ayer», «lunes», «07-12-2026». */
const TIME = /^(?:\d{1,2}:\d{2}(?:\s?[ap]\.?\s?m\.?)?|ayer|hoy|yesterday|today|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})$/i;
const CLOCK_END = /(\d{1,2}:\d{2}(?:\s?[ap]\.?\s?m\.?)?)$/i;
const UNREAD = /^(\d+)\s+(?:mensajes?\s+no\s+le[ií]dos?|unread\s+messages?)$/i;
const LIST_END = /^(?:las llamadas y videollamadas|tus mensajes personales est[aá]n cifrados|your personal messages are end-to-end|calls and video calls)/i;
const SECTION = /^(?:chats|contactos|contacts|mensajes|messages|grupos en com[uú]n)$/i;
const SEARCH = /buscar|search/i;
const COMPOSER = /mensaje|message/i;
const SEND = /^(?:enviar|send)$/i;
// La vista previa de un archivo trae su propio botón, y su texto cambia con las versiones de WhatsApp
// Web: «Enviar», «Enviar 1 seleccionado», «Send 2 selected». Se reconoce por cómo empieza y porque
// apareció después de entregar el archivo (los controles que ya estaban conservan su número).
const SEND_FILE = /^(?:enviar|send)(?:\s|$)/i;
const CLOSE = /^(?:cerrar|close)$/i;
const DISCARD = /^(?:descartar|discard)$/i;
const NOT_LINKED = /vincula|escanea|c[oó]digo qr|scan|link a device|inicia sesi[oó]n|log in/i;

export interface WaChat { name: string; time: string; preview: string; unread: number }

/** Los chats que muestra la lista de WhatsApp Web (o los resultados del buscador), en su orden. */
export function parseChats(text: string, onlySection = false): WaChat[] {
  let lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const end = lines.findIndex((l) => LIST_END.test(l));
  if (end >= 0) lines = lines.slice(0, end);
  if (onlySection) {
    // Con el buscador en uso valen solo los resultados bajo «Chats» (no los mensajes que calzan).
    const a = lines.findIndex((l) => /^chats$/i.test(l));
    if (a < 0) return [];
    const rest = lines.slice(a + 1);
    const b = rest.findIndex((l) => SECTION.test(l));
    lines = b >= 0 ? rest.slice(0, b) : rest;
  }
  const out: WaChat[] = [];
  for (let i = 1; i < lines.length; i++) {
    const name = lines[i - 1]!;
    if (!TIME.test(lines[i]!) || TIME.test(name) || /^\d+$/.test(name) || UNREAD.test(name)) continue;
    const before = i >= 2 ? UNREAD.exec(lines[i - 2]!) : null;
    // La línea siguiente es el último mensaje, salvo que ya sea el nombre del chat que sigue.
    const next = lines[i + 1] ?? "";
    const preview = !next || TIME.test(next) || UNREAD.test(next) || TIME.test(lines[i + 2] ?? "") ? "" : next;
    const count = preview && /^\d+$/.test(lines[i + 2] ?? "") ? Number(lines[i + 2]) : 0;
    out.push({ name, time: lines[i]!, preview, unread: before ? Number(before[1]) : count });
  }
  return out;
}

/** ¿Ese chat de la lista es el que se pidió? Por teléfono (con o sin código de país) o por nombre. */
export function chatMatches(name: string, ref: string): boolean {
  const d = digits(ref);
  const phoneRef = d.length >= 6 && !/[a-záéíóúñ]/i.test(ref);
  if (phoneRef) {
    const n = digits(name);
    return n.length >= 6 && !/[a-záéíóúñ]/i.test(name) && (n === d || n.endsWith(d) || (n.length >= 8 && d.endsWith(n)));
  }
  const a = norm(name), b = norm(ref);
  return !!b && (a === b || a.includes(b));
}

/** Cómo escribir la búsqueda: el nombre tal cual, o el teléfono de las formas en que WhatsApp lo muestra. */
export function searchQueries(ref: string): string[] {
  const d = digits(ref);
  if (d.length < 6 || /[a-záéíóúñ]/i.test(ref)) return [ref.trim()];
  const last8 = d.slice(-8);
  return [...new Set([d.length >= 8 ? `${last8.slice(0, 4)} ${last8.slice(4)}` : d, d.length > 8 ? last8 : "", d, ref.trim()].filter(Boolean))];
}

interface View { read: BrowserRead; text: string; controls: BrowserControl[] }
async function look(backend: Backend): Promise<View> {
  const read = await backend.browserRead();
  const frames = read.page.frames ?? [];
  return { read, text: frames.map((f) => f.text).join("\n"), controls: frames.flatMap((f) => f.controls) };
}
const isWhatsApp = (url: string) => { try { return new URL(url).hostname === "web.whatsapp.com"; } catch { return false; } };
const searchBox = (v: View) => v.controls.find((c) => c.k === "campo" && SEARCH.test(c.l)) ?? null;
const composer = (v: View, search: number | null) => v.controls.find((c) => c.k === "campo" && c.n !== search && COMPOSER.test(c.l)) ?? null;
const sendButton = (v: View) => v.controls.find((c) => c.k === "botón" && SEND.test(c.l) && !c.d) ?? null;
/** El botón que envía la vista previa del archivo: uno que empieza con «Enviar» y no estaba antes. */
const previewSend = (v: View, known: Set<number>) => v.controls.find((c) => c.k === "botón" && !c.d && !known.has(c.n) && SEND_FILE.test(c.l)) ?? null;

/**
 * Cierra la vista previa de un archivo que no se envió, para que no se vaya pegado al mensaje
 * siguiente. Devuelve una frase para el aviso: qué pasó con la vista previa.
 */
async function discardPreview(backend: Backend, known: Set<number>): Promise<string> {
  const fresh = (v: View, re: RegExp) => v.controls.find((c) => c.k === "botón" && !c.d && !known.has(c.n) && re.test(c.l));
  let v = await look(backend);
  const close = fresh(v, CLOSE);
  if (!close) return previewSend(v, known) ? ". La vista previa quedó abierta en WhatsApp Web: ciérrala antes de escribir otro mensaje" : "";
  const done = await backend.browserAct("clic", close.n, null, false);
  if (!done.result.error) {
    await pause(waits.step);
    v = await look(backend);
    // WhatsApp Web pregunta «¿Quieres descartar la selección?».
    const sure = fresh(v, DISCARD);
    if (sure) { await backend.browserAct("clic", sure.n, null, false); await pause(waits.step); v = await look(backend); }
  }
  return fresh(v, CLOSE) || previewSend(v, known)
    ? ". La vista previa quedó abierta en WhatsApp Web: ciérrala antes de escribir otro mensaje"
    : ". Cerré la vista previa sin enviar el archivo";
}

/** Deja WhatsApp Web en la lista de chats, sin chat abierto y con el buscador vacío. */
async function ensureList(backend: Backend): Promise<{ view: View; search: number }> {
  const st = await backend.browserState();
  let fresh = !st.open || !isWhatsApp(st.url);
  if (!fresh) {
    const v = await look(backend);
    const s = searchBox(v);
    // Con un chat abierto la lista y la conversación van mezcladas en el texto: se parte de cero.
    if (!s || composer(v, s.n)) fresh = true;
    else {
      if (s.v) { await backend.browserAct("escribir", s.n, "", false); await pause(waits.step); return { view: await look(backend), search: s.n }; }
      return { view: v, search: s.n };
    }
  }
  const opened = await backend.browserOpen(WHATSAPP_URL, null);
  if (!opened.open) throw new Error("No se pudo abrir el Navegador de NÚCLEO.");
  let last: View | null = null;
  for (let i = 0; i < waits.loadTries; i++) {
    await pause(waits.load);
    last = await look(backend).catch(() => null);
    const s = last ? searchBox(last) : null;
    if (last && s) return { view: last, search: s.n };
  }
  if (last && NOT_LINKED.test(last.text)) throw new Error("WhatsApp Web no está vinculado en el Navegador de NÚCLEO. La persona lo vincula una vez: abre WhatsApp Web (Configuración → Integraciones → WhatsApp → «Abrir WhatsApp Web») y escanea el código con su teléfono (WhatsApp → Dispositivos vinculados).");
  throw new Error("WhatsApp Web no terminó de cargar en el Navegador de NÚCLEO. Intenta de nuevo en un momento; si sigue igual, la persona lo revisa en Configuración → Integraciones → WhatsApp.");
}

export interface WaList { chats: WaChat[]; hidden: number }

/** La lista de chats recientes. Los chats excluidos por la persona no se entregan. */
export async function listChats(backend: Backend, ignore: string[]): Promise<WaList> {
  const { view } = await ensureList(backend);
  const all = parseChats(view.text);
  const chats = all.filter((c) => !isIgnored(c.name, ignore));
  return { chats, hidden: all.length - chats.length };
}

/** ¿Ese chat está excluido por la persona? Por teléfono (con o sin código de país) o por el nombre del contacto. */
export function isIgnored(nameOrPhone: string, ignore: string[]): boolean {
  if (/\p{L}/u.test(nameOrPhone)) return ignore.some((n) => !/^\d+$/.test(n) && norm(n) === norm(nameOrPhone));
  const d = digits(nameOrPhone);
  return d.length >= 8 && ignore.some((n) => /^\d+$/.test(n) && (n === d || n.endsWith(d) || d.endsWith(n)));
}

export interface WaOpen { chat: WaChat; before: View; after: View; search: number; composer: BrowserControl }
export class UnreadChat extends Error {
  constructor(public chat: WaChat) { super(`El chat de ${chat.name} tiene ${chat.unread} ${chat.unread === 1 ? "mensaje sin leer" : "mensajes sin leer"}.`); }
}

/**
 * Abre un chat con el buscador de WhatsApp Web y comprueba que el chat abierto es el pedido.
 * `allowUnread`: abrir un chat con mensajes sin leer los marca como leídos en el teléfono; sin ese
 * permiso se devuelve [`UnreadChat`] con lo que se alcanza a ver desde la lista.
 */
export async function openChat(backend: Backend, ref: string, allowUnread: boolean): Promise<WaOpen> {
  const { search } = await ensureList(backend);
  let before: View | null = null;
  let found: WaChat | null = null;
  let used = "";
  for (const q of searchQueries(ref)) {
    const r = await backend.browserAct("escribir", search, q, false);
    if (r.result.error) throw new Error(`No pude escribir en el buscador de WhatsApp Web: ${r.result.error}.`);
    await pause(waits.step);
    before = await look(backend);
    const results = parseChats(before.text, true);
    const hits = results.filter((c) => chatMatches(c.name, ref));
    if (hits.length > 1 && !hits.every((h) => norm(h.name) === norm(hits[0]!.name))) throw new Error(`Varios chats coinciden con «${ref}»: ${hits.slice(0, 6).map((h) => h.name).join("; ")}. Indica el teléfono o el nombre completo.`);
    if (hits.length && results[0] && chatMatches(results[0].name, ref)) { found = results[0]; used = q; break; }
    if (hits.length) throw new Error(`«${ref}» aparece en WhatsApp Web, pero no como primer resultado (${results[0]?.name ?? "?"} va antes). Indica el teléfono o el nombre completo.`);
  }
  if (!found || !before) {
    await backend.browserAct("escribir", search, "", false).catch(() => undefined);
    throw new Error(`No encuentro un chat de «${ref}» en WhatsApp Web. Revisa el nombre o el teléfono con whatsapp_chats.`);
  }
  if (found.unread > 0 && !allowUnread) {
    await backend.browserAct("escribir", search, "", false).catch(() => undefined);
    throw new UnreadChat(found);
  }
  const r = await backend.browserAct("escribir", search, used, true);
  if (r.result.error) throw new Error(`No pude abrir el chat en WhatsApp Web: ${r.result.error}.`);
  await pause(waits.open);
  let after = await look(backend);
  let box = composer(after, search);
  if (!box) { await pause(waits.open); after = await look(backend); box = composer(after, search); }
  if (!box) throw new Error(`El chat de «${found.name}» no se abrió en WhatsApp Web (no aparece el cuadro de mensaje). Vuelve a intentarlo.`);
  // El cuadro de mensaje dice para quién es («Escribir un mensaje para …»). Si no lo dice, el nombre
  // tiene que venir en lo que apareció al abrir.
  const label = box.l.replace(/^.*?(?:mensaje|message)\s*(?:para|to)?\s*/i, "");
  const named = !!norm(label) && (chatMatches(label, found.name) || chatMatches(found.name, label));
  const header = newLines(before.text, after.text).some((l) => norm(l) === norm(found!.name));
  if (!named && !(norm(label) === "" && header)) throw new Error(`No pude comprobar que el chat abierto en WhatsApp Web es el de «${found.name}» (el cuadro dice «${box.l}»). No se escribió nada.`);
  return { chat: found, before, after, search, composer: box };
}

/** Líneas que aparecieron entre dos lecturas (lo que se abrió), en su orden. */
export function newLines(before: string, after: string): string[] {
  const seen = new Map<string, number>();
  for (const l of before.split("\n")) { const k = l.trim(); if (k) seen.set(k, (seen.get(k) ?? 0) + 1); }
  const out: string[] = [];
  for (const l of after.split("\n")) {
    const k = l.trim();
    if (!k) continue;
    const n = seen.get(k) ?? 0;
    if (n > 0) seen.set(k, n - 1); else out.push(k);
  }
  return out;
}

/**
 * ¿El chat abierto es un grupo? El cuadro de mensaje lo dice («…al grupo Familia»), y si no, el
 * encabezado: la lista de participantes termina en «Tú». Un nombre como «Grupo Andes SpA» no cuenta.
 */
export function isGroup(open: Pick<WaOpen, "chat" | "before" | "after" | "composer">): boolean {
  const name = norm(open.chat.name);
  if (/\b(?:grupo|group|comunidad|community)\b/.test(norm(open.composer.l).split(name).join(" "))) return true;
  const lines = newLines(open.before.text, open.after.text);
  const top = lines.slice(Math.max(0, lines.findIndex((l) => norm(l) === name))).slice(1, 6);
  if (top.some((l) => /info\S* del? (?:grupo|la comunidad)|group info/i.test(l) || (l.includes(",") && /(?:^|,\s*)(?:t[uú]|you)$/i.test(l)))) return true;
  // En un grupo cada persona sin agendar aparece con «~ su nombre»; en un chat de a dos hay una sola.
  return new Set(lines.filter((l) => /^~\s?\p{L}/u.test(l)).map(norm)).size > 1;
}

const JUNK = /^(?:haz clic aqu[ií] para ver|click here for contact|a[ñn]adir a la lista|a[ñn]adir a contactos|los mensajes y las llamadas est[aá]n cifrados|messages and calls are end-to-end|herramientas de seguridad|bloquear|[uú]lt\. vez|en l[ií]nea|online|last seen|escribe un mensaje|type a message|n[uú]mero de tel[eé]fono de|~)/i;

export interface WaMessage { who: "nosotros" | "cliente" | "sin confirmar"; time: string; day: string; text: string }

/**
 * La conversación abierta, mensaje por mensaje. WhatsApp Web no dice en el texto quién escribió cada
 * uno: los enviados por la empresa llevan un control con su hora (las marcas de entregado). Cuando
 * esa hora se repite en mensajes de ambos lados, queda «sin confirmar».
 */
export function parseConversation(lines: string[], chatName: string, ownTimes: string[]): WaMessage[] {
  const own = new Map<string, number>();
  for (const t of ownTimes) own.set(norm(t), (own.get(norm(t)) ?? 0) + 1);
  const raw: { time: string; day: string; text: string }[] = [];
  // Lo que cambió en la lista de chats al abrir (contadores) viene antes del encabezado del chat.
  const head = lines.findIndex((l) => norm(l) === norm(chatName));
  const body = head >= 0 ? lines.slice(head + 1) : lines;
  const isClock = (l: string | undefined) => !!l && /^\d{1,2}:\d{2}/.test(l) && TIME.test(l);
  let buf: string[] = [];
  let day = "";
  for (let i = 0; i < body.length; i++) {
    const l = body[i]!;
    if (JUNK.test(l) || norm(l) === norm(chatName) || /^[A-ZÁÉÍÓÚÑ]$/.test(l)) continue;
    // «Hoy», «Ayer», «lunes» o una fecha separan los días; salvo que sea el texto de un mensaje
    // (entonces la línea que sigue es su hora).
    if (TIME.test(l) && !isClock(l) && !isClock(body[i + 1])) { day = l; buf = []; continue; }
    const m = CLOCK_END.exec(l);
    if (m && (l === m[1] || /editado\s*$/i.test(l.slice(0, l.length - m[1]!.length)))) {
      if (buf.length) raw.push({ time: m[1]!, day, text: buf.join("\n") });
      buf = [];
      continue;
    }
    buf.push(l);
  }
  const seenAt = new Map<string, number>();
  for (const r of raw) seenAt.set(norm(r.time), (seenAt.get(norm(r.time)) ?? 0) + 1);
  return raw.map((r) => {
    const k = norm(r.time);
    const ours = own.get(k) ?? 0;
    const who = ours === 0 ? "cliente" : ours >= (seenAt.get(k) ?? 0) ? "nosotros" : "sin confirmar";
    return { who, ...r };
  });
}

/** Lee la conversación del chat recién abierto. */
export function conversationOf(open: WaOpen): WaMessage[] {
  const lines = newLines(open.before.text, open.after.text);
  const ownTimes = open.after.controls.filter((c) => c.k === "botón" && /^\d{1,2}:\d{2}/.test(c.l)).map((c) => c.l);
  return parseConversation(lines, open.chat.name, ownTimes);
}

export interface WaSent { chat: string; text: boolean; files: string[]; failed: string[] }

/**
 * Escribe el texto en el chat abierto y pulsa «Enviar»; después adjunta cada archivo desde su
 * carpeta (la de cotizaciones si no se indica otra). Comprueba cada envío leyendo la página.
 */
export async function sendInChat(backend: Backend, open: WaOpen, texto: string, archivos: string[], adjuntos: { folder: string; file: string }[] = []): Promise<WaSent> {
  const out: WaSent = { chat: open.chat.name, text: false, files: [], failed: [] };
  if (texto.trim()) {
    const w = await backend.browserAct("escribir", open.composer.n, texto, false);
    if (w.result.error) throw new Error(`WhatsApp Web no tomó el texto: ${w.result.error}. No se envió nada.`);
    await pause(waits.step);
    let v = await look(backend);
    let btn = sendButton(v);
    if (!btn) { await pause(waits.step); v = await look(backend); btn = sendButton(v); }
    if (!btn) throw new Error("El texto quedó escrito en WhatsApp Web, pero no aparece el botón «Enviar». No se envió: revisa la página con web_leer.");
    const c = await backend.browserAct("clic", btn.n, null, false);
    if (c.result.error) throw new Error(`No pude pulsar «Enviar» en WhatsApp Web: ${c.result.error}. El texto quedó escrito sin enviar.`);
    await pause(waits.sent);
    v = await look(backend);
    const box = composer(v, open.search);
    const first = norm(texto.split("\n")[0]!.slice(0, 60));
    const emptied = !box || !norm(box.v ?? "");
    if (!emptied || !norm(v.text).includes(first)) throw new Error("Pulsé «Enviar» en WhatsApp Web, pero no pude comprobar que el mensaje salió. Revisa el chat con web_leer antes de reintentar, para no enviarlo dos veces.");
    out.text = true;
  }
  for (const [i, name] of archivos.entries()) {
    const from = adjuntos[i] ?? { folder: "cotizaciones", file: name };
    const image = /\.(png|jpe?g|webp)$/i.test(name);
    let v = await look(backend);
    const input = v.controls.find((c) => c.k === "archivo");
    if (!input) { out.failed.push(`${name}: WhatsApp Web no muestra dónde adjuntar archivos`); continue; }
    // Lo que había antes de entregar el archivo: la vista previa trae controles nuevos.
    const known = new Set(v.controls.map((c) => c.n));
    const up = await backend.browserUpload(input.n, [from.file], from.folder);
    if (up.result.error) { out.failed.push(`${name}: ${up.result.error}`); continue; }
    await pause(waits.file);
    v = await look(backend);
    let btn = previewSend(v, known);
    if (!btn) { await pause(waits.file); v = await look(backend); btn = previewSend(v, known); }
    if (!btn) {
      const news = v.controls.filter((c) => c.k === "botón" && !known.has(c.n)).map((c) => `«${c.l}»`).slice(0, 8);
      out.failed.push(`${name}: WhatsApp Web no mostró el botón que envía el archivo${news.length ? ` (botones nuevos en la página: ${news.join(", ")})` : " (no abrió la vista previa)"}${await discardPreview(backend, known)}`);
      continue;
    }
    const c = await backend.browserAct("clic", btn.n, null, false);
    if (c.result.error) { out.failed.push(`${name}: ${c.result.error}${await discardPreview(backend, known)}`); continue; }
    await pause(waits.file);
    v = await look(backend);
    // Enviado: la vista previa se cerró (ya no está su botón) y el archivo quedó en la conversación.
    // Una imagen queda en el chat como foto, sin su nombre: basta con que la vista previa se cerró.
    const open = !!previewSend(v, known);
    if (!open && (image || norm(v.text).includes(norm(name.replace(/\.[a-z0-9]+$/i, ""))))) out.files.push(name);
    else if (open) out.failed.push(`${name}: pulsé el botón de envío y el archivo no salió${await discardPreview(backend, known)}`);
    else out.failed.push(`${name}: no pude comprobar que el archivo salió`);
  }
  return out;
}
