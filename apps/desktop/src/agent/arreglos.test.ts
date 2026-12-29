// Los casos que fallaron en el uso real y su arreglo: notas de crédito, correo con referencia estable,
// conciliación con detalle, RUT y duplicados, Mercado Libre, envíos y flujos web. Todo contra la
// demostración: nada sale.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DemoBackend } from "../data/demo/store";
import type { InboxMail, ScheduledMail } from "../data/types";
import { textoLimpio } from "./mailText";
import { runTool, TOOL_DEFS, webWaits } from "./tools";
import { flowWaits } from "./webFlow";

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
const mail = (uid: number, p: Partial<InboxMail>): InboxMail => ({ uid, date: "2026-12-11T13:15:00Z", from_name: "", from_email: "", to: ["ventas@empresa.cl"], cc: [], subject: "", text: "", html: "", seen: false, attachments: [], auto: false, is_reply: false, truncated: false, ...p });

beforeEach(() => { webWaits.reader = 0; webWaits.settle = 0; Object.assign(flowWaits, { control: 30, optional: 10, text: 30, poll: 1, settle: 0 }); });

const FACTURA = { tipo_documento: "Factura electrónica", folio: "906", fecha: "2026-12-10", cliente: { nombre: "Hospital del Valle", rut: "70111115-K" }, lineas: [{ descripcion: "RC-5", cantidad: 1, precio_unitario: 100_000, valor_neto: 100_000 }], neto: 100_000, iva: 19_000, total: 119_000, forma_pago: "Crédito", referencias: "", vencimiento: "2027-01-10" };

describe("notas de crédito", () => {
  const con = async () => {
    const b = new DemoBackend();
    await ok(b, "importar_ventas_historicas", { documentos: [FACTURA] });
    return b;
  };
  const debe = async (b: DemoBackend) => (await b.listSales({ view: "por_cobrar", query: "FE-906" })).reduce((s, x) => s + x.total_minor - x.paid_minor, 0);

  it("la que corrige el total deja la factura anulada y sin deuda, sin borrarla", async () => {
    const b = await con();
    expect(await debe(b)).toBe(119_000);
    b.demoCreditNotes = [{ folio: 8, issue_date: "2026-12-22", total_minor: 119_000, ref_type: 33, ref_folio: 906, source: "registro_sii", sale_uid: null, sale_number: "FE-906", counterpart: "Hospital del Valle", kind: "anula", effect: "anula FE-906 y deja de deberse $119.000", reason: "devolución total", sii_status: "registro", ready: true, paid_minor: 0 }];
    const lista = await ok(b, "notas_credito", {});
    expect(lista).toMatch(/POR REGISTRAR \(1\)/);
    // La llamada viene lista para confirmarla con la persona.
    expect(lista).toMatch(/N° 8 del 2026-12-22 .* en el Registro de Ventas del SII .* motivo: devolución total/);
    const call = JSON.parse(/registrar_nota_credito (\{.*\})/.exec(lista)![1]!) as Record<string, unknown>;
    expect(call).toMatchObject({ folio: 8, fecha: "2026-12-22" });
    expect(await ok(b, "registrar_nota_credito", { ...call, factura: "906" })).toMatch(/quedó anulada por la nota de crédito; deja de deberse \$119\.000/);
    expect(await debe(b)).toBe(0);
    expect((await b.listSales({ view: "anuladas", query: "FE-906" }))).toHaveLength(1);
    expect(await fails(b, "registrar_nota_credito", { ...call, factura: "906" })).toMatch(/ya está registrada/);
    expect(await ok(b, "notas_credito", {})).toMatch(/Registradas \(1\)[\s\S]*N° 8 .* anula la factura 906 · venta FE-906 .* en el Registro de Ventas del SII/);
  });

  it("la que corrige una parte solo rebaja la deuda", async () => {
    const b = await con();
    expect(await ok(b, "registrar_nota_credito", { folio: 9, fecha: "2026-12-22", factura: 906, monto: 19_000, motivo: "menos unidades" })).toMatch(/ahora deben \$100\.000/);
    expect(await ok(b, "ver_venta", { venta: "FE-906" })).toMatch(/NOTAS DE CRÉDITO\n- N° 9 · 2026-12-22 · \$19\.000 · rebaja la factura 906; de la deuda, \$19\.000 · menos unidades/);
  });

  it("anular_venta es para lo que no tiene factura; exige motivo", async () => {
    const b = await con();
    expect(await fails(b, "anular_venta", { venta: "FE-906", motivo: "error" })).toMatch(/registrar_nota_credito/);
    const c = (await b.searchCustomers(""))[0]!;
    const uid = /Identificador: (\S+)/.exec(await ok(b, "crear_venta_borrador", { cliente: c.name, lineas: [{ descripcion: "Servicio", precio_neto: 10_000 }] }))![1]!;
    const n = /Venta (\S+) confirmada/.exec(await ok(b, "confirmar_venta", { venta: uid, modo: "credito" }))![1]!;
    expect(await fails(b, "anular_venta", { venta: n })).toMatch(/motivo/);
    expect(await ok(b, "anular_venta", { venta: n, motivo: "el cliente desistió" })).toMatch(/quedó anulada: el cliente desistió/);
    // Con menos nivel, ni se intenta.
    expect((await runTool(b, "borradores", "anular_venta", { venta: n, motivo: "x" })).isError).toBe(true);
  });
});

describe("correo: referencia estable, búsqueda y programar", () => {
  const con = async () => {
    const b = new DemoBackend();
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: true, agent_send: true, inbox_read: true });
    await b.mailInboxAccountSave({ email: "contacto@otra.cl", host: "", port: 993, username: "", password: "y" });
    b.demoInbox = [mail(32, { from_email: "cesar@cliente-uno.cl", from_name: "César", subject: "Factura 578", text: "Confirmo la entrega del lunes.", message_id: "m32@cliente-uno.cl" })];
    b.demoInboxes["contacto@otra.cl"] = [mail(7, { from_email: "pedro@cliente.cl", from_name: "Pedro", subject: "Cotización RC-4", text: "Necesito cinco.", message_id: "m7@cliente.cl" })];
    return b;
  };

  it("un correo que cambió de número o de carpeta se encuentra igual, y el identificador permanente sirve solo", async () => {
    const b = await con();
    expect(await ok(b, "correo_bandeja", { dias: 5 })).toMatch(/\[32\][\s\S]*\[7@contacto\]/);
    const leido = await ok(b, "correo_leer", { correo: "32" });
    expect(leido).toMatch(/Identificador permanente: <m32@cliente-uno\.cl>/);
    // Lo movieron: el número 32 ya no existe en la bandeja de entrada.
    b.demoInbox = [mail(4, { ...b.demoInbox[0]!, uid: 4, folder: "Clientes" } as never)];
    const movido = await ok(b, "correo_leer", { correo: 32 });
    expect(movido).toMatch(/Confirmo la entrega/);
    expect(movido).toMatch(/carpeta «Clientes»/);
    // Y si ese número ahora lo tiene otro correo, no se confunde con el que se mostró.
    b.demoInbox.push(mail(32, { from_email: "otro@x.cl", subject: "Otro", text: "Soy otro correo.", message_id: "otro@x.cl" }));
    expect(await ok(b, "correo_leer", { correo: 32 })).toMatch(/Confirmo la entrega/);
    expect(await ok(b, "correo_leer", { correo: "<m7@cliente.cl>" })).toMatch(/Necesito cinco/);
    // Un número ya mostrado de otra casilla, aunque no se diga cuál.
    expect(await ok(b, "correo_leer", { correo: 7 })).toMatch(/Necesito cinco/);
    expect(await fails(b, "correo_leer", { correo: 999 })).toMatch(/Búscalo con correo_bandeja/);
    expect(await ok(b, "correo_responder", { correo: "<m7@cliente.cl>", texto: "Va." })).toMatch(/desde contacto@otra\.cl a pedro@cliente\.cl/);
  });

  it("busca por remitente, asunto, palabras y fechas sin mover la marca de lo nuevo", async () => {
    const b = await con();
    const r = await ok(b, "correo_bandeja", { de: "cesar" });
    expect(r).toMatch(/Factura 578/);
    expect(r).not.toMatch(/Cotización RC-4/);
    expect(await ok(b, "correo_bandeja", { asunto: "cotizacion", desde: "2026-12-01", hasta: "2026-12-31" })).toMatch(/\[7@contacto\]/);
    // Lo nuevo sigue siendo nuevo.
    expect(await ok(b, "correo_bandeja", {})).toMatch(/Factura 578/);
  });

  it("programar deja el correo con su casilla y su conversación, a la hora de Chile", async () => {
    const b = await con();
    const spy = vi.spyOn(b, "mailSchedule").mockImplementation((async (d: { to: string; subject: string }) => ({ uid: "p1", to_addr: d.to, subject: d.subject, attachments: [] })) as unknown as () => Promise<ScheduledMail>);
    const r = await ok(b, "correo_responder", { correo: "7@contacto", texto: "Va la cotización.", programar: "2027-03-09T08:37" });
    expect(r).toMatch(/programado para el/);
    const [draft, at] = spy.mock.calls[0] as unknown as [{ from: string; in_reply_to: string; subject: string }, string];
    expect(draft).toMatchObject({ from: "contacto@otra.cl", in_reply_to: "m7@cliente.cl", subject: "RE: Cotización RC-4" });
    expect(new Date(at).getTime()).toBe(new Date("2027-03-09T08:37").getTime());
    expect(await fails(b, "enviar_correo", { para: "a@b.cl", asunto: "x", texto: "y", programar: "mañana" })).toMatch(/No entiendo la hora/);
  });

  it("un correo con el texto en HTML se lee aunque el texto plano venga vacío o de relleno", () => {
    const html = "<p>Estimados, adjunto la orden de compra 4410 por 22 termohigrómetros para la bodega central.</p>";
    for (const text of ["", "  ", "Este mensaje necesita un visor HTML.", "Your e-mail client does not support HTML messages"]) expect(textoLimpio({ text, html })).toMatch(/orden de compra 4410/);
    // Un texto plano corto pero real se respeta.
    expect(textoLimpio({ text: "Ok, gracias.", html: "<p>Ok, gracias.</p>" })).toBe("Ok, gracias.");
    expect(textoLimpio({ text: "", html: '<img src="x.png" alt="Comprobante de transferencia">' })).toMatch(/Comprobante de transferencia/);
  });
});

describe("banco: qué concilió solo y la acción lista", () => {
  it("la primera sugerencia es la llamada completa, y un traspaso acepta el nombre de la cuenta", async () => {
    const b = new DemoBackend();
    const cuentas = (await b.moneyAccounts()).filter((c) => !c.archived);
    const banco = cuentas.find((c) => c.kind === "banco")!, otra = cuentas.find((c) => c.uid !== banco.uid)!;
    const s = (await b.listSales({ view: "por_cobrar" }))[0]!;
    await ok(b, "registrar_movimientos_banco", { cuenta: banco.uid, movimientos: [{ fecha: "2026-12-11", descripcion: `Transferencia de ${s.customer_name}`, referencia: "9001", monto: s.total_minor - s.paid_minor }, { fecha: "2026-12-12", descripcion: "GIRO CAJERO", referencia: "9002", monto: -50_000 }] });
    const view = await ok(b, "conciliacion_banco", { cuenta: banco.uid });
    const lines = (await b.bankReconciliation(banco.uid)).lines;
    const pago = lines.find((l) => l.reference === "9001")!;
    const call = [...view.matchAll(/→ conciliar_movimiento_banco (\{.*\})/g)].map((m) => JSON.parse(m[1]!) as Record<string, unknown>).find((c) => c.movimiento === pago.uid)!;
    expect(call).toMatchObject({ accion: "cobrar", destino: s.uid });
    expect(await ok(b, "conciliar_movimiento_banco", call)).toMatch(/quedó conciliado/);
    const giro = lines.find((l) => l.reference === "9002")!;
    expect(await ok(b, "conciliar_movimiento_banco", { movimiento: giro.uid, accion: "traspaso", cuenta: otra.name })).toMatch(/quedó conciliado/);
    expect(await fails(b, "conciliar_movimiento_banco", { movimiento: giro.uid, accion: "traspaso", cuenta: "Cuenta que no existe" })).toMatch(/No hay una cuenta/);
  });

  it("lista cada movimiento que concilió, separando los de esta carga de los que ya esperaban", async () => {
    const b = new DemoBackend();
    const banco = (await b.moneyAccounts()).find((c) => c.kind === "banco" && !c.archived)!;
    vi.spyOn(b, "importBankStatement").mockResolvedValue({ added: 1, duplicated: 0, auto_matched: 2, matches: [
      { line_uid: "L1", date: "2026-12-26", description: "TRANSBANK", amount_minor: 120_000, action: "traspaso", target_uid: "C9", label: "Transbank", new: true },
      { line_uid: "L0", date: "2026-12-20", description: "TEF ANA", amount_minor: 50_000, action: "cobrar", target_uid: "V1", label: "VEN-000010", new: false },
    ] } as never);
    const r = await ok(b, "registrar_movimientos_banco", { cuenta: banco.uid, movimientos: [{ fecha: "2026-12-26", descripcion: "TRANSBANK", monto: 120_000 }] });
    expect(r).toMatch(/2 conciliados solos en esta llamada/);
    expect(r).toMatch(/recién entraron:\n- 2026-12-26 · \$120\.000 · «TRANSBANK» → traspaso con Transbank · movimiento L1 · destino C9/);
    expect(r).toMatch(/ya estaban en NÚCLEO esperando:\n- 2026-12-20 · \$50\.000 · «TEF ANA» → cobrar con VEN-000010 · movimiento L0/);
  });
});

describe("banco: solo se ofrece lista una sugerencia con respaldo", () => {
  it("un abono que nadie reconoce se pregunta, y uno que difiere en $1 dice cómo cuadrarlo", async () => {
    const b = new DemoBackend();
    const banco = (await b.moneyAccounts()).find((c) => c.kind === "banco" && !c.archived)!;
    const c = (await b.searchCustomers(""))[0]!;
    // 10 × $30.168 neto + IVA da $358.999; el cliente pagó $359.000.
    const uid = /Identificador: (\S+)/.exec(await ok(b, "crear_venta_borrador", { cliente: c.name, lineas: [{ descripcion: "Registrador", precio_neto: 30_168, cantidad: 10 }] }))![1]!;
    const n = /Venta (\S+) confirmada/.exec(await ok(b, "confirmar_venta", { venta: uid, modo: "credito" }))![1]!;
    await ok(b, "registrar_movimientos_banco", { cuenta: banco.uid, movimientos: [{ fecha: "2026-12-28", descripcion: "Abono 0011", referencia: "7101", monto: 359_000 }, { fecha: "2026-12-28", descripcion: "Abono 0012", referencia: "7102", monto: 1_234_567 }] });
    const view = await ok(b, "conciliacion_banco", { cuenta: banco.uid });
    const de = (ref: string) => view.slice(view.indexOf(`ref ${ref}`)).split("\n- ")[0]!;
    expect(de("7102")).toMatch(/sin una sugerencia segura: pregúntale a la persona/);
    expect(de("7102")).not.toMatch(/conciliar_movimiento_banco/);
    expect(de("7101")).toContain(`casi calza con ${n}`);
    const call = JSON.parse(/corregir_venta (\{.*?\}) y luego/.exec(de("7101"))![1]!) as Record<string, unknown>;
    expect(call.total_acordado).toBe(359_000);
    expect(await ok(b, "corregir_venta", call)).toMatch(/Total \$359\.000$/);
    // Solo corrige redondeo: un total que no se explica por eso, se avisa.
    expect(await ok(b, "crear_venta_borrador", { cliente: c.name, lineas: [{ descripcion: "Registrador", precio_neto: 30_168, cantidad: 10 }], total_acordado: 300_000 })).toMatch(/La venta quedó en \$358\.999, no en \$300\.000/);
  });
});

describe("RUT y fichas duplicadas", () => {
  it("rechaza un dígito verificador falso y dice cuál es, y si ese número ya está en una ficha", async () => {
    const b = new DemoBackend();
    expect(await fails(b, "crear_cliente", { nombre: "Ambiental Uno", rut: "76.123.456-7" })).toMatch(/para 76123456 el dígito verificador es 0/);
    await ok(b, "crear_cliente", { nombre: "Ambiental Uno SpA", rut: "76.123.456-0" });
    expect(await fails(b, "crear_cliente", { nombre: "Ambiental Uno", rut: "76.123.456-7" })).toMatch(/ya está en la ficha de Ambiental Uno SpA/);
    expect(await fails(b, "crear_cliente", { nombre: "X", rut: "no sé" })).toMatch(/no es un RUT/);
    expect(await fails(b, "crear_proveedor", { nombre: "Prov", rut: "76.123.456-9" })).toMatch(/dígito verificador es 0/);
    await ok(b, "crear_cliente", { nombre: "Sin Rut Ltda" });
    expect(await fails(b, "actualizar_cliente", { cliente: "Sin Rut Ltda", rut: "76.123.456-1" })).toMatch(/dígito verificador es 0/);
  });

  it("con el mismo nombre y otro RUT muestra la ficha que ya existe, y solo crea otra si se confirma", async () => {
    const b = new DemoBackend();
    await ok(b, "crear_cliente", { nombre: "Laboratorio Río Claro SpA", rut: "76.123.456-0" });
    const r = await fails(b, "crear_cliente", { nombre: "LABORATORIO RIO CLARO S.P.A.", rut: "70.188.894-4" });
    expect(r).toMatch(/Ya hay una ficha de cliente con ese nombre: Laboratorio Río Claro SpA · RUT 76\.?123\.?456-0/);
    expect(await ok(b, "crear_cliente", { nombre: "LABORATORIO RIO CLARO S.P.A.", rut: "70.188.894-4", otra_empresa: true })).toMatch(/Cliente creado/);
    // Mismo RUT con otro nombre: no se duplica, y se avisa la diferencia.
    expect(await ok(b, "crear_cliente", { nombre: "Comercial Distinta", rut: "76123456-0" })).toMatch(/Ya existía[\s\S]*está a nombre de «Laboratorio Río Claro SpA»/);
  });
});

describe("Mercado Libre y envíos", () => {
  it("un código que NÚCLEO no conoce espera su equivalencia; con ella se registra, y con el despacho queda enviado", async () => {
    const b = new DemoBackend();
    const [p] = (await b.searchProducts("")).filter((x) => x.kind === "producto" && x.on_hand_milli >= 3000);
    const venta = { venta: "2000999006910000", fecha: "2026-12-20", comprador: "Ana Rojas", descontar_stock: true, comision: 100, envio: 0, lineas: [{ producto: "COD-ML-77", titulo: "Publicación", cantidad: 1, precio: 29_990 }], despacho: { estado: "en_camino", seguimiento: "4412", comuna: "Ñuñoa" } };
    expect(await ok(b, "registrar_ventas_mercadolibre", { ventas: [venta] })).toMatch(/por revisar 1[\s\S]*equivalencia/);
    expect(await ok(b, "equivalencias_mercadolibre", {})).toMatch(/Esperan una equivalencia 1 pedido/);
    expect(await ok(b, "equivalencias_mercadolibre", { guardar: [{ codigo: "COD-ML-77", producto: p!.sku }] })).toMatch(/código COD-ML-77 →/);
    expect(await ok(b, "registrar_ventas_mercadolibre", { ventas: [venta] })).toMatch(/registradas 1|completadas 1/);
    const o = (await b.mlOrders()).find((x) => x.order_id === "2000999006910000")!;
    expect(o.status).toBe("importada");
    expect((await b.shipments()).find((e) => e.tracking === "4412")).toMatchObject({ status: "en_camino" });
    // Repetirla solo actualiza cómo va el envío: sin otra venta y sin mover stock.
    const stock = (await b.searchProducts(p!.sku)).find((x) => x.uid === p!.uid)!.on_hand_milli;
    const ventas = (await b.listSales({ view: "todas" })).length;
    expect(await ok(b, "registrar_ventas_mercadolibre", { ventas: [{ ...venta, despacho: { estado: "entregado" } }] })).toMatch(/Cambios en Mercado Libre/);
    expect((await b.searchProducts(p!.sku)).find((x) => x.uid === p!.uid)!.on_hand_milli).toBe(stock);
    expect((await b.listSales({ view: "todas" })).length).toBe(ventas);
    expect(await fails(b, "registrar_ventas_mercadolibre", { ventas: [{ ...venta, despacho: { estado: "volando" } }] })).toMatch(/por_despachar/);
  });

  it("actualizar un envío no borra lo que no se indica, y avisa si quedó entregado sin seguimiento o destinatario", async () => {
    const b = new DemoBackend();
    await ok(b, "registrar_envio", { agencia: "Bluexpress", nombre: "Clínica", apellido: "Norte", comuna: "Curicó", calle: "Lyon", numero: "18", telefono: "912345678" });
    const e = (await b.shipments()).find((x) => x.first_name === "Clínica")!;
    // El seguimiento puede llegar como número.
    const r = await ok(b, "registrar_envio", { envio: e.number, seguimiento: 2480522999, estado: "en_camino" });
    expect(r).toMatch(/lo que no indicaste quedó como estaba/);
    expect(r).not.toMatch(/⚠/);
    expect((await b.shipments()).find((x) => x.uid === e.uid)).toMatchObject({ tracking: "2480522999", first_name: "Clínica", last_name: "Norte", commune: "Curicó", phone: "912345678" });
    expect(await ok(b, "registrar_envio", { agencia: "Starken", estado: "entregado" })).toMatch(/⚠ Quedó entregado sin destinatario ni n\.º de seguimiento ni dirección/);
  });
});

describe("flujos web: corregir un paso", () => {
  it("cambia solo ese paso, por el nombre del flujo", async () => {
    const b = new DemoBackend();
    const v = await b.browserInfo();
    await b.browserSaveSettings({ ...v.settings, sites: [...v.settings.sites, "envios.ejemplo.cl"] });
    await ok(b, "guardar_flujo_web", { nombre: "envio", sitio: "envios.ejemplo.cl", descripcion: "Envío", pasos: [{ abrir: "https://envios.ejemplo.cl/envio/destino" }, { escribir: "Nombre", texto: "{nombre}" }, { clic: "Continuar" }], leer: ["Total"] });
    const r = await ok(b, "guardar_flujo_web", { nombre: "envio", corregir_pasos: [{ paso: 3, clic: "Siguiente" }] });
    expect(r).toMatch(/Se corrigió el paso 3; lo demás quedó igual/);
    const body = (await b.libraryList("flujo_web")).find((x) => x.name === "envio")!;
    expect(body.about).toBe("Envío");
    expect(body.body).toMatchObject({ site: "envios.ejemplo.cl", leer: ["Total"], steps: [{ abrir: "https://envios.ejemplo.cl/envio/destino" }, { escribir: "Nombre", texto: "{nombre}" }, { clic: "Siguiente" }] });
    expect(await fails(b, "guardar_flujo_web", { nombre: "envio", corregir_pasos: [{ paso: 9, clic: "X" }] })).toMatch(/número del paso \(1 a 3\)/);
    expect(await fails(b, "guardar_flujo_web", { nombre: "otro", corregir_pasos: [{ paso: 1, clic: "X" }] })).toMatch(/No existe el flujo/);
  });
});

it("todas las herramientas del documento de arreglos existen", () => {
  const names = TOOL_DEFS.map((t) => t.name);
  for (const n of ["notas_credito", "registrar_nota_credito", "anular_venta", "equivalencias_mercadolibre", "guardar_flujo_web"]) expect(names).toContain(n);
});
