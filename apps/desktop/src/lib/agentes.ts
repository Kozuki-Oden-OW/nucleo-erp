// Textos y pequeñas cuentas de la pantalla «Agentes» (centro de control de NÚCLEO Agéntico).
import type { Tone } from "../ui/kit";

/** Por tipo de salida, cómo se le dice a la persona. */
export const KIND_LABEL: Record<string, string> = {
  correo: "Enviar un correo", whatsapp: "Enviar un WhatsApp", cobranza: "Enviar la cobranza", compra: "Dejar una compra",
  sii_enviar: "Enviar al SII", sii_libro: "Enviar un libro al SII",
};

/** «Preguntar antes de …» por tipo de salida. */
export const ASK_LABEL: Record<string, string> = {
  correo: "enviar un correo", whatsapp: "enviar un WhatsApp", cobranza: "enviar la cobranza", compra: "dejar una compra en borrador",
};

export const MISSION_LABEL: Record<string, string> = {
  en_curso: "En curso", espera_aprobacion: "Espera tu aprobación", pausada: "En pausa", terminada: "Terminada", fallida: "Falló", cancelada: "Cancelada",
};
export const MISSION_TONE: Record<string, Tone> = {
  en_curso: "info", espera_aprobacion: "warning", pausada: "neutral", terminada: "success", fallida: "danger", cancelada: "neutral",
};
export const STEP_LABEL: Record<string, string> = {
  pendiente: "○", en_curso: "◐", hecho: "✓", fallido: "✗", omitido: "–", espera_aprobacion: "⏸", desconocido: "?",
};
export const SOURCE_LABEL: Record<string, string> = { persona: "Lo dijo una persona", correccion: "Corrección", documento: "De un documento", agente: "Lo propuso un agente" };

export const TEMPLATES = [
  { id: "cobranza", label: "Cobrar lo vencido (recordatorios por correo)" },
  { id: "seguimiento", label: "Seguir las cotizaciones sin respuesta" },
  { id: "reposicion", label: "Reponer lo que se agota (órdenes en borrador)" },
  { id: "pedidos", label: "Revisar los pedidos que esperan (OC sin venta, detenidos)" },
];

export const AUTONOMY = [
  { value: "propone", label: "Propone", hint: "En sombra: revisa y anota lo que haría, sin hacer nada. Sirve para conocerlo antes de darle trabajo." },
  { value: "aprobacion", label: "Con tu aprobación", hint: "Prepara todo y te lo deja en «Por aprobar». Nada sale sin tu sí." },
  { value: "solo", label: "Solo", hint: "Hace lo rutinario sin preguntar, siempre que los permisos del negocio no pidan aprobación para eso. Todo queda en el registro." },
];

const ASK_ALL = { correo: true, whatsapp: true, cobranza: true, compra: true };
export const PROFILES: { value: string; label: string; hint: string; ask?: Record<string, boolean> }[] = [
  { value: "prudente", label: "Prudente", hint: "NÚCLEO te pregunta antes de cada correo, WhatsApp, cobranza o compra que pida un agente.", ask: ASK_ALL },
  { value: "equilibrado", label: "Equilibrado", hint: "La cobranza (un recordatorio con plantilla fija y tope por ronda) sale sin preguntar; lo demás se pregunta.", ask: { ...ASK_ALL, cobranza: false } },
  { value: "autonomo", label: "Autónomo", hint: "No pregunta por correos, mensajes, cobranza ni compras en borrador. Sigue quedando todo anotado, y el SII se aprueba siempre.", ask: { correo: false, whatsapp: false, cobranza: false, compra: false } },
  { value: "personalizado", label: "A tu medida", hint: "Tú eliges qué se pregunta." },
];

/** Nanodólares a «US$1,23». */
export function usd(nano: number): string {
  const cents = Math.round(nano / 10_000_000);
  return `US$${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}

export function goalValue(unit: string, n: number): string {
  return unit === "pesos" ? `$${Math.round(n).toLocaleString("es-CL")}` : n.toLocaleString("es-CL");
}

export const when = (iso: string) => new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
