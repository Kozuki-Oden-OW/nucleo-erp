import { describe, expect, it } from "vitest";
import { SHIPMENT_VIEWS, isPickupCarrier, shipmentView } from "./shipping";

describe("estado de un envío tal como se muestra", () => {
  it("reconoce el retiro por el nombre de la agencia", () => {
    expect(isPickupCarrier("Retiro en bodega")).toBe(true);
    expect(isPickupCarrier("  retiro en tienda ")).toBe(true);
    expect(isPickupCarrier("Bluexpress")).toBe(false);
    expect(isPickupCarrier(null)).toBe(false);
  });

  it("un retiro entregado es «retirado»; lo demás conserva su estado", () => {
    expect(shipmentView({ status: "entregado", carrier: "Retiro en bodega" })).toBe("retirado");
    expect(shipmentView({ status: "entregado", carrier: "Bluexpress" })).toBe("entregado");
    expect(shipmentView({ status: "no_despachado", carrier: "Retiro en bodega" })).toBe("no_despachado");
    expect(shipmentView({ status: "en_camino", carrier: null })).toBe("en_camino");
  });

  it("la lista de estados incluye los cuatro guardados y «retirado»", () => {
    expect(SHIPMENT_VIEWS).toEqual(["no_despachado", "en_camino", "entregado", "retirado", "no_entregado"]);
  });
});
