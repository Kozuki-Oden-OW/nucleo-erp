// Agentes: el centro de control de NÚCLEO Agéntico. Aquí la persona ve lo que los agentes quieren
// hacer y decide: aprueba o rechaza, pausa todo, enciende especialistas, fija objetivos y revisa lo
// que NÚCLEO recuerda del negocio. Todo lo que es decisión de la persona va en zonas
// `data-agent-human`: el agente no puede pulsarlas.
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Bot, Check, CirclePause, CirclePlay, Flag, Inbox, Play, Plus, RefreshCw, Settings, ShieldCheck, Sparkles, Target, Trash2, X } from "lucide-react";
import {
  errorMessage, useBackend, type AgentGoal, type AgentPolicy, type AgentProfile, type AgentsOverview, type ApprovalRequest, type MailTemplate,
  type MemoryItem, type Mission, type MissionEffect, type OutHours,
} from "../../data";
import { ASK_LABEL, AUTONOMY, KIND_LABEL, MISSION_TONE, MISSION_LABEL, PROFILES, SOURCE_LABEL, STEP_LABEL, TEMPLATES, goalValue, usd, when } from "../../lib/agentes";
import { navigate, type Route } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, EmptyState, Field, Kpi, Notice, PageHeader, Segmented, Select, Spinner, Tabs, TextArea } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { QualityTest } from "./Prueba";

type Tab = "control" | "especialistas" | "objetivos" | "memoria" | "ajustes";
const TABS: Tab[] = ["control", "especialistas", "objetivos", "memoria", "ajustes"];

/* ───────────── Bandeja: lo que espera a la persona ───────────── */

function RequestCard({ r, onDone }: { r: ApprovalRequest; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      await backend.agentsApprovalDecide(r.id, approve, note.trim() || undefined);
      toast("success", approve ? "Aprobado: el agente sigue con eso." : "Rechazado: no se hace.");
      onDone();
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <li className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="warning">{KIND_LABEL[r.kind] ?? r.kind}</Badge>
        <p className="min-w-0 flex-1 font-medium text-ink">{r.title}</p>
        <span className="text-xs text-muted">{when(r.at)}</span>
      </div>
      <p className="mt-1 text-[13px] text-muted">
        Lo pide {r.origin === "mision" ? `la misión N.º ${r.mission_id ?? ""}` : r.origin === "asistente" ? "el asistente" : "Claude"}{r.agent ? ` (${r.agent})` : ""} · con la sesión de {r.requested_by}
      </p>
      <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-2 p-3 font-sans text-[13px] text-ink">{r.detail}</pre>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field className="min-w-48 flex-1" label="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Por qué lo apruebas o lo rechazas" />
        <Button icon={Check} disabled={busy} onClick={() => void decide(true)}>Aprobar</Button>
        <Button variant="secondary" icon={X} disabled={busy} onClick={() => void decide(false)}>Rechazar</Button>
      </div>
    </li>
  );
}

function EffectCard({ e, onDone }: { e: MissionEffect; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const say = async (happened: boolean) => {
    setBusy(true);
    try { await backend.missionEffectResolve(e.id, happened); toast("success", happened ? "Anotado como enviado: no se repite." : "Anotado como no enviado: la misión lo reintenta."); onDone(); }
    catch (err) { toast("danger", errorMessage(err)); } finally { setBusy(false); }
  };
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">{e.subject}</p>
        <p className="text-[13px] text-muted">NÚCLEO se cerró o perdió la conexión justo cuando esto salía ({when(e.started_at)}). Revisa la bandeja de enviados de tu correo y dile a NÚCLEO qué pasó.</p>
      </div>
      <Button size="sm" disabled={busy} onClick={() => void say(true)}>Sí salió</Button>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void say(false)}>No salió</Button>
    </li>
  );
}

/* ───────────── Misiones ───────────── */

function MissionCard({ m, onDone }: { m: Mission; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [open, setOpen] = useState(m.status !== "terminada" && m.status !== "cancelada");
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await f(); toast("success", ok); onDone(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const active = ["en_curso", "espera_aprobacion", "pausada"].includes(m.status);
  return (
    <li className="rounded-xl border border-line bg-surface">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full flex-wrap items-center gap-2 p-4 text-left">
        <Badge tone={MISSION_TONE[m.status] ?? "neutral"}>{MISSION_LABEL[m.status] ?? m.status}</Badge>
        {m.shadow && <Badge tone="info">En sombra</Badge>}
        <span className="min-w-0 flex-1 font-medium text-ink">N.º {m.id} · {m.title}</span>
        <span className="text-xs text-muted">{m.origin === "evento" ? "la empezó el Director" : m.origin === "persona" ? `la empezó ${m.created_by}` : `la pidió ${m.origin === "claude" ? "Claude" : "el asistente"}`} · {when(m.created_at)}</span>
      </button>
      {open && (
        <div className="border-t border-line p-4">
          {(m.summary || m.status_note) && <p className="mb-3 text-sm text-ink">{m.summary ?? m.status_note}</p>}
          <ol className="flex flex-col gap-1.5">
            {m.steps.map((s) => (
              <li key={s.id} className="flex items-baseline gap-2 text-[13px]">
                <span className={s.status === "hecho" ? "text-success" : s.status === "fallido" || s.status === "desconocido" ? "text-danger" : "text-muted"}>{STEP_LABEL[s.status] ?? s.status}</span>
                <span className="text-ink">{s.title}</span>
                {s.detail && <span className="text-muted">— {s.detail}</span>}
                {typeof s.result?.resumen === "string" && <span className="text-muted">— {s.result.resumen}</span>}
              </li>
            ))}
          </ol>
          {active && (
            <div className="mt-3 flex flex-wrap gap-2">
              {m.status === "en_curso" && <Button size="sm" variant="secondary" icon={Play} disabled={busy} onClick={() => void run(() => backend.missionRun(m.id), "La misión siguió avanzando.")}>Continuar</Button>}
              {m.status === "pausada"
                ? <span data-agent-human><Button size="sm" variant="secondary" icon={CirclePlay} disabled={busy} onClick={() => void run(() => backend.missionPause(m.id, false), "Misión reanudada.")}>Reanudar</Button></span>
                : <Button size="sm" variant="ghost" icon={CirclePause} disabled={busy} onClick={() => void run(() => backend.missionPause(m.id, true), "Misión en pausa.")}>Pausar</Button>}
              <Button size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => void run(() => backend.missionCancel(m.id), "Misión cancelada.")}>Cancelar</Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function NewMission({ onDone }: { onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [template, setTemplate] = useState("cobranza");
  const [shadow, setShadow] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    try {
      const m = await backend.missionCreate(template, {}, shadow);
      toast(m.status === "espera_aprobacion" ? "info" : "success", m.status === "espera_aprobacion" ? "La misión ya revisó y espera tu aprobación aquí arriba." : m.summary ?? "Misión iniciada.");
      onDone();
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Select className="min-w-64" label="Empezar una misión" value={template} onChange={(e) => setTemplate(e.target.value)} options={TEMPLATES.map((t) => ({ value: t.id, label: t.label }))} />
      <Checkbox label="En sombra (solo anota lo que haría)" checked={shadow} onChange={setShadow} />
      <Button icon={Play} disabled={busy} onClick={() => void start()}>Empezar</Button>
    </div>
  );
}

function Control({ o, reload }: { o: AgentsOverview; reload: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const active = o.missions.filter((m) => ["en_curso", "espera_aprobacion", "pausada"].includes(m.status));
  const past = o.missions.filter((m) => !active.includes(m));
  const take = async (id: number) => {
    setBusy(true);
    try { await backend.agentsEventTake(id); toast("success", "Misión iniciada para atenderlo."); reload(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const dismiss = async (id: number) => {
    try { await backend.agentsEventDismiss(id); reload(); } catch (e) { toast("danger", errorMessage(e)); }
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi label="Esperan tu aprobación" value={o.pending.length} tone={o.pending.length ? "warning" : undefined} icon={Inbox} />
        <Kpi label="Misiones en curso" value={active.length} icon={Flag} />
        <Kpi label="Especialistas encendidos" value={o.agents.filter((a) => a.enabled).length} icon={Bot} />
        <Kpi label="Gasto de IA del mes" value={o.budget ? usd(o.budget.spent_nano) : "—"} hint={o.budget && o.budget.budget_nano > 0 ? `tope ${usd(o.budget.budget_nano)}` : "sin tope"} icon={Sparkles} />
      </div>

      {o.unknown_effects.length > 0 && (
        <Card title="Envíos por resolver" subtitle="No se sabe si salieron. Nada se reenvía hasta que lo digas.">
          <ul data-agent-human className="flex flex-col gap-3">{o.unknown_effects.map((e) => <EffectCard key={e.id} e={e} onDone={reload} />)}</ul>
        </Card>
      )}

      <Card title="Por aprobar" subtitle="Lo que un agente quiere hacer y sale del negocio. Mientras no lo apruebes, no ocurre.">
        {o.pending.length === 0
          ? <EmptyState icon={ShieldCheck} title="Nada espera tu aprobación">Cuando un agente quiera enviar un correo, un WhatsApp, una cobranza o dejar una compra, aparece aquí.</EmptyState>
          : <ul data-agent-human className="flex flex-col gap-3">{o.pending.map((r) => <RequestCard key={r.id} r={r} onDone={reload} />)}</ul>}
      </Card>

      {o.events.length > 0 && (
        <Card title="Lo que NÚCLEO encontró hoy" subtitle="Cosas del negocio que piden atención. Con el especialista encendido, el Director las toma solo.">
          <ul className="flex flex-col gap-2">
            {o.events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
                <p className="min-w-0 flex-1 text-sm text-ink">{e.title}</p>
                {e.agent_enabled && <span className="text-xs text-muted">Lo toma el Director en su próxima vuelta</span>}
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => void take(e.id)}>Poner a trabajar</Button>
                <Button size="sm" variant="ghost" onClick={() => void dismiss(e.id)}>Descartar</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Misiones" subtitle="Cada trabajo de un agente, paso a paso. Si NÚCLEO se cierra a la mitad, retoma desde donde quedó.">
        <div className="flex flex-col gap-4">
          <NewMission onDone={reload} />
          {active.length > 0 && <ul className="flex flex-col gap-3">{active.map((m) => <MissionCard key={m.id} m={m} onDone={reload} />)}</ul>}
          {past.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Terminadas</p>
              <ul className="flex flex-col gap-2">{past.slice(0, 12).map((m) => <MissionCard key={m.id} m={m} onDone={reload} />)}</ul>
            </div>
          )}
          {o.missions.length === 0 && <p className="text-sm text-muted">Todavía no hay misiones. Empieza una aquí, pídesela al asistente o enciende un especialista.</p>}
        </div>
      </Card>
    </div>
  );
}

/* ───────────── Especialistas ───────────── */

/** Qué significa cada nivel para quien trabaja en turnos. */
const SHIFT_HINT: Record<string, string> = {
  propone: "Revisa y te dice qué haría. Nada sale sin que lo apruebes.",
  aprobacion: "Deja todo listo y espera tu sí en cada propuesta.",
  solo: "Contesta lo rutinario y calza lo que ya estaba registrado; antes lo revisa dos veces. Precios especiales, reclamos, dinero nuevo y documentos los sigue preguntando.",
};

/** La pasada completa sola, a una hora fija. */
function FullShift({ onDone }: { onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [saved, setSaved] = useState<string | null>(null);
  const [hours, setHours] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { backend.shiftSettings().then((s) => { setSaved(s.full_hours); setHours(s.full_hours); }).catch(() => setSaved("")); }, [backend]);
  if (saved === null || !can("config.editar")) return null;
  const save = async () => {
    setBusy(true);
    try { const s = await backend.shiftSettingsSave({ full_hours: hours }); setSaved(s.full_hours); setHours(s.full_hours); toast("success", s.full_hours ? `La pasada completa se hará sola a las ${s.full_hours}.` : "La pasada completa se hace solo cuando la pides."); onDone(); }
    catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div data-agent-human className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-4">
      <Field className="min-w-[16rem] flex-1" label="Pasada completa a su hora" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="Solo cuando la pido"
        hint="Correos, WhatsApp, tiendas, banco, pedidos, envíos, documentos e inventario, de lunes a viernes. Por ejemplo 08:35. Con ella basta: los turnos sirven para repetir una parte más tarde." />
      <Button disabled={busy || hours.trim() === saved} onClick={() => void save()}>Guardar</Button>
    </div>
  );
}

function AgentCard({ a, onDone }: { a: AgentProfile; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [enabled, setEnabled] = useState(a.enabled);
  const [autonomy, setAutonomy] = useState(a.autonomy);
  const [budget, setBudget] = useState(a.budget_cents ? String(a.budget_cents / 100) : "");
  const [hours, setHours] = useState(a.hours);
  const [busy, setBusy] = useState(false);
  const shifts = a.parts.length > 0;
  const ready = a.flows.length > 0 || shifts;
  const dirty = hours.trim() !== a.hours || enabled !== a.enabled || autonomy !== a.autonomy || Math.round(Number(budget.replace(",", ".") || "0") * 100) !== a.budget_cents;
  const save = async () => {
    setBusy(true);
    try {
      await backend.agentsProfileSet({ agent: a.id, enabled, autonomy, budget_cents: Math.max(0, Math.round(Number(budget.replace(",", ".") || "0") * 100)), hours: shifts ? hours : null });
      toast("success", `${a.name}: guardado.`);
      onDone();
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <li className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium text-ink">{a.name}</p>
        {ready ? <Badge tone={a.enabled ? "success" : "neutral"}>{a.enabled ? "Encendido" : "Apagado"}</Badge> : <Badge tone="info">En preparación</Badge>}
        {a.evaluated && <Badge tone="accent">Evaluado</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">{a.purpose}</p>
      {!ready && <p className="mt-2 text-[13px] text-muted">Todavía no trabaja solo: por ahora este trabajo lo hace el asistente o Claude cuando se lo pides. Entra aquí cuando tenga su flujo y su evaluación aprobada.</p>}
      {ready && (
        <>
          <p className="mt-2 text-[13px] text-muted">{a.flows.length ? `${a.missions_done} ${a.missions_done === 1 ? "misión terminada" : "misiones terminadas"} · ` : ""}{a.approved} {a.approved === 1 ? "propuesta aprobada" : "propuestas aprobadas"} · {a.rejected} {a.rejected === 1 ? "descartada o corregida" : "descartadas o corregidas"}{a.streak > 1 ? ` · ${a.streak} seguidas sin corregir` : ""}</p>
          {a.suggestion && <p className="mt-2 rounded-lg bg-accent/10 p-2 text-[13px] text-ink">{a.suggestion}</p>}
          {can("config.editar") && (
            <div data-agent-human className="mt-3 flex flex-col gap-3">
              <Checkbox label={a.flows.length ? "Encendido: el Director le entrega el trabajo que encuentra" : "Encendido: trabaja a sus horas"} checked={enabled} onChange={setEnabled} />
              {shifts && (
                <Field label="A qué horas trabaja" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="08:45, 14:00"
                  hint="De lunes a viernes, con NÚCLEO abierto en este computador. Usa el modelo del asistente y te deja sus propuestas en la conversación. Vacío = solo cuando se lo pides." />
              )}
              <Segmented label="Cuánta libertad tiene" value={autonomy} onChange={setAutonomy}
                options={AUTONOMY.filter((x) => x.value !== "solo" || a.can_go_alone).map((x) => ({ value: x.value, label: x.label }))} />
              <p className="text-[13px] text-muted">{shifts && !a.flows.length ? (SHIFT_HINT[autonomy] ?? "") : AUTONOMY.find((x) => x.value === autonomy)?.hint}{!a.can_go_alone ? " «Solo» se habilita cuando le apruebas diez propuestas seguidas sin corregirlas." : ""}</p>
              <div className="flex flex-wrap items-end gap-3">
                <Field className="w-44" label="Tope de gasto de IA al mes" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Sin tope" suffix="US$" />
                <Button disabled={!dirty || busy} onClick={() => void save()}>Guardar</Button>
              </div>
            </div>
          )}
        </>
      )}
    </li>
  );
}

/* ───────────── Objetivos ───────────── */

function Goals({ o, reload }: { o: AgentsOverview; reload: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState(o.metrics[0]?.id ?? "");
  const [target, setTarget] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const spec = o.metrics.find((m) => m.id === metric);
  const add = async () => {
    setBusy(true);
    try {
      await backend.goalSave({ title, metric, target: Math.round(Number(target.replace(/\./g, "").replace(",", ".")) || 0), due_on: due || null });
      toast("success", "Objetivo guardado: el punto de partida es el valor de hoy.");
      setTitle(""); setTarget(""); setDue("");
      reload();
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const archive = async (g: AgentGoal) => {
    try { await backend.goalArchive(g.uid); reload(); } catch (e) { toast("danger", errorMessage(e)); }
  };
  return (
    <div className="flex flex-col gap-6">
      <Card title="Objetivos del negocio" subtitle="Metas sobre números que calcula NÚCLEO. Las misiones que ayudan a moverlos quedan enlazadas al objetivo.">
        {o.goals.length === 0
          ? <EmptyState icon={Target} title="Aún no hay objetivos">Por ejemplo: bajar la plata vencida por cobrar a $500.000 antes de fin de mes.</EmptyState>
          : (
            <ul className="flex flex-col gap-3">
              {o.goals.map((g) => (
                <li key={g.uid} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 font-medium text-ink">{g.title}</p>
                    <Badge tone={g.status === "logrado" ? "success" : "neutral"}>{g.status === "logrado" ? "Logrado" : "Activo"}</Badge>
                    {can("config.editar") && <span data-agent-human><Button size="sm" variant="ghost" icon={Trash2} aria-label={`Archivar ${g.title}`} onClick={() => void archive(g)} /></span>}
                  </div>
                  <p className="mt-1 text-[13px] text-muted">{g.metric_name}: partió en {goalValue(g.unit, g.baseline)}, va en {goalValue(g.unit, g.current)} y la meta es {goalValue(g.unit, g.target)}{g.due_on ? ` antes del ${g.due_on.split("-").reverse().join("-")}` : ""}.</p>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={g.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Avance de ${g.title}`}>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${g.progress}%` }} />
                  </div>
                  <p className="num mt-1 text-xs text-muted">{g.progress} %</p>
                </li>
              ))}
            </ul>
          )}
      </Card>
      {can("config.editar") && (
        <Card title="Nuevo objetivo">
          <div data-agent-human className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bajar la plata vencida" />
            <Select label="Qué se mide" value={metric} onChange={(e) => setMetric(e.target.value)} options={o.metrics.map((m) => ({ value: m.id, label: m.name }))} />
            <Field label={spec?.direction === "subir" ? "Meta (llegar al menos a)" : "Meta (bajar hasta)"} inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value)} suffix={spec?.unit === "pesos" ? "$" : undefined} />
            <Field label="Fecha límite" optional type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            <div><Button icon={Plus} disabled={busy || !title.trim() || !target.trim()} onClick={() => void add()}>Agregar objetivo</Button></div>
          </div>
        </Card>
      )}
    </div>
  );
}

/* ───────────── Memoria ───────────── */

const KINDS = [{ value: "regla", label: "Regla" }, { value: "preferencia", label: "Preferencia" }, { value: "hecho", label: "Hecho" }, { value: "aprendizaje", label: "Aprendizaje" }];

function MemoryRow({ m, onDone }: { m: MemoryItem; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [edit, setEdit] = useState<string | null>(null);
  const act = async (f: () => Promise<unknown>, ok: string) => {
    try { await f(); toast("success", ok); onDone(); } catch (e) { toast("danger", errorMessage(e)); }
  };
  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={m.status === "propuesta" ? "warning" : m.expired ? "neutral" : "success"}>{m.status === "propuesta" ? "Propuesta" : m.expired ? "Vencida" : KINDS.find((k) => k.value === m.kind)?.label ?? m.kind}</Badge>
        {m.topic && <span className="text-xs text-muted">{m.topic}</span>}
        <span className="ml-auto text-xs text-muted">{SOURCE_LABEL[m.source] ?? m.source} · {m.author} · desde {m.valid_from.split("-").reverse().join("-")}{m.valid_until ? ` hasta ${m.valid_until.split("-").reverse().join("-")}` : ""}</span>
      </div>
      {edit === null ? <p className="mt-2 text-sm text-ink">{m.text}</p> : <TextArea className="mt-2" aria-label="Texto corregido" rows={2} value={edit} onChange={(e) => setEdit(e.target.value)} />}
      <div data-agent-human className="mt-2 flex flex-wrap gap-2">
        {m.status === "propuesta" && <>
          <Button size="sm" icon={Check} onClick={() => void act(() => backend.memoryResolve(m.uid, true), "Aceptado: desde ahora rige.")}>Aceptar</Button>
          <Button size="sm" variant="secondary" icon={X} onClick={() => void act(() => backend.memoryResolve(m.uid, false), "Descartado.")}>Descartar</Button>
        </>}
        {m.status === "vigente" && (edit === null
          ? <>
            <Button size="sm" variant="ghost" onClick={() => setEdit(m.text)}>Corregir</Button>
            <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void act(() => backend.memoryRetire(m.uid), "Retirado: ya no llega a los agentes.")}>Retirar</Button>
          </>
          : <>
            <Button size="sm" onClick={() => void act(async () => { await backend.memoryCorrect(m.uid, { kind: m.kind, topic: m.topic, text: edit, valid_until: m.valid_until }); setEdit(null); }, "Corregido: lo anterior quedó retirado.")}>Guardar corrección</Button>
            <Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button>
          </>)}
      </div>
    </li>
  );
}

function Memory() {
  const backend = useBackend();
  const toast = useToast();
  const [list, setList] = useState<MemoryItem[] | null>(null);
  const [kind, setKind] = useState("regla");
  const [topic, setTopic] = useState("");
  const [text, setText] = useState("");
  const [until, setUntil] = useState("");
  const load = useCallback(async () => { try { setList(await backend.memoryList()); } catch (e) { toast("danger", errorMessage(e)); setList([]); } }, [backend, toast]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    try {
      await backend.memoryAdd({ kind, topic, text, valid_until: until || null });
      toast("success", "Anotado: desde ahora los agentes lo tienen en cuenta.");
      setText(""); setUntil("");
      void load();
    } catch (e) { toast("danger", errorMessage(e)); }
  };
  if (!list) return <Spinner />;
  const proposed = list.filter((m) => m.status === "propuesta");
  const live = list.filter((m) => m.status === "vigente");
  return (
    <div className="flex flex-col gap-6">
      {proposed.length > 0 && (
        <Card title="Lo que los agentes proponen recordar" subtitle="No rige hasta que lo aceptes.">
          <ul className="flex flex-col gap-2">{proposed.map((m) => <MemoryRow key={m.uid} m={m} onDone={() => void load()} />)}</ul>
        </Card>
      )}
      <Card title="Lo que NÚCLEO recuerda de este negocio" subtitle="Reglas, preferencias y hechos que los agentes usan al trabajar. Cada uno dice de dónde salió y hasta cuándo vale.">
        {live.length === 0
          ? <EmptyState icon={BookOpen} title="La memoria está vacía">Anota aquí cómo trabaja tu negocio: «los correos salen solo en horario hábil», «a este cliente se le factura a 30 días».</EmptyState>
          : <ul className="flex flex-col gap-2">{live.map((m) => <MemoryRow key={m.uid} m={m} onDone={() => void load()} />)}</ul>}
      </Card>
      <Card title="Anotar algo">
        <div data-agent-human className="grid gap-3 sm:grid-cols-3">
          <Select label="Qué es" value={kind} onChange={(e) => setKind(e.target.value)} options={KINDS} />
          <Field label="Tema" optional value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="correo, envíos, cobranza…" />
          <Field label="Vale hasta" optional type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          <TextArea className="sm:col-span-3" label="Una idea por recuerdo" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Los pedidos con verificación de puntos no se despachan hasta verificar." />
          <div><Button icon={Plus} disabled={text.trim().length < 8} onClick={() => void add()}>Anotar</Button></div>
        </div>
      </Card>
    </div>
  );
}

/* ───────────── Ajustes: cuándo pregunta y en qué horario envía ───────────── */

function Settings2({ policy, reload }: { policy: AgentPolicy; reload: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [profile, setProfile] = useState(policy.profile);
  const [ask, setAsk] = useState<Record<string, boolean>>(policy.ask);
  const [hours, setHours] = useState<OutHours>(policy.hours);
  const [tpl, setTpl] = useState<MailTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void backend.followupTemplate().then(setTpl).catch(() => setTpl(null)); }, [backend]);
  const preset = PROFILES.find((p) => p.value === profile);
  const shown = preset?.ask ?? ask;
  const save = async () => {
    setBusy(true);
    try { await backend.agentsPolicySet({ profile, ask: shown, hours }); toast("success", "Guardado."); reload(); }
    catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const saveTpl = async () => {
    if (!tpl) return;
    try { setTpl(await backend.followupTemplateSave(tpl)); toast("success", "Plantilla guardada."); } catch (e) { toast("danger", errorMessage(e)); }
  };
  const editable = can("config.editar");
  return (
    <div className="flex flex-col gap-6">
      {policy.inherited && (
        <Notice tone="info" title="NÚCLEO conservó cómo trabajabas con Claude">
          Antes de esta versión Claude enviaba correos y mensajes sin un aviso de NÚCLEO por cada uno, y así sigue para no cambiarte la rutina. Si prefieres que NÚCLEO te pregunte antes de cada envío, elige «Prudente» y guarda.
        </Notice>
      )}
      <Card title="Cuándo te pide permiso" subtitle="Vale para Claude, para el asistente y para los especialistas. Enviar documentos al SII se aprueba siempre, elijas lo que elijas.">
        <fieldset disabled={!editable} data-agent-human className="flex flex-col gap-4">
          <Segmented label="Perfil" value={profile} onChange={setProfile} options={PROFILES.map((p) => ({ value: p.value, label: p.label }))} />
          <p className="text-sm text-muted">{preset?.hint ?? "Tú eliges qué se pregunta."}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["correo", "whatsapp", "cobranza", "compra"] as const).map((k) => (
              <Checkbox key={k} label={`Preguntar antes de ${ASK_LABEL[k] ?? k}`} checked={shown[k] ?? true}
                onChange={(v) => { setProfile("personalizado"); setAsk({ ...shown, [k]: v }); }} />
            ))}
          </div>
        </fieldset>
      </Card>
      <Card title="Horario en que los agentes envían" subtitle="Fuera de este horario, un correo del agente queda programado para la próxima apertura y un WhatsApp espera. Lo que envías tú con tu mano no se toca.">
        <fieldset disabled={!editable} data-agent-human className="flex flex-col gap-3">
          <Checkbox label="Los agentes envían solo dentro de este horario" checked={hours.enabled} onChange={(v) => setHours({ ...hours, enabled: v })} />
          <div className="flex flex-wrap items-end gap-3">
            <Field className="w-36" label="Desde" type="time" value={hours.from} onChange={(e) => setHours({ ...hours, from: e.target.value })} />
            <Field className="w-36" label="Hasta" type="time" value={hours.to} onChange={(e) => setHours({ ...hours, to: e.target.value })} />
            <Checkbox label="Solo de lunes a viernes" checked={hours.weekdays_only} onChange={(v) => setHours({ ...hours, weekdays_only: v })} />
          </div>
          {editable && <div><Button disabled={busy} onClick={() => void save()}>Guardar permisos y horario</Button></div>}
        </fieldset>
      </Card>
      {tpl && (
        <Card title="Correo de seguimiento de cotizaciones" subtitle="Lo que escribe el especialista comercial. Datos que se reemplazan: {cliente}, {numero}, {fecha}, {total}, {vigencia}, {empresa}.">
          <fieldset disabled={!editable} data-agent-human className="flex flex-col gap-3">
            <Field label="Asunto" value={tpl.subject} onChange={(e) => setTpl({ ...tpl, subject: e.target.value })} />
            <TextArea label="Texto" rows={7} value={tpl.body} onChange={(e) => setTpl({ ...tpl, body: e.target.value })} />
            {editable && <div><Button variant="secondary" onClick={() => void saveTpl()}>Guardar plantilla</Button></div>}
          </fieldset>
        </Card>
      )}
    </div>
  );
}

/* ───────────── Pantalla ───────────── */

export function Agentes({ route }: { route: Route }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [o, setO] = useState<AgentsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const raw = route.query.get("tab") ?? "control";
  const tab: Tab = (TABS as string[]).includes(raw) ? (raw as Tab) : "control";
  const load = useCallback(async () => {
    try { setO(await backend.agentsOverview()); setError(null); } catch (e) { setError(errorMessage(e)); }
  }, [backend]);
  useEffect(() => { void load(); }, [load]);
  // Lo que el Director hace solo aparece sin tener que recargar.
  useEffect(() => {
    const again = () => void load();
    const t = window.setInterval(again, 60_000);
    window.addEventListener("nucleo:datos", again);
    return () => { window.clearInterval(t); window.removeEventListener("nucleo:datos", again); };
  }, [load]);

  if (error) return <Notice tone="danger" title="No se pudo abrir el centro de control">{error}</Notice>;
  if (!o) return <Spinner />;
  const pause = async (paused: boolean) => {
    setBusy(true);
    try { await backend.agentsPause(paused); toast(paused ? "warning" : "success", paused ? "Agentes en pausa: nadie actúa hasta que los reanudes." : "Agentes reanudados."); void load(); }
    catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const tick = async () => {
    setBusy(true);
    try {
      const r = await backend.agentsTick();
      toast("info", r.paused ? "Los agentes están en pausa." : r.missions.length ? `El Director empezó ${r.missions.length} misión(es).` : r.events.length ? `Encontró ${r.events.length} cosa(s) que piden atención.` : "Revisado: nada nuevo.");
      void load();
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="anim-in flex flex-col gap-6">
      <PageHeader title="Agentes" subtitle="Lo que los agentes de NÚCLEO hacen por tu negocio, y lo que esperan que decidas tú."
        actions={<>
          <Button variant="ghost" icon={RefreshCw} disabled={busy} onClick={() => void tick()}>Revisar ahora</Button>
          {can("config.editar") && (o.policy.paused
            ? <span data-agent-human><Button icon={CirclePlay} disabled={busy} onClick={() => void pause(false)}>Reanudar</Button></span>
            : <Button variant="danger" icon={CirclePause} disabled={busy} onClick={() => void pause(true)}>Pausar todo</Button>)}
        </>} />
      {o.policy.paused && <Notice tone="warning" title="Los agentes están en pausa">Ningún agente actúa y ninguna misión avanza. Lo que ya estaba aprobado espera. Se reanuda con el botón de arriba.</Notice>}
      {!o.policy.paused && o.hours_wait && o.policy.hours.enabled && <Notice tone="info" title="Fuera del horario de envío">Los agentes vuelven a enviar correos y mensajes el {o.hours_wait.slice(8, 10)}-{o.hours_wait.slice(5, 7)} a las {o.hours_wait.slice(11)}. Mientras tanto, lo que preparen queda esperando.</Notice>}
      <Tabs value={tab} onChange={(t) => navigate(t === "control" ? "/agentes" : `/agentes?tab=${t}`)}
        tabs={[
          { value: "control", label: "Centro de control", count: o.pending.length + o.unknown_effects.length || undefined },
          { value: "especialistas", label: "Especialistas" },
          { value: "objetivos", label: "Objetivos" },
          { value: "memoria", label: "Memoria", count: o.memory_proposed || undefined },
          { value: "ajustes", label: "Permisos y horario" },
        ]} />
      {tab === "control" && <Control o={o} reload={() => void load()} />}
      {tab === "especialistas" && (
        <div className="flex flex-col gap-4">
          <Notice tone="info" title="Cómo crece la autonomía">Cada especialista parte proponiendo (en sombra), después trabaja con tu aprobación y, cuando ya confías en él, hace solo lo rutinario. Lo que no se deshace —como enviar al SII— siempre lo apruebas tú.</Notice>
          <FullShift onDone={() => void load()} />
          <QualityTest />
          <ul className="grid gap-3 lg:grid-cols-2">{o.agents.map((a) => <AgentCard key={`${a.id}-${a.enabled}-${a.autonomy}-${a.budget_cents}-${a.hours}`} a={a} onDone={() => void load()} />)}</ul>
        </div>
      )}
      {tab === "objetivos" && <Goals o={o} reload={() => void load()} />}
      {tab === "memoria" && <Memory />}
      {tab === "ajustes" && <Settings2 key={`${o.policy.updated_at ?? ""}`} policy={o.policy} reload={() => void load()} />}
      <p className="text-xs text-muted"><Settings size={12} className="mr-1 inline" aria-hidden />El acceso de Claude, lo que se le delega y el asistente se configuran en <button type="button" className="underline hover:text-ink" onClick={() => navigate("/config/asistente")}>Configuración → Asistente</button>.</p>
    </div>
  );
}
