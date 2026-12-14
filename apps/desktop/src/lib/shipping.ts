// Envíos: cuándo un envío es un retiro (el cliente pasa a buscar el pedido) y cómo se muestra su estado.
// El estado guardado sigue siendo uno de los cuatro de siempre; «Retirado» es cómo se ve un retiro ya
// entregado (D-ENVIO-02): así no cambia la base de datos ni lo que ya está anotado.
import type { ShipmentStatus } from "../data/types";

/** Nombre con que la Mesa de pedidos anota el retiro. */
export const PICKUP_CARRIER = "Retiro en bodega";
const PICKUP_NAMES = ["retiro en bodega", "retiro en tienda"];

/** La «agencia» dice que no hay courier: el cliente retira. */
export function isPickupCarrier(carrier: string | null | undefined): boolean {
  return PICKUP_NAMES.includes((carrier ?? "").trim().toLowerCase());
}

/** Estado tal como se muestra: los cuatro guardados más «retirado». */
export type ShipmentView = ShipmentStatus | "retirado";
export const SHIPMENT_VIEWS: ShipmentView[] = ["no_despachado", "en_camino", "entregado", "retirado", "no_entregado"];

export function shipmentView(s: { status: ShipmentStatus; carrier?: string | null }): ShipmentView {
  return s.status === "entregado" && isPickupCarrier(s.carrier) ? "retirado" : s.status;
}
