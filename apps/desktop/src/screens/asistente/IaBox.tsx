// Bandeja de la IA de NÚCLEO (D-IA-05): todo lo que la IA propone espera aquí a la persona. Aprobar,
// corregir o rechazar lo decide ella; lo corregido y lo rechazado se guardan junto a lo propuesto.
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, Copy, Download, FlaskConical, Inbox, Plus, Settings, ShieldAlert, Trash2, X } from "lucide-react";
import { errorMessage, useBackend, type IaAsk, type IaProposal, type IaStatus, type IaSummary, type IaValue } from "../../data";
import { CATEGORY_LABEL, KIND_LABEL, REASON_LABEL, SOURCE_LABEL, STATUS_LABEL, changed, clone, fromLines, levelLabel, rates, requestText, toLines } from "../../lib/iaBox";
import { goBack, navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Checkbox, EmptyState, Field, Notice, PageHeader, Select, Spinner, Tabs, TextArea, type Tone } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

const URGENCY = [{ value: "alta", label: "Alta" }, { value: "normal", label: "Normal" }, { value: "baja", label: "Baja" }];
const STATUS_TONE: Record<string, Tone> = { aprobada: "success", editada: "info", rechazada: "danger", descartada: "neutral", pendiente: "warning" };
const when = (iso: string) => new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/* ───────────── Lo que propone la IA, editable según su clase ───────────── */

function Editor({ p, value, onChange, readOnly }: { p: IaProposal; value: IaValue; onChange: (v: IaValue) => void; readOnly: boolean }) {
  const set = (patch: IaValue) => onChange({ ...value, ...patch });
  if (p.kind === "clasificar") {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Trata de" value={value.categoria} disabled={readOnly} onChange={(e) => set({ categoria: e.target.value })}
          options={Object.entries(CATEGORY_LABEL).map(([v, label]) => ({ value: v, label }))} />
        <Select label="Urgencia" value={value.urgencia} disabled={readOnly} onChange={(e) => set({ urgencia: e.target.value })} options={URGENCY} />
        {value.motivo && <p className="text-[13px] text-muted sm:col-span-2">Por qué: {value.motivo} · seguridad {Math.round((value.confianza ?? 0) * 100)} %</p>}
      </div>
    );
  }
  if (p.kind === "extraer") {
    const lines = (value.lineas ?? []) as IaValue[];
    const setLine = (i: number, patch: IaValue) => set({ lineas: lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
    const person = Object.entries((value.cliente ?? {}) as Record<string, string>).filter(([, v]) => v);
    const ship = Object.entries((value.despacho ?? {}) as Record<string, string>).filter(([, v]) => v);
    return (
      <div className="flex flex-col gap-3">
        {(lines.length > 0 || ["cotizacion", "pedido"].includes(p.request.tipo)) && (
          <div className="flex flex-col gap-2">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[5rem_minmax(0,1fr)] items-end gap-2 sm:grid-cols-[5rem_minmax(0,1fr)_8rem_auto]">
                <Field label={i === 0 ? "Cantidad" : undefined} aria-label="Cantidad" inputMode="decimal" value={String(l.cantidad ?? "")} disabled={readOnly}
                  onChange={(e) => setLine(i, { cantidad: Number(e.target.value.replace(",", ".")) || 0 })} />
                <Field label={i === 0 ? "Producto" : undefined} aria-label="Producto" value={l.descripcion ?? ""} disabled={readOnly} onChange={(e) => setLine(i, { descripcion: e.target.value })} />
                <Field className="col-start-2 sm:col-start-auto" label={i === 0 ? "Código" : undefined} aria-label="Código" value={l.sku ?? ""} placeholder="Sin código" disabled={readOnly}
                  onChange={(e) => setLine(i, { sku: e.target.value.trim() || null })} />
                {!readOnly && <Button size="sm" variant="ghost" icon={Trash2} aria-label="Quitar línea" onClick={() => set({ lineas: lines.filter((_, k) => k !== i) })} />}
              </div>
            ))}
            {!readOnly && <div><Button size="sm" variant="ghost" icon={Plus} onClick={() => set({ lineas: [...lines, { descripcion: "", cantidad: 1, sku: null, unidad: "un" }] })}>Agregar línea</Button></div>}
          </div>
        )}
        {person.length > 0 && <p className="text-[13px] text-ink"><span className="text-muted">Cliente: </span>{person.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>}
        {ship.length > 0 && <p className="text-[13px] text-ink"><span className="text-muted">Despacho: </span>{ship.map(([k, v]) => `${k} ${v}`).join(" · ")}</p>}
        {((value.cambios ?? []) as IaValue[]).map((c, i) => <p key={i} className="text-[13px] text-ink"><span className="text-muted">Cambio de {c.campo}: </span>{c.de ? `«${c.de}» por ` : ""}«{c.a}»</p>)}
        {(value.faltantes ?? []).length > 0 && <p className="text-[13px] text-warning">Falta preguntar: {(value.faltantes as string[]).join(", ")}.</p>}
      </div>
    );
  }
  if (p.kind === "borrador") {
    const flagged = [...((value.cifras_sin_respaldo ?? []) as string[]), ...((value.enlaces_sin_respaldo ?? []) as string[])];
    return (
      <div className="flex flex-col gap-3">
        {p.request.canal === "correo" && <Field label="Asunto" value={value.asunto ?? ""} disabled={readOnly} onChange={(e) => set({ asunto: e.target.value })} />}
        <TextArea label="Texto" rows={6} value={value.texto ?? ""} disabled={readOnly} onChange={(e) => set({ texto: e.target.value })} />
        {p.blocked && flagged.length > 0 && (
          <Notice tone="warning" icon={ShieldAlert} title="Cifras o enlaces que NÚCLEO no entregó">
            <p className="text-[13px]">{flagged.map((f) => `«${f}»`).join(", ")}. Corrígelos o confirma abajo que son correctos antes de aprobar.</p>
          </Notice>
        )}
        {(value.falta ?? []).length > 0 && <p className="text-[13px] text-warning">Le faltó: {(value.falta as string[]).join(", ")}.</p>}
      </div>
    );
  }
  if (p.kind === "sugerir_conciliacion") {
    const options = (p.request.candidatos ?? []) as { id: string; nombre: string; monto: number; referencia?: string }[];
    return (
      <fieldset className="flex flex-col gap-1.5 text-sm" disabled={readOnly}>
        <legend className="mb-1 text-[13px] font-medium text-ink">Corresponde a</legend>
        {[...options, null].map((c) => (
          <label key={c?.id ?? "ninguno"} className="flex cursor-pointer items-center gap-2">
            <input type="radio" name={`cand-${p.uid}`} className="accent-[var(--accent)]" checked={(value.candidato ?? null) === (c?.id ?? null)} onChange={() => set({ candidato: c?.id ?? null })} />
            {c ? <span><strong className="text-ink">{c.id}</strong> · {c.nombre} · <span className="num">$ {c.monto.toLocaleString("es-CL")}</span>{c.referencia ? ` · ${c.referencia}` : ""}</span> : <span className="text-muted">Ninguno de estos</span>}
          </label>
        ))}
        {value.motivo && <p className="mt-1 text-[13px] text-muted">Por qué: {value.motivo}</p>}
      </fieldset>
    );
  }
  const f = (value.ficha ?? {}) as IaValue;
  const setF = (patch: IaValue) => set({ ficha: { ...f, ...patch } });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Rubro" value={f.rubro ?? ""} disabled={readOnly} onChange={(e) => setF({ rubro: e.target.value })} />
      <Field label="Cómo le hablamos al cliente" value={f.tono ?? ""} disabled={readOnly} onChange={(e) => setF({ tono: e.target.value })} />
      <TextArea className="sm:col-span-2" label="Qué hace el negocio" rows={3} value={f.descripcion ?? ""} disabled={readOnly} onChange={(e) => setF({ descripcion: e.target.value })} />
      <Field label="Horario" value={f.horario ?? ""} disabled={readOnly} onChange={(e) => setF({ horario: e.target.value })} />
      <Field label="Formas de pago" value={f.pagos ?? ""} disabled={readOnly} onChange={(e) => setF({ pagos: e.target.value })} />
      <Field className="sm:col-span-2" label="Despacho" value={f.despacho ?? ""} disabled={readOnly} onChange={(e) => setF({ despacho: e.target.value })} />
      <TextArea label="Productos principales" hint="Uno por línea." rows={3} value={toLines(f.productos_clave)} disabled={readOnly} onChange={(e) => setF({ productos_clave: fromLines(e.target.value) })} />
      <TextArea label="Políticas" hint="Una por línea." rows={3} value={toLines(f.politicas)} disabled={readOnly} onChange={(e) => setF({ politicas: fromLines(e.target.value) })} />
      {(value.pendientes ?? []).length > 0 && <p className="text-[13px] text-warning sm:col-span-2">No se pudo saber: {(value.pendientes as string[]).join(", ")}.</p>}
    </div>
  );
}

/* ───────────── Una propuesta ───────────── */

function ProposalCard({ p, onDone }: { p: IaProposal; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const pending = p.status === "pendiente";
  const [value, setValue] = useState<IaValue>(() => clone(p.final ?? p.proposed));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("equivocada");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const edited = pending && changed(value, p.proposed);
  const facts = (p.request.hechos ?? []) as string[];
  const finalText = p.kind === "borrador" ? String((p.final ?? p.proposed).texto ?? "") : "";

  const resolve = async (action: "aprobar" | "editar" | "rechazar") => {
    setBusy(true);
    try {
      const r = await backend.iaResolve(p.uid, action === "rechazar" ? { action, reason, note } : { action, value: action === "editar" ? value : undefined, confirm_flagged: confirm, note });
      toast("success", r.status === "rechazada" ? "Propuesta rechazada." : r.status === "editada" ? "Quedó guardada con tu corrección." : "Propuesta aprobada.");
      onDone();
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(finalText); toast("success", "Texto copiado."); } catch { toast("warning", "No se pudo copiar: selecciona el texto y cópialo a mano."); }
  };

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Badge tone="accent">{KIND_LABEL[p.kind] ?? p.kind}</Badge>
        <span className="text-muted">{SOURCE_LABEL[p.source] ?? p.source} · {when(p.created_at)} · {levelLabel(p.level)}{p.mode === "simulado" ? " · de prueba" : ""}</span>
        {!pending && <Badge tone={STATUS_TONE[p.status] ?? "neutral"}>{STATUS_LABEL[p.status] ?? p.status}</Badge>}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Lo que llegó</h3>
          <p className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-3 text-[13px] text-ink">{requestText(p)}</p>
          {facts.length > 0 && <ul className="mt-2 list-disc pl-5 text-[13px] text-muted">{facts.map((h, i) => <li key={i}>{h}</li>)}</ul>}
        </div>
        <div className="min-w-0">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{pending ? "Lo que propone" : p.status === "rechazada" ? "Lo que propuso" : "Lo que quedó"}</h3>
          <Editor p={p} value={value} onChange={setValue} readOnly={!pending} />
          {p.notes.length > 0 && <p className="mt-2 text-xs text-muted">NÚCLEO descartó: {p.notes.join("; ")}.</p>}
          {p.status === "rechazada" && <p className="mt-2 text-[13px] text-ink">Motivo: {REASON_LABEL[p.reason ?? ""] ?? p.reason}{p.reason_note ? ` · ${p.reason_note}` : ""}</p>}
          {p.status === "editada" && p.reason_note && <p className="mt-2 text-[13px] text-muted">Nota: {p.reason_note}</p>}
        </div>
      </div>
      {pending ? (
        <div data-agent-human className="flex flex-col gap-3 border-t border-line pt-3">
          {p.blocked && !edited && <Checkbox label="Revisé las cifras y enlaces marcados y son correctos" checked={confirm} onChange={setConfirm} />}
          {rejecting ? (
            <div className="grid items-end gap-2 sm:grid-cols-[14rem_minmax(0,1fr)_auto_auto]">
              <Select label="Por qué la rechazas" value={reason} onChange={(e) => setReason(e.target.value)} options={Object.entries(REASON_LABEL).map(([v, label]) => ({ value: v, label }))} />
              <Field label="Qué estaba mal" optional={reason !== "otro"} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
              <Button variant="danger" onClick={() => void resolve("rechazar")} disabled={busy}>Confirmar rechazo</Button>
              <Button variant="ghost" onClick={() => setRejecting(false)} disabled={busy}>Volver</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {edited
                ? <Button icon={Check} onClick={() => void resolve("editar")} disabled={busy}>Guardar con mi corrección</Button>
                : <Button icon={Check} onClick={() => void resolve("aprobar")} disabled={busy || (p.blocked && !confirm)}>Aprobar</Button>}
              {edited && <Button variant="ghost" onClick={() => setValue(clone(p.proposed))} disabled={busy}>Deshacer cambios</Button>}
              <Button variant="ghost" icon={X} onClick={() => setRejecting(true)} disabled={busy}>Rechazar</Button>
            </div>
          )}
        </div>
      ) : finalText && p.status !== "rechazada" ? (
        <div><Button size="sm" variant="secondary" icon={Copy} onClick={() => void copy()}>Copiar el texto</Button></div>
      ) : null}
    </li>
  );
}

/* ───────────── Probar con un texto ───────────── */

const TRY_KINDS = [
  { value: "clasificar", label: "Decir de qué trata un mensaje" },
  { value: "extraer", label: "Sacar productos y cantidades" },
  { value: "borrador", label: "Escribir una respuesta" },
  { value: "ficha_empresa", label: "Armar la ficha del negocio" },
];
const TRY_HINT: Record<string, string> = {
  clasificar: "Pega el mensaje de un cliente.",
  extraer: "Pega un mensaje que pida productos, por ejemplo «necesito 4 taladros y 20 brocas».",
  borrador: "Pega la pregunta del cliente y anota abajo los datos que la respuesta puede usar.",
  ficha_empresa: "Pega el texto de tu página o describe el negocio: qué vende, horario, despacho y formas de pago.",
};

function TryPanel({ onDone }: { onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [kind, setKind] = useState("clasificar");
  const [text, setText] = useState("");
  const [facts, setFacts] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const ask: IaAsk = kind === "clasificar" ? { que: "clasificar", canal: "otro", texto: text }
      : kind === "extraer" ? { que: "extraer", tipo: "cotizacion", texto: text }
      : kind === "borrador" ? { que: "borrador", canal: "whatsapp", mensaje: text, hechos: fromLines(facts) }
      : { que: "ficha_empresa", fuentes: [{ tipo: "nota", titulo: "Escrito por el negocio", texto: text }], ficha_actual: (await backend.iaFicha()) ?? undefined };
    setBusy(true);
    try {
      const r = await backend.iaAsk(ask, { source: "prueba" }, true);
      if (r.off) toast("warning", "La IA de NÚCLEO está apagada.");
      else if (r.fail) toast("warning", `${r.fail.message.charAt(0).toUpperCase()}${r.fail.message.slice(1)}.`);
      else { setText(""); setFacts(""); toast("success", "La propuesta quedó en la bandeja."); onDone(); }
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card title={<span className="inline-flex items-center gap-2"><FlaskConical size={17} aria-hidden />Probar con un texto</span>}
      subtitle="Pídele algo a la IA con un texto tuyo y revisa lo que propone. Nada se envía ni se registra por aprobarlo.">
      <div className="flex flex-col gap-3">
        <div className="sm:max-w-sm"><Select label="Qué le pides" value={kind} onChange={(e) => setKind(e.target.value)} options={TRY_KINDS} /></div>
        <TextArea label="Texto" hint={TRY_HINT[kind]} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
        {kind === "borrador" && <TextArea label="Datos que puede usar" hint="Uno por línea: precio, stock, plazo. La respuesta no puede afirmar nada más." rows={3} value={facts} onChange={(e) => setFacts(e.target.value)} />}
        <div><Button onClick={() => void run()} disabled={busy || !text.trim()}>{busy ? "Pidiendo…" : "Pedir a la IA"}</Button></div>
      </div>
    </Card>
  );
}

/* ───────────── Pantalla ───────────── */

export function IaBox() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [st, setSt] = useState<IaStatus | null>(null);
  const [tab, setTab] = useState<"pendiente" | "resueltas">("pendiente");
  const [pending, setPending] = useState<IaProposal[] | null>(null);
  const [done, setDone] = useState<IaProposal[]>([]);
  const [sum, setSum] = useState<IaSummary | null>(null);
  const load = useCallback(async () => {
    try {
      const [s, a, b, c] = await Promise.all([backend.iaStatus(), backend.iaProposals("pendiente", 100), backend.iaProposals("resueltas", 50), backend.iaSummary(30)]);
      setSt(s); setPending(a); setDone(b); setSum(c);
    } catch (e) { setPending([]); toast("danger", errorMessage(e)); }
  }, [backend, toast]);
  useEffect(() => { void load(); }, [load]);
  if (!st || !pending) return <Spinner />;
  const exportAll = async () => {
    try {
      const n = await backend.iaExport();
      if (n !== null) toast("success", `Se guardaron ${n} propuestas resueltas.`);
    } catch (e) { toast("danger", errorMessage(e)); }
  };
  const r = sum ? rates(sum.total) : null;
  const list = tab === "pendiente" ? pending : done;
  const off = st.mode === "apagado";

  return (
    <div className="anim-in flex flex-col gap-6">
      <PageHeader title="Bandeja de la IA"
        subtitle="Lo que la IA propone espera aquí. Tú apruebas, corriges o rechazas; lo que corriges le enseña."
        back={<button onClick={() => goBack("/asistente")} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft size={15} /> Asistente</button>}
        actions={<>
          {can("config.editar") && done.length > 0 && <span data-agent-human><Button variant="ghost" icon={Download} onClick={() => void exportAll()}>Exportar resueltas</Button></span>}
          <Button variant="ghost" icon={Settings} onClick={() => navigate("/config/asistente")}>Configurar la IA</Button>
        </>} />
      {off && <Notice tone="info" title="La IA de NÚCLEO está apagada">Enciéndela en Configuración → Asistente → IA de NÚCLEO. El modo «De prueba» responde dentro de NÚCLEO, sin que nada salga del computador.</Notice>}
      {r && r.calls > 0 && sum && (
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Pedidos en 30 días</p><p className="num text-xl font-semibold text-ink">{r.calls}</p><p className="num text-[13px] text-muted">{sum.total.failed} sin respuesta</p></div>
          <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Resueltos sin modelo</p><p className="num text-xl font-semibold text-ink">{r.noModel === null ? "—" : `${r.noModel} %`}</p><p className="num text-[13px] text-muted">{(sum.total.tokens_in + sum.total.tokens_out).toLocaleString("es-CL")} tokens</p></div>
          <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Aprobadas sin corregir</p><p className="num text-xl font-semibold text-ink">{r.firstTry === null ? "—" : `${r.firstTry} %`}</p><p className="num text-[13px] text-muted">{sum.total.edited} corregidas · {sum.total.rejected} rechazadas</p></div>
          <div className="rounded-lg border border-line p-3"><p className="text-xs text-muted">Demora habitual</p><p className="num text-xl font-semibold text-ink">{sum.total.p50_ms.toLocaleString("es-CL")} ms</p><p className="num text-[13px] text-muted">95 % bajo {sum.total.p95_ms.toLocaleString("es-CL")} ms</p></div>
        </div>
      )}
      <div className="flex flex-col gap-4">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: "pendiente", label: "Pendientes", count: pending.length }, { value: "resueltas", label: "Resueltas", count: done.length }]} />
        {list.length === 0 ? (
          <EmptyState icon={Inbox} title={tab === "pendiente" ? "No hay propuestas pendientes" : "Aún no hay propuestas resueltas"}>
            {tab === "pendiente" ? (off ? "Con la IA apagada no llegan propuestas." : "Cuando la IA proponga algo, aparece aquí para que lo revises.") : "Aquí queda lo que aprobaste, corregiste o rechazaste."}
          </EmptyState>
        ) : <ul className="flex flex-col gap-3">{list.map((p) => <ProposalCard key={p.uid} p={p} onDone={() => void load()} />)}</ul>}
      </div>
      {!off && can("ventas.crear") && <TryPanel onDone={() => { setTab("pendiente"); void load(); }} />}
    </div>
  );
}
