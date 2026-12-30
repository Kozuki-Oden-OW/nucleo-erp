// El reloj del asistente en el computador central: los turnos de los especialistas y las respuestas
// automáticas. Va aparte del botón para que siga andando con la pantalla bloqueada (D-AG-26).
import { useEffect } from "react";
import { useBackend } from "../data";
import { isOfficeMode } from "../data/tauri";
import { tickAuto, tickShift } from "./store";

export function AssistantClock({ companyName, userName }: { companyName: string; userName: string }) {
  const backend = useBackend();
  useEffect(() => {
    if (backend.kind !== "tauri" || isOfficeMode()) return undefined;
    const tick = async () => {
      // Primero lo que espera un cliente; después, el turno que toque.
      if (!(await tickAuto(backend).catch(() => false))) await tickShift(backend, { company: companyName, user: userName });
    };
    const t = window.setInterval(() => void tick(), 60_000);
    const first = window.setTimeout(() => void tick(), 15_000);
    return () => { window.clearInterval(t); window.clearTimeout(first); };
  }, [backend, companyName, userName]);
  return null;
}
