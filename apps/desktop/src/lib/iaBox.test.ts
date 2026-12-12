import { describe, expect, it } from "vitest";
import { DemoBackend } from "../data/demo/store";
import type { IaSummaryRow } from "../data";
import { changed, clone, fromLines, levelLabel, rates, requestText, toLines } from "./iaBox";

const row = (p: Partial<IaSummaryRow>): IaSummaryRow => ({ endpoint: "total", calls: 0, failed: 0, no_model: 0, tokens_in: 0, tokens_out: 0, p50_ms: 0, p95_ms: 0, pending: 0, approved: 0, edited: 0, rejected: 0, ...p });

describe("bandeja de la IA", () => {
  it("los porcentajes salen de lo que respondió y de lo que la persona resolvió", () => {
    expect(rates(row({}))).toEqual({ calls: 0, noModel: null, firstTry: null, resolved: 0 });
    // 10 pedidos, 2 sin respuesta: de los 8 respondidos, 6 sin modelo. De 5 resueltas, 3 a la primera.
    expect(rates(row({ calls: 10, failed: 2, no_model: 6, approved: 3, edited: 1, rejected: 1, pending: 3 }))).toEqual({ calls: 10, noModel: 75, firstTry: 60, resolved: 5 });
    expect(levelLabel(0)).toBe("Reglas, sin modelo");
    expect(levelLabel(2)).toBe("Plantilla");
    expect(levelLabel(5)).toBe("Modelo (nivel 5)");
    expect(fromLines(toLines(["a", "b"]) + "\n  \n c ")).toEqual(["a", "b", "c"]);
  });

  it("apagada no propone nada; de prueba, la propuesta espera y guarda la decisión", async () => {
    const b = new DemoBackend();
    expect(await b.iaAsk({ que: "clasificar", canal: "correo", texto: "Necesito una cotización" }, { source: "prueba" }, true)).toMatchObject({ off: true, proposal: null });
    await b.iaSave({ mode: "simulado", url: "", key: "", consent: false });

    const a = (await b.iaAsk({ que: "clasificar", canal: "correo", asunto: "Urgente", texto: "Necesito el precio de 4 equipos, lo antes posible" }, { source: "correo", source_ref: "c#1" }, true)).proposal!;
    expect(a).toMatchObject({ kind: "clasificar", status: "pendiente", level: 0, title: "Urgente" });
    expect(a.proposed).toMatchObject({ categoria: "cotizacion", urgencia: "alta", proceso: 6 });
    expect(requestText(a)).toBe("Urgente\nNecesito el precio de 4 equipos, lo antes posible");

    // Otra propuesta sobre el mismo correo reemplaza a la pendiente.
    const a2 = (await b.iaAsk({ que: "clasificar", canal: "correo", texto: "Necesito el precio de 4 equipos" }, { source: "correo", source_ref: "c#1" }, true)).proposal!;
    expect((await b.iaProposals("pendiente", 10)).map((p) => p.uid)).toEqual([a2.uid]);

    // Corregir guarda lo propuesto y lo que quedó.
    const fixed = clone(a2.proposed);
    fixed.categoria = "pedido";
    expect(changed(fixed, a2.proposed)).toBe(true);
    const done = await b.iaResolve(a2.uid, { action: "editar", value: fixed });
    expect(done).toMatchObject({ status: "editada", proposed: { categoria: "cotizacion" }, final: { categoria: "pedido" } });
    await expect(b.iaResolve(a2.uid, { action: "aprobar" })).rejects.toThrow(/ya fue resuelta/);

    // Rechazar pide motivo.
    const c = (await b.iaAsk({ que: "borrador", canal: "whatsapp", mensaje: "¿Cuánto vale?", hechos: ["Vale $ 10.000 con IVA"] }, { source: "prueba" }, true)).proposal!;
    expect(c.proposed.texto).toContain("$ 10.000");
    expect(c.level).toBe(2);
    await expect(b.iaResolve(c.uid, { action: "rechazar" })).rejects.toThrow(/por qué/);
    await expect(b.iaResolve(c.uid, { action: "rechazar", reason: "otro" })).rejects.toThrow(/una línea/);
    expect(await b.iaResolve(c.uid, { action: "rechazar", reason: "tono", note: "Muy seco" })).toMatchObject({ status: "rechazada", reason: "tono", reason_note: "Muy seco", final: null });

    // La ficha aprobada pasa a ser la del negocio.
    const f = (await b.iaAsk({ que: "ficha_empresa", fuentes: [{ tipo: "nota", texto: "Vendemos herramientas. Atendemos de lunes a viernes. Despacho a todo Chile. Pago con transferencia." }] }, { source: "sistema" }, true)).proposal!;
    expect(f.proposed.pendientes).toEqual(["rubro", "tono"]);
    await b.iaResolve(f.uid, { action: "aprobar" });
    expect(await b.iaFicha()).toMatchObject({ horario: expect.stringContaining("lunes") });

    const sum = await b.iaSummary(30);
    expect(sum.total).toMatchObject({ calls: 4, pending: 0, approved: 1, edited: 1, rejected: 1 });
    expect(rates(sum.total)).toMatchObject({ noModel: 100, firstTry: 33 });
  });

  it("de un pedido en texto salen cantidades y los códigos del catálogo", async () => {
    const b = new DemoBackend();
    await b.iaSave({ mode: "simulado", url: "", key: "", consent: false });
    const product = (await b.searchProducts(""))[0]!;
    const p = (await b.iaAsk({ que: "extraer", tipo: "cotizacion", texto: `Necesito 3 ${product.name} y 2 cosas que no existen` }, { source: "prueba" }, true)).proposal!;
    expect(p.proposed.lineas).toMatchObject([{ cantidad: 3, sku: product.sku }, { cantidad: 2, sku: null }]);
    const empty = (await b.iaAsk({ que: "extraer", tipo: "cotizacion", texto: "Hola, ¿me cotizan?" }, { source: "prueba" }, true)).proposal!;
    expect(empty.proposed).toMatchObject({ lineas: [], faltantes: ["productos y cantidades"] });
  });
});
