// Las herramientas del equipo contra la demostración: el contexto para contestarle a un cliente, el cuadre
// y el lote del banco, inventario y órdenes de compra, clientes nuevos y recados.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoBackend } from "../data/demo/store";
import type { InboxMail } from "../data";
import { ocOf, sameOc, squareText } from "./equipo";
import { runTool } from "./tools";

const txt = (r: { content: { text: string }[]; isError?: boolean }) => r.content.map((c) => c.text).join("\n");
const MAILBOX = { host: "smtp.correo.cl", port: 465, security: "tls", username: "ventas@negocio.cl", password: "x", from_name: "Negocio", from_email: "ventas@negocio.cl", reply_to: "", bcc_self: false, agent_send: true, inbox_read: true };
const mail = (p: Partial<InboxMail>): InboxMail => ({ uid: 1, date: new Date(Date.now() - 86_400_000).toISOString(), from_name: "", from_email: "", to: ["ventas@negocio.cl"], cc: [], subject: "", text: "", html: "", seen: false, attachments: [], auto: false, is_reply: false, truncated: false, ...p });
beforeAll(() => { vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; }); });
afterAll(() => { vi.unstubAllGlobals(); });

describe("contestarle a un cliente", () => {
  it("la bandeja separa lo respondido y contexto_cliente junta todo lo que hace falta", async () => {
    const b = new DemoBackend();
    await b.mailSave(MAILBOX as never);
    const p = (await b.searchProducts("martillo"))[0]!;
    const c = await b.addCustomer({ name: "Constructora Ejemplo", rut: "76.123.456-0", kind: "empresa", email: "compras@constructora-ejemplo.cl" });
    b.demoInbox = [
      mail({ uid: 10, from_name: "Ana Soto", from_email: "ana@constructora-ejemplo.cl", subject: "Precio de martillos", text: `Hola, ¿cuánto vale el ${p.name} y tienen stock?`, message_id: "a1@constructora-ejemplo.cl" }),
      mail({ uid: 11, from_name: "Luis", from_email: "luis@otra-ejemplo.cl", subject: "Horario", text: "¿Atienden el sábado?", message_id: "l1@otra-ejemplo.cl" }),
    ];
    b.demoSent["ventas@negocio.cl"] = [
      mail({ uid: 90, date: new Date(Date.now() - 3_600_000).toISOString(), from_email: "ventas@negocio.cl", to: ["luis@otra-ejemplo.cl"], subject: "RE: Horario", text: "Hola Luis, sí: atendemos los sábados de 10 a 14 horas.\n\nSaludos", is_reply: true, replies_to: ["l1@otra-ejemplo.cl"], message_id: "r1@negocio.cl" }),
      mail({ uid: 91, date: new Date(Date.now() - 40 * 86_400_000).toISOString(), from_email: "ventas@negocio.cl", to: ["pedro@tercera.cl"], subject: "RE: Precio de martillos", text: "Hola Pedro, el martillo está en la lista y lo despachamos el mismo día.\n\nEl lun, Pedro escribió:\n> ¿Cuánto vale el martillo y tienen stock?", is_reply: true, message_id: "r2@negocio.cl" }),
    ];
    const box = txt(await runTool(b, "ver", "correo_bandeja", { dias: 3 }));
    expect(box).toMatch(/SIN RESPONDER \(1[\s\S]*\[10\] .*Ana Soto/);
    expect(box).toMatch(/YA RESPONDIDOS \(1\)[\s\S]*\[11\] Luis · «Horario» · respondido el .*atendemos los sábados/);
    expect(box.indexOf("[11]")).toBeGreaterThan(box.indexOf("YA RESPONDIDOS"));
    // De lo enviado aprendió cómo responde.
    expect(await b.replyExamplesCount()).toEqual([2, 0]);

    const ctx = txt(await runTool(b, "ver", "contexto_cliente", { correo: 10 }));
    expect(ctx).toContain("Todavía no se le responde.");
    expect(ctx).toContain(`CLIENTE ${c.name}`); // por el dominio de su correo
    expect(ctx).toMatch(new RegExp(`PRODUCTOS QUE PARECE NOMBRAR[\\s\\S]*${p.name}`));
    expect(ctx).toMatch(/ASÍ HA RESPONDIDO EL NEGOCIO ANTES[\s\S]*lo despachamos el mismo día/);
    expect(txt(await runTool(b, "ver", "contexto_cliente", { correo: 11 }))).toMatch(/YA SE LE RESPONDIÓ el .*No le escribas lo mismo otra vez/);
    // Alguien que no está en las fichas también se atiende.
    expect(txt(await runTool(b, "ver", "contexto_cliente", { telefono: "+56 9 8888 7777", texto: "¿Venden taladros?" }))).toContain("puede ser alguien nuevo");
    expect((await runTool(b, "ver", "contexto_cliente", {})).isError).toBe(true);
  });
});

describe("reconoce la orden de compra de un correo", () => {
  it("la lee del asunto o del adjunto y la compara aunque esté escrita distinto", () => {
    expect(ocOf("RV: Orden de Compra N° 228 Laboratorio")).toBe("228");
    expect(ocOf("Envío OC 1000001-12-AG26 adjunta")).toBe("1000001-12-AG26");
    expect(ocOf("Factura pendiente OC_4500062046.pdf")).toBe("4500062046");
    expect(ocOf("Consulta por stock de sensores")).toBe("");
    expect(sameOc("OC 2274-304", "2274/0304")).toBe(true);
    expect(sameOc("OC 228", "229")).toBe(false);
    expect(sameOc("", "228")).toBe(false);
  });
});

describe("cuadrar la caja con el banco", () => {
  it("explica la diferencia, concilia junto lo seguro y deja fuera lo que no se sabe", async () => {
    const b = new DemoBackend();
    const acc = (await b.moneyAccounts()).find((a) => a.kind === "banco")!;
    const due = (await b.listSales({ view: "por_cobrar" }))[0]!;
    const debt = due.total_minor - due.paid_minor;
    const today = new Date().toISOString().slice(0, 10);
    const start = (await b.moneyAccounts()).find((a) => a.uid === acc.uid)!.balance_minor;
    await b.importBankStatement(acc.uid, "c.csv", [
      { date: today, description: `TRANSF DE ${due.customer_name}`, reference: null, amount_minor: debt, balance_minor: null },
      { date: today, description: "ABONO DESCONOCIDO", reference: null, amount_minor: 7_777, balance_minor: start + debt + 7_777 },
    ] as never);
    const q = txt(await runTool(b, "ver", "cuadre_banco", { cuenta: acc.name }));
    expect(q).toMatch(/De dónde sale:\n- Entró al banco y no está en NÚCLEO: 2/);
    expect(q).toMatch(/CON UNA SUGERENCIA SEGURA \(1\)[\s\S]*cobrar: .*\(registra dinero\)/);
    expect(q).toMatch(/SIN IDENTIFICAR \(1\)[\s\S]*ABONO DESCONOCIDO/);
    // «Solo lo registrado» no toca lo que registra dinero.
    expect(txt(await runTool(b, "completo", "conciliar_lote", { cuenta: acc.name, todos_seguros: true, solo: "registrados" }))).toMatch(/No hay movimientos/);
    expect((await runTool(b, "completo", "conciliar_lote", { cuenta: acc.name })).isError).toBe(true);
    const done = txt(await runTool(b, "completo", "conciliar_lote", { cuenta: acc.name, todos_seguros: true }));
    expect(done).toContain("Conciliados 1 de 1");
    expect(done).toMatch(/Entró al banco y no está en NÚCLEO: 1 por \$7\.777/);
    expect((await b.listSales({ view: "por_cobrar" })).some((s) => s.uid === due.uid)).toBe(false);
  });
  it("dice que está cuadrada cuando lo está", () => {
    const z = { count: 0, amount_minor: 0 };
    expect(squareText({ account: "Banco", date: "2026-12-29", first_date: "2026-12-01", bank_minor: 10, books_minor: 10, diff_minor: 0, opening_minor: 0, in_pending: z, out_pending: z, ignored: z, in_missing: z, out_missing: z, crossed_minor: 0 })).toContain("Está cuadrada");
  });
});

describe("inventario, compras, clientes nuevos y recados", () => {
  it("pide a un proveedor, recibe y el stock sube; un conteo lo corrige", async () => {
    const b = new DemoBackend();
    const p = (await b.searchProducts("")).find((x) => x.kind === "producto" && x.sku)!;
    await b.addSupplier({ name: "Proveedor de Prueba" } as never);
    expect(txt(await runTool(b, "ver", "inventario", {}))).toMatch(/^Inventario: \d+ productos/);
    const oc = txt(await runTool(b, "borradores", "crear_orden_compra", { proveedor: "Proveedor de Prueba", lineas: [{ producto: p.sku, cantidad: 5, costo_neto: 1000 }], emitir: true }));
    const number = /^(\S+) ·/.exec(oc)![1]!;
    expect(txt(await runTool(b, "ver", "ordenes_compra", {}))).toContain(number);
    const got = txt(await runTool(b, "completo", "recibir_orden_compra", { orden: number }));
    expect(got).toContain("el stock ya se sumó");
    expect((await b.searchProducts(p.sku))[0]!.on_hand_milli).toBe(p.on_hand_milli + 5000);
    expect((await runTool(b, "completo", "recibir_orden_compra", { orden: number })).isError).toBe(true);
    const adj = txt(await runTool(b, "completo", "ajustar_stock", { productos: [{ producto: p.sku, contado: 3 }], motivo: "conteo de fin de mes" }));
    expect(adj).toMatch(/→ 3/);
    const main = (await b.warehouses()).find((w) => w.is_default)!;
    expect((await b.productInventory(p.uid)).by_warehouse.find((w) => w.warehouse_uid === main.uid)!.on_hand_milli).toBe(3000);
    expect((await runTool(b, "borradores", "ajustar_stock", { productos: [{ producto: p.sku, contado: 1 }], motivo: "prueba" })).isError).toBe(true);
    expect((await runTool(b, "completo", "ajustar_stock", { productos: [{ producto: p.sku, contado: 1 }, { producto: p.sku, diferencia: 1 }], motivo: "prueba" })).isError).toBe(true);
  });

  it("anota posibles clientes con su fuente, sin repetir ni a quien ya compra, y cuida el primer correo", async () => {
    const b = new DemoBackend();
    await b.mailSave(MAILBOX as never);
    await b.addCustomer({ name: "Clínica Conocida", kind: "empresa", email: "compras@conocida-ejemplo.cl" });
    const r = txt(await runTool(b, "borradores", "guardar_posible_cliente", { lista: [
      { nombre: "Farmacia Uno", correo: "hola@uno-ejemplo.cl", fuente: "https://directorio-ejemplo.cl", por_que: "Guarda vacunas" },
      { nombre: "Clínica Conocida Norte", correo: "norte@conocida-ejemplo.cl", fuente: "https://directorio-ejemplo.cl" },
      { nombre: "Sin fuente", correo: "x@y-ejemplo.cl" },
    ] }));
    expect(r).toMatch(/Farmacia Uno.*sin contactar/);
    expect(r).toMatch(/ya es tu cliente \(Clínica Conocida\)/);
    expect(r).toMatch(/Sin fuente: .*de dónde salió/i);
    const send = (texto: string) => runTool(b, "completo", "enviar_correo", { para: "hola@uno-ejemplo.cl", asunto: "Temperatura", texto });
    vi.spyOn(b, "agentsOutWait").mockResolvedValue(null);
    await b.agentCallBegin("enviar_correo", {});
    expect(txt(await send("Hola, vendemos sensores."))).toMatch(/cómo pedir que no le escriban/);
    expect((await send("Hola, vendemos sensores. Si prefieres que no te escribamos, responde «no».")).isError).toBeFalsy();
    const list = txt(await runTool(b, "ver", "posibles_clientes", {}));
    expect(list).toMatch(/Farmacia Uno.*contactado, sin respuesta/);
    const id = /id (\S+)$/m.exec(list)![1]!;
    expect(txt(await runTool(b, "borradores", "guardar_posible_cliente", { id, estado: "no_contactar", nota: "pidió que no" }))).toContain("pidió que no le escriban");
    expect(txt(await send("Hola de nuevo. No te volveremos a contactar."))).toMatch(/pidió que no le escribieran/);
  });

  it("deja un recado a una persona del equipo y lo da por hecho", async () => {
    const b = new DemoBackend();
    await b.createUser({ username: "sofia", display_name: "Sofía Ejemplo", roles: ["admin"], password: "Clave-de-prueba-1" } as never);
    expect(txt(await runTool(b, "borradores", "dejar_recado", { para: "Sofía", texto: "La OC 555 no trae casilla", sobre: "OC 555" }))).toContain("Recado para Sofía Ejemplo");
    expect((await runTool(b, "borradores", "dejar_recado", { para: "Nadie", texto: "hola a todos" })).isError).toBe(true);
    const l = txt(await runTool(b, "ver", "recados", {}));
    expect(l).toContain("OC 555: La OC 555 no trae casilla");
    await runTool(b, "borradores", "dejar_recado", { hecho: /id (\S+)$/m.exec(l)![1]! });
    expect(txt(await runTool(b, "ver", "recados", {}))).toContain("No hay recados abiertos");
  });
});
