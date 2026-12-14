// Asistente de NÚCLEO: la conversación con la IA que administra el negocio. Usa las mismas
// herramientas que Claude desde fuera, con la llave del negocio, y muestra cuánto costó cada tarea.
import { useEffect, useRef, useState } from "react";
import { Check, CircleSlash, Inbox, Loader2, MessageSquarePlus, Send, Settings, Square, TriangleAlert, Volume2, VolumeX } from "lucide-react";
import { useBackend } from "../../data";
import { navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Button, Checkbox, EmptyState, Notice, PageHeader, Segmented, Spinner, cx } from "../../ui/kit";
import { Face } from "../../assistant/Face";
import { clp, usd } from "../../assistant/loop";
import { DEFAULT_PERSONA } from "../../assistant/persona";
import { listen, newChat, sendToAssistant, setMode, setVoicePrefs, stopAssistant, useAssistant, type ChatItem, type Mode } from "../../assistant/store";
import { canSpeak } from "../../assistant/voice";

const SUGGESTIONS = ["¿Cómo va el negocio hoy?", "¿Qué vence esta semana?", "¿Qué me conviene comprar?", "¿Quién me debe y hace cuánto?", "Revisa las ventas de hoy"];
const END: Record<string, string> = { listo: "", detenido: " · detenido", pasos: " · se pausó por largo" };

function Bubble({ item, showText }: { item: ChatItem; showText: boolean }) {
  const [open, setOpen] = useState(false);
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
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [a.items.length, a.busy]);

  if (!a.status) return <Spinner />;
  const st = a.status;
  const persona = st.persona ?? DEFAULT_PERSONA;
  const who = { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" };
  const send = (t: string) => { setText(""); void sendToAssistant(backend, who, t); };
  const prefs = a.prefs;
  const budget = st.budget_cents > 0 ? ` de US$${(st.budget_cents / 100).toLocaleString("es-CL")}` : "";

  return (
    <div className="anim-in flex h-[calc(100vh-7rem)] min-h-[28rem] flex-col">
      <PageHeader
        title={<span className="inline-flex items-center gap-3"><Face persona={persona} size={48} speaking={a.speaking} />{persona.name}</span>}
        subtitle={<span className="num">Tu administrador en NÚCLEO · este mes lleva {usd(st.month_cost_nano)} ({clp(st.month_cost_nano, st.usd_clp)}){budget} en {st.month_calls} llamadas</span>}
        actions={
          <>
            <Button variant="ghost" icon={MessageSquarePlus} onClick={newChat} disabled={a.busy || !a.items.length}>Nueva conversación</Button>
            <Button variant="ghost" icon={Inbox} onClick={() => navigate("/asistente/bandeja")}>Bandeja de la IA</Button>
            <Button variant="ghost" icon={Settings} onClick={() => navigate("/config/asistente")}>Cara, voz y gasto</Button>
          </>
        }
      />

      {!st.configured ? (
        <Notice tone="info" title="Falta conectar el asistente" actions={can("config.editar") ? <Button size="sm" onClick={() => navigate("/config/asistente")}>Conectar</Button> : undefined}>
          {persona.name} trabaja con la llave de {st.provider_name} de tu negocio. Se pega una vez en Configuración → Asistente y queda cifrada en este computador.
        </Notice>
      ) : (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto rounded-xl border border-line bg-surface-2 p-4" aria-live="polite">
            {!a.items.length && (
              <EmptyState title={`Hola, soy ${persona.name}`}>
                Pídeme lo que harías tú en NÚCLEO: revisar, registrar, cobrar, cuadrar el banco o decirte qué vence. Lo que no se puede deshacer te lo pregunto antes.
                <span className="mt-3 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] text-ink hover:border-line-strong">{s}</button>)}
                </span>
              </EmptyState>
            )}
            {a.items.map((it) => <Bubble key={it.id} item={it} showText={prefs.text} />)}
            {a.busy && <p className="mr-auto inline-flex items-center gap-2 px-1 text-xs text-muted"><Loader2 size={13} className="animate-spin" aria-hidden />{persona.name} está {a.doing || "trabajando"}…</p>}
            <div ref={end} />
          </div>

          <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <div className="flex items-end gap-2">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} aria-label={`Mensaje para ${persona.name}`} placeholder={`Escríbele a ${persona.name}…`}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); } }}
                className="min-h-[3rem] flex-1 resize-none rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink outline-none placeholder:text-faint focus:border-accent" />
              {a.busy
                ? <Button type="button" variant="danger" icon={Square} onClick={stopAssistant}>Detener</Button>
                : <Button type="submit" icon={Send} disabled={!text.trim()}>Enviar</Button>}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Segmented<Mode> label="Modelo" value={a.mode} onChange={setMode} options={[{ value: "auto", label: "Automático" }, { value: "rapido", label: "Rápido" }, { value: "criterio", label: "Con criterio" }]} />
              {canSpeak() && (
                <div data-agent-human className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <Checkbox label="Hablar" checked={prefs.voice} onChange={(v) => setVoicePrefs({ ...prefs, voice: v, text: v ? prefs.text : true })} />
                  <Checkbox label="Mostrar texto" checked={prefs.text} onChange={(v) => setVoicePrefs({ ...prefs, text: v || !prefs.voice })} />
                  <Button type="button" size="sm" variant={prefs.muted ? "subtle" : "ghost"} icon={prefs.muted ? VolumeX : Volume2} onClick={() => setVoicePrefs({ ...prefs, muted: !prefs.muted })} disabled={!prefs.voice}>
                    {prefs.muted ? "Silenciado" : "Silenciar"}
                  </Button>
                </div>
              )}
            </div>
          </form>
        </>
      )}
    </div>
  );
}
