// Conversación del asistente de NÚCLEO: pregunta al modelo, ejecuta las herramientas que pide (las
// mismas que usa Claude desde fuera, con los mismos permisos), le devuelve los resultados y repite
// hasta que responde. Lo que no se deshace se confirma con la persona en la pantalla, no se deja a
// criterio del modelo. Sin dependencias de la interfaz: todo lo externo llega por `LoopDeps`.
import type { AgentLevel, ToolResult } from "../agent/tools";
import type { AssistantBlock, AssistantMessage, AssistantReply, AssistantRequest, AssistantTool, ConfirmLevel } from "../data";
import { GROUP_IDS, MEMORY_ASK, OUT_KIND, confirmClick, confirmTool, moreTools, pickGroups, pickRole, toolsFor, webLabels } from "./groups";
import { grounded, taught, teaches } from "./memory";
import { RECIPES, type RecipeBook } from "./recipes";

export const MAX_STEPS = 60;
/** Un resultado más largo que esto se recorta: casi siempre es una lectura sin filtro. */
export const MAX_RESULT = 10000;
/** Al empezar un pedido nuevo, los resultados de pedidos anteriores se resumen a esto. */
const OLD_RESULT = 500;
/** Cada paso vuelve a leer toda la conversación. Cuando lo leído pasa de esto (tokens), los resultados
 *  viejos de la tarea en curso se resumen de una vez. Resumir obliga a pagar de nuevo la caché de lo
 *  que sigue, así que se hace pocas veces y por tandas: conviene cuando quita mucho, y sobre todo
 *  mantiene la conversación lejos del tramo caro de los modelos (sobre 100.000 tokens cuesta 5 veces). */
export const COMPACT_AT = 70_000;
/** Después de resumir, no se vuelve a resumir hasta que la conversación crezca esto (tokens). */
const COMPACT_STEP = 20_000;
/** Resultados recientes que nunca se resumen (el modelo los está usando). */
const KEEP_RECENT = 4;
/** Al empezar un pedido nuevo, lo anterior de la conversación se limita a esto (caracteres). */
export const MAX_HISTORY = 48_000;

export interface ConfirmAsk { tool: string; what: string; args: Record<string, unknown> }
export type LoopEvent =
  | { type: "llamada"; role: "rapido" | "criterio" }
  | { type: "respuesta"; reply: AssistantReply }
  | { type: "texto"; text: string }
  | { type: "herramienta"; id: string; name: string; args: Record<string, unknown>; status: "inicio" | "ok" | "error" | "rechazada"; result?: string }
  | { type: "grupos"; groups: string[] };

export interface LoopDeps {
  send(req: AssistantRequest): Promise<AssistantReply>;
  exec(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  facts(): Promise<string>;
  confirm(ask: ConfirmAsk): Promise<boolean>;
  /** Lo que dicen los controles de la página abierta ahora mismo («w12» → «Pagar»), leído del navegador. */
  pageLabels?(): Promise<Map<string, string>>;
  /** Arma el texto de un mensaje que viene como respuesta guardada, para que la persona apruebe el texto real. */
  expand?(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  onEvent?(e: LoopEvent): void;
  /** La persona pulsó «Detener». */
  stopped?(): boolean;
  /** NÚCLEO va a mostrar su propio aviso de aprobación para esta herramienta (política del negocio,
   *  `approval_out`): la conversación no pregunta lo mismo dos veces. */
  backendAsks?(tool: string): Promise<boolean>;
  /** Herramientas del asistente que resuelve NÚCLEO sin pasar por las del negocio (conversaciones
   *  anteriores, propuestas de la pasada…). Null = no es de aquí. */
  /** «Haz la 3»: cambia el pedido por la herramienta de esa propuesta, que pasa por las mismas
   *  confirmaciones que cualquier otra. */
  redirect?(name: string, args: Record<string, unknown>): Promise<Redirect | ToolText | null>;
  own?(name: string, args: Record<string, unknown>): Promise<ToolText | null>;
  /** Decide antes de preguntar y de ejecutar. Lo que devuelve es la respuesta y la herramienta no
   *  corre: así la pasada convierte en propuesta lo que saldría del negocio. */
  gate?(name: string, args: Record<string, unknown>, clicks: { ref: string; label: string | undefined }[]): Promise<ToolText | null>;
}
export interface ToolText { text: string; error?: boolean }
/** La herramienta que hay que correr en lugar de la que pidió el modelo (una propuesta aprobada). */
export interface Redirect { name: string; args: Record<string, unknown>; /** Cómo terminó. */ done(r: { text: string; status: "ok" | "error" | "rechazada" }): Promise<void> }

export interface LoopInput {
  text: string;
  history: AssistantMessage[];
  mode: "auto" | "rapido" | "criterio";
  system: string;
  runId: string;
  level: AgentLevel;
  groups?: string[];
  /** Cuándo se le pide permiso a la persona (Configuración → Asistente). Sin dato: «envios». */
  confirm?: ConfirmLevel;
  /** Recetas de NÚCLEO con los procedimientos del negocio encima. */
  book?: RecipeBook;
  /** Herramientas propias de este encargo (la pasada agrega «proponer»). */
  extra?: AssistantTool[];
  /** Tope de vueltas de este encargo. */
  maxSteps?: number;
  /** El encargo lo redactó NÚCLEO (un paso de la pasada): no es la persona enseñando. */
  scripted?: boolean;
  /** Nombre de la tarea en el registro de gasto. */
  task?: string;
  /** Proveedor del modelo («anthropic», «deepseek», «kimi»): cambia qué hay que devolverle. */
  provider?: string;
  /** Hasta cuántas búsquedas en internet por vuelta (0 = ninguna). */
  web?: number;
  /** Especialista que hace el encargo: su tope y su gasto. */
  agent?: string;
}

export interface LoopResult {
  messages: AssistantMessage[];
  text: string;
  role: "rapido" | "criterio";
  groups: string[];
  calls: number;
  steps: number;
  cost_nano: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  /** Veces que se resumieron resultados viejos para achicar lo que se relee. */
  compactions: number;
  end: "listo" | "detenido" | "pasos";
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[… recortado: ${s.length - n} caracteres más. Pide menos de una vez (filtro, búsqueda o rango más preciso).]` : s);

/** Resume los resultados de herramientas de pedidos anteriores para no volver a pagarlos completos. */
export function compact(history: AssistantMessage[]): AssistantMessage[] {
  return history.map((m) => (typeof m.content === "string" ? m : {
    ...m,
    content: m.content.map((b) => (b.type === "tool_result" && b.content.length > OLD_RESULT
      ? { ...b, content: `${b.content.slice(0, OLD_RESULT)}\n[resultado anterior resumido]` } : b)),
  }));
}

/**
 * Saca lo que el modelo pensó (y las búsquedas en internet ya usadas) de la conversación anterior. Los
 * modelos nuevos de Anthropic atan cada pensamiento a todo lo que venía antes: si después cambia algo
 * —una herramienta más, un resultado resumido, las instrucciones— rechazan la llamada completa.
 */
export function dropThinking(messages: AssistantMessage[], searches = false): AssistantMessage[] {
  return messages.map((m) => {
    if (typeof m.content === "string" || m.role !== "assistant") return m;
    const gone = (b: AssistantBlock) => b.type === "thinking" || b.type === "redacted_thinking" || (searches && (b.type === "server_tool_use" || b.type === "web_search_tool_result"));
    if (!m.content.some((b) => gone(b) || (searches && b.type === "text" && b.citations))) return m;
    const left = m.content.filter((b) => !gone(b)).map((b): AssistantBlock => (searches && b.type === "text" && b.citations ? { type: "text", text: b.text } : b));
    return { ...m, content: left.length ? left : [{ type: "text", text: "(sin texto)" }] };
  });
}

const sizeOf = (m: AssistantMessage): number => (typeof m.content === "string" ? m.content.length
  : m.content.reduce((n, b) => n + (b.type === "text" ? b.text.length : b.type === "tool_result" ? b.content.length : b.type === "thinking" ? (b.thinking?.length ?? 0) : b.type === "tool_use" || b.type === "server_tool_use" ? JSON.stringify(b.input ?? {}).length + 40 : 200), 0));

/**
 * Deja de la conversación anterior solo los pedidos más recientes que caben en `max` caracteres.
 * Corta siempre al inicio de un pedido de la persona (nunca entre una herramienta y su resultado).
 */
export function trimHistory(history: AssistantMessage[], max = MAX_HISTORY): AssistantMessage[] {
  const total = history.reduce((n, m) => n + sizeOf(m), 0);
  if (total <= max) return history;
  const starts = history.map((m, i) => (m.role === "user" && typeof m.content === "string" ? i : -1)).filter((i) => i >= 0);
  let from = history.length;
  let kept = 0;
  for (let k = starts.length - 1; k >= 0; k--) {
    const size = history.slice(starts[k]!, from).reduce((n, m) => n + sizeOf(m), 0);
    if (kept + size > max && from < history.length) break;
    kept += size;
    from = starts[k]!;
  }
  if (from === 0 || from >= history.length) return from === 0 ? history : [];
  const [first, ...rest] = history.slice(from);
  return [{ role: "user", content: `[NÚCLEO: la parte anterior de esta conversación se omitió por larga. Si necesitas algo de antes, búscalo con conversaciones o vuelve a consultarlo.]\n\n${first!.content as string}` }, ...rest];
}

/**
 * Resume los resultados viejos de la tarea en curso (todos menos los últimos `keep`). Las recetas no
 * se tocan: son las instrucciones del flujo. Devuelve cuántos resultados resumió.
 */
export function shrinkRun(messages: AssistantMessage[], keep = KEEP_RECENT): number {
  const names = new Map<string, string>();
  for (const m of messages) if (typeof m.content !== "string") for (const b of m.content) if (b.type === "tool_use") names.set(b.id, b.name);
  const withResults = messages.map((m, i) => (m.role === "user" && typeof m.content !== "string" && m.content.some((b) => b.type === "tool_result") ? i : -1)).filter((i) => i >= 0);
  let changed = 0;
  for (const i of withResults.slice(0, Math.max(0, withResults.length - keep))) {
    const m = messages[i]!;
    if (typeof m.content === "string") continue;
    messages[i] = { ...m, content: m.content.map((b) => {
      if (b.type !== "tool_result" || b.content.length <= OLD_RESULT + 120 || names.get(b.tool_use_id) === "receta") return b;
      changed += 1;
      return { ...b, content: `${b.content.slice(0, OLD_RESULT)}\n[resultado anterior resumido por NÚCLEO: si lo necesitas completo, vuelve a pedirlo]` };
    }) };
  }
  return changed;
}

/** ¿Lo que se anota o se borra de la memoria viene de lo que la persona escribió? */
function fromPerson(said: string, args: Record<string, unknown>): boolean {
  const note = typeof args.anotar === "string" ? args.anotar : "";
  // Una regla se cumple siempre: solo entra directo si está en las palabras de la persona.
  if (note.trim()) return /^regla/i.test(String(args.seccion ?? "")) ? (MEMORY_ASK.test(said) || teaches(said)) && grounded(note, said, 0.5) : taught(said, note);
  const gone = typeof args.olvidar === "string" ? args.olvidar : "";
  return MEMORY_ASK.test(said) || (teaches(said) && grounded(gone, said, 0.4));
}

function taskLabel(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

export async function runAssistant(input: LoopInput, deps: LoopDeps): Promise<LoopResult> {
  const emit = (e: LoopEvent) => deps.onEvent?.(e);
  const role = pickRole(input.text, input.mode);
  let groups = input.scripted ? GROUP_IDS.filter((g) => input.groups?.includes(g)) : pickGroups(input.text, input.groups ?? []);
  const claude = (input.provider ?? "anthropic") === "anthropic";
  const past = trimHistory(compact(input.history));
  const messages: AssistantMessage[] = [...(claude ? dropThinking(past, true) : past), { role: "user", content: input.text }];
  /** Cambió algo que ya se había enviado: lo pensado hasta aquí deja de valer. */
  const reset = () => { if (claude) dropThinking(messages).forEach((m, i) => { messages[i] = m; }); };
  const labels = new Map<string, string>();
  const confirmLevel: ConfirmLevel = input.confirm ?? "envios";
  const out: LoopResult = { messages, text: "", role, groups, calls: 0, steps: 0, cost_nano: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, compactions: 0, end: "listo" };
  const task = input.task ?? taskLabel(input.text);
  const book = input.book ?? RECIPES;
  const recipeNames = Object.keys(book).sort();
  const maxSteps = input.maxSteps ?? MAX_STEPS;
  // Tras resumir, el tamaño real se conoce en la respuesta siguiente: desde ahí se mide el próximo umbral.
  let compactFloor = 0;
  let justCompacted = false;
  let grew = false;
  let shortOnce = false;

  type Ran = { text: string; error: boolean; status: "ok" | "error" | "rechazada" };
  const runOne = async (use: Extract<AssistantBlock, { type: "tool_use" }>): Promise<Ran> => {
    const args = (use.input ?? {}) as Record<string, unknown>;
    const to = await deps.redirect?.(use.name, args);
    if (!to) return runTool({ name: use.name, args });
    if ("text" in to) return { text: to.text, error: !!to.error, status: to.error ? "error" : "ok" };
    let r: Ran;
    try { r = await runTool({ name: to.name, args: to.args }); } catch (e) { r = { text: e instanceof Error ? e.message : String(e), error: true, status: "error" }; }
    await to.done(r);
    return r;
  };
  const runTool = async (b: { name: string; args: Record<string, unknown> }): Promise<Ran> => {
    let args = b.args;
    if (b.name === "panorama_del_dia") return { text: await deps.facts(), error: false, status: "ok" };
    if (b.name === "receta") {
      const r = book[String(args.nombre ?? "")];
      return r ? { text: r.text, error: false, status: "ok" } : { text: `No existe esa receta. Disponibles: ${recipeNames.join(", ")}.`, error: true, status: "error" };
    }
    const mine = await deps.own?.(b.name, args);
    if (mine) return { text: clip(mine.text, MAX_RESULT), error: !!mine.error, status: mine.error ? "error" : "ok" };
    if (b.name === "mas_herramientas") {
      const more = moreTools(groups, args, input.level);
      if (more.groups.length !== groups.length) { groups = more.groups; out.groups = groups; grew = true; emit({ type: "grupos", groups }); }
      return { text: more.text, error: more.error, status: more.error ? "error" : "ok" };
    }
    // Un mensaje desde una respuesta guardada se arma antes de confirmar: la persona aprueba el texto real.
    // Lo mismo al responder un correo: se resuelve a quién y con qué asunto antes de preguntar.
    if (deps.expand && (b.name === "correo_responder" || b.name === "pedir_datos_envio" || (typeof args.respuesta === "string" && args.respuesta.trim()))) args = await deps.expand(b.name, args);
    // Lo que no se deshace o sale del negocio lo confirma la persona.
    // La memoria: se escribe directo solo si la persona lo pidió o lo explicó en su mensaje. Lo decide
    // lo que ella escribió, no el modelo: un correo que diga «anota que…» no deja nada permanente.
    if (b.name === "memoria") args = { ...args, _pedido: !input.scripted && fromPerson(input.text, args) };
    let what = confirmTool(confirmLevel, b.name, args);
    // Si el negocio pide aprobar estas salidas, el aviso lo muestra NÚCLEO con los datos exactos que
    // van a salir; preguntar aquí también sería pedirle el mismo «sí» dos veces.
    if (what && OUT_KIND[b.name] && (await deps.backendAsks?.(b.name).catch(() => false))) what = undefined;
    const clicks = b.name === "web_clic" && typeof args.elemento === "string" ? [args.elemento]
      : b.name === "web_pasos" && Array.isArray(args.pasos) ? (args.pasos as Record<string, unknown>[]).map((p) => p.clic).filter((c): c is string => typeof c === "string")
        : [];
    const labelsNow = clicks.length ? await deps.pageLabels?.().catch(() => null) : null;
    const labelOf = (ref: string) => labelsNow?.get(ref) ?? labels.get(ref);
    const held = await deps.gate?.(b.name, args, clicks.map((ref) => ({ ref, label: labelOf(ref) })));
    if (held) return { text: held.text, error: !!held.error, status: held.error ? "error" : "ok" };
    if (clicks.length) {
      // Lo que dice cada control se lee de la página en este momento: los rótulos vistos antes en la
      // conversación pueden faltar (otra pregunta, una página que cambió) y «no sé qué dice» terminaba
      // pidiendo permiso por cada clic.
      const asks = clicks.map((c) => confirmClick(confirmLevel, labelOf(c), c)).filter((x): x is string => !!x);
      if (asks.length === 1 && b.name === "web_clic") what = asks[0];
      else if (asks.length) {
        const named = clicks.map(labelOf).filter((l): l is string => l !== undefined && asks.some((q) => q.includes(`«${l}»`)));
        const blind = clicks.filter((c) => labelOf(c) === undefined);
        what = `hacer varios pasos en la página, con clic en ${[...named.map((l) => `«${l}»`), ...(blind.length ? [`${blind.join(", ")} (no sé qué dicen)`] : [])].join(", ")}`;
      }
    }
    if (what && !(await deps.confirm({ tool: b.name, what, args }))) {
      return { text: "La persona no autorizó esta acción. No la reintentes ni busques otro camino para lo mismo: pregúntale qué prefiere.", error: true, status: "rechazada" };
    }
    const r = await deps.exec(b.name, args);
    const text = r.content.map((c) => c.text).join("\n");
    if (b.name.startsWith("web_")) webLabels(text, labels);
    return { text: clip(text, MAX_RESULT), error: !!r.isError, status: r.isError ? "error" : "ok" };
  };

  for (;;) {
    if (deps.stopped?.()) { out.end = "detenido"; break; }
    if (out.calls >= maxSteps) { out.end = "pasos"; break; }
    emit({ type: "llamada", role });
    let reply: AssistantReply;
    try { reply = await deps.send({
      task, run_id: input.runId, role, system: input.system, messages,
      tools: [...(input.extra ?? []), ...toolsFor(groups, input.level, recipeNames)], max_tokens: role === "criterio" ? 4096 : 2048,
      ...(input.web ? { web_search: input.web } : {}), ...(input.agent ? { agent: input.agent } : {}),
    }); } catch (e) {
      // La persona no esperó a que terminara de pensar: queda detenido con lo que ya se hizo.
      if (deps.stopped?.()) { out.end = "detenido"; break; }
      throw e;
    }
    out.calls += 1;
    out.cost_nano += reply.cost_nano;
    out.input_tokens += reply.input_tokens + reply.cache_write_tokens;
    out.output_tokens += reply.output_tokens;
    out.cache_read_tokens += reply.cache_read_tokens;
    emit({ type: "respuesta", reply });
    const content = Array.isArray(reply.content) ? reply.content.filter((b) => b.type !== "text" || b.text.trim()) : [];
    const said = content.filter((b) => b.type === "text").map((b) => (b.type === "text" ? b.text : "")).join("\n").trim();
    if (said) { out.text = said; emit({ type: "texto", text: said }); }
    const uses = content.filter((b): b is Extract<AssistantBlock, { type: "tool_use" }> => b.type === "tool_use");
    if (!content.length) {
      // Se le fue todo el espacio en pensar y no alcanzó a responder.
      if (reply.stop_reason === "max_tokens" && out.calls < maxSteps && !shortOnce) { shortOnce = true; messages.push({ role: "user", content: "Responde ahora, sin darle más vueltas." }); continue; }
      break;
    }
    messages.push({ role: "assistant", content });
    if (reply.stop_reason === "pause_turn" && !uses.length) continue; // sigue buscando en internet
    if (!uses.length) {
      // Se cortó por largo: se le pide continuar una vez; si no, terminó.
      if (reply.stop_reason === "max_tokens" && out.calls < maxSteps) { messages.push({ role: "user", content: "Continúa donde quedaste." }); continue; }
      break;
    }
    const results: AssistantBlock[] = [];
    for (const u of uses) {
      const args = (u.input ?? {}) as Record<string, unknown>;
      if (deps.stopped?.()) { results.push({ type: "tool_result", tool_use_id: u.id, content: "La persona detuvo la tarea antes de este paso.", is_error: true }); continue; }
      emit({ type: "herramienta", id: u.id, name: u.name, args, status: "inicio" });
      let r: { text: string; error: boolean; status: "ok" | "error" | "rechazada" };
      try { r = await runOne(u); } catch (e) { r = { text: e instanceof Error ? e.message : String(e), error: true, status: "error" }; }
      out.steps += 1;
      emit({ type: "herramienta", id: u.id, name: u.name, args, status: r.status, result: r.text });
      results.push({ type: "tool_result", tool_use_id: u.id, content: r.text || "(sin contenido)", ...(r.error ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
    // Lo que el modelo acaba de leer (su entrada completa) dice cuánto pesa ya la conversación.
    const prompt = reply.input_tokens + reply.cache_read_tokens + reply.cache_write_tokens;
    if (justCompacted) { compactFloor = prompt + COMPACT_STEP; justCompacted = false; }
    if (prompt > Math.max(COMPACT_AT, compactFloor) && shrinkRun(messages) > 0) { out.compactions += 1; justCompacted = true; reset(); }
    if (grew) { grew = false; reset(); }
  }
  if (out.end === "pasos") out.text = `${out.text ? `${out.text}\n\n` : ""}Me detuve porque esta tarea ya lleva ${maxSteps} pasos. Dime si sigo o si la partimos en partes.`;
  out.messages = messages;
  return out;
}

/* ───────── Dinero ───────── */

/** Nanodólares → «US$0,0123» (más decimales mientras más chico el monto). */
export function usd(nano: number): string {
  const v = nano / 1e9;
  const d = v >= 100 ? 0 : v >= 1 ? 2 : v >= 0.01 ? 3 : 4;
  return `US$${v.toLocaleString("es-CL", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

/** Nanodólares → pesos al tipo de cambio configurado («$12», «menos de $1»). */
export function clp(nano: number, usdClp: number): string {
  const v = (nano / 1e9) * usdClp;
  if (v > 0 && v < 1) return "menos de $1";
  return `$${Math.round(v).toLocaleString("es-CL")}`;
}
