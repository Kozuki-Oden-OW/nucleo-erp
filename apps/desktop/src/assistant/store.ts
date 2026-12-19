// Estado de la conversación con el asistente. Vive fuera de las pantallas porque el asistente
// navega por NÚCLEO mientras trabaja: la conversación sigue aunque cambie la sección, y la
// confirmación de lo que no se deshace aparece donde esté la persona.
import { useSyncExternalStore } from "react";
import { agentSettings, LABEL } from "../agent/host";
import { activity } from "../agent/cursor";
import { expandReply, shipAsk, replyArgs, runTool, type AgentLevel, type ToolResult } from "../agent/tools";
import { errorMessage, type AssistantMessage, type AssistantStatus, type Backend } from "../data";
import { todayIso } from "../lib/format";
import { isOfficeMode } from "../data/tauri";
import { OUT_KIND } from "./groups";
import { runAssistant, type ConfirmAsk, type LoopEvent } from "./loop";
import { systemPrompt } from "./prompt";
import { loadVoicePrefs, saveVoicePrefs, speak, stopSpeaking, type VoicePrefs } from "./voice";

export type ChatItem =
  | { kind: "user"; id: number; text: string }
  | { kind: "assistant"; id: number; text: string }
  | { kind: "tool"; id: number; key: string; name: string; label: string; status: "inicio" | "ok" | "error" | "rechazada" }
  | { kind: "cost"; id: number; role: "rapido" | "criterio"; calls: number; steps: number; cost_nano: number; usd_clp: number; end: "listo" | "detenido" | "pasos" }
  | { kind: "error"; id: number; text: string };

export type Mode = "auto" | "rapido" | "criterio";

export interface AssistantState {
  company: string | null;
  status: AssistantStatus | null;
  items: ChatItem[];
  busy: boolean;
  /** Qué está haciendo ahora («pensando», «revisando ventas»…). */
  doing: string;
  speaking: boolean;
  mode: Mode;
  confirm: ConfirmAsk | null;
  prefs: VoicePrefs;
}

const OWN_LABEL: Record<string, string> = {
  panorama_del_dia: "revisando el panorama del día", pasada_del_dia: "revisando lo pendiente del día", correo_bandeja: "revisando la bandeja de entrada", correo_leer: "leyendo un correo", correo_responder: "respondiendo un correo", correo_adjunto: "guardando un adjunto",
  ejecutar_flujo_web: "recorriendo un flujo en la página", flujos_web: "revisando los flujos", guardar_flujo_web: "guardando un flujo", respuestas: "revisando las respuestas guardadas", guardar_respuesta: "guardando una respuesta", estado_permisos: "revisando los permisos", receta: "leyendo la receta", mas_herramientas: "tomando más herramientas",
  informe_negocio: "revisando el informe", ver_venta: "abriendo una venta", listar_envios: "revisando envíos", cuentas_dinero: "revisando las cuentas",
  conciliacion_banco: "revisando la conciliación", web_abrir: "abriendo una página", web_leer: "leyendo la página", web_clic: "haciendo clic en la página", web_pasos: "haciendo varios pasos en la página",
  web_escribir: "escribiendo en la página", listar_documentos_sii: "revisando documentos del SII", emitir_venta_sii: "emitiendo un documento", enviar_correo: "enviando un correo",
};
export const toolLabel = (name: string): string => OWN_LABEL[name] ?? LABEL[name] ?? name.replace(/_/g, " ");

let state: AssistantState = { company: null, status: null, items: [], busy: false, doing: "", speaking: false, mode: "auto", confirm: null, prefs: loadVoicePrefs() };
let history: AssistantMessage[] = [];
let groups: string[] = [];
let seq = 0;
let runSeq = 0;
let stopFlag = false;
let answerConfirm: ((ok: boolean) => void) | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<AssistantState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const push = (item: ChatItem) => set({ items: [...state.items, item] });
const nextId = () => (seq += 1);

export function useAssistant(): AssistantState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);
}
export const assistantState = (): AssistantState => state;

/** Asocia la conversación al negocio abierto (al cambiar de empresa se parte de cero). */
export async function bindAssistant(backend: Backend, company: string): Promise<void> {
  if (state.company !== company) {
    stopAssistant();
    history = []; groups = [];
    set({ company, status: null, items: [], busy: false, doing: "", confirm: null });
  }
  await refreshAssistant(backend);
}

export async function refreshAssistant(backend: Backend): Promise<void> {
  try { set({ status: await backend.assistantStatus() }); } catch { /* sin sesión todavía */ }
}

export function setAssistantStatus(status: AssistantStatus): void { set({ status }); }
export function setMode(mode: Mode): void { set({ mode }); }
export function setVoicePrefs(prefs: VoicePrefs): void {
  saveVoicePrefs(prefs);
  if (!prefs.voice || prefs.muted) { stopSpeaking(); set({ prefs, speaking: false }); } else set({ prefs });
}

export function newChat(): void {
  if (state.busy) return;
  stopSpeaking();
  history = []; groups = [];
  set({ items: [], speaking: false });
}

export function stopAssistant(): void {
  stopFlag = true;
  stopSpeaking();
  answerConfirm?.(false);
  set({ speaking: false });
}

export function answer(ok: boolean): void { answerConfirm?.(ok); }

function say(text: string): void {
  if (!state.prefs.voice || state.prefs.muted) return;
  speak(text, (speaking) => set({ speaking }), state.prefs.kind);
}

/** Repite en voz alta un texto (botón «Escuchar»), aunque la voz automática esté apagada. */
export function listen(text: string): void { speak(text, (speaking) => set({ speaking }), state.prefs.kind); }

/** Corta la voz (botón «Detener voz»). No detiene el trabajo del asistente. */
export function stopListening(): void { stopSpeaking(); set({ speaking: false }); }

export async function sendToAssistant(backend: Backend, who: { company: string; user: string }, text: string): Promise<void> {
  const ask = text.trim();
  if (!ask || state.busy) return;
  stopFlag = false;
  stopSpeaking();
  push({ kind: "user", id: nextId(), text: ask });
  set({ busy: true, doing: "pensando", speaking: false });
  const name = state.status?.persona.name ?? "El asistente";
  try {
    const level: AgentLevel = (await agentSettings(backend).catch(() => null))?.level ?? "borradores";
    const onEvent = (e: LoopEvent) => {
      if (e.type === "llamada") set({ doing: e.role === "criterio" ? "analizando" : "pensando" });
      else if (e.type === "texto") push({ kind: "assistant", id: nextId(), text: e.text });
      else if (e.type === "herramienta") {
        const label = toolLabel(e.name);
        if (e.status === "inicio") { push({ kind: "tool", id: nextId(), key: e.id, name: e.name, label, status: "inicio" }); set({ doing: label }); }
        else set({ items: state.items.map((it) => (it.kind === "tool" && it.key === e.id ? { ...it, status: e.status } : it)) });
      }
    };
    const r = await runAssistant({
      text: ask, history, mode: state.mode, runId: `c${Date.now().toString(36)}-${(runSeq += 1)}`, level, groups,
      system: systemPrompt({ company: who.company, user: who.user, today: todayIso(), level, tone: state.status?.tone, notes: state.status?.notes }),
      confirm: state.status?.confirm,
    }, {
      send: (req) => backend.assistantMessage(req),
      pageLabels: async () => new Map(((await backend.browserRead()).page.frames ?? []).flatMap((f) => f.controls).map((c) => [`w${c.n}`, c.l] as [string, string])),
      facts: () => backend.assistantFacts(),
      exec: async (tool, args) => {
        activity(`${name} está trabajando · ${toolLabel(tool)}`, stopAssistant);
        // La compuerta del backend decide si pasa y la deja anotada; si no pasa, el motivo vuelve al modelo.
        let pass: number | null;
        try { pass = await backend.agentCallBegin(tool, args); } catch (e) { return { content: [{ type: "text", text: errorMessage(e) }], isError: true }; }
        let r: ToolResult | null = null;
        try { r = await runTool(backend, level, tool, args); return r; }
        finally {
          await backend.agentCallEnd(pass, !!r && !r.isError, r?.isError ? r.content.map((c) => c.text).join(" ").slice(0, 300) : "").catch(() => {});
          // Lo anotado en la memoria acompaña la conversación siguiente: se relee el estado.
          if (tool === "memoria") await refreshAssistant(backend);
        }
      },
      expand: async (tool, args) => {
        // El mensaje al cliente se arma antes de preguntar: la persona ve a quién va y qué dice.
        if (tool === "pedir_datos_envio") { const q = await shipAsk(backend, args); return { ...args, canal: q.canal, para: q.para, texto: q.texto }; }
        return expandReply(backend, tool === "correo_responder" ? await replyArgs(backend, args) : args);
      },
      confirm: (c) => new Promise<boolean>((resolve) => {
        answerConfirm = (ok) => { answerConfirm = null; set({ confirm: null }); resolve(ok); };
        set({ confirm: c, doing: "esperando tu confirmación" });
      }),
      onEvent,
      stopped: () => stopFlag,
      // Con el programa de verdad, lo que sale lo aprueba el aviso de NÚCLEO cuando la política lo pide.
      backendAsks: async (tool) => {
        const kind = OUT_KIND[tool];
        if (!kind || backend.kind !== "tauri" || isOfficeMode()) return false;
        return (await backend.agentsOverview()).policy.ask[kind] !== false;
      },
    });
    history = r.messages;
    groups = r.groups;
    if (r.end === "pasos") push({ kind: "assistant", id: nextId(), text: r.text.split("\n\n").pop() ?? r.text });
    push({ kind: "cost", id: nextId(), role: r.role, calls: r.calls, steps: r.steps, cost_nano: r.cost_nano, usd_clp: state.status?.usd_clp ?? 0, end: r.end });
    if (r.text && r.end !== "detenido") say(r.text);
  } catch (e) {
    push({ kind: "error", id: nextId(), text: errorMessage(e) });
  } finally {
    answerConfirm = null;
    set({ busy: false, doing: "", confirm: null });
    void refreshAssistant(backend);
  }
}
