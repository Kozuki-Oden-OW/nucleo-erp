// «Resumen del día» en el Inicio: lo que el asistente le diría al dueño al llegar. Los datos los
// calcula NÚCLEO; el modelo de criterio los redacta una vez al día (o cuando se le pide).
import { useEffect, useRef, useState } from "react";
import { RefreshCw, Volume2 } from "lucide-react";
import { errorMessage, useBackend, type AssistantBrief } from "../data";
import { navigate } from "../lib/router";
import { Button, Card, Notice } from "../ui/kit";
import { AvatarView } from "../avatar/AvatarView";
import { clp, usd } from "./loop";
import { DEFAULT_PERSONA } from "./persona";
import { listen, refreshAssistant, useAssistant } from "./store";
import { canSpeak } from "./voice";

export function BriefCard() {
  const backend = useBackend();
  const a = useAssistant();
  const [brief, setBrief] = useState<AssistantBrief | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const asked = useRef(false);
  const st = a.status;

  const write = async () => {
    setBusy(true); setErr(null);
    try { setBrief(await backend.assistantBrief()); void refreshAssistant(backend); }
    catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!st?.configured || asked.current) return;
    asked.current = true;
    backend.assistantBriefToday().then((b) => { if (b) setBrief(b); else if (st.auto_brief) void write(); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backend, st?.configured]);

  if (!st?.configured) return null;
  const persona = st.persona ?? DEFAULT_PERSONA;
  return (
    <div className="mb-5">
      <Card title={<span className="inline-flex items-center gap-2.5"><AvatarView persona={persona} size={36} />Resumen del día de {persona.name}</span>}
        subtitle={brief ? <span className="num">Escrito a las {brief.created_at.slice(11, 16)} · costó {usd(brief.cost_nano)} ({clp(brief.cost_nano, st.usd_clp)})</span> : undefined}
        actions={
          <>
            {brief && canSpeak() && <Button size="sm" variant="ghost" icon={Volume2} onClick={() => listen(brief.text)}>Escuchar</Button>}
            <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => void write()} disabled={busy}>{busy ? "Escribiendo…" : brief ? "Actualizar" : "Escribir"}</Button>
            <Button size="sm" variant="subtle" onClick={() => navigate("/asistente")}>Conversar</Button>
          </>
        }>
        {err && <Notice tone="danger">{err}</Notice>}
        {brief ? <p className="max-w-[75ch] whitespace-pre-wrap text-sm leading-relaxed text-ink">{brief.text}</p>
          : !err && <p className="text-sm text-muted">{busy ? `${persona.name} está revisando el negocio…` : "Todavía no hay resumen de hoy."}</p>}
      </Card>
    </div>
  );
}
