// Texto que recibe Claude del Navegador de NÚCLEO: la página con sus marcos y los controles numerados.
import type { BrowserControl, BrowserPage, BrowserPageState, WebReader } from "../data/types";

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** La dirección sin parámetros: no aportan y pueden llevar datos de la sesión. */
export function shortUrl(u: string): string {
  try {
    const x = new URL(u);
    return `${x.origin}${x.pathname}`;
  } catch {
    return u.split("?")[0] ?? u;
  }
}

function controlLine(c: BrowserControl): string {
  let s = `[w${c.n}] ${c.k} «${c.l}»`;
  if (c.k === "clave") s += c.v ? " (con contenido)" : " (la rellena NÚCLEO: web_ingresar)";
  else if (c.v !== undefined && c.v !== "") s += ` = «${c.v}»`;
  if (c.o?.length) s += ` (opciones: ${c.o.join(" | ")})`;
  if (c.h) s += " (oculto en la página: sirve para web_subir)";
  if (c.d) s += " (desactivado)";
  return s;
}

export function stateLines(st: BrowserPageState): string[] {
  const out: string[] = [];
  if (st.loading) out.push("La página todavía está cargando: vuelve a leerla en un momento.");
  if (st.blocked) out.push(`Bloqueado: la página quiso ir a ${st.blocked}, que no está entre los sitios permitidos. Si hace falta, la persona lo agrega en Configuración → Integraciones → Navegador.`);
  const last = st.downloads.slice(-3);
  if (last.length) out.push(`Descargas recientes (${st.folder}): ${last.map((d) => (d.ok ? d.name : `${d.name || "archivo"} — ${d.note ?? "falló"}`)).join(" · ")}`);
  return out;
}

const alertLines = (p: BrowserPage) => [
  ...(p.compat ? ["Modo de compatibilidad activo en este sitio: la página ve a NÚCLEO como Firefox."] : []),
  ...(p.alerts ?? []).map((a) => `Aviso de la página: «${a}»`),
];

/** Diagnóstico de una página que no carga: navegador, guiones, marcos y errores. */
export function diagLines(p: BrowserPage, build = ""): string[] {
  const d = p.diag;
  if (!d) return [];
  const out = ["", "Diagnóstico de la página:"];
  if (build) out.push(`- NÚCLEO instalado: compilación ${build}`);
  const top = d.marcos.find((m) => m.path === "");
  if (top?.ua) out.push(`- Navegador que ve la página: ${top.ua}`);
  for (const m of d.marcos) {
    out.push(`- ${m.path === "" ? "Página" : `Marco ${m.path}`}: ${m.href || "(sin dirección)"} · ${m.ready || "?"} · ${m.scripts.length} guiones externos y ${m.inline} en la página · ${m.nodes ?? 0} elementos, ${m.fields ?? 0} campos o botones${m.hidden ? ` (${m.hidden} ocultos)` : ""}${m.fileInputs ? ` · ${m.fileInputs} campo(s) de archivo` : ""}${m.renamed ? ` · ${m.renamed} bloques con «ipc» renombrado` : ""}`);
    for (const s of m.scripts) out.push(`    guion: ${s}`);
    for (const e of m.errors) out.push(`    error: ${e}`);
  }
  if (d.sin_respuesta) out.push(`- ${d.sin_respuesta} marco(s) no respondieron (vacíos o todavía cargando).`);
  if (!d.marcos.some((m) => m.errors.length)) out.push("- Sin errores anotados desde que cargó.");
  return out;
}

/**
 * Lo que cambió en la página después de una acción (los controles conservan su número entre
 * lecturas). Devuelve null cuando conviene mostrar la página completa: no hay lectura anterior, la
 * página es otra o cambió casi todo.
 */
export function formatChange(before: BrowserPage | null, after: BrowserPage, st: BrowserPageState): string | null {
  if (!before || shortUrl(before.url ?? "") !== shortUrl(after.url ?? st.url)) return null;
  const old = new Map((before.frames ?? []).map((f) => [f.path, f]));
  const text: string[] = [];
  const controls: string[] = [];
  const gone: number[] = [];
  let chars = 0;
  for (const f of after.frames ?? []) {
    const prev = old.get(f.path);
    const same = prev && shortUrl(prev.href) === shortUrl(f.href) ? prev : null;
    const seen = new Map<string, number>();
    for (const l of same?.text.split("\n") ?? []) { const k = l.trim(); if (k) seen.set(k, (seen.get(k) ?? 0) + 1); }
    const fresh: string[] = [];
    for (const l of f.text.split("\n")) {
      const k = l.trim();
      if (!k) continue;
      const n = seen.get(k) ?? 0;
      if (n > 0) seen.set(k, n - 1); else fresh.push(k);
    }
    const had = new Set((same?.controls ?? []).map(controlLine));
    const cs = f.controls.filter((c) => !had.has(controlLine(c))).map(controlLine);
    if (same) { const now = new Set(f.controls.map((c) => c.n)); for (const c of same.controls) if (!now.has(c.n)) gone.push(c.n); }
    const label = f.path === "" ? [] : [`── Marco ${f.path} · ${shortUrl(f.href)} ──`];
    if (fresh.length) { text.push(...label, ...fresh); chars += fresh.join("\n").length; }
    if (cs.length) controls.push(...label, ...cs);
  }
  if (chars > 5000 || controls.length > 90) return null;
  const out = [`La página sigue siendo: ${after.title || "(sin título)"} — ${shortUrl(after.url ?? st.url)}`, ...stateLines(st), ...alertLines(after)];
  if (!text.length && !controls.length && !gone.length) out.push("Sin cambios visibles. Los controles conservan su número.");
  if (text.length) out.push("", "Texto nuevo:", ...text);
  if (controls.length) out.push("", "Controles nuevos o cambiados:", ...controls);
  if (gone.length) out.push("", `Ya no están: ${gone.slice(0, 40).map((n) => `w${n}`).join(", ")}${gone.length > 40 ? "…" : ""}`);
  if (text.length || controls.length || gone.length) out.push("", "Los demás controles conservan su número. Para ver todo: web_leer.");
  return out.join("\n");
}

const LIMIT = 14000;
const MAX_CONTROLS = 160;

/** Página completa, o solo lo que contiene `buscar`; `desde` continúa un texto largo. */
export function formatPage(page: BrowserPage, st: BrowserPageState, buscar = "", desde = 0): string {
  const head = [`Navegador de NÚCLEO — ${page.title || "(sin título)"}`, shortUrl(page.url ?? st.url), ...stateLines(st), ...alertLines(page)];
  if (page.errors && !page.diag) head.push(`La página anotó ${page.errors} error(es) de guion o de carga: web_leer con diagnostico=true los muestra.`);
  const frames = page.frames ?? [];
  const q = norm(buscar.trim());
  const body: string[] = [];
  const controls: string[] = [];
  for (const f of frames) {
    const label = f.path === "" ? "" : `── Marco ${f.path} · ${shortUrl(f.href)} ──`;
    let lines = f.text.split("\n");
    let cs = f.controls;
    if (q) {
      lines = lines.filter((l) => norm(l).includes(q));
      cs = cs.filter((c) => norm(`${c.l} ${c.v ?? ""}`).includes(q));
    }
    if (lines.join("").trim()) {
      if (label) body.push(label);
      if (f.type && /pdf/i.test(f.type)) body.push("(documento PDF: se guarda con web_guardar)");
      body.push(...lines);
    } else if (!q && f.type && /pdf/i.test(f.type)) {
      body.push(label || "── Página ──", "(documento PDF: se guarda con web_guardar)");
    }
    if (cs.length) {
      if (label) controls.push(label);
      controls.push(...cs.map(controlLine));
    }
  }
  const full = body.join("\n");
  const start = Math.min(Math.max(0, Math.trunc(desde)), full.length);
  const slice = full.slice(start, start + LIMIT);
  const out = [...head, ""];
  if (q) out.push(`Coincidencias con «${buscar.trim()}»:`);
  out.push(slice || (q ? "(ninguna línea)" : "(la página no tiene texto)"));
  if (start + LIMIT < full.length) out.push(`\n[…sigue: web_leer con desde=${start + LIMIT} — ${full.length - start - LIMIT} caracteres más; o usa «buscar»]`);
  if (start === 0 || q) {
    out.push("", "Controles:");
    if (!controls.length) out.push(q ? "(ninguno calza)" : "(ninguno)");
    else {
      out.push(...controls.slice(0, MAX_CONTROLS));
      if (controls.length > MAX_CONTROLS) out.push(`… ${controls.length - MAX_CONTROLS} más: usa «buscar» para encontrarlos`);
    }
  }
  out.push(...diagLines(page, st.build ?? ""));
  return out.join("\n");
}

/** «w12» → 12. */
export function refNumber(s: string): number | null {
  const m = /^\s*w?(\d{1,5})\s*$/i.exec(s);
  return m ? Number(m[1]) : null;
}

/* ───────────── Lectores de página (D-NAV-15) ───────────── */
// Para las páginas que se visitan siempre igual (el detalle de una venta, un seguimiento, una
// cartola) NÚCLEO guarda un «lector»: qué datos sacar del texto. Con un lector, la lectura entrega
// solo esos campos en vez de la página entera: la misma información con una fracción de los tokens.

/** Lector que corresponde a la dirección (el de ruta más específica), o null. */
export function readerFor(readers: WebReader[], url: string): WebReader | null {
  let host = "", path = "";
  try { const u = new URL(url); host = u.hostname.toLowerCase(); path = u.pathname; } catch { return null; }
  const fits = readers.filter((r) => {
    const site = r.site.toLowerCase();
    if (host !== site && !host.endsWith(`.${site}`)) return false;
    if (!r.path) return true;
    const rx = r.path.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*");
    return new RegExp(`^${rx}/?$`, "i").test(path);
  });
  return fits.sort((a, b) => b.path.length - a.path.length)[0] ?? null;
}

/** Saca los campos del lector del texto de la página. `found`: cuántos campos aparecieron. */
/** ¿La página trae su contenido dos veces? Pasa en sitios que arman la misma tabla para pantalla
 *  grande y para teléfono: casi todas las líneas largas aparecen un número par de veces. */
export function pageIsDoubled(lines: string[]): boolean {
  const count = new Map<string, number>();
  for (const l of lines) if (l.length >= 20) count.set(l, (count.get(l) ?? 0) + 1);
  if (count.size < 4) return false;
  const even = [...count.values()].filter((n) => n >= 2 && n % 2 === 0).length;
  return even / count.size > 0.6;
}
/** De una lista que viene repetida (A B C A B C, o A A B B C C) deja una sola copia. */
export function undouble(values: string[]): string[] {
  const n = values.length;
  if (n < 2 || n % 2) return values;
  const half = n / 2;
  if (values.slice(0, half).every((v, i) => v === values[half + i])) return values.slice(0, half);
  if (values.every((v, i) => (i % 2 ? v === values[i - 1] : v === values[i + 1]))) return values.filter((_, i) => i % 2 === 0);
  return values;
}

export function applyReader(reader: WebReader, page: BrowserPage): { fields: { name: string; values: string[] }[]; found: number } {
  const lines = (page.frames ?? []).flatMap((f) => f.text.split("\n")).map((l) => l.trim()).filter(Boolean);
  const low = lines.map(norm);
  // En una página que trae todo dos veces, cada lista se entrega una sola vez: un movimiento del
  // banco repetido se registraría dos veces.
  const once = pageIsDoubled(lines) ? undouble : (v: string[]) => v;
  const at = (needle: string, from = 0) => { const q = norm(needle.trim()); return q ? low.findIndex((l, i) => i >= from && l.includes(q)) : -1; };
  const fields = reader.fields.map((f) => {
    let values: string[] = [];
    if (f.after) {
      const i = at(f.after);
      if (i >= 0) {
        const max = f.max || 1;
        const pos = low[i]!.indexOf(norm(f.after.trim()));
        const rest = lines[i]!.slice(pos + f.after.trim().length).replace(/^[\s:·\-–—]+/, "").trim();
        values = [...(rest ? [rest] : []), ...lines.slice(i + 1, i + 1 + max)].slice(0, max);
      }
    } else if (f.between.length === 2) {
      const i = at(f.between[0]!);
      if (i >= 0) {
        const j = at(f.between[1]!, i + 1);
        values = once(lines.slice(i + 1, j < 0 ? lines.length : j)).slice(0, f.max || 25);
      }
    } else if (f.contains) {
      const q = norm(f.contains.trim());
      values = once(lines.filter((_, i) => low[i]!.includes(q))).slice(0, f.max || 10);
    } else if (f.regex) {
      try {
        const all = [...lines.join("\n").matchAll(new RegExp(f.regex, "gim"))];
        values = once(all.map((m) => (m[1] ?? m[0]).trim()).filter(Boolean)).slice(0, f.max || 1);
      } catch { values = []; }
    }
    return { name: f.name, values };
  });
  return { fields, found: fields.filter((f) => f.values.length).length };
}

/**
 * La página vista con su lector: solo los campos y los controles pedidos. Devuelve null si el
 * lector ya no calza (aparece menos de la mitad de los campos): ahí conviene la página completa.
 */
export function formatWithReader(page: BrowserPage, st: BrowserPageState, reader: WebReader): string | null {
  const r = applyReader(reader, page);
  if (r.found * 2 < reader.fields.length) return null;
  const out = [`Navegador de NÚCLEO — ${page.title || "(sin título)"}`, shortUrl(page.url ?? st.url), ...stateLines(st), ...alertLines(page),
    `Lectura resumida con el lector «${reader.name}»${reader.about ? ` (${reader.about})` : ""}. Para la página completa: web_leer con completa=true.`, ""];
  for (const f of r.fields) {
    if (!f.values.length) out.push(`${f.name}: (no aparece)`);
    else if (f.values.length === 1) out.push(`${f.name}: ${f.values[0]}`);
    else out.push(`${f.name}:`, ...f.values.map((v) => `  - ${v}`));
  }
  const words = reader.controls.map(norm).filter(Boolean);
  if (words.length) {
    const cs = (page.frames ?? []).flatMap((f) => f.controls).filter((c) => words.some((w) => norm(`${c.l} ${c.k}`).includes(w))).slice(0, 40);
    if (cs.length) out.push("", "Controles:", ...cs.map(controlLine));
  }
  return out.join("\n");
}

/* ───────────── Menús y pies repetidos ───────────── */

/**
 * Recuerda las líneas de texto que se repiten entre páginas distintas de un mismo sitio (menús,
 * encabezados, pies) y las omite en las lecturas siguientes: el agente ya las vio. Vale mientras
 * NÚCLEO está abierto; `completa=true` siempre muestra todo. Los controles no se tocan, y las
 * líneas del cuerpo de la página tampoco, aunque se repitan.
 */
const KEEP_EDGE = 2;

export class Boilerplate {
  private seen = new Map<string, Map<string, Set<string>>>();

  private key(url: string): [string, string] | null {
    try { const u = new URL(url); return [u.hostname.toLowerCase(), u.pathname]; } catch { return null; }
  }

  /** Anota las líneas de esta página. */
  learn(page: BrowserPage, url: string): void {
    const k = this.key(page.url ?? url);
    if (!k) return;
    const site = this.seen.get(k[0]) ?? new Map<string, Set<string>>();
    this.seen.set(k[0], site);
    for (const f of page.frames ?? []) for (const raw of f.text.split("\n")) {
      const l = raw.trim();
      if (l.length < 3) continue;
      const paths = site.get(l) ?? new Set<string>();
      if (paths.size < 4) paths.add(k[1]);
      site.set(l, paths);
    }
  }

  /** La página sin las líneas ya vistas en otras dos páginas del sitio, y cuántas se omitieron. */
  strip(page: BrowserPage, url: string): { page: BrowserPage; dropped: number } {
    const k = this.key(page.url ?? url);
    const site = k ? this.seen.get(k[0]) : undefined;
    if (!k || !site) return { page, dropped: 0 };
    const known = (raw: string) => { const l = raw.trim(); if (!l) return true; const paths = site.get(l); return !!paths && [...paths].filter((p) => p !== k[1]).length >= 2; };
    let dropped = 0;
    const frames = (page.frames ?? []).map((f) => {
      // Solo se omiten los bloques del principio y del final (menú y pie), nunca líneas sueltas del
      // medio: un dato que se repite entre páginas (un estado, un monto) no es un menú. Se dejan
      // las líneas del borde de cada bloque, que suelen ser el título propio de la página.
      const lines = f.text.split("\n");
      let lead = 0;
      while (lead < lines.length && known(lines[lead]!)) lead += 1;
      let trail = 0;
      while (trail < lines.length - lead && known(lines[lines.length - 1 - trail]!)) trail += 1;
      const cutTop = Math.max(0, lead - KEEP_EDGE);
      const cutEnd = Math.max(0, trail - KEEP_EDGE);
      dropped += lines.slice(0, cutTop).filter((l) => l.trim()).length + lines.slice(lines.length - cutEnd).filter((l) => l.trim()).length;
      return { ...f, text: lines.slice(cutTop, lines.length - cutEnd).join("\n") };
    });
    return dropped >= 8 ? { page: { ...page, frames }, dropped } : { page, dropped: 0 };
  }
}
