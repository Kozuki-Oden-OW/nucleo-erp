// Segunda lista del uso real: ventas anuladas que se encuentran y dicen qué pasó con su dinero, un solo
// envío por venta, la regla de talla, clientes que no son traspasos y rangos de series. Todo contra la
// demostración: nada sale.
import { describe, expect, it } from "vitest";
import { DemoBackend } from "../data/demo/store";
import { runTool, serialRange, TOOL_DEFS } from "./tools";
import { GROUPS } from "../assistant/groups";

const txt = (r: { content: { text: string }[] }) => r.content.map((c) => c.text).join("\n");
const ok = async (b: DemoBackend, name: string, args: Record<string, unknown>) => {
  const r = await runTool(b, "completo", name, args);
  expect(r.isError, txt(r)).toBeFalsy();
  return txt(r);
};
const fails = async (b: DemoBackend, name: string, args: Record<string, unknown>) => {
  const r = await runTool(b, "completo", name, args);
  expect(r.isError, txt(r)).toBe(true);
  return txt(r);
};
/** Venta confirmada de un cliente de la demostración: su número. */
async function venta(b: DemoBackend, neto: number, modo: "credito" | "contado", cantidad = 1) {
  const c = (await b.searchCustomers(""))[0]!;
  const p = (await b.searchProducts("martillo"))[0]!;
  const uid = /Identificador: (\S+)/.exec(await ok(b, "crear_venta_borrador", { cliente: c.name, lineas: [{ producto: p.sku, cantidad, precio_neto: neto }] }))![1]!;
  const n = /Venta (\S+) confirmada/.exec(await ok(b, "confirmar_venta", { venta: uid, modo, medio: "transferencia" }))![1]!;
  return { n, uid, cliente: c };
}

describe("ventas anuladas", () => {
  it("se abren por número, dicen que lo están y no muestran «pagada» ni «pendiente»", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 10_000, "credito");
    await ok(b, "anular_venta", { venta: n, motivo: "duplicada" });
    const v = await ok(b, "ver_venta", { venta: n });
    expect(v).toMatch(/· ANULADA/);
    expect(v).toMatch(/VENTA ANULADA: duplicada/);
    expect(v).not.toMatch(/pendiente|sin_pago|Falta para emitir/);
    // La lista general no la mezcla, pero con su número exacto sí la entrega.
    expect(await ok(b, "listar_ventas", {})).not.toContain(n);
    expect(await ok(b, "listar_ventas", { texto: n })).toMatch(new RegExp(`${n} .* ANULADA`));
    expect(await ok(b, "listar_ventas", { texto: n, vista: "por_cobrar" })).toMatch(/No está en «por_cobrar», pero existe:[\s\S]*ANULADA[\s\S]*Motivo: duplicada/);
    expect(await ok(b, "listar_ventas", { texto: "FV-999999" })).toMatch(/No existe una venta «FV-999999»/);
    expect(await fails(b, "ver_venta", { venta: "FV-999999" })).toMatch(/ni vigente ni anulada/);
    expect(await fails(b, "anular_venta", { venta: n, motivo: "otra vez" })).toMatch(/ya está anulada: duplicada/);
  });

  it("con cobros, exige decir qué pasa con el dinero y lo muestra en la venta", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 10_000, "contado");
    const e = await fails(b, "anular_venta", { venta: n, motivo: "se hizo de nuevo" });
    expect(e).toMatch(/PAG-\d+/);
    expect(e).toMatch(/Pregúntale a la persona/);
    const { n: otra } = await venta(b, 4_000, "credito");
    const total = (await b.saleByRef(otra))!.total_minor;
    const r = await ok(b, "anular_venta", { venta: n, motivo: "se hizo de nuevo", cobros: "otra_venta", otra_venta: otra });
    expect(r).toMatch(new RegExp(`pagaron ${otra}`));
    expect((await b.saleByRef(otra))!.payment_state).toBe("pagada");
    const v = await ok(b, "ver_venta", { venta: n });
    expect(v).toMatch(/DINERO QUE TENÍA\n- PAG-\d+ .* a favor del cliente; .* pagaron/);
    expect(await ok(b, "ver_venta", { venta: otra })).toMatch(new RegExp(`venía de ${n}`));
    // Lo que sobró: se ve, se decide de nuevo y se devuelve.
    expect(await ok(b, "saldos_cliente", {})).toMatch(new RegExp(`a favor · viene de ${n}`));
    expect(await ok(b, "usar_saldo_cliente", { venta: n, accion: "decidir", cobros: "devolver" })).toMatch(/por devolver al cliente/);
    expect(await ok(b, "saldos_cliente", {})).toMatch(/POR DEVOLVER/);
    expect(await fails(b, "usar_saldo_cliente", { venta: n, accion: "decidir", cobros: "anular" })).toMatch(/también es de otra venta/);
    expect(await ok(b, "usar_saldo_cliente", { venta: n, accion: "devolver", fecha: "2026-12-29" })).toMatch(/NÚCLEO no transfiere dinero[\s\S]*devueltos el 2026-12-29/);
    expect(await ok(b, "saldos_cliente", {})).toMatch(/nada por devolver ni a favor/);
    expect(total).toBeGreaterThan(0);
  });

  it("si el dinero nunca llegó, el cobro se anula con la venta; después se puede corregir", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 10_000, "contado");
    const caja = async () => (await b.moneyAccounts()).reduce((a, c) => a + c.balance_minor, 0);
    const antes = await caja();
    const total = (await b.saleByRef(n))!.total_minor;
    expect(await ok(b, "anular_venta", { venta: n, motivo: "nunca pagó", cobros: "anular" })).toMatch(/anulado/);
    expect(await caja()).toBe(antes - total);
    // Sí había llegado: vuelve a la cuenta como saldo del cliente.
    await ok(b, "usar_saldo_cliente", { venta: n, accion: "decidir", cobros: "a_favor" });
    expect(await caja()).toBe(antes);
  });
});

describe("un envío por venta", () => {
  it("registrar_envio completa el que ya está abierto; el que sobra se anula y deja de contar", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 5_000, "credito");
    const e1 = /Envío (ENV-\d+) creado/.exec(await ok(b, "registrar_envio", { venta: n, agencia: "Bluexpress" }))![1]!;
    const otra = await ok(b, "registrar_envio", { venta: n, comuna: "Curicó" });
    expect(otra).toContain(`Envío ${e1} actualizado (la venta ya tenía este envío abierto: no se creó otro`);
    // Uno de más, como los que se creaban a mano desde la pantalla.
    const e2 = (await b.saveShipment(null, { sale_uid: (await b.saleByRef(n))!.uid, status: "no_despachado", carrier: "Bluexpress" })).number;
    const lista = await ok(b, "listar_envios", { venta: n });
    expect(lista).toMatch(new RegExp(`${e2} .* VIGENTE`));
    expect(lista).toMatch(new RegExp(`${e1} .* SOBRA: el que cuenta es ${e2}`));
    expect(await fails(b, "anular_envio", { envio: e1, motivo: "" })).toMatch(/por qué se anula/);
    expect(await ok(b, "anular_envio", { envio: e1, motivo: "duplicado" })).toMatch(new RegExp(`${e1} quedó anulado: duplicado[\\s\\S]*sigue con ${e2}`));
    expect(await ok(b, "listar_envios", { venta: n })).toMatch(new RegExp(`${e1} .* anulado .* NO CUENTA: duplicado`));
    expect(await ok(b, "listar_envios", {})).not.toContain(e1);
    expect(await fails(b, "registrar_envio", { envio: e1, comuna: "Talca" })).toMatch(/está anulado/);
  });

  it("sin decirlo, los datos van al envío de la venta; otro paquete se pide y no sobra", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 5_000, "credito");
    const e1 = /Envío (ENV-\d+) creado/.exec(await ok(b, "registrar_envio", { venta: n, agencia: "Bluexpress", seguimiento: "2530000001" }))![1]!;
    // Avanza el mismo, aunque no se diga su número ENV ni su seguimiento.
    expect(await ok(b, "registrar_envio", { venta: n, estado: "en_punto" })).toMatch(new RegExp(`Envío ${e1} actualizado \\(es el envío de la venta: no se creó otro`));
    // Otro seguimiento no se adivina.
    expect(await fails(b, "registrar_envio", { venta: n, seguimiento: "2530000009" })).toMatch(new RegExp(`ya tiene el envío ${e1}[\\s\\S]*otro_bulto=true`));
    const e2 = /Envío (ENV-\d+) creado/.exec(await ok(b, "registrar_envio", { venta: n, agencia: "Bluexpress", otro_bulto: true }))![1]!;
    const lista = await ok(b, "listar_envios", { venta: n });
    expect(lista).toMatch(new RegExp(`${e1} .* VIGENTE`));
    expect(lista).toMatch(new RegExp(`${e2} .* otro paquete de la venta`));
    // Con dos paquetes hay que decir cuál.
    expect(await fails(b, "registrar_envio", { venta: n, estado: "entregado" })).toMatch(new RegExp(`tiene 2 paquetes: ${e2}[\\s\\S]*${e1}`));
    await ok(b, "anular_envio", { envio: e2, motivo: "al final va en uno" });
    // Entregado: algo nuevo sobre él se pregunta.
    await ok(b, "registrar_envio", { venta: n, estado: "entregado" });
    expect(await fails(b, "registrar_envio", { venta: n, comuna: "Talca" })).toMatch(/entregado\)\. Si es otro paquete/);
  });

  it("una venta Full la documenta Mercado Libre: no espera boleta", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 5_000, "credito");
    expect(await ok(b, "listar_ventas", { vista: "pendientes_doc" })).toContain(n);
    await ok(b, "registrar_envio", { venta: n, agencia: "Mercado Libre Full", estado: "entregado", nombre: "Ana", seguimiento: "489" });
    expect(await ok(b, "listar_ventas", { vista: "pendientes_doc" })).not.toContain(n);
    expect(await ok(b, "ver_venta", { venta: n })).toContain("la documenta Mercado Libre (Full)");
  });

  it("aplica la talla de la regla y avisa si la indicada la contradice", async () => {
    const b = new DemoBackend();
    await b.shipRulesSave({ content: "", sizes: [{ up_to_units: 16, size: "S" }, { up_to_units: 60, size: "M" }], required: [], flow: "", carrier: "" });
    const { n } = await venta(b, 500, "credito", 20);
    expect(await ok(b, "registrar_envio", { venta: n, agencia: "Bluexpress" })).toMatch(/talla M[\s\S]*salió de la regla/);
    expect(await ok(b, "registrar_envio", { venta: n, talla: "S" })).toMatch(/OJO CON LA TALLA: talla S, pero la regla del negocio dice M para 20 unidades/);
    expect(await fails(b, "despachar_venta", { venta: n })).toMatch(/la regla del negocio dice M para 20 unidades/);
  });
});

describe("banco: un cliente no es un traspaso", () => {
  it("lo dice, no lo deja pasar sin confirmarlo y ofrece la venta del cliente", async () => {
    const b = new DemoBackend();
    const c = (await b.searchCustomers("")).find((x) => x.rut)!;
    const cuenta = (await b.moneyAccounts()).find((a) => a.kind === "banco")!, caja = (await b.moneyAccounts()).find((a) => a.kind === "caja")!;
    await ok(b, "registrar_movimientos_banco", { cuenta: cuenta.name, movimientos: [{ fecha: "2026-10-05", descripcion: "TRANSF 1", monto: 77_777, rut: c.rut, nombre: c.name }] });
    const v = await ok(b, "conciliacion_banco", { cuenta: cuenta.name });
    expect(v).toContain(`ES TU CLIENTE ${c.name}`);
    const mov = /movimiento (\S+)/.exec(v.split("\n").find((l) => l.includes("TRANSF 1"))!)![1]!;
    expect(await fails(b, "conciliar_movimiento_banco", { movimiento: mov, accion: "traspaso", cuenta: caja.name })).toMatch(/es tu cliente: esto parece un cobro/);
    expect(await fails(b, "guardar_regla_banco", { rut: c.rut, accion: "traspaso", cuenta: caja.name })).toMatch(/es tu cliente/);
    await ok(b, "conciliar_movimiento_banco", { movimiento: mov, accion: "traspaso", cuenta: caja.name, es_traspaso: true });
  });
});

describe("series por rango", () => {
  it("de la primera a la última, completa o solo su final, con sus ceros", () => {
    expect(serialRange("EEE255200681", "EEE255200683")).toEqual(["EEE255200681", "EEE255200682", "EEE255200683"]);
    expect(serialRange("EEE255200698", "700")).toEqual(["EEE255200698", "EEE255200699", "EEE255200700"]);
    expect(serialRange("ab-0099", "AB-0101")).toEqual(["ab-0099", "ab-0100", "ab-0101"]);
    expect(serialRange("0007", "0009")).toEqual(["0007", "0008", "0009"]);
    expect(serialRange("A1", "A1")).toEqual(["A1"]);
    expect(() => serialRange("EEE10", "EEE05")).toThrow(/al revés/);
    expect(() => serialRange("EEE10", "FFF12")).toThrow(/mismo comienzo/);
    expect(() => serialRange("EEE", "EEE5")).toThrow(/termina en número/);
    expect(() => serialRange("E0001", "E9999")).toThrow(/500/);
    expect(() => serialRange("E1", "")).toThrow(/Falta «ultima»/);
  });

  it("registrar_series las deja en la venta y se ven en ella", async () => {
    const b = new DemoBackend();
    const { n, uid } = await venta(b, 5_000, "credito", 3);
    const p = (await b.searchProducts("martillo"))[0]!;
    expect(await ok(b, "registrar_series", { producto: p.sku, primera: "MRT-098", ultima: "100", venta: n })).toMatch(new RegExp(`La venta ${n} tiene ahora 3 series`));
    expect((await b.serials({ sale_uid: uid, limit: 10 })).map((x) => x.serial).sort()).toEqual(["MRT-098", "MRT-099", "MRT-100"]);
    expect(await ok(b, "ver_venta", { venta: n })).toMatch(/SERIES \(3\)[\s\S]*MRT-098/);
    expect(await fails(b, "registrar_series", { producto: p.sku })).toMatch(/primera/);
  });
});

describe("herramientas", () => {
  it("las nuevas existen, con su nivel y en algún grupo; la memoria tiene una sola fuente", async () => {
    const nivel = Object.fromEntries(TOOL_DEFS.map((t) => [t.name, t.nivel]));
    expect(nivel).toMatchObject({ saldos_cliente: "ver", borrador_venta_sii: "ver", anular_envio: "borradores", usar_saldo_cliente: "completo" });
    for (const n of ["saldos_cliente", "borrador_venta_sii", "anular_envio", "usar_saldo_cliente"]) expect(GROUPS.some((g) => g.tools.includes(n)), n).toBe(true);
    const def = (n: string) => TOOL_DEFS.find((t) => t.name === n)!.description;
    expect(def("memoria")).toMatch(/la que manda/);
    expect(def("memoria_negocio")).toMatch(/La memoria que manda es «memoria»/);
    // El nombre anterior sigue respondiendo.
    const b = new DemoBackend();
    expect(txt(await runTool(b, "ver", "notas_negocio", {}))).toBe(txt(await runTool(b, "ver", "memoria", {})));
  });

  it("borrador_venta_sii muestra la factura sin timbrar, y emitir_venta_sii sin confirmar hace lo mismo", async () => {
    const b = new DemoBackend();
    const { n } = await venta(b, 5_000, "credito");
    const antes = (await b.siiDocuments()).length;
    for (const [tool, args] of [["borrador_venta_sii", { confirmar: true }], ["emitir_venta_sii", {}], ["emitir_venta_sii", { confirmar: false }]] as const) {
      const r = await runTool(b, tool === "borrador_venta_sii" ? "ver" : "completo", tool, { venta: n, ...args });
      if (!r.isError) expect(txt(r)).toMatch(/aún no se timbra ni usa folio/);
      expect((await b.siiDocuments()).length, tool).toBe(antes);
    }
  });
});
