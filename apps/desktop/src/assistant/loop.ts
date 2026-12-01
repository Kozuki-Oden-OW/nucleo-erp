// Conversación del asistente de NÚCLEO: pregunta al modelo, ejecuta las herramientas que pide (las
// mismas que usa Claude desde fuera, con los mismos permisos), le devuelve los resultados y repite
// hasta que responde. Lo que no se deshace se confirma con la persona en la pantalla, no se deja a
// criterio del modelo. Sin dependencias de la interfaz: todo lo externo llega por `LoopDeps`.
import type { AgentLevel, ToolResult } from "../agent/tools";
import type { AssistantBlock, AssistantMessage, AssistantReply, AssistantRequest } from "../data";
import { CONFIRM, GROUPS, GROUP_IDS, RISKY_CLICK, pickGroups, pickRole, toolsFor, webLabels } from "./groups";
import { RECIPES, RECIPE_NAMES } from "./recipes";

export const MAX_STEPS = 40;
/** Un resultado más largo que esto se recorta: casi siempre es una lectura sin filtro. */
export const MAX_RESULT = 14000;
/** Al empezar un pedido nuevo, los resultados de pedidos anteriores se resumen a esto. */
const OLD_RESULT = 500;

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
  onEvent?(e: LoopEvent): void;
  /** La persona pulsó «Detener». */
  stopped?(): boolean;
}

export interface LoopInput {
  text: string;
  history: AssistantMessage[];
  mode: "auto" | "rapido" | "criterio";
  system: string;
  runId: string;
  level: AgentLevel;
  groups?: string[];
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

function taskLabel(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

export async function runAssistant(input: LoopInput, deps: LoopDeps): Promise<LoopResult> {
  const emit = (e: LoopEvent) => deps.onEvent?.(e);
  const role = pickRole(input.text, input.mode);
  let groups = pickGroups(input.text, input.groups ?? []);
  const messages: AssistantMessage[] = [...compact(input.history), { role: "user", content: input.text }];
  const labels = new Map<string, string>();
  const out: LoopResult = { messages, text: "", role, groups, calls: 0, steps: 0, cost_nano: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, end: "listo" };
  const task = taskLabel(input.text);

  const runOne = async (b: Extract<AssistantBlock, { type: "tool_use" }>): Promise<{ text: string; error: boolean; status: "ok" | "error" | "rechazada" }> => {
    const args = (b.input ?? {}) as Record<string, unknown>;
    if (b.name === "panorama_del_dia") return { text: await deps.facts(), error: false, status: "ok" };
    if (b.name === "receta") {
      const r = RECIPES[String(args.nombre ?? "")];
      return r ? { text: r.text, error: false, status: "ok" } : { text: `No existe esa receta. Disponibles: ${RECIPE_NAMES.join(", ")}.`, error: true, status: "error" };
    }
    if (b.name === "mas_herramientas") {
      const asked = (Array.isArray(args.grupos) ? args.grupos.map(String) : []).filter((g) => GROUP_IDS.includes(g));
      if (!asked.length) return { text: `Indica al menos un grupo: ${GROUP_IDS.filter((g) => !groups.includes(g)).join(", ")}.`, error: true, status: "error" };
      groups = GROUP_IDS.filter((g) => groups.includes(g) || asked.includes(g));
      out.groups = groups;
      emit({ type: "grupos", groups });
      return { text: `Listo: desde ahora tienes ${asked.map((g) => GROUPS.find((x) => x.id === g)!.label).join(", ")}.`, error: false, status: "ok" };
    }
    // Lo que no se deshace o sale del negocio lo confirma la persona.
    let what = CONFIRM[b.name];
    if (b.name === "web_clic" && typeof args.elemento === "string") {
      const label = labels.get(args.elemento);
      if (label === undefined) what = `hacer clic en el control ${args.elemento} de la página (no sé qué dice)`;
      else if (RISKY_CLICK.test(label)) what = `hacer clic en «${label}» en la página web`;
    }
    // Varios pasos de una vez: se confirma si alguno de sus clics compromete algo o no se sabe qué dice.
    if (b.name === "web_pasos" && Array.isArray(args.pasos)) {
      const clics = (args.pasos as Record<string, unknown>[]).map((p) => p.clic).filter((c): c is string => typeof c === "string");
      const ciegos = clics.filter((c) => labels.get(c) === undefined);
      const riesgosos = clics.map((c) => labels.get(c)).filter((l): l is string => l !== undefined && RISKY_CLICK.test(l));
      if (ciegos.length) what = `hacer varios pasos en la página, con clic en ${ciegos.join(", ")} (no sé qué dicen)`;
      else if (riesgosos.length) what = `hacer varios pasos en la página, con clic en ${riesgosos.map((l) => `«${l}»`).join(", ")}`;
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
    if (out.calls >= MAX_STEPS) { out.end = "pasos"; break; }
    emit({ type: "llamada", role });
    const reply = await deps.send({
      task, run_id: input.runId, role, system: input.system, messages,
      tools: toolsFor(groups, input.level, RECIPE_NAMES), max_tokens: role === "criterio" ? 4096 : 2048,
    });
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
    if (!content.length) break;
    messages.push({ role: "assistant", content });
    if (!uses.length) {
      // Se cortó por largo: se le pide continuar una vez; si no, terminó.
      if (reply.stop_reason === "max_tokens" && out.calls < MAX_STEPS) { messages.push({ role: "user", content: "Continúa donde quedaste." }); continue; }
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
  }
  if (out.end === "pasos") out.text = `${out.text ? `${out.text}\n\n` : ""}Me detuve porque esta tarea ya lleva ${MAX_STEPS} pasos. Dime si sigo o si la partimos en partes.`;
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
