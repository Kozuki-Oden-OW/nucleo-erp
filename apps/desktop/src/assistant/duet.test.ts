import { describe, expect, it } from "vitest";
import type { AssistantPass, DeskOrder, MoneyAccount, SiiDocument, SiiFolios } from "../data";
import { wantsPass } from "./groups";
import { duetNotices } from "./duet";

const order = (number: string, next: DeskOrder["next"], extra: Partial<DeskOrder> = {}): DeskOrder =>
  ({ uid: number, number, customer_name: `Cliente ${number}`, next, ship_missing: [], ...extra }) as DeskOrder;
const doc = (folio: number, estado: SiiDocument["estado"], ambiente = "produccion"): SiiDocument =>
  ({ id: folio, ambiente, tipo: 33, tipo_nombre: "Factura electrónica", folio, fecha: "2026-12-14", receptor_rut: "76453086-1", receptor: "EQUIPOS EJEMPLO SPA", total_minor: 51_100_000, estado, track_id: null, glosa: null, created_at: "" }) as SiiDocument;
const folios = (tipo: number, tipo_nombre: string, restantes: number, ambiente = "produccion"): SiiFolios =>
  ({ id: tipo, ambiente, tipo, tipo_nombre, desde: 1, hasta: 100, siguiente: 1, restantes, reutilizables: 0 }) as SiiFolios;

describe("NÚCLEO DUET: los pendientes que avisa el asistente", () => {
  it("sin nada pendiente no avisa nada", () => {
    expect(duetNotices({ orders: [order("VEN-1", "listo")], sii: { ambiente: "produccion", folios: [folios(33, "Factura electrónica", 78)], docs: [doc(583, "aceptado")] } })).toEqual([]);
    expect(duetNotices({ orders: [], sii: null })).toEqual([]);
  });

  it("ofrece la pasada de hoy si no se ha hecho, seguirla si quedó a medias y ver lo que espera un sí", () => {
    const pass = (p: Partial<AssistantPass>): AssistantPass => ({ uid: "p1", day: "2026-12-29", status: "lista", extra: "", steps: [], proposals: [], report: "", cost_nano: 0, started_at: "", updated_at: "", ...p });
    const see = (last: AssistantPass | null, running = false) => duetNotices({ orders: [], sii: null, pass: { last, today: "2026-12-29", running } });
    const none = see(pass({ day: "2026-12-28" }))[0]!;
    expect(none.title).toBe("La pasada de hoy está sin hacer");
    expect(wantsPass(none.ask!)).toBe(true);
    const half = see(pass({ status: "detenida", steps: [{ id: "correos", label: "Correos", state: "listo", result: "" }, { id: "banco", label: "Banco", state: "pendiente", result: "" }] }))[0]!;
    expect(half.detail).toContain("«Banco»");
    expect(wantsPass(half.ask!)).toBe(true);
    const wait = see(pass({ proposals: [{ id: 1, kind: "respuesta", title: "Responder a Ana", detail: "", tool: "enviar_correo", args: {}, state: "propuesta", outcome: "" }] }))[0]!;
    expect(wait).toMatchObject({ title: "1 propuesta de la pasada espera tu sí", detail: "Responder a Ana" });
    expect(see(pass({}))).toEqual([]);
    expect(see(null, true)).toEqual([]);
    // Sin el asistente conectado no se ofrece.
    expect(duetNotices({ orders: [], sii: null, pass: null })).toEqual([]);
  });

  it("un documento firmado sin enviar va primero, con el encargo listo para el asistente", () => {
    const out = duetNotices({ orders: [order("VEN-45", "emitir")], sii: { ambiente: "produccion", folios: [], docs: [doc(584, "firmado"), doc(583, "aceptado"), doc(22, "firmado", "certificacion")] } });
    expect(out[0]).toMatchObject({ severity: "alta", title: "1 documento firmado sin enviar al SII", href: "/config/facturacion" });
    expect(out[0]!.detail).toBe("Factura electrónica 584 · EQUIPOS EJEMPLO SPA · $511.000");
    expect(out[0]!.ask).toMatch(/Envía al SII los documentos que están firmados/);
    // Lo de la persona se avisa sin encargo: emitir es suyo.
    expect(out[1]).toMatchObject({ title: "1 venta lista para que la emitas en el SII" });
    expect(out[1]!.ask).toBeUndefined();
  });

  it("una guía que espera su factura se avisa aparte de las ventas por emitir (D-GUIA-02)", () => {
    const out = duetNotices({ orders: [order("VEN-57", "emitir", { next_label: "Facturar la guía" }), order("VEN-60", "emitir", { next_label: "Emitir en el SII" })], sii: null });
    expect(out.map((x) => x.title)).toEqual(["1 venta lista para que la emitas en el SII", "1 guía de despacho espera su factura"]);
    expect(out[1]!.ask).toBeUndefined();
  });

  it("avisa cuando quedan pocos folios, sumando los rangos del ambiente en uso", () => {
    const out = duetNotices({ orders: [], sii: { ambiente: "produccion", docs: [], folios: [
      folios(33, "Factura electrónica", 0), folios(33, "Factura electrónica", 78), folios(61, "Nota de crédito electrónica", 2),
      folios(56, "Nota de débito electrónica", 0), folios(52, "Guía de despacho electrónica", 9, "certificacion"),
    ] } });
    expect(out.map((x) => x.title)).toEqual(["Sin folios de nota de débito electrónica", "2 folios quedan de nota de crédito electrónica"]);
    expect(out.map((x) => x.severity)).toEqual(["alta", "media"]);
  });

  it("los pedidos se agrupan por lo que falta, y los que no se pueden despachar dicen qué dato falta", () => {
    const out = duetNotices({ orders: [
      order("VEN-10", "avisar"), order("VEN-11", "avisar"),
      order("VEN-12", "enviar", { ship_missing: ["teléfono", "comuna"] }), order("VEN-13", "enviar"),
      order("VEN-14", "cobrar"), order("VEN-15", "series"), order("VEN-16", "confirmar"),
    ] });
    expect(out.map((x) => x.title)).toEqual([
      "2 pedidos listos para avisarles a los clientes",
      "1 pedido detenido: falta un dato del cliente para despachar",
      "1 pedido por despachar",
      "1 pedido sin pago anotado",
      "1 pedido espera sus números de serie",
      "1 venta en borrador por confirmar",
    ]);
    expect(out[1]!.detail).toBe("VEN-12 (Cliente VEN-12): teléfono, comuna");
    expect(out[1]!.ask).toMatch(/VEN-12\. Muéstrame cada mensaje antes de enviarlo/);
    expect(out[2]!.ask).toMatch(/detente antes de pagar: VEN-13/);
  });

  it("el aviso cambia de identidad cuando cambia lo pendiente: lo oculto hoy vuelve si hay algo nuevo", () => {
    const a = duetNotices({ orders: [order("VEN-10", "avisar")] })[0]!.id;
    const b = duetNotices({ orders: [order("VEN-10", "avisar"), order("VEN-11", "avisar")] })[0]!.id;
    expect(a).not.toBe(b);
    expect(duetNotices({ orders: [order("VEN-10", "avisar")] })[0]!.id).toBe(a);
  });

  it("avisa el dinero por rendir: lo que se transfirió al dueño y falta anotar en qué se usó (D-BANCO-05)", () => {
    const acc = (name: string, balance: number, por_rendir: boolean): MoneyAccount =>
      ({ uid: name, kind: "caja", name, bank_name: null, account_label: null, opening_minor: 0, opening_date: null, archived: false, balance_minor: balance, por_rendir });
    expect(duetNotices({ orders: [], accounts: [acc("BCI", 437_000_000, false), acc("Pagos de Nicolás", 0, true)] })).toEqual([]);
    const out = duetNotices({ orders: [], accounts: [acc("BCI", 437_000_000, false), acc("Pagos de Nicolás", 981_500_000, true)] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ severity: "media", title: "$9.815.000 por rendir: falta anotar en qué se usó", href: "/dinero?tab=cuentas" });
    expect(out[0]!.ask).toMatch(/No inventes montos/);
  });
});
