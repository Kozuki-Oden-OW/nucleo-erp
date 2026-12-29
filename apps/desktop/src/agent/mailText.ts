// Texto de los correos: pasar HTML a texto legible (una celda de tabla por línea, como lo necesitan
// las reglas de los avisos de banco), quitar los mensajes citados y normalizar para comparar.
// Sin dependencias: corre igual en la ventana de NÚCLEO y en las pruebas.

/** Minúsculas y sin tildes, para comparar («Cotización» = «cotizacion»). */
export const normalizar = (s: unknown): string => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const recortar = (t: unknown, n: number): string => {
  const s = String(t ?? "").trim();
  return s.length > n ? `${s.slice(0, n).trimEnd()} […]` : s;
};

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", iexcl: "¡", iquest: "¿", deg: "°", ordm: "º", ordf: "ª", laquo: "«", raquo: "»",
  middot: "·", bull: "•", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®", trade: "™", euro: "€",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", uuml: "ü",
  Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", Uuml: "Ü",
  agrave: "à", egrave: "è", ograve: "ò", ccedil: "ç", Ccedil: "Ç", atilde: "ã", otilde: "õ", acirc: "â", ecirc: "ê", ocirc: "ô",
};

/** «&oacute;», «&#243;», «&#xF3;» → «ó». */
export function decodeEntities(t: string): string {
  return t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,10});/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : m; } catch { return m; }
    }
    return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Caracteres de Windows-1252 que no coinciden con Latin-1 (para reparar textos mal decodificados). */
const WIN1252: Record<string, number> = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };

/** Repara «ItaÃº» → «Itaú» (UTF-8 leído como Latin-1), solo cuando el resultado es una letra española. */
function repairMojibake(t: string): string {
  if (!/[ÃÂ]/.test(t)) return t;
  return t.replace(/Ã[^\sA-Za-z0-9]|Â[¡¿°ºª«»·]/g, (m) => {
    const bytes = [...m].map((c) => WIN1252[c] ?? c.charCodeAt(0));
    if (bytes.some((b) => b > 0xff)) return m;
    try {
      const r = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
      return /^[ÁÉÍÓÚáéíóúñÑüÜ¡¿°ºª«»·]$/.test(r) ? r : m;
    } catch { return m; }
  });
}

function tidy(t: string): string {
  return repairMojibake(t)
    .replace(/\r/g, "")
    .replace(/[​-‏‪-‮⁠﻿­]/g, "")   // caracteres invisibles
    .replace(/\[(?:https?:|data:|cid:)[^\]]*\]/gi, "")                 // [https://…logo.png]
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** HTML → texto: sin estilos ni imágenes, y con cada celda de tabla en su propia línea. */
export function htmlATexto(html: unknown): string {
  let h = String(html ?? "");
  h = h.replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(style|script|head|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:p|div|table|thead|tbody|tfoot|tr|td|th|ul|ol|li|h[1-6]|blockquote|section|article|header|footer|pre|hr)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return tidy(decodeEntities(h)).replace(/\n{2,}/g, "\n");
}

export const pareceHtml = (t: unknown): boolean => (String(t ?? "").match(/<\/?(?:td|tr|table|div|span|p|br|strong|b|img|html|body|font|a)\b[^>]*>/gi) ?? []).length >= 3;

const letras = (t: string): number => (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
/** El aviso de que hace falta un lector de HTML, que algunos sistemas ponen como texto plano. */
const avisoHtml = (t: string): boolean => t.length < 400 && /(?:html|navegador|browser).{0,80}(?:visor|viewer|compatible|soport|support|ver este|view this)|(?:visor|viewer|compatible|soport|support|ver este|view this).{0,80}(?:html|navegador|browser)/i.test(t);

/** Texto legible de un correo. Usa el texto plano si es bueno; si trae etiquetas mezcladas, usa el HTML. */
export function textoLimpio(mail: { text?: string | null; html?: string | null }, opts: { preferirHtml?: boolean } = {}): string {
  const t = String(mail.text ?? "").trim();
  if (mail.html) {
    const relleno = avisoHtml(t);
    const h = opts.preferirHtml || !t || pareceHtml(t) || relleno || letras(t) < 25 ? htmlATexto(mail.html) : "";
    // Un texto plano de relleno («Este mensaje necesita un visor HTML», solo espacios) no es el correo:
    // vale el HTML si dice bastante más.
    if (h && (opts.preferirHtml || !t || relleno || pareceHtml(t) || h.length > letras(t) * 2 + 40)) return h;
    // Un correo que es solo imágenes: al menos el texto alternativo de cada una.
    if (!h && !t) { const alts = [...String(mail.html).matchAll(/<img\b[^>]*\balt\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)].map((m) => decodeEntities(m[1] ?? m[2] ?? "").trim()).filter((x) => x.length > 2); if (alts.length) return `[Correo hecho de imágenes: ${[...new Set(alts)].slice(0, 12).join(" · ")}]`; }
  }
  if (!t) return "";
  if (pareceHtml(t)) return htmlATexto(t);
  return tidy(/&[a-z#0-9]{2,8};/i.test(t) ? decodeEntities(t) : t);
}

/** Deja solo lo que escribió quien envía el correo, sin los mensajes anteriores citados debajo. */
export function sinCita(texto: unknown): { texto: string; cita_omitida: boolean } {
  const L = String(texto ?? "").split("\n");
  let corte = L.length;
  for (let i = 0; i < L.length; i++) {
    const l = (L[i] ?? "").trim();
    const sig = (k: number) => (L[i + k] ?? "").trim();
    if (/^(?:El|On)\b.{4,160}(?:escribi[oó]|wrote)\s*:?$/i.test(l)) { corte = i; break; }
    if (/^(?:El|On)\b.{4,160}$/i.test(l) && /(?:escribi[oó]|wrote)\s*:?$/i.test(sig(1)) && sig(1).length < 90) { corte = i; break; }
    if (/^-{2,}\s*(?:Mensaje original|Original Message|Forwarded message|Mensaje reenviado)/i.test(l)) { corte = i; break; }
    if (/^_{10,}$/.test(l)) { corte = i; break; }
    if (/^(?:De|From)\s*:\s*\S/i.test(l) && [1, 2, 3, 4].some((k) => /^(?:Enviado(?: el)?|Fecha|Date|Sent)\s*:/i.test(sig(k)))) { corte = i; break; }
    if (/^(?:De|From)\s*:.+(?:Enviado(?: el)?|Sent)\s*:/i.test(l)) { corte = i; break; }
    if (/^>/.test(l) && i > 0) { corte = i; break; }
  }
  // Outlook a veces deja todo en una sola línea: «… Atte. De: X <x@y> Enviado el: …»
  let propio = L.slice(0, corte).join("\n");
  const enLinea = propio.search(/\s(?:De|From):\s[^\n]{3,120}?\s(?:Enviado el|Sent):\s/);
  if (enLinea > 0) propio = propio.slice(0, enLinea);
  propio = propio.trim();
  return { texto: propio, cita_omitida: propio.length < String(texto ?? "").trim().length };
}

/** Asunto sin «RE:», «RV:», «Fwd:»… para comparar hilos. */
export const asuntoBase = (s: unknown): string => normalizar(String(s ?? "").replace(/^(?:\s*(?:re|rv|fw|fwd|enc|tr|res)\s*(?:\[\d+\])?\s*:\s*)+/i, "")).replace(/\s+/g, " ").trim();
