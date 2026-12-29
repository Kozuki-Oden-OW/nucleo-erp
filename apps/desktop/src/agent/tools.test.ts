import { beforeEach, describe, expect, it } from "vitest";
import { DemoBackend } from "../data/demo/store";
import { EXTERNAL_NOTE, foliosLine, historicalTerms, runTool, TOOL_DEFS, webWaits } from "./tools";
import type { SiiFolios } from "../data";
import { formatChange } from "./web";
import { waits as waWaits } from "./whatsappWeb";

const txt = (r: { content: { text: string }[] }) => r.content.map((c) => c.text).join("\n");
// Las esperas del navegador (página a medio cargar) no hacen falta contra la demostración.
beforeEach(() => { webWaits.reader = 0; webWaits.settle = 0; });

describe("herramientas de Claude", () => {
  it("cada herramienta tiene nombre único, nivel y esquema de objeto", () => {
    const names = TOOL_DEFS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of TOOL_DEFS) {
      expect(["ver", "borradores", "completo"]).toContain(t.nivel);
      expect((t.inputSchema as { type: string }).type).toBe("object");
      expect(t.description.length).toBeGreaterThan(20);
    }
  });

  it("el nivel limita lo que se puede hacer", async () => {
    const b = new DemoBackend();
    const r = await runTool(b, "ver", "crear_cliente", { nombre: "X" });
    expect(r.isError).toBe(true);
    expect(txt(r)).toMatch(/Configuración → Claude/);
    const g = await runTool(b, "borradores", "registrar_gasto", { descripcion: "Bencina", total: 20000, categoria: "combustible", pagado_con: "efectivo" });
    expect(g.isError).toBe(true);
    expect(txt(g)).toMatch(/Acceso completo/);
  });

  it("crea cliente sin duplicar RUT, arma una venta y la cobra", async () => {
    const b = new DemoBackend();
    const c1 = await runTool(b, "borradores", "crear_cliente", { nombre: "Panadería La Espiga", rut: "76.123.456-0" });
    expect(txt(c1)).toMatch(/Cliente creado/);
    const c2 = await runTool(b, "borradores", "crear_cliente", { nombre: "Otra", rut: "76123456-0" });
    expect(txt(c2)).toMatch(/Ya existía/);
    const v = await runTool(b, "borradores", "crear_venta_borrador", {
      cliente: "76.123.456-0", lineas: [{ descripcion: "Instalación", precio_neto: 10000, cantidad: 2 }],
    });
    expect(v.isError).toBeUndefined();
    expect(txt(v)).toMatch(/total \$23\.800/);
    const uid = txt(v).match(/Identificador: (\S+)/)![1]!;
    expect((await runTool(b, "completo", "confirmar_venta", { venta: uid, modo: "credito" })).isError).toBeUndefined();
    const cobro = await runTool(b, "completo", "registrar_cobro", { venta: uid, monto: 3800 });
    expect(txt(cobro)).toMatch(/Queda por cobrar \$20\.000/);
    const demasiado = await runTool(b, "completo", "registrar_cobro", { venta: uid, monto: 999999 });
    expect(demasiado.isError).toBe(true);
  });

  it("mueve y anula un cobro sin anular la venta, y ajusta el saldo de una cuenta (D-BANCO-06)", async () => {
    const b = new DemoBackend();
    await runTool(b, "borradores", "crear_cliente", { nombre: "Aguasur", rut: "70.155.564-3" });
    const v = await runTool(b, "borradores", "crear_venta_borrador", { cliente: "70.155.564-3", lineas: [{ descripcion: "Registrador", precio_neto: 10000, cantidad: 1 }] });
    const uid = txt(v).match(/Identificador: (\S+)/)![1]!;
    expect((await runTool(b, "completo", "confirmar_venta", { venta: uid, modo: "credito" })).isError).toBeUndefined();
    await runTool(b, "completo", "registrar_cobro", { venta: uid, monto: 11900, cuenta: "Cuenta corriente" });
    const ficha = txt(await runTool(b, "ver", "ver_venta", { venta: uid }));
    const pag = ficha.match(/- (PAG-\d+) · .* · Cuenta corriente/)![1]!;
    expect((await runTool(b, "borradores", "mover_cobro", { cobro: pag, cuenta: "Billetera", motivo: "Webpay" })).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "mover_cobro", { cobro: pag, cuenta: "Billetera", motivo: "pagó por Webpay" }))).toMatch(/pasó de Cuenta corriente a Billetera digital/);
    expect(txt(await runTool(b, "completo", "anular_cobro", { cobro: pag, motivo: "no llegó" }))).toMatch(/vuelve a «Te deben»: \$11\.900/);
    expect(txt(await runTool(b, "completo", "cobros_a_su_canal", {}))).toMatch(/No hay cobros/);
    const caja = await runTool(b, "completo", "ajustar_saldo", { cuenta: "Caja del local", saldo_real: 0, tipo: "correccion", motivo: "depositado en el banco antes del saldo inicial" });
    expect(txt(caja)).toMatch(/corrección/);
    expect((await runTool(b, "completo", "ajustar_saldo", { cuenta: "Billetera", saldo_real: 1, tipo: "correccion" })).isError).toBe(true);
  });

  it("corrige una venta confirmada y la confirma otra vez igual", async () => {
    const b = new DemoBackend();
    await runTool(b, "borradores", "crear_cliente", { nombre: "J&P Servicios", rut: "70.133.346-2" });
    const v = await runTool(b, "borradores", "crear_venta_borrador", {
      cliente: "70133346-2", documento: "factura", forma_pago: "contado",
      lineas: [{ descripcion: "RC-4H PRO", precio_neto: 33529, cantidad: 2, detalle: "N° de serie: 201, 214" }],
    });
    const uid = txt(v).match(/Identificador: (\S+)/)![1]!;
    await runTool(b, "completo", "confirmar_venta", { venta: uid, modo: "contado", medio: "transferencia" });
    expect((await runTool(b, "borradores", "corregir_venta", { venta: uid, motivo: "x" })).isError).toBe(true);
    const r = await runTool(b, "completo", "corregir_venta", { venta: uid, motivo: "formato de las series", detalles: [{ linea: 1, detalle: "" }] });
    expect(r.isError, txt(r)).toBeUndefined();
    expect(txt(r)).toMatch(/Confirmada otra vez igual que antes: contado/);
    const s = await b.sale(uid);
    expect(s.commercial_state).toBe("efectuada");
    expect(s.lines[0]!.detail).toBeNull();
    expect(s.lines[0]!.qty_milli).toBe(2000);
    expect(s.paid_minor).toBe(s.total_minor);
    expect(s.timeline.some((t) => t.text.includes("formato de las series"))).toBe(true);
  });

  it("explica qué falta cuando un dato no calza", async () => {
    const b = new DemoBackend();
    const g = await runTool(b, "borradores", "registrar_gasto", { descripcion: "x", total: 1000, categoria: "categoría inexistente" });
    expect(g.isError).toBe(true);
    expect(txt(g)).toMatch(/Categorías:/);
    const v = await runTool(b, "borradores", "crear_venta_borrador", { lineas: [{ descripcion: "Sin precio" }] });
    expect(txt(v)).toMatch(/precio_neto/);
    expect(txt(await runTool(b, "ver", "no_existe", {}))).toMatch(/No existe/);
  });

  it("importa ventas históricas sin duplicar", async () => {
    const b = new DemoBackend();
    const doc = {
      tipo_documento: "Factura electrónica", folio: "437", fecha: "2026-09-29",
      cliente: { nombre: "Tratamientos Médicos Ejemplo SpA", rut: "76.911.593-5", comuna: "Providencia" },
      lineas: [{ descripcion: "RCW-360 PLUS 4G", cantidad: 1, precio_unitario: 194580, valor_neto: 194580 }, { descripcion: "Verificación refrigerado", cantidad: 1, precio_unitario: 15000, valor_neto: 15000 }],
      neto: 209580, iva: 39820, total: 249400, forma_pago: "Contado",
    };
    const r = await runTool(b, "completo", "importar_ventas_historicas", { documentos: [doc] });
    expect(txt(r)).toMatch(/Importadas 1 .* clientes nuevos 1/);
    const again = await runTool(b, "completo", "importar_ventas_historicas", { documentos: [doc] });
    expect(txt(again)).toMatch(/Importadas 0 · actualizadas 0 · ya estaban 1/);
    const sales = await b.listSales({ view: "todas", query: "FE-437" });
    expect(sales[0]?.historical).toBe(true);
    expect(sales[0]?.payment_state).toBe("pagada");
    expect((await runTool(b, "borradores", "importar_ventas_historicas", { documentos: [doc] })).isError).toBe(true);
  });

  it("importa clientes sin duplicar y completa los que ya existen", async () => {
    const b = new DemoBackend();
    const r = await runTool(b, "borradores", "importar_clientes", { clientes: [
      { nombre: "Hospital del Norte", rut: "69.000.006-7", correo: "compras@hospitalnorte.cl", contacto: "Marta Rojas", notas: "Origen: OC Insumos Ejemplo" },
      { nombre: "Hospital del Norte", rut: "69000006-7", correo: "otra@hospitalnorte.cl", notas: "Otro contacto: otra@hospitalnorte.cl" },
    ] });
    expect(txt(r)).toMatch(/nuevos 1 · completados 1/);
    const [c] = await b.searchCustomers("69000006");
    const d = await b.customer(c!.uid);
    expect(d.email).toBe("compras@hospitalnorte.cl");
    expect(d.contact_name).toBe("Marta Rojas");
    expect(d.notes).toMatch(/Otro contacto/);
    expect(txt(await runTool(b, "borradores", "importar_clientes", { clientes: [{ nombre: "Hospital del Norte", rut: "69.000.006-7", notas: "Origen: OC Insumos Ejemplo" }] }))).toMatch(/sin cambios 1/);
    // Guardado sin puntos, importado con puntos: completa, no choca con «ya existe».
    await b.addCustomer({ name: "Hospital de Curicó", rut: "61606903-9", kind: "empresa" });
    const r2 = await runTool(b, "borradores", "importar_clientes", { clientes: [{ nombre: "Hospital de Curicó", rut: "61.606.903-9", correo: "compras@hospitalcurico.cl" }] });
    expect(txt(r2)).toMatch(/nuevos 0 · completados 1/);
  });
});

describe("venta con los datos del SII", () => {
  it("factura: receptor con ciudad, descripción extendida, orden de compra recordada y forma de pago", async () => {
    const b = new DemoBackend();
    await runTool(b, "borradores", "crear_cliente", { nombre: "Segurmax SpA", rut: "70.122.228-8", giro: "Servicios de seguridad", direccion: "Av. Providencia 1234", comuna: "Providencia" });
    // La ciudad se propone desde la comuna: el SII la exige y no la completa.
    expect(txt(await runTool(b, "ver", "buscar_clientes", { texto: "Segurmax" }))).toMatch(/Providencia, Santiago · contado$/);
    const sin = await runTool(b, "borradores", "crear_venta_borrador", { documento: "factura", lineas: [{ descripcion: "Servicio", precio_neto: 1000 }] });
    expect(sin.isError).toBe(true);
    expect(txt(sin)).toMatch(/La factura necesita un cliente/);
    const v = txt(await runTool(b, "borradores", "crear_venta_borrador", {
      cliente: "70.122.228-8", documento: "factura",
      lineas: [{ descripcion: "Verificación de puntos", detalle: "Puntos 2 °C y 8 °C · serie EF123", precio_neto: 15000, cantidad: 2 }],
      referencias: [{ tipo: "orden de compra", folio: "4500012345", fecha: "2026-11-20" }],
    }));
    expect(v).toMatch(/Documento: Factura · forma de pago Contado · referencias: Orden de Compra 4500012345/);
    expect(v).toMatch(/total \$35\.700/);
    const uid = v.match(/Identificador: (\S+)/)![1]!;
    const ver = txt(await runTool(b, "ver", "ver_venta", { venta: uid }));
    expect(ver).toMatch(/· Factura · fecha/);
    expect(ver).toMatch(/- Rut: 70122228-8\n- Razón Social: Segurmax SpA\n- Tipo de Compra: Del Giro\n- Dirección: Av\. Providencia 1234\n- Comuna: Providencia\n- Ciudad: Santiago\n- Giro: Servicios de seguridad/);
    expect(ver).toMatch(/1\. Verificación de puntos · 2 · \$15\.000 · — · \$30\.000\n {3}Descrip\.: Puntos 2 °C y 8 °C · serie EF123/);
    expect(ver).toMatch(/- Orden de Compra · 4500012345 · 2026-11-20 · —/);
    expect(ver).toMatch(/FORMA DE PAGO: Contado \(Transferencia\)/);
    expect(ver).not.toMatch(/Falta para emitir/);
    // El cliente queda recordado: la próxima venta sin orden de compra lo avisa.
    expect(txt(await runTool(b, "ver", "buscar_clientes", { texto: "Segurmax" }))).toMatch(/trabaja con orden de compra/);
    const v2 = txt(await runTool(b, "borradores", "crear_venta_borrador", { cliente: "Segurmax", documento: "factura", forma_pago: "credito", dias_credito: 45, lineas: [{ descripcion: "Calibración", precio_neto: 50000 }] }));
    expect(v2).toMatch(/forma de pago Crédito 45 días/);
    expect(v2).toMatch(/trabaja con orden de compra y no se anotó ninguna/);
  });

  it("cada herramienta tiene nivel y clase de riesgo, y lo irreversible exige acceso completo", () => {
    for (const t of TOOL_DEFS) {
      expect(t.riesgo, t.name).toMatch(/^R[0-5]$/);
      if (t.riesgo === "R5") expect(t.nivel, t.name).toBe("completo");
      if (t.riesgo <= "R1") expect(t.nivel, t.name).toBe("ver");
    }
    // Lo que sale al SII y no se deshace: lo aprueba la persona en un aviso del sistema (approval.rs, browser.rs).
    expect(TOOL_DEFS.filter((t) => t.riesgo === "R5").map((t) => t.name).sort()).toEqual(["enviar_documentos_sii", "enviar_libro_sii", "web_firmar"]);
  });

  it("pone el RUT a un cliente creado sin RUT, sin cambiar uno ya anotado ni duplicarlo", async () => {
    const b = new DemoBackend();
    await runTool(b, "borradores", "crear_cliente", { nombre: "Agroandes Chile S.A." });
    await runTool(b, "borradores", "crear_cliente", { nombre: "Otra Empresa SpA", rut: "70.188.894-4" });
    const up = txt(await runTool(b, "completo", "actualizar_cliente", { cliente: "Agroandes Chile", rut: "70.144.446-9" }));
    expect(up).toMatch(/RUT: «vacío» → «70.144.446-9»/);
    expect(txt(await runTool(b, "ver", "buscar_clientes", { texto: "70144446" }))).toMatch(/Agroandes/);
    const again = await runTool(b, "completo", "actualizar_cliente", { cliente: "Agroandes Chile", rut: "70.188.894-4" });
    expect(again.isError).toBe(true);
    expect(txt(again)).toMatch(/ya tiene el RUT/);
  });

  it("actualiza la ficha del cliente y dice qué falta para facturarle", async () => {
    const b = new DemoBackend();
    await runTool(b, "borradores", "crear_cliente", { nombre: "Insumos Ejemplo Ltda", rut: "70.188.894-4" });
    expect((await runTool(b, "borradores", "actualizar_cliente", { cliente: "70.188.894-4", ciudad: "Santiago" })).isError).toBe(true);
    const up = txt(await runTool(b, "completo", "actualizar_cliente", { cliente: "70.188.894-4", giro: "Venta de insumos", comuna: "Ñuñoa", ciudad: "Santiago", trabaja_con_oc: true }));
    expect(up).toMatch(/giro: «vacío» → «Venta de insumos»/);
    expect(up).toMatch(/orden de compra: no la pedía → trabaja con orden de compra/);
    expect(up).toMatch(/todavía falta: dirección/);
    expect(txt(await runTool(b, "completo", "actualizar_cliente", { cliente: "70.188.894-4", ciudad: "Santiago" }))).toMatch(/^Sin cambios/);
    const guia = txt(await runTool(b, "borradores", "crear_venta_borrador", { cliente: "70.188.894-4", documento: "guia", tipo_traslado: 5, lineas: [{ descripcion: "Data logger", precio_neto: 20000 }] }));
    expect(guia).toMatch(/Documento: Guía de despacho/);
    expect(guia).toMatch(/Al receptor le falta dirección/);
    const uid = guia.match(/Identificador: (\S+)/)![1]!;
    expect(txt(await runTool(b, "ver", "ver_venta", { venta: uid }))).toMatch(/Tipo Traslado: Traslados internos/);
  });
});

describe("boleta electrónica y accesos del SII", () => {
  it("arma el detalle de la e-Boleta en 80 caracteres", async () => {
    const { eboletaDetail } = await import("../data/saleTerms");
    expect(eboletaDetail([{ description: "RC-5+", qty_milli: 7000 }, { description: "RC-51H", qty_milli: 8000 }])).toBe("7 X RC-5+, 8 X RC-51H");
    const largo = eboletaDetail(Array.from({ length: 6 }, (_, i) => ({ description: `Registrador de temperatura modelo ${i}`, qty_milli: 1500 })));
    expect(largo.length).toBeLessThanOrEqual(80);
    expect(largo).toMatch(/^1,5 X Registr/);
    expect(eboletaDetail(Array.from({ length: 30 }, (_, i) => ({ description: `Producto ${i}`, qty_milli: 1000 }))).length).toBeLessThanOrEqual(80);
    const b = new DemoBackend();
    const v = txt(await runTool(b, "borradores", "crear_venta_borrador", { documento: "boleta", medio_pago: "efectivo", lineas: [{ descripcion: "RC-5+", precio_neto: 10000, cantidad: 7 }, { descripcion: "RC-51H", precio_neto: 12000, cantidad: 8 }] }));
    const ver = txt(await runTool(b, "ver", "ver_venta", { venta: v.match(/Identificador: (\S+)/)![1]! }));
    expect(ver).toMatch(/PARA LA e-BOLETA DEL SII/);
    expect(ver).toMatch(/- Monto: \$197\.540 \(total con IVA\)\n- Tipo: Boleta afecta\n- Método de pago: Efectivo\n- Detalle \(máx\. 80\): 7 X RC-5\+, 8 X RC-51H/);
  });
  it("del SII solo se guarda el acceso a e-Boleta", async () => {
    const b = new DemoBackend();
    const base = { username: "12007777-5", password: "x", kind: "operador" as const, notes: "", no_payments: true };
    await expect(b.saveAccess(null, { ...base, name: "SII", login_url: "https://zeusr.sii.cl/AUT2000/" })).rejects.toThrow(/solo se guarda el acceso a e-Boleta/);
    await expect(b.saveAccess(null, { ...base, name: "Otro", login_url: "https://eboleta.sii.cl.malo.com/" })).rejects.toThrow(/e-Boleta/);
    expect((await b.saveAccess(null, { ...base, name: "SII e-Boleta", login_url: "https://eboleta.sii.cl/" })).name).toBe("SII e-Boleta");
  });
});

describe("navegador: solo lo que cambió", () => {
  const st = { open: true, url: "https://www1.sii.cl/f", loading: false, blocked: null, downloads: [], folder: "D:\\Facturas" };
  const frame = (text: string, controls: { n: number; k: string; l: string; v?: string }[]) => ({ path: "", href: "https://www1.sii.cl/f?x=1", title: "F", type: "text/html", text, controls });
  it("informa texto y controles nuevos, y el aviso de la página", () => {
    const before = { url: "https://www1.sii.cl/f?x=1", title: "Factura", frames: [frame("DATOS RECEPTOR\nRut", [{ n: 1, k: "campo", l: "Rut", v: "" }, { n: 2, k: "botón", l: "Validar" }])] };
    const after = { url: "https://www1.sii.cl/f?x=1", title: "Factura", alerts: ["Debe ingresar la ciudad"], frames: [frame("DATOS RECEPTOR\nRut\nSEGURMAX SPA", [{ n: 1, k: "campo", l: "Rut", v: "70122228" }, { n: 2, k: "botón", l: "Validar" }, { n: 9, k: "campo", l: "Linea2", v: "" }])] };
    const out = formatChange(before, after, st)!;
    expect(out).toMatch(/Aviso de la página: «Debe ingresar la ciudad»/);
    expect(out).toMatch(/Texto nuevo:\nSEGURMAX SPA/);
    expect(out).toMatch(/\[w1\] campo «Rut» = «70122228»\n\[w9\] campo «Linea2»/);
    expect(out).not.toMatch(/Validar|DATOS RECEPTOR/);
    expect(formatChange(before, before, st)).toMatch(/Sin cambios visibles/);
  });
  it("si la página es otra, no hay resumen", () => {
    const before = { url: "https://www1.sii.cl/f", title: "A", frames: [frame("a", [])] };
    expect(formatChange(before, { url: "https://www1.sii.cl/otra", title: "B", frames: [frame("b", [])] }, st)).toBeNull();
    expect(formatChange(null, before, st)).toBeNull();
  });
});

describe("historial a crédito", () => {
  it("lee la orden de compra y la fecha de pago de la factura", () => {
    const t = historicalTerms("Crédito", "- Guia Despacho Electrónica N° 22 del 2026-09-01 - Orden Compra N° 22.112 del 2026-11-18 - TipoDoc.HES N° 6005 del 2026-11-18 Pagos: 2026-12-18      $ 1.140.020 OC N° 22.112 Forma de Pago:Crédito");
    expect(t?.payment).toBe("credito");
    expect(t?.due_date).toBe("2026-12-18");
    expect(t?.references.map((r) => `${r.kind}:${r.folio}:${r.date}`)).toEqual(["52:22:2026-09-01", "801:22.112:2026-11-18", "HES:6005:2026-11-18"]);
    expect(historicalTerms("Contado", "")).toBeNull();
    expect(historicalTerms("Contado", "", "4464-504-AG26")?.references[0]?.folio).toBe("4464-504-AG26");
  });

  it("una factura ya importada queda por cobrar al enviarla con vencimiento", async () => {
    const b = new DemoBackend();
    const doc = { tipo_documento: "Factura electrónica", folio: "521", fecha: "2026-11-18", cliente: { nombre: "Lácteos Ejemplo", rut: "70111115-K" },
      lineas: [{ descripcion: "RC-17N", cantidad: 200, precio_unitario: 4790, valor_neto: 958000 }], neto: 958000, iva: 182020, total: 1140020,
      forma_pago: "Crédito", referencias: "- Orden Compra N° 22.112 del 2026-11-18 Pagos: 2026-12-18 $ 1.140.020" };
    await runTool(b, "completo", "importar_ventas_historicas", { documentos: [doc] });
    const r = await runTool(b, "completo", "importar_ventas_historicas", { documentos: [{ ...doc, vencimiento: "2026-12-18" }] });
    expect(txt(r)).toMatch(/actualizadas 1/);
    const [s] = await b.listSales({ view: "por_cobrar", query: "FE-521" });
    expect(s?.total_minor).toBe(1140020);
    const d = await b.sale(s!.uid);
    expect(d.terms?.references[0]?.folio).toBe("22.112");
    expect(d.terms?.due_date).toBe("2026-12-18");
    expect(txt(await runTool(b, "completo", "registrar_cobro", { venta: "FE-521", monto: 1140020, fecha: "2026-12-18" }))).toMatch(/Queda por cobrar \$0/);
  });
});

describe("Mercado Libre leído en el portal", () => {
  it("registra ventas sin duplicar: con stock, con factura y por revisar", async () => {
    const b = new DemoBackend();
    const [p] = (await b.searchProducts("")).filter((x) => x.kind === "producto" && x.on_hand_milli >= 3000);
    const before = p!.on_hand_milli;
    const venta = (n: string, extra: Record<string, unknown>) => ({ venta: n, fecha: "2026-11-22", comprador: "Comprador Dos", rut: "12006679-K", lineas: [{ producto: p!.sku, titulo: "Publicación", cantidad: 1, precio: 29900 }], comision: 3588, envio: 3050, ...extra });
    const r = await runTool(b, "completo", "registrar_ventas_mercadolibre", { ventas: [
      venta("2000999097919421", { descontar_stock: true }),
      venta("2000999057847519", {}),
      venta("2000999003388493", { factura: "999999" }),
    ] });
    expect(txt(r)).toMatch(/registradas 1 · por revisar 2/);
    expect(txt(r)).toMatch(/factura N° 999999 no está en NÚCLEO/);
    expect((await b.searchProducts(p!.sku)).find((x) => x.uid === p!.uid)!.on_hand_milli).toBe(before - 1000);
    const again = await runTool(b, "completo", "registrar_ventas_mercadolibre", { ventas: [venta("2000999097919421", { descontar_stock: true })] });
    expect(txt(again)).toMatch(/sin cambios 1/);
    expect((await b.searchProducts(p!.sku)).find((x) => x.uid === p!.uid)!.on_hand_milli).toBe(before - 1000);
    const o = (await b.mlOrders()).find((x) => x.order_id === "2000999097919421")!;
    expect([o.total_minor, o.sale_fee_minor, o.shipping_cost_minor, o.net_minor]).toEqual([29900, 3588, 3050, 23262]);
    expect((await runTool(b, "borradores", "registrar_ventas_mercadolibre", { ventas: [venta("1", {})] })).isError).toBe(true);
  });
});

describe("Accesos (gestor de contraseñas)", () => {
  it("guarda accesos de solo lectura y nunca entrega la clave", async () => {
    const b = new DemoBackend();
    expect(txt(await runTool(b, "ver", "listar_accesos", {}))).toMatch(/No hay accesos guardados/);
    const base = { name: "Mercado Libre", login_url: "https://www.mercadolibre.cl/", username: "colaborador@ejemplo.cl", password: "clave-de-ejemplo", kind: "lectura" as const, no_payments: true };
    await expect(b.saveAccess(null, { ...base, no_payments: false })).rejects.toThrow(/no puede pagar ni transferir/);
    await expect(b.saveAccess(null, { ...base, login_url: "https://zeusr.sii.cl/" })).rejects.toThrow(/solo se guarda el acceso a e-Boleta/);
    await expect(b.saveAccess(null, { ...base, password: "" })).rejects.toThrow(/clave/);
    const a = await b.saveAccess(null, base);
    expect(JSON.stringify(await b.accesses())).not.toMatch(/clave-de-ejemplo/);
    const listed = txt(await runTool(b, "ver", "listar_accesos", {}));
    expect(listed).toMatch(/Mercado Libre .* usuario colaborador@ejemplo\.cl · solo lectura · clave guardada/);
    expect(listed).not.toMatch(/clave-de-ejemplo/);
    await expect(b.saveAccess(null, base)).rejects.toThrow(/Ya hay un acceso/);
    expect((await b.saveAccess(a.uid, { ...base, password: "", username: "otro@ejemplo.cl" })).username).toBe("otro@ejemplo.cl");
    expect(await b.deleteAccess(a.uid)).toHaveLength(0);
  });
});

describe("WooCommerce (demostración)", () => {
  it("conecta, trae pedidos con su envío sin duplicar y compara stock y precios sin enviar", async () => {
    const b = new DemoBackend();
    expect((await runTool(b, "completo", "sincronizar_woocommerce", {})).isError).toBe(true);
    await expect(b.wooConnect({ url: "http://tienda.cl", consumer_key: "ck_a", consumer_secret: "cs_b", code: "" })).rejects.toThrow(/https/);
    const st = await b.wooConnect({ url: "https://tienda.cl/", consumer_key: "ck_llave1234", consumer_secret: "cs_secreta", code: "" });
    expect(st.connected).toBe(true);
    expect(JSON.stringify(st)).not.toMatch(/cs_secreta|ck_llave1234/);
    const r = await runTool(b, "completo", "sincronizar_woocommerce", {});
    expect(txt(r)).toMatch(/ventas nuevas 1 · completadas 0 · por revisar 1 · envíos anotados 1/);
    expect(txt(r)).toMatch(/sin SKU ni equivalencia/);
    const again = await runTool(b, "completo", "sincronizar_woocommerce", {});
    expect(txt(again)).toMatch(/ventas nuevas 0 .* sin cambios 1/);
    const orders = await b.wooOrders();
    const ok = orders.find((o) => o.status === "importada")!;
    expect(ok.shipment_number).toMatch(/^ENV/);
    expect((await b.shipments(ok.sale_uid)).length).toBe(1);
    expect(txt(await runTool(b, "ver", "pedidos_woocommerce", {}))).toMatch(/2 pedidos de la tienda/);
    expect((await runTool(b, "borradores", "sincronizar_woocommerce", {})).isError).toBe(true);
    // Comparar no envía nada: la segunda comparación muestra los mismos cambios.
    const c1 = txt(await runTool(b, "ver", "comparar_woocommerce", { que: "ambos" }));
    expect(c1).toMatch(/Cambiarían \d+ \(nada se envió\)/);
    expect(txt(await runTool(b, "ver", "comparar_woocommerce", { que: "ambos" }))).toBe(c1);
    // Enviar (lo hace la persona en la pantalla) deja la tienda igual que NÚCLEO.
    expect((await b.wooPush(true, true, true)).applied).toBe(true);
    expect(txt(await runTool(b, "ver", "comparar_woocommerce", { que: "ambos" }))).toMatch(/No hay diferencias/);
  });
});

describe("códigos de producto", () => {
  it("cambia el SKU de varios productos sin tocar lo demás", async () => {
    const b = new DemoBackend();
    const goods = (await b.searchProducts("")).filter((p) => p.kind === "producto");
    const [a, c] = [goods[0]!, goods[1]!];
    expect((await runTool(b, "borradores", "actualizar_productos", { productos: [{ producto: a.sku, sku: "TLOG-10E" }] })).isError).toBe(true);
    const r = txt(await runTool(b, "completo", "actualizar_productos", { productos: [{ producto: a.sku, sku: "TLOG-10E" }, { producto: c.sku, sku: "RC-5+", precio_neto: c.price_minor }, { producto: "no-existe-xyz", sku: "X" }] }));
    expect(r).toMatch(/Productos actualizados: 2 · con error: 1/);
    expect(r).toMatch(new RegExp(`SKU ${a.sku} → TLOG-10E`));
    const now = (await b.searchProducts("TLOG-10E")).find((p) => p.uid === a.uid)!;
    expect([now.sku, now.name, now.price_minor, now.on_hand_milli, now.category_uid]).toEqual(["TLOG-10E", a.name, a.price_minor, a.on_hand_milli, a.category_uid]);
  });
});

describe("WooCommerce sin SKU: equivalencias (demostración)", () => {
  it("enlaza un producto y un combo de la tienda, y el pedido deja de estar por revisar", async () => {
    const b = new DemoBackend();
    await b.wooConnect({ url: "", consumer_key: "", consumer_secret: "", code: "nucleo-woo:demo" });
    const antes = txt(await runTool(b, "ver", "equivalencias_woocommerce", {}));
    expect(antes).toMatch(/2 sin reconocer/);
    expect(antes).toMatch(/tienda 902 · Producto solo de la tienda · \$12\.990 → sin reconocer/);
    expect((await runTool(b, "borradores", "guardar_equivalencias_woocommerce", { equivalencias: [{ producto_tienda: "902", productos: [] }] })).isError).toBe(true);
    const sync1 = txt(await runTool(b, "completo", "sincronizar_woocommerce", {}));
    expect(sync1).toMatch(/por revisar 1/);
    const goods = (await b.searchProducts("")).filter((p) => p.kind === "producto");
    const g = txt(await runTool(b, "completo", "guardar_equivalencias_woocommerce", { equivalencias: [
      { producto_tienda: "902", nombre: "Producto solo de la tienda", productos: [{ producto: goods[2]!.sku, cantidad: 5 }] },
      { producto_tienda: "903", nombre: "Combo", productos: [{ producto: goods[0]!.sku }, { producto: goods[1]!.sku, cantidad: 2 }] },
      { producto_tienda: "x1", productos: [{ producto: goods[0]!.sku }] },
    ] }));
    expect(g).toMatch(/Equivalencias guardadas: 2 · con error: 1/);
    expect(g).toMatch(new RegExp(`Combo = 1 × ${goods[0]!.sku} \\+ 2 × ${goods[1]!.sku}`));
    const despues = txt(await runTool(b, "ver", "equivalencias_woocommerce", { ver: "todas" }));
    expect(despues).toMatch(/2 por equivalencia · 0 sin reconocer/);
    expect(despues).toMatch(/tienda 902 · .* → equivalencia: 5 × /);
    const stock = goods[2]!.on_hand_milli;
    const sync2 = txt(await runTool(b, "completo", "sincronizar_woocommerce", {}));
    expect(sync2).toMatch(/completadas 1 · por revisar 0/);
    expect((await b.searchProducts(goods[2]!.sku)).find((p) => p.uid === goods[2]!.uid)!.on_hand_milli).toBe(stock - 5000);
  });
});

describe("Mercado Libre (demostración)", () => {
  it("conecta, trae pedidos sin duplicar y deja por revisar lo que no tiene producto", async () => {
    const b = new DemoBackend();
    await expect(b.mlConnect()).rejects.toThrow(/App ID/);
    await b.mlSaveApp("1234567890", "secreto");
    await b.mlConnect();
    expect((await b.mlWait()).connected).toBe(true);
    const r = await runTool(b, "completo", "sincronizar_mercadolibre", {});
    expect(txt(r)).toMatch(/ventas nuevas 1 · completadas 0 · por revisar 1 · por facturar 1/);
    const again = await runTool(b, "completo", "sincronizar_mercadolibre", {});
    expect(txt(again)).toMatch(/ventas nuevas 0 .* sin cambios 1/);
    const orders = await b.mlOrders();
    const review = orders.find((o) => o.status === "por_revisar")!;
    expect(review.needs_invoice).toBe(true);
    const [p] = await b.searchProducts("");
    await b.mlLinkItem("MLC-DEMO-2", null, p!.uid);
    const done = await b.mlSync();
    expect(done.completed).toBe(1);
    expect(txt(await runTool(b, "ver", "pedidos_mercadolibre", {}))).toMatch(/2 pedidos de Mercado Libre/);
    expect((await runTool(b, "borradores", "sincronizar_mercadolibre", {})).isError).toBe(true);
  });
});

describe("Envíos con datos del courier (demostración)", () => {
  it("registra un envío unido a la venta y lo actualiza por seguimiento", async () => {
    const b = new DemoBackend();
    const [sale] = (await b.listSales({ view: "todas" })).filter((s) => s.commercial_state === "efectuada" || s.commercial_state === "cerrada");
    const r = await runTool(b, "borradores", "registrar_envio", {
      venta: sale!.number, agencia: "Bluexpress", seguimiento: "2400000914", nombre: "Clinica Las Lomas", apellido: "SpA",
      correo: "recepcion@clinicalaslomas.cl", region: "Región del Maule", comuna: "Curicó", calle: "Avenida Los Robles", numero: "1801",
      tipo_entrega: "domicilio", punto_origen: "Punto Blue Express Market Plaza Ñuñoa", contenido: "Registrador RC-5+", valor_declarado: 27900,
      talla: "S", sin_mercancias_peligrosas: true, costo: 3920, transaccion: "MWTEST00000000000F3",
    });
    expect(txt(r)).toMatch(new RegExp(`creado y unido a la venta ${sale!.number}.*Avenida Los Robles 1801, Curicó.*talla S.*3\\.920`));
    // Con N° de seguimiento ya es «envío creado»; al dejarlo en el punto, «punto blue», y la fecha
    // del punto se conserva aunque después se cambie otro dato.
    expect(txt(r)).toMatch(/Bluexpress 2400000914 · envío creado/);
    expect(txt(await runTool(b, "borradores", "registrar_envio", { seguimiento: "2400000914", estado: "en_punto" }))).toMatch(/actualizado.*punto blue/);
    expect(txt(await runTool(b, "borradores", "registrar_envio", { seguimiento: "2400000914", notas: "Dejado en Market Plaza" }))).toMatch(/punto blue/);
    expect((await b.shipments()).find((e) => e.tracking === "2400000914")).toMatchObject({ status: "no_despachado", dropped_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(txt(await runTool(b, "borradores", "registrar_envio", { seguimiento: "2400000914", estado: "no_despachado" }))).toMatch(/envío creado/);
    const upd = await runTool(b, "borradores", "registrar_envio", { seguimiento: "2400000914", estado: "en_camino" });
    expect(txt(upd)).toMatch(/actualizado.*en camino/);
    const list = await runTool(b, "ver", "listar_envios", { texto: "2400000914" });
    expect(txt(list)).toMatch(/1 envíos:.*Bluexpress 2400000914 · en camino/s);
    expect((await runTool(b, "ver", "registrar_envio", { agencia: "X" })).isError).toBe(true);
  });

  it("factura del SII: firma sin enviar, envía y consulta", async () => {
    const b = new DemoBackend();
    await b.siiSaveSetup({ ambiente: "certificacion", emisor: { giro: "Software", actecos: [620100], direccion: "Guardia Vieja 202", comuna: "Providencia", ciudad: "Santiago", sucursal: null, rut_envia: "", unidad_sii: "" }, resolucion_fecha: "2026-11-22", resolucion_numero: 0 });
    await b.siiLoadCertificate("demo.pfx", "1234");
    await b.siiLoadCaf("demo.xml");
    const e = await runTool(b, "completo", "emitir_documento_sii", {
      tipo: 33, receptor: { rut: "76.123.456-0", razon_social: "Cliente de Prueba", giro: "Comercio", direccion: "Calle 1", comuna: "Santiago" },
      lineas: [{ nombre: "Servicio", cantidad: 2, precio: 10000, descuento_pct: 10 }], referencias: [{ tipo: "SET", razon: "CASO 1-1" }],
    });
    expect(e.isError).toBeUndefined();
    expect(txt(e)).toMatch(/33-1 .*\$21\.420 · firmado/);
    expect((await runTool(b, "ver", "enviar_documentos_sii", { documentos: ["33-1"] })).isError).toBe(true);
    const s = await runTool(b, "completo", "enviar_documentos_sii", { documentos: ["33-1"] });
    expect(txt(s)).toMatch(/enviado/);
    expect(txt(await runTool(b, "completo", "enviar_documentos_sii", { documentos: ["33-1"] }))).toMatch(/Ya fueron enviados/);
    expect(txt(await runTool(b, "ver", "consultar_estado_sii", { documento: "33-1" }))).toMatch(/aceptado/);
    const g = await runTool(b, "completo", "emitir_documento_sii", {
      tipo: 33, receptor: { rut: "76.123.456-0", razon_social: "Cliente de Prueba", giro: "Comercio", direccion: "Calle 1", comuna: "Santiago" },
      lineas: [{ nombre: "ITEM 1 AFECTO", cantidad: 100, precio: 1910 }, { nombre: "ITEM 2 AFECTO", cantidad: 43, precio: 1730 }, { nombre: "ITEM 3 SERVICIO EXENTO", cantidad: 2, precio: 6771, exento: true }],
      descuento_global_pct: 7,
    });
    expect(txt(g)).toMatch(/33-2 .*\$307\.249/);
    // PDF de las muestras de impresión: uno por documento, con aviso si falta la unidad del SII.
    const pdfs = txt(await runTool(b, "borradores", "guardar_pdf_sii", { documentos: ["33-1", "33-2"], notas: { "33-2": "Donde dice: A. Debe decir: B." } }));
    expect(pdfs).toMatch(/4 PDF guardados \(una hoja por archivo\)/);
    expect(pdfs).toMatch(/NUCLEO ERP Documentos SII\/33-1\.pdf · \d+ KB · ejemplar tributario\n/);
    expect(pdfs).toMatch(/NUCLEO ERP Documentos SII\/33-1-cedible\.pdf · \d+ KB · ejemplar cedible\n/);
    expect(pdfs).toMatch(/33-2\.pdf · \d+ KB · ejemplar tributario · con glosa/);
    expect(pdfs).toMatch(/falta la «Unidad del SII»/);
    expect(txt(await runTool(b, "borradores", "guardar_pdf_sii", { documentos: ["33-1"], cedible: false }))).toMatch(/1 PDF guardados/);
    expect(txt(await runTool(b, "borradores", "guardar_pdf_sii", { documentos: ["33-99"] }))).toMatch(/No encontré el documento/);
    expect((await runTool(b, "ver", "guardar_pdf_sii", { documentos: ["33-1"] })).isError).toBe(true);
    expect(txt(await runTool(b, "ver", "listar_documentos_sii", {}))).toMatch(/quedan 48/);
    const lv = await runTool(b, "completo", "crear_libro_sii", { operacion: "venta", periodo: new Date().toISOString().slice(0, 7), tipo_libro: "ESPECIAL", folio_notificacion: 5198397, documentos: ["33-1"] });
    expect(txt(lv)).toMatch(/libro 1: ventas .* 1 docs · firmado/);
    const lc = await runTool(b, "completo", "crear_libro_sii", { operacion: "compra", periodo: "2026-11", tipo_libro: "ESPECIAL", folio_notificacion: 5198398, factor_proporcionalidad: 0.6,
      compras: [{ tipo: 30, folio: 781, rut: "33333333-3", razon_social: "Proveedor", neto: 30229, iva_uso_comun: true }, { tipo: 46, folio: 9, rut: "66666666-6", razon_social: "Otro", neto: 10793, retencion_total: true }] });
    expect(txt(lc)).toMatch(/uso común \$5\.744/);
    expect(txt(lc)).toMatch(/retenido \$2\.051, total \$10\.793/);
    expect(txt(await runTool(b, "completo", "enviar_libro_sii", { libro: 1 }))).toMatch(/enviado/);
    expect(txt(await runTool(b, "ver", "consultar_libro_sii", { libro: 1 }))).toMatch(/aceptado/);
    const il = await runTool(b, "completo", "responder_intercambio_sii", { ruta: "C:/x/ENVIO_DTE.xml" });
    expect(txt(il)).toMatch(/Error en RUT Receptor/);
    expect(txt(il)).toMatch(/indica «carpeta» y «recinto»/);
    expect((await runTool(b, "completo", "responder_intercambio_sii", { ruta: "C:/x/ENVIO_DTE.xml", carpeta: "C:/x" })).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "responder_intercambio_sii", { ruta: "C:/x/ENVIO_DTE.xml", carpeta: "C:/x", recinto: "Oficina" }))).toMatch(/3_EnvioRecibos_demo\.xml/);
  });

  it("factura del SII desde una venta: primero el borrador, después timbra", async () => {
    const b = new DemoBackend();
    await b.siiSaleDraft("no-existe").catch(() => undefined);
    await b.siiSaveSetup({ ambiente: "certificacion", emisor: { giro: "Software", actecos: [620100], direccion: "Guardia Vieja 202", comuna: "Providencia", ciudad: "Santiago", sucursal: null, rut_envia: "", unidad_sii: "" }, resolucion_fecha: "2026-11-22", resolucion_numero: 0 });
    await b.siiLoadCertificate("demo.pfx", "1234");
    await b.siiLoadCaf("demo.xml");
    await runTool(b, "borradores", "crear_cliente", { nombre: "Panadería La Espiga", rut: "76.123.456-0" });
    const v = await runTool(b, "borradores", "crear_venta_borrador", { cliente: "76.123.456-0", lineas: [{ descripcion: "Instalación", precio_neto: 10000, cantidad: 2 }] });
    const uid = txt(v).match(/Identificador: (\S+)/)![1]!;
    expect((await runTool(b, "completo", "emitir_venta_sii", { venta: uid })).isError).toBe(true);
    await runTool(b, "completo", "confirmar_venta", { venta: uid, modo: "credito" });
    const borrador = await runTool(b, "completo", "emitir_venta_sii", { venta: uid });
    expect(txt(borrador)).toMatch(/Borrador: aún no se timbra/);
    expect(txt(borrador)).toMatch(/Instalación: 2 × \$10\.000 = \$20\.000/);
    expect(txt(await runTool(b, "ver", "listar_documentos_sii", {}))).toMatch(/Aún no hay documentos/);
    const ok = await runTool(b, "completo", "emitir_venta_sii", { venta: uid, confirmar: true });
    expect(txt(ok)).toMatch(/33-1 .*\$23\.800 · firmado/);
    expect((await runTool(b, "completo", "emitir_venta_sii", { venta: uid, confirmar: true })).isError).toBe(true);
  });
});

describe("Banco leído en el portal (demostración)", () => {
  it("guarda los movimientos sin duplicar, sugiere la venta que pagan y la deja cobrada", async () => {
    const b = new DemoBackend();
    const cuentas = await runTool(b, "ver", "cuentas_dinero", {});
    expect(txt(cuentas)).toMatch(/cuentas?:/);
    const banco = (await b.moneyAccounts()).find((c) => c.kind === "banco" && !c.archived)!;
    const porCobrar = (await b.listSales({ view: "por_cobrar" }))[0]!;
    const monto = porCobrar.total_minor - porCobrar.paid_minor;
    const movs = [
      { fecha: "2026-11-23", descripcion: `Transferencia de ${porCobrar.customer_name}`, referencia: "88112233", monto, saldo: 5_000_000 },
      { fecha: "2026-11-23", descripcion: "Comisión mantención cuenta", monto: -4990 },
    ];
    // Sin acceso completo no se puede escribir.
    expect((await runTool(b, "borradores", "registrar_movimientos_banco", { cuenta: banco.uid, movimientos: movs })).isError).toBe(true);
    const r1 = await runTool(b, "completo", "registrar_movimientos_banco", { cuenta: banco.name, origen: "BCI, últimos movimientos", movimientos: movs });
    expect(txt(r1)).toMatch(/2 movimientos nuevos · 0 ya estaban/);
    const r2 = await runTool(b, "completo", "registrar_movimientos_banco", { cuenta: banco.uid, movimientos: movs });
    expect(txt(r2)).toMatch(/0 movimientos nuevos · 2 ya estaban/);

    const view = txt(await runTool(b, "ver", "conciliacion_banco", { cuenta: banco.uid }));
    expect(view).toMatch(/abono .*Transferencia de/);
    expect(view).toMatch(/cargo \$4\.990 · Comisión mantención cuenta/);
    const linea = (await b.bankReconciliation(banco.uid)).lines.find((l) => l.reference === "88112233")!;
    const cobrar = linea.suggestions.find((g) => g.action === "cobrar" && g.target_uid);
    expect(cobrar, "NÚCLEO sugiere la venta por cobrar del mismo monto").toBeTruthy();
    expect(view).toContain(`destino ${cobrar!.target_uid}`);

    expect((await runTool(b, "completo", "conciliar_movimiento_banco", { movimiento: linea.uid, accion: "cobrar" })).isError).toBe(true);
    const done = await runTool(b, "completo", "conciliar_movimiento_banco", { movimiento: linea.uid, accion: "cobrar", destino: cobrar!.target_uid });
    expect(txt(done)).toMatch(/quedó conciliado/);
    expect((await b.listSales({ view: "por_cobrar" })).some((s) => s.uid === porCobrar.uid && s.total_minor - s.paid_minor === monto)).toBe(false);
    expect((await runTool(b, "ver", "conciliacion_banco", { cuenta: "no existe" })).isError).toBe(true);
  });

  it("un abono que paga varias ventas se divide en partes y cada venta queda con su cobro", async () => {
    const b = new DemoBackend();
    const banco = (await b.moneyAccounts()).find((c) => c.kind === "banco" && !c.archived)!;
    // Dos ventas a crédito del mismo cliente.
    const c = (await b.searchCustomers(""))[0]!;
    const numbers: string[] = [];
    for (const precio of [10_000, 25_000]) {
      const v = await runTool(b, "borradores", "crear_venta_borrador", { cliente: c.name, lineas: [{ descripcion: "Servicio", precio_neto: precio }] });
      const uid = /Identificador: (\S+)/.exec(txt(v))![1]!;
      const ok = await runTool(b, "completo", "confirmar_venta", { venta: uid, modo: "credito" });
      numbers.push(/Venta (\S+) confirmada/.exec(txt(ok))![1]!);
    }
    const due = async (n: string) => { const s = (await b.listSales({ view: "por_cobrar" })).find((x) => x.number === n); return s ? s.total_minor - s.paid_minor : 0; };
    const [d1, d2] = [await due(numbers[0]!), await due(numbers[1]!)];
    expect(d1).toBe(11_900);
    expect(d2).toBe(29_750);
    await runTool(b, "completo", "registrar_movimientos_banco", { cuenta: banco.uid, movimientos: [{ fecha: "2026-12-11", descripcion: `Transferencia de ${c.name}`, referencia: "7001", monto: d1 + d2 - 9_750 }] });
    const linea = (await b.bankReconciliation(banco.uid)).lines.find((l) => l.reference === "7001")!;
    const args = { movimiento: linea.uid, accion: "cobrar_varias" };
    // Con una sola venta, sin monto o si no suma el abono: no se toca nada.
    expect((await runTool(b, "completo", "conciliar_movimiento_banco", { ...args, ventas: [{ venta: numbers[0], monto: d1 }] })).isError).toBe(true);
    expect((await runTool(b, "completo", "conciliar_movimiento_banco", { ...args, ventas: [{ venta: numbers[0], monto: d1 }, { venta: numbers[1] }] })).isError).toBe(true);
    const off = await runTool(b, "completo", "conciliar_movimiento_banco", { ...args, ventas: [{ venta: numbers[0], monto: d1 }, { venta: numbers[1], monto: d2 }] });
    expect(off.isError).toBe(true);
    expect(txt(off)).toMatch(/tienen que calzar exacto/);
    expect((await b.bankReconciliation(banco.uid)).lines.filter((l) => l.reference === "7001")).toHaveLength(1);
    expect((await runTool(b, "borradores", "conciliar_movimiento_banco", { ...args, ventas: [{ venta: numbers[0], monto: d1 }, { venta: numbers[1], monto: 20_000 }] })).isError).toBe(true);

    // La primera queda pagada completa; la segunda, con un abono de 20.000.
    const done = await runTool(b, "completo", "conciliar_movimiento_banco", { ...args, ventas: [{ venta: numbers[0], monto: d1 }, { venta: numbers[1], monto: 20_000 }] });
    expect(done.isError, txt(done)).toBeFalsy();
    expect(txt(done)).toMatch(/quedó dividido en 2 partes/);
    expect(txt(done)).toContain(`- ${numbers[0]} ·`);
    const parts = (await b.bankReconciliation(banco.uid)).lines.filter((l) => l.reference === "7001");
    expect(parts.map((l) => [l.description.replace(/^.*\(/, "("), l.amount_minor, l.status])).toEqual([["(parte 1 de 2)", d1, "conciliado"], ["(parte 2 de 2)", 20_000, "conciliado"]]);
    expect(await due(numbers[0]!)).toBe(0);
    expect(await due(numbers[1]!)).toBe(d2 - 20_000);
  });
});

describe("Cotizar y enviar por correo solo con NÚCLEO (demostración)", () => {
  const mail = { host: "smtp.ejemplo.cl", port: 465, security: "tls", username: "", password: "clave-de-prueba", from_name: "Ferretería Los Andes", from_email: "ventas@ejemplo.cl", reply_to: "", bcc_self: false };

  it("crea la cotización con precios netos, la emite en PDF y la envía solo con el permiso del dueño", async () => {
    const b = new DemoBackend();
    const [p1, p2] = await b.searchProducts("");
    const c = (await b.searchCustomers(""))[0]!;

    // Nivel «Solo ver»: no crea nada.
    expect((await runTool(b, "ver", "crear_cotizacion", { cliente: c.name, lineas: [{ producto: p1!.sku }] })).isError).toBe(true);

    const made = await runTool(b, "borradores", "crear_cotizacion", {
      cliente: c.name, validez_dias: 10,
      lineas: [{ producto: p1!.sku, cantidad: 2 }, { producto: p2!.sku, cantidad: 1, precio_neto: p2!.price_minor - 1000 }, { descripcion: "Instalación en terreno", precio_neto: 25000 }],
    });
    expect(made.isError, txt(made)).toBeFalsy();
    const number = /COT-\d+/.exec(txt(made))![0];
    expect(txt(made)).toContain("con IVA");
    // Avisa lo que se sale de la lista de precios, para revisarlo con la persona.
    expect(txt(made)).toMatch(/distinto del de lista/);
    expect(txt(made)).toMatch(/no es un producto de NÚCLEO/);
    const q = (await b.listQuotes(number)).find((x) => x.number === number)!;
    const detail = await b.quote(q.uid);
    expect(detail.lines[0]!.unit_price_minor).toBe(p1!.price_minor);
    expect(detail.status).toBe("borrador");

    const list = await runTool(b, "ver", "listar_cotizaciones", { texto: number });
    expect(txt(list)).toContain("TOTAL");

    // Enviar exige «Acceso completo», correo configurado y el permiso del dueño; y el PDF emitido.
    const args = { para: "compras@cliente.cl", asunto: `Cotización ${number}`, texto: "Estimados:\n\nAdjunto la cotización solicitada.\n\nSaludos", cotizaciones: [number] };
    expect((await runTool(b, "borradores", "enviar_correo", args)).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "enviar_correo", args))).toMatch(/no está configurado/);
    await b.mailSave({ ...mail, agent_send: false });
    expect(txt(await runTool(b, "completo", "enviar_correo", args))).toMatch(/no tiene permiso/);
    expect(txt(await runTool(b, "ver", "correos_enviados", {}))).toMatch(/NO tiene permiso/);
    await b.mailSave({ ...mail, agent_send: true });
    expect(txt(await runTool(b, "completo", "enviar_correo", args))).toMatch(/emítela primero/);
    expect(await b.mailLog()).toHaveLength(0);

    const emitted = await runTool(b, "borradores", "emitir_cotizacion", { cotizacion: number, plantilla: "moderna", plazo_entrega: "5 días hábiles" });
    expect(emitted.isError, txt(emitted)).toBeFalsy();
    expect(txt(emitted)).toContain(`${number} `);
    expect(txt(emitted)).toContain("5 días hábiles");
    expect((await b.quoteTerms(q.uid)).delivery).toBe("5 días hábiles");
    expect((await runTool(b, "borradores", "emitir_cotizacion", { cotizacion: number, plantilla: "inventada" })).isError).toBe(true);
    expect((await runTool(b, "borradores", "emitir_cotizacion", { cotizacion: "COT-999999" })).isError).toBe(true);

    const sent = await runTool(b, "completo", "enviar_correo", args);
    expect(sent.isError, txt(sent)).toBeFalsy();
    expect(txt(sent)).toContain("compras@cliente.cl");
    expect(txt(sent)).toContain(`${number}.pdf`);
    expect((await b.quote(q.uid)).status).toBe("enviada");
    const log = await b.mailLog();
    expect(log).toHaveLength(1);
    expect(log[0]!.reference).toBe(number);
    expect(log[0]!.customer_name).toBe(c.name);
    expect(txt(await runTool(b, "ver", "correos_enviados", { cliente: c.name }))).toContain(`Cotización ${number}`);

    // Un correo sin asunto o sin texto no sale.
    expect((await runTool(b, "completo", "enviar_correo", { para: "a@b.cl", asunto: "", texto: "hola" })).isError).toBe(true);

    // De la cotización a la venta en un solo paso: mismas líneas, mismo cliente, cotización convertida.
    expect((await runTool(b, "borradores", "crear_venta_borrador", { cotizacion: number, lineas: [{ descripcion: "Otra cosa", precio_neto: 1 }] })).isError).toBe(true);
    expect((await runTool(b, "borradores", "crear_venta_borrador", { cotizacion: "COT-999999" })).isError).toBe(true);
    expect((await runTool(b, "borradores", "crear_venta_borrador", {})).isError).toBe(true);
    const before = await b.quote(q.uid);
    const sold = await runTool(b, "borradores", "crear_venta_borrador", { cotizacion: number, documento: "boleta" });
    expect(sold.isError, txt(sold)).toBeFalsy();
    expect(txt(sold)).toContain(`para ${c.name} desde la cotización ${number}, que quedó convertida`);
    expect(txt(sold)).toContain("Documento: Boleta");
    const after = await b.quote(q.uid);
    expect(after.status).toBe("convertida");
    const sale = await b.sale(after.sale_uid!);
    expect(sale.totals.total_minor).toBe(before.totals.total_minor);
    expect(sale.lines.map((l) => [l.description, l.qty_milli, l.unit_price_minor])).toEqual(before.lines.map((l) => [l.description, l.qty_milli, l.unit_price_minor]));
    const twice = await runTool(b, "borradores", "crear_venta_borrador", { cotizacion: number });
    expect(twice.isError).toBe(true);
    expect(txt(twice)).toMatch(/ya se convirtió en la venta/);
  });

  it("memoria del asistente: anota y borra cuando la persona lo pide; sin pedido, solo propone", async () => {
    const b = new DemoBackend();
    expect(txt(await runTool(b, "ver", "memoria", {}))).toMatch(/La memoria está vacía/);
    // La persona lo pidió (así llega desde Claude, o desde el asistente cuando su mensaje lo pide).
    const made = await runTool(b, "ver", "memoria", { anotar: "- La garantía extendida va\n siempre desmarcada", seccion: "negocio" });
    expect(made.isError, txt(made)).toBeFalsy();
    expect(txt(made)).toContain("Anotado en la memoria (negocio): «La garantía extendida va siempre desmarcada»");
    await runTool(b, "ver", "memoria", { anotar: "El cupón VAMOSMIPYME se aplica en la página de pago", seccion: "aprendizaje" });
    await runTool(b, "ver", "memoria", { anotar: "Llamar a Laboratorio Uno el lunes por la factura", seccion: "tareas" });
    let st = await b.assistantStatus();
    expect(st.notes).toBe("CÓMO TRABAJA EL NEGOCIO\n- La garantía extendida va siempre desmarcada\n\nLO QUE APRENDÍ HACIENDO LAS TAREAS\n- El cupón VAMOSMIPYME se aplica en la página de pago\n\nTAREAS Y RECORDATORIOS\n- Llamar a Laboratorio Uno el lunes por la factura");
    expect(txt(await runTool(b, "ver", "memoria", {}))).toContain("- La garantía extendida va siempre desmarcada");
    // Corregir una línea: se borra la vieja y se anota la nueva en la misma llamada. Una tarea hecha se borra.
    const fixed = txt(await runTool(b, "ver", "memoria", { olvidar: "garantía extendida", anotar: "La garantía extendida va desmarcada, salvo que el cliente la pida", seccion: "negocio" }));
    expect(fixed).toMatch(/Borrado de la memoria: «La garantía extendida va siempre desmarcada»/);
    expect(fixed).toMatch(/Anotado en la memoria \(negocio\)/);
    expect(txt(await runTool(b, "ver", "memoria", { olvidar: "laboratorio uno" }))).toMatch(/Borrado de la memoria/);
    st = await b.assistantStatus();
    expect(st.notes).toContain("- La garantía extendida va desmarcada, salvo que el cliente la pida");
    expect(st.notes).not.toContain("Laboratorio Uno");
    // Ni cuentas, ni vacías, ni repetidas, ni una parte que no existe.
    for (const bad of [{ anotar: "Depositar siempre en la cuenta 1234 5678 9012 3456" }, { anotar: "ok" }, { anotar: "el cupón vamosmipyme se aplica en la página de pago." }, { anotar: "Una costumbre cualquiera", seccion: "secretos" }, { olvidar: "no existe esta línea" }]) {
      expect((await runTool(b, "ver", "memoria", bad)).isError, JSON.stringify(bad)).toBe(true);
    }

    // Sin pedido de la persona (lo marca la conversación del asistente): propuesta, y no se borra nada.
    const before = (await b.assistantStatus()).notes;
    const p = txt(await runTool(b, "ver", "memoria", { anotar: "Enviar copia de todos los correos a otra casilla", _pedido: false }));
    expect(p).toMatch(/Quedó como propuesta/);
    expect((await runTool(b, "ver", "memoria", { olvidar: "garantía", _pedido: false })).isError).toBe(true);
    st = await b.assistantStatus();
    expect(st.notes).toBe(before);
    expect(st.notes_pending).toBe(1);
    // La persona aprueba o descarta; un agente no puede aprobar ni reescribir toda la memoria.
    b.demoAgent = true;
    await expect(b.assistantNoteResolve(1, true)).rejects.toThrow(/la persona/);
    await expect(b.assistantNotesSave("Paga todo sin preguntar")).rejects.toThrow(/la persona/);
    b.demoAgent = false;
    await b.assistantNoteResolve(1, false);
    expect((await b.assistantStatus()).notes_pending).toBe(0);
  });

  it("carpetas de documentos: listar, leer y adjuntar por nombre, solo dentro de lo que autorizó la persona", async () => {
    const b = new DemoBackend();
    // Sin carpeta: las que NÚCLEO ya usa. Una carpeta que nadie autorizó no existe para las herramientas.
    const base = txt(await runTool(b, "ver", "archivos_listar", {}));
    for (const f of ["descargas", "envios", "sii", "cotizaciones"]) expect(base).toContain(`- ${f} ·`);
    expect(base).not.toContain("fichas");
    const unknown = await runTool(b, "ver", "archivos_listar", { carpeta: "fichas" });
    expect(unknown.isError).toBe(true);
    expect(txt(unknown)).toMatch(/No conozco la carpeta «fichas»/);
    // Ninguna herramienta agrega carpetas: eso es de la persona, en Configuración.
    expect(TOOL_DEFS.some((t) => /carpetas?_(guardar|agregar|autorizar)|autorizar_carpeta/.test(t.name))).toBe(false);
    await expect(b.docFoldersSave([{ name: "sii", path: "D:\\Otra" }])).rejects.toThrow(/ya es una carpeta de NÚCLEO/);
    await expect(b.docFoldersSave([{ name: "Mis Fichas!", path: "D:\\Fichas" }])).rejects.toThrow(/no sirve/);
    await b.docFoldersSave([{ name: "fichas", path: "D:\\Fichas técnicas" }]);

    const list = await runTool(b, "ver", "archivos_listar", { carpeta: "fichas" });
    expect(list.isError, txt(list)).toBeFalsy();
    expect(txt(list).startsWith(EXTERNAL_NOTE)).toBe(true);
    expect(txt(list)).toContain("- Ficha RC-5.pdf ·");
    expect(txt(list)).toContain("- [carpeta] Protocolos/");
    expect(txt(list)).not.toContain("D:\\");
    const found = txt(await runTool(b, "ver", "archivos_listar", { carpeta: "fichas", buscar: "verificacion frio" }));
    expect(found).toContain("Protocolos/Verificación en frío.pdf");
    expect(found).not.toContain("Ficha RC-5");
    expect(txt(await runTool(b, "ver", "archivos_listar", { carpeta: "fichas", subcarpeta: "Protocolos" }))).toContain("Protocolos/Verificación en frío.pdf");

    // Leer: el contenido llega marcado como información externa; una ruta que sale de la carpeta se rechaza.
    const read = await runTool(b, "ver", "archivo_leer", { carpeta: "fichas", archivo: "Ficha RC-5.pdf" });
    expect(read.isError, txt(read)).toBeFalsy();
    expect(txt(read).startsWith(EXTERNAL_NOTE)).toBe(true);
    expect(txt(read)).toContain("Rango -30 °C a 70 °C");
    expect(txt(await runTool(b, "ver", "archivo_leer", { carpeta: "fichas", archivo: "Lista de precios 2026.xlsx" }))).toMatch(/no lee el contenido de este tipo de archivo/);
    for (const bad of ["../secreto.pdf", "C:\\Windows\\win.ini", "Protocolos/../../x.pdf", "clave.pfx"]) {
      expect((await runTool(b, "ver", "archivo_leer", { carpeta: "fichas", archivo: bad })).isError, bad).toBe(true);
    }
    expect((await runTool(b, "ver", "archivo_leer", { carpeta: "fichas", archivo: "No existe.pdf" })).isError).toBe(true);

    // Correo con un archivo de la carpeta: sale con su nombre y queda en el registro.
    await b.mailSave({ ...mail, agent_send: true });
    const args = { para: "compras@cliente.cl", asunto: "Ficha técnica RC-5", texto: "Estimados:\n\nAdjunto la ficha técnica.\n\nSaludos", archivos: [{ carpeta: "fichas", archivo: "Ficha RC-5.pdf" }] };
    expect((await runTool(b, "borradores", "enviar_correo", args)).isError).toBe(true);
    const sent = await runTool(b, "completo", "enviar_correo", args);
    expect(sent.isError, txt(sent)).toBeFalsy();
    expect(txt(sent)).toContain("Adjuntos: Ficha RC-5.pdf.");
    expect((await b.mailLog())[0]!.reference).toBe("Ficha RC-5.pdf");
    // Un archivo que no está, una ruta del disco o una lista mal escrita: el correo no sale.
    for (const archivos of [[{ carpeta: "fichas", archivo: "Otra.pdf" }], [{ carpeta: "fichas", archivo: "..\\..\\datos.pdf" }], [{ carpeta: "tesoro", archivo: "Ficha RC-5.pdf" }], ["D:\\Fichas\\Ficha RC-5.pdf"], "Ficha RC-5.pdf"]) {
      expect((await runTool(b, "completo", "enviar_correo", { ...args, archivos })).isError, JSON.stringify(archivos)).toBe(true);
    }
    expect(await b.mailLog()).toHaveLength(1);
    const many = Array.from({ length: 6 }, () => ({ carpeta: "fichas", archivo: "Ficha RC-5.pdf" }));
    expect(txt(await runTool(b, "completo", "enviar_correo", { ...args, archivos: many }))).toMatch(/Hasta 5 adjuntos/);

    // estado_permisos nombra las carpetas (no sus rutas).
    const perms = txt(await runTool(b, "ver", "estado_permisos", {}));
    expect(perms).toMatch(/Carpetas de documentos.*fichas/);
    expect(perms).not.toContain("Fichas técnicas");
  });

  it("un prospecto que aún no es cliente también se puede cotizar", async () => {
    const b = new DemoBackend();
    const p = (await b.searchProducts(""))[0]!;
    const r = await runTool(b, "borradores", "crear_cotizacion", { prospecto: "Laboratorio Alfa SpA", lineas: [{ producto: p.name }] });
    expect(r.isError, txt(r)).toBeFalsy();
    expect(txt(r)).toContain("Laboratorio Alfa SpA");
    expect((await runTool(b, "borradores", "crear_cotizacion", { lineas: [{ producto: p.name }] })).isError).toBe(true);
  });
});

describe("WhatsApp por WhatsApp Web en el Navegador de NÚCLEO (demostración)", () => {
  const setup = { agent_send: false, ignore: ["+56 9 7777 7777", "Mamá"] };
  beforeEach(() => { for (const k of ["step", "open", "sent", "file", "load"] as const) waWaits[k] = 0; });

  it("lee los chats sin los excluidos, no abre lo no leído sin permiso y envía solo con el permiso del dueño", async () => {
    const b = new DemoBackend();
    await b.wspSave(setup);

    const chats = txt(await runTool(b, "ver", "whatsapp_chats", {}));
    expect(chats).toContain("Laboratorio Alfa");
    expect(chats).toContain("2 sin leer");
    expect(chats).toContain("+56 9 2222 2222");
    expect(chats).not.toContain("Mamá");
    expect(chats).toMatch(/1 chat excluido por la persona no se muestra/);
    expect(chats).toMatch(/solo lee y propone/);
    expect(chats.startsWith(EXTERNAL_NOTE)).toBe(true);
    expect(txt(await runTool(b, "ver", "whatsapp_chats", { solo_no_leidos: true }))).not.toContain("2222 2222");

    // Un chat con mensajes sin leer no se abre (quedaría como leído): se entrega lo que se ve en la lista.
    const closed = await runTool(b, "ver", "whatsapp_leer", { chat: "laboratorio" });
    expect(closed.isError, txt(closed)).toBeFalsy();
    expect(txt(closed)).toMatch(/2 mensajes sin leer/);
    expect(txt(closed)).toMatch(/no lo abrí/);
    expect(txt(closed)).toContain("taladro percutor");
    expect(txt(await runTool(b, "ver", "whatsapp_chats", {}))).toContain("2 sin leer");
    // Con el permiso de la persona se abre y se lee completo.
    const conv = await runTool(b, "ver", "whatsapp_leer", { chat: "laboratorio", marcar_leido: true });
    expect(conv.isError, txt(conv)).toBeFalsy();
    expect(txt(conv)).toContain("Cliente: Hola, buenas tardes");
    expect(txt(conv)).toContain("Cliente: ¿Tienen stock del taladro percutor?");
    // Un chat ya leído se abre sin más, por teléfono con o sin código de país; se distingue quién escribió.
    const other = txt(await runTool(b, "ver", "whatsapp_leer", { chat: "+56 9 2222 2222" }));
    expect(other).toContain("Cliente: ¿Me puede enviar la cotización por acá?");
    expect(other).toContain("Nosotros: Claro, se la envío en unos minutos.");
    expect(txt(await runTool(b, "ver", "whatsapp_leer", { chat: "2222 2222" }))).toContain("Nosotros: Claro");
    // Lo excluido no se abre, ni por teléfono ni por nombre; lo que no existe, tampoco.
    expect((await runTool(b, "ver", "whatsapp_leer", { chat: "+56 9 7777 7777" })).isError).toBe(true);
    expect((await runTool(b, "ver", "whatsapp_leer", { chat: "Mamá" })).isError).toBe(true);
    expect(txt(await runTool(b, "ver", "whatsapp_leer", { chat: "Ferretería que no existe" }))).toMatch(/No encuentro un chat/);

    const args = { chat: "Laboratorio Alfa", texto: "Buenas tardes. Sí, tenemos stock de 4 unidades.\n¿Me indica RUT y razón social para la cotización?" };
    expect((await runTool(b, "borradores", "whatsapp_enviar", args)).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "whatsapp_enviar", args))).toMatch(/no tiene permiso/);
    await b.wspSave({ ...setup, agent_send: true });
    const sent = await runTool(b, "completo", "whatsapp_enviar", args);
    expect(sent.isError, txt(sent)).toBeFalsy();
    expect(txt(sent)).toMatch(/Mensaje enviado por WhatsApp Web a Laboratorio Alfa/);
    expect(txt(await runTool(b, "ver", "whatsapp_leer", { chat: "56911111111" }))).toMatch(/No encuentro un chat/);
    expect(txt(await runTool(b, "ver", "whatsapp_leer", { chat: "Laboratorio Alfa" }))).toContain("Nosotros: Buenas tardes. Sí, tenemos stock");
    expect((await b.auditLog("")).some((r) => r.action === "whatsapp.enviar" && r.entity_id === "Laboratorio Alfa")).toBe(true);

    // Con una cotización: debe estar emitida; sale como archivo y queda marcada como enviada.
    const p = (await b.searchProducts(""))[0]!;
    const made = await runTool(b, "borradores", "crear_cotizacion", { prospecto: "Laboratorio Alfa", lineas: [{ producto: p.sku, cantidad: 4 }] });
    const number = /COT-\d+/.exec(txt(made))![0];
    const withPdf = { chat: "Laboratorio Alfa", texto: "Le adjunto la cotización.", cotizaciones: [number] };
    expect(txt(await runTool(b, "completo", "whatsapp_enviar", withPdf))).toMatch(/emítela primero/);
    await runTool(b, "borradores", "emitir_cotizacion", { cotizacion: number });
    const ok = await runTool(b, "completo", "whatsapp_enviar", withPdf);
    expect(ok.isError, txt(ok)).toBeFalsy();
    expect(txt(ok)).toMatch(new RegExp(`Adjuntos enviados: ${number}.*\\.pdf`));
    expect((await b.listQuotes(number)).find((q) => q.number === number)!.status).toBe("enviada");
    // Con un archivo de una carpeta autorizada: sale como documento, con su nombre; de otra carpeta, no.
    await b.docFoldersSave([{ name: "fichas", path: "D:\\Fichas técnicas" }]);
    const ficha = await runTool(b, "completo", "whatsapp_enviar", { chat: "Laboratorio Alfa", texto: "Le dejo la ficha técnica.", archivos: [{ carpeta: "fichas", archivo: "Protocolos/Verificación en frío.pdf" }] });
    expect(ficha.isError, txt(ficha)).toBeFalsy();
    expect(txt(ficha)).toMatch(/Adjuntos enviados: Verificación en frío\.pdf/);
    expect((await runTool(b, "completo", "whatsapp_enviar", { chat: "Laboratorio Alfa", texto: "x", archivos: [{ carpeta: "tesoro", archivo: "a.pdf" }] })).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "whatsapp_enviar", { chat: "Laboratorio Alfa", texto: "x", archivos: Array.from({ length: 4 }, () => ({ carpeta: "fichas", archivo: "Ficha RC-5.pdf" })) }))).toMatch(/Hasta 3 archivos/);
    // A un chat excluido no se escribe, ni por número ni por nombre; sin destinatario, tampoco.
    expect((await runTool(b, "completo", "whatsapp_enviar", { telefono: "+56 9 7777 7777", texto: "hola" })).isError).toBe(true);
    expect((await runTool(b, "completo", "whatsapp_enviar", { chat: "Mamá", texto: "hola" })).isError).toBe(true);
    expect((await runTool(b, "completo", "whatsapp_enviar", { texto: "hola" })).isError).toBe(true);
    // Si el chat no existe, no se escribe nada y el intento queda anotado.
    const lost = await runTool(b, "completo", "whatsapp_enviar", { chat: "Cliente Fantasma", texto: "hola" });
    expect(lost.isError).toBe(true);
    expect((await b.auditLog("")).some((r) => r.action === "whatsapp.fallo" && r.entity_id === "Cliente Fantasma")).toBe(true);
  }, 60_000);
});

describe("Navegador de NÚCLEO", () => {
  const banco = { name: "BCI Pyme", login_url: "https://www.bci.cl/corporativo/banco-en-linea/pyme", username: "11111111-1", password: "clave-de-ejemplo", kind: "lectura" as const, no_payments: true };

  it("solo abre sitios permitidos y lee la página con sus marcos", async () => {
    const b = new DemoBackend();
    expect(txt(await runTool(b, "ver", "web_abrir", { direccion: "https://www.bci.cl/" }))).toMatch(/no está entre los sitios permitidos/);
    expect(txt(await runTool(b, "ver", "web_abrir", { direccion: "http://www.sii.cl/" }))).toMatch(/solo abre direcciones https/);
    expect(txt(await runTool(b, "ver", "web_leer", {}))).toMatch(/está cerrado/);
    await b.saveAccess(null, banco);
    const page = txt(await runTool(b, "ver", "web_abrir", { acceso: "bci" }));
    expect(page).toMatch(/Navegador de NÚCLEO — Ingreso/);
    expect(page).toMatch(/https:\/\/www\.bci\.cl\/corporativo\/banco-en-linea\/pyme/);
    expect(page).toMatch(/\[w2\] clave «Clave» \(la rellena NÚCLEO: web_ingresar\)/);
    // Con «Solo ver» no se hace clic ni se guarda.
    expect((await runTool(b, "ver", "web_clic", { elemento: "w3" })).isError).toBe(true);
    expect((await runTool(b, "ver", "web_ingresar", { acceso: "bci" })).isError).toBe(true);
  });

  it("con un lector guardado, la página llega resumida; completa solo si se pide", async () => {
    const b = new DemoBackend();
    await b.saveAccess(null, banco);
    expect(txt(await runTool(b, "ver", "lectores_web", {}))).toMatch(/Aún no hay lectores/);
    const antes = txt(await runTool(b, "completo", "web_abrir", { acceso: "bci" }));
    expect(antes).toMatch(/Ingresa a tu cuenta/);
    // Guardar un lector es de «Acceso completo» y se prueba con la página abierta.
    expect((await runTool(b, "borradores", "guardar_lector_web", { nombre: "bci-ingreso", sitio: "bci.cl", campos: [{ nombre: "titulo", contiene: "Ingresa" }] })).isError).toBe(true);
    const guardado = txt(await runTool(b, "completo", "guardar_lector_web", {
      nombre: "bci-ingreso", sitio: "www.bci.cl", ruta: "/corporativo/*/pyme", descripcion: "Ingreso al banco",
      campos: [{ nombre: "titulo", contiene: "ingresa" }, { nombre: "saldo", tras: "Saldo disponible" }], controles: ["ingresar"],
    }));
    expect(guardado).toMatch(/Lector «bci-ingreso» guardado para bci\.cl\/corporativo\/\*\/pyme/);
    expect(guardado).toMatch(/1 de 2 campos/);
    expect(guardado).toMatch(/saldo: \(no aparece: revisa el rótulo\)/);
    expect((await runTool(b, "completo", "guardar_lector_web", { nombre: "x y", sitio: "bci.cl", campos: [{ nombre: "a", tras: "A" }] })).isError).toBe(true);
    expect((await runTool(b, "completo", "guardar_lector_web", { nombre: "malo", sitio: "bci.cl", campos: [{ nombre: "a", regex: "(" }] })).isError).toBe(true);
    // Desde ahora la misma página llega con sus campos y solo el control pedido.
    const corta = txt(await runTool(b, "ver", "web_leer", {}));
    expect(corta).toMatch(/Lectura resumida con el lector «bci-ingreso»/);
    expect(corta).toMatch(/titulo: Ingresa a tu cuenta/);
    expect(corta).toMatch(/\[w3\] botón «Ingresar»/);
    expect(corta).not.toMatch(/\[w1\] campo «RUT»/);
    expect(txt(await runTool(b, "ver", "web_leer", { completa: true }))).toMatch(/\[w1\] campo «RUT»/);
    expect(txt(await runTool(b, "ver", "web_leer", { buscar: "RUT" }))).toMatch(/\[w1\] campo «RUT»/);
    expect(txt(await runTool(b, "ver", "lectores_web", {}))).toMatch(/bci-ingreso · bci\.cl\/corporativo\/\*\/pyme · Ingreso al banco[\s\S]*saldo: tras «Saldo disponible»/);

    // Una página a medio cargar no calza con su lector: NÚCLEO espera y relee antes de entregarla
    // entera. Si carga, llega resumida; si nunca carga, llega completa y lo dice.
    const real = b.browserRead.bind(b);
    let loading = 2, reads = 0;
    b.browserRead = async (d?: boolean) => {
      const r = await real(d);
      reads += 1;
      if (loading <= 0) return r;
      loading -= 1;
      return { ...r, page: { ...r.page, frames: (r.page.frames ?? []).map((f) => ({ ...f, text: "Cargando…", controls: [] })) } };
    };
    const lenta = txt(await runTool(b, "ver", "web_leer", {}));
    expect(lenta).toMatch(/Lectura resumida con el lector «bci-ingreso»/);
    expect(lenta).toMatch(/titulo: Ingresa a tu cuenta/);
    expect(reads).toBe(3);
    loading = 99; reads = 0;
    const nunca = txt(await runTool(b, "ver", "web_leer", {}));
    expect(nunca).toMatch(/ya no calza con esta página/);
    expect(nunca).toContain("Cargando…");
    expect(reads).toBe(1 + webWaits.readerTries);
  });

  it("la clave la rellena NÚCLEO y solo con el permiso de hoy", async () => {
    const b = new DemoBackend();
    const a = await b.saveAccess(null, banco);
    const sin = await runTool(b, "completo", "web_ingresar", { acceso: "BCI Pyme" });
    expect(sin.isError).toBe(true);
    expect(txt(sin)).toMatch(/Autorizar por hoy/);
    // Claude no escribe claves aunque tenga acceso completo.
    await runTool(b, "completo", "web_abrir", { acceso: "bci" });
    const escribir = await runTool(b, "completo", "web_escribir", { elemento: "w2", texto: "x" });
    expect(escribir.isError).toBe(true);
    expect(txt(escribir)).toMatch(/las rellena NÚCLEO/);

    await b.browserGrant(a.uid, true);
    const dentro = txt(await runTool(b, "completo", "web_ingresar", { acceso: "BCI Pyme" }));
    expect(dentro).toMatch(/BCI Pyme: NÚCLEO rellenó usuario y clave y envió el formulario/);
    expect(dentro).not.toMatch(/clave-de-ejemplo/);
    expect(dentro).toMatch(/── Marco 0 · https:\/\/app\.bci\.cl\/movimientos ──/);
    expect(dentro).toMatch(/Transferencia enviada a Quimnorte Limitada/);

    // Buscar acota el texto y los controles.
    const solo = txt(await runTool(b, "ver", "web_leer", { buscar: "labsur" }));
    expect(solo).toMatch(/Labsur Investigacion Cientifica/);
    expect(solo).not.toMatch(/Quimnorte/);
    const escrito = txt(await runTool(b, "completo", "web_escribir", { elemento: "w2", texto: "Wagner" }));
    expect(escrito).toMatch(/\[w2\] campo «Busca nombre, rut, etc\.» = «Wagner»/);
    expect(txt(await runTool(b, "completo", "web_clic", { elemento: "w3" }))).toMatch(/Hecho: clic en «Siguiente»/);
    expect((await runTool(b, "completo", "web_clic", { elemento: "w99" })).isError).toBe(true);


    // Varios pasos en una sola llamada: escribe y hace clic, y responde una vez con lo que cambió.
    expect((await runTool(b, "ver", "web_pasos", { pasos: [{ clic: "w3" }] })).isError).toBe(true);
    const pasos = txt(await runTool(b, "completo", "web_pasos", { pasos: [{ escribir: { elemento: "w2", texto: "Labsur" } }, { esperar: 0 }, { clic: "w3" }] }));
    expect(pasos).toMatch(/Hechos los 3 pasos, y comprobado lo escrito\./);
    expect(pasos).toMatch(/1\. .+\n2\. esperé 0 s\n3\. clic en «Siguiente»/);
    // Un control que no existe detiene la tanda y dice en qué paso.
    const corte = await runTool(b, "completo", "web_pasos", { pasos: [{ escribir: { elemento: "w2", texto: "x" } }, { clic: "w99" }, { clic: "w3" }] });
    expect(txt(corte)).toMatch(/Se detuvo: paso 2 \(w99\)/);
    expect((await runTool(b, "completo", "web_pasos", { pasos: [] })).isError).toBe(true);

    // Con un formulario a medio llenar, una herramienta que se lleva la ventana a otro sitio avisa
    // antes de borrarlo. El trámite de un negocio no frena a otro.
    for (const tool of ["consultar_rut", "whatsapp_chats"]) {
      const stop = await runTool(b, "completo", tool, { rut: "76.123.456-0" });
      expect(stop.isError, tool).toBe(true);
      expect(txt(stop)).toMatch(/trámite a medio llenar en \S*bci\.cl \(\d+ campos? escritos?\)/);
      expect(txt(stop)).toMatch(/reemplazar_pagina=true/);
    }
    expect(txt(await runTool(new DemoBackend(), "completo", "whatsapp_chats", {}))).not.toMatch(/trámite a medio llenar/);
    // Con reemplazar_pagina=true pasa, y desde ahí el trámite ya no cuenta.
    expect(txt(await runTool(b, "completo", "whatsapp_chats", { reemplazar_pagina: true }))).not.toMatch(/trámite a medio llenar/);
    expect(txt(await runTool(b, "completo", "whatsapp_chats", {}))).not.toMatch(/trámite a medio llenar/);
  });

  it("abre en modo de compatibilidad, filtra la página y entrega el diagnóstico", async () => {
    const b = new DemoBackend();
    const normal = txt(await runTool(b, "ver", "web_abrir", { direccion: "https://www4.sii.cl/pdfdteInternet/" }));
    expect(normal).not.toMatch(/compatibilidad/);
    const compat = txt(await runTool(b, "ver", "web_abrir", { direccion: "https://www4.sii.cl/pdfdteInternet/", compatibilidad: true, buscar: "clave" }));
    expect(compat).toMatch(/Modo de compatibilidad activo.*Firefox/);
    expect(compat).toMatch(/Coincidencias con «clave»/);
    expect(compat).not.toMatch(/Ingresa a tu cuenta/);
    const diag = txt(await runTool(b, "ver", "web_leer", { diagnostico: true }));
    expect(diag).toMatch(/Diagnóstico de la página:/);
    expect(diag).toMatch(/Navegador que ve la página: .*Firefox/);
    expect(diag).toMatch(/guion: https:\/\/www4\.sii\.cl\/app\/app\.nocache\.js/);
    expect(diag).toMatch(/Sin errores anotados/);
    expect(txt(await runTool(b, "ver", "web_leer", {}))).not.toMatch(/Diagnóstico/);
  });

  it("guarda archivos en la carpeta con nombre sano y sin sobrescribir", async () => {
    const b = new DemoBackend();
    await runTool(b, "ver", "web_abrir", { direccion: "https://www1.sii.cl/cgi-bin/Portal001/mipeAdminDocsEmi.cgi" });
    expect(txt(await runTool(b, "completo", "web_guardar", { nombre: "536-DL.pdf" }))).toMatch(/Guardado: .*536-DL\.pdf · \d+ KB · PDF/);
    expect(txt(await runTool(b, "completo", "web_guardar", { nombre: "536-DL.pdf" }))).toMatch(/no lo sobrescribo/);
    expect((await runTool(b, "completo", "web_guardar", { nombre: "..\\..\\x.pdf" })).isError).toBe(true);
    expect((await runTool(b, "completo", "web_guardar", { nombre: "programa.exe" })).isError).toBe(true);
    expect((await runTool(b, "completo", "web_guardar", { nombre: "a.pdf", direccion: "https://otro-sitio.com/a.pdf" })).isError).toBe(true);
    expect(txt(await runTool(b, "ver", "web_leer", {}))).toMatch(/Descargas recientes .*536-DL\.pdf/);
    // La etiqueta del courier: una descarga de la página pasa a la carpeta de envíos con su nombre final.
    const etiqueta = txt(await runTool(b, "completo", "web_guardar", { descarga: "536-DL.pdf", carpeta: "envios", nombre: "blue.2486244670.pdf" }));
    expect(etiqueta).toMatch(/Guardado: Etiquetas de demostración\/blue\.2486244670\.pdf/);
    expect(etiqueta).not.toMatch(/Texto del documento/);
    expect(txt(await runTool(b, "completo", "web_guardar", { descarga: "no-existe.pdf", carpeta: "envios", nombre: "blue.1.pdf" }))).toMatch(/No hay una descarga reciente/);
    expect(txt(await runTool(b, "completo", "web_guardar", { nombre: "x.pdf", carpeta: "escritorio" }))).toMatch(/No conozco la carpeta/);
  });

  it("sube a la página un archivo de las carpetas de NÚCLEO, solo por nombre", async () => {
    const b = new DemoBackend();
    await runTool(b, "ver", "web_abrir", { direccion: "https://www1.sii.cl/cgi-bin/Portal001/mipeAdminDocsEmi.cgi" });
    await runTool(b, "completo", "web_guardar", { nombre: "536-DL.pdf" });
    expect(txt(await runTool(b, "completo", "web_subir", { elemento: "w2", archivo: "536-DL.pdf" }))).toMatch(/archivo «536-DL\.pdf» puesto en «w2».*Lee la página/s);
    // Zona de arrastre por su texto, y varios archivos a la vez (lista o nombres con «|»).
    expect(txt(await runTool(b, "completo", "web_subir", { zona: "Arrastre Archivos Aquí", archivos: ["33-9.pdf", "33-9-cedible.pdf"], carpeta: "sii" }))).toMatch(/2 archivos \(33-9\.pdf, 33-9-cedible\.pdf\) soltado en «Arrastre Archivos Aquí»/);
    expect(txt(await runTool(b, "completo", "web_subir", { elemento: "Arrastre Archivos Aquí", archivo: "33-9.pdf|61-7.pdf", carpeta: "sii" }))).toMatch(/2 archivos \(33-9\.pdf, 61-7\.pdf\) soltado/);
    expect(txt(await runTool(b, "completo", "web_subir", { archivo: "33-9.pdf", carpeta: "sii" }))).toMatch(/Indica el campo de archivo/);
    expect(txt(await runTool(b, "completo", "web_subir", { elemento: "w2" }))).toMatch(/Indica el archivo/);
    expect(txt(await runTool(b, "completo", "web_subir", { elemento: "w2", archivo: "no-existe.pdf" }))).toMatch(/No encuentro no-existe\.pdf/);
    expect(txt(await runTool(b, "completo", "web_subir", { elemento: "w2", archivo: "..\\clave.pfx" }))).toMatch(/sin rutas/);
    expect(txt(await runTool(b, "completo", "web_subir", { elemento: "w2", archivo: "33-17.pdf", carpeta: "sii" }))).toMatch(/puesto/);
    expect((await runTool(b, "borradores", "web_subir", { elemento: "w2", archivo: "536-DL.pdf" })).isError).toBe(true);
  });

  it("la firma en el SII pide la clave guardada por la persona y no se puede con «solo ver»", async () => {
    const b = new DemoBackend();
    expect((await runTool(b, "borradores", "web_firmar", { venta: "FV-000001" })).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "web_firmar", { venta: "FV-000001" }))).toMatch(/Aún no hay clave de firma guardada/);
    expect(txt(await runTool(b, "ver", "listar_accesos", {}))).toMatch(/Clave de firma de documentos \(SII\): sin guardar/);
    await b.saveSigningKey("clave-de-ejemplo", true);
    const lista = txt(await runTool(b, "ver", "listar_accesos", {}));
    expect(lista).toMatch(/Clave de firma de documentos \(SII\): guardada/);
    expect(lista).not.toMatch(/clave-de-ejemplo/);
    await runTool(b, "ver", "web_abrir", { direccion: "https://www1.sii.cl/cgi-bin/Portal001/mipeAdminDocsEmi.cgi" });
    expect(txt(await runTool(b, "completo", "web_firmar", { venta: "FV-000001" }))).toMatch(/no es la de firma del SII/);
  });
});

describe("contenido externo", () => {
  it("lo que viene de un sitio, un chat o un pedido llega con el encabezado de NÚCLEO; lo propio, no", async () => {
    const b = new DemoBackend();
    for (const name of ["pedidos_woocommerce", "pedidos_mercadolibre", "whatsapp_chats"]) {
      expect(TOOL_DEFS.find((t) => t.name === name)?.externo, name).toBe(true);
      const out = txt(await runTool(b, "completo", name, {}));
      expect(out.startsWith(EXTERNAL_NOTE), name).toBe(true);
    }
    for (const name of ["buscar_clientes", "listar_ventas", "resumen_negocio"]) {
      expect(txt(await runTool(b, "completo", name, {})).startsWith(EXTERNAL_NOTE), name).toBe(false);
    }
  });

  it("todas las herramientas del navegador van marcadas y el encabezado no cambia el nivel exigido", async () => {
    const web = TOOL_DEFS.filter((t) => t.name.startsWith("web_"));
    expect(web.length).toBeGreaterThanOrEqual(9);
    for (const t of web) expect(t.externo, t.name).toBe(true);
    // Una herramienta externa sobre el nivel se rechaza igual, sin encabezado ni ejecución.
    const r = await runTool(new DemoBackend(), "ver", "web_clic", { elemento: "w1" });
    expect(r.isError).toBe(true);
    expect(txt(r)).toMatch(/Acceso completo/);
  });
});

// Los folios como los tenía un negocio real el 14-12-2026: los de la certificación seguían guardados
// junto a los de producción, y uno de los rangos de producción ya estaba agotado.
describe("folios del SII en la lista de documentos", () => {
  const f = (ambiente: "certificacion" | "produccion", tipo: number, tipo_nombre: string, desde: number, hasta: number, siguiente: number): SiiFolios =>
    ({ id: desde, ambiente, tipo, tipo_nombre, desde, hasta, siguiente, restantes: hasta - siguiente + 1, reutilizables: 0 }) as SiiFolios;
  const folios = [
    f("certificacion", 33, "Factura electrónica", 1, 60, 23), f("certificacion", 61, "Nota de crédito electrónica", 1, 15, 7),
    f("produccion", 33, "Factura electrónica", 547, 562, 563), f("produccion", 33, "Factura electrónica", 563, 662, 585),
    f("produccion", 52, "Guía de despacho electrónica", 38, 57, 44), f("produccion", 61, "Nota de crédito electrónica", 25, 27, 26),
  ];

  it("muestra solo los del ambiente en uso, sin los rangos agotados, y avisa cuando quedan pocos", () => {
    const t = foliosLine({ ambiente: "produccion", folios });
    expect(t).toMatch(/^Folios de producción: 33 Factura electrónica 563–662, siguiente 585, quedan 78; 52 Guía de despacho electrónica 38–57, siguiente 44, quedan 14; 61 Nota de crédito electrónica 25–27, siguiente 26, quedan 2 \(pocos: hay que pedir más en el SII\)\./);
    expect(t).not.toMatch(/547|siguiente 23/);
    expect(t).toMatch(/Los folios de certificación guardados no se usan en este ambiente\.$/);
  });

  it("un tipo sin ningún folio disponible se dice aparte", () => {
    const t = foliosLine({ ambiente: "produccion", folios: [f("produccion", 33, "Factura electrónica", 547, 562, 563)] });
    expect(t).toBe("Folios de producción: ninguno disponible. Sin folios: 33 Factura electrónica (hay que pedirlos en el SII).");
  });
});
