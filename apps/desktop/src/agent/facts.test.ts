import { describe, expect, it } from "vitest";
import type { Product, SiiDocument } from "../data";
import { DemoBackend } from "../data/demo/store";
import { codesIn, docsOf, identify, isPublicBuying, isVerified, matchProduct, productFact } from "./facts";

const P = (name: string, x: Partial<Product> = {}): Product => ({ uid: name, sku: name.slice(0, 8), name, unit: "UN", kind: "producto", price_minor: 10_000, cost_e4: 0, on_hand_milli: 5000, min_milli: 0, taxable: true, category_uid: null, category: null, extra_category_uids: [], extra_categories: [], cost_sheet: null, has_movements: true, stock_policy: "general", ...x });
const LIST = [
  P("KR-4H PRO rango de -40C° a 85C° y 0%HR a 100%HR"), P("KR-4HC rango de -40C° a 85C°"), P("KR-5+ con sonda, rango de -40C° a 85C°"), P("KR-5+ rango de -30C° A +70C°"), P("Sonda KR-5+"), P("Soporte magnetico Kr-5+"),
  P("KCW-800 TDE, rango de -40C° a 80C°"), P("KCW-800 THE, rango de -40C° a 80C° y 0%HR"), P("KCW-360 PLUS | 4G"), P("KCW-360 PLUS | 4G + Sonda Doble temperatura"), P("TS-6 PRO, rango de -40C°"), P("TS-6, rango de -40C°"), P("Sonda TS-6 con gel"), P("Tlo 10E, rango"), P("Tlo 10EH, rango"), P("Envio", { kind: "servicio" }),
];
const hit = (t: string) => { const m = matchProduct(t, LIST); return m ? `${m.product.name.split(/,| rango/)[0]}${m.sure ? "" : " ?"}` : null; };

describe("qué producto nombra", () => {
  it("el código escrito de cualquier forma encuentra el modelo", () => {
    expect(hit("2 unidades Equipo KR-4H PRO")).toBe("KR-4H PRO");
    expect(hit("4 dataloggers KR-4HC con sonda")).toBe("KR-4HC");
    expect(hit("necesito 10 kr5+")).toBe("KR-5+");
    expect(hit("KR-5+ con sonda externa")).toBe("KR-5+ con sonda");
    expect(hit("sonda para KR-5+")).toBe("Sonda KR-5+");
    expect(hit("30 TS-6 Pro")).toBe("TS-6 PRO");
    expect(hit("TS-6")).toBe("TS-6");
    expect(hit("tlo-10eh")).toBe("Tlo 10EH");
    expect(hit("KCW-800W-TDE (doble sonda externa)")).toBe("KCW-800 TDE");
  });
  it("si no dice cuál de varios, no se adivina", () => {
    expect(hit("un KCW-800")).toMatch(/\?$/);
    expect(hit("un registrador de temperatura con rango -30 a 70 °C y 32.000 lecturas")).toBeNull();
    expect(hit("ZX-99")).toBeNull();
  });
  it("las unidades y los números sueltos no son códigos", () => {
    expect(codesIn("entre 2 y 8 °C, 30 días, fono 912345678, OC 4500, IP65")).toEqual([]);
  });
});

describe("lo que se le dice y a quién", () => {
  it("el precio va neto y con IVA, y el stock sin contar cuánto queda", () => {
    expect(productFact(P("TS-6 PRO", { price_minor: 41_933 }), 190_000, 2, null)).toBe("TS-6 PRO: $41.933 cada uno + IVA, $49.900 con IVA incluido; con stock disponible.");
    expect(productFact(P("TS-6 PRO", { on_hand_milli: -2000 }), 190_000, null, "2027-01-25")).toContain("sin stock ahora; llega el");
    expect(productFact(P("TS-6 PRO", { on_hand_milli: 0 }), null, null, null)).toContain("no hay fecha de llegada anotada");
    expect(productFact(P("TS-6 PRO"), null, 9, null)).toContain("no alcanza para 9");
  });
  it("reconoce por correo, dominio de empresa o teléfono; por el nombre no basta", async () => {
    const b = new DemoBackend();
    const c = (await b.searchCustomers("")).find((x) => x.email && !/gmail|hotmail/.test(x.email))!;
    expect(isVerified(await identify(b, { email: c.email! }))).toBe(true);
    const byName = await identify(b, { name: c.name });
    expect(byName.customer?.uid).toBe(c.uid);
    expect(isVerified(byName)).toBe(false);
    expect((await identify(b, { email: "nadie@desconocido-total.cl" })).customer).toBeNull();
  });
  it("una factura es solo de su dueño, y las anuladas no se mandan", () => {
    const doc = (folio: number, rut: string, x: Partial<SiiDocument> = {}): SiiDocument => ({ id: folio, ambiente: "produccion", tipo: 33, tipo_nombre: "Factura", folio, fecha: "2026-12-20", receptor_rut: rut, receptor: "X", total_minor: 1000, estado: "aceptado", track_id: null, glosa: null, created_at: "", ...x });
    const customer = { uid: "c", id: 1, name: "X", rut: "76.111.111-6", email: "a@x.cl", phone: null, created_at: "" } as never;
    const docs = [doc(1, "76111111-6"), doc(2, "77222222-2"), doc(3, "76111111-6", { related: "Anulada por la nota de crédito 9" }), doc(4, "76111111-6", { ambiente: "certificacion" })];
    expect(docsOf({ customer, by: "correo" }, docs, "produccion").map((d) => d.folio)).toEqual([1]);
    expect(docsOf({ customer, by: "nombre" }, docs, "produccion")).toEqual([]);
  });
  it("las compras públicas se reconocen por su orden o por el correo", () => {
    expect(isPublicBuying("Despacho OC 1540-2743-AG26", "")).toBe(true);
    expect(isPublicBuying("proceso 2757-902-COT26", "")).toBe(true);
    expect(isPublicBuying("Necesito 3 equipos", "ana@minsal.gob.cl")).toBe(true);
    expect(isPublicBuying("OC 4500012345, 3 equipos", "ana@empresa.cl")).toBe(false);
  });
});
