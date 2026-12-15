// Presencia del asistente en todo NÚCLEO: el botón con su cara (abajo a la derecha), los pendientes
// que avisa (NÚCLEO DUET) y la confirmación de lo que no se deshace, que aparece en la sección
// donde esté la persona.
import { useCallback, useEffect, useMemo, useState } from "react";
import { BellRing, ShieldAlert, X } from "lucide-react";
import { useBackend } from "../data";
import { todayIso } from "../lib/format";
import { navigate } from "../lib/router";
import { useSession } from "../lib/session";
import { Button, cx } from "../ui/kit";
import { Dialog } from "../ui/overlay";
import { duetNotices, type DuetNotice } from "./duet";
import { hideDuetNotice, setDuetNotices, shownNotices, useDuet } from "./duetStore";
import { AvatarView } from "../avatar/AvatarView";
import { DEFAULT_PERSONA } from "./persona";
import { answer, bindAssistant, sendToAssistant, toolLabel, useAssistant } from "./store";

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

export function AssistantDock({ company, onAssistantScreen }: { company: string; onAssistantScreen: boolean }) {
  const backend = useBackend();
  const a = useAssistant();
  useEffect(() => { void bindAssistant(backend, company); }, [backend, company]);
  const persona = a.status?.persona ?? DEFAULT_PERSONA;
  const c = a.confirm;

  // NÚCLEO DUET: lo pendiente que el asistente avisa. Lo calcula NÚCLEO; no se llama a ningún modelo.
  const { session, can } = useSession();
  const duet = useDuet();
  const setNotices = useCallback((list: DuetNotice[]) => setDuetNotices(list, todayIso()), []);
  const [open, setOpen] = useState(false);
  const mayLook = can("ventas.ver");
  const look = useCallback(async () => {
    if (!mayLook) { setNotices([]); return; }
    try {
      const orders = await backend.deskOrders(30);
      // La facturación puede no estar configurada o no ser de este usuario: los pedidos igual se avisan.
      const sii = await Promise.all([backend.siiStatus(), backend.siiDocuments(40)]).then(([st, docs]) => ({ ambiente: st.ambiente, folios: st.folios, docs })).catch(() => null);
      setNotices(duetNotices({ orders, sii }));
    } catch { setNotices([]); }
  }, [backend, mayLook, setNotices]);
  useEffect(() => {
    void look();
    const t = window.setInterval(() => void look(), DUET_EVERY_MS);
    return () => window.clearInterval(t);
  }, [look, company]);
  // Cuando el asistente termina un trabajo, lo pendiente pudo cambiar.
  useEffect(() => { if (!a.busy) void look(); }, [a.busy, look]);
  const shown = useMemo(() => shownNotices(duet), [duet]);
  useEffect(() => { if (!shown.length) setOpen(false); }, [shown.length]);
  const who = { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" };
  const canAsk = !!a.status?.configured && !a.busy;
  const doIt = (x: DuetNotice) => { if (!x.ask) return; setOpen(false); navigate("/asistente"); void sendToAssistant(backend, who, x.ask); };

  return (
    <>
      {/* En la pantalla del asistente los pendientes los ofrece su avatar (abajo a la derecha de la conversación). */}
      {shown.length > 0 && !onAssistantScreen && (
        <div className="fixed bottom-[4.25rem] right-4 z-40 flex flex-col items-end gap-2 print:hidden">
          {open && (
            <section aria-label={`Pendientes que avisa ${persona.name}`} className="flex max-h-[min(62vh,34rem)] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
              <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
                <AvatarView persona={persona} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{persona.name} te avisa</p>
                  <p className="text-xs text-muted">{shown.length === 1 ? "Hay 1 pendiente" : `Hay ${shown.length} pendientes`} · calculado por NÚCLEO, sin costo</p>
                </div>
                <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar los pendientes" className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink"><X size={16} aria-hidden /></button>
              </header>
              <ul className="flex flex-col divide-y divide-line overflow-y-auto">
                {shown.map((x) => (
                  <li key={x.id} className="flex flex-col gap-1.5 px-3 py-2.5">
                    <p className="flex items-start gap-2 text-[13px] font-medium text-ink"><span className={cx("mt-1.5 h-2 w-2 flex-none rounded-full", TONE[x.severity])} aria-hidden />{x.title}</p>
                    <p className="pl-4 text-xs leading-snug text-muted">{x.detail}</p>
                    <div className="flex flex-wrap gap-1.5 pl-4">
                      {x.ask && <Button size="sm" onClick={() => doIt(x)} disabled={!canAsk} title={a.status?.configured ? undefined : "Conecta el asistente en Configuración → Asistente"}>Que lo haga {persona.name}</Button>}
                      <Button size="sm" variant="secondary" onClick={() => { setOpen(false); navigate(x.href); }}>Ver</Button>
                      <Button size="sm" variant="ghost" onClick={() => hideDuetNotice(todayIso(), x.id)}>Ocultar por hoy</Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
            className="flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink shadow-pop transition-transform hover:-translate-y-0.5">
            <BellRing size={15} aria-hidden className={shown.some((x) => x.severity === "alta") ? "text-danger" : "text-warning"} />
            {shown.length === 1 ? "1 pendiente" : `${shown.length} pendientes`}
          </button>
        </div>
      )}
      {!onAssistantScreen && (
        <button type="button" onClick={() => navigate("/asistente")} aria-label={`Abrir a ${persona.name}, el asistente`}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px] font-medium text-ink shadow-pop transition-transform hover:-translate-y-0.5 print:hidden">
          <AvatarView persona={persona} size={44} />
          <span className="max-w-[40vw] truncate">{a.busy ? `${persona.name}: ${a.doing || "trabajando"}…` : persona.name}</span>
          {a.busy && <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden />}
        </button>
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
