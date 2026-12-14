// Configuración → Asistente → «Memoria del asistente» (D-ASIST-08): lo que el asistente sabe del
// negocio sin que se lo expliquen de nuevo. Acompaña cada conversación. El asistente anota y borra
// líneas cuando la persona se lo pide en la conversación; aquí ella lee todo, lo corrige y aprueba o
// descarta lo que el asistente quiso anotar sin que se lo pidieran. Los botones son de la persona.
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Check, X } from "lucide-react";
import { errorMessage, useBackend, type BusinessNotes } from "../../data";
import { useSession } from "../../lib/session";
import { Badge, Button, Card, Notice, Spinner, TextArea } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { refreshAssistant } from "../../assistant/store";

const EXAMPLE = [
  "CÓMO TRABAJA EL NEGOCIO",
  "- Despachamos por Bluexpress desde la bodega; talla S hasta 16 equipos y M desde 17.",
  "- En los envíos, la garantía extendida va siempre desmarcada.",
  "",
  "LO QUE APRENDÍ HACIENDO LAS TAREAS",
  "- En Bluexpress el cupón se aplica en la página de pago.",
  "",
  "TAREAS Y RECORDATORIOS",
  "- Llamar al cliente el lunes por la factura pendiente.",
  "",
  "QUIÉN SOY Y CÓMO HABLO",
  "- A los clientes se les trata de usted; mensajes de una o dos líneas, sin emojis.",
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
  // El asistente puede anotar mientras esta pantalla está abierta: al cambiar los datos se relee,
  // sin pisar lo que la persona esté escribiendo.
  useEffect(() => {
    const again = () => { backend.assistantNotes().then((v) => setView((old) => { if (old && text.trim() === old.text) setText(v.text); return v; })).catch(() => undefined); };
    window.addEventListener("nucleo:datos", again);
    return () => window.removeEventListener("nucleo:datos", again);
  }, [backend, text]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!view) return <Spinner />;

  const dirty = text.trim() !== view.text;
  const left = view.max_chars - text.length;
  const run = async (f: () => Promise<BusinessNotes>, ok: string, keepDraft = false) => {
    setBusy(true);
    try { apply(await f(), keepDraft); await refreshAssistant(backend); toast("success", ok); } catch (e) { toast("danger", errorMessage(e)); } finally { setBusy(false); }
  };
  const resolve = (id: number, accept: boolean) => {
    if (dirty) { toast("danger", "Guarda primero lo que estás escribiendo en la memoria."); return; }
    void run(() => backend.assistantNoteResolve(id, accept), accept ? "Nota aprobada: el asistente la tendrá en cuenta desde la próxima conversación." : "Nota descartada.");
  };

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><BookOpen size={17} aria-hidden />Memoria del asistente</span>}
      subtitle="Lo que tu asistente sabe del negocio, lo que ha aprendido y sus tareas. Lo lee al empezar cada conversación, así no parte de cero. Él la va anotando cuando se lo pides («recuerda que…», «anota esta tarea»); aquí la ves completa y la corriges."
      actions={view.pending.length ? <Badge tone="warning">{view.pending.length} por revisar</Badge> : undefined}
    >
      <div className="flex flex-col gap-5">
        {view.pending.length > 0 && (
          <div className="flex flex-col gap-2">
            <h4 className="text-sm font-semibold text-ink">Notas propuestas ({view.pending.length})</h4>
            <p className="text-[13px] text-muted">El asistente quiso anotar esto sin que se lo pidieras. No se usa hasta que lo apruebes.</p>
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

        <TextArea label="Memoria" value={text} onChange={(e) => setText(e.target.value)} rows={14} disabled={!editable} placeholder={EXAMPLE}
          hint={`${left >= 0 ? `Quedan ${left.toLocaleString("es-CL")} caracteres` : `Sobran ${(-left).toLocaleString("es-CL")} caracteres`}. Una frase por línea, bajo su título. No anotes claves ni números de cuenta.${view.updated_by ? ` Último cambio: ${view.updated_by}.` : ""}`} />
        {editable && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">La memoria viaja al proveedor del modelo en cada conversación, igual que el resto de lo que el asistente lee.</p>
            <span data-agent-human><Button disabled={busy || !dirty || left < 0} onClick={() => void run(() => backend.assistantNotesSave(text), "Memoria guardada: rige desde la próxima conversación.")}>Guardar memoria</Button></span>
          </div>
        )}
      </div>
    </Card>
  );
}
