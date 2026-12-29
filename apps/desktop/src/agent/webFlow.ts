// Flujos web (D-AHORRO-01): un trámite que ya se hizo una vez en un sitio (crear un envío, bajar una
// cartola) queda guardado como una lista de pasos por rótulo, con los datos como parámetros. NÚCLEO lo
// recorre solo en UNA llamada: el modelo no lee ni decide cada pantalla, y recibe solo el resultado.
//
// Reglas del recorrido:
// - Los controles se buscan por lo que dicen (su rótulo), no por su número: los números cambian.
// - Un flujo nunca pulsa un control que compromete algo (pagar, enviar, aceptar, confirmar…): ahí se
//   detiene y lo deja a la vista para que decida la persona.
// - No ingresa a los sitios ni escribe claves: usa la sesión que ya abrió NÚCLEO con el acceso guardado.
// - Si un paso no calza con la página, se detiene y dice dónde: lo que falta se sigue a mano.
import type { BrowserControl, BrowserPage, BrowserRead } from "../data/types";

/** Controles de una página web que comprometen algo: cada clic lo confirma la persona. */
export const RISKY_CLICK = /pagar|pago|transferir|transferencia|comprar|confirmar|enviar|emitir|anular|aceptar|acepto|firmar|eliminar|borrar|autorizar|declarar|rechazar|aprobar|guardar|publicar|responder|solicitar|contratar|suscribir|generar/i;

/** Lo que un flujo no pulsa nunca, ni aprobado: pagar, firmar, aceptar condiciones, borrar. Eso lo decide la persona cada vez. */
export const HARD_STOP = /pagar|pago|transferir|transferencia|comprar|firmar|emitir|acept|autorizar|declarar|contratar|suscribir|eliminar|borrar|anular|rechazar|aprobar|publicar/i;

export interface FlowStep {
  abrir?: string;
  escribir?: string; texto?: string; enter?: boolean;
  elegir?: string; opcion?: string;
  clic?: string;
  /** Casilla que debe quedar marcada (si ya lo está, no se toca). */
  marcar?: string;
  /** Casilla que debe quedar sin marcar (si ya lo está, no se toca). */
  desmarcar?: string;
  /** Texto que debe aparecer en la página (hasta 20 s) o segundos de pausa. */
  esperar?: string | number;
  /** Si el control no está o falta el dato, el paso se omite en vez de detener el flujo. */
  opcional?: boolean;
  /** Solo escribe si el campo está vacío. */
  si_vacio?: boolean;
  /** Cuál de los controles con ese rótulo (1 = el primero). */
  cual?: number;
  /** Seña del control que el sitio no cambia al cambiar sus textos («name=telefono»). La anota la grabación. */
  atributo?: string;
}
export interface FlowParam { name: string; about?: string }
export interface WebFlow {
  site: string;
  params?: FlowParam[];
  /** Valores propios del negocio que no cambian entre usos (origen, cupón…). */
  fijos?: Record<string, string>;
  steps: FlowStep[];
  /** Palabras de las líneas del resultado que interesan (total, seguimiento…). Vacío: la página como siempre. */
  leer?: string[];
  /** La persona revisó el flujo y lo aprobó: puede pasar por controles como «Enviar a domicilio» o «Guardar dirección». Lo pone NÚCLEO, no quien guarda el flujo. */
  aprobado?: boolean;
}

/** Rótulos del flujo que la persona debe aprobar una vez (suenan a compromiso sin ser un pago ni una firma). */
export function needsApproval(flow: WebFlow): string[] {
  return [...new Set(flow.steps.map((st) => st.clic ?? st.marcar ?? st.desmarcar).filter((l): l is string => !!l && RISKY_CLICK.test(l) && !HARD_STOP.test(l)))];
}

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const ACT_KEYS = ["abrir", "escribir", "elegir", "clic", "marcar", "desmarcar", "esperar"] as const;
export const actionOf = (s: FlowStep) => ACT_KEYS.find((k) => s[k] !== undefined) ?? null;

/** Revisa un flujo antes de guardarlo. Devuelve el problema, o null si está bien. */
export function checkFlow(flow: WebFlow): string | null {
  if (!flow.steps.length) return "el flujo no trae pasos";
  for (let i = 0; i < flow.steps.length; i++) {
    const s = flow.steps[i]!;
    const n = i + 1;
    if (ACT_KEYS.filter((k) => s[k] !== undefined).length !== 1) return `paso ${n}: lleva una sola acción (abrir, escribir, elegir, clic, marcar, desmarcar o esperar)`;
    if (s.escribir !== undefined && typeof s.texto !== "string") return `paso ${n}: «escribir» necesita «texto»`;
    if (s.elegir !== undefined && typeof s.opcion !== "string") return `paso ${n}: «elegir» necesita «opcion»`;
    if (s.abrir !== undefined && !/^https:\/\//i.test(s.abrir)) return `paso ${n}: «abrir» lleva una dirección https`;
    const label = s.clic ?? s.marcar ?? s.desmarcar;
    if (label !== undefined && HARD_STOP.test(label)) return `paso ${n}: un flujo no pulsa «${label}»: llega hasta antes de lo que paga, firma, acepta o borra, y eso lo decide la persona cada vez`;
    if (/clave|contrase|password/i.test(s.escribir ?? "")) return `paso ${n}: un flujo no escribe claves: el ingreso lo hace NÚCLEO con el acceso guardado`;
  }
  return null;
}

/** Nombres de los datos que usa el flujo (`{nombre}`). */
export function paramsOf(flow: WebFlow): string[] {
  const out = new Set<string>();
  for (const s of flow.steps) for (const v of [s.abrir, s.escribir, s.texto, s.elegir, s.opcion, s.clic, s.marcar, s.desmarcar, typeof s.esperar === "string" ? s.esperar : undefined]) {
    for (const m of (v ?? "").matchAll(/\{([a-z0-9_]+)\}/g)) out.add(m[1]!);
  }
  return [...out];
}

/** Reemplaza `{dato}`; `missing` = datos que el texto pide y no vinieron. */
function fill(t: string, values: Record<string, string>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const text = t.replace(/\{([a-z0-9_]+)\}/g, (_, k: string) => {
    const v = values[k];
    if (v === undefined || v === "") { missing.push(k); return ""; }
    return v;
  });
  return { text, missing };
}

const KINDS: Record<string, string[]> = { escribir: ["campo"], elegir: ["lista"], marcar: ["casilla"], desmarcar: ["casilla"], clic: ["botón", "enlace", "pestaña", "casilla", "lista", "campo"] };

const usable = (page: BrowserPage, action: string): BrowserControl[] => {
  const kinds = KINDS[action] ?? [];
  return (page.frames ?? []).flatMap((f) => f.controls).filter((c) => kinds.includes(c.k) && !(c.h && action !== "clic"));
};

/**
 * El control de un paso: primero por su seña estable (si el flujo la tiene y hay uno solo con ella) y,
 * si no, por lo que dice: igual, que empieza así o que lo contiene, en ese orden de preferencia.
 */
export function findControl(page: BrowserPage, label: string, action: string, which = 1, attr = ""): BrowserControl | null {
  const want = norm(label);
  if (!want) return null;
  const kinds = KINDS[action] ?? [];
  const all = usable(page, action);
  if (attr) { const same = all.filter((c) => c.a === attr); if (same.length === 1) return same[0]!; }
  const rank = (c: BrowserControl) => { const l = norm(c.l); return l === want ? 3 : l.startsWith(want) ? 2 : l.includes(want) ? 1 : 0; };
  const best = Math.max(0, ...all.map(rank));
  if (!best) return null;
  let hits = all.filter((c) => rank(c) === best);
  // Para un clic, entre rótulos iguales se prefiere un botón a un campo o una lista.
  if (action === "clic") hits = [...hits].sort((a, b) => kinds.indexOf(a.k) - kinds.indexOf(b.k) || a.n - b.n);
  return hits[Math.max(1, which) - 1] ?? null;
}

const words = (t: string) => new Set(norm(t).replace(/[^\p{L}\p{N} ]/gu, " ").split(" ").filter((w) => w.length > 2));

/** Los controles que más se parecen a uno que ya no está: para proponer la corrección del paso. */
export function similarControls(page: BrowserPage, label: string, action: string, max = 3): BrowserControl[] {
  const want = words(label);
  if (!want.size) return [];
  const score = (c: BrowserControl) => { const has = words(c.l); const both = [...want].filter((w) => [...has].some((h) => h === w || (w.length > 4 && h.length > 4 && (h.startsWith(w.slice(0, 5)) || w.startsWith(h.slice(0, 5)))))).length; return both / Math.max(want.size, has.size || 1); };
  const seen = new Set<string>();
  return usable(page, action).map((c) => ({ c, s: score(c) })).filter((x) => x.s >= 0.25).sort((a, b) => b.s - a.s)
    .filter((x) => { const k = norm(x.c.l); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max).map((x) => x.c);
}

/** ¿Lo que muestra el campo es lo que se escribió? Vale el formato que le ponga el sitio (puntos, espacios, prefijo del país). */
export function sameValue(shown: string | undefined, wanted: string): boolean {
  const plain = (t: string) => norm(t).replace(/[^\p{L}\p{N}]/gu, "");
  const a = plain(shown ?? ""), b = plain(wanted);
  if (!b) return !a;
  // La lectura muestra hasta 120 caracteres y termina en «…».
  if (a === b || (/…$/.test(shown ?? "") && b.startsWith(a))) return true;
  return /^\d{6,}$/.test(b) && /^\d+$/.test(a) && a.endsWith(b);
}

/** Lo que tiene escrito un control en la última lectura (`undefined`: ya no está). */
export const valueOf = (page: BrowserPage, n: number): string | undefined => (page.frames ?? []).flatMap((f) => f.controls).find((c) => c.n === n && (c.k === "campo" || c.k === "lista"))?.v;

export interface FlowBrowser {
  open(url: string): Promise<void>;
  read(): Promise<BrowserRead>;
  act(op: "clic" | "escribir" | "elegir", n: number, text: string | null, enter: boolean, option: string | null): Promise<{ error?: string; ok?: string; navego?: boolean }>;
  sleep(ms: number): Promise<void>;
}

export interface FlowOutcome {
  done: number;
  total: number;
  /** Pasos omitidos (opcionales sin dato o sin control, campos que ya tenían valor). */
  skipped: string[];
  /** Pasos cuyo control cambió de texto y se encontró por su seña: conviene actualizar el rótulo. */
  renamed: { step: number; action: string; from: string; to: string }[];
  /** Si no encontró un control: los que más se le parecen en la página. */
  similar: BrowserControl[];
  /** Por qué se detuvo antes del final, si se detuvo. */
  stop: { step: number; kind: "dato" | "control" | "compromete" | "aprobar" | "pagina" | "texto"; why: string } | null;
  last: BrowserRead;
}

/** Tiempos del recorrido (las pruebas los acortan). */
export const flowWaits = { control: 10_000, optional: 2_500, text: 20_000, poll: 500, settle: 350 };

/** Recorre el flujo. No lanza errores por la página: se detiene y lo informa en `stop`. */
export async function runFlow(flow: WebFlow, values: Record<string, string>, br: FlowBrowser): Promise<FlowOutcome> {
  const all = { ...(flow.fijos ?? {}), ...values };
  // El navegador puede estar cerrado hasta el primer «abrir»: no se lee antes de que haga falta.
  let last: BrowserRead = { state: { open: false, url: "", loading: false, blocked: null, downloads: [], folder: "" }, page: { frames: [] } };
  const out: FlowOutcome = { done: 0, total: flow.steps.length, skipped: [], renamed: [], similar: [], stop: null, last };
  // Lo escrito hasta aquí en la página actual: se comprueba al avanzar, porque hay sitios que vuelven
  // a dibujar el formulario y pierden lo que ya tenía.
  let typed: { n: number; label: string; value: string }[] = [];
  const waitFor = async <T,>(look: (r: BrowserRead) => T | null, ms: number): Promise<T | null> => {
    const until = Date.now() + ms;
    for (;;) {
      last = await br.read();
      const hit = last.page.navego || last.state.loading ? null : look(last);
      if (hit !== null) return hit;
      if (Date.now() >= until) return null;
      await br.sleep(flowWaits.poll);
    }
  };
  for (let i = 0; i < flow.steps.length; i++) {
    const s = flow.steps[i]!;
    const n = i + 1;
    const action = actionOf(s);
    const stop = (kind: NonNullable<FlowOutcome["stop"]>["kind"], why: string) => { out.stop = { step: n, kind, why }; };
    if (!action) { stop("control", "el paso no tiene acción"); break; }
    if (action === "esperar") {
      if (typeof s.esperar === "number") { await br.sleep(Math.min(15, Math.max(0, s.esperar)) * 1000); out.done += 1; continue; }
      const t = fill(String(s.esperar), all);
      const found = t.missing.length ? null : await waitFor((r) => ((r.page.frames ?? []).some((f) => norm(f.text).includes(norm(t.text))) ? true : null), flowWaits.text);
      if (!found) { if (s.opcional) { out.skipped.push(`${n}. no apareció «${t.text}»`); continue; } stop("texto", `no apareció «${t.text}» en la página`); break; }
      out.done += 1;
      continue;
    }
    const target = fill(String(s[action] ?? ""), all);
    const value = fill(action === "escribir" ? (s.texto ?? "") : action === "elegir" ? (s.opcion ?? "") : "", all);
    const missing = [...target.missing, ...value.missing];
    if (missing.length) {
      if (s.opcional) { out.skipped.push(`${n}. sin el dato ${missing.map((m) => `«${m}»`).join(", ")}`); continue; }
      stop("dato", `falta el dato ${missing.map((m) => `«${m}»`).join(", ")}`);
      break;
    }
    if (action === "abrir") {
      try { await br.open(target.text); } catch (e) { stop("pagina", e instanceof Error ? e.message : String(e)); break; }
      last = await br.read();
      if (last.state.blocked) { stop("pagina", `el sitio ${last.state.blocked} no está entre los permitidos`); break; }
      out.done += 1;
      continue;
    }
    let c: BrowserControl | null;
    try { c = await waitFor((r) => findControl(r.page, target.text, action, s.cual, s.atributo), s.opcional ? flowWaits.optional : flowWaits.control); }
    catch (e) { stop("pagina", `${e instanceof Error ? e.message : String(e)} (un flujo empieza con «abrir»)`); break; }
    if (!c) {
      if (s.opcional) { out.skipped.push(`${n}. no está «${target.text}»`); continue; }
      out.similar = similarControls(last.page, target.text, action);
      stop("control", `no encontré ${action === "escribir" ? "el campo" : action === "elegir" ? "la lista" : action === "marcar" || action === "desmarcar" ? "la casilla" : "el control"} «${target.text}» en la página`);
      break;
    }
    if (c.d) { if (s.opcional) { out.skipped.push(`${n}. «${c.l}» está desactivado`); continue; } stop("control", `«${c.l}» está desactivado`); break; }
    if (s.atributo && c.a === s.atributo && !norm(c.l).includes(norm(target.text))) out.renamed.push({ step: n, action, from: target.text, to: c.l });
    const press = action === "clic" || action === "marcar" || action === "desmarcar";
    // Antes de pulsar, lo escrito tiene que seguir ahí. Lo que se perdió se escribe de nuevo una vez.
    if (press && typed.length) {
      const lost = typed.filter((t) => { const v = valueOf(last.page, t.n); return v !== undefined && !sameValue(v, t.value); });
      for (const t of lost) await br.act("escribir", t.n, t.value, false, null);
      if (lost.length) {
        await br.sleep(flowWaits.settle);
        last = await br.read();
        const still = lost.find((t) => { const v = valueOf(last.page, t.n); return v !== undefined && !sameValue(v, t.value); });
        if (still) { stop("control", `la página no conserva lo escrito en «${still.label}»`); break; }
      }
    }
    if (press && HARD_STOP.test(c.l)) { stop("compromete", `llegó hasta «${c.l}»: ese control compromete algo y lo decide la persona`); break; }
    if (press && RISKY_CLICK.test(c.l) && !flow.aprobado) { stop("aprobar", `llegó hasta «${c.l}»: para que el flujo pase por ese control, la persona lo aprueba una vez en Configuración → Asistente → Flujos y respuestas`); break; }
    if (action === "marcar" && c.v === "marcada") { out.skipped.push(`${n}. «${c.l}» ya estaba marcada`); continue; }
    if (action === "desmarcar" && c.v !== "marcada") { out.skipped.push(`${n}. «${c.l}» ya estaba sin marcar`); continue; }
    if (action === "escribir" && s.si_vacio && c.v) { out.skipped.push(`${n}. «${c.l}» ya tenía valor`); continue; }
    const op = action === "marcar" || action === "desmarcar" ? "clic" : action;
    const r = await br.act(op, c.n, op === "escribir" ? value.text : null, s.enter === true, op === "elegir" ? value.text : null);
    if (r.error) { if (s.opcional) { out.skipped.push(`${n}. ${r.error}`); continue; } stop("control", r.error); break; }
    if (action === "escribir" && s.enter !== true) typed.push({ n: c.n, label: c.l, value: value.text });
    if (press || r.navego) typed = r.navego ? [] : typed;
    out.done += 1;
    await br.sleep(flowWaits.settle);
  }
  out.last = await br.read().catch(() => last);
  return out;
}

/** Las líneas de la página que contienen alguna de las palabras (y la que sigue: el valor suele ir debajo). */
export function pickLines(page: BrowserPage, words: string[], max = 40): string[] {
  const keys = words.map(norm).filter(Boolean);
  const lines = (page.frames ?? []).flatMap((f) => f.text.split("\n")).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < lines.length && out.length < max; i++) {
    if (!keys.some((k) => norm(lines[i]!).includes(k))) continue;
    const next = lines[i + 1];
    // Un rótulo solo («Total a pagar») trae su valor en la línea de abajo; «Total: $2.940» ya lo trae.
    const bare = lines[i]!.length < 40 && !/\d|:\s*\S/.test(lines[i]!);
    const line = next && bare && !keys.some((k) => norm(next).includes(k)) ? `${lines[i]} ${next}` : lines[i]!;
    if (!out.includes(line)) out.push(line);
  }
  return out;
}

/**
 * Aplica correcciones a los pasos de un flujo guardado: cada una nombra el número del paso y lo que
 * cambia (`{paso: 9, clic: "Despacho a domicilio"}`), o `quitar: true`. Devuelve los pasos nuevos o
 * el problema.
 */
export function fixSteps(steps: FlowStep[], fixes: Record<string, unknown>[]): FlowStep[] | string {
  const out: (FlowStep | null)[] = steps.map((s) => ({ ...s }));
  for (const f of fixes) {
    const n = Number(f.paso);
    if (!Number.isInteger(n) || n < 1 || n > steps.length) return `«corregir_pasos» lleva el número del paso (1 a ${steps.length})`;
    if (f.quitar === true) { out[n - 1] = null; continue; }
    const { paso: _p, quitar: _q, ...change } = f;
    const acts = ACT_KEYS.filter((k) => change[k] !== undefined);
    if (acts.length > 1) return `la corrección del paso ${n} trae más de una acción`;
    const old = steps[n - 1]!;
    // Otra acción reemplaza el paso; la misma acción conserva lo que no se menciona. La seña del
    // control anterior no sirve para un rótulo nuevo, salvo que venga con la suya.
    const same = !acts.length || acts[0] === actionOf(old);
    const merged = { ...(same ? old : { opcional: old.opcional }), ...change } as FlowStep;
    if (acts.length && change.atributo === undefined && norm(String(change[acts[0]!])) !== norm(String(old[acts[0]!] ?? ""))) delete merged.atributo;
    for (const k of Object.keys(merged) as (keyof FlowStep)[]) if (merged[k] === undefined || merged[k] === null) delete merged[k];
    out[n - 1] = merged;
  }
  return out.filter((s): s is FlowStep => s !== null);
}

/* ───────────── Grabación: de lo hecho a mano a un flujo ───────────── */

/** Lo que el agente hizo en el navegador, anotado por rótulo. */
export type TrailStep = FlowStep & { site: string };

/** El paso que corresponde a una acción sobre el control `n` de la página leída. */
export function trailStep(page: BrowserPage | null, op: "clic" | "escribir" | "elegir", n: number, text: string, enter: boolean, url: string): TrailStep | null {
  const all = (page?.frames ?? []).flatMap((f) => f.controls);
  const c = all.find((x) => x.n === n);
  if (!c || !c.l.trim() || c.k === "clave") return null;
  let site = "";
  try { site = new URL(page?.url ?? url).hostname.toLowerCase(); } catch { /* sin dirección */ }
  const action = op === "clic" && c.k === "casilla" ? "marcar" : op;
  const same = all.filter((x) => x.k === c.k && norm(x.l) === norm(c.l));
  const cual = same.length > 1 ? same.findIndex((x) => x.n === n) + 1 : undefined;
  const label = c.l.trim().slice(0, 120);
  const alone = c.a && all.filter((x) => x.k === c.k && x.a === c.a).length === 1;
  const base = { site, ...(cual && cual > 1 ? { cual } : {}), ...(alone ? { atributo: c.a } : {}) };
  if (action === "escribir") return { ...base, escribir: label, texto: text, ...(enter ? { enter: true } : {}) };
  if (action === "elegir") return { ...base, elegir: label, opcion: text };
  // Una casilla se graba por cómo debe quedar, no por el clic: así el flujo no la da vuelta si la
  // página ya la trae como se quiere.
  if (action === "marcar") return c.v === "marcada" ? { ...base, desmarcar: label } : { ...base, marcar: label };
  return { ...base, clic: label };
}

/**
 * Convierte lo grabado en pasos de un flujo: deja fuera lo que compromete algo y cambia por `{dato}`
 * los textos que son datos de la venta con que se grabó. `literal`: textos escritos que quedaron
 * fijos (hay que revisarlos: se repetirían en cada uso).
 */
export function flowFromTrail(trail: TrailStep[], site: string, values: Record<string, string>): { steps: FlowStep[]; literal: string[]; cut: string | null } {
  const host = site.toLowerCase();
  const mine = trail.filter((t) => t.site === host || t.site.endsWith(`.${host}`) || host.endsWith(`.${t.site}`));
  // Desde la última vez que se abrió la primera página del trámite.
  const starts = mine.map((t, i) => (t.abrir ? i : -1)).filter((i) => i >= 0);
  const from = starts.length ? starts[starts.length - 1]! : 0;
  const digits = (s: string) => s.replace(/\D/g, "");
  const entries = Object.entries(values).filter(([, v]) => v.trim());
  const param = (t: string): string | null => {
    const k = norm(t);
    if (!k) return null;
    const exact = entries.find(([, v]) => norm(v) === k);
    if (exact) return `{${exact[0]}}`;
    // Teléfonos: mismo número con o sin código de país.
    const d = digits(t);
    if (d.length >= 8 && /^[\d\s+()-]+$/.test(t.trim())) {
      const tel = entries.find(([, v]) => { const x = digits(v); return x.length >= 8 && x.slice(-8) === d.slice(-8); });
      if (tel) return `{${tel[0]}}`;
    }
    return null;
  };
  const steps: FlowStep[] = [];
  const literal: string[] = [];
  let cut: string | null = null;
  for (const t of mine.slice(from)) {
    const { site: _site, ...s } = t;
    const label = s.clic ?? s.marcar ?? s.desmarcar;
    if (label !== undefined && HARD_STOP.test(label)) { cut = label; break; }
    if (s.escribir !== undefined) {
      const p = param(s.texto ?? "");
      if (p) s.texto = p; else if ((s.texto ?? "").trim()) literal.push(`«${s.texto}» en «${s.escribir}»`);
    }
    if (s.elegir !== undefined) { const p = param(s.opcion ?? ""); if (p) s.opcion = p; }
    if (s.clic !== undefined) { const p = param(s.clic); if (p) s.clic = p; }
    steps.push(s);
  }
  return { steps, literal, cut };
}
