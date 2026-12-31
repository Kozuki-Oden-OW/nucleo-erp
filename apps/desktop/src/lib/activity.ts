// Actividad para el bloqueo por inactividad (App.tsx · InactivityLock).
//
// La pantalla se bloquea cuando nadie usa NÚCLEO durante los minutos que fija el negocio. Usar
// NÚCLEO no es solo mover el mouse en la ventana principal: también cuenta cuando Claude trabaja
// (cada llamada de herramienta) y cuando la persona usa el Navegador de NÚCLEO (otra ventana). Sin
// esto la pantalla se bloqueaba en medio de una tarea de Claude y todas sus llamadas fallaban con
// «Inicia sesión para continuar».

export const ACTIVITY_EVENT = "nucleo:actividad";

/** Avisa que NÚCLEO se está usando: reinicia la cuenta del bloqueo por inactividad. */
export function markActivity(): void {
  window.dispatchEvent(new Event(ACTIVITY_EVENT));
}

let inFlight = 0;

/** Trabajo de Claude en curso: mientras haya una llamada sin terminar, la pantalla no se bloquea. */
export const agentWork = {
  start(): void {
    inFlight += 1;
    markActivity();
  },
  end(): void {
    inFlight = Math.max(0, inFlight - 1);
    markActivity();
  },
  busy(): boolean {
    return inFlight > 0;
  },
};

/** Eventos de la ventana principal que cuentan como uso, además de {@link ACTIVITY_EVENT}. */
export const INPUT_EVENTS = ["mousemove", "mousedown", "keydown", "wheel", "touchstart"] as const;

/**
 * Llama a `onIdle` cuando pasan `ms` milisegundos sin actividad. `busy()` permite postergar el
 * bloqueo mientras haya trabajo en curso (por ejemplo, una llamada de Claude que todavía no
 * termina): se vuelve a revisar al cumplirse otro plazo. Devuelve la función para dejar de vigilar.
 */
export function watchIdle(ms: number, onIdle: () => void, busy: () => boolean = () => false): () => void {
  let timer = 0;
  const arm = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => (busy() ? arm() : onIdle()), ms);
  };
  INPUT_EVENTS.forEach((e) => window.addEventListener(e, arm, { passive: true }));
  window.addEventListener(ACTIVITY_EVENT, arm);
  arm();
  return () => {
    window.clearTimeout(timer);
    INPUT_EVENTS.forEach((e) => window.removeEventListener(e, arm));
    window.removeEventListener(ACTIVITY_EVENT, arm);
  };
}

/**
 * Pantalla bloqueada sin cerrar la sesión (D-AG-28): con las respuestas automáticas encendidas, NÚCLEO
 * sigue contestando y para usarlo se pide la clave igual. La marca sobrevive a un F5 y, mientras esté
 * puesta, Claude tampoco entra: para él, bloqueado es bloqueado.
 */
const VEIL_KEY = "nucleo:bloqueada";
export const veil = {
  on(): boolean { try { return window.sessionStorage.getItem(VEIL_KEY) === "1"; } catch { return false; } },
  set(v: boolean): void { try { if (v) window.sessionStorage.setItem(VEIL_KEY, "1"); else window.sessionStorage.removeItem(VEIL_KEY); } catch { /* sin almacenamiento: vale lo de la pantalla */ } },
};
