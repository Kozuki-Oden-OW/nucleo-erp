import { describe, expect, it } from "vitest";
import { askFromScreen, clampDock, screenHelp } from "./context";

describe("screenHelp", () => {
  it("propone lo que tiene sentido en cada pantalla", () => {
    expect(screenHelp(["ventas", "nueva"]).title).toBe("Nueva venta");
    expect(screenHelp(["ventas", "01a2"]).ideas[0]).toContain("esta venta");
    expect(screenHelp(["ventas"]).ideas.join(" ")).toContain("sin facturar");
    expect(screenHelp(["clientes", "01a2"]).ideas[0]).toContain("Analiza este cliente");
    expect(screenHelp(["inventario"]).ideas.join(" ")).toContain("WooCommerce");
    expect(screenHelp(["compras"]).ideas[0]).toContain("comprar");
    expect(screenHelp(["envios"]).ideas[0]).toContain("atrasados");
  });

  it("en una pantalla sin ayuda propia ofrece la general, y nunca queda vacía", () => {
    for (const p of [[], ["config", "claude"], ["remuneraciones"], ["algo-nuevo"]]) {
      const h = screenHelp(p);
      expect(h.ideas.length).toBeGreaterThanOrEqual(3);
    }
    for (const s of ["inicio", "ventas", "cotizaciones", "pedidos", "envios", "clientes", "productos", "inventario", "compras", "proveedores", "dinero", "gastos", "contabilidad", "analisis", "comex", "promociones", "documentos"]) {
      const h = screenHelp([s]);
      expect(h.ideas.length, s).toBeGreaterThanOrEqual(3);
      expect(new Set(h.ideas).size, s).toBe(h.ideas.length);
    }
  });
});

describe("askFromScreen", () => {
  it("le dice al asistente desde qué pantalla se le pide", () => {
    const ask = askFromScreen("  Analiza este cliente  ", ["clientes", "01a2"]);
    expect(ask.startsWith("Analiza este cliente\n")).toBe(true);
    expect(ask).toContain("ruta /clientes/01a2");
  });
});

describe("clampDock", () => {
  it("deja el avatar dentro de la ventana", () => {
    expect(clampDock(16, 16, 1366, 768)).toEqual({ right: 16, bottom: 16 });
    expect(clampDock(-50, -20, 1366, 768)).toEqual({ right: 8, bottom: 8 });
    // Arrastrado más allá del borde izquierdo o superior.
    expect(clampDock(5000, 5000, 1366, 768)).toEqual({ right: 1366 - 72 - 8, bottom: 768 - 72 - 8 });
    // Una ventana más chica que el avatar no lo saca de la pantalla.
    expect(clampDock(300, 300, 60, 60)).toEqual({ right: 8, bottom: 8 });
  });
});
