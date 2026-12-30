// Presencia del asistente en todo NÚCLEO (D-AVATAR-03): su avatar acompaña en cada pantalla, se
// puede mover para que no tape nada y cerrar con su X. Al tocarlo ofrece lo que tiene sentido en
// esa pantalla, los pendientes que avisa (NÚCLEO DUET) y un cuadro para pedirle algo sin salir de
// donde se está. Aquí vive también la confirmación de lo que no se deshace.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Maximize2, Send, ShieldAlert, Sparkles, X } from "lucide-react";
import { useBackend } from "../data";
import { todayIso } from "../lib/format";
import { navigate } from "../lib/router";
import { useSession } from "../lib/session";
import { Button, cx } from "../ui/kit";
import { Dialog } from "../ui/overlay";
import { duetNotices, type DuetNotice } from "./duet";
import { hideDuetNotice, setDuetNotices, shownNotices, useDuet } from "./duetStore";
import { AvatarView } from "../avatar/AvatarView";
import { askFromScreen, clampDock, DOCK_SIZE, loadDock, saveDock, screenHelp, type DockPrefs } from "./context";
import { DEFAULT_PERSONA } from "./persona";
import { agentName } from "./team";
import { isOfficeMode } from "../data/tauri";
import { answer, assistantState, bindAssistant, openCount, tickShift, sendToAssistant, stopAssistant, toolLabel, useAssistant } from "./store";

/** Cada cuánto se vuelven a calcular los pendientes (son consultas locales, sin costo). */
const DUET_EVERY_MS = 10 * 60 * 1000;
const TONE: Record<DuetNotice["severity"], string> = { alta: "bg-danger", media: "bg-warning", info: "bg-info" };

function argLines(args: Record<string, unknown>): [string, string][] {
  return Object.entries(args).filter(([, v]) => v !== null && v !== undefined && v !== "").slice(0, 14).map(([k, v]) => {
    // Los archivos adjuntos van uno por línea, con su carpeta: es lo que la persona tiene que mirar.
    if (k === "archivos" && Array.isArray(v) && v.every((x) => x && typeof x === "object")) {
      return ["archivos adjuntos", (v as Record<string, unknown>[]).map((x) => `${String(x.archivo ?? "")}  (carpeta «${String(x.carpeta ?? "")}»)`).join("\n")];
    }
    const s = typeof v === "string" ? v : JSON.stringify(v);
    return [k.replace(/_/g, " "), s.length > 600 ? `${s.slice(0, 600)}…` : s];
  });
}

export function AssistantDock({ company, onAssistantScreen, path = [] }: {
  company: string; onAssistantScreen: boolean;
  /** La pantalla en que está la persona (ruta partida), para ofrecer lo que sirve ahí. */
  path?: string[];
}) {
  const backend = useBackend();
  const a = useAssistant();
  const { session, can } = useSession();
  const userKey = session.user?.username ?? "";
  useEffect(() => { void bindAssistant(backend, company, userKey); }, [backend, company, userKey]);
  const persona = a.status?.persona ?? DEFAULT_PERSONA;
  const c = a.confirm;

  // NÚCLEO DUET: lo pendiente que el asistente avisa. Lo calcula NÚCLEO; no se llama a ningún modelo.
  const duet = useDuet();
  const setNotices = useCallback((list: DuetNotice[]) => setDuetNotices(list, todayIso()), []);
  const [open, setOpen] = useState(false);
  // Dónde está el avatar y si la persona lo cerró: se recuerda en este computador.
  const [dock, setDock] = useState<DockPrefs>(loadDock);
  const [text, setText] = useState("");
  const drag = useRef<{ x: number; y: number; right: number; bottom: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  useEffect(() => { saveDock(dock); }, [dock]);
  useEffect(() => {
    const fit = () => setDock((d) => ({ ...d, ...clampDock(d.right, d.bottom, window.innerWidth, window.innerHeight) }));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  // Con el avatar abajo, la pantalla deja un espacio al final: lo último de una tabla o los botones
  // de un formulario siempre se pueden subir por encima de él (styles.css, `.app-main`).
  useEffect(() => {
    const el = document.documentElement;
    if (!onAssistantScreen && !dock.hidden && dock.bottom < 120) el.dataset.asistente = "abajo";
    else delete el.dataset.asistente;
    return () => { delete el.dataset.asistente; };
  }, [onAssistantScreen, dock.hidden, dock.bottom]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const mayLook = can("ventas.ver");
  const mayMoney = can("dinero.ver") && backend.features.has("dinero");
  const look = useCallback(async () => {
    if (!mayLook) { setNotices([]); return; }
    try {
      const orders = await backend.deskOrders(30);
      // La facturación puede no estar configurada o no ser de este usuario: los pedidos igual se avisan.
      const sii = await Promise.all([backend.siiStatus(), backend.siiDocuments(40)]).then(([st, docs]) => ({ ambiente: st.ambiente, folios: st.folios, docs })).catch(() => null);
      const accounts = mayMoney ? await backend.moneyAccounts().catch(() => null) : null;
      const st = assistantState();
      const quiet = async <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
      const main = (accounts ?? []).find((x) => x.kind === "banco" && !x.archived && !x.por_rendir && !x.channel);
      const [bank, dash, growth, board] = await Promise.all([
        main ? quiet(backend.bankSquare(main.uid)) : null, mayMoney ? quiet(backend.moneyOverview()) : null, quiet(backend.opportunities(false)), quiet(backend.teamBoard(true, 30)),
      ]);
      const late = (dash?.receivables ?? []).filter((r) => r.due_date < todayIso());
      const overdue = late.length ? { amount: late.reduce((x, r) => x + r.pending_minor, 0), customers: new Set(late.map((r) => r.party)).size } : null;
      const shifts = st.passes.map((p) => { const open = p.proposals.filter((x) => x.state === "propuesta"); return { uid: p.uid, name: p.agent ? `Turno de ${agentName(p.agent)}` : "Pasada anterior", open: open.length, titles: open.map((x) => x.title) }; });
      const notes = (board?.notes ?? []).filter((x) => !x.read);
      const pass = st.status?.configured ? { last: st.pass ?? (await backend.assistantPasses(1).catch(() => []))[0] ?? null, today: todayIso(), running: st.passRunning } : null;
      setNotices(duetNotices({ orders, sii, accounts, pass, bank, overdue, growth, notes, shifts }));
    } catch { setNotices([]); }
  }, [backend, mayLook, mayMoney, setNotices]);
  useEffect(() => {
    void look();
    const t = window.setInterval(() => void look(), DUET_EVERY_MS);
    return () => window.clearInterval(t);
  }, [look, company]);
  // Turnos: el reloj de los especialistas. Solo en el computador central, que es donde está el asistente.
  const whoName = session.user?.display_name || session.user?.username || "el dueño";
  useEffect(() => {
    if (backend.kind !== "tauri" || isOfficeMode()) return undefined;
    const t = window.setInterval(() => void tickShift(backend, { company: session.company.name, user: whoName }), 60_000);
    return () => window.clearInterval(t);
  }, [backend, session.company.name, whoName]);
  // Cuando el asistente termina un trabajo, lo pendiente pudo cambiar.
  useEffect(() => { if (!a.busy) void look(); }, [a.busy, a.status?.configured, look]);
  const shown = useMemo(() => shownNotices(duet), [duet]);
  const who = { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" };
  const configured = !!a.status?.configured;
  const canAsk = configured && (!a.busy || !!a.shift);
  const help = useMemo(() => screenHelp(path), [path]);
  // Se le pide desde aquí mismo: la persona sigue en su pantalla y la respuesta llega a este panel.
  const ask = (t: string) => { if (!t.trim() || !canAsk) return; setText(""); void sendToAssistant(backend, who, askFromScreen(t, path)); };
  const doIt = (x: DuetNotice) => { if (x.ask && canAsk) void sendToAssistant(backend, who, x.ask); };
  const last = [...a.items].reverse().find((i) => i.kind === "assistant" || i.kind === "error" || i.kind === "pass");
  const openProps = openCount(a);
  const lastText = last?.kind === "pass" ? (a.pass?.status === "lista" ? `Terminé la pasada. ${openProps ? `${openProps === 1 ? "Una propuesta espera" : `${openProps} propuestas esperan`} tu sí: ábrela en la conversación.` : "No quedó nada esperando."}` : "La pasada quedó a medias.") : last?.kind === "assistant" || last?.kind === "error" ? last.text : "";
  const urgent = shown.some((x) => x.severity === "alta");
  // El panel se abre hacia donde hay espacio, según dónde quedó el avatar.
  const up = typeof window === "undefined" || dock.bottom + DOCK_SIZE / 2 < window.innerHeight / 2;
  const toLeft = typeof window === "undefined" || dock.right + DOCK_SIZE / 2 < window.innerWidth / 2;
  // Alto disponible hacia ese lado: el panel nunca se sale de la ventana.
  const room = typeof window === "undefined" ? 576 : Math.max(220, Math.min(576, (up ? window.innerHeight - dock.bottom - DOCK_SIZE : dock.bottom) - 20));
  const onDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragged.current = false;
    drag.current = { x: e.clientX, y: e.clientY, right: dock.right, bottom: dock.bottom, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 6) return; // un clic con el pulso no es arrastrar
    d.moved = true; dragged.current = true;
    setDock((p) => ({ ...p, ...clampDock(d.right - dx, d.bottom - dy, window.innerWidth, window.innerHeight) }));
  };
  const onUp = () => { drag.current = null; };

  return (
    <>
      {/* En la pantalla del asistente su avatar ya está dentro de la conversación. */}
      {!onAssistantScreen && dock.hidden && (
        <button type="button" onClick={() => setDock((d) => ({ ...d, hidden: false }))} aria-label={`Mostrar a ${persona.name}, el asistente`} title={`Mostrar a ${persona.name}`}
          className="fixed bottom-6 right-0 z-40 flex items-center rounded-l-lg border border-r-0 border-line bg-surface py-2 pl-1.5 pr-1 text-muted shadow-pop hover:text-ink print:hidden">
          <Sparkles size={16} aria-hidden />
          {shown.length > 0 && <span aria-hidden className={cx("absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full", urgent ? "bg-danger" : "bg-warning")} />}
        </button>
      )}
      {!onAssistantScreen && !dock.hidden && (
        <div className="fixed z-40 print:hidden" style={{ right: dock.right, bottom: dock.bottom, width: DOCK_SIZE, height: DOCK_SIZE }}>
          {open && (
            <section aria-label={`${persona.name}, el asistente`}
              style={{ maxHeight: room }}
              className={cx("absolute flex w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop", up ? "bottom-full mb-2" : "top-full mt-2", toLeft ? "right-0" : "left-0")}>
              <header className="flex items-center gap-2 border-b border-line px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{persona.name}</p>
                  <p className="truncate text-xs text-muted">{a.busy ? `Está ${a.doing || "trabajando"}…` : `Te ayudo en ${help.title}`}</p>
                </div>
                <button type="button" onClick={() => { setOpen(false); navigate("/asistente"); }} aria-label="Abrir la conversación completa" title="Abrir la conversación completa" className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink"><Maximize2 size={15} aria-hidden /></button>
                <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar el panel" className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink"><X size={16} aria-hidden /></button>
              </header>
              <div className="flex min-h-0 flex-col overflow-y-auto">
                {!configured && (
                  <p className="border-b border-line px-3 py-2.5 text-[13px] text-muted">
                    Para pedirle cosas falta conectarlo. <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => { setOpen(false); navigate("/config/asistente"); }}>Conectar el asistente</button>
                  </p>
                )}
                {(a.busy || last) && (
                  <div className="flex flex-col gap-1.5 border-b border-line px-3 py-2.5" aria-live="polite">
                    {a.busy && <p className="inline-flex items-center gap-2 text-xs text-muted"><Loader2 size={13} className="animate-spin" aria-hidden />{persona.name} está {a.doing || "trabajando"}… <button type="button" className="text-danger underline-offset-2 hover:underline" onClick={stopAssistant}>Detener</button></p>}
                    {!a.busy && lastText && last && <p className={cx("max-h-40 overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed", last.kind === "error" ? "text-danger" : "text-ink")}>{lastText}</p>}
                  </div>
                )}
                <p className="px-3 pt-2.5 text-xs font-medium uppercase tracking-wide text-muted">En {help.title}</p>
                <ul className="flex flex-col gap-1.5 p-3 pt-2">
                  {help.ideas.map((idea) => (
                    <li key={idea}><button type="button" onClick={() => ask(idea)} disabled={!canAsk} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-left text-[13px] text-ink hover:border-line-strong disabled:opacity-50">{idea}</button></li>
                  ))}
                </ul>
                {shown.length > 0 && (
                  <>
                    <p className="border-t border-line px-3 pt-2.5 text-xs font-medium uppercase tracking-wide text-muted">{shown.length === 1 ? "1 pendiente de hoy" : `${shown.length} pendientes de hoy`}</p>
                    <ul className="flex flex-col divide-y divide-line">
                      {shown.map((x) => (
                        <li key={x.id} className="flex flex-col gap-1.5 px-3 py-2.5">
                          <p className="flex items-start gap-2 text-[13px] font-medium text-ink"><span className={cx("mt-1.5 h-2 w-2 flex-none rounded-full", TONE[x.severity])} aria-hidden />{x.title}</p>
                          <p className="pl-4 text-xs leading-snug text-muted">{x.detail}</p>
                          <div className="flex flex-wrap gap-1.5 pl-4">
                            {x.ask && <Button size="sm" onClick={() => doIt(x)} disabled={!canAsk} title={configured ? undefined : "Conecta el asistente en Configuración → Asistente"}>Que lo haga {persona.name}</Button>}
                            <Button size="sm" variant="secondary" onClick={() => { setOpen(false); navigate(x.href); }}>Ver</Button>
                            <Button size="sm" variant="ghost" onClick={() => hideDuetNotice(todayIso(), x.id)}>Ocultar por hoy</Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              <form className="flex items-end gap-2 border-t border-line p-2.5" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label={`Pídele algo a ${persona.name}`} placeholder={`Pídele algo a ${persona.name}…`} disabled={!configured}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(text); } }}
                  className="min-h-[2.75rem] flex-1 resize-none rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-faint focus:border-accent disabled:opacity-50" />
                <Button type="submit" size="sm" icon={Send} disabled={!canAsk || !text.trim()}>Enviar</Button>
              </form>
            </section>
          )}
          <button type="button" aria-expanded={open}
            aria-label={`${persona.name}, el asistente: ayuda para ${help.title}${shown.length ? ` (${shown.length} pendientes)` : ""}. Se puede arrastrar para moverlo.`}
            title={a.busy ? `${persona.name}: ${a.doing || "trabajando"}…` : `${persona.name} te ayuda aquí · arrástralo para moverlo`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            onClick={() => { if (dragged.current) { dragged.current = false; return; } setOpen((v) => !v); }}
            className="block touch-none select-none rounded-full outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-accent">
            <AvatarView persona={persona} size={DOCK_SIZE} />
            {shown.length > 0 && <span aria-hidden className={cx("num absolute -left-1 top-0 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold text-white", urgent ? "bg-danger" : "bg-warning")}>{shown.length}</span>}
            {a.busy && <span aria-hidden className="absolute bottom-1 left-1 h-2.5 w-2.5 animate-pulse rounded-full bg-accent" />}
          </button>
          {/* La X lo saca de la pantalla; vuelve con la pestaña del borde derecho. */}
          <button type="button" onClick={() => { setOpen(false); setDock((d) => ({ ...d, hidden: true })); }} aria-label={`Ocultar a ${persona.name}`} title="Ocultar"
            className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-pop hover:text-ink"><X size={12} aria-hidden /></button>
        </div>
      )}
      <Dialog open={!!c} onClose={() => answer(false)} size="md" title={<span className="inline-flex items-center gap-2"><ShieldAlert size={18} aria-hidden />{persona.name} necesita tu permiso</span>}>
        {c && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink">Quiere <strong>{c.what}</strong>.</p>
            <dl className="max-h-[38vh] overflow-y-auto rounded-lg border border-line bg-surface-2 p-3 text-[13px]">
              {argLines(c.args).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2 py-0.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 whitespace-pre-wrap break-words text-ink">{v}</dd>
                </div>
              ))}
              {!argLines(c.args).length && <p className="text-muted">Acción: {toolLabel(c.tool)}.</p>}
            </dl>
            {/* La decisión es de la persona: ni el asistente ni Claude pueden pulsar estos botones. */}
            <div data-agent-human className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => answer(false)}>No, cancelar</Button>
              <Button onClick={() => answer(true)}>Sí, permitir esta vez</Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
