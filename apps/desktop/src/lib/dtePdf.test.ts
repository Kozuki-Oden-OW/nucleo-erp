import { describe, expect, it } from "vitest";
import { buildDtePdf, dteCopias, dteFileName, TIMBRE_IZQUIERDA, timbreBars, timbreSize } from "./dtePdf";
import type { SiiPrintDoc } from "../data";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 12" shape-rendering="crispEdges"><rect width="30" height="12" fill="#fff"/><path fill="#000" d="M2 2h3v3h-3zM7 2h1v3h-1zM2 5h1v3h-1zM10 5h4v3h-4z"/></svg>';

const base: SiiPrintDoc = {
  id: 1, ambiente: "certificacion", tipo: 33, tipo_nombre: "Factura electrónica", folio: 17, fecha: "2026-11-28", vencimiento: "2026-12-28", forma_pago: 2, ind_traslado: null,
  emisor: { rut: "78477921-1", razon_social: "Favor SpA", giro: "Servicios informáticos", direccion: "Av. Ejemplo 123", comuna: "Providencia", ciudad: "Santiago", telefono: null, correo: null, contacto: null },
  receptor: { rut: "77334963-0", razon_social: "DATA LOGGER CHILE SPA", giro: "IMPORT. Y EXPORT. DE MATERIAS PRIMAS", direccion: "GUARDIA VIEJA 202 403", comuna: "PROVIDENCIA", ciudad: "SANTIAGO", telefono: null, correo: null, contacto: null },
  lineas: [
    { codigo: null, nombre: "Desarrollo de integración API", descripcion: "Conexión con la tienda en línea", cantidad: 12, unidad: "HR", precio: 38000, descuento_pct: 10, descuento_monto: 45600, monto: 410400, exento: false },
    { codigo: null, nombre: "Soporte técnico mensual", descripcion: null, cantidad: 1, unidad: null, precio: 90000, descuento_pct: null, descuento_monto: null, monto: 90000, exento: false },
  ],
  globales: [{ recargo: false, glosa: null, tipo_valor: "%", valor: 5, exento: false }],
  referencias: [{ tipo: "801", tipo_nombre: "Orden de compra", folio: "4500012346", fecha: "2026-11-20", codigo: null, razon: "Orden de compra" }],
  totales: { neto: 475380, exento: null, tasa_iva: 19, iva: 90322, total: 565702 },
  unidad_sii: "PROVIDENCIA", resolucion_numero: 0, resolucion_anio: "2026", timbre_svg: SVG, cedible: true,
};

const text = (pdf: Uint8Array) => new TextDecoder("latin1").decode(pdf);

describe("PDF del documento tributario", () => {
  it("lee las barras del timbre y respeta el tamaño que pide el SII", () => {
    const t = timbreBars(SVG);
    expect([t.w, t.h, t.bars.length]).toEqual([30, 12, 4]);
    expect(t.bars[0]).toEqual([2, 2, 3, 3]);
    for (const [w, h] of [[362, 127], [900, 127], [120, 300], [30, 12]] as const) {
      const s = timbreSize(w, h);
      // Entre 2 × 5 cm y 4 × 9 cm, con holgura; y a más de 2 cm del borde izquierdo.
      expect(s.ancho).toBeGreaterThan(50); expect(s.ancho).toBeLessThan(90);
      expect(s.alto).toBeGreaterThan(20); expect(s.alto).toBeLessThan(40);
    }
    expect(TIMBRE_IZQUIERDA).toBeGreaterThan(20);
    expect(timbreSize(0, 0)).toEqual({ ancho: 0, alto: 0 });
  });

  it("cada archivo trae una sola hoja: el tributario y, en su propio archivo, el cedible", () => {
    const pages = (pdf: Uint8Array) => (text(pdf).match(/\/Type \/Page\b/g) ?? []).length;
    const pdf = buildDtePdf(base);
    expect(text(pdf).startsWith("%PDF-")).toBe(true);
    expect(pages(pdf)).toBe(1);
    const ced = buildDtePdf(base, { copia: "cedible" });
    expect(pages(ced)).toBe(1);
    expect(ced.length).toBeGreaterThan(pdf.length); // lleva además el acuse de recibo
    expect(pdf.length).toBeLessThan(500 * 1024); // el SII no recibe archivos de más de 500 KB
    const nota = { ...base, tipo: 61, tipo_nombre: "Nota de crédito electrónica", folio: 4, cedible: false, forma_pago: null, vencimiento: null };
    const nc = buildDtePdf(nota);
    expect(pages(nc)).toBe(1);
    // Una nota de crédito no lleva cedible aunque se pida, y la glosa agrega texto al detalle.
    expect(buildDtePdf(nota, { copia: "cedible" }).length).toBe(nc.length);
    expect(buildDtePdf(nota, { nota: "Donde dice: Comercio. Debe decir: Comercio al por menor." }).length).toBeGreaterThan(nc.length);
    expect(dteCopias(base)).toEqual(["tributario", "cedible"]);
    expect(dteCopias(base, false)).toEqual(["tributario"]);
    expect(dteCopias(nota)).toEqual(["tributario"]);
    expect(dteFileName(base)).toBe("33-17.pdf");
    // Con el logo del negocio la hoja sigue siendo una sola y trae la imagen; un logo ilegible no la rompe.
    const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const conLogo = buildDtePdf(base, { logo: LOGO });
    expect(pages(conLogo)).toBe(1);
    expect(text(conLogo)).toContain("/Subtype /Image");
    expect(text(pdf)).not.toContain("/Subtype /Image");
    expect(pages(buildDtePdf(base, { logo: "data:image/png;base64,AAAA" }))).toBe(1);
    expect(dteFileName(base, "cedible")).toBe("33-17-cedible.pdf");
  });
});
