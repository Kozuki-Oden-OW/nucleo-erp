// Clientes nuevos (D-AGENTE-15): a quién conviene escribirle entre los conocidos, los posibles clientes
// y a quién buscar. Lo calcula NÚCLEO; el asistente prepara los correos y la persona los aprueba.
import { useCallback, useEffect, useState } from "react";
import { Ban, Check, MessageSquareReply, Plus, Save, Search, Sparkles, Trash2, UserPlus } from "lucide-react";
import { errorMessage, useBackend, type GrowthSettings, type Opportunity, type Prospect, type ProspectBoard, type ProspectStatus } from "../../data";
import { formatDate, formatMoney } from "../../lib/format";
import { navigate, type Route } from "../../lib/router";
import { useSession } from "../../lib/session";
import { sendToAssistant, useAssistant } from "../../assistant/store";
import { Badge, Button, Checkbox, EmptyState, Field, Notice, PageHeader, Segmented, Spinner, Tabs, TextArea } from "../../ui/kit";
import { Drawer, useToast } from "../../ui/overlay";

const KIND: Record<Opportunity["kind"], { label: string; tone: "accent" | "warning" | "info" }> = {
  cotizacion: { label: "Cotización sin respuesta", tone: "accent" }, dejo_de_comprar: { label: "Dejó de comprar", tone: "warning" }, aniversario: { label: "Hace un año que compró", tone: "info" },
};
const STATUS: Record<ProspectStatus, { label: string; tone: "neutral" | "accent" | "success" | "warning" | "info" | "danger" }> = {
  nuevo: { label: "Sin contactar", tone: "neutral" }, contactado: { label: "Contactado", tone: "info" }, respondio: { label: "Respondió", tone: "accent" }, cotizado: { label: "Cotizado", tone: "warning" },
  cliente: { label: "Ya es cliente", tone: "success" }, descartado: { label: "Descartado", tone: "neutral" }, no_contactar: { label: "No escribirle", tone: "danger" },
};

function useAsk() {
  const backend = useBackend();
  const { session } = useSession();
  const a = useAssistant();
  const ready = !!a.status?.configured && (!a.busy || !!a.shift);
  const ask = (t: string) => { navigate("/asistente"); void sendToAssistant(backend, { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" }, t); };
  return { ready, configured: !!a.status?.configured, name: a.status?.persona.name ?? "el asistente", ask };
}

function Opportunities() {
  const backend = useBackend();
  const { ready, configured, name, ask } = useAsk();
  const [all, setAll] = useState(false);
  const [rows, setRows] = useState<Opportunity[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let on = true; backend.opportunities(all).then((r) => on && setRows(r)).catch((e) => on && setErr(errorMessage(e))); return () => { on = false; }; }, [backend, all]);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!rows) return <Spinner label="Buscando oportunidades…" />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">Clientes que ya conoces y a quienes conviene escribirles. No aparecen los que recibieron un correo tuyo hace poco ni los que compran por Mercado Público.</p>
        <Checkbox label="Mostrar todos" checked={all} onChange={setAll} />
        {configured && rows.length > 0 && <Button icon={Sparkles} disabled={!ready} onClick={() => ask("Revisa las oportunidades con clientes conocidos y prepárame los cinco correos que más conviene enviar, uno por cliente. Muéstramelos antes de enviarlos.")}>Preparar los correos con {name}</Button>}
      </div>
      {rows.length === 0 ? <EmptyState icon={Check} title="Nada por ahora">Las cotizaciones están respondidas y nadie dejó de comprar.</EmptyState> : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {rows.slice(0, 60).map((o) => (
            <li key={`${o.kind}-${o.reference}-${o.customer}`} className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="min-w-0 truncate text-left font-medium text-ink hover:underline" onClick={() => o.customer_uid && navigate(`/clientes/${o.customer_uid}`)}>{o.customer}</button>
                <Badge tone={KIND[o.kind].tone}>{KIND[o.kind].label}</Badge>
                {o.public_buying && <Badge>Mercado Público</Badge>}
                <span className="num ml-auto text-sm font-semibold text-ink">{formatMoney(o.amount_minor)}</span>
              </div>
              <p className="text-[13px] text-muted first-letter:uppercase">{o.why}{o.reference ? ` · ${o.reference}` : ""}.</p>
              {o.products.length > 0 && <p className="truncate text-[13px] text-ink">{o.products.join(" · ")}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{o.email ?? "Sin correo en su ficha"}{o.phone ? ` · ${o.phone}` : ""}{o.last_contact ? ` · último correo ${formatDate(o.last_contact.slice(0, 10))}` : ""}</span>
                {configured && o.email && !o.public_buying && <Button size="sm" variant="secondary" disabled={!ready} onClick={() => ask(`Prepárame un correo corto para ${o.customer} (${o.email}): ${o.why}${o.reference ? ` (${o.reference})` : ""}. Muéstramelo antes de enviarlo.`)}>Escribirle</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const EMPTY = { name: "", activity: "", place: "", contact_name: "", email: "", phone: "", website: "", source: "", why: "", notes: "" };

function ProspectDrawer({ p, open, onClose, onDone }: { p: Prospect | null; open: boolean; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [f, setF] = useState(EMPTY);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setNote(""); setF(p ? { name: p.name, activity: p.activity, place: p.place, contact_name: p.contact_name, email: p.email, phone: p.phone, website: p.website, source: p.source, why: p.why, notes: p.notes } : EMPTY); }, [p, open]);
  const put = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const run = async (fn: () => Promise<string>) => { setBusy(true); try { toast("success", await fn()); onDone(); onClose(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); } };
  const save = () => run(async () => { const r = await backend.prospectSave({ ...f, ...(p ? { uid: p.uid } : {}) }); return r.customer ? `Ya es tu cliente: ${r.customer}.` : r.existed && !p ? "Ya estaba anotado: completé lo que faltaba." : "Guardado."; });
  const move = (s: ProspectStatus) => run(async () => { await backend.prospectMove(p!.uid, s, note, null); return `${p!.name}: ${STATUS[s].label.toLowerCase()}.`; });
  return (
    <Drawer open={open} onClose={onClose} title={p ? p.name : "Nuevo posible cliente"} footer={<div data-agent-human className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cerrar</Button><Button icon={Save} disabled={busy || f.name.trim().length < 3 || !f.source.trim()} onClick={() => void save()}>Guardar</Button></div>}>
      <div className="flex flex-col gap-4">
        {p && (
          <div data-agent-human className="flex flex-col gap-2 rounded-xl border border-line bg-surface-2 p-3">
            <div className="flex flex-wrap items-center gap-2"><Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>{p.last_contact_at && <span className="text-xs text-muted">último contacto {formatDate(p.last_contact_at.slice(0, 10))} · {p.contacts} {p.contacts === 1 ? "correo" : "correos"}</span>}</div>
            <Field label="Nota de este paso" optional value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qué dijo o qué quedaron" />
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" icon={MessageSquareReply} disabled={busy} onClick={() => void move("respondio")}>Respondió</Button>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void move("cotizado")}>Le cotizamos</Button>
              <Button size="sm" variant="secondary" icon={Check} disabled={busy} onClick={() => void move("cliente")}>Ya es cliente</Button>
              <Button size="sm" variant="ghost" icon={Trash2} disabled={busy} onClick={() => void move("descartado")}>Descartar</Button>
              <Button size="sm" variant="ghost" icon={Ban} disabled={busy} onClick={() => void move("no_contactar")}>No escribirle más</Button>
            </div>
          </div>
        )}
        <Field label="Empresa" value={f.name} onChange={put("name")} disabled={!!p} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Rubro" optional value={f.activity} onChange={put("activity")} />
          <Field label="Lugar" optional value={f.place} onChange={put("place")} />
          <Field label="Contacto" optional value={f.contact_name} onChange={put("contact_name")} />
          <Field label="Correo" optional value={f.email} onChange={put("email")} />
          <Field label="Teléfono" optional value={f.phone} onChange={put("phone")} />
          <Field label="Página web" optional value={f.website} onChange={put("website")} />
        </div>
        <Field label="De dónde salió" value={f.source} onChange={put("source")} hint="La página donde aparece o quién lo recomendó." disabled={!!p} />
        <TextArea label="Por qué le serviría" optional value={f.why} onChange={put("why")} />
        <TextArea label="Notas" optional value={f.notes} onChange={put("notes")} />
      </div>
    </Drawer>
  );
}

function Prospects() {
  const backend = useBackend();
  const { can } = useSession();
  const { ready, configured, name, ask } = useAsk();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"" | "todos">("");
  const [v, setV] = useState<ProspectBoard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [see, setSee] = useState<Prospect | null>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { backend.prospects(view, query, 200).then(setV).catch((e) => setErr(errorMessage(e))); }, [backend, view, query]);
  useEffect(() => { const t = setTimeout(load, 120); return () => clearTimeout(t); }, [load]);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!v) return <Spinner />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field aria-label="Buscar posibles clientes" leading={<Search size={15} />} placeholder="Nombre, rubro o lugar" value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-[16rem] flex-1" />
        <Segmented label="Cuáles" value={view} onChange={setView} options={[{ value: "", label: "Abiertos" }, { value: "todos", label: "Todos" }]} />
        {can("clientes.editar") && <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Anotar uno</Button>}
        {configured && <Button icon={Sparkles} disabled={!ready || !v.settings.target.trim()} title={v.settings.target.trim() ? undefined : "Primero escribe a quién buscar"} onClick={() => ask("Busca posibles clientes nuevos según lo que dice «a quién buscar», anótalos con su página y prepárame un primer correo para los que tengan correo. Muéstramelos antes de enviarlos.")}>Buscar con {name}</Button>}
      </div>
      <p className="text-[13px] text-muted">Hoy pueden salir {v.left_today} primeros contactos más. {v.counts.map(([s, n]) => `${n} ${STATUS[s as ProspectStatus]?.label.toLowerCase() ?? s}`).join(" · ")}</p>
      {v.rows.length === 0 ? <EmptyState icon={UserPlus} title={query ? "Sin coincidencias" : "Todavía no hay posibles clientes"}>{v.settings.target.trim() ? "Pídele al asistente que busque, o anota los que ya conoces." : "Escribe primero a quién buscar, en la pestaña de al lado."}</EmptyState> : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {v.rows.map((p) => (
            <li key={p.uid}>
              <button type="button" onClick={() => setSee(p)} className="flex w-full flex-col gap-0.5 px-4 py-3 text-left hover:bg-surface-2">
                <span className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">{p.name}</span><Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge><span className="text-xs text-muted">{[p.activity, p.place].filter(Boolean).join(" · ")}</span></span>
                <span className="truncate text-[13px] text-muted">{[p.contact_name, p.email || "sin correo", p.phone].filter(Boolean).join(" · ")}{p.why ? ` — ${p.why}` : ""}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ProspectDrawer p={see} open={!!see || adding} onClose={() => { setSee(null); setAdding(false); }} onDone={load} />
    </div>
  );
}

function Rules() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [f, setF] = useState<GrowthSettings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { backend.growthSettings().then(setF).catch((e) => toast("danger", errorMessage(e))); }, [backend, toast]);
  if (!f) return <Spinner />;
  const save = async () => { setBusy(true); try { setF(await backend.growthSettingsSave(f)); toast("success", "Guardado."); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); } };
  return (
    <div data-agent-human className="flex max-w-2xl flex-col gap-4">
      <TextArea label="A quién buscar" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} rows={5} placeholder="Por ejemplo: vacunatorios, farmacias independientes y laboratorios de la Región de Valparaíso que guarden productos refrigerados." hint="Con esto el asistente busca empresas en internet y anota las que calzan. Mientras más concreto, mejores resultados." disabled={!can("config.editar")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Primeros contactos por día" inputMode="numeric" value={String(f.daily_max)} onChange={(e) => setF({ ...f, daily_max: Number(e.target.value.replace(/\D/g, "")) || 0 })} hint="Tope que NÚCLEO no deja pasar. Pocos y buenos: muchos correos iguales terminan en spam." disabled={!can("config.editar")} />
        <Field label="Días antes de volver a escribir" inputMode="numeric" value={String(f.repeat_days)} onChange={(e) => setF({ ...f, repeat_days: Number(e.target.value.replace(/\D/g, "")) || 0 })} disabled={!can("config.editar")} />
      </div>
      <TextArea label="Cómo termina un primer contacto" value={f.optout} onChange={(e) => setF({ ...f, optout: e.target.value })} hint="A quien pide que no le escriban, NÚCLEO no le envía nada más." disabled={!can("config.editar")} />
      {can("config.editar") && <Button icon={Save} className="self-start" disabled={busy} onClick={() => void save()}>Guardar</Button>}
    </div>
  );
}

export function Crecer({ route }: { route: Route }) {
  const tab = (route.query.get("tab") ?? "oportunidades") as "oportunidades" | "posibles" | "buscar";
  return (
    <div className="anim-in flex flex-col gap-5">
      <PageHeader title="Clientes nuevos" subtitle="A quién venderle: los que ya te conocen y los que todavía no." actions={<Button variant="ghost" onClick={() => navigate("/clientes")}>Volver a clientes</Button>} />
      <Tabs value={tab} onChange={(t) => navigate(t === "oportunidades" ? "/clientes/nuevos" : `/clientes/nuevos?tab=${t}`)} tabs={[{ value: "oportunidades", label: "Oportunidades" }, { value: "posibles", label: "Posibles clientes" }, { value: "buscar", label: "A quién buscar" }]} />
      {tab === "oportunidades" && <Opportunities />}
      {tab === "posibles" && <Prospects />}
      {tab === "buscar" && <Rules />}
    </div>
  );
}
