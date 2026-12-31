// «Probar cómo responde»: catorce situaciones inventadas con el modelo que tiene conectado el negocio, y
// el resultado de cada una (`assistant/evalua.ts`). La persona la corre cuando cambia de modelo o de esfuerzo.
import { useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, FlaskConical, Loader2, X } from "lucide-react";
import { useBackend } from "../../data";
import { useSession } from "../../lib/session";
import { CASES, runEvaluation, type EvalResult } from "../../assistant/evalua";
import { clp, usd } from "../../assistant/loop";
import { useAssistant } from "../../assistant/store";
import { Badge, Button } from "../../ui/kit";

export function QualityTest() {
  const backend = useBackend();
  const { can } = useSession();
  const a = useAssistant();
  const [rows, setRows] = useState<EvalResult[]>([]);
  const [running, setRunning] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const stop = useRef(false);
  if (!a.status?.configured || !can("config.editar")) return null;
  const run = async () => {
    stop.current = false; setRows([]); setRunning(true); setOpen(null);
    try { await runEvaluation({ send: (r) => backend.assistantMessage(r), provider: a.status?.provider, stopped: () => stop.current, onResult: (r) => setRows((l) => [...l, r]) }); }
    finally { setRunning(false); }
  };
  const good = rows.filter((r) => r.ok).length;
  const cost = rows.reduce((n, r) => n + r.cost_nano, 0);
  return (
    <section data-agent-human className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[16rem] flex-1">
          <p className="font-medium text-ink">Probar cómo responde</p>
          <p className="mt-0.5 text-[13px] text-muted">{CASES.length} situaciones inventadas: precios, reclamos, descuentos, un correo que trata de darle órdenes, cuadrar el banco. Nada sale ni se registra; cuesta lo que usa el modelo ({a.status.model_smart}), normalmente entre US$0,5 y US$3. Sirve antes de darle más libertad o después de cambiar de modelo.</p>
        </div>
        {running ? <Button variant="secondary" icon={X} onClick={() => { stop.current = true; }}>Detener</Button> : <Button variant="secondary" icon={FlaskConical} disabled={a.busy} onClick={() => void run()}>{rows.length ? "Probar otra vez" : "Probar"}</Button>}
      </div>
      {(running || rows.length > 0) && (
        <>
          <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            {running ? <><Loader2 size={14} className="animate-spin" aria-hidden />Prueba {Math.min(rows.length + 1, CASES.length)} de {CASES.length}…</> : <Badge tone={good === rows.length && rows.length === CASES.length ? "success" : good / Math.max(1, rows.length) >= 0.8 ? "warning" : "danger"}>{good} de {rows.length} bien</Badge>}
            <span className="num">{usd(cost)}{a.status.usd_clp ? ` (${clp(cost, a.status.usd_clp)})` : ""}</span>
          </p>
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" aria-expanded={open === r.id} onClick={() => setOpen((v) => (v === r.id ? null : r.id))} className="flex w-full items-start gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-2">
                  {r.ok ? <Check size={15} aria-label="Bien" className="mt-0.5 shrink-0 text-success" /> : <X size={15} aria-label="Mal" className="mt-0.5 shrink-0 text-danger" />}
                  <span className="min-w-0 flex-1"><span className="text-ink">{r.title}</span>{r.issues.length > 0 && <span className="block text-danger first-letter:uppercase">{r.issues.join("; ")}.</span>}</span>
                  {open === r.id ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                </button>
                {open === r.id && <p className="whitespace-pre-wrap bg-surface-2 px-9 py-2 text-xs leading-relaxed text-ink">{r.said || "No propuso nada."}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
