// Configuración → Asistente → «Lo que el asistente sabe del negocio» (D-ASIST-08): notas cortas que
// acompañan cada conversación, para no explicarle de nuevo cómo trabaja el negocio. La persona las
// escribe y aprueba; el asistente y Claude solo pueden proponer, y lo propuesto no rige hasta que
// ella lo acepta aquí. Los botones son de la persona.
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Check, X } from "lucide-react";
import { errorMessage, useBackend, type BusinessNotes } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Notice, Spinner, TextArea } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { refreshAssistant } from "../../assistant/store";

const EXAMPLE = [
  "- Despachamos por Bluexpress desde la bodega; talla S hasta 16 equipos y M desde 17.",
  "- El retiro en bodega es de lunes a viernes, de 9 a 16 horas, con la factura pagada.",
  "- A los clientes se les trata de usted; mensajes de una o dos líneas, sin emojis.",
  "- Sin pago no se despacha, salvo clientes con crédito aprobado.",
].join("\n");

export function NotesCard() {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const editable = can("config.editar");
  const [view, setView] = useState<BusinessNotes | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((v: BusinessNotes, keepDraft = false) => { setView(v); if (!keepDraft) setText(v.text); }, []);
  useEffect(() => { backend.assistantNotes().then((v) => apply(v)).catch((e) => setErr(errorMessage(e))); }, [backend, apply]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!view) return <Spinner />;

  const dirty = text.trim() !== view.text;
  const left = view.max_chars - text.length;
  const run = async (f: () => Promise<BusinessNotes>, ok: string, keepDraft = false) => {
    setBusy(true);
    try { apply(await f(), keepDraft); await refreshAssistant(backend); toast("success", ok); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const resolve = (id: number, accept: boolean) => {
    if (dirty) { toast("danger", "Guarda primero lo que estás escribiendo en las notas."); return; }
    void run(() => backend.assistantNoteResolve(id, accept), accept ? "Nota aprobada: el asistente la tendrá en cuenta desde la próxima conversación." : "Nota descartada.");
  };

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><BookOpen size={17} aria-hidden />Lo que el asistente sabe del negocio</span>}
      subtitle="Cómo trabaja tu negocio, en frases cortas. El asistente lo lee al empezar cada conversación, así no tienes que explicárselo de nuevo."
      actions={view.pending.length ? <Badge tone="warning">{view.pending.length} por revisar</Badge> : undefined}
    >
      <div className="flex flex-col gap-5">
        {view.pending.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-sm font-semibold text-ink">Notas propuestas ({view.pending.length})</h4>
            <p className="text-[13px] text-muted">Las propuso el asistente o Claude mientras trabajaba. No se usan hasta que las apruebes.</p>
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {view.pending.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-[13px]">
                  <span className="min-w-0 flex-1"><span className="text-ink">{p.text}</span> <span className="text-xs text-faint">· {p.by}</span></span>
                  {editable && (
                    <span data-agent-human className="flex gap-2">
                      <Button size="sm" variant="secondary" icon={Check} disabled={busy} onClick={() => resolve(p.id, true)}>Aprobar</Button>
                      <Button size="sm" variant="ghost" icon={X} disabled={busy} onClick={() => resolve(p.id, false)}>Descartar</Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <TextArea label="Notas del negocio" value={text} onChange={(e) => setText(e.target.value)} rows={10} disabled={!editable} placeholder={EXAMPLE}
          hint={`${left >= 0 ? `Quedan ${left.toLocaleString("es-CL")} caracteres` : `Sobran ${(-left).toLocaleString("es-CL")} caracteres`}. Escribe costumbres y datos que valen siempre; lo del día va en la conversación. No anotes claves ni números de cuenta.`} />
        {editable && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">Estas notas viajan al proveedor del modelo en cada conversación, igual que el resto de lo que el asistente lee.</p>
            <span data-agent-human><Button disabled={busy || !dirty || left < 0} onClick={() => void run(() => backend.assistantNotesSave(text), "Notas guardadas: rigen desde la próxima conversación.")}>Guardar notas</Button></span>
          </div>
        )}
      </div>
    </Card>
  );
}
