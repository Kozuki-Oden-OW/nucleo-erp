// Presencia del asistente en todo NÚCLEO: el botón con su cara (abajo a la derecha) y la
// confirmación de lo que no se deshace, que aparece en la sección donde esté la persona.
import { useEffect } from "react";
import { ShieldAlert } from "lucide-react";
import { useBackend } from "../data";
import { navigate } from "../lib/router";
import { Button } from "../ui/kit";
import { Dialog } from "../ui/overlay";
import { Face } from "./Face";
import { DEFAULT_PERSONA } from "./persona";
import { answer, bindAssistant, toolLabel, useAssistant } from "./store";

function argLines(args: Record<string, unknown>): [string, string][] {
  return Object.entries(args).filter(([, v]) => v !== null && v !== undefined && v !== "").slice(0, 14).map(([k, v]) => {
    // Los archivos adjuntos van uno por línea, con su carpeta: es lo que la persona tiene que mirar.
    if (k === "archivos" && Array.isArray(v) && v.every((x) => x && typeof x === "object")) {
      return ["archivos adjuntos", (v as Record<string, unknown>[]).map((x) => `${String(x.archivo ?? "")}  (carpeta «${String(x.carpeta ?? "")}»)`).join("\n")];
    }
    const s = typeof v === "string" ? v : JSON.stringify(v);
    return [k.replace(/_/g, " "), s.length > 600 ? `${s.slice(0, 600)}…` : s];
  });
}

export function AssistantDock({ company, onAssistantScreen }: { company: string; onAssistantScreen: boolean }) {
  const backend = useBackend();
  const a = useAssistant();
  useEffect(() => { void bindAssistant(backend, company); }, [backend, company]);
  const persona = a.status?.persona ?? DEFAULT_PERSONA;
  const c = a.confirm;
  return (
    <>
      {!onAssistantScreen && (
        <button type="button" onClick={() => navigate("/asistente")} aria-label={`Abrir a ${persona.name}, el asistente`}
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px] font-medium text-ink shadow-pop transition-transform hover:-translate-y-0.5 print:hidden">
          <Face persona={persona} size={36} speaking={a.speaking} />
          <span className="max-w-[40vw] truncate">{a.busy ? `${persona.name}: ${a.doing || "trabajando"}…` : persona.name}</span>
          {a.busy && <span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden />}
        </button>
      )}
      <Dialog open={!!c} onClose={() => answer(false)} size="md" title={<span className="inline-flex items-center gap-2"><ShieldAlert size={18} aria-hidden />{persona.name} necesita tu permiso</span>}>
        {c && (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-ink">Quiere <strong>{c.what}</strong>.</p>
            <dl className="max-h-[38vh] overflow-y-auto rounded-lg border border-line bg-surface-2 p-3 text-[13px]">
              {argLines(c.args).map(([k, v]) => (
                <div key={k} className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2 py-0.5">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 whitespace-pre-wrap break-words text-ink">{v}</dd>
                </div>
              ))}
              {!argLines(c.args).length && <p className="text-muted">Acción: {toolLabel(c.tool)}.</p>}
            </dl>
            {/* La decisión es de la persona: ni el asistente ni Claude pueden pulsar estos botones. */}
            <div data-agent-human className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => answer(false)}>No, cancelar</Button>
              <Button onClick={() => answer(true)}>Sí, permitir esta vez</Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
