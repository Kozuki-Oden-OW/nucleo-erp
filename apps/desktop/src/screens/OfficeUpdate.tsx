// Modo oficina (D-OFICINA-03): si el computador central tiene otra versión de NÚCLEO, este
// computador puede copiarla con un botón. El programa viaja por el mismo canal cifrado de la
// oficina, se comprueba y reemplaza al de aquí; después NÚCLEO se reabre.
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Download, RefreshCw } from "lucide-react";
import { errorMessage, type OfficeUpdate as Update } from "../data";
import { office } from "../data/tauri";
import { Button, Notice } from "../ui/kit";

/** Cada cuánto se vuelve a comparar con el central mientras NÚCLEO está abierto. */
const EVERY_MS = 30 * 60 * 1000;

type Phase = "idle" | "bringing" | "ready";

/** Porcentaje traído, para mostrarlo sin decimales. */
export function percent(done: number, total: number): number {
  return total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
}

/**
 * `floating`: aviso flotante abajo a la derecha (dentro del negocio). Si no, un aviso en línea (en
 * la pantalla de entrada). No muestra nada mientras las versiones sean iguales o el central no
 * responda: comparar no debe estorbar el trabajo.
 */
export function OfficeUpdate({ floating = false }: { floating?: boolean }) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    const check = () => {
      if (busy.current) return;
      office.updateCheck().then((u) => { if (alive) setUpdate(u); }).catch(() => { /* central apagado o de una versión anterior */ });
    };
    check();
    const t = window.setInterval(check, EVERY_MS);
    let off: (() => void) | undefined;
    void listen<{ done: number; total: number }>("office://actualizacion", (e) => setPct(percent(e.payload.done, e.payload.total)))
      .then((u) => { if (alive) off = u; else u(); });
    return () => { alive = false; window.clearInterval(t); off?.(); };
  }, []);

  if (!update || hidden || (!update.available && !update.note)) return null;

  const bring = async () => {
    busy.current = true;
    setErr(null); setPct(0); setPhase("bringing");
    try {
      await office.updateApply();
      setPhase("ready");
    } catch (e) {
      setErr(errorMessage(e));
      setPhase("idle");
    } finally { busy.current = false; }
  };
  const restart = () => { void office.updateRestart().catch((e) => setErr(errorMessage(e))); };
  const versions = update.central_version === update.my_version
    ? `Los dos dicen versión ${update.my_version}, pero el programa del central es otro (más nuevo o más antiguo).`
    : `El central tiene la versión ${update.central_version} y este computador la ${update.my_version}.`;

  const body = (
    <Notice tone={phase === "ready" ? "success" : "info"} icon={phase === "ready" ? RefreshCw : Download} title={phase === "ready" ? "NÚCLEO quedó actualizado" : "El computador central tiene otra versión de NÚCLEO"}>
      <span className="flex flex-col gap-2">
        {phase === "ready"
          ? <span>Ya está la versión del computador central. Falta reabrir NÚCLEO: tendrás que entrar de nuevo con tu usuario.</span>
          : update.available
            ? <span>{versions} Para trabajar igual que en el central, copia su versión: tarda menos de un minuto y no cambia ningún dato.</span>
            : <span>{update.note}</span>}
        {phase === "bringing" && (
          <span className="flex flex-col gap-1" role="status" aria-live="polite">
            <span className="h-1.5 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct}%` }} /></span>
            <span className="text-xs text-muted">Trayendo el programa del computador central… {pct}%</span>
          </span>
        )}
        {err && <span className="text-danger">{err}</span>}
        <span data-agent-human className="flex flex-wrap gap-2">
          {phase === "ready"
            ? <Button size="sm" icon={RefreshCw} onClick={restart}>Reabrir NÚCLEO ahora</Button>
            : update.available && <Button size="sm" icon={Download} onClick={() => void bring()} disabled={phase === "bringing"}>{phase === "bringing" ? "Actualizando…" : "Actualizar a la versión del central"}</Button>}
          {phase !== "bringing" && <Button size="sm" variant="ghost" onClick={() => setHidden(true)}>Más tarde</Button>}
        </span>
      </span>
    </Notice>
  );
  return floating
    ? <div className="fixed bottom-4 right-4 z-40 w-[min(26rem,calc(100vw-2rem))] rounded-xl bg-surface shadow-pop">{body}</div>
    : body;
}
