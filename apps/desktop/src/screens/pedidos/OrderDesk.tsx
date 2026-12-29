// Mesa de pedidos: cada venta reciente con el paso en que va —confirmada, pagada, enviada, con sus
// series, facturada y con el cliente avisado— y la siguiente acción. El aviso al cliente sale con el
// N° de orden de transporte, el enlace de seguimiento y la factura adjunta; se revisa uno por uno o
// se aprueba por lote.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight, BadgeCheck, Clock, Copy, FileText, HandCoins, Hash, MessageCircle, PackageCheck, RefreshCw, Send, Truck, Warehouse,
  type LucideIcon,
} from "lucide-react";
import { errorMessage, useBackend, type DeskOrder, type DeskStep, type MailDraft, type NoticeDraft, type ScheduledMail } from "../../data";
import { localToIso, scheduleNotice, sendNotice, tomorrowMorning, waPhone } from "../../lib/notice";
import { formatDate, formatMoney } from "../../lib/format";
import { navigate, type Route } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Badge, Button, Checkbox, EmptyState, Field, Notice, PageHeader, Segmented, Tabs, TextArea, cx } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { DataTable, type Column } from "../../ui/table";

type Filter = "por_hacer" | "listos" | "todos";

const STEPS: { key: keyof Pick<DeskOrder, "confirm" | "payment" | "shipping" | "serials" | "invoice" | "notice">; name: string; icon: LucideIcon }[] = [
  { key: "confirm", name: "Venta", icon: BadgeCheck },
  { key: "payment", name: "Pago", icon: HandCoins },
  { key: "shipping", name: "Envío", icon: Truck },
  { key: "serials", name: "Series", icon: Hash },
  { key: "invoice", name: "Factura", icon: FileText },
  { key: "notice", name: "Aviso", icon: Send },
];

const STEP_TONE: Record<DeskStep["state"], string> = {
  hecho: "bg-success-soft text-success",
  pendiente: "bg-warning-soft text-warning",
  no_aplica: "bg-surface-2 text-faint",
};

/** Los seis pasos del pedido en una fila de fichas (verde hecho, ámbar pendiente, gris no aplica). */
function Steps({ o }: { o: DeskOrder }) {
  // Lo que conviene arreglar del envío antes de despacharlo (D-ENVIO-04).
  const notes = [
    o.spare_shipments?.length ? `Envío repetido: ${o.spare_shipments.join(", ")}. Anúlalo en Envíos.` : "",
    o.size_warning ? `Revisa la ${o.size_warning}.` : "",
  ].filter(Boolean);
  return (
    <span className="flex flex-wrap gap-1">
      {STEPS.map(({ key, name, icon: Icon }) => {
        const st = o[key];
        return (
          <span key={key} title={`${name}: ${st.label}${key === "shipping" && o.shipment_number ? ` · ${o.shipment_number}` : ""}`} className={cx("inline-flex max-w-[9.5rem] items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium", STEP_TONE[st.state])}>
            <Icon size={12} strokeWidth={2.25} aria-hidden className="shrink-0" />
            <span className="truncate">{st.state === "no_aplica" ? name : st.label}</span>
          </span>
        );
      })}
      {notes.map((n) => <span key={n} className="w-full text-xs text-warning">{n}</span>)}
    </span>
  );
}

function NoticeDialog({ order, onClose, onDone }: { order: DeskOrder | null; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [draft, setDraft] = useState<NoticeDraft | null>(null);
  const [mail, setMail] = useState<MailDraft | null>(null);
  const [wsp, setWsp] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [later, setLater] = useState(false);
  const [when, setWhen] = useState(tomorrowMorning());

  useEffect(() => {
    setDraft(null); setMail(null); setErr(null); setLater(false);
    if (!order) return;
    let alive = true;
    backend.deskNotice(order.uid)
      .then((d) => { if (alive) { setDraft(d); setMail(d.mail); setWsp(d.whatsapp); } })
      .catch((e) => alive && setErr(errorMessage(e)));
    return () => { alive = false; };
  }, [backend, order]);

  const send = async () => {
    if (!draft || !mail) return;
    setBusy(true); setErr(null);
    try {
      const row = await sendNotice(backend, draft, mail);
      toast("success", `Aviso enviado a ${row.to_addr}${draft.attachment ? ` con ${draft.attachment}` : ""}.`);
      onDone();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const schedule = async () => {
    if (!draft || !mail) return;
    const at = localToIso(when);
    if (!at) { setErr("Elige el día y la hora del envío."); return; }
    setBusy(true); setErr(null);
    try {
      await scheduleNotice(backend, draft, at, mail);
      toast("success", `Aviso programado para el ${new Date(at).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" })}${draft.attachment ? ` con ${draft.attachment}` : ""}.`);
      onDone();
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(wsp); toast("success", "Texto copiado."); } catch { toast("danger", "No se pudo copiar: selecciónalo y cópialo a mano."); }
  };
  const openWsp = async () => {
    const p = waPhone(draft?.phone ?? null);
    if (!p) return;
    // Se abre en el Navegador de NÚCLEO con el texto escrito: el envío lo hace la persona allá.
    try { await backend.browserOpen(`https://web.whatsapp.com/send?phone=${p}&text=${encodeURIComponent(wsp)}`, null); } catch (e) { toast("danger", errorMessage(e)); }
  };
  const markWsp = async () => {
    if (!order) return;
    try { await backend.deskMarkNotified(order.uid, "whatsapp"); toast("success", "Quedó anotado que se avisó por WhatsApp."); onDone(); } catch (e) { toast("danger", errorMessage(e)); }
  };

  return (
    <Dialog open={!!order} onClose={onClose} size="lg" title={order ? `Avisar a ${order.customer_name}` : ""}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cerrar</Button>
        {later ? <>
          <Field aria-label="Día y hora del envío" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="w-[13.5rem]" />
          <Button variant="secondary" onClick={() => setLater(false)} disabled={busy}>Volver</Button>
          <Button icon={Clock} onClick={() => void schedule()} disabled={!mail || busy || !mail.to.trim()}>{busy ? "Programando…" : "Programar envío"}</Button>
        </> : <>
          <Button variant="secondary" icon={Clock} onClick={() => setLater(true)} disabled={!mail || busy}>Enviar más tarde</Button>
          <Button icon={Send} onClick={() => void send()} disabled={!mail || busy || !mail.to.trim()}>{busy ? "Enviando…" : "Enviar correo"}</Button>
        </>}
      </>}>
      {err && <div className="mb-3"><Notice tone="danger">{err}</Notice></div>}
      {!draft || !mail ? <p className="text-sm text-muted">Armando el aviso…</p> : (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-ink">Correo</h3>
            <Field label="Para" value={mail.to} onChange={(e) => setMail({ ...mail, to: e.target.value })} hint={mail.to ? undefined : "El cliente no tiene correo en su ficha: escríbelo aquí."} />
            <Field label="Asunto" value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} />
            <TextArea label="Texto" rows={10} style={{ height: "14rem" }} value={mail.body} onChange={(e) => setMail({ ...mail, body: e.target.value })} />
            <div className="text-xs text-muted">
              {draft.attachment
                ? <>Adjunto: <Badge tone="accent" icon={FileText}>{draft.attachment}</Badge></>
                : "Sin factura adjunta: la venta aún no tiene documento emitido por NÚCLEO."}
            </div>
          </section>
          <section className="flex flex-col gap-2 border-t border-line pt-4">
            <h3 className="text-sm font-semibold text-ink">WhatsApp {draft.phone && <span className="font-normal text-muted">· {draft.phone}</span>}</h3>
            <TextArea aria-label="Texto para WhatsApp" rows={3} value={wsp} onChange={(e) => setWsp(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={Copy} onClick={() => void copy()}>Copiar</Button>
              {waPhone(draft.phone) && <Button variant="secondary" icon={MessageCircle} onClick={() => void openWsp()}>Abrir en WhatsApp Web</Button>}
              <Button variant="ghost" icon={BadgeCheck} onClick={() => void markWsp()}>Ya lo avisé por WhatsApp</Button>
            </div>
            <p className="text-xs text-muted">WhatsApp Web se abre en el Navegador de NÚCLEO con el mensaje escrito; lo envías tú desde allá.</p>
          </section>
        </div>
      )}
    </Dialog>
  );
}

/** Aviso por lote: el mismo texto de la plantilla para cada pedido, con su factura. */
function BatchDialog({ orders, onClose, onDone }: { orders: DeskOrder[]; onClose: () => void; onDone: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [mode, setMode] = useState<"ahora" | "programar">("ahora");
  const [when, setWhen] = useState(tomorrowMorning());
  useEffect(() => { if (orders.length) { setLog([]); setMode("ahora"); } }, [orders]);
  const at = mode === "programar" ? localToIso(when) : null;
  const atText = at ? new Date(at).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" }) : "";
  const go = async () => {
    if (mode === "programar" && !at) { toast("danger", "Elige el día y la hora del envío."); return; }
    setBusy(true);
    const out: string[] = [];
    let ok = 0;
    for (const o of orders) {
      try {
        const n = await backend.deskNotice(o.uid);
        const adj = n.attachment ? ` con ${n.attachment}` : "";
        if (at) {
          const m = await scheduleNotice(backend, n, at);
          out.push(`✓ ${o.customer_name}: programado a ${m.to_addr} para el ${atText}${adj}`);
        } else {
          const row = await sendNotice(backend, n);
          out.push(`✓ ${o.customer_name}: enviado a ${row.to_addr}${adj}`);
        }
        ok += 1;
      } catch (e) {
        out.push(`✗ ${o.customer_name}: ${errorMessage(e)}`);
      }
      setLog([...out]);
    }
    setBusy(false);
    toast(ok === orders.length ? "success" : "warning", `${ok} de ${orders.length} avisos ${at ? "programados" : "enviados"}.`);
    onDone();
  };
  return (
    <Dialog open={orders.length > 0} onClose={busy ? () => {} : onClose} title={`Avisar a ${orders.length} cliente${orders.length === 1 ? "" : "s"}`}
      footer={log.length ? <Button onClick={onClose} disabled={busy}>Listo</Button> : <>
        <Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button icon={mode === "programar" ? Clock : Send} onClick={() => void go()} disabled={busy || (mode === "programar" && !at)}>
          {busy ? (mode === "programar" ? "Programando…" : "Enviando…") : `${mode === "programar" ? "Programar" : "Enviar"} ${orders.length} correo${orders.length === 1 ? "" : "s"}`}
        </Button>
      </>}>
      {log.length ? (
        <ul className="flex flex-col gap-1 text-sm">{log.map((l, i) => <li key={i} className={l.startsWith("✗") ? "text-danger" : "text-ink"}>{l}</li>)}</ul>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-muted">Cada correo sale con la plantilla de despacho (o de retiro), el N° de orden de transporte, el enlace de seguimiento y su factura adjunta, desde la casilla de la empresa.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented label="Cuándo" value={mode} onChange={setMode} options={[{ value: "ahora", label: "Enviar ahora" }, { value: "programar", label: "Enviar más tarde", icon: Clock }]} />
            {mode === "programar" && <Field aria-label="Día y hora del envío" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="w-[13.5rem]" />}
          </div>
          {mode === "programar" && <p className="text-xs text-muted">Salen solos a esa hora si NÚCLEO está abierto con el negocio, aunque la pantalla esté bloqueada. Si NÚCLEO estuvo cerrado, salen apenas lo abras (hasta 24 horas después; si no, quedan vencidos). Mientras tanto se pueden cancelar en «Programados».</p>}
          <ul className="flex flex-col gap-1.5">
            {orders.map((o) => (
              <li key={o.uid} className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
                <span className="font-medium text-ink">{o.customer_name}</span>
                <span className="text-xs text-muted">{o.email} · {o.tracking ? `OT ${o.tracking}` : o.pickup ? "retira en bodega" : "sin OT"}{o.invoice_label ? ` · ${o.invoice_label}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Dialog>
  );
}

/** Correos programados pendientes, con la opción de cancelar los que aún no salen. */
function ScheduledDialog({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const backend = useBackend();
  const toast = useToast();
  const [rows, setRows] = useState<ScheduledMail[] | null>(null);
  const load = useCallback(() => { backend.mailScheduled(true).then(setRows).catch((e) => toast("danger", errorMessage(e))); }, [backend, toast]);
  useEffect(() => { if (open) load(); }, [open, load]);
  const cancel = async (m: ScheduledMail) => {
    try { await backend.mailCancelScheduled(m.uid); toast("success", `Cancelado: «${m.subject}» a ${m.to_addr}.`); load(); onChanged(); } catch (e) { toast("danger", errorMessage(e)); }
  };
  const tone: Record<ScheduledMail["status"], "accent" | "success" | "danger" | "neutral" | "warning"> = { programado: "accent", enviado: "success", fallido: "danger", cancelado: "neutral", vencido: "warning" };
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="Correos programados" footer={<Button onClick={onClose}>Cerrar</Button>}>
      {!rows ? <p className="text-sm text-muted">Cargando…</p> : !rows.length ? <p className="text-sm text-muted">No hay correos programados.</p> : (
        <ul className="flex flex-col gap-2 text-sm">
          {rows.map((m) => (
            <li key={m.uid} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-ink">{m.customer_name ?? m.to_addr} <span className="font-normal text-muted">· {m.reference ?? m.subject}</span></span>
                <span className="text-xs text-muted">{new Date(m.send_at).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" })} · {m.to_addr}{m.attachments.length ? ` · ${m.attachments.join(", ")}` : ""}{m.error ? ` · ${m.error}` : ""}</span>
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={tone[m.status]}>{m.status}</Badge>
                {m.status === "programado" && <Button size="sm" variant="ghost" onClick={() => void cancel(m)}>Cancelar</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function OrderDesk({ route }: { route: Route }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const [rows, setRows] = useState<DeskOrder[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [days, setDays] = useState<"7" | "30" | "90">("30");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<DeskOrder | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<DeskOrder[]>([]);
  const [showScheduled, setShowScheduled] = useState(false);
  const [scheduledCount, setScheduledCount] = useState(0);
  const filter = (route.query.get("ver") as Filter) || "por_hacer";
  const canAct = can("ventas.crear");

  const load = useCallback(() => {
    setErr(null);
    backend.deskOrders(Number(days)).then((r) => { setRows(r); setPicked(new Set()); }).catch((e) => setErr(errorMessage(e)));
    backend.mailScheduled().then((m) => setScheduledCount(m.length)).catch(() => setScheduledCount(0));
  }, [backend, days]);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    return (rows ?? []).filter((o) => (filter === "todos" || (filter === "listos" ? o.next === "listo" : o.next !== "listo"))
      && (!q || [o.number, o.customer_name, o.reference, o.products, o.tracking, o.invoice_label].join(" ").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q)));
  }, [rows, filter, query]);
  const count = (f: Filter) => (rows ?? []).filter((o) => f === "todos" || (f === "listos" ? o.next === "listo" : o.next !== "listo")).length;
  const toNotify = shown.filter((o) => o.next === "avisar" && o.email);
  const pickedRows = shown.filter((o) => picked.has(o.uid));

  const pickup = async (o: DeskOrder) => {
    try { await backend.deskPickup(o.uid); toast("success", `${o.number}: retira en bodega.`); load(); } catch (e) { toast("danger", errorMessage(e)); }
  };
  const toggle = (uid: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(uid); else n.delete(uid); return n; });

  const action = (o: DeskOrder) => {
    const open = () => navigate(`/ventas/${o.uid}`);
    if (o.next === "listo") return <Badge tone="success" icon={PackageCheck}>Listo</Badge>;
    if (!canAct) return <span className="text-xs text-muted">{o.next_label}</span>;
    if (o.next === "avisar") return <Button size="sm" icon={Send} onClick={() => setNotice(o)}>Avisar</Button>;
    if (o.next === "enviar") return (
      <span className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" icon={Truck} onClick={open}>Crear envío</Button>
        <Button size="sm" variant="ghost" icon={Warehouse} onClick={() => void pickup(o)}>Retira</Button>
      </span>
    );
    return <Button size="sm" variant="secondary" icon={ArrowRight} onClick={open}>{o.next_label}</Button>;
  };

  const cols: Column<DeskOrder>[] = [
    { key: "x", header: "", width: "2.25rem", render: (o) => o.next === "avisar" && o.email && canAct
      ? <span onClick={(e) => e.stopPropagation()}><Checkbox label={<span className="sr-only">Elegir {o.number}</span>} checked={picked.has(o.uid)} onChange={(v) => toggle(o.uid, v)} /></span>
      : null },
    { key: "n", header: "Pedido", width: "9.5rem", render: (o) => (
      <span className="flex min-w-0 flex-col">
        <span className="font-mono text-[12.5px] font-medium">{o.number}</span>
        <span className="truncate text-xs text-muted" title={o.reference ?? undefined}>{o.reference ?? formatDate(o.issue_date)}</span>
      </span>
    ) },
    { key: "c", header: "Cliente y productos", width: "minmax(12rem,1.2fr)", render: (o) => (
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium text-ink">{o.customer_name}</span>
        <span className="truncate text-xs text-muted" title={o.products ?? undefined}>{o.products ?? "—"} · {formatMoney(o.total_minor)}</span>
      </span>
    ) },
    { key: "p", header: "Pasos", width: "minmax(20rem,2fr)", render: (o) => <Steps o={o} /> },
    { key: "a", header: "Siguiente", width: "12.5rem", render: (o) => <span onClick={(e) => e.stopPropagation()}>{action(o)}</span> },
  ];

  return (
    <div className="anim-in">
      <PageHeader
        title="Mesa de pedidos"
        subtitle="Cada pedido de punta a punta: pago, envío, series, factura y aviso al cliente con su N° de OT y la factura adjunta."
        actions={<>
          <Segmented label="Plazo" value={days} onChange={setDays} options={[{ value: "7", label: "7 días" }, { value: "30", label: "30 días" }, { value: "90", label: "90 días" }]} />
          <Button variant="secondary" icon={Clock} onClick={() => setShowScheduled(true)}>Programados{scheduledCount ? ` (${scheduledCount})` : ""}</Button>
          <Button variant="secondary" icon={RefreshCw} onClick={load}>Actualizar</Button>
        </>}
      />
      <Tabs value={filter} onChange={(f) => navigate(f === "por_hacer" ? "/pedidos" : `/pedidos?ver=${f}`, { replace: true })} tabs={[
        { value: "por_hacer", label: "Por hacer", count: count("por_hacer") },
        { value: "listos", label: "Listos", count: count("listos") },
        { value: "todos", label: "Todos", count: count("todos") },
      ]} />
      <div className="my-4 flex flex-wrap items-center gap-3">
        <Field aria-label="Buscar pedidos" placeholder="Cliente, venta, pedido web, OC, producto o N° de OT" value={query} onChange={(e) => setQuery(e.target.value)} className="w-full max-w-md" />
        {canAct && toNotify.length > 0 && (
          <span className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setPicked(new Set(toNotify.map((o) => o.uid)))}>Elegir los {toNotify.length} por avisar</Button>
            <Button icon={Send} disabled={!pickedRows.length} onClick={() => setBatch(pickedRows)}>Avisar a {pickedRows.length || "…"}</Button>
          </span>
        )}
      </div>
      {err && <Notice tone="danger">{err}</Notice>}
      <DataTable
        label="Pedidos"
        columns={cols}
        rows={shown}
        rowKey={(o) => o.uid}
        onOpen={(o) => navigate(`/ventas/${o.uid}`)}
        empty={<EmptyState icon={PackageCheck} title={filter === "listos" ? "Ningún pedido listo en este plazo" : "Nada por hacer"}>
          {filter === "por_hacer" ? "Todos los pedidos del plazo están pagados, enviados, facturados y avisados." : null}
        </EmptyState>}
      />
      <NoticeDialog order={notice} onClose={() => setNotice(null)} onDone={() => { setNotice(null); load(); }} />
      <BatchDialog orders={batch} onClose={() => setBatch([])} onDone={load} />
      <ScheduledDialog open={showScheduled} onClose={() => setShowScheduled(false)} onChanged={load} />
    </div>
  );
}
