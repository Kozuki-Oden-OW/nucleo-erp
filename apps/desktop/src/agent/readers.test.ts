import { describe, expect, it } from "vitest";
import type { BrowserPage, BrowserPageState, WebReader, WebReaderField } from "../data/types";
import { Boilerplate, applyReader, formatPage, formatWithReader, pageIsDoubled, readerFor, undouble } from "./web";

const field = (name: string, f: Partial<WebReaderField>): WebReaderField => ({ name, after: "", between: [], contains: "", regex: "", max: 0, ...f });
const reader = (over: Partial<WebReader>): WebReader => ({ name: "ml-venta", site: "mercadolibre.cl", path: "/ventas/*/detalle", about: "Detalle de una venta", fields: [], controls: [], updated_at: "", updated_by: "", ...over });

// Una página larga, como el detalle de una venta: menú, datos y pie.
const menu = Array.from({ length: 60 }, (_, i) => `Opción de menú ${i + 1}`);
const pie = Array.from({ length: 40 }, (_, i) => `Enlace del pie ${i + 1}`);
const text = [...menu,
  "Venta #2000012345678901", "28 de noviembre 2026 15:20 hs", "Entregado", "Llegó el 29 de noviembre",
  "Comprador", "Laboratorio Alfa SpA", "LABALFA2020 | RUT 782864335", "Ver mensajes",
  "Productos", "Data logger RC-5", "SKU: RC5", "$ 18.990 x 2 unidades", "Sensor externo", "SKU: SE-1", "$ 5.990 x 1 unidad",
  "Datos del envío", "Av. Siempre Viva 123, Ñuñoa, Región Metropolitana", "Código de seguimiento: 2486000111",
  "Detalle del cobro", "Precio del producto $ 43.970", "Cargos por venta -$ 5.716", "Total: $ 38.254",
  ...pie].join("\n");
const page: BrowserPage = { url: "https://www.mercadolibre.cl/ventas/2000012345678901/detalle?x=1", title: "Detalle de venta", frames: [{ path: "", href: "https://www.mercadolibre.cl/ventas/2000012345678901/detalle", title: "", type: "", text,
  controls: [{ n: 1, k: "enlace", l: "Inicio" }, { n: 2, k: "enlace", l: "Ver mensajes" }, { n: 3, k: "botón", l: "Adjuntar factura" }, ...Array.from({ length: 80 }, (_, i) => ({ n: 10 + i, k: "enlace", l: `Menú ${i}` }))] }] };
const st = { open: true, url: page.url!, title: "Detalle de venta", loading: false, blocked: null, downloads: [] } as unknown as BrowserPageState;

const venta = reader({ controls: ["mensajes", "factura"], fields: [
  field("venta", { regex: "Venta #(\\d+)" }),
  field("estado", { after: "hs", max: 1 }),
  field("comprador", { after: "Comprador", max: 2 }),
  field("productos", { between: ["Productos", "Datos del envío"] }),
  field("seguimiento", { after: "código de seguimiento" }),
  field("total", { after: "TOTAL" }),
  field("skus", { contains: "sku:" }),
  field("reclamo", { after: "Reclamo" }),
] });

describe("lectores de página", () => {
  it("elige el lector por sitio y ruta, el más específico primero", () => {
    const all = reader({ name: "ml", path: "" });
    const list = [all, venta, reader({ name: "otro", site: "bluex.cl", path: "" })];
    expect(readerFor(list, page.url!)?.name).toBe("ml-venta");
    expect(readerFor(list, "https://vendedores.mercadolibre.cl/ventas/omni/listado")?.name).toBe("ml");
    expect(readerFor(list, "https://app.bluex.cl/tracking/123")?.name).toBe("otro");
    expect(readerFor(list, "https://mercadolibre.cl.malo.com/ventas/1/detalle")).toBeNull();
    expect(readerFor(list, "https://www.sii.cl/")).toBeNull();
    expect(readerFor([venta], "https://www.mercadolibre.cl/ventas/1/2/detalle")).toBeNull();
  });

  it("saca cada campo con su forma: tras, entre, contiene y regex", () => {
    const r = applyReader(venta, page);
    const get = (n: string) => r.fields.find((f) => f.name === n)!.values;
    expect(get("venta")).toEqual(["2000012345678901"]);
    expect(get("estado")).toEqual(["Entregado"]);
    expect(get("comprador")).toEqual(["Laboratorio Alfa SpA", "LABALFA2020 | RUT 782864335"]);
    expect(get("productos")).toEqual(["Data logger RC-5", "SKU: RC5", "$ 18.990 x 2 unidades", "Sensor externo", "SKU: SE-1", "$ 5.990 x 1 unidad"]);
    expect(get("seguimiento")).toEqual(["2486000111"]);
    expect(get("total")).toEqual(["$ 38.254"]);
    expect(get("skus")).toEqual(["SKU: RC5", "SKU: SE-1"]);
    expect(get("reclamo")).toEqual([]);
    expect(r.found).toBe(7);
  });

  it("la lectura con lector trae lo mismo en una fracción del tamaño", () => {
    const full = formatPage(page, st);
    const short = formatWithReader(page, st, venta)!;
    expect(short).toContain("comprador:\n  - Laboratorio Alfa SpA");
    expect(short).toContain("total: $ 38.254");
    expect(short).toContain("reclamo: (no aparece)");
    expect(short).toContain("completa=true");
    // Solo los controles pedidos, con su número.
    expect(short).toContain("[w2] enlace «Ver mensajes»");
    expect(short).toContain("[w3] botón «Adjuntar factura»");
    expect(short).not.toContain("Menú 5");
    expect(short).not.toContain("Opción de menú");
    expect(short.length * 5).toBeLessThan(full.length);
  });

  it("si la página cambió y el lector ya no calza, no esconde la página", () => {
    const other: BrowserPage = { ...page, frames: [{ ...page.frames![0]!, text: "Inicia sesión\nCorreo\nContraseña" }] };
    expect(formatWithReader(other, st, venta)).toBeNull();
    // Una expresión regular rota no bota la lectura: ese campo queda vacío.
    const bad = reader({ fields: [field("x", { regex: "(" }), field("total", { after: "Total" })] });
    expect(applyReader(bad, page).found).toBe(1);
  });
});

describe("menús y pies repetidos", () => {
  const pg = (path: string, body: string[]): BrowserPage => ({ url: `https://www.sii.cl${path}`, title: "SII", frames: [{ path: "", href: `https://www.sii.cl${path}`, title: "", type: "", text: [...menu, ...body, ...pie].join("\n"), controls: [{ n: 1, k: "enlace", l: "Inicio" }] }] });

  it("omite el menú y el pie ya vistos en otras dos páginas, nunca el cuerpo", () => {
    const b = new Boilerplate();
    // «Entregado» se repite en las tres páginas, pero es un dato del cuerpo: no se omite.
    const p1 = pg("/a", ["Factura 101", "Entregado", "Total $ 1.000"]);
    const p2 = pg("/b", ["Factura 102", "Entregado", "Total $ 2.000"]);
    const p3 = pg("/c", ["Factura 103", "Entregado", "Total $ 3.000"]);
    expect(b.strip(p1, p1.url!).dropped).toBe(0);
    b.learn(p1, p1.url!);
    // Con una sola página vista todavía no se sabe qué es menú.
    expect(b.strip(p2, p2.url!).dropped).toBe(0);
    b.learn(p2, p2.url!);
    const r = b.strip(p3, p3.url!);
    expect(r.dropped).toBe(96);
    const lines = r.page.frames![0]!.text.split("\n");
    // Quedan dos líneas de borde de cada bloque y todo el cuerpo.
    expect(lines).toEqual(["Opción de menú 59", "Opción de menú 60", "Factura 103", "Entregado", "Total $ 3.000", "Enlace del pie 1", "Enlace del pie 2"]);
    expect(r.page.frames![0]!.controls).toHaveLength(1);
    // Releer la misma página no la vacía: cuenta lo visto en OTRAS páginas.
    b.learn(p3, p3.url!);
    expect(b.strip(p3, p3.url!).page.frames![0]!.text).toContain("Factura 103");
    // Otro sitio no hereda nada.
    const otro: BrowserPage = { ...p3, url: "https://www.bci.cl/c" };
    expect(b.strip(otro, otro.url!).dropped).toBe(0);
  });
});

describe("páginas que traen su contenido dos veces", () => {
  const movs = ["12/12/2026 Transferencia de COMERCIALIZADORA LAS TERRAZAS SPA +$165.548", "11/12/2026 Transferencia de COMERCIALIZADORA CONFER LIMITADA +$58.800", "11/12/2026 Compra con tarjeta BLUEXPRESS -$6.650", "10/12/2026 Transferencia a proveedor ELITECH -$420.000"];
  const frame = (lines: string[]): BrowserPage => ({ url: "https://www.bci.cl/cartola", title: "Cartola", frames: [{ path: "", href: "https://www.bci.cl/cartola", title: "Cartola", type: "text/html", text: lines.join("\n"), controls: [] }] });
  const cartola = reader({ name: "bci-cartola", site: "bci.cl", path: "/cartola", fields: [field("movimientos", { contains: "/2026", max: 50 }), field("saldo", { after: "Saldo disponible" })] });

  it("reconoce la página duplicada y deja una sola copia de cada lista", () => {
    const twice = ["Cartola", "Saldo disponible", "$85.335", ...movs, ...movs];
    expect(pageIsDoubled(twice)).toBe(true);
    const r = applyReader(cartola, frame(twice));
    expect(r.fields[0]!.values).toEqual(movs);
    expect(r.fields[1]!.values).toEqual(["$85.335"]);
    // También cuando cada fila viene seguida de su copia.
    const paired = ["Cartola", "Saldo disponible", "$85.335", ...movs.flatMap((m) => [m, m])];
    expect(applyReader(cartola, frame(paired)).fields[0]!.values).toEqual(movs);
  });

  it("en una página normal, dos movimientos iguales siguen siendo dos", () => {
    const same = "11/12/2026 Transferencia de CLIENTE REPETIDO LIMITADA +$58.800";
    const once = ["Cartola", "Saldo disponible", "$85.335", movs[0]!, same, same, movs[2]!, movs[3]!];
    expect(pageIsDoubled(once)).toBe(false);
    expect(applyReader(cartola, frame(once)).fields[0]!.values).toEqual([movs[0], same, same, movs[2], movs[3]]);
    expect(undouble(["a", "b", "a", "b"])).toEqual(["a", "b"]);
    expect(undouble(["a", "a", "b", "b"])).toEqual(["a", "b"]);
    expect(undouble(["a", "b", "b", "a"])).toEqual(["a", "b", "b", "a"]);
    expect(undouble(["a", "b", "c"])).toEqual(["a", "b", "c"]);
  });
});
