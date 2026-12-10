import { useState } from "react";
import { Landmark } from "lucide-react";
import { useBackend, errorMessage } from "../../data";
import { giroText, lookupSii, normalizeRut, type SiiTaxpayer } from "../../lib/rutLookup";
import { Badge, Button, Notice } from "../../ui/kit";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * «Consultar en el SII»: con el RUT del cliente trae de la consulta pública del SII (en el Navegador
 * de NÚCLEO) la razón social, el inicio de actividades y las actividades económicas, y deja elegir el
 * giro de la factura. Se usa solo cuando el cliente no envió sus datos.
 */
export function SiiRutPanel({ rut, name, giro, onUse }: { rut: string; name: string; giro: string; onUse: (patch: { name?: string; business_activity?: string }) => void }) {
  const backend = useBackend();
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [t, setT] = useState<SiiTaxpayer | null>(null);
  const valid = !!normalizeRut(rut);

  async function run() {
    setBusy(true); setErr(null); setT(null); setStep("");
    try { setT(await lookupSii(backend, rut, { onStep: setStep })); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); setStep(""); }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" icon={Landmark} onClick={run} disabled={!valid || busy}>{busy ? "Consultando el SII…" : "Consultar en el SII"}</Button>
        <span className="text-xs text-muted">{busy ? step : valid ? "Trae razón social y giro desde la consulta pública del SII." : "Escribe un RUT válido para consultarlo en el SII."}</span>
      </div>
      {err && <Notice tone="danger">{err}</Notice>}
      {t && (
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink">{t.name}</span>
            {t.small_business && <Badge tone="neutral">Empresa de menor tamaño</Badge>}
            {t.started === false && <Badge tone="danger">Sin inicio de actividades</Badge>}
          </div>
          <p className="text-muted">
            {t.started ? `Inicio de actividades el ${t.started_on ?? "—"}.` : "El SII no registra inicio de actividades: confirma con el cliente antes de facturarle."} Consultado el {t.consulted || "hoy"}.
          </p>
          {t.observation && <Notice tone="warning" title="Observación del SII">{t.observation}</Notice>}
          {fold(t.name) !== fold(name) && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted">La razón social en el SII es distinta a la de la ficha.</span>
              <Button variant="ghost" size="sm" onClick={() => onUse({ name: t.name })}>Usar la del SII</Button>
            </div>
          )}
          <div>
            <p className="mb-1 font-medium text-ink">Actividades económicas vigentes</p>
            {t.activities.length === 0 ? <p className="text-muted">El SII no muestra actividades vigentes.</p> : (
              <ul className="divide-y divide-line rounded-md border border-line">
                {t.activities.map((a) => {
                  const g = giroText(a.name);
                  const current = fold(g) === fold(giro);
                  return (
                    <li key={a.code} className="flex items-center gap-3 px-3 py-2">
                      <span className="flex-1">
                        <span className="block text-ink">{a.name}</span>
                        <span className="text-xs text-muted">{a.code} · desde {a.since}{g === t.giro ? " · la más antigua" : ""}</span>
                      </span>
                      {current ? <Badge tone="success">Giro actual</Badge> : <Button variant="ghost" size="sm" onClick={() => onUse({ business_activity: g })}>Usar como giro</Button>}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-1 text-xs text-muted">En la factura el giro va hasta 40 caracteres: se acorta sin cortar palabras.</p>
          </div>
          <p className="text-xs text-muted">El SII no publica la dirección: viene en la orden de compra del cliente o se le pide por correo.</p>
        </div>
      )}
    </div>
  );
}
