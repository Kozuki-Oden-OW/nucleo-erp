// Configuración → Claude: lo que el negocio le presta al agente (Claude y el asistente de NÚCLEO).
// El agente no tiene usuario propio: trabaja con la sesión de quien tiene NÚCLEO abierto y solo
// dentro de esta delegación. La cambia una persona; el backend rechaza al agente si lo intenta.
import { useEffect, useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { errorMessage, useBackend, type AgentDelegation, type AgentDelegationInput } from "../../data";
import { formatDate, todayIso } from "../../lib/format";
import { useSession } from "../../lib/session";
import { MoneyField } from "../../ui/doc";
import { Badge, Button, Card, Field, Notice, Segmented, Spinner, cx } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { GROUPS } from "./Users";

/** Lo que se edita en pantalla, a partir de la delegación guardada. */
export function draftOf(v: AgentDelegation): AgentDelegationInput {
  return {
    permissions: v.all_permissions ? null : v.permissions.filter((p) => p.delegated).map((p) => p.code).sort(),
    max_sale_minor: v.max_sale_minor, max_collect_minor: v.max_collect_minor, max_spend_minor: v.max_spend_minor,
    expires_on: v.expires_on,
  };
}

/** Resumen de una línea, para leer la delegación sin abrir la lista. */
export function delegationSummary(v: AgentDelegation): string {
  if (v.expired) return "Vencida: el agente no puede hacer nada";
  const delegable = v.permissions.filter((p) => p.delegable).length;
  const given = v.permissions.filter((p) => p.delegated).length;
  const perms = v.all_permissions ? "Todo lo que puede el usuario" : `${given} de ${delegable} permisos`;
  const caps = [v.max_sale_minor, v.max_collect_minor, v.max_spend_minor].filter((c) => c !== null).length;
  return [perms, caps ? `${caps} ${caps === 1 ? "tope" : "topes"}` : "sin topes", v.expires_on ? `hasta el ${formatDate(v.expires_on)}` : "sin vencimiento"].join(" · ");
}

export function DelegationCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("usuarios.gestionar");
  const [v, setV] = useState<AgentDelegation | null>(null);
  const [d, setD] = useState<AgentDelegationInput | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    backend.agentDelegation().then((x) => { setV(x); setD(draftOf(x)); }).catch((e) => setErr(errorMessage(e)));
  }, [backend]);

  const grouped = useMemo(
    () => GROUPS.map(([g, label]) => [label, (v?.permissions ?? []).filter((p) => p.code.split(".")[0] === g)] as const).filter(([, ps]) => ps.length),
    [v],
  );

  if (err) return <Card title="Lo que el agente puede hacer en tu nombre"><Notice tone="danger">{err}</Notice></Card>;
  if (!v || !d) return <Card title="Lo que el agente puede hacer en tu nombre"><Spinner /></Card>;

  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(v));
  const delegable = v.permissions.filter((p) => p.delegable).map((p) => p.code);
  const set = (patch: Partial<AgentDelegationInput>) => setD({ ...d, ...patch });
  const toggle = (code: string, on: boolean) => {
    const cur = d.permissions ?? delegable;
    set({ permissions: (on ? [...cur, code] : cur.filter((c) => c !== code)).sort() });
  };
  const save = async () => {
    setBusy(true);
    try {
      const x = await backend.agentDelegationSet(d);
      setV(x); setD(draftOf(x));
      toast("success", "Delegación guardada.");
    } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Card
      title="Lo que el agente puede hacer en tu nombre"
      subtitle="Claude y el asistente de NÚCLEO no tienen usuario ni contraseña: trabajan con la sesión de quien tiene NÚCLEO abierto y solo dentro de lo que se les presta aquí. Nunca pueden más que esa persona."
      actions={v.expired ? <Badge tone="danger">Vencida</Badge> : <Badge tone={v.updated_by ? "info" : "neutral"}>{v.updated_by ? "Ajustada" : "La de siempre"}</Badge>}
    >
      <fieldset className="flex flex-col gap-6" disabled={!editable || busy}>
        {!v.expired && <p className="text-[13px] text-muted">Hoy rige: {delegationSummary(v).toLowerCase()}.</p>}
        {v.expired && <Notice tone="danger">La delegación venció el {formatDate(v.expires_on)}. El agente no puede hacer nada hasta que una persona cambie la fecha o la deje sin vencimiento.</Notice>}

        <section className="flex flex-col gap-2">
          <h4 className="text-[13px] font-medium">Hasta cuándo</h4>
          <div className="grid gap-3 md:grid-cols-3">
            <Field type="date" label="Vale hasta" optional min={todayIso()} value={d.expires_on ?? ""} onChange={(e) => set({ expires_on: e.target.value || null })}
              hint="Ese día todavía vale. Vacío = sin vencimiento." />
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h4 className="text-[13px] font-medium">Topes por operación</h4>
          <p className="text-xs text-muted">Lo que supere el tope lo hace la persona. Vacío = sin tope; $0 = el agente no hace esa operación. A ti no te limitan.</p>
          <div className="grid gap-3 md:grid-cols-3">
            <MoneyField label="Venta o documento tributario" value={d.max_sale_minor} onValue={(n) => set({ max_sale_minor: n })} placeholder="Sin tope"
              hint="Confirmar una venta o timbrar una factura, boleta, guía o nota." />
            <MoneyField label="Cobro" value={d.max_collect_minor} onValue={(n) => set({ max_collect_minor: n })} placeholder="Sin tope"
              hint="Registrar un pago recibido de un cliente." />
            <MoneyField label="Gasto o pago" value={d.max_spend_minor} onValue={(n) => set({ max_spend_minor: n })} placeholder="Sin tope"
              hint="Registrar un gasto o el pago de un gasto, una compra o un costo de importación." />
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <h4 className="text-[13px] font-medium">Permisos que se le prestan</h4>
          <div>
            <Segmented<"todos" | "lista">
              label="Permisos que se le prestan al agente"
              value={d.permissions === null ? "todos" : "lista"}
              onChange={(m) => set({ permissions: m === "todos" ? null : (d.permissions ?? delegable) })}
              options={[{ value: "todos", label: "Todo lo que puede el usuario" }, { value: "lista", label: "Solo lo que marque" }]}
            />
          </div>
          <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
            {grouped.map(([label, ps]) => (
              <div key={label}>
                <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
                <div className="flex flex-col gap-1.5">
                  {ps.map((p) => {
                    const on = p.delegable && (d.permissions === null || d.permissions.includes(p.code));
                    return (
                      <label key={p.code} className={cx("flex items-center gap-2 text-sm", (!p.delegable || d.permissions === null) && "opacity-70")}>
                        <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" disabled={!p.delegable || d.permissions === null} checked={on} onChange={(e) => toggle(p.code, e.target.checked)} />
                        <span>{p.description}{!p.delegable && <span className="text-xs text-muted"> · solo la persona</span>}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-muted">
            {v.updated_by ? `Última modificación: ${v.updated_by}${v.updated_at ? ` · ${formatDate(v.updated_at.slice(0, 10))}` : ""}. Cada cambio queda en la auditoría.` : "Nadie la ha cambiado: rige la delegación de siempre (todo lo del usuario, sin topes ni vencimiento)."}
          </span>
          <Button icon={ShieldCheck} disabled={!dirty || !editable || busy} onClick={() => void save()}>Guardar delegación</Button>
        </div>
      </fieldset>
      {!editable && <div className="mt-4"><Notice tone="warning">Solo un usuario con permiso para gestionar usuarios puede cambiar la delegación.</Notice></div>}
    </Card>
  );
}
