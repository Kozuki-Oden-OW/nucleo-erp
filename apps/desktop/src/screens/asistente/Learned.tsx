// Lo que el asistente aprendió de un mensaje, y lo que quiere anotar por su cuenta: siempre a la
// vista en la conversación, para quitarlo o aprobarlo ahí mismo (D-ASIST-12).
import { BookMarked, Undo2 } from "lucide-react";
import { errorMessage, useBackend, type PendingNote } from "../../data";
import { navigate } from "../../lib/router";
import { useSession } from "../../lib/session";
import { Button, cx } from "../../ui/kit";
import { useToast } from "../../ui/overlay";
import { SECTIONS } from "../../assistant/memory";
import { resolveNote, undoLearned, type LearnedItem } from "../../assistant/store";

const partOf = (id: string) => SECTIONS.find((s) => s.id === id)?.label ?? "Memoria";

export function LearnedBubble({ id, item, busy }: { id: number; item: LearnedItem; busy: boolean }) {
  const backend = useBackend();
  const toast = useToast();
  const saved = item.rules.length > 0 || item.procedure;
  return (
    <div className={cx("mr-auto flex max-w-[92%] flex-col gap-1.5 rounded-xl border border-accent/30 bg-accent-soft px-3.5 py-2.5 text-[13px] text-ink", item.undone && "opacity-60")}>
      <p className="inline-flex items-center gap-1.5 font-semibold text-accent"><BookMarked size={15} aria-hidden />{item.undone ? "Quitado de mi memoria" : saved ? "Lo aprendí: rige desde ahora" : "No lo pude guardar"}</p>
      {item.rules.map((r) => <p key={r.text} className={cx(item.undone && "line-through")}>{r.text} <span className="text-xs text-muted">· {partOf(r.section)}{r.old ? ` · reemplaza a «${r.old}»` : ""}</span></p>)}
      {item.procedure && <p className={cx(item.undone && "line-through")}>Procedimiento «{item.procedure.title}», tal como lo escribiste. <span className="text-xs text-muted">· lo sigo cada vez que haga ese trabajo{item.procedure.before ? " · reemplaza al anterior" : ""}</span></p>}
      {item.failed.map((f) => <p key={f} className="text-xs text-warning">{f}</p>)}
      {!item.undone && (
        <div data-agent-human className="flex flex-wrap gap-1.5">
          {saved && <Button size="sm" variant="secondary" icon={Undo2} disabled={busy} onClick={() => undoLearned(backend, id).catch((e) => toast("danger", errorMessage(e)))}>Quitar</Button>}
          <Button size="sm" variant="ghost" onClick={() => navigate("/asistente/memoria")}>Ver mi memoria</Button>
        </div>
      )}
    </div>
  );
}

export function NoteBubble({ id, note, state }: { id: number; note: PendingNote; state: "espera" | "guardada" | "descartada" }) {
  const backend = useBackend();
  const toast = useToast();
  const { can } = useSession();
  const decide = (yes: boolean) => { resolveNote(backend, id, note.id, yes).catch((e) => toast("danger", errorMessage(e))); };
  return (
    <div className="mr-auto flex max-w-[92%] flex-col gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] text-ink">
      <p className="inline-flex items-center gap-1.5 font-semibold"><BookMarked size={15} aria-hidden />{state === "guardada" ? "Lo voy a recordar" : state === "descartada" ? "No lo anoté" : "¿Lo recuerdo para la próxima vez?"}</p>
      <p className={cx(state === "descartada" && "line-through text-muted")}>{note.text} <span className="text-xs text-muted">· {partOf(note.section || "negocio")}</span></p>
      {state === "espera" && (can("config.editar")
        ? <div data-agent-human className="flex gap-1.5"><Button size="sm" onClick={() => decide(true)}>Sí, recuérdalo</Button><Button size="sm" variant="ghost" onClick={() => decide(false)}>No</Button></div>
        : <p className="text-xs text-muted">Lo decide quien administra el negocio, en Asistente → Memoria.</p>)}
    </div>
  );
}
