// Configuración → Asistente: acceso a la memoria. La memoria misma se ve y se corrige en
// Asistente → Memoria (`screens/asistente/Memoria.tsx`), junto a la conversación donde se aprende.
import { BookOpen } from "lucide-react";
import { navigate } from "../../lib/router";
import { Badge, Button, Card } from "../../ui/kit";
import { useAssistant } from "../../assistant/store";
import { splitMemory } from "../../assistant/memory";

export function NotesCard() {
  const st = useAssistant().status;
  const n = Object.values(splitMemory(st?.notes ?? "")).reduce((x, l) => x + l.length, 0);
  const pending = st?.notes_pending ?? 0;
  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><BookOpen size={17} aria-hidden />Memoria del asistente</span>}
      subtitle="Las reglas que siempre aplica, cómo trabaja tu negocio, los procedimientos que le explicaste y las conversaciones de otros días. Aprende de lo que le explicas y lo aplica desde ese momento."
      actions={pending ? <Badge tone="warning">{pending} por revisar</Badge> : undefined}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" icon={BookOpen} onClick={() => navigate("/asistente/memoria")}>Abrir la memoria</Button>
        <p className="text-[13px] text-muted">{n ? `${n} ${n === 1 ? "línea anotada" : "líneas anotadas"}.` : "Todavía no hay nada anotado."}</p>
      </div>
    </Card>
  );
}
