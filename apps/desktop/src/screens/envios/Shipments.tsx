// Envíos: agencia, número de orden de transporte o seguimiento, destinatario, dirección, fechas y
// estado con color, en el orden en que avanza un envío: rojo (no despachado, con problemas), azul (envío
// creado, en el punto del courier), amarillo (en camino) y verde (entregado, retirado en bodega).
import { useEffect, useMemo, useState } from "react";
import { Ban, CheckCircle2, Copy, FileText, Mail, MapPin, PackageCheck, PackageX, Plus, Search, Truck, Warehouse, XCircle, Clock3 } from "lucide-react";
import { MailComposer } from "../../ui/MailComposer";
import { useBackend, errorMessage, type Customer, type Shipment, type ShipmentInput, type ShipmentSize, type ShipmentStatus } from "../../data";
import { AttachmentsPanel } from "../documentos/Documents";
import { REGIONS } from "../../data/lre";
import { formatDate, todayIso } from "../../lib/format";
import { navigate, type Route } from "../../lib/router";
import { useSession } from "../../lib/session";
import { SHIPMENT_VIEWS, isPickupCarrier, pointLabel, shipmentView, viewLabel, type ShipmentFacts, type ShipmentView } from "../../lib/shipping";
import { Badge, Button, Checkbox, EmptyState, Field, Kpi, Notice, PageHeader, Select, Spinner, Tabs, TextArea, cx, type Tone } from "../../ui/kit";
import { Drawer, useToast } from "../../ui/overlay";
import { DataTable, type Column } from "../../ui/table";

export const SHIP_STATUS: Record<ShipmentStatus, { tone: Tone; label: string; icon: typeof Truck }> = {
  no_despachado: { tone: "danger", label: "No despachado", icon: PackageX },
  en_camino: { tone: "warning", label: "En camino", icon: Truck },
  entregado: { tone: "success", label: "Entregado", icon: CheckCircle2 },
  no_entregado: { tone: "danger", label: "Con problemas", icon: XCircle },
  anulado: { tone: "neutral", label: "Anulado", icon: Ban },
};
export const CARRIERS = ["Starken", "Chilexpress", "Correos de Chile", "Bluexpress", "Shipit", "99 Minutos", "Envíame", "Despacho propio", "Retiro en tienda"];

/**
 * Cómo se muestra cada estado: los cuatro guardados más «Envío creado» (ya tiene N° de seguimiento),
 * el punto del courier (ya se dejó ahí; en Bluexpress, «Punto Blue») y «Retirado bodega».
 */
export const SHIP_VIEW: Record<ShipmentView, { tone: Tone; label: string; icon: typeof Truck }> = {
  ...SHIP_STATUS,
  envio_creado: { tone: "info", label: "Envío creado", icon: PackageCheck },
  en_punto: { tone: "info", label: "En el punto del courier", icon: MapPin },
  por_retirar: { tone: "info", label: "Listo para retiro", icon: Warehouse },
  retirado: { tone: "success", label: "Retirado bodega", icon: Warehouse },
};

export function ShipStatusBadge({ shipment }: { shipment: ShipmentFacts }) {
  const view = shipmentView(shipment);
  const s = SHIP_VIEW[view];
  return <Badge tone={s.tone} icon={s.icon}>{viewLabel(view, shipment.carrier)}</Badge>;
}

/** Alto de la fila según cuántos productos lleva (la tabla lo usa cuando la lista es muy larga). */
const productLines = (s: Shipment) => (s.products ? s.products.split(" · ").length : 1);
const rowHeight = (s: Shipment) => (productLines(s) > 2 ? productLines(s) * 18 + 13 : 40);

type Filter = "todos" | ShipmentView;
/** Los pasos que se eligen en el envío, en el orden en que avanza. */
type Step = ShipmentStatus | "en_punto";
const STEPS: Step[] = ["no_despachado", "en_punto", "en_camino", "entregado", "no_entregado"];

export function Shipments({ route }: { route: Route }) {
  const backend = useBackend();
  const { can } = useSession();
  const [rows, setRows] = useState<Shipment[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Shipment | "nuevo" | null>(null);
  const filter = (route.query.get("estado") as Filter) || "todos";
  const load = () => backend.shipments().then(setRows).catch((e) => setErr(errorMessage(e)));
  useEffect(() => { void load(); }, [backend]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const u = route.query.get("ver");
    if (u && rows) { const s = rows.find((x) => x.uid === u); if (s) setEditing(s); }
  }, [route, rows]);
  const count = (s: ShipmentView) => rows?.filter((r) => shipmentView(r) === s).length ?? 0;
  // El punto del courier toma el nombre del courier que más usa el negocio («Punto Blue» con Bluexpress).
  const mainCarrier = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of rows ?? []) if (r.carrier && !isPickupCarrier(r.carrier) && !["no_despachado", "anulado"].includes(shipmentView(r))) n.set(r.carrier, (n.get(r.carrier) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [rows]);
  const label = (k: ShipmentView) => (k === "en_punto" ? pointLabel(mainCarrier) : SHIP_VIEW[k].label);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    // Los anulados no se mezclan con los que cuentan: tienen su propia vista.
    return (rows ?? []).filter((r) => (filter === "todos" ? !r.voided_at || !!q : shipmentView(r) === filter)
      && (!q || [r.number, r.tracking, r.carrier, r.first_name, r.last_name, r.customer_name, r.commune, r.sale_number, r.products].join(" ").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").includes(q)));
  }, [rows, filter, query]);

  const cols: Column<Shipment>[] = [
    { key: "n", header: "Envío", width: "7.5rem", render: (s) => <span className="flex flex-col"><span className="font-mono text-[12.5px]">{s.number}</span>{s.sale_number && <span className="font-mono text-xs text-muted">{s.sale_number}</span>}</span> },
    { key: "d", header: "Destinatario", render: (s) => (
      <span className="flex flex-col">
        <span className="font-medium text-ink">{[s.first_name, s.last_name].filter(Boolean).join(" ") || s.customer_name || "—"}</span>
        <span className="text-xs text-muted">{[s.address, s.commune].filter(Boolean).join(", ") || s.phone || ""}</span>
      </span>
    ) },
    { key: "p", header: "Productos", width: "minmax(10rem,15rem)", render: (s) => s.products
      ? <span className={cx("flex min-w-0 flex-col text-[13px] leading-snug text-ink", productLines(s) > 2 && "py-1")}>{s.products.split(" · ").map((p, i) => <span key={i} className="truncate" title={p}>{p}</span>)}</span>
      : <span className="text-faint">—</span> },
    { key: "a", header: "Agencia y seguimiento", render: (s) => <span className="flex flex-col"><span className="text-ink">{s.carrier ?? "—"}</span><span className="font-mono text-xs text-muted">{s.tracking ?? "Sin número"}</span></span> },
    { key: "f", header: "Enviado", width: "6.5rem", render: (s) => <span className="num text-muted">{s.shipped_on ? formatDate(s.shipped_on) : "—"}</span> },
    { key: "r", header: "Recibido", width: "6.5rem", render: (s) => <span className="num text-muted">{s.delivered_on ? formatDate(s.delivered_on) : "—"}</span> },
    { key: "e", header: "Estado", width: "11rem", render: (s) => <span className="flex min-w-0 flex-col gap-0.5"><ShipStatusBadge shipment={s} />{(s.void_reason || s.spare_of) && <span className="truncate text-[11px] text-muted" title={s.void_reason ?? undefined}>{s.void_reason ?? `sobra: cuenta ${s.spare_of}`}</span>}</span> },
  ];

  return (
    <div className="anim-in">
      <PageHeader title="Envíos" subtitle="A quién le enviaste, por qué agencia, con qué número de seguimiento y en qué va cada despacho."
        actions={can("ventas.crear") && <span className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={FileText} onClick={() => navigate("/ventas/nueva?doc=guia")}>Realizar guía de despacho</Button>
          <Button icon={Plus} onClick={() => setEditing("nuevo")}>Nuevo envío</Button>
        </span>} />
      {err && <Notice tone="danger">{err}</Notice>}
      {!rows ? <Spinner /> : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-8">
            {SHIPMENT_VIEWS.filter((k) => k !== "anulado").map((k) => (
              <Kpi key={k} label={label(k)} value={String(count(k))} tone={count(k) ? SHIP_VIEW[k].tone : undefined} icon={SHIP_VIEW[k].icon}
                onClick={() => navigate(filter === k ? "/envios" : `/envios?estado=${k}`, { replace: true })} />
            ))}
          </div>
          <Tabs value={filter} onChange={(f) => navigate(f === "todos" ? "/envios" : `/envios?estado=${f}`, { replace: true })}
            tabs={[{ value: "todos", label: "Todos", count: rows.filter((r) => !r.voided_at).length }, ...SHIPMENT_VIEWS.map((k) => ({ value: k, label: label(k), count: count(k) }))]} />
          <Field aria-label="Buscar envíos" leading={<Search size={15} />} placeholder="Número, seguimiento, nombre, comuna o producto" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-md" />
          <DataTable label="Envíos" columns={cols} rows={shown} rowKey={(s) => s.uid} rowHeight={rowHeight} onOpen={(s) => setEditing(s)}
            empty={<EmptyState icon={Truck} title={rows.length ? "Sin envíos en esta vista" : "Aún no registras envíos"}>Crea uno aquí o desde una venta con «Crear envío».</EmptyState>} />
        </div>
      )}
      {editing && (
        <ShipmentDrawer shipment={editing === "nuevo" ? null : editing} onClose={() => { setEditing(null); if (route.query.get("ver")) navigate("/envios", { replace: true }); }}
          onSaved={() => { setEditing(null); void load(); }} />
      )}
    </div>
  );
}

/** Datos del destinatario a partir del cliente (el nombre de contacto si existe). */
export function recipientFromCustomer(c: Customer | null): Partial<ShipmentInput> {
  if (!c) return {};
  const person = c.contact_name || (c.kind === "persona" ? c.name : "");
  const [first, ...rest] = person.split(" ");
  return {
    first_name: first || (c.kind === "empresa" ? c.name : null), last_name: rest.join(" ") || null, phone: c.phone, email: c.email,
    address: c.address, commune: c.commune, city: c.city, region: c.region, delivery_mode: "domicilio",
  };
}

export function ShipmentDrawer({ shipment, preset, onClose, onSaved }: {
  shipment: Shipment | null; preset?: ShipmentInput & { sale_number?: string | null }; onClose: () => void; onSaved: (s: Shipment) => void;
}) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const init: ShipmentInput = shipment ? { ...shipment } : { status: "no_despachado", ...preset };
  const [f, setF] = useState<ShipmentInput>(init);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mailing, setMailing] = useState(false);
  const set = (patch: Partial<ShipmentInput>) => setF((x) => ({ ...x, ...patch }));
  const editable = can("ventas.crear") && !shipment?.voided_at;
  const pickup = isPickupCarrier(f.carrier);
  const [voiding, setVoiding] = useState<string | null>(null);
  // Lo elegido en «Estado»: dejado en el punto cuenta como su propio paso mientras no avance.
  const current: Step = f.status === "en_punto" || (f.status === "no_despachado" && f.dropped_on) ? "en_punto" : f.status;
  const saleNumber = shipment?.sale_number ?? preset?.sale_number;
  const num = (v: string): number | null => { const d = v.replace(/\D/g, ""); return d ? Number(d) : null; };
  const suggested = suggestSize(f.weight_g ?? null, f.length_cm && f.width_cm && f.height_cm ? [f.length_cm, f.width_cm, f.height_cm] : null);

  async function save() {
    setBusy(true); setErr(null);
    try {
      const s = await backend.saveShipment(shipment?.uid ?? null, f);
      toast("success", shipment ? `${s.number} actualizado.` : `${s.number} creado.`);
      onSaved(s);
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  async function voidIt() {
    if (!shipment || !voiding?.trim()) return;
    setBusy(true); setErr(null);
    try { const s = await backend.voidShipment(shipment.uid, voiding.trim()); toast("info", `${s.number} anulado: ya no cuenta como pendiente.`); onSaved(s); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <Drawer open onClose={onClose} width="w-[min(620px,100vw)]" title={shipment ? `Envío ${shipment.number}` : "Nuevo envío"}
      subtitle={saleNumber ? `Venta ${saleNumber}` : "Puedes registrarlo sin venta (ej. muestras o reposiciones)."}
      footer={editable && <><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button icon={Truck} onClick={save} disabled={busy}>{busy ? "Guardando…" : shipment ? "Guardar cambios" : "Crear envío"}</Button></>}>
      <div className="flex flex-col gap-6">
        {shipment?.voided_at && <Notice tone="info" icon={Ban} title="Envío anulado">{shipment.void_reason}. No cuenta como pendiente ni cambió el stock o los montos de la venta.</Notice>}
        {shipment?.spare_of && <Notice tone="warning" title={`La venta ya tiene el envío ${shipment.spare_of}`}>Este sigue abierto y sobra: anúlalo más abajo, con su motivo.</Notice>}
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Estado</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Estado del envío">
            {STEPS.filter((k) => !pickup || k === "no_despachado" || k === "entregado").map((k) => {
              // Cada opción se muestra como quedará el envío: con N° de seguimiento, «no despachado» es
              // «Envío creado»; en un retiro, «entregado» es «Retirado bodega». El punto del courier no
              // es un estado guardado: el envío sigue no despachado y queda la fecha en que se dejó.
              const view = shipmentView({ status: k, carrier: f.carrier, tracking: f.tracking });
              const s = SHIP_VIEW[view];
              const on = current === k;
              return (
                <button key={k} type="button" role="radio" aria-checked={on} disabled={!editable}
                  onClick={() => set(k === "en_punto" ? { status: "no_despachado", dropped_on: f.dropped_on || todayIso() } : k === "no_despachado" ? { status: k, dropped_on: null } : { status: k })}
                  className={cx("flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors",
                    on ? (s.tone === "success" ? "border-success bg-success-soft text-success" : s.tone === "warning" ? "border-warning bg-warning-soft text-warning" : s.tone === "info" ? "border-info bg-info-soft text-info" : "border-danger bg-danger-soft text-danger")
                      : "border-line text-muted hover:text-ink")}>
                  <s.icon size={16} aria-hidden /> {viewLabel(view, f.carrier)}
                </button>
              );
            })}
          </div>
          {current === "en_punto" && (
            <Field label="Cuándo se dejó en el punto" type="date" value={f.dropped_on ?? ""} onChange={(e) => set({ dropped_on: e.target.value || null })} className="max-w-[13rem]" />
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Destinatario</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre" optional value={f.first_name ?? ""} onChange={(e) => set({ first_name: e.target.value })} />
            <Field label="Apellido" optional value={f.last_name ?? ""} onChange={(e) => set({ last_name: e.target.value })} hint="Empresa: la razón social en nombre y «SpA», «Ltda.»… en apellido." />
            <Field label="Celular" optional inputMode="tel" value={f.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} placeholder="+56 9 1234 5678" />
            <Field label="Correo" optional type="email" value={f.email ?? ""} onChange={(e) => set({ email: e.target.value })} placeholder="cliente@empresa.cl" />
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Entrega</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de entrega">
            {([["domicilio", "A domicilio"], ["punto", "Retiro en punto del courier"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={f.delivery_mode === k} disabled={!editable} onClick={() => set({ delivery_mode: k })}
                className={cx("rounded-lg border px-3 py-2 text-sm font-medium transition-colors", f.delivery_mode === k ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-ink")}>{l}</button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label="Región" optional value={f.region ?? ""} onChange={(e) => set({ region: e.target.value })}
              options={[{ value: "", label: "—" }, ...REGIONS.map(([, n]) => ({ value: n, label: n })), ...(f.region && !REGIONS.some(([, n]) => n === f.region) ? [{ value: f.region, label: f.region }] : [])]} />
            <Field label="Comuna" optional value={f.commune ?? ""} onChange={(e) => set({ commune: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <Field label="Calle" optional value={f.street ?? ""} onChange={(e) => set({ street: e.target.value })} placeholder="Avenida Los Robles" />
            <Field label="Número" optional value={f.street_number ?? ""} onChange={(e) => set({ street_number: e.target.value })} placeholder="1801 o S/N" />
            <Field label="Depto / oficina" optional value={f.unit ?? ""} onChange={(e) => set({ unit: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Referencia" optional value={f.reference ?? ""} onChange={(e) => set({ reference: e.target.value })} placeholder="Ej. recepción, entre calles…" />
            <Field label="Ciudad" optional value={f.city ?? ""} onChange={(e) => set({ city: e.target.value })} />
          </div>
          {f.address && !f.street && <p className="text-xs text-muted">Dirección guardada: {f.address}</p>}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Paquete</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contenido" optional value={f.content ?? ""} onChange={(e) => set({ content: e.target.value })} placeholder="Ej. Registrador de temperatura RC-5+" />
            <Field label="Valor declarado" optional inputMode="numeric" leading="$" value={f.declared_value_minor ?? ""} onChange={(e) => set({ declared_value_minor: num(e.target.value) })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Peso (g)" optional inputMode="numeric" value={f.weight_g ?? ""} onChange={(e) => set({ weight_g: num(e.target.value) })} />
            <Field label="Largo (cm)" optional inputMode="numeric" value={f.length_cm ?? ""} onChange={(e) => set({ length_cm: num(e.target.value) })} />
            <Field label="Ancho (cm)" optional inputMode="numeric" value={f.width_cm ?? ""} onChange={(e) => set({ width_cm: num(e.target.value) })} />
            <Field label="Alto (cm)" optional inputMode="numeric" value={f.height_cm ?? ""} onChange={(e) => set({ height_cm: num(e.target.value) })} />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Select label="Talla" optional value={f.size ?? ""} onChange={(e) => set({ size: (e.target.value || null) as ShipmentSize | null })}
              options={[{ value: "", label: "—" }, { value: "XS", label: "XS · hasta 0,5 kg" }, { value: "S", label: "S · hasta 3 kg o 20×20×30" }, { value: "M", label: "M · hasta 6 kg o 30×30×25" }, { value: "L", label: "L · hasta 20 kg o 70×70×70" }]} />
            {suggested && suggested !== f.size && <Button size="sm" variant="ghost" onClick={() => set({ size: suggested })}>Usar talla sugerida: {suggested}</Button>}
          </div>
          <Checkbox label="No contiene mercancías peligrosas" hint="Ácidos, alcoholes, combustibles, explosivos, material radiactivo o aerosoles." checked={!!f.no_dangerous} onChange={(v) => set({ no_dangerous: v })} />
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Transporte</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col">
              <Field label="Agencia" optional list="nucleo-agencias" value={f.carrier ?? ""} onChange={(e) => set({ carrier: e.target.value })} placeholder="Ej. Bluexpress" />
              <datalist id="nucleo-agencias">{CARRIERS.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <Field label="N.º de orden de transporte o seguimiento" optional value={f.tracking ?? ""} onChange={(e) => set({ tracking: e.target.value })}
              suffix={f.tracking ? <button type="button" aria-label="Copiar número" className="text-muted hover:text-ink" onClick={async () => {
                try { await navigator.clipboard.writeText(f.tracking!); toast("success", "Número copiado: pégalo en el sitio de la agencia."); } catch { /* sin portapapeles */ }
              }}><Copy size={14} /></button> : undefined} />
            <Field label="Servicio" optional value={f.service ?? ""} onChange={(e) => set({ service: e.target.value })} placeholder="Ej. 48 horas, express" />
            <Field label="Punto de origen" optional value={f.origin_point ?? ""} onChange={(e) => set({ origin_point: e.target.value })} placeholder="Ej. Punto Blue Express Market Plaza Ñuñoa" />
            <Field label="Costo pagado al courier" optional inputMode="numeric" leading="$" value={f.cost_minor ?? ""} onChange={(e) => set({ cost_minor: num(e.target.value) })} />
            <Field label="N.º de transacción del pago" optional value={f.payment_ref ?? ""} onChange={(e) => set({ payment_ref: e.target.value })} />
            <Field label="Cuándo se envió" type="date" optional value={f.shipped_on ?? ""} onChange={(e) => set({ shipped_on: e.target.value || null })} hint="Vacío: hoy, al marcarlo en camino." />
            <Field label="Cuándo se recibió" type="date" optional value={f.delivered_on ?? ""} onChange={(e) => set({ delivered_on: e.target.value || null })} hint="Vacío: hoy, al marcarlo entregado." />
          </div>
        </fieldset>
        <TextArea label="Notas" optional rows={2} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} placeholder="Ej. dejar en conserjería; problema: dirección incompleta…" />
        {shipment && editable && shipment.status !== "entregado" && (voiding === null
          ? <div><Button size="sm" variant="ghost" icon={Ban} onClick={() => setVoiding("")}>Anular este envío</Button></div>
          : (
            <div className="flex flex-col gap-3 rounded-lg border border-line p-4">
              <Field label="Por qué se anula" value={voiding} onChange={(e) => setVoiding(e.target.value)} placeholder="Ej. se registró dos veces" hint="Queda guardado con su motivo. No cambia el stock ni los montos de la venta." data-autofocus />
              <div className="flex gap-2"><Button size="sm" variant="danger" icon={Ban} onClick={voidIt} disabled={busy || voiding.trim().length < 3}>Anular envío</Button><Button size="sm" variant="ghost" onClick={() => setVoiding(null)}>No anular</Button></div>
            </div>
          ))}
        <div className="flex flex-wrap gap-2">
          {shipment?.sale_uid && <Button variant="ghost" icon={Clock3} onClick={() => navigate(`/ventas/${shipment.sale_uid}`)}>Ver la venta {shipment.sale_number}</Button>}
          {shipment && <Button variant="secondary" icon={Mail} onClick={() => setMailing(true)}>Avisar al cliente por correo</Button>}
        </div>
        {shipment && (
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Etiqueta y comprobantes del envío</h3>
            <AttachmentsPanel link={{ entity: "envio", uid: shipment.uid }} />
            {shipment.sale_uid && <p className="text-xs text-muted">La factura o boleta queda en la venta {shipment.sale_number}; desde ahí se ve este envío.</p>}
          </section>
        )}
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
      {mailing && shipment && <MailComposer kind="envio" reference={shipment.uid} onClose={() => setMailing(false)} />}
    </Drawer>
  );
}

/** Talla sugerida con los límites de Bluexpress (igual que `ship_ops::suggest_size`). */
export function suggestSize(weightG: number | null, dims: [number, number, number] | null): ShipmentSize | null {
  if (weightG == null && !dims) return null;
  const sorted = (d: number[]) => [...d].sort((x, y) => x - y);
  const fits = (max: [number, number, number]) => !dims || sorted(dims).every((x, i) => x <= sorted(max)[i]!);
  const w = weightG ?? 0;
  if (w <= 500 && (!dims || (Math.max(...dims) <= 25 && Math.min(...dims) <= 10))) return "XS";
  const sizes: [ShipmentSize, number, [number, number, number]][] = [["S", 3000, [20, 20, 30]], ["M", 6000, [30, 30, 25]], ["L", 20000, [70, 70, 70]]];
  for (const [n, kg, d] of sizes) if (w <= kg && fits(d)) return n;
  return null;
}
