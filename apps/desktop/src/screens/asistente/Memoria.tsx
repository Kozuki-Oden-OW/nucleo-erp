// Asistente → Memoria (D-ASIST-08, D-ASIST-11 y D-ASIST-12): el lugar donde está todo lo que el
// asistente sabe y recuerda. Las reglas y costumbres (línea por línea), los procedimientos que se le
// explicaron, las conversaciones de otros días y las pasadas. Aquí manda la persona: agrega,
// corrige, borra y aprueba.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, MessageSquare, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { errorMessage, useBackend, type AssistantChatHead, type AssistantPass, type AssistantProcedure, type BusinessNotes } from "../../data";
import { navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, EmptyState, Field, IconButton, Notice, PageHeader, Spinner, Tabs, TextArea, cx } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { SECTIONS, joinMemory, splitMemory, type SectionId } from "../../assistant/memory";
import { RECIPES } from "../../assistant/recipes";
import { DEFAULT_PERSONA } from "../../assistant/persona";
import { deleteChat, openChat, refreshAssistant, useAssistant } from "../../assistant/store";
import { PassCard } from "./PassCard";

type Tab = "sabe" | "procedimientos" | "conversaciones" | "pasadas";
const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("es-CL", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };

function Line({ text, editable, onSave, onDelete }: { text: string; editable: boolean; onSave: (t: string) => Promise<boolean>; onDelete: () => void }) {
  const [edit, setEdit] = useState<string | null>(null);
  if (edit !== null) {
    return (
      <li className="flex flex-col gap-2 px-3 py-2">
        <textarea autoFocus aria-label="Corregir la línea" value={edit} rows={2} onChange={(e) => setEdit(e.target.value)} className="w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-accent" />
        <span data-agent-human className="flex gap-1.5"><Button size="sm" icon={Check} disabled={!edit.trim()} onClick={() => void onSave(edit).then((ok) => { if (ok) setEdit(null); })}>Guardar</Button><Button size="sm" variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button></span>
      </li>
    );
  }
  return (
    <li className="group flex items-start gap-2 px-3 py-2 text-[13px] text-ink">
      <span className="min-w-0 flex-1 whitespace-pre-wrap leading-relaxed">{text}</span>
      {editable && (
        <span data-agent-human className="flex shrink-0 gap-0.5 opacity-60 group-hover:opacity-100">
          <IconButton icon={Pencil} label="Corregir" size={15} className="!h-7 !w-7" onClick={() => setEdit(text)} />
          <IconButton icon={Trash2} label="Borrar" size={15} className="!h-7 !w-7" onClick={onDelete} />
        </span>
      )}
    </li>
  );
}

function Known() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [view, setView] = useState<BusinessNotes | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ part: SectionId; text: string } | null>(null);
  const [raw, setRaw] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => backend.assistantNotes().then(setView).catch((e) => setErr(errorMessage(e))), [backend]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener("nucleo:datos", again);
    return () => window.removeEventListener("nucleo:datos", again);
  }, [load]);
  const parts = useMemo(() => splitMemory(view?.text ?? ""), [view]);
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!view) return <Spinner />;
  const run = async (f: () => Promise<BusinessNotes>, ok: string): Promise<boolean> => {
    setBusy(true);
    try { setView(await f()); await refreshAssistant(backend); toast("success", ok); return true; } catch (e) { toast("danger", errorMessage(e)); return false; } finally { setBusy(false); }
  };
  const save = (next: Record<SectionId, string[]>, ok: string) => run(() => backend.assistantNotesSave(joinMemory(next)), ok);
  const used = view.text.length;
  return (
    <div className="flex flex-col gap-4">
      {view.pending.length > 0 && (
        <Card title={`Quiere anotar (${view.pending.length})`} subtitle="Lo descubrió trabajando y te pregunta antes de guardarlo. No rige hasta que digas que sí.">
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {view.pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1 text-ink">{p.text} <span className="text-xs text-faint">· {SECTIONS.find((s) => s.id === p.section)?.label ?? "Cómo trabaja el negocio"} · {p.by}</span></span>
                {editable && <span data-agent-human className="flex gap-1.5"><Button size="sm" icon={Check} disabled={busy} onClick={() => void run(() => backend.assistantNoteResolve(p.id, true), "Anotado: rige desde ahora.")}>Sí, recuérdalo</Button><Button size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => void run(() => backend.assistantNoteResolve(p.id, false), "Descartado.")}>No</Button></span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {SECTIONS.map((s) => (
        <Card key={s.id} title={s.label} subtitle={s.hint} actions={editable ? <span data-agent-human><Button size="sm" variant="secondary" icon={Plus} onClick={() => setAdding({ part: s.id, text: "" })}>Agregar</Button></span> : undefined}>
          {!parts[s.id].length && adding?.part !== s.id && <p className="text-[13px] text-muted">Nada anotado todavía.</p>}
          {(parts[s.id].length > 0 || adding?.part === s.id) && (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {parts[s.id].map((l, i) => (
                <Line key={`${i}-${l}`} text={l} editable={editable && !busy}
                  onSave={(t) => save({ ...parts, [s.id]: parts[s.id].map((x, k) => (k === i ? t : x)) }, "Corregido: rige desde ahora.")}
                  onDelete={() => void save({ ...parts, [s.id]: parts[s.id].filter((_, k) => k !== i) }, "Borrado de la memoria.")} />
              ))}
              {adding?.part === s.id && (
                <li className="flex flex-col gap-2 px-3 py-2">
                  <textarea autoFocus rows={2} aria-label={`Agregar a ${s.label}`} value={adding.text} onChange={(e) => setAdding({ ...adding, text: e.target.value })} placeholder={s.id === "reglas" ? "Por ejemplo: los correos a clientes se envían solo de 8:30 a 18:00." : "Una idea, en una frase"} className="w-full resize-y rounded-lg border border-line-strong bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-accent" />
                  <span data-agent-human className="flex gap-1.5"><Button size="sm" icon={Check} disabled={busy || !adding.text.trim()} onClick={() => void save({ ...parts, [s.id]: [...parts[s.id], adding.text] }, "Anotado: rige desde ahora.").then((ok) => { if (ok) setAdding(null); })}>Guardar</Button><Button size="sm" variant="ghost" onClick={() => setAdding(null)}>Cancelar</Button></span>
                </li>
              )}
            </ul>
          )}
        </Card>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">{used.toLocaleString("es-CL")} de {view.max_chars.toLocaleString("es-CL")} caracteres.{view.updated_by ? ` Último cambio: ${view.updated_by}.` : ""} No anotes claves ni números de cuenta: esto acompaña cada conversación con el modelo.</p>
        {editable && <Button size="sm" variant="ghost" onClick={() => setRaw(view.text)}>Editar todo como texto</Button>}
      </div>
      <Dialog open={raw !== null} onClose={() => setRaw(null)} size="lg" title="Memoria completa">
        {raw !== null && (
          <div className="flex flex-col gap-3">
            <TextArea label="Memoria" rows={18} value={raw} onChange={(e) => setRaw(e.target.value)} hint={`Una frase por línea, bajo su título. ${(view.max_chars - raw.length).toLocaleString("es-CL")} caracteres disponibles.`} />
            <div data-agent-human className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setRaw(null)}>Cancelar</Button><Button disabled={busy || raw.length > view.max_chars} onClick={() => void run(() => backend.assistantNotesSave(raw), "Memoria guardada: rige desde ahora.").then((ok) => { if (ok) setRaw(null); })}>Guardar</Button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Procedures() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [list, setList] = useState<AssistantProcedure[] | null>(null);
  const [edit, setEdit] = useState<{ name: string; title: string; text: string } | null>(null);
  const [see, setSee] = useState<string | null>(null);
  const load = useCallback(() => backend.assistantProcedures().then(setList).catch((e) => toast("danger", errorMessage(e))), [backend, toast]);
  useEffect(() => { void load(); }, [load]);
  if (!list) return <Spinner />;
  const save = async () => { if (!edit) return; try { await backend.assistantProcedureSave(edit.name, edit.title, edit.text); setEdit(null); await load(); toast("success", "Procedimiento guardado: lo sigue desde ahora."); } catch (e) { toast("danger", errorMessage(e)); } };
  const builtin = Object.entries(RECIPES).filter(([n]) => !list.some((p) => p.name === n)).sort((a, b) => a[1].title.localeCompare(b[1].title));
  return (
    <div className="flex flex-col gap-4">
      <Card title="Cómo quieres que haga cada trabajo" subtitle="El paso a paso que le explicaste una vez. Lo lee antes de hacer ese trabajo y manda sobre las recetas de NÚCLEO." actions={editable ? <span data-agent-human><Button size="sm" variant="secondary" icon={Plus} onClick={() => setEdit({ name: "", title: "", text: "" })}>Agregar</Button></span> : undefined}>
        {!list.length ? <p className="text-[13px] text-muted">Todavía no hay. Explícale un trabajo en la conversación, de principio a fin, y lo guarda solo; o escríbelo aquí.</p> : (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {list.map((p) => (
              <li key={p.name} className="flex flex-col gap-2 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className="min-w-0 flex-1 text-left text-[13px] font-medium text-ink hover:text-accent" onClick={() => setSee((v) => (v === p.name ? null : p.name))} aria-expanded={see === p.name}>{p.title} <span className="text-xs font-normal text-muted">· {p.text.split("\n").filter((l) => l.trim()).length} líneas · {when(p.updated_at)} · {p.updated_by}</span></button>
                  {editable && <span data-agent-human className="flex gap-0.5"><IconButton icon={Pencil} label={`Corregir ${p.title}`} size={15} className="!h-7 !w-7" onClick={() => setEdit({ name: p.name, title: p.title, text: p.text })} /><IconButton icon={Trash2} label={`Borrar ${p.title}`} size={15} className="!h-7 !w-7" onClick={() => void backend.assistantProcedureDelete(p.name).then(load).then(() => toast("success", "Procedimiento borrado.")).catch((e) => toast("danger", errorMessage(e)))} /></span>}
                </div>
                {see === p.name && <p className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink">{p.text}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Recetas que ya trae NÚCLEO" subtitle="Las sigue mientras no le digas otra cosa. «Hacerla a mi manera» parte de la receta para que la cambies.">
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {builtin.map(([name, r]) => (
            <li key={name} className="flex flex-col gap-2 px-3 py-2">
              <div className="flex items-center gap-2">
                <button type="button" className="min-w-0 flex-1 text-left text-[13px] text-ink first-letter:uppercase hover:text-accent" onClick={() => setSee((v) => (v === name ? null : name))} aria-expanded={see === name}>{r.title}</button>
                {editable && <Button size="sm" variant="ghost" onClick={() => setEdit({ name, title: r.title.charAt(0).toUpperCase() + r.title.slice(1), text: r.text.replace(/^#[^\n]*\n+/, "").slice(0, 12000) })}>Hacerla a mi manera</Button>}
              </div>
              {see === name && <p className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink">{r.text}</p>}
            </li>
          ))}
        </ul>
      </Card>
      <Dialog open={!!edit} onClose={() => setEdit(null)} size="lg" title={edit?.name ? "Corregir el procedimiento" : "Nuevo procedimiento"}>
        {edit && (
          <div className="flex flex-col gap-3">
            <Field label="Para qué trabajo" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="Por ejemplo: Pasada completa" />
            <TextArea label="Paso a paso" rows={16} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} hint={`Escríbelo como se lo dirías. ${(12000 - edit.text.length).toLocaleString("es-CL")} caracteres disponibles.`} />
            <div data-agent-human className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setEdit(null)}>Cancelar</Button><Button disabled={edit.title.trim().length < 4 || edit.text.trim().length < 40 || edit.text.length > 12000} onClick={() => void save()}>Guardar</Button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function Chats() {
  const backend = useBackend();
  const toast = useToast();
  const a = useAssistant();
  const [q, setQ] = useState("");
  const [list, setList] = useState<AssistantChatHead[] | null>(null);
  const load = useCallback((text: string) => backend.assistantChats(text, 60).then(setList).catch((e) => toast("danger", errorMessage(e))), [backend, toast]);
  useEffect(() => { const t = window.setTimeout(() => void load(q), q ? 250 : 0); return () => window.clearTimeout(t); }, [q, load]);
  const open = async (uid: string) => { try { await openChat(backend, uid); navigate("/asistente"); } catch (e) { toast("danger", errorMessage(e)); } };
  return (
    <Card title="Conversaciones de otros días" subtitle="El asistente recuerda lo último y busca aquí lo demás. Son tuyas: otro usuario no las ve. Se guardan 180 días en este computador.">
      <div className="flex flex-col gap-3">
        <Field label="Buscar" value={q} onChange={(e) => setQ(e.target.value)} leading={<Search size={15} aria-hidden />} placeholder="Un cliente, un pedido, un tema…" />
        {!list ? <Spinner /> : !list.length ? <p className="text-[13px] text-muted">{q ? "Ninguna conversación habla de eso." : "Todavía no hay conversaciones guardadas."}</p> : (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {list.map((c) => (
              <li key={c.uid} className="flex items-start gap-2 px-3 py-2.5">
                <MessageSquare size={15} aria-hidden className="mt-0.5 shrink-0 text-muted" />
                <button type="button" disabled={a.busy} onClick={() => void open(c.uid)} className="min-w-0 flex-1 text-left disabled:opacity-60">
                  <span className="block truncate text-[13px] font-medium text-ink">{c.title} {a.chat === c.uid && <Badge tone="accent">abierta</Badge>}</span>
                  <span className="block truncate text-xs text-muted">{when(c.last_at)} · {c.turns} {c.turns === 1 ? "pedido" : "pedidos"} · {c.preview}</span>
                </button>
                <span data-agent-human><IconButton icon={Trash2} label={`Borrar «${c.title}»`} size={15} className="!h-7 !w-7" onClick={() => void deleteChat(backend, c.uid).then(() => load(q)).catch((e) => toast("danger", errorMessage(e)))} /></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Passes() {
  const backend = useBackend();
  const { session } = useSession();
  const a = useAssistant();
  const [list, setList] = useState<AssistantPass[] | null>(null);
  const [see, setSee] = useState<string | null>(null);
  useEffect(() => { backend.assistantPasses(30).then((l) => { setList(l); setSee((v) => v ?? l[0]?.uid ?? null); }).catch(() => setList([])); }, [backend, a.pass]);
  if (!list) return <Spinner />;
  const who = { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" };
  return (
    <Card title="Pasadas" subtitle="Lo que revisó cada vez y lo que quedó esperando.">
      {!list.length ? <EmptyState title="Todavía no hay pasadas">Pídele «haz la pasada completa» en la conversación.</EmptyState> : (
        <ul className="flex flex-col gap-2">
          {list.map((p) => {
            const live = a.pass?.uid === p.uid ? a.pass : p;
            const open = live.proposals.filter((x) => x.state === "propuesta").length;
            return (
              <li key={p.uid} className="rounded-lg border border-line">
                <button type="button" onClick={() => setSee((v) => (v === p.uid ? null : p.uid))} aria-expanded={see === p.uid} className="flex w-full flex-wrap items-center gap-2 px-3 py-2.5 text-left text-[13px] text-ink hover:bg-surface-2">
                  <span className="font-medium">{when(p.started_at)}</span>
                  <Badge tone={live.status === "lista" ? "success" : "warning"}>{live.status === "lista" ? "terminada" : live.status === "en_curso" && a.passRunning ? "en curso" : "a medias"}</Badge>
                  {open > 0 && <span className="text-xs text-muted">{open} esperando tu sí</span>}
                </button>
                {/* Las de otros días se leen; decidir se decide en la última, que es la que está al día. */}
                {see === p.uid && (a.pass?.uid === p.uid ? <div className="p-2"><PassCard pass={live} running={a.passRunning} busy={a.busy} doing={a.doing} usdClp={a.status?.usd_clp ?? 0} who={who} /></div>
                  : <p className="whitespace-pre-wrap border-t border-line px-3 py-2.5 text-[13px] leading-relaxed text-ink">{[p.report || "No alcanzó a terminar.", ...(p.proposals.length ? ["", "PROPUESTAS", ...p.proposals.map((x) => `${x.id}. ${x.title} · ${x.state}`)] : [])].join("\n")}</p>)}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function Memoria({ tab }: { tab?: string }) {
  const a = useAssistant();
  const persona = a.status?.persona ?? DEFAULT_PERSONA;
  const at: Tab = tab === "procedimientos" || tab === "conversaciones" || tab === "pasadas" ? tab : "sabe";
  return (
    <div className="anim-in flex flex-col gap-4">
      <PageHeader title={`Memoria de ${persona.name}`} subtitle="Todo lo que sabe de tu negocio y lo que recuerda de otros días. Lo aplica en cada conversación."
        actions={<Button variant="ghost" icon={ArrowLeft} onClick={() => navigate("/asistente")}>Volver a la conversación</Button>} />
      <Tabs<Tab> value={at} onChange={(v) => navigate(v === "sabe" ? "/asistente/memoria" : `/asistente/memoria/${v}`)} tabs={[
        { value: "sabe", label: "Reglas y costumbres", ...(a.status?.notes_pending ? { count: a.status.notes_pending } : {}) },
        { value: "procedimientos", label: "Cómo hacer cada trabajo" },
        { value: "conversaciones", label: "Conversaciones" },
        { value: "pasadas", label: "Pasadas" },
      ]} />
      <div className={cx("max-w-4xl")}>
        {at === "sabe" ? <Known /> : at === "procedimientos" ? <Procedures /> : at === "conversaciones" ? <Chats /> : <Passes />}
      </div>
    </div>
  );
}
