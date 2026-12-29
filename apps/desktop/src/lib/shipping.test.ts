import { describe, expect, it } from "vitest";
import { SHIPMENT_VIEWS, isPickupCarrier, shipmentView, viewLabel } from "./shipping";

describe("estado de un envío tal como se muestra", () => {
  it("reconoce el retiro por el nombre de la agencia", () => {
    expect(isPickupCarrier("Retiro en bodega")).toBe(true);
    expect(isPickupCarrier("  retiro en tienda ")).toBe(true);
    expect(isPickupCarrier("Bluexpress")).toBe(false);
    expect(isPickupCarrier(null)).toBe(false);
  });

  it("un retiro está por retirar o retirado; lo demás conserva su estado", () => {
    expect(shipmentView({ status: "entregado", carrier: "Retiro en bodega" })).toBe("retirado");
    expect(shipmentView({ status: "entregado", carrier: "Bluexpress" })).toBe("entregado");
    expect(shipmentView({ status: "no_despachado", carrier: "Retiro en bodega" })).toBe("por_retirar");
    expect(shipmentView({ status: "en_camino", carrier: "Retiro en tienda" })).toBe("por_retirar");
    expect(shipmentView({ status: "anulado", carrier: "Bluexpress", tracking: "1" })).toBe("anulado");
    expect(shipmentView({ status: "en_camino", carrier: null })).toBe("en_camino");
  });

  it("con N° de seguimiento es «envío creado»; dejado en el punto, «en punto»", () => {
    const blue = { carrier: "Bluexpress", tracking: "2517113885" };
    expect(shipmentView({ status: "no_despachado", carrier: "Bluexpress" })).toBe("no_despachado");
    expect(shipmentView({ status: "no_despachado", ...blue })).toBe("envio_creado");
    expect(shipmentView({ status: "no_despachado", ...blue, dropped_on: "2026-12-14" })).toBe("en_punto");
    expect(shipmentView({ status: "en_punto", ...blue })).toBe("en_punto");
    // Cuando avanza, manda el estado guardado aunque conserve la fecha del punto.
    expect(shipmentView({ status: "en_camino", ...blue, dropped_on: "2026-12-14" })).toBe("en_camino");
    expect(shipmentView({ status: "entregado", ...blue, dropped_on: "2026-12-14" })).toBe("entregado");
    // Un retiro no pasa por el courier aunque tenga algo anotado como seguimiento.
    expect(shipmentView({ status: "no_despachado", carrier: "Retiro en bodega", tracking: "x" })).toBe("por_retirar");
  });

  it("los estados van en el orden en que avanza el envío, y el punto toma el nombre del courier", () => {
    expect(SHIPMENT_VIEWS).toEqual(["no_despachado", "no_entregado", "por_retirar", "envio_creado", "en_punto", "en_camino", "entregado", "retirado", "anulado"]);
    expect(viewLabel("en_punto", "Bluexpress")).toBe("Punto Blue");
    expect(viewLabel("en_punto", "Blue Express")).toBe("Punto Blue");
    expect(viewLabel("en_punto", "Starken")).toBe("En el punto del courier");
    expect(viewLabel("retirado")).toBe("Retirado bodega");
    expect(viewLabel("por_retirar")).toBe("Listo para retiro");
    expect(viewLabel("no_entregado")).toBe("Con problemas");
  });
});
