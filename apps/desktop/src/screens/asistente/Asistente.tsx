// Asistente de NÚCLEO: la conversación con la IA que administra el negocio. Usa las mismas
// herramientas que Claude desde fuera, con la llave del negocio, y muestra cuánto costó cada tarea.
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Check, CircleSlash, Inbox, Lightbulb, Loader2, MessageSquarePlus, Route as RouteIcon, Send, Settings, Square, TriangleAlert, Volume2, VolumeX, X, MailCheck } from "lucide-react";
import { useBackend } from "../../data";
import { navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { todayIso } from "../../lib/format";
import { Button, Checkbox, EmptyState, Notice, PageHeader, Segmented, Spinner, cx } from "../../ui/kit";
import { AvatarView } from "../../avatar/AvatarView";
import { clp, usd } from "../../assistant/loop";
import { DEFAULT_PERSONA } from "../../assistant/persona";
import { hideDuetNotice, shownNotices, useDuet } from "../../assistant/duetStore";
import { listen, newChat, openPass, passOf, hasOpen, isFresh, sendToAssistant, continuePass, startPass, setMode, setVoicePrefs, stopAssistant, stopListening, useAssistant, type AssistantState, type ChatItem, type Mode, type Who } from "../../assistant/store";
import { LearnedBubble, NoteBubble } from "./Learned";
import { PassCard } from "./PassCard";
import { canSpeak, chooseVoice, onVoices, systemVoices, VOICE_KINDS, type VoiceKind } from "../../assistant/voice";

/** Tamaño del avatar en la conversación (el doble del que tenía en el encabezado). */
const AVATAR_PX = 144;
/** Lo que el asistente propone al tocar su avatar: preguntas que resuelve con los datos del negocio. */
export const IDEAS = [
  "¿Cómo va el negocio hoy y qué debería atender primero?",
  "¿Quién me debe y hace cuánto? Arma la ronda de cobranza.",
  "¿Qué me conviene comprar para no quedar sin stock?",
  "¿Qué productos me dejan más margen y cuáles menos?",
  "¿Qué clientes no compran hace tiempo y conviene contactar?",
  "Dame tres ideas concretas para vender más este mes, con mis datos.",
];
const TONE = { alta: "bg-danger", media: "bg-warning", info: "bg-info" } as const;

/** Con qué voz del sistema habla cada tipo, para decirlo en pantalla (por ejemplo si no hay una chilena). */
function useVoiceNote(kind: VoiceKind): string {
  const [n, setN] = useState(0);
  useEffect(() => onVoices(() => setN((v) => v + 1)), []);
  return useMemo(() => {
    const voices = systemVoices();
    const c = chooseVoice(voices, kind);
    if (c.index < 0) return "Este computador no tiene voces en español instaladas: se usa la del sistema.";
    const name = voices[c.index]!.name.replace(/^Microsoft\s+/i, "").replace(/\s+-\s+.*$/, "");
    const accent = c.chilean ? "acento chileno" : "sin voz chilena instalada en este computador: se usa la más cercana";
    return `${name} · ${accent}${c.exact ? "" : " · se ajusta el tono para este tipo de voz"}`;
    // `n` cambia cuando el sistema termina de cargar sus voces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, n]);
}

const SUGGESTIONS = ["¿Cómo va el negocio hoy?", "¿Qué quedó pendiente ayer?", "¿Qué vence esta semana?", "¿Qué me conviene comprar?", "¿Quién me debe y hace cuánto?"];
const END: Record<string, string> = { listo: "", detenido: " · detenido", pasos: " · se pausó por largo" };

function Bubble({ item, showText, a, who }: { item: ChatItem; showText: boolean; a: AssistantState; who: Who }) {
  const [open, setOpen] = useState(false);
  if (item.kind === "mark") return <p className="mx-auto rounded-full bg-surface px-3 py-1 text-xs text-muted">{item.text}</p>;
  if (item.kind === "learned") return <LearnedBubble id={item.id} item={item.item} busy={a.busy} />;
  if (item.kind === "note") return <NoteBubble id={item.id} note={item.note} state={item.state} />;
  if (item.kind === "pass") {
    const p = passOf(a, item.uid);
    return p ? <PassCard id={p.uid === a.pass?.uid ? "pasada-en-curso" : undefined} pass={p} running={p.uid === a.pass?.uid ? a.passRunning : a.shift?.uid === p.uid} busy={a.busy && !a.shift} doing={a.doing} usdClp={a.status?.usd_clp ?? 0} who={who} /> : null;
  }
  if (item.kind === "user") return <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-sm text-accent-contrast">{item.text}</div>;
  if (item.kind === "assistant") {
    const visible = showText || open;
    return (
      <div className="mr-auto flex max-w-[92%] flex-col gap-1">
        <div className="whitespace-pre-wrap rounded-2xl rounded-bl-md border border-line bg-surface px-4 py-2.5 text-sm leading-relaxed text-ink">
          {visible ? item.text : <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => setOpen(true)}>Mostrar el texto</button>}
        </div>
        {canSpeak() && <button type="button" onClick={() => listen(item.text)} className="inline-flex items-center gap-1 self-start px-1 text-xs text-muted hover:text-ink"><Volume2 size={13} aria-hidden />Escuchar</button>}
      </div>
    );
  }
  if (item.kind === "tool") {
    const Icon = item.status === "inicio" ? Loader2 : item.status === "ok" ? Check : item.status === "rechazada" ? CircleSlash : TriangleAlert;
    return (
      <div className={cx("mr-auto inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs", item.status === "error" ? "text-warning" : "text-muted")}>
        <Icon size={13} aria-hidden className={item.status === "inicio" ? "animate-spin" : ""} />
        <span className="first-letter:uppercase">{item.label}</span>
        {item.status === "rechazada" && <span>· no autorizado</span>}
        {item.status === "error" && <span>· no resultó</span>}
      </div>
    );
  }
  if (item.kind === "cost") {
    return (
      <p className="num mr-auto px-1 text-xs text-faint">
        {item.role === "criterio" ? "Modelo de criterio" : "Modelo rápido"} · {item.calls} {item.calls === 1 ? "llamada" : "llamadas"}
        {item.steps ? ` · ${item.steps} ${item.steps === 1 ? "acción" : "acciones"}` : ""} · costó {usd(item.cost_nano)}
        {item.usd_clp ? ` (${clp(item.cost_nano, item.usd_clp)})` : ""}{END[item.end]}
      </p>
    );
  }
  return <div className="mr-auto max-w-[92%]"><Notice tone="danger">{item.text}</Notice></div>;
}

export function Asistente() {
  const backend = useBackend();
  const { session, can } = useSession();
  const a = useAssistant();
  const [text, setText] = useState("");
  // Al tocar el avatar: los pendientes de hoy y las ideas para el negocio.
  const [offer, setOffer] = useState(false);
  const duet = useDuet();
  const pending = useMemo(() => shownNotices(duet), [duet]);
  const voiceNote = useVoiceNote(a.prefs.kind);
  const end = useRef<HTMLDivElement>(null);
  // Al terminar una pasada se muestra desde arriba: el informe empieza por lo urgente.
  const lastKind = a.items.at(-1)?.kind;
  useEffect(() => {
    // Conversación nueva: se empieza por arriba, donde está lo que espera una decisión.
    if (!a.items.length) return;
    if (lastKind === "pass" && !a.busy) document.getElementById("pasada-en-curso")?.scrollIntoView({ block: "start" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [a.items.length, a.busy, lastKind]);

  if (!a.status) return <Spinner />;
  const st = a.status;
  const persona = st.persona ?? DEFAULT_PERSONA;
  const who = { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" };
  const send = (t: string) => { setText(""); setOffer(false); void sendToAssistant(backend, who, t); };
  // Mientras trabaja un especialista en su turno, la persona puede escribir igual: el turno le cede el paso.
  const busy = a.busy && !a.shift;
  const unfinished = openPass(a.pass, todayIso()) && !a.passRunning;
  const lastAnswer = a.items.filter((i) => i.kind === "assistant").at(-1)?.text ?? "";
  const prefs = a.prefs;
  const budget = st.budget_cents > 0 ? ` de US$${(st.budget_cents / 100).toLocaleString("es-CL")}` : "";

  return (
    <div className="anim-in flex h-[calc(100vh-7rem)] min-h-[28rem] flex-col">
      <PageHeader
        title={persona.name}
        subtitle={<span className="num">Tu administrador en NÚCLEO · este mes lleva {usd(st.month_cost_nano)} ({clp(st.month_cost_nano, st.usd_clp)}){budget} en {st.month_calls} llamadas</span>}
        actions={
          <>
            {st.configured && (unfinished
              ? <Button icon={RouteIcon} onClick={() => void continuePass(backend, who)} disabled={busy} title="Sigue donde quedó: lo revisado no se repite">Seguir la pasada</Button>
              : <Button icon={RouteIcon} onClick={() => void startPass(backend, who)} disabled={busy} title="Correos, WhatsApp, tiendas, banco, pedidos, envíos y documentos: revisa todo y te deja las propuestas">Pasada completa</Button>)}
            <Button variant="secondary" icon={MailCheck} onClick={() => navigate("/asistente/respuestas")} title="Correos y WhatsApp que se contestan solos">Respuestas</Button>
            <Button variant="ghost" icon={MessageSquarePlus} onClick={newChat} disabled={a.busy || !a.items.length}>Nueva conversación</Button>
            <Button variant="ghost" icon={BookOpen} onClick={() => navigate("/asistente/memoria")}>Memoria{st.notes_pending ? ` (${st.notes_pending})` : ""}</Button>
            <Button variant="ghost" icon={Inbox} onClick={() => navigate("/asistente/bandeja")}>Bandeja de la IA</Button>
            <Button variant="ghost" icon={Settings} onClick={() => navigate("/config/asistente")} title="Modelo, cara, voz y gasto">Ajustes</Button>
          </>
        }
      />

      {!st.configured ? (
        <Notice tone="info" title="Falta conectar el asistente" actions={can("config.editar") ? <Button size="sm" onClick={() => navigate("/config/asistente")}>Conectar</Button> : undefined}>
          {persona.name} trabaja con la llave de {st.provider_name} de tu negocio. Se pega una vez en Configuración → Asistente y queda cifrada en este computador.
        </Notice>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1">
          {/* A la derecha queda libre el espacio del avatar: ninguna respuesta se escribe debajo de él. */}
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto rounded-xl border border-line bg-surface-2 p-4 pr-[10.75rem]" aria-live="polite">
            {/* Lo que dejaron los turnos y las pasadas anteriores y todavía espera, aunque la conversación sea nueva. */}
            {[...(a.pass ? [a.pass] : []), ...a.passes].filter((p) => (hasOpen(p) || a.shift?.uid === p.uid) && !a.items.some((i) => i.kind === "pass" && i.uid === p.uid) && isFresh(p))
              .map((p) => <PassCard key={p.uid} pass={p} running={a.shift?.uid === p.uid} busy={a.busy && !a.shift} doing={a.doing} usdClp={st.usd_clp} who={who} />)}
            {!a.items.length && (
              <EmptyState title={`Hola, soy ${persona.name}`}>
                Pídeme lo que harías tú en NÚCLEO: revisar, registrar, cobrar, cuadrar el banco o decirte qué vence. Lo que no se puede deshacer te lo pregunto antes. Recuerdo lo de otros días y aprendo cómo te gusta que se haga.
                <span className="mt-3 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] text-ink hover:border-line-strong">{s}</button>)}
                </span>
              </EmptyState>
            )}
            {a.items.map((it) => <Bubble key={it.id} item={it} showText={prefs.text} a={a} who={who} />)}
            {a.busy && <p className="mr-auto inline-flex items-center gap-2 px-1 text-xs text-muted"><Loader2 size={13} className="animate-spin" aria-hidden />{persona.name} está {a.doing || "trabajando"}…</p>}
            <div ref={end} />
          </div>

          {offer && (
            <section aria-label={`Lo que propone ${persona.name}`} className="absolute bottom-3 right-[10.75rem] z-10 flex max-h-[min(34rem,calc(100vh-22rem))] w-[min(26rem,calc(100%-11.5rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
              <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
                <Lightbulb size={16} aria-hidden className="text-accent" />
                <p className="min-w-0 flex-1 text-sm font-semibold text-ink">{persona.name} te propone</p>
                <button type="button" onClick={() => setOffer(false)} aria-label="Cerrar" className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-ink"><X size={16} aria-hidden /></button>
              </header>
              <div className="flex flex-col overflow-y-auto">
                <p className="px-3 pt-2.5 text-xs font-medium uppercase tracking-wide text-muted">{pending.length ? (pending.length === 1 ? "1 pendiente de hoy" : `${pending.length} pendientes de hoy`) : "Pendientes de hoy"}</p>
                {!pending.length && <p className="px-3 py-2 text-[13px] text-muted">No hay pendientes: los documentos del SII y los pedidos están al día.</p>}
                <ul className="flex flex-col divide-y divide-line">
                  {pending.map((x) => (
                    <li key={x.id} className="flex flex-col gap-1.5 px-3 py-2.5">
                      <p className="flex items-start gap-2 text-[13px] font-medium text-ink"><span className={cx("mt-1.5 h-2 w-2 flex-none rounded-full", TONE[x.severity])} aria-hidden />{x.title}</p>
                      <p className="pl-4 text-xs leading-snug text-muted">{x.detail}</p>
                      <div className="flex flex-wrap gap-1.5 pl-4">
                        {x.ask && <Button size="sm" onClick={() => send(x.ask!)} disabled={busy}>Que lo haga {persona.name}</Button>}
                        <Button size="sm" variant="secondary" onClick={() => { setOffer(false); navigate(x.href); }}>Ver</Button>
                        <Button size="sm" variant="ghost" onClick={() => hideDuetNotice(todayIso(), x.id)}>Ocultar por hoy</Button>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="border-t border-line px-3 pt-2.5 text-xs font-medium uppercase tracking-wide text-muted">Ideas para tu negocio</p>
                <ul className="flex flex-col gap-1.5 p-3 pt-2">
                  {IDEAS.map((s) => (
                    <li key={s}><button type="button" onClick={() => send(s)} disabled={busy} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-left text-[13px] text-ink hover:border-line-strong disabled:opacity-50">{s}</button></li>
                  ))}
                </ul>
              </div>
            </section>
          )}
          <button type="button" onClick={() => setOffer((v) => !v)} aria-expanded={offer}
            aria-label={`${persona.name}: ver pendientes e ideas para el negocio${pending.length ? ` (${pending.length} pendientes)` : ""}`}
            title="Pendientes e ideas para tu negocio"
            className="absolute bottom-3 right-3 rounded-full outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-accent">
            <AvatarView persona={persona} size={AVATAR_PX} />
            {pending.length > 0 && <span aria-hidden className={cx("num absolute right-2 top-2 flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-semibold text-white", pending.some((x) => x.severity === "alta") ? "bg-danger" : "bg-warning")}>{pending.length}</span>}
          </button>
          </div>

          <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <div className="flex items-end gap-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label={`Mensaje para ${persona.name}`} placeholder={`Escríbele a ${persona.name}…`}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
                className="h-[7.5rem] flex-1 resize-none [@media(max-height:800px)]:h-[4.75rem] rounded-xl border border-line-strong bg-surface px-4 py-3 text-base leading-relaxed text-ink outline-none placeholder:text-faint focus:border-accent" />
              {busy
                ? <Button type="button" size="lg" variant="danger" icon={Square} onClick={stopAssistant}>Detener</Button>
                : <Button type="submit" size="lg" icon={Send} disabled={!text.trim()}>Enviar</Button>}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Segmented<Mode> label="Modelo" value={a.mode} onChange={setMode} options={[{ value: "auto", label: "Automático" }, { value: "rapido", label: "Rápido" }, { value: "criterio", label: "Con criterio" }]} />
              {canSpeak() && (
                <div data-agent-human className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="flex items-center gap-1.5">
                    <Button type="button" size="sm" variant="secondary" icon={Volume2} onClick={() => listen(lastAnswer)} disabled={!lastAnswer || a.speaking} title="Lee en voz alta la última respuesta">Escuchar</Button>
                    <Button type="button" size="sm" variant="secondary" icon={VolumeX} onClick={stopListening} disabled={!a.speaking} title="Corta la voz">Detener voz</Button>
                  </div>
                  <span className="flex flex-col gap-0.5">
                    <Segmented<VoiceKind> label="Voz" value={prefs.kind} onChange={(kind) => setVoicePrefs({ ...prefs, kind, muted: false })} options={VOICE_KINDS} />
                  </span>
                  <Checkbox label="Leer sola cada respuesta" checked={prefs.voice} onChange={(v) => setVoicePrefs({ ...prefs, voice: v, muted: false, text: v ? prefs.text : true })} />
                  <Checkbox label="Mostrar texto" checked={prefs.text} onChange={(v) => setVoicePrefs({ ...prefs, text: v || !prefs.voice })} />
                </div>
              )}
            </div>
            {canSpeak() && <p className="text-xs text-faint">Voz: {voiceNote}</p>}
          </form>
        </>
      )}
    </div>
  );
}
