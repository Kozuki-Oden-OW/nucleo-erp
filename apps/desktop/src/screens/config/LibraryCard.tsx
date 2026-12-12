// Flujos web y respuestas guardadas: lo que el negocio ya enseñó una vez y NÚCLEO repite por
// programa, para que el asistente gaste menos (D-AHORRO-01). La persona los revisa aquí: aprueba los
// flujos que pasan por controles como «Enviar a domicilio» y borra lo que ya no sirve.
import { useEffect, useState } from "react";
import { Workflow } from "lucide-react";
import { errorMessage, useBackend, type LibraryItem } from "../../data";
import { needsApproval, paramsOf, type FlowStep, type WebFlow } from "../../agent/webFlow";
import { useSession } from "../../lib/session";
import { Badge, Button, Card } from "../../ui/kit";
import { useToast } from "../../ui/overlay";

const stepLine = (s: FlowStep): string =>
  s.abrir !== undefined ? `abrir ${s.abrir}`
    : s.escribir !== undefined ? `escribir en «${s.escribir}»: ${s.texto ?? ""}${s.enter ? " + Enter" : ""}`
    : s.elegir !== undefined ? `elegir en «${s.elegir}»: ${s.opcion ?? ""}`
    : s.marcar !== undefined ? `marcar «${s.marcar}»`
    : s.clic !== undefined ? `clic en «${s.clic}»`
    : `esperar ${typeof s.esperar === "number" ? `${s.esperar} s` : `«${s.esperar ?? ""}»`}`;

export function LibraryCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [flows, setFlows] = useState<LibraryItem[] | null>(null);
  const [replies, setReplies] = useState<LibraryItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    backend.libraryList("flujo_web").then(setFlows).catch(() => setFlows([]));
    backend.libraryList("respuesta").then(setReplies).catch(() => setReplies([]));
  }, [backend]);
  if (!flows || !replies) return null;
  const run = async (f: () => Promise<void>) => { try { await f(); } catch (e) { toast("danger", errorMessage(e)); } };
  const approve = (name: string, yes: boolean) => run(async () => { setFlows(await backend.libraryApprove(name, yes)); toast("success", yes ? `Aprobaste el flujo «${name}».` : `Quitaste la aprobación de «${name}».`); });
  const removeFlow = (name: string) => run(async () => { setFlows(await backend.libraryDelete("flujo_web", name)); toast("success", `Se borró el flujo «${name}».`); });
  const removeReply = (name: string) => run(async () => { setReplies(await backend.libraryDelete("respuesta", name)); toast("success", `Se borró la respuesta «${name}».`); });

  return (
    <Card title={<span className="inline-flex items-center gap-2"><Workflow size={17} aria-hidden />Flujos y respuestas</span>}
      subtitle="Lo que el asistente ya hizo una vez y NÚCLEO repite solo: así cada tarea gasta menos.">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-ink">Flujos web ({flows.length})</h4>
          <p className="text-[13px] text-muted">
            Un trámite en un sitio (crear un envío, bajar una cartola) guardado paso a paso. NÚCLEO lo recorre en una sola llamada y se detiene antes de pagar, firmar, aceptar condiciones o borrar: eso lo decides tú cada vez. Si un flujo pasa por un control como «Enviar a domicilio» o «Guardar dirección», revisa sus pasos y apruébalo una vez.
          </p>
          {!flows.length ? <p className="text-[13px] text-faint">Aún no hay flujos. Se guardan cuando el asistente termina a mano un trámite que se repite.</p> : (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {flows.map((it) => {
                const f = it.body as unknown as WebFlow;
                const ask = needsApproval(f);
                return (
                  <li key={it.name} className="flex flex-col gap-2 px-3 py-2 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0"><strong className="text-ink">{it.name}</strong> <span className="text-muted">· {f.site} · {f.steps.length} pasos{it.about ? ` · ${it.about}` : ""}</span>{" "}
                        {ask.length > 0 && (f.aprobado ? <Badge tone="success">Aprobado</Badge> : <Badge tone="warning">Falta tu aprobación</Badge>)}</span>
                      <span data-agent-human className="flex flex-wrap gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setOpen(open === it.name ? null : it.name)}>{open === it.name ? "Ocultar pasos" : "Ver pasos"}</Button>
                        {editable && ask.length > 0 && <Button size="sm" variant={f.aprobado ? "ghost" : "secondary"} onClick={() => void approve(it.name, !f.aprobado)}>{f.aprobado ? "Quitar aprobación" : "Aprobar"}</Button>}
                        {editable && <Button size="sm" variant="ghost" onClick={() => void removeFlow(it.name)}>Borrar</Button>}
                      </span>
                    </div>
                    {open === it.name && (
                      <div className="rounded-lg bg-surface-2 p-3">
                        <p className="text-muted">Datos que usa: {paramsOf(f).join(", ") || "ninguno"}.{ask.length ? ` Controles que apruebas: ${ask.map((l) => `«${l}»`).join(", ")}.` : ""}</p>
                        <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-ink">{f.steps.map((s, i) => <li key={i}>{stepLine(s)}{s.opcional ? " (opcional)" : ""}</li>)}</ol>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h4 className="text-sm font-semibold text-ink">Respuestas guardadas ({replies.length})</h4>
          <p className="text-[13px] text-muted">Textos que se repiten en WhatsApp y en correo. El asistente indica cuál usar y con qué datos, sin volver a redactarlo; igual te muestra el texto antes de enviarlo.</p>
          {!replies.length ? <p className="text-[13px] text-faint">Aún no hay respuestas. Pídele al asistente que guarde un texto que vayas a repetir.</p> : (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {replies.map((it) => (
                <li key={it.name} className="flex flex-col gap-1 px-3 py-2 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0"><strong className="text-ink">{it.name}</strong> <span className="text-muted">· {String(it.body.canal || "ambos")}{it.about ? ` · ${it.about}` : ""}</span></span>
                    {editable && <span data-agent-human><Button size="sm" variant="ghost" onClick={() => void removeReply(it.name)}>Borrar</Button></span>}
                  </div>
                  <p className="whitespace-pre-wrap text-muted">{String(it.body.texto ?? "")}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
