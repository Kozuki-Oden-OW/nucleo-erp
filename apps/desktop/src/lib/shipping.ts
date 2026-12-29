// Envíos: cómo se muestra el estado de un envío. En la base hay cuatro estados (no despachado, en
// camino, entregado, no entregado); lo que la persona ve sale de esos cuatro más los hechos anotados
// (D-ENVIO-02 y D-ENVIO-03): si ya tiene N° de seguimiento, si ya se dejó en el punto del courier y si
// es un retiro. Un retiro tiene dos estados y nada más: por retirar o retirado. Así no cambia la base ni lo que ya está anotado.
import type { Shipment, ShipmentStatus } from "../data/types";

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
export type ShipmentView = ShipmentStatus | "envio_creado" | "en_punto" | "por_retirar" | "retirado";
export const SHIPMENT_VIEWS: ShipmentView[] = ["no_despachado", "no_entregado", "por_retirar", "envio_creado", "en_punto", "en_camino", "entregado", "retirado", "anulado"];

/** Lo que hace falta de un envío para saber cómo se muestra. */
export interface ShipmentFacts { status: ShipmentStatus | "en_punto"; carrier?: string | null; tracking?: string | null; dropped_on?: string | null }

export function shipmentView(s: ShipmentFacts): ShipmentView {
  const pickup = isPickupCarrier(s.carrier);
  if (s.status === "anulado") return "anulado";
  if (pickup) return s.status === "entregado" ? "retirado" : "por_retirar";
  if (s.status === "entregado") return "entregado";
  if (s.status === "en_camino" || s.status === "no_entregado") return s.status;
  if (s.status === "en_punto" || s.dropped_on) return "en_punto";
  return (s.tracking ?? "").trim() ? "envio_creado" : "no_despachado";
}

/** Sin despachar y sin nada que lo respalde: ni N° de seguimiento ni fecha en el punto del courier. */
export function isOpenShipment(s: Pick<Shipment, "status" | "tracking" | "dropped_on">): boolean {
  return s.status === "no_despachado" && !s.dropped_on && !(s.tracking ?? "").trim();
}
/** El envío que cuenta de una venta, entre los que no están anulados (los más nuevos primero): el
 * entregado; si no, el que ya salió o tiene N° de OT; después el retiro, y al final uno a medio
 * registrar (D-ENVIO-04). Otro paquete de la misma venta (`extra`) no reemplaza al principal. */
export function currentShipment<T extends Pick<Shipment, "status" | "tracking" | "dropped_on" | "carrier" | "extra">>(live: T[]): T | undefined {
  const main = live.filter((e) => !e.extra);
  return main.find((e) => e.status === "entregado") ?? main.find((e) => !isOpenShipment(e)) ?? main.find((e) => isPickupCarrier(e.carrier)) ?? main[0] ?? live[0];
}

/** Cómo se llama el punto del courier: en Bluexpress es un «Punto Blue». */
export function pointLabel(carrier: string | null | undefined): string {
  return /blue/i.test(carrier ?? "") ? "Punto Blue" : "En el punto del courier";
}

const LABELS: Record<Exclude<ShipmentView, "en_punto">, string> = {
  no_despachado: "No despachado", no_entregado: "Con problemas", envio_creado: "Envío creado",
  en_camino: "En camino", entregado: "Entregado", retirado: "Retirado bodega", por_retirar: "Listo para retiro", anulado: "Anulado",
};
/** Nombre del estado para la persona. */
export function viewLabel(view: ShipmentView, carrier?: string | null): string {
  return view === "en_punto" ? pointLabel(carrier) : LABELS[view];
}
