// Respuestas automáticas (D-AG-26): lo que espera a la persona, lo que salió solo, lo que puede decir y
// cómo se enciende. Lo que se contesta solo lo decide ella; aquí mismo corrige, y de eso aprende.
import { useCallback, useEffect, useState } from "react";
import { BookOpenCheck, Check, FlaskConical, GraduationCap, Mail, MessageCircle, Paperclip, Pencil, Play, Plus, Save, Send, Sparkles, Square, Trash2, X } from "lucide-react";
import { errorMessage, useBackend, type AutoReply, type AutoReplyBoard, type AutoReplySettings, type DocFolderView, type LibraryItem } from "../../data";
import { isOfficeMode } from "../../data/tauri";
import { formatDateTime, formatMoney } from "../../lib/format";
import { navigate, type Route } from "../../lib/router";
import { useSession } from "../../lib/session";
import { distill, learnFromMail, learnFromWhatsApp } from "../../assistant/aprender";
import type { Rehearsal } from "../../assistant/auto";
import { autoStatus, rehearseNow, runExclusive, sendToAssistant, sendWaiting, stopAssistant, tickAuto, useAssistant } from "../../assistant/store";
import { Badge, Button, Card, Checkbox, EmptyState, Field, Notice, PageHeader, Segmented, Select, Spinner, Tabs, TextArea } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

const TOPIC: Record<string, string> = { consulta: "Consulta", cotizacion: "Cotización", documento: "Documento", estado: "Dónde va su pedido", pedido: "Pedido", pago: "Pago", soporte: "Soporte", reclamo: "Reclamo", proveedor: "Proveedor", publico: "Mercado Público", cierre: "Agradece", spam: "Publicidad", otro: "Otro" };
type Tab = "espera" | "enviadas" | "decir" | "ensayo" | "ajustes";

const callOf = (r: AutoReply): { tool: string; args: Record<string, unknown> } | null => { try { const c = JSON.parse(r.call) as { tool?: string; args?: Record<string, unknown> }; return c.tool && c.args ? { tool: c.tool, args: c.args } : null; } catch { return null; } };
const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 44);

function Who({ r }: { r: AutoReply }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {r.channel === "correo" ? <Mail size={15} className="text-muted" aria-label="Correo" /> : <MessageCircle size={15} className="text-muted" aria-label="WhatsApp" />}
      <span className="font-medium text-ink">{r.contact_name || r.contact}</span>
      {r.contact_name && r.contact_name.toLowerCase() !== r.contact.toLowerCase() && <span className="min-w-0 truncate text-[13px] text-muted">{r.contact}</span>}
      <Badge>{TOPIC[r.topic] ?? r.topic}</Badge>
      <span className="ml-auto text-xs text-muted">{formatDateTime(r.received_at || r.created_at)}</span>
    </div>
  );
}
function Asked({ r }: { r: Pick<AutoReply, "subject" | "question"> }) {
  const [all, setAll] = useState(false);
  const long = r.question.length > 420;
  return (
    <div className="rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink">
      {r.subject && <p className="font-medium">{r.subject}</p>}
      <p className="whitespace-pre-line [overflow-wrap:anywhere]">{long && !all ? `${r.question.slice(0, 400)}…` : r.question}</p>
      {long && <button type="button" className="mt-1 text-xs font-medium text-accent hover:underline" onClick={() => setAll(!all)}>{all ? "Ver menos" : "Ver completo"}</button>}
    </div>
  );
}
const Files = ({ files }: { files: string }) => (files ? <p className="flex items-center gap-1.5 text-[13px] text-muted"><Paperclip size={13} aria-hidden />{files}</p> : null);

function Waiting({ r, onDone }: { r: AutoReply; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { session } = useSession();
  const [text, setText] = useState(r.answer);
  const [busy, setBusy] = useState(false);
  const [keep, setKeep] = useState(false);
  const [when, setWhen] = useState("");
  const call = callOf(r);
  const run = async (fn: () => Promise<string>) => { setBusy(true); try { toast("success", await fn()); onDone(); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); } };
  const send = () => run(async () => {
    const said = await sendWaiting(backend, r.uid, call!, text.trim());
    if (keep && slug(when).length > 1) await backend.librarySave({ kind: "respuesta", name: slug(when), about: when.trim(), body: { texto: text.trim(), canal: "ambos" }, updated_at: "", updated_by: "" });
    // Fuera del horario de envío no sale de madrugada: queda para la apertura.
    return `${/PROGRAMADO/.test(said) ? "Queda programado: sale al abrir el horario de envío." : "Enviado."}${keep ? " La próxima vez lo contesta solo." : ""}`;
  });
  const ask = () => { navigate("/asistente"); void sendToAssistant(backend, { company: session.company.name, user: session.user?.display_name || session.user?.username || "el dueño" }, `Ayúdame a contestar el ${r.channel === "correo" ? "correo" : "WhatsApp"} de ${r.contact_name || r.contact}${r.contact_name ? ` (${r.contact})` : ""}${r.subject ? `, asunto «${r.subject}»` : ""}. Busca lo que falta y muéstrame la respuesta antes de enviarla.`); };
  return (
    <li data-agent-human className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <Who r={r} />
      <Asked r={r} />
      <Notice tone={r.state === "fallo" ? "danger" : "info"}>{r.why || "Quedó para ti."}</Notice>
      <TextArea aria-label={`Respuesta a ${r.contact_name || r.contact}`} value={text} onChange={(e) => setText(e.target.value)} rows={text ? Math.min(12, Math.max(4, text.split("\n").length + 1)) : 3} placeholder="Escribe la respuesta" />
      <Files files={r.files} />
      <Checkbox label="Contestar así la próxima vez que pregunten lo mismo" checked={keep} onChange={setKeep} />
      {keep && <Field label="Cuándo se usa" value={when} onChange={(e) => setWhen(e.target.value)} placeholder="Por ejemplo: preguntan cuándo llega el RC-51H" hint="El texto queda guardado tal como lo dejaste arriba: que sirva para cualquier cliente." />}
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={Send} disabled={busy || !call || text.trim().length < 2 || (keep && slug(when).length < 2)} title={call ? undefined : "Contéstalo desde tu correo o WhatsApp"} onClick={() => void send()}>Enviar</Button>
        <Button variant="secondary" icon={Sparkles} disabled={busy} onClick={ask}>Que lo busque el asistente</Button>
        <Button variant="ghost" icon={X} disabled={busy} onClick={() => void run(async () => { await backend.autoReplyResolve(r.uid, false, ""); return "Descartado."; })}>No contestar</Button>
      </div>
    </li>
  );
}

function Sent({ r, usd, onDone }: { r: AutoReply; usd: number; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [fixing, setFixing] = useState(false);
  const [text, setText] = useState(r.fixed || r.answer);
  const judge = async (good: boolean) => { try { await backend.autoReplyJudge(r.uid, good, good || text.trim() === r.answer.trim() ? "" : text); toast("success", good ? "Anotado." : "Anotado: desde ahora sigue tu versión."); setFixing(false); onDone(); } catch (e) { toast("danger", errorMessage(e)); } };
  return (
    <li data-agent-human className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <Who r={r} />
      <Asked r={r} />
      {r.answer && <p className="whitespace-pre-line text-sm text-ink [overflow-wrap:anywhere]">{r.answer}</p>}
      <Files files={r.files} />
      {r.why && <p className="text-[13px] text-muted">{r.why}</p>}
      {fixing && <TextArea label="Cómo debió responder" value={text} onChange={(e) => setText(e.target.value)} rows={5} />}
      <div className="flex flex-wrap items-center gap-2">
        {r.state === "enviada" && (r.decided_by ? <Badge>La enviaste tú</Badge> : r.verdict === "bien" ? <Badge tone="success" icon={Check}>Estuvo bien</Badge> : r.verdict === "mal" ? <Badge tone="danger">Se equivocó</Badge> : fixing ? <>
          <Button size="sm" icon={Save} onClick={() => void judge(false)}>Guardar corrección</Button><Button size="sm" variant="ghost" onClick={() => setFixing(false)}>Volver</Button>
        </> : <>
          <Button size="sm" variant="secondary" icon={Check} onClick={() => void judge(true)}>Estuvo bien</Button><Button size="sm" variant="ghost" icon={Pencil} onClick={() => setFixing(true)}>Se equivocó</Button>
        </>)}
        <span className="ml-auto text-xs text-muted">{r.engine}{r.cost_nano ? ` · ${formatMoney(Math.max(1, Math.round((r.cost_nano / 1e9) * usd)))}` : ""}</span>
      </div>
    </li>
  );
}

/* ───────── Lo que puede decir ───────── */

function CanSay() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [list, setList] = useState<LibraryItem[] | null>(null);
  const [edit, setEdit] = useState<{ name: string; about: string; text: string } | null>(null);
  const load = useCallback(() => { backend.libraryList("respuesta").then(setList).catch((e) => toast("danger", errorMessage(e))); }, [backend, toast]);
  useEffect(load, [load]);
  if (!list) return <Spinner />;
  const run = async (fn: () => Promise<LibraryItem[]>, ok: string) => { try { setList(await fn()); toast("success", ok); setEdit(null); } catch (e) { toast("danger", errorMessage(e)); } };
  const save = () => run(() => backend.librarySave({ kind: "respuesta", name: edit!.name || slug(edit!.about), about: edit!.about.trim(), body: { ...(list.find((x) => x.name === edit!.name)?.body ?? { canal: "ambos" }), texto: edit!.text.trim() }, updated_at: "", updated_by: "" }), "Guardado.");
  const wait = list.filter((x) => x.body.aprobado !== true), ok = list.filter((x) => x.body.aprobado === true);
  const row = (x: LibraryItem, approved: boolean) => (
    <li key={x.name} className="flex flex-col gap-1.5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">{x.about || x.name}</span>{!approved && <Badge tone="warning">Por aprobar</Badge>}</div>
      <p className="whitespace-pre-line text-[13px] text-muted">{String(x.body.texto ?? "")}</p>
      {can("config.editar") && <div className="flex flex-wrap gap-1.5">
        {!approved && <Button size="sm" icon={Check} onClick={() => void run(() => backend.libraryApproveReply(x.name, true), "Aprobada: ya la puede usar.")}>Aprobar</Button>}
        <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEdit({ name: x.name, about: x.about, text: String(x.body.texto ?? "") })}>Corregir</Button>
        <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void run(() => backend.libraryDelete("respuesta", x.name), "Borrada.")}>Borrar</Button>
      </div>}
    </li>
  );
  return (
    <div data-agent-human className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">Lo que siempre respondes igual: horario, retiro, despacho, garantía, qué incluye cada producto. Con esto contesta sin preguntarte. Precios y stock los saca de NÚCLEO, no hace falta anotarlos.</p>
        {can("config.editar") && <Button variant="secondary" icon={Plus} onClick={() => setEdit({ name: "", about: "", text: "" })}>Agregar</Button>}
      </div>
      {edit && (
        <Card title={edit.name ? "Corregir" : "Nueva respuesta"}>
          <div className="flex flex-col gap-3">
            <Field label="Cuándo se usa" value={edit.about} onChange={(e) => setEdit({ ...edit, about: e.target.value })} placeholder="Preguntan dónde y a qué hora se retira" />
            <TextArea label="Qué se responde" value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} rows={4} />
            <div className="flex gap-2"><Button icon={Save} disabled={edit.text.trim().length < 5 || slug(edit.about).length < 2} onClick={() => void save()}>Guardar</Button><Button variant="ghost" onClick={() => setEdit(null)}>Cancelar</Button></div>
          </div>
        </Card>
      )}
      {!list.length && !edit && <EmptyState icon={BookOpenCheck} title="Todavía no hay nada anotado">En «Ajustes y aprendizaje», pulsa «Aprender de lo que ya respondí» y lo saca de tus correos y WhatsApp.</EmptyState>}
      {wait.length > 0 && <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{wait.map((x) => row(x, false))}</ul>}
      {ok.length > 0 && <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">{ok.map((x) => row(x, true))}</ul>}
    </div>
  );
}

/* ───────── Ensayo ───────── */

function Trial({ settings }: { settings: AutoReplySettings }) {
  const backend = useBackend();
  const a = useAssistant();
  const [rows, setRows] = useState<Rehearsal[]>([]);
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const start = async () => {
    setRows([]); setMsg(null); setOn(true);
    try { const n = await rehearseNow(backend, settings, 8, (r) => setRows((l) => [...l, r])); if (!n) setMsg("No encontré correos de clientes ya contestados en los últimos 30 días."); }
    catch (e) { setMsg(errorMessage(e)); } finally { setOn(false); }
  };
  const good = rows.filter((r) => r.out.state === "enviada").length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">Toma tus últimos correos ya contestados y muestra qué habría respondido, al lado de lo que respondiste tú. No envía nada ni crea cotizaciones.</p>
        {on ? <Button variant="secondary" icon={Square} onClick={stopAssistant}>Detener</Button> : <Button icon={FlaskConical} disabled={!a.status?.configured && a.busy} onClick={() => void start()}>Ensayar con 8 correos</Button>}
      </div>
      {on && <Spinner label={a.doing ? `${a.doing.charAt(0).toUpperCase()}${a.doing.slice(1)}…` : "Ensayando…"} />}
      {msg && <Notice tone="info">{msg}</Notice>}
      {rows.length > 0 && <p className="text-sm text-ink">{good} de {rows.length} habrían salido solas; las demás te esperarían con el borrador.</p>}
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.m.reference} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-ink">{r.m.name || r.m.contact}</span><Badge>{TOPIC[r.out.topic] ?? r.out.topic}</Badge><Badge tone={r.out.state === "enviada" ? "success" : "warning"}>{r.out.state === "enviada" ? "Saldría sola" : r.out.state === "omitida" ? "No la contestaría" : "Te esperaría"}</Badge></div>
            <Asked r={{ subject: r.m.subject, question: r.m.text }} />
            {r.out.why && <p className="text-[13px] text-muted">{r.out.why}</p>}
            <div className="grid gap-3 lg:grid-cols-2">
              <div><p className="mb-1 text-xs font-semibold text-muted">Lo que respondería</p><p className="whitespace-pre-line text-sm text-ink [overflow-wrap:anywhere]">{r.out.answer || "—"}</p><Files files={r.out.files.join(", ")} /></div>
              <div><p className="mb-1 text-xs font-semibold text-muted">Lo que respondiste tú</p><p className="whitespace-pre-line text-sm text-ink [overflow-wrap:anywhere]">{r.real || "—"}</p></div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────── Ajustes y aprendizaje ───────── */

function Settings({ board, onSaved }: { board: AutoReplyBoard; onSaved: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const a = useAssistant();
  const [f, setF] = useState(board.settings);
  const [team, setTeam] = useState(board.settings.team.join(", "));
  const [folders, setFolders] = useState<DocFolderView[]>([]);
  const [people, setPeople] = useState<[string, string][]>([]);
  const [count, setCount] = useState<[number, number]>([0, 0]);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState(false);
  useEffect(() => { setF(board.settings); setTeam(board.settings.team.join(", ")); }, [board.settings]);
  useEffect(() => {
    backend.docFolders().then((v) => setFolders(v.folders.filter((x) => !x.builtin))).catch(() => undefined);
    backend.teamBoard(true, 1).then((v) => setPeople(v.people.map((x) => [x.username, x.name]))).catch(() => undefined);
    backend.replyExamplesCount().then(setCount).catch(() => undefined);
  }, [backend]);
  const edit = can("config.editar");
  const num = (k: "quote_max_minor" | "quote_max_units" | "per_contact_day" | "per_day" | "every_min") => (e: { target: { value: string } }) => setF({ ...f, [k]: Number(e.target.value.replace(/\D/g, "")) || 0 });
  const save = async (next: AutoReplySettings, ok = "Guardado.") => { setBusy(true); try { await backend.autoReplySettingsSave({ ...next, team: team.split(/[,;\s]+/).filter(Boolean) }); toast("success", ok); onSaved(); } catch (e) { toast("danger", errorMessage(e)); setF(board.settings); } finally { setBusy(false); } };
  const learn = async () => {
    setWorking(true);
    try {
      const out = await runExclusive(backend, "aprendiendo de lo que ya respondiste", async (t) => {
        const d = { backend, exec: (n: string, x: Record<string, unknown>) => t.deps.exec(n, x), stopped: t.stopped, say: t.say };
        const m = await learnFromMail(d, 120);
        const w = f.whatsapp || (await backend.wspStatus().catch(() => null))?.agent_send ? await learnFromWhatsApp(d, 30) : { chats: 0, failed: null };
        const s = a.status?.configured && !t.stopped() ? await distill(d, (r) => t.deps.send(r), t.run) : { added: 0 };
        return { m, w, s };
      });
      const c = await backend.replyExamplesCount(); setCount(c);
      const bad = [...out.m.failed, out.w.failed].filter(Boolean);
      toast(bad.length ? "warning" : "success", `Ahora conozco ${c[0] + c[1]} respuestas tuyas${out.s.added ? ` y dejé ${out.s.added} por aprobar en «Lo que puede decir»` : ""}.${bad.length ? ` No pude con: ${bad.slice(0, 2).join("; ")}.` : ""}`);
    } catch (e) { toast("danger", errorMessage(e)); } finally { setWorking(false); }
  };
  const exportIt = async () => { try { const r = await backend.trainingExport(); if (r) toast("success", `Guardé ${r[0]} ejemplos para entrenar y ${r[1]} para examinar.`); } catch (e) { toast("danger", errorMessage(e)); } };
  return (
    <div data-agent-human className="flex flex-col gap-4">
      <Card title="Qué contesta solo">
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium text-ink">Por dónde</p>
          <div className="-mt-2 grid gap-3 sm:grid-cols-2">
            <Checkbox label="Correos" hint="Todas las casillas que NÚCLEO lee." checked={f.mail} onChange={(v) => setF({ ...f, mail: v })} />
            <Checkbox label="WhatsApp" hint="Los chats sin leer. Al abrirlos quedan como leídos en tu teléfono." checked={f.whatsapp} onChange={(v) => setF({ ...f, whatsapp: v })} />
          </div>
          <p className="text-sm font-medium text-ink">Qué temas</p>
          <div className="-mt-2 grid gap-2 sm:grid-cols-2">
            {board.topics.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-2">
                <Checkbox label={t.label} checked={f.topics.includes(t.id)} onChange={(v) => setF({ ...f, topics: v ? [...f.topics, t.id] : f.topics.filter((x) => x !== t.id) })} />
                {t.paused && <><Badge tone="danger">Detenido por dos errores</Badge>{edit && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save({ ...board.settings, resumed: { [t.id]: "ahora" } }, `«${t.label}» vuelve a salir solo.`)}>Reactivar</Button>}</>}
                {t.sent > 0 && !t.paused && <span className="text-xs text-muted">{t.sent} {t.sent === 1 ? "enviada" : "enviadas"}{t.good + t.bad ? `, ${t.good} bien y ${t.bad} mal` : ""}</span>}
              </div>
            ))}
          </div>
          <p className="text-[13px] text-muted">Siempre te esperan, con el borrador listo: pedidos y pagos, reclamos, descuentos, soporte y lo que no calce con tus datos. Responde en el horario de envío de los agentes (Agentes → Permisos y horario).</p>
        </div>
      </Card>
      <Card title="Límites">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Cotización más alta que envía sola" leading="$" inputMode="numeric" value={f.quote_max_minor ? f.quote_max_minor.toLocaleString("es-CL") : ""} onChange={num("quote_max_minor")} placeholder="Sin tope" hint="Total con IVA. Sobre eso te espera." />
          <Field label="Unidades por cotización" inputMode="numeric" value={f.quote_max_units ? String(f.quote_max_units) : ""} onChange={num("quote_max_units")} placeholder="Sin tope" />
          <Field label="Revisar cada (minutos)" inputMode="numeric" value={String(f.every_min)} onChange={num("every_min")} />
          <Field label="Respuestas al día por persona" inputMode="numeric" value={String(f.per_contact_day)} onChange={num("per_contact_day")} />
          <Field label="Respuestas al día en total" inputMode="numeric" value={String(f.per_day)} onChange={num("per_day")} />
          <Select label="Quién redacta" value={f.engine} onChange={(e) => setF({ ...f, engine: e.target.value as AutoReplySettings["engine"] })} options={[{ value: "auto", label: "IA de NÚCLEO, o el asistente si duda" }, { value: "local", label: "Solo la IA de NÚCLEO" }, { value: "asistente", label: "Solo el modelo del asistente" }]} hint={board.local_ready ? "La IA de NÚCLEO está conectada." : "La IA de NÚCLEO no está conectada: por ahora redacta el asistente."} />
        </div>
      </Card>
      <Card title="Tu negocio">
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Carpeta de fichas y documentos públicos" value={f.share_folder} onChange={(e) => setF({ ...f, share_folder: e.target.value })} options={[{ value: "", label: "Ninguna" }, ...folders.map((x) => ({ value: x.name, label: x.name }))]} hint={folders.length ? "De aquí manda fichas técnicas y certificados de ejemplo a quien los pida." : "Primero autoriza la carpeta en Configuración → Integraciones → Carpetas de documentos."} />
          <Field label="Otros correos de tu equipo" optional value={team} onChange={(e) => setTeam(e.target.value)} placeholder="persona@gmail.com" hint="Lo que escriben ellos no es de un cliente, y lo que ellos contestan cuenta como contestado." />
          <Checkbox label="No contestar solo lo de Mercado Público" checked={f.skip_public} onChange={(v) => setF({ ...f, skip_public: v })} />
          {f.skip_public && <Select label="Dejarle un recado a" value={f.public_to} onChange={(e) => setF({ ...f, public_to: e.target.value })} options={[{ value: "", label: "Nadie" }, ...people.map(([u, n]) => ({ value: u, label: n }))]} />}
          <Checkbox label="Seguir contestando con la pantalla bloqueada" hint="Para usar NÚCLEO se pide la clave igual." checked={f.while_locked} onChange={(v) => setF({ ...f, while_locked: v })} />
        </div>
      </Card>
      {edit && <Button className="self-start" icon={Save} disabled={busy} onClick={() => void save(f)}>Guardar</Button>}
      <Card title="Aprender">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">Conoce {count[0]} respuestas tuyas por correo y {count[1]} por WhatsApp. De ahí imita tu trato y saca lo que siempre respondes. Quedan cifradas en este computador.</p>
          <div className="flex flex-wrap gap-2">
            {working ? <Button variant="secondary" icon={Square} onClick={stopAssistant}>Detener</Button> : <Button variant="secondary" icon={GraduationCap} disabled={!edit} onClick={() => void learn()}>Aprender de lo que ya respondí</Button>}
            <Button variant="ghost" icon={Save} disabled={!edit} onClick={() => void exportIt()}>Guardar material para entrenar la IA</Button>
          </div>
          {working && <Spinner label={a.doing ? `${a.doing.charAt(0).toUpperCase()}${a.doing.slice(1)}…` : "Aprendiendo…"} />}
          <p className="text-[13px] text-muted">Lee los enviados de los últimos cuatro meses y 30 chats ya leídos. Toma varios minutos. El material para entrenar va sin nombres, correos, teléfonos ni RUT, y solo se guarda donde tú elijas.</p>
        </div>
      </Card>
    </div>
  );
}

/* ───────── La pantalla ───────── */

export function Respuestas({ route }: { route: Route }) {
  const backend = useBackend();
  const a = useAssistant();
  const tab = (route.query.get("tab") ?? "espera") as Tab;
  const [seen, setSeen] = useState<"enviadas" | "omitidas">("enviadas");
  const [b, setB] = useState<AutoReplyBoard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const view = tab === "enviadas" ? seen : "espera";
  const load = useCallback(() => { backend.autoReplyBoard(view, 80).then(setB).catch((e) => setErr(errorMessage(e))); }, [backend, view]);
  useEffect(load, [load, a.busy]);
  useEffect(() => { window.addEventListener("nucleo:respuestas", load); return () => window.removeEventListener("nucleo:respuestas", load); }, [load]);
  if (isOfficeMode()) return <EmptyState icon={Mail} title="Las respuestas automáticas trabajan en el computador central">Ahí están las casillas, WhatsApp y la IA.</EmptyState>;
  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!b) return <Spinner />;
  const on = b.settings.mail || b.settings.whatsapp;
  const st = autoStatus();
  const usd = a.status?.usd_clp || 950;
  return (
    <div className="anim-in flex flex-col gap-5">
      <PageHeader title="Respuestas automáticas" subtitle={on ? `Encendidas por ${[b.settings.mail ? "correo" : "", b.settings.whatsapp ? "WhatsApp" : ""].filter(Boolean).join(" y ")} · ${b.sent_today} ${b.sent_today === 1 ? "enviada" : "enviadas"} hoy` : "Contesta solo los correos y WhatsApp que se pueden contestar con tus datos."}
        actions={<div className="flex gap-2">{on && <Button variant="secondary" icon={Play} disabled={a.busy} onClick={() => void tickAuto(backend, true)}>Revisar ahora</Button>}<Button variant="ghost" onClick={() => navigate("/asistente")}>Volver al asistente</Button></div>} />
      {on && b.problems.length > 0 && <Notice tone="warning" title="Ahora no está contestando">{b.problems[0]}</Notice>}
      {on && !b.problems.length && st.waits && <Notice tone="info">{st.waits}</Notice>}
      {on && (st.report?.failed.length ?? 0) > 0 && <Notice tone="warning" title="En la última revisión">{st.report!.failed.slice(0, 3).join(" · ")}</Notice>}
      {!on && tab !== "ajustes" && <Notice tone="info" title="Están apagadas">Antes de encenderlas: «Aprender de lo que ya respondí» en Ajustes, revisa lo que quedó por aprobar y haz un ensayo.</Notice>}
      <Tabs value={tab} onChange={(t) => navigate(t === "espera" ? "/asistente/respuestas" : `/asistente/respuestas?tab=${t}`)} tabs={[{ value: "espera", label: b.waiting ? `Te esperan (${b.waiting})` : "Te esperan" }, { value: "enviadas", label: "Enviadas" }, { value: "decir", label: "Lo que puede decir" }, { value: "ensayo", label: "Ensayo" }, { value: "ajustes", label: "Ajustes y aprendizaje" }]} />
      {tab === "espera" && (b.rows.length && view === "espera" ? <ul className="flex flex-col gap-3">{b.rows.filter((r) => r.state === "espera" || r.state === "fallo").map((r) => <Waiting key={r.uid} r={r} onDone={load} />)}</ul> : <EmptyState icon={Check} title="Nadie te espera">Lo que no se pueda contestar solo aparece aquí, con el borrador escrito.</EmptyState>)}
      {tab === "enviadas" && <>
        <div className="self-start"><Segmented label="Cuáles" value={seen} onChange={setSeen} options={[{ value: "enviadas", label: "Enviadas" }, { value: "omitidas", label: "Sin contestar" }]} /></div>
        {b.rows.length ? <ul className="flex flex-col gap-3">{b.rows.map((r) => <Sent key={r.uid} r={r} usd={usd} onDone={load} />)}</ul> : <EmptyState icon={Send} title="Todavía no hay ninguna" />}
      </>}
      {tab === "decir" && <CanSay />}
      {tab === "ensayo" && <Trial settings={b.settings} />}
      {tab === "ajustes" && <Settings board={b} onSaved={load} />}
    </div>
  );
}
