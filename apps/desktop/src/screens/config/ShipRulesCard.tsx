// Configuración → Integraciones → Reglas de despacho (D-ENVIO-01): lo que no hay que preguntar en
// cada envío. Qué se declara como contenido, qué talla va según las unidades, qué datos exige el
// courier (si falta uno, el pedido queda detenido en la Mesa y se le pide al cliente) y con qué
// flujo se crea el envío en el sitio del courier. Las define la persona; el asistente las usa.
import { useCallback, useEffect, useState } from "react";
import { PackageCheck, Plus, Trash2 } from "lucide-react";
import { errorMessage, useBackend, type ShipRules } from "../../data";
import { useSession } from "../../lib/session";
import { Button, Card, Checkbox, Field, Notice, Select, Spinner } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

const FIELDS: [string, string][] = [["nombre", "Nombre de quien recibe"], ["apellido", "Apellido"], ["telefono", "Teléfono"], ["correo", "Correo"], ["region", "Región"], ["comuna", "Comuna"], ["calle", "Calle"], ["numero", "Número"], ["talla", "Talla del paquete"]];
const SIZES = ["XS", "S", "M", "L"].map((s) => ({ value: s, label: s }));

export function ShipRulesCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [saved, setSaved] = useState<ShipRules | null>(null);
  const [r, setR] = useState<ShipRules | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const apply = useCallback((x: ShipRules) => { setSaved(x); setR(structuredClone(x)); }, []);
  useEffect(() => { backend.shipRules().then(apply).catch((e) => setErr(errorMessage(e))); }, [backend, apply]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!r || !saved) return <Spinner />;

  const dirty = JSON.stringify(r) !== JSON.stringify(saved);
  const save = async () => {
    setBusy(true);
    try { apply(await backend.shipRulesSave({ ...r, sizes: r.sizes.filter((s) => s.up_to_units > 0) })); toast("success", "Reglas de despacho guardadas."); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const setSize = (i: number, patch: Partial<ShipRules["sizes"][number]>) => setR({ ...r, sizes: r.sizes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const toggle = (f: string, on: boolean) => setR({ ...r, required: on ? [...new Set([...r.required, f])] : r.required.filter((x) => x !== f) });

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><PackageCheck size={17} aria-hidden />Reglas de despacho</span>}
      subtitle="Lo que tu negocio hace igual en cada envío. Con esto el asistente no te pregunta la talla ni el contenido, y sabe desde que confirmas la venta si falta un dato para despachar."
    >
      <div className="flex flex-col gap-5">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Contenido que se declara" optional value={r.content} onChange={(e) => setR({ ...r, content: e.target.value })} placeholder="Datalogger" hint="Vacío: los productos de la venta." disabled={!editable} />
          <Field label="Courier" optional value={r.carrier} onChange={(e) => setR({ ...r, carrier: e.target.value })} placeholder="Bluexpress" disabled={!editable} />
          <Field label="Flujo del courier" optional value={r.flow} onChange={(e) => setR({ ...r, flow: e.target.value })} placeholder="bluexpress-envio" hint="El flujo guardado con que se crea el envío en su sitio." disabled={!editable} />
        </div>

        <div className="flex flex-col gap-3">
          <h4 className="text-sm font-semibold text-ink">Talla según las unidades de la venta</h4>
          {!r.sizes.length && <p className="text-[13px] text-faint">Sin regla: la talla sale del peso y las medidas del envío, o se indica en cada despacho. Ejemplo: hasta 16 unidades, S; hasta 60, M.</p>}
          {r.sizes.map((s, i) => (
            <div key={i} className="flex flex-wrap items-end gap-3">
              <div className="w-44"><Field label="Hasta (unidades)" inputMode="numeric" value={s.up_to_units ? String(s.up_to_units) : ""} onChange={(e) => setSize(i, { up_to_units: Number(e.target.value.replace(/\D/g, "")) || 0 })} disabled={!editable} /></div>
              <div className="w-28"><Select label="Talla" value={s.size} onChange={(e) => setSize(i, { size: e.target.value })} options={SIZES} disabled={!editable} /></div>
              {editable && <span data-agent-human><Button variant="ghost" icon={Trash2} onClick={() => setR({ ...r, sizes: r.sizes.filter((_, k) => k !== i) })}>Quitar</Button></span>}
            </div>
          ))}
          {editable && r.sizes.length < 6 && <span data-agent-human><Button variant="secondary" icon={Plus} onClick={() => setR({ ...r, sizes: [...r.sizes, { up_to_units: 0, size: "S" }] })}>Agregar tramo</Button></span>}
        </div>

        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-ink">Datos sin los que no se despacha</h4>
          <p className="text-[13px] text-muted">Si falta uno, el pedido queda detenido en la Mesa de pedidos con el dato marcado y el asistente se lo pide al cliente por WhatsApp o correo.</p>
          <div data-agent-human className="grid gap-x-6 gap-y-1 sm:grid-cols-3">
            {FIELDS.map(([f, label]) => <Checkbox key={f} label={label} checked={r.required.includes(f)} onChange={(v) => { if (editable) toggle(f, v); }} />)}
          </div>
        </div>

        <div data-agent-human className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-ink">Ventas de Mercado Libre</h4>
          <Checkbox label="También llevan número de serie" hint="Desmarcado, la Mesa de pedidos no pide las series de esas ventas. Las Full nunca esperan tu boleta: la emite Mercado Libre." checked={!!r.ml_serials} onChange={(v) => { if (editable) setR({ ...r, ml_serials: v }); }} />
        </div>

        {editable && <div className="flex justify-end"><span data-agent-human><Button disabled={busy || !dirty} onClick={() => void save()}>Guardar reglas</Button></span></div>}
      </div>
    </Card>
  );
}
