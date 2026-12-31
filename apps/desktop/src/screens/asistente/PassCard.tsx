// La pasada completa dentro de la conversación (D-ASIST-13): sus partes mientras avanza y, al
// terminar, lo que necesita ayuda (azul), lo que espera el «sí» (cada propuesta con su botón) y los
// pedidos por despachar (amarillo). Los botones que ejecutan son de la persona.
import { useState } from "react";
import { Check, ChevronDown, ChevronRight, CircleDashed, CircleSlash, Loader2, MessageCircleQuestion, Play, RotateCcw, TriangleAlert, X } from "lucide-react";
import { errorMessage, useBackend, type AssistantPass, type AssistantPassProposal, type PassProposalKind, type PassStepState } from "../../data";
import { Badge, Button, cx } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { clp, usd } from "../../assistant/loop";
import { REPORT_ID, TEXT_ARG } from "../../assistant/pass";
import { agentName } from "../../assistant/team";
import { continuePass, missedSteps, resolveProposal, retryPass, sendToAssistant, stopAssistant, type Who } from "../../assistant/store";

const STATE: Record<PassStepState, { icon: typeof Check; cls: string; text: string }> = {
  pendiente: { icon: CircleDashed, cls: "text-faint", text: "pendiente" },
  haciendo: { icon: Loader2, cls: "text-accent", text: "revisando" },
  listo: { icon: Check, cls: "text-success", text: "revisado" },
  omitido: { icon: CircleSlash, cls: "text-warning", text: "no se revisó" },
  error: { icon: TriangleAlert, cls: "text-danger", text: "no se pudo" },
};
const GROUPS: { kind: PassProposalKind; title: string }[] = [
  { kind: "respuesta", title: "Respuestas a clientes" },
  { kind: "dinero", title: "Cobros, gastos y banco" },
  { kind: "venta", title: "Ventas y documentos" },
  { kind: "envio", title: "Envíos" },
  { kind: "otro", title: "Otros" },
];
const DO: Record<PassProposalKind, string> = { respuesta: "Enviar", dinero: "Registrar", venta: "Hacer", envio: "Hacer", otro: "Hacer", ayuda: "Hacer" };

/** Los datos de una propuesta, en líneas que se entienden (sin identificadores internos). */
function lines(args: Record<string, unknown>, skip: string[]): [string, string][] {
  return Object.entries(args)
    .filter(([k, v]) => !skip.includes(k) && !k.startsWith("_") && !["responde_a", "movimiento", "destino", "confirmar"].includes(k) && v !== null && v !== undefined && v !== "")
    .slice(0, 12)
    .map(([k, v]) => {
      const s = typeof v === "number" && /monto|total|costo|precio|valor/.test(k) ? `$${v.toLocaleString("es-CL")}`
        : typeof v === "string" ? v : typeof v === "boolean" ? (v ? "sí" : "no")
          : Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? Object.values(x as Record<string, unknown>).filter((y) => typeof y !== "object").join(" · ") : String(x))).join("\n") : JSON.stringify(v);
      return [k.replace(/_/g, " "), s.length > 500 ? `${s.slice(0, 500)}…` : s];
    });
}

function Proposal({ p, busy }: { p: AssistantPassProposal; busy: boolean }) {
  const backend = useBackend();
  const toast = useToast();
  // Sin texto propio (un aviso con la plantilla del negocio) no hay nada que corregir aquí.
  const field = p.tool && typeof p.args[TEXT_ARG[p.tool] ?? ""] === "string" ? TEXT_ARG[p.tool] : undefined;
  const original = field ? String(p.args[field] ?? "") : "";
  const [text, setText] = useState(original);
  const [open, setOpen] = useState(!!field);
  const done = p.state === "hecha" || p.state === "descartada";
  const act = (a: "hacer" | "descartar" | "lista") => { resolveProposal(backend, p.id, a, field ? text : undefined).catch((e) => toast("danger", errorMessage(e))); };
  const rows = lines(p.args, field ? [field] : []);
  return (
    <li className={cx("flex flex-col gap-2 px-3 py-2.5", done && "opacity-60")}>
      <div className="flex items-start gap-2">
        <span className="num mt-0.5 w-6 shrink-0 text-right text-xs font-semibold text-muted">{p.id}.</span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-ink">{p.title} {p.state === "hecha" && <Badge tone="success">hecho</Badge>}{p.state === "descartada" && <Badge>descartada</Badge>}{p.state === "fallo" && <Badge tone="danger">no resultó</Badge>}</p>
          {p.detail && <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-muted">{p.detail}</p>}
          {p.warn && !done && <p className="mt-1 flex items-start gap-1.5 text-xs text-warning"><TriangleAlert size={13} aria-hidden className="mt-0.5 shrink-0" /><span>Revísalo: {p.warn}.</span></p>}
          {p.state === "fallo" && p.outcome && <p className="mt-1 whitespace-pre-wrap text-xs text-danger">{p.outcome}</p>}
          {p.state === "hecha" && p.outcome && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted">{p.outcome}</p>}
        </div>
      </div>
      {!done && (
        <div className="flex flex-col gap-2 pl-8">
          {rows.length > 0 && (
            <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 self-start text-xs text-accent hover:underline">{open ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}{open ? "Ocultar los datos" : "Ver los datos"}</button>
          )}
          {open && rows.length > 0 && (
            <dl className="rounded-lg border border-line bg-surface-2 p-2.5 text-xs">
              {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 py-0.5"><dt className="text-muted">{k}</dt><dd className="min-w-0 whitespace-pre-wrap break-words text-ink">{v}</dd></div>)}
            </dl>
          )}
          {field && (
            <textarea aria-label={`Mensaje de la propuesta ${p.id}`} value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(9, Math.max(3, text.split("\n").length + 1))} disabled={busy}
              className="w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-accent" />
          )}
          <div data-agent-human className="flex flex-wrap gap-1.5">
            <Button size="sm" disabled={busy || (!!field && !text.trim())} onClick={() => act("hacer")}>{p.state === "fallo" ? "Reintentar" : p.tool === "emitir_venta_sii" ? "Emitir" : DO[p.kind]}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("descartar")}>Descartar</Button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Lo que el asistente necesita de la persona: se le contesta ahí mismo y él sigue. */
function Help({ p, busy, who }: { p: AssistantPassProposal; busy: boolean; who: Who }) {
  const backend = useBackend();
  const [text, setText] = useState("");
  const done = p.state !== "propuesta";
  const reply = () => { const t = text.trim(); if (!t) return; setText(""); void sendToAssistant(backend, who, `Sobre la n.º ${p.id} de la pasada («${p.title}»): ${t}`); };
  return (
    <li className={cx("flex flex-col gap-2 px-3 py-2.5", done && "opacity-60")}>
      <div className="flex items-start gap-2">
        <span className="num mt-0.5 w-6 shrink-0 text-right text-xs font-semibold text-info">{p.id}.</span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-ink">{p.title} {done && <Badge tone={p.state === "hecha" ? "success" : "neutral"}>{p.state === "hecha" ? "resuelto" : "descartada"}</Badge>}</p>
          {p.detail && <p className="mt-0.5 whitespace-pre-wrap text-xs leading-relaxed text-muted">{p.detail}</p>}
        </div>
      </div>
      {!done && (
        <form className="flex flex-wrap items-center gap-1.5 pl-8" onSubmit={(e) => { e.preventDefault(); reply(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} disabled={busy} aria-label={`Respuesta a la n.º ${p.id}`} placeholder="Respóndele aquí…" className="h-8 min-w-[12rem] flex-1 rounded-lg border border-line-strong bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent" />
          <Button size="sm" type="submit" disabled={busy || !text.trim()}>Responder</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void resolveProposal(backend, p.id, "lista")}>Ya está</Button>
        </form>
      )}
    </li>
  );
}

function Section({ tone, title, count, children }: { tone: "info" | "plain" | "warning"; title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className={cx("overflow-hidden rounded-xl border", tone === "info" ? "border-info/40 bg-info-soft" : tone === "warning" ? "border-warning/50 bg-warning-soft" : "border-line bg-surface")}>
      <h4 className={cx("px-3 pb-1 pt-2.5 text-xs font-semibold uppercase tracking-wide", tone === "info" ? "text-info" : tone === "warning" ? "text-warning" : "text-muted")}>{title}{count !== undefined ? ` (${count})` : ""}</h4>
      {children}
    </section>
  );
}

/** El informe guardado, por bloques: el resumen y las listas que arma NÚCLEO. */
function blocks(report: string): { title: string; lines: string[] }[] {
  const out: { title: string; lines: string[] }[] = [];
  for (const b of report.split("\n\n")) {
    const [first = "", ...rest] = b.split("\n");
    if (/^(PEDIDOS POR DESPACHAR|MERCADO PÚBLICO, POR DESPACHAR|NO SE REVISÓ|SIN CONECTAR TODAVÍA|HIZO SOLO)$/.test(first)) out.push({ title: first, lines: rest.map((l) => l.replace(/^- /, "")) });
    else if (out.length && !out[out.length - 1]!.title) out[out.length - 1]!.lines.push("", ...b.split("\n"));
    else out.push({ title: "", lines: b.split("\n") });
  }
  return out;
}

const hourOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false }); };

export function PassCard({ id, pass, running, busy, doing, usdClp, who }: { id?: string; pass: AssistantPass; running: boolean; busy: boolean; doing: string; usdClp: number; who: Who }) {
  const backend = useBackend();
  const [show, setShow] = useState<string | null>(null);
  const [old, setOld] = useState(false);
  const help = pass.proposals.filter((p) => p.kind === "ayuda");
  const todo = pass.proposals.filter((p) => p.kind !== "ayuda");
  const openHelp = help.filter((p) => p.state === "propuesta");
  const openTodo = todo.filter((p) => p.state === "propuesta" || p.state === "fallo");
  const missed = missedSteps(pass);
  const steps = pass.steps.filter((s) => s.id !== REPORT_ID || s.state !== "pendiente");
  const finished = pass.steps.filter((s) => ["listo", "omitido", "error"].includes(s.state)).length;
  const shown = pass.steps.find((s) => s.id === show);
  const parts = blocks(pass.report);
  return (
    <div id={id} className="mr-auto flex w-full max-w-[52rem] shrink-0 flex-col gap-2.5 rounded-2xl rounded-bl-md border border-line bg-surface p-3.5">
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-ink">{pass.agent ? `Turno de ${agentName(pass.agent)}` : "Pasada completa"} · {pass.day.split("-").reverse().join("-")}{pass.agent && hourOf(pass.started_at) ? `, ${hourOf(pass.started_at)}` : ""}</h3>
        {running ? <Badge tone="accent">{finished} de {pass.steps.length}</Badge> : pass.status === "lista" ? <Badge tone="success">{pass.agent ? "terminado" : "terminada"}</Badge> : <Badge tone="warning">quedó a medias</Badge>}
        <span className="num flex-1 text-right text-xs text-faint">{pass.cost_nano > 0 ? `${usd(pass.cost_nano)}${usdClp ? ` (${clp(pass.cost_nano, usdClp)})` : ""}` : ""}</span>
        {running && <Button size="sm" variant="secondary" icon={X} onClick={stopAssistant}>Detener</Button>}
        {!running && !pass.agent && pass.status !== "lista" && <Button size="sm" icon={Play} disabled={busy} onClick={() => void continuePass(backend, who)}>Seguir</Button>}
        {!running && !pass.agent && pass.status === "lista" && missed.length > 0 && <Button size="sm" variant="secondary" icon={RotateCcw} disabled={busy} onClick={() => void retryPass(backend, who)}>Revisar lo que faltó</Button>}
      </header>
      <ul className="flex flex-wrap gap-1.5">
        {steps.map((s) => {
          const st = STATE[s.state];
          return (
            <li key={s.id}>
              <button type="button" onClick={() => setShow((v) => (v === s.id ? null : s.id))} disabled={!s.result} aria-expanded={show === s.id} title={s.result ? "Ver qué encontró" : st.text}
                className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", show === s.id ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface-2 text-muted", s.result && "hover:border-line-strong hover:text-ink")}>
                <st.icon size={13} aria-hidden className={cx(st.cls, s.state === "haciendo" && "animate-spin")} />{s.label}<span className="sr-only">: {st.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {running && doing && <p className="text-xs text-muted first-letter:uppercase">{doing}…</p>}
      {shown?.result && <p className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink">{shown.result}</p>}

      {parts.filter((b) => !b.title).map((b, i) => <p key={i} className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{b.lines.join("\n")}</p>)}

      {openHelp.length > 0 && (
        <Section tone="info" title="Necesito tu ayuda" count={openHelp.length}>
          <ul className="flex flex-col divide-y divide-info/20">{openHelp.map((p) => <Help key={p.id} p={p} busy={busy} who={who} />)}</ul>
        </Section>
      )}
      {GROUPS.map((g) => {
        const list = openTodo.filter((p) => p.kind === g.kind);
        return list.length > 0 && <Section key={g.kind} tone="plain" title={`${g.title}: esperan tu sí`} count={list.length}><ul className="flex flex-col divide-y divide-line">{list.map((p) => <Proposal key={`${p.id}-${JSON.stringify(p.args)}`} p={p} busy={busy} />)}</ul></Section>;
      })}
      {parts.filter((b) => /DESPACHAR$/.test(b.title)).map((b) => (
        <Section key={b.title} tone="warning" title={b.title.toLowerCase()} count={b.lines.length}>
          <ul className="flex flex-col divide-y divide-warning/25">{b.lines.map((l) => { const [head, ...rest] = l.split(" · "); return <li key={l} className="px-3 py-2 text-[13px] text-ink"><strong className="num font-semibold">{head}</strong>{rest.length ? ` · ${rest.join(" · ")}` : ""}</li>; })}</ul>
        </Section>
      ))}
      {parts.filter((b) => b.title === "HIZO SOLO").map((b) => (
        <Section key={b.title} tone="plain" title="Lo que hizo solo" count={b.lines.length}>
          <ul className="flex flex-col divide-y divide-line">{b.lines.map((l) => <li key={l} className="flex items-start gap-2 px-3 py-2 text-[13px] text-ink"><Check size={14} aria-hidden className="mt-0.5 shrink-0 text-success" />{l}</li>)}</ul>
        </Section>
      ))}
      {parts.filter((b) => b.title === "NO SE REVISÓ").map((b) => <p key={b.title} className="flex items-start gap-1.5 text-xs text-muted"><MessageCircleQuestion size={14} aria-hidden className="mt-0.5 shrink-0" /><span>No se revisó: {b.lines.map((l) => l.replace(/\.$/, "")).join("; ")}.</span></p>)}
      {parts.filter((b) => b.title === "SIN CONECTAR TODAVÍA").map((b) => <p key={b.title} className="text-xs text-faint">Si lo conectas en Configuración → Integraciones, también lo reviso: {b.lines.map((l) => l.toLowerCase().replace("sii", "SII").replace("whatsapp", "WhatsApp").replace("transbank", "Transbank")).join(", ")}.</p>)}
      {pass.status === "lista" && !openHelp.length && !openTodo.length && <p className="text-xs text-muted">No quedó nada esperando tu sí.</p>}
      {pass.proposals.length > openHelp.length + openTodo.length && (
        <div>
          <button type="button" onClick={() => setOld((v) => !v)} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink">{old ? <ChevronDown size={13} aria-hidden /> : <ChevronRight size={13} aria-hidden />}Ya resueltas ({pass.proposals.length - openHelp.length - openTodo.length})</button>
          {old && <ul className="mt-1.5 flex flex-col divide-y divide-line rounded-xl border border-line">{pass.proposals.filter((p) => p.state === "hecha" || p.state === "descartada").map((p) => <Proposal key={p.id} p={p} busy={busy} />)}</ul>}
        </div>
      )}
    </div>
  );
}
