// Máquina de estados del avatar. Es TypeScript puro (sin dibujo): recibe lo que el asistente está
// haciendo de verdad y decide qué estado mostrar y con qué gesto. El avatar no simula trabajo: si el
// asistente no hace nada, está en reposo. La apariencia no decide nada del negocio (D-AVATAR-01).

export type AvatarState =
  | "offline" | "idle" | "thinking" | "analyzing" | "executing" | "waiting_approval"
  | "speaking" | "success" | "warning" | "error";

/** Lo que se sabe del asistente en este momento (sale de `assistant/store.ts`). */
export interface AvatarSignals {
  /** El asistente tiene llave y puede trabajar. */
  configured: boolean;
  busy: boolean;
  /** «pensando», «analizando», «esperando tu confirmación» o el nombre de la herramienta en uso. */
  doing: string;
  speaking: boolean;
  /** Hay una confirmación esperando a la persona. */
  confirming: boolean;
  /** El último trabajo terminó con error. */
  failed: boolean;
  /** En el último trabajo una herramienta falló o la persona rechazó un paso. */
  troubled: boolean;
  /** El último trabajo terminó bien hace un momento. */
  justDone: boolean;
}

/** Un estado a la vez. Lo que pide a la persona y lo que salió mal va primero, para que no se tape. */
export function avatarState(s: AvatarSignals): AvatarState {
  if (!s.configured) return "offline";
  if (s.confirming) return "waiting_approval";
  if (s.busy) {
    if (s.speaking) return "speaking";
    if (s.doing === "pensando" || !s.doing) return "thinking";
    if (s.doing === "analizando") return "analyzing";
    return "executing";
  }
  if (s.failed) return "error";
  if (s.speaking) return "speaking";
  if (s.troubled) return "warning";
  if (s.justDone) return "success";
  return "idle";
}

export type AvatarTone = "accent" | "warn" | "error" | "ok" | "dim";

/** El gesto de un estado: cómo se ven los ojos y cuánto se mueve. Lo interpreta cada modelo. */
export interface AvatarPose {
  /** Abertura de los ojos: 1 normal, menos es entrecerrado, más es muy abierto. */
  eyeOpen: number;
  /** Inclinación de los ojos en radianes: positivo, concentrado; negativo, amable. */
  eyeTilt: number;
  /** Ancho de los ojos: 1 normal. */
  eyeWide: number;
  /** Intensidad de las luces: 1 normal. */
  glow: number;
  tone: AvatarTone;
  /** Hacia dónde mira: al frente, recorriendo (lee o trabaja) o arriba (piensa). */
  look: "front" | "scan" | "up";
  /** Cuánto se mueve la cabeza: 1 es el balanceo de reposo. */
  sway: number;
  /** El anillo de actividad gira (está trabajando). */
  working: boolean;
  /** Lo que dice el indicador de texto. */
  label: string;
}

export const POSES: Record<AvatarState, AvatarPose> = {
  offline: { eyeOpen: 0.35, eyeTilt: 0, eyeWide: 1, glow: 0.25, tone: "dim", look: "front", sway: 0.3, working: false, label: "Sin conectar" },
  idle: { eyeOpen: 1, eyeTilt: -0.1, eyeWide: 1, glow: 1, tone: "accent", look: "front", sway: 1, working: false, label: "Disponible" },
  thinking: { eyeOpen: 0.8, eyeTilt: 0.06, eyeWide: 0.92, glow: 1.1, tone: "accent", look: "up", sway: 0.7, working: true, label: "Pensando" },
  analyzing: { eyeOpen: 0.62, eyeTilt: 0.16, eyeWide: 1.05, glow: 1.2, tone: "accent", look: "scan", sway: 0.5, working: true, label: "Analizando" },
  executing: { eyeOpen: 0.75, eyeTilt: 0.1, eyeWide: 1, glow: 1.25, tone: "accent", look: "scan", sway: 0.6, working: true, label: "Trabajando" },
  waiting_approval: { eyeOpen: 1.12, eyeTilt: -0.04, eyeWide: 1.04, glow: 1.3, tone: "warn", look: "front", sway: 0.35, working: false, label: "Espera tu permiso" },
  speaking: { eyeOpen: 1, eyeTilt: -0.12, eyeWide: 1, glow: 1.15, tone: "accent", look: "front", sway: 1.1, working: false, label: "Hablando" },
  success: { eyeOpen: 0.7, eyeTilt: -0.3, eyeWide: 1.06, glow: 1.2, tone: "ok", look: "front", sway: 0.9, working: false, label: "Listo" },
  warning: { eyeOpen: 0.9, eyeTilt: 0.05, eyeWide: 1, glow: 1.15, tone: "warn", look: "front", sway: 0.5, working: false, label: "Revisa esto" },
  error: { eyeOpen: 0.85, eyeTilt: 0.26, eyeWide: 0.9, glow: 1.2, tone: "error", look: "front", sway: 0.3, working: false, label: "Hubo un problema" },
};

/* ───── Parpadeo y mirada: pequeños movimientos que no se repiten igual ───── */

/** Generador de azar con semilla (para que las pruebas sean repetibles). */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface Blink { /** Segundo en que empieza. */ at: number; /** Cuánto dura, en segundos. */ dur: number }
/** El próximo parpadeo: entre 3 y 7 segundos después, de 120 a 250 ms; a veces uno doble. */
export function nextBlink(now: number, rand: () => number): Blink {
  const double = rand() < 0.12;
  return { at: now + (double ? 0.28 : 3 + rand() * 4), dur: 0.12 + rand() * 0.13 };
}
/** Cuánto cierra el párpado (0 abierto, 1 cerrado) en el segundo `t`. */
export function blinkAmount(b: Blink, t: number): number {
  const x = (t - b.at) / b.dur;
  return x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x) ** 0.7;
}

/* ───── Boca al hablar, modo 1: aproximada, con los avisos de la voz ───── */

/**
 * Nivel de voz entre 0 y 1. La voz del sistema no entrega el audio: se sigue con los avisos de
 * «palabra» cuando la voz los da (cada uno es un pulso que se apaga) y, si no llegan, con un ritmo
 * de sílabas que no se repite igual. No es sincronía fonética y no se presenta como tal.
 */
export function talkLevel(t: number, speaking: boolean, lastPulse: number): number {
  if (!speaking) return 0;
  const since = t - lastPulse;
  const pulse = since >= 0 && since < 0.6 ? Math.exp(-since * 9) : 0;
  const rhythm = 0.45 + 0.3 * Math.sin(t * 17.3) * Math.sin(t * 5.1 + 1.3) + 0.2 * Math.sin(t * 29.7 + 0.4);
  // Con pulsos recientes manda la voz; sin ellos, el ritmo.
  const withPulses = since < 0.6;
  return Math.max(0, Math.min(1, withPulses ? 0.25 + 0.75 * pulse : rhythm));
}
