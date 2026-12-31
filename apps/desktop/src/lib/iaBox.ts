// Bandeja de la IA: rótulos y cálculos que no dependen de la pantalla.
import type { IaKind, IaProposal, IaSummaryRow, IaValue } from "../data";

export const KIND_LABEL: Record<IaKind, string> = {
  clasificar: "De qué trata",
  extraer: "Datos del mensaje",
  borrador: "Respuesta",
  sugerir_conciliacion: "Movimiento del banco",
  ficha_empresa: "Ficha del negocio",
};
export const SOURCE_LABEL: Record<string, string> = { correo: "Correo", whatsapp: "WhatsApp", web: "Web", banco: "Banco", prueba: "Prueba", sistema: "NÚCLEO" };
export const CATEGORY_LABEL: Record<string, string> = {
  cotizacion: "Pide cotización", pedido: "Hace un pedido", pago: "Avisa un pago", estado_pedido: "Pregunta por su pedido",
  consulta_producto: "Consulta por un producto", factura: "Factura o boleta", soporte: "Soporte", reclamo: "Reclamo",
  proveedor: "Proveedor que ofrece algo", spam: "Publicidad", otro: "Otro", documento: "Pide un documento", cierre: "Agradece, no espera respuesta",
};
export const REASON_LABEL: Record<string, string> = {
  equivocada: "No era eso", datos: "Datos incorrectos", tono: "El tono no es el nuestro", no_corresponde: "No había que hacer nada", otro: "Otro motivo",
};
export const STATUS_LABEL: Record<string, string> = { pendiente: "Pendiente", aprobada: "Aprobada", editada: "Corregida", rechazada: "Rechazada", descartada: "Reemplazada" };

export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const changed = (a: IaValue, b: IaValue): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** Hasta este nivel la IA no usó un modelo que redacta o interpreta (reglas, respuestas ya aprobadas, plantillas, parecido). */
export const NO_MODEL_MAX = 3;
const LEVELS = ["Reglas, sin modelo", "Respuesta ya aprobada", "Plantilla", "Parecida a una anterior"];
/** Cómo lo resolvió la IA. */
export const levelLabel = (level: number): string => LEVELS[level] ?? `Modelo (nivel ${level})`;

/** Texto que llegó, tal como se envió a la IA. */
export function requestText(p: IaProposal): string {
  const r = p.request;
  if (p.kind === "clasificar") return [r.asunto, r.texto].filter(Boolean).join("\n");
  if (p.kind === "extraer") return String(r.texto ?? "");
  if (p.kind === "borrador") return String(r.mensaje || r.intencion || "");
  if (p.kind === "sugerir_conciliacion") return `${r.movimiento?.fecha ?? ""} · ${r.movimiento?.tipo ?? ""} de $ ${Number(r.movimiento?.monto ?? 0).toLocaleString("es-CL")} · ${r.movimiento?.glosa ?? ""}`;
  return ((r.fuentes ?? []) as { titulo?: string; texto: string }[]).map((f) => `${f.titulo ? `${f.titulo}: ` : ""}${f.texto}`).join("\n\n");
}

/** Una línea por dato, para las listas que la persona edita como texto. */
export const toLines = (v: unknown): string => (Array.isArray(v) ? v.join("\n") : "");
export const fromLines = (t: string): string[] => t.split("\n").map((l) => l.trim()).filter(Boolean);

export interface BoxRates { calls: number; noModel: number | null; firstTry: number | null; resolved: number }
/** Porcentajes del resumen: cuánto se resolvió sin modelo y cuánto se aprobó sin corregir. */
export function rates(t: IaSummaryRow): BoxRates {
  const ok = t.calls - t.failed;
  const resolved = t.approved + t.edited + t.rejected;
  return {
    calls: t.calls,
    noModel: ok > 0 ? Math.round((t.no_model / ok) * 100) : null,
    firstTry: resolved > 0 ? Math.round((t.approved / resolved) * 100) : null,
    resolved,
  };
}
