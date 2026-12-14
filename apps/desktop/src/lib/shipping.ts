// Envíos: cómo se muestra el estado de un envío. En la base hay cuatro estados (no despachado, en
// camino, entregado, no entregado); lo que la persona ve sale de esos cuatro más los hechos anotados
// (D-ENVIO-02 y D-ENVIO-03): si ya tiene N° de seguimiento, si ya se dejó en el punto del courier y si
// es un retiro. Así no cambia la base ni lo que ya está anotado.
import type { ShipmentStatus } from "../data/types";

/** Nombre con que la Mesa de pedidos anota el retiro. */
export const PICKUP_CARRIER = "Retiro en bodega";
const PICKUP_NAMES = ["retiro en bodega", "retiro en tienda"];

/** La «agencia» dice que no hay courier: el cliente retira. */
export function isPickupCarrier(carrier: string | null | undefined): boolean {
  return PICKUP_NAMES.includes((carrier ?? "").trim().toLowerCase());
}

/**
 * Estado tal como se muestra, en el orden en que avanza un envío:
 * rojo (no despachado, con problemas) → azul (envío creado, en el punto del courier) →
 * amarillo (en camino) → verde (entregado, retirado en bodega).
 */
export type ShipmentView = ShipmentStatus | "envio_creado" | "en_punto" | "retirado";
export const SHIPMENT_VIEWS: ShipmentView[] = ["no_despachado", "no_entregado", "envio_creado", "en_punto", "en_camino", "entregado", "retirado"];

/** Lo que hace falta de un envío para saber cómo se muestra. */
export interface ShipmentFacts { status: ShipmentStatus | "en_punto"; carrier?: string | null; tracking?: string | null; dropped_on?: string | null }

export function shipmentView(s: ShipmentFacts): ShipmentView {
  const pickup = isPickupCarrier(s.carrier);
  if (s.status === "entregado") return pickup ? "retirado" : "entregado";
  if (s.status === "en_camino" || s.status === "no_entregado") return s.status;
  if (s.status === "en_punto" || s.dropped_on) return "en_punto";
  return !pickup && (s.tracking ?? "").trim() ? "envio_creado" : "no_despachado";
}

/** Cómo se llama el punto del courier: en Bluexpress es un «Punto Blue». */
export function pointLabel(carrier: string | null | undefined): string {
  return /blue/i.test(carrier ?? "") ? "Punto Blue" : "En el punto del courier";
}

const LABELS: Record<Exclude<ShipmentView, "en_punto">, string> = {
  no_despachado: "No despachado", no_entregado: "Con problemas", envio_creado: "Envío creado",
  en_camino: "En camino", entregado: "Entregado", retirado: "Retirado bodega",
};
/** Nombre del estado para la persona. */
export function viewLabel(view: ShipmentView, carrier?: string | null): string {
  return view === "en_punto" ? pointLabel(carrier) : LABELS[view];
}
