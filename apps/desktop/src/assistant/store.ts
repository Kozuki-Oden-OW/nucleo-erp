// Estado de la conversación con el asistente. Vive fuera de las pantallas porque el asistente
// navega por NÚCLEO mientras trabaja: la conversación sigue aunque cambie la sección, y la
// confirmación de lo que no se deshace aparece donde esté la persona.
import { useSyncExternalStore } from "react";
import { agentSettings, LABEL } from "../agent/host";
import { activity } from "../agent/cursor";
import { Grounding, reviewReply } from "../agent/replies";
import { expandReply, shipAsk, replyArgs, runTool, type AgentLevel, type ToolResult } from "../agent/tools";
import { errorMessage, type AssistantChat, type AssistantMessage, type AssistantPass, type AssistantPassProposal, type AssistantStatus, type AutoReplySettings, type Backend, type PendingNote, type ShiftDue, type TurnEnd } from "../data";
import { todayIso } from "../lib/format";
import { isOfficeMode } from "../data/tauri";
import { agentWork } from "../lib/activity";
import { withoutScreen } from "./context";
import { OUT_KIND, irreversible, wantsPass, wantsResume } from "./groups";
import { compact, runAssistant, trimHistory, type ConfirmAsk, type LoopDeps, type LoopEvent } from "./loop";
import { learnRequest, procedureText, readLearned, teaches, type SectionId } from "./memory";
import { autoRound, pendingMails, rehearse, type AutoCtx, type Rehearsal, type RoundReport } from "./auto";
import { assistantBrain, bothBrains, localBrain, type Brain } from "./brain";
import { RESOLVE_TOOL, TEXT_ARG, flowReadsOnly, passContext, passMessages, passSteps, runPass, together, waitingText } from "./pass";
import { systemPrompt } from "./prompt";
import { recipeBook, type RecipeBook } from "./recipes";
import { loadVoicePrefs, saveVoicePrefs, speak, stopSpeaking, type VoicePrefs } from "./voice";

/** Lo que el asistente aprendió de un mensaje de la persona. */
export interface LearnedItem { rules: { text: string; section: SectionId; /** La línea que reemplazó. */ old: string | null }[]; procedure: { name: string; title: string; /** Lo que decía antes, para poder volver. */ before: { title: string; text: string } | null } | null; /** Lo que no se pudo guardar y por qué. */ failed: string[]; undone: boolean }
export type ChatItem =
  | { kind: "user"; id: number; text: string }
  | { kind: "assistant"; id: number; text: string }
  | { kind: "tool"; id: number; key: string; name: string; label: string; status: "inicio" | "ok" | "error" | "rechazada" }
  | { kind: "cost"; id: number; role: "rapido" | "criterio"; calls: number; steps: number; cost_nano: number; usd_clp: number; end: "listo" | "detenido" | "pasos" }
  | { kind: "learned"; id: number; item: LearnedItem }
  /** El asistente propone anotar algo que descubrió trabajando. */
  | { kind: "note"; id: number; note: PendingNote; state: "espera" | "guardada" | "descartada" }
  | { kind: "pass"; id: number; uid: string }
  | { kind: "mark"; id: number; text: string }
  | { kind: "error"; id: number; text: string };

export type Mode = "auto" | "rapido" | "criterio";
export interface Who { company: string; user: string }

export interface AssistantState {
  /** Negocio y persona de esta conversación. */
  owner: string | null;
  status: AssistantStatus | null;
  /** La conversación guardada en curso (null = todavía no se escribe nada). */
  chat: string | null;
  items: ChatItem[];
  busy: boolean;
  /** Qué está haciendo ahora («pensando», «revisando ventas»…). */
  doing: string;
  speaking: boolean;
  mode: Mode;
  confirm: ConfirmAsk | null;
  prefs: VoicePrefs;
  /** La última pasada completa (o la que está corriendo). */
  pass: AssistantPass | null;
  passRunning: boolean;
  /** Turnos de los especialistas y pasadas anteriores que todavía tienen algo por decidir. */
  passes: AssistantPass[];
  /** El turno que está corriendo, si hay uno. */
  shift: { agent: string; name: string; uid: string } | null;
}

const OWN_LABEL: Record<string, string> = {
  panorama_del_dia: "revisando el panorama del día", pasada_del_dia: "revisando lo pendiente del día", correo_bandeja: "revisando la bandeja de entrada", correo_leer: "leyendo un correo", correo_responder: "respondiendo un correo", correo_adjunto: "guardando un adjunto",
  ejecutar_flujo_web: "recorriendo un flujo en la página", flujos_web: "revisando los flujos", guardar_flujo_web: "guardando un flujo", respuestas: "revisando las respuestas guardadas", guardar_respuesta: "guardando una respuesta", estado_permisos: "revisando los permisos", receta: "leyendo la receta", mas_herramientas: "tomando más herramientas",
  informe_negocio: "revisando el informe", ver_venta: "abriendo una venta", listar_envios: "revisando envíos", cuentas_dinero: "revisando las cuentas",
  conciliacion_banco: "revisando la conciliación", web_abrir: "abriendo una página", web_leer: "leyendo la página", web_clic: "haciendo clic en la página", web_pasos: "haciendo varios pasos en la página",
  web_escribir: "escribiendo en la página", listar_documentos_sii: "revisando documentos del SII", emitir_venta_sii: "emitiendo un documento", enviar_correo: "enviando un correo",
};
export const toolLabel = (name: string): string => OWN_LABEL[name] ?? LABEL[name] ?? name.replace(/_/g, " ");

let state: AssistantState = { owner: null, status: null, chat: null, items: [], busy: false, doing: "", speaking: false, mode: "auto", confirm: null, prefs: loadVoicePrefs(), pass: null, passRunning: false, passes: [], shift: null };
let history: AssistantMessage[] = [];
let groups: string[] = [];
/** Lo que recuerda de conversaciones anteriores: se arma al empezar cada una y no cambia dentro de ella
 *  (así las instrucciones siguen en la caché del modelo). */
let recall: string | null = null;
let seenNotes = new Set<number>();
let seq = 0;
let runSeq = 0;
let stopFlag = false;
let answerConfirm: ((ok: boolean) => void) | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<AssistantState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
type NewItem = ChatItem extends infer T ? (T extends { id: number } ? Omit<T, "id"> : never) : never;
const push = (item: NewItem) => { const it = { ...item, id: (seq += 1) } as ChatItem; set({ items: [...state.items, it] }); return it.id; };
const patchItem = (id: number, f: (it: ChatItem) => ChatItem) => set({ items: state.items.map((it) => (it.id === id ? f(it) : it)) });

export function useAssistant(): AssistantState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);
}
export const assistantState = (): AssistantState => state;

/** Hasta cuántas horas después se retoma sola la última conversación al abrir NÚCLEO. Más vieja no se
 *  pone en pantalla, pero el asistente igual la recuerda. */
const RESUME_HOURS = 18;

/** Asocia la conversación al negocio y a la persona. Al abrir NÚCLEO se retoma la última conversación. */
export async function bindAssistant(backend: Backend, company: string, user = ""): Promise<void> {
  const owner = `${company}|${user}`;
  attention = () => { void backend.windowAttention().catch(() => undefined); };
  const fresh = state.owner !== owner;
  if (fresh) {
    stopAssistant();
    history = []; groups = []; recall = null; seenNotes = new Set();
    set({ owner, status: null, chat: null, items: [], busy: false, doing: "", confirm: null, pass: null, passRunning: false, passes: [], shift: null });
  }
  await refreshAssistant(backend);
  if (!fresh || state.owner !== owner) return;
  try {
    const [last, passes] = await Promise.all([backend.assistantChats("", 1), backend.assistantPasses(25)]);
    if (state.owner !== owner || state.busy || state.items.length) return;
    const full = passes.find((p) => !p.agent) ?? null;
    set({ pass: full, passes: passes.filter((p) => p !== full && isFresh(p) && hasOpen(p)) });
    const c = last[0];
    if (c && Date.now() - Date.parse(c.last_at) < RESUME_HOURS * 3_600_000) await openChat(backend, c.uid);
  } catch { /* sin sesión o sin conversaciones: se parte en blanco */ }
}

/** Días que una propuesta sin decidir sigue a la vista: después los datos ya cambiaron. */
const FRESH_DAYS = 4;
export const isFresh = (p: AssistantPass) => Date.parse(todayIso()) - Date.parse(p.day) <= FRESH_DAYS * 86_400_000;
const isOpen = (x: AssistantPassProposal) => x.state === "propuesta" || x.state === "fallo";
export const hasOpen = (p: AssistantPass): boolean => p.proposals.some(isOpen);
/** La pasada completa y los turnos que siguen a la vista, la más nueva primero. */
const everyPass = (): AssistantPass[] => [...(state.pass ? [state.pass] : []), ...state.passes].sort((a, b) => b.started_at.localeCompare(a.started_at));
const allPasses = (): AssistantPass[] => everyPass().filter(isFresh);
export const passOf = (s: AssistantState, uid: string): AssistantPass | null => (s.pass?.uid === uid ? s.pass : s.passes.find((p) => p.uid === uid) ?? null);
const waitingNow = () => waitingText(together(allPasses()));
/** Cuántas propuestas esperan a la persona, de todas las pasadas y turnos. */
export const openCount = (s: AssistantState): number => [s.pass, ...s.passes].reduce((n, p) => n + (p && isFresh(p) ? p.proposals.filter((x) => x.state === "propuesta").length : 0), 0);

export async function refreshAssistant(backend: Backend): Promise<void> {
  try { set({ status: await backend.assistantStatus() }); } catch { /* sin sesión todavía */ }
}

export function setAssistantStatus(status: AssistantStatus): void { set({ status }); }
export function setMode(mode: Mode): void { set({ mode }); }
export function setVoicePrefs(prefs: VoicePrefs): void {
  saveVoicePrefs(prefs);
  if (!prefs.voice || prefs.muted) { stopSpeaking(); set({ prefs, speaking: false }); } else set({ prefs });
}

/** Empieza otra conversación. La anterior queda guardada y el asistente la recuerda. */
export function newChat(): void {
  if (state.busy) return;
  stopSpeaking();
  history = []; groups = []; recall = null;
  set({ items: [], chat: null, speaking: false });
}

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); };

/** Abre una conversación guardada para seguirla. */
export async function openChat(backend: Backend, uid: string): Promise<void> {
  if (state.busy) return;
  const c: AssistantChat = await backend.assistantChat(uid);
  if (state.busy) return;
  stopSpeaking();
  history = Array.isArray(c.messages) ? c.messages : []; groups = []; recall = null;
  // Sin la conversación con el modelo (pesaba demasiado), se retoma con lo que se dijo.
  if (!history.length) history = c.list.slice(-6).flatMap((t): AssistantMessage[] => [{ role: "user", content: t.ask }, { role: "assistant", content: [{ type: "text", text: t.answer || "(sin respuesta)" }] }]);
  const items: ChatItem[] = [{ kind: "mark", id: (seq += 1), text: `Conversación del ${when(c.started_at)}` }];
  const passAt = c.list.filter((t) => t.actions.some((x) => x.name === "pasada")).at(-1)?.id;
  for (const t of c.list) {
    items.push({ kind: "user", id: (seq += 1), text: t.ask });
    // La última pasada de hoy vuelve con sus botones; las anteriores, como texto.
    if (t.id === passAt && state.pass?.day === todayIso() && t.ended !== "error") items.push({ kind: "pass", id: (seq += 1), uid: state.pass.uid });
    else if (t.answer) items.push({ kind: t.ended === "error" ? "error" : "assistant", id: (seq += 1), text: t.answer });
  }
  set({ items, chat: uid, speaking: false });
}

/** Borra una conversación guardada. */
export async function deleteChat(backend: Backend, uid: string): Promise<void> {
  await backend.assistantChatDelete(uid);
  if (state.chat === uid) newChat();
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

/* ───────── Lo común de todo encargo ───────── */

const levelOf = async (backend: Backend): Promise<AgentLevel> => (await agentSettings(backend).catch(() => null))?.level ?? "borradores";
const askPerson = (c: ConfirmAsk) => new Promise<boolean>((resolve) => {
  answerConfirm = (ok) => { answerConfirm = null; set({ confirm: null }); resolve(ok); };
  set({ confirm: c, doing: "esperando tu confirmación" });
  attention();
});
/** Lo que espera a la persona se nota aunque NÚCLEO esté minimizado. */
let attention: () => void = () => undefined;

function depsFor(backend: Backend, level: AgentLevel): LoopDeps {
  const name = state.status?.persona.name ?? "El asistente";
  return {
    // «Detener» no espera a que el modelo termine de pensar: la respuesta que venga se ignora.
    send: (req) => new Promise((ok, no) => {
      const t = setInterval(() => { if (stopFlag) { clearInterval(t); no(new Error("Se detuvo la tarea.")); } }, 150);
      backend.assistantMessage(req).then(ok, no).finally(() => clearInterval(t));
    }),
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
        // Lo anotado en la memoria rige desde el mensaje siguiente, y lo que propuso se pregunta aquí mismo.
        if (tool === "memoria") { await refreshAssistant(backend); await showNotes(backend); }
      }
    },
    expand: async (tool, args) => {
      // El mensaje al cliente se arma antes de preguntar: la persona ve a quién va y qué dice.
      if (tool === "pedir_datos_envio") { const q = await shipAsk(backend, args); return { ...args, canal: q.canal, para: q.para, texto: q.texto }; }
      return expandReply(backend, tool === "correo_responder" ? await replyArgs(backend, args) : args);
    },
    own: async (tool, args) => {
      if (tool !== "conversaciones") return null;
      return { text: await backend.assistantHistory(String(args.buscar ?? ""), String(args.fecha ?? ""), typeof args.ver === "number" ? args.ver : 0) };
    },
    confirm: askPerson,
    stopped: () => stopFlag,
    // Con el programa de verdad, lo que sale lo aprueba el aviso de NÚCLEO cuando la política lo pide.
    backendAsks: async (tool) => {
      const kind = OUT_KIND[tool];
      if (!kind || backend.kind !== "tauri" || isOfficeMode()) return false;
      return (await backend.agentsOverview()).policy.ask[kind] !== false;
    },
  };
}

/** Las notas que el asistente quiso anotar por su cuenta se preguntan en la misma conversación. */
async function showNotes(backend: Backend): Promise<void> {
  const v = await backend.assistantNotes().catch(() => null);
  for (const note of v?.pending ?? []) if (!seenNotes.has(note.id)) { seenNotes.add(note.id); push({ kind: "note", note, state: "espera" }); }
}
/** «Sí, recuérdalo» / «No». */
export async function resolveNote(backend: Backend, item: number, id: number, accept: boolean): Promise<void> {
  await backend.assistantNoteResolve(id, accept);
  patchItem(item, (it) => (it.kind === "note" ? { ...it, state: accept ? "guardada" : "descartada" } : it));
  await refreshAssistant(backend);
}

async function promptFor(backend: Backend, who: Who, level: AgentLevel): Promise<{ system: string; book: RecipeBook }> {
  const own = await backend.assistantProcedures().catch(() => []);
  if (recall === null) recall = await backend.assistantRecall(state.chat ?? "").catch(() => "");
  const book = recipeBook(own);
  const team = await backend.teamBoard(true, 10).then((v) => v.notes.map((n) => `- de ${n.from}${n.to ? ` para ${n.to}` : ""}${n.about ? ` (${n.about})` : ""}: ${n.text.slice(0, 300)} · id ${n.uid}`).join("\n"), () => "");
  return { book, system: systemPrompt({ company: who.company, user: who.user, today: todayIso(), level, tone: state.status?.tone, notes: state.status?.notes, recall, book, own: own.map((p) => p.name), waiting: waitingNow(), team }) };
}

const newRun = (k: string) => `${k}${Date.now().toString(36)}-${(runSeq += 1)}`;

async function saveTurn(backend: Backend, t: { ask: string; answer: string; actions: { name: string; status: string }[]; cost: number; ended: TurnEnd }): Promise<void> {
  try {
    const uid = await backend.assistantChatSave({ chat_uid: state.chat, ask: t.ask, answer: t.answer, actions: t.actions, cost_nano: t.cost, ended: t.ended, messages: trimHistory(compact(history)) });
    set({ chat: uid });
  } catch { /* no poder guardarla no interrumpe el trabajo */ }
}

/* ───────── Aprender de lo que la persona explica ───────── */

async function learn(backend: Backend, ask: string, before: string, already: boolean): Promise<number> {
  if (!teaches(ask) || (already && ask.length < 250)) return 0;
  const procs = await backend.assistantProcedures().catch(() => []);
  const text = procedureText(ask);
  if (procs.some((p) => p.text === text)) return 0; // ya lo tiene tal cual
  const reply = await backend.assistantMessage(learnRequest({ message: ask, before, memory: state.status?.notes ?? "", procedures: procs, runId: newRun("a") }));
  const got = readLearned(reply, ask);
  const item: LearnedItem = { rules: [], procedure: null, failed: [], undone: false };
  for (const r of got.rules) {
    let old: string | null = null;
    // La línea vieja se saca antes: si la nueva no entra, vuelve a su lugar.
    if (r.replaces) old = await backend.assistantNoteForget(r.replaces, "").then((l) => l.replace(/^[-•*]\s*/, ""), () => null);
    try { const w = await backend.assistantNoteWrite(r.text, r.section, true); item.rules.push({ text: w.text, section: r.section, old }); }
    catch (e) {
      if (old) await backend.assistantNoteWrite(old, r.section, true).catch(() => undefined);
      const why = errorMessage(e);
      if (!/ya est[aá] en la memoria/i.test(why)) item.failed.push(`«${r.text}»: ${why}`);
    }
  }
  if (got.procedure && text.length >= 40) {
    const prior = procs.find((p) => p.name === got.procedure!.name);
    try { const p = await backend.assistantProcedureSave(got.procedure.name, got.procedure.title, text); item.procedure = { name: p.name, title: p.title, before: prior ? { title: prior.title, text: prior.text } : null }; }
    catch (e) { item.failed.push(`«${got.procedure.title}»: ${errorMessage(e)}`); }
  }
  if (item.rules.length || item.procedure || item.failed.length) { push({ kind: "learned", item }); await refreshAssistant(backend); }
  return reply.cost_nano;
}

/** «Quitar»: deshace lo aprendido de un mensaje y deja la memoria como estaba. */
export async function undoLearned(backend: Backend, id: number): Promise<void> {
  const it = state.items.find((x) => x.id === id);
  if (it?.kind !== "learned" || it.item.undone) return;
  for (const r of it.item.rules) {
    await backend.assistantNoteForget(r.text, r.section).catch(() => undefined);
    if (r.old) await backend.assistantNoteWrite(r.old, r.section, true).catch(() => undefined);
  }
  const p = it.item.procedure;
  if (p) { if (p.before) await backend.assistantProcedureSave(p.name, p.before.title, p.before.text); else await backend.assistantProcedureDelete(p.name); }
  patchItem(id, (x) => (x.kind === "learned" ? { ...x, item: { ...x.item, undone: true } } : x));
  await refreshAssistant(backend);
}

/* ───────── Un encargo ───────── */

export async function sendToAssistant(backend: Backend, who: Who, text: string): Promise<void> {
  const ask = text.trim();
  if (!ask) return;
  lastAsk = Date.now();
  // La persona manda: el turno en curso se guarda donde va y sigue cuando ella termine.
  if (state.shift) await yieldShift();
  if (state.busy) return;
  // Lo que ella escribió: es lo que se muestra, se guarda y de lo que se aprende.
  const said = withoutScreen(ask);
  if (wantsPass(said)) return passFromChat(backend, who, said);
  stopFlag = false;
  stopSpeaking();
  const before = lastAnswer();
  push({ kind: "user", text: said });
  set({ busy: true, doing: "pensando", speaking: false });
  const actions: { name: string; status: string }[] = [];
  let turn: { answer: string; cost: number; ended: TurnEnd } = { answer: "", cost: 0, ended: "error" };
  try {
    const level = await levelOf(backend);
    const { system, book } = await promptFor(backend, who, level);
    const onEvent = (e: LoopEvent) => {
      if (e.type === "llamada") set({ doing: e.role === "criterio" ? "analizando" : "pensando" });
      else if (e.type === "texto") push({ kind: "assistant", text: e.text });
      else if (e.type === "herramienta") {
        const label = toolLabel(e.name);
        if (e.status === "inicio") { push({ kind: "tool", key: e.id, name: e.name, label, status: "inicio" }); set({ doing: label }); }
        else { actions.push({ name: e.name, status: e.status }); set({ items: state.items.map((it) => (it.kind === "tool" && it.key === e.id ? { ...it, status: e.status } : it)) }); }
      }
    };
    const deps = depsFor(backend, level);
    const r = await runAssistant({
      text: ask, history, mode: state.mode, runId: newRun("c"), level, groups, system, book, confirm: state.status?.confirm, provider: state.status?.provider,
      extra: waitingNow() ? [RESOLVE_TOOL] : [],
    }, {
      ...deps, onEvent, ...guard(backend, deps, [ask, system, ...history.map((m) => (typeof m.content === "string" ? m.content : m.content.map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content : "")).join("\n")))]),
      redirect: async (name, args) => {
        if (name !== "resolver_propuesta") return null;
        const p = proposalOf(Number(args.numero));
        if (!p || p.state === "hecha" || p.state === "descartada") return { text: `No hay una propuesta n.º ${String(args.numero)} esperando.`, error: true };
        const change = args.datos && typeof args.datos === "object" ? (args.datos as Record<string, unknown>) : {};
        const next = { ...p.args, ...change };
        if (args.accion === "descartar") { await putProposal(backend, p.id, { state: "descartada" }); return { text: `Propuesta n.º ${p.id} descartada.` }; }
        if (!p.tool) return { text: `La propuesta n.º ${p.id} es una ayuda que se le pidió a la persona: con lo que te dijo, haz lo que corresponda y luego descártala.` };
        const edited = p.edited || Object.keys(change).length > 0;
        if (args.accion === "cambiar") { await putProposal(backend, p.id, { args: next, edited }); return { text: `Propuesta n.º ${p.id} corregida. Sigue esperando el sí de la persona.` }; }
        return { name: p.tool, args: next, done: (res) => putProposal(backend, p.id, res.status === "rechazada" ? {} : { args: next, edited, state: res.status === "ok" ? "hecha" : "fallo", outcome: res.text.slice(0, 600) }) };
      },
    });
    history = r.messages;
    groups = r.groups;
    if (r.end === "pasos") push({ kind: "assistant", text: r.text.split("\n\n").pop() ?? r.text });
    push({ kind: "cost", role: r.role, calls: r.calls, steps: r.steps, cost_nano: r.cost_nano, usd_clp: state.status?.usd_clp ?? 0, end: r.end });
    turn = { answer: r.text, cost: r.cost_nano, ended: r.end };
    if (r.text && r.end !== "detenido") say(r.text);
  } catch (e) {
    turn.answer = errorMessage(e);
    push({ kind: "error", text: turn.answer });
  }
  await saveTurn(backend, { ask: said, ...turn, actions });
  if (turn.ended !== "error" && !stopFlag) {
    set({ doing: "anotando lo que explicaste" });
    await learn(backend, said, before, actions.some((x) => x.name === "memoria" && x.status === "ok")).catch(() => 0);
  }
  finish(backend);
}

function finish(backend: Backend): void {
  answerConfirm = null;
  set({ busy: false, doing: "", confirm: null, passRunning: false, shift: null });
  void refreshAssistant(backend);
}
const lastAnswer = (): string => { const it = [...state.items].reverse().find((x) => x.kind === "assistant"); return it?.kind === "assistant" ? it.text : ""; };

/* ───────── La pasada completa ───────── */

/** Una pasada de hoy que quedó a medias. */
export const openPass = (p: AssistantPass | null, today: string): boolean => !!p && p.day === today && p.status !== "lista";
/** Partes que la pasada no pudo revisar y se pueden volver a intentar. */
export const missedSteps = (p: AssistantPass): string[] => p.steps.filter((s) => s.state === "omitido" || s.state === "error").map((s) => s.label);

async function passFromChat(backend: Backend, who: Who, ask: string): Promise<void> {
  const anew = /\b(de nuevo|desde cero|otra pasada|nueva pasada|completa de nuevo)\b/i.test(ask);
  const again = !anew && openPass(state.pass, todayIso());
  const retry = !anew && !again && wantsResume(ask) && !!state.pass && state.pass.day === todayIso() && missedSteps(state.pass).length > 0;
  await doPass(backend, who, ask, again ? "seguir" : retry ? "faltantes" : "nueva");
}
/** Botones: «Haz la pasada completa», «Seguir» y «Revisar lo que faltó». */
export const startPass = (backend: Backend, who: Who) => doPass(backend, who, "Haz la pasada completa.", "nueva");
export const continuePass = (backend: Backend, who: Who) => doPass(backend, who, "Sigue con la pasada donde quedó.", "seguir");
export const retryPass = (backend: Backend, who: Who) => doPass(backend, who, "Revisa lo que faltó de la pasada.", "faltantes");

async function doPass(backend: Backend, who: Who, ask: string, how: "nueva" | "seguir" | "faltantes"): Promise<void> {
  if (state.shift) await yieldShift();
  if (state.busy) return;
  lastAsk = Date.now();
  stopFlag = false;
  stopSpeaking();
  push({ kind: "user", text: ask });
  set({ busy: true, doing: "preparando la pasada", speaking: false, passRunning: true });
  let answerText = ""; let ended: TurnEnd = "error"; let cost = 0;
  try {
    const level = await levelOf(backend);
    // Lo que explica en el pedido se aprende antes: rige en esta misma pasada y en las que siguen.
    cost += await learn(backend, ask, "", false).catch(() => 0);
    const { system, book } = await promptFor(backend, who, level);
    const procs = await backend.assistantProcedures().catch(() => []);
    const mine = procs.find((p) => p.name === "pasada-diaria") ?? procs.find((p) => /pasada/.test(p.name));
    let pass = how === "nueva" ? null : state.pass;
    if (pass && how === "faltantes") pass = { ...pass, steps: pass.steps.map((s) => (s.state === "omitido" || s.state === "error" || s.id === "informe" ? { ...s, state: "pendiente", result: "" } : s)) };
    // Lo que pidió para esta vez, si dijo algo más que «haz la pasada» y no es el procedimiento ya guardado.
    if (!pass) pass = await backend.assistantPassStart(ask.length > 60 && procedureText(ask) !== mine?.text ? ask : "", passSteps());
    const uid = pass.uid;
    keepOpen(state.pass, uid);
    set({ pass, items: state.items.filter((it) => !(it.kind === "pass" && it.uid === uid)) });
    push({ kind: "pass", uid });
    const start = pass.cost_nano;
    const deps = depsFor(backend, level);
    const done = await runPass(pass, { ...(await passExtras(backend, uid)), system, book, level, confirm: state.status?.confirm ?? "envios", runId: newRun("p"), procedure: mine?.text }, {
      retire: (id, why) => retire(backend, id, why),
      loop: { ...deps, onEvent: (e) => {
        const at = state.pass?.steps.find((s) => s.state === "haciendo")?.label;
        if (e.type === "herramienta" && e.status === "inicio") set({ doing: `${toolLabel(e.name)}${at ? ` (${at.toLowerCase()})` : ""}` });
        else if (e.type === "llamada") set({ doing: at ? `revisando: ${at.toLowerCase()}` : "pensando" });
      } },
      context: () => passContext(backend, todayIso()),
      orders: () => backend.deskOrders(null),
      readsOnly: (flow) => flowReadsOnly(backend, flow),
      save: async (p) => { set({ pass: p }); const { uid: _u, agent: _g, day: _d, started_at: _s, updated_at: _a, ...body } = p; await backend.assistantPassSave(uid, body); },
    });
    set({ pass: done });
    const msgs = passMessages(ask, done);
    history = [...history, ...msgs];
    cost += done.cost_nano - start;
    ended = done.status === "lista" ? "listo" : "detenido";
    // Si la detuvo la persona, el reloj no la retoma solo; si fue por falta de conexión, espera un rato.
    if (done.status !== "lista") retryAt.set("", Date.now() + (stopFlag ? 4 * 3_600_000 : RETRY_MS));
    const open = done.proposals.filter((x) => x.state === "propuesta").length;
    answerText = done.status === "lista" ? done.report : `La pasada quedó a medias${stopFlag ? " porque la detuviste" : ""}. Lo revisado está guardado: pulsa «Seguir» o dime «sigue con la pasada».`;
    if (done.status !== "lista") push({ kind: "assistant", text: answerText });
    if (done.status === "lista") say(`Terminé la pasada. ${open ? `Hay ${open} ${open === 1 ? "propuesta" : "propuestas"} que esperan tu sí.` : "No quedó nada esperando."}`);
    answerText = [answerText, waitingNow() ? `PROPUESTAS QUE ESPERAN TU SÍ\n${waitingNow()}` : ""].filter(Boolean).join("\n\n");
  } catch (e) {
    answerText = errorMessage(e);
    push({ kind: "error", text: answerText });
  }
  await saveTurn(backend, { ask, answer: answerText, actions: [{ name: "pasada", status: ended === "listo" ? "ok" : "error" }], cost, ended });
  finish(backend);
}

/** La pasada anterior deja su lugar a la nueva, pero lo que espera un «sí» sigue a la vista. */
function keepOpen(p: AssistantPass | null, uid: string): void {
  if (!p || p.uid === uid || !hasOpen(p) || state.passes.some((x) => x.uid === p.uid)) return;
  set({ passes: [p, ...state.passes] });
}
/** Lo que toda pasada y todo turno necesita además de su encargo. */
async function passExtras(backend: Backend, uid: string): Promise<{ provider: string | undefined; others: AssistantPassProposal[]; ivaPpm: number | null; ownData: string[] }> {
  const b = await backend.business().catch(() => null);
  return {
    provider: state.status?.provider, others: allPasses().filter((p) => p.uid !== uid).flatMap((p) => p.proposals.filter(isOpen)),
    ivaPpm: b?.tax_enabled ? b.tax_rate_ppm : null, ownData: ownData(b),
  };
}
const ownData = (b: { name: string; legal_name: string | null; rut: string | null; address: string | null; phone: string | null; email: string | null } | null): string[] => [b?.name, b?.legal_name, b?.rut, b?.address, b?.phone, b?.email].filter((x): x is string => !!x);
async function retire(backend: Backend, id: number, why: string): Promise<boolean> {
  const p = proposalOf(id);
  if (!p || !isOpen(p)) return false;
  await putProposal(backend, id, { state: "descartada", outcome: why });
  return true;
}

/** En la conversación también se revisa lo que se le va a escribir a un cliente: con un dato que no salió
 *  de ninguna parte, el mensaje vuelve una vez al modelo antes de pedirle el «sí» a la persona. */
function guard(backend: Backend, deps: LoopDeps, known: string[]): Pick<LoopDeps, "gate" | "exec" | "facts" | "expand"> {
  const seen = new Grounding();
  known.forEach((t) => seen.add(t));
  const doubted = new Set<string>();
  let own: string[] | null = null;
  let iva: number | null = null;
  return {
    facts: async () => { const t = await deps.facts(); seen.add(t); return t; },
    // El texto de una respuesta guardada lo escribió la persona: sus datos valen.
    expand: async (n, a) => { const r = await deps.expand!(n, a); if (typeof a.respuesta === "string" && a.respuesta.trim()) seen.add(String(r.texto ?? "")); return r; },
    exec: async (n, a) => { const r = await deps.exec(n, a); seen.add(r.content.map((c) => c.text).join("\n")); return r; },
    gate: async (name, args) => {
      if (!["correo_responder", "enviar_correo", "whatsapp_enviar"].includes(name) || typeof args.texto !== "string" || !args.texto.trim()) return null;
      if (!own) { const b = await backend.business().catch(() => null); own = ownData(b); iva = b?.tax_enabled ? b.tax_rate_ppm : null; }
      const r = reviewReply(args.texto, { channel: name === "whatsapp_enviar" ? "whatsapp" : "correo", seen, ivaPpm: iva, own });
      if (r.hard.length) return { text: `Ese mensaje no puede salir así: ${r.hard.join("; ")}. Corrígelo.`, error: true };
      const key = r.soft.join("|");
      if (!key || doubted.has(key)) return null;
      doubted.add(key);
      return { text: `Antes de enviarlo, comprueba esto: ${r.soft.join("; ")}. Búscalo en NÚCLEO y corrígelo, o sácalo. Si ya lo comprobaste, repite la llamada igual.`, error: true };
    },
  };
}

/* ───────── Turnos de los especialistas (D-AG-24) ───────── */

/** Cuándo le habló la persona por última vez: un turno no parte en medio de una conversación. */
let lastAsk = 0;
/** El turno se detuvo para atender a la persona (sigue después) y no porque ella lo cortó. */
let yielded = false;
/** Especialistas que no pudieron trabajar (sin conexión, sin saldo): cuándo se vuelve a intentar. */
const retryAt = new Map<string, number>();
const QUIET_MS = 2 * 60_000;
const RETRY_MS = 20 * 60_000;

async function yieldShift(): Promise<void> {
  yielded = true;
  stopFlag = true;
  for (let i = 0; i < 300 && state.busy; i += 1) await new Promise((r) => setTimeout(r, 100));
}

/** Si a un especialista le toca trabajar ahora, trabaja. Lo llama el reloj del programa cada minuto. */
export async function tickShift(backend: Backend, who: Who): Promise<boolean> {
  if (state.busy || state.confirm || !state.status?.configured || Date.now() - lastAsk < QUIET_MS) return false;
  const due = await backend.shiftDue().catch(() => null);
  if (!due || state.busy || (retryAt.get(due.agent) ?? 0) > Date.now()) return false;
  if (!due.agent) { await doPass(backend, who, `Pasada completa de las ${due.hour} (la hace NÚCLEO a su hora).`, openPass(state.pass, todayIso()) ? "seguir" : "nueva"); return true; }
  await runShift(backend, who, due);
  return true;
}

/** Un turno: la parte de la pasada que le toca a un especialista. */
export async function runShift(backend: Backend, who: Who, due: ShiftDue): Promise<void> {
  if (state.busy) return;
  stopFlag = false; yielded = false;
  set({ busy: true, doing: `turno de ${due.name}`, shift: { agent: due.agent, name: due.name, uid: "" } });
  try {
    const level = await levelOf(backend);
    const { system, book } = await promptFor(backend, who, level);
    const resumed = due.resume ? (state.passes.find((p) => p.uid === due.resume) ?? (await backend.assistantPasses(20)).find((p) => p.uid === due.resume)) : undefined;
    const pass = resumed ?? (await backend.assistantPassStart("", passSteps(due.parts), due.agent));
    const uid = pass.uid;
    const show = (p: AssistantPass) => set({ passes: [p, ...state.passes.filter((x) => x.uid !== uid)] });
    show(pass);
    set({ shift: { agent: due.agent, name: due.name, uid } });
    const deps = depsFor(backend, level);
    const save = async (p: AssistantPass) => { show(p); const { uid: _u, agent: _g, day: _d, started_at: _s, updated_at: _a, ...body } = p; await backend.assistantPassSave(uid, body); };
    let done = await runPass(pass, { ...(await passExtras(backend, uid)), system, book, level, confirm: state.status?.confirm ?? "envios", runId: newRun("t"), agent: due.agent, autonomy: due.autonomy }, {
      retire: (id, why) => retire(backend, id, why),
      loop: { ...deps, onEvent: (e) => { if (e.type === "herramienta" && e.status === "inicio") set({ doing: `turno de ${due.name}: ${toolLabel(e.name)}` }); } },
      context: () => passContext(backend, todayIso()),
      orders: async () => [],
      readsOnly: (flow) => flowReadsOnly(backend, flow),
      save,
    });
    if (done.status !== "lista") {
      // Lo cortó la persona: por hoy, ese turno se da por hecho. Si fue para atenderla, se retoma.
      if (stopFlag && !yielded) { done = { ...done, status: "lista", report: done.report || "Lo detuviste: lo que faltaba queda para su próximo turno." }; await save(done); }
      else if (!yielded) retryAt.set(due.agent, Date.now() + RETRY_MS);
    }
    if (done.status === "lista") {
      const n = done.proposals.filter((x) => x.state === "propuesta").length;
      if (n || done.proposals.length) push({ kind: "pass", uid });
      if (n) void backend.windowAttention().catch(() => undefined);
      if (n) say(`Terminé el turno de ${due.name}. ${n === 1 ? "Una propuesta espera" : `${n} propuestas esperan`} tu sí.`);
      if (!hasOpen(done) && !done.proposals.length) set({ passes: state.passes.filter((x) => x.uid !== uid) });
    }
  } catch (e) {
    retryAt.set(due.agent, Date.now() + RETRY_MS);
    push({ kind: "error", text: `No se pudo hacer el turno de ${due.name}: ${errorMessage(e)}` });
  }
  finish(backend);
}

/* ───────── Respuestas automáticas (D-AG-26) ───────── */

export interface AutoStatus { /** Cuándo terminó la última vuelta y qué hizo. */ at: number; report: RoundReport | null; /** Qué espera para seguir. */ waits: string }
let autoState: AutoStatus = { at: 0, report: null, waits: "" };
export const autoStatus = (): AutoStatus => autoState;
let autoNext = 0;
/** En qué página está el Navegador y desde cuándo: si la persona lo usa, WhatsApp espera. */
let page = { url: "", since: 0 };
const PAGE_IDLE_MS = 20 * 60_000;

async function browserFree(backend: Backend): Promise<string> {
  if (agentWork.busy()) return "WhatsApp espera: Claude está usando NÚCLEO.";
  const st = await backend.browserState().catch(() => null);
  if (!st || !st.open || /^https:\/\/web\.whatsapp\.com/.test(st.url)) return "";
  if (st.url !== page.url) { page = { url: st.url, since: Date.now() }; }
  return Date.now() - page.since >= PAGE_IDLE_MS ? "" : "WhatsApp espera: el Navegador de NÚCLEO está en otra página. Sigue cuando lo dejes de usar o vuelvas a WhatsApp Web.";
}

/** Quién redacta, según lo que eligió la persona y lo que está conectado. */
async function brainFor(backend: Backend, s: AutoReplySettings, deps: LoopDeps): Promise<Brain> {
  const mine = state.status?.configured ? assistantBrain((r) => deps.send(r), newRun("r")) : null;
  const local = s.engine !== "asistente" && (await backend.iaStatus().catch(() => null))?.mode === "local" ? localBrain((a) => backend.iaRun(a)) : null;
  if (s.engine === "local" && local) return local;
  if (local && mine) return bothBrains(local, mine);
  const one = local ?? mine;
  if (!one) throw new Error("Falta una IA que redacte: conéctala en Configuración → Asistente.");
  return one;
}
async function autoCtx(backend: Backend, s: AutoReplySettings): Promise<AutoCtx> {
  const level = await levelOf(backend);
  const deps = depsFor(backend, level);
  return { backend, settings: s, level, brain: await brainFor(backend, s, deps), exec: (t, a) => deps.exec(t, a), stopped: () => stopFlag, onStep: (w) => set({ doing: `respuestas automáticas: ${w}` }) };
}

/** Revisa si hay mensajes por contestar. Lo llama el reloj del programa. */
export async function tickAuto(backend: Backend, now = false): Promise<boolean> {
  if (state.busy || state.confirm || (!now && (Date.now() < autoNext || Date.now() - lastAsk < 60_000))) return false;
  const due = await backend.autoReplyDue().catch(() => null);
  if (!due || (!due.mail && !due.whatsapp)) { autoState = { ...autoState, waits: due?.waits ?? "" }; autoNext = Date.now() + 60_000; return false; }
  const s = await backend.autoReplySettings();
  autoNext = Date.now() + s.every_min * 60_000;
  // Leer la bandeja no usa la IA ni el navegador: mientras tanto la persona puede seguir conversando.
  const read = due.mail ? await pendingMails({ backend, settings: s }).catch((e) => ({ list: [], copies: [], real: new Map<string, string>(), failed: [errorMessage(e)] })) : undefined;
  const wait = due.whatsapp ? await browserFree(backend) : "";
  const wsp = due.whatsapp && !wait;
  if (state.busy) { autoNext = Date.now() + 60_000; return false; }
  if (!wsp && !read?.list.length && !read?.copies.length) { autoState = { at: Date.now(), report: { answered: 0, waiting: 0, skipped: 0, failed: read?.failed ?? [], cost: 0 }, waits: wait }; return false; }
  stopFlag = false; yielded = false;
  set({ busy: true, doing: "respuestas automáticas", shift: { agent: "respuestas", name: "Respuestas automáticas", uid: "" } });
  try {
    const rep = await autoRound(await autoCtx(backend, s), { mail: due.mail, whatsapp: wsp, ...(read ? { read } : {}) });
    autoState = { at: Date.now(), report: rep, waits: wait };
    if (rep.waiting) void backend.windowAttention().catch(() => undefined);
    // Si la persona interrumpió, lo que faltaba sigue apenas termine.
    if (yielded) autoNext = Date.now() + 90_000;
  } catch (e) {
    autoState = { at: Date.now(), report: { answered: 0, waiting: 0, skipped: 0, failed: [errorMessage(e)], cost: 0 }, waits: wait };
    autoNext = Date.now() + RETRY_MS;
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("nucleo:respuestas"));
  finish(backend);
  return true;
}

/** La persona contesta uno que esperaba, con el texto que dejó. */
export async function sendWaiting(backend: Backend, uid: string, call: { tool: string; args: Record<string, unknown> }, text: string): Promise<string> {
  if (state.shift) await yieldShift();
  if (state.busy) throw new Error("Estoy en medio de otro trabajo: espera a que termine.");
  stopFlag = false;
  set({ busy: true, doing: toolLabel(call.tool) });
  try {
    const deps = depsFor(backend, await levelOf(backend));
    // La cotización pudo cambiar mientras esperaba: el PDF se hace de nuevo.
    for (const q of Array.isArray(call.args.cotizaciones) ? (call.args.cotizaciones as string[]) : []) { const r = await deps.exec("emitir_cotizacion", { cotizacion: q }); if (r.isError) throw new Error(r.content[0]?.text ?? "No se pudo emitir la cotización."); }
    const r = await deps.exec(call.tool, { ...call.args, texto: text });
    const out = r.content.map((c) => c.text).join("\n");
    if (r.isError) throw new Error(out);
    await backend.autoReplyResolve(uid, true, text);
    return out;
  } finally { finish(backend); }
}

/** Ensayo: contesta lo que ya se contestó, sin enviar, para comparar. */
export async function rehearseNow(backend: Backend, settings: AutoReplySettings, max: number, onOne: (r: Rehearsal) => void): Promise<number> {
  if (state.shift) await yieldShift();
  if (state.busy) throw new Error("Estoy en medio de otro trabajo: espera a que termine.");
  stopFlag = false;
  set({ busy: true, doing: "ensayando respuestas" });
  try { return await rehearse(await autoCtx(backend, settings), max, onOne); } finally { finish(backend); }
}

/** Trabajo largo que corre en esta misma cola (aprender de lo ya respondido). */
export async function runExclusive<T>(backend: Backend, doing: string, job: (tools: { deps: LoopDeps; stopped(): boolean; say(what: string): void; run: string }) => Promise<T>): Promise<T> {
  if (state.shift) await yieldShift();
  if (state.busy) throw new Error("Estoy en medio de otro trabajo: espera a que termine.");
  stopFlag = false;
  set({ busy: true, doing });
  try { return await job({ deps: depsFor(backend, await levelOf(backend)), stopped: () => stopFlag, say: (w) => set({ doing: w }), run: newRun("l") }); } finally { finish(backend); }
}

const proposalOf = (id: number): AssistantPassProposal | undefined => { for (const p of everyPass()) { const x = p.proposals.find((q) => q.id === id && isOpen(q)); if (x) return x; } return everyPass().flatMap((p) => p.proposals).find((q) => q.id === id); };

async function putProposal(backend: Backend, id: number, patch: Partial<AssistantPassProposal>): Promise<void> {
  const p = everyPass().find((x) => x.proposals.some((q) => q.id === id && isOpen(q))) ?? everyPass().find((x) => x.proposals.some((q) => q.id === id));
  if (!p) return;
  const next = { ...p, proposals: p.proposals.map((x) => (x.id === id ? { ...x, ...patch } : x)) };
  if (state.pass?.uid === p.uid) set({ pass: next }); else set({ passes: state.passes.map((x) => (x.uid === p.uid ? next : x)) });
  const { uid, agent: _g, day: _d, started_at: _s, updated_at: _a, ...body } = next;
  await backend.assistantPassSave(uid, body);
}

/** La persona decide una propuesta con sus botones. `text` es el mensaje tal como lo dejó escrito. */
export async function resolveProposal(backend: Backend, id: number, action: "hacer" | "descartar" | "lista", text?: string): Promise<void> {
  const p = proposalOf(id);
  if (!p) return;
  if (state.shift) await yieldShift();
  if (state.busy) return;
  lastAsk = Date.now();
  if (action !== "hacer" || !p.tool) { await putProposal(backend, id, action === "descartar" ? { state: "descartada" } : { state: "hecha", outcome: "Resuelto por la persona." }); return; }
  const field = TEXT_ARG[p.tool];
  const args = field && text?.trim() ? { ...p.args, [field]: text.trim() } : p.args;
  const edited = p.edited || (!!field && String(args[field]) !== String(p.args[field] ?? "").trim());
  stopFlag = false;
  set({ busy: true, doing: toolLabel(p.tool) });
  try {
    if (irreversible(p.tool) && !(await askPerson({ tool: p.tool, what: p.title.charAt(0).toLowerCase() + p.title.slice(1), args }))) return;
    const level = await levelOf(backend);
    const r = await depsFor(backend, level).exec(p.tool, args);
    const out = r.content.map((c) => c.text).join("\n");
    await putProposal(backend, id, { args, edited, state: r.isError ? "fallo" : "hecha", outcome: out.slice(0, 600) });
    history = [...history, { role: "user", content: `[NÚCLEO: la persona aprobó la propuesta n.º ${id} («${p.title}»). ${r.isError ? "No resultó" : "Resultado"}: ${out.slice(0, 400)}]` }, { role: "assistant", content: [{ type: "text", text: "Anotado." }] }];
  } catch (e) {
    await putProposal(backend, id, { args, state: "fallo", outcome: errorMessage(e) });
  } finally { finish(backend); }
}
