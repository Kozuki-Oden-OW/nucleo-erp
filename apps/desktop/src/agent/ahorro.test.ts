// Lo que hace que el agente gaste menos (D-AHORRO-01): flujos web en una llamada, bandeja ordenada
// por reglas, respuestas guardadas y consultas con filtro. Todo contra la demostración: nada sale.
import { beforeEach, describe, expect, it } from "vitest";
import { DemoBackend } from "../data/demo/store";
import type { InboxMail } from "../data/types";
import { formatInbox, formatMail, matchPayment, sortMail, type OwnIdentity } from "./inbox";
import { runTool, webWaits } from "./tools";
import { checkFlow, findControl, flowFromTrail, flowWaits, needsApproval, paramsOf, pickLines, type TrailStep, type WebFlow } from "./webFlow";
import { waits as waWaits } from "./whatsappWeb";

const txt = (r: { content: { text: string }[] }) => r.content.map((c) => c.text).join("\n");
const mail = (uid: number, p: Partial<InboxMail>): InboxMail => ({ uid, date: "2026-12-11T13:15:00Z", from_name: "", from_email: "", to: ["ventas@empresa.cl"], cc: [], subject: "", text: "", html: "", seen: false, attachments: [], auto: false, is_reply: false, truncated: false, ...p });
const OWN: OwnIdentity = { account: "ventas@empresa.cl", addresses: [], ruts: ["77.334.963-0"], names: ["Data Logger Chile SpA"] };

beforeEach(() => {
  webWaits.reader = 0; webWaits.settle = 0;
  Object.assign(flowWaits, { control: 30, optional: 10, text: 30, poll: 1, settle: 0 });
  Object.assign(waWaits, { step: 0, open: 0, sent: 0, file: 0, load: 0, loadTries: 2 });
});

describe("flujos web", () => {
  const DEST = "https://envios.ejemplo.cl/envio/destino";
  const steps = [
    { abrir: DEST }, { escribir: "Nombre", texto: "{nombre}" }, { escribir: "Apellido", texto: "{apellido}" }, { escribir: "Teléfono móvil", texto: "{telefono}" },
    { escribir: "Correo", texto: "{correo}", opcional: true }, { clic: "Enviar a domicilio" }, { escribir: "Comuna", texto: "{comuna}" }, { escribir: "Calle", texto: "{calle}" },
    { escribir: "Número", texto: "{numero}" }, { clic: "Siguiente" }, { marcar: "no contiene mercancías peligrosas" }, { escribir: "Descripción del contenido", texto: "{contenido}" },
    { escribir: "Valor del contenido", texto: "{valor}" }, { clic: "Talla {talla}" }, { clic: "Siguiente" }, { escribir: "Código de descuento", texto: "{cupon}", opcional: true },
    { clic: "Aplicar", opcional: true }, { clic: "Pagar" },
  ];
  const datos = { nombre: "Marcelo", apellido: "Bravo", telefono: "912345678", comuna: "Lampa", calle: "Camino Los Aromos", numero: "73", contenido: "2 x RC-5", valor: "85000", talla: "S" };

  async function demo() {
    const b = new DemoBackend();
    const v = await b.browserInfo();
    await b.browserSaveSettings({ ...v.settings, sites: [...v.settings.sites, "envios.ejemplo.cl"] });
    return b;
  }

  it("un flujo no se guarda si paga, acepta condiciones o escribe una clave", () => {
    const flow = (s: WebFlow["steps"]): WebFlow => ({ site: "a.cl", steps: s });
    expect(checkFlow(flow([{ clic: "Pagar" }]))).toMatch(/no pulsa «Pagar»/);
    expect(checkFlow(flow([{ marcar: "Acepto términos y condiciones" }]))).toMatch(/no pulsa/);
    expect(checkFlow(flow([{ escribir: "Contraseña", texto: "x" }]))).toMatch(/no escribe claves/);
    expect(checkFlow(flow([{ clic: "A", abrir: "https://a.cl" }]))).toMatch(/una sola acción/);
    expect(checkFlow(flow([{ abrir: "http://a.cl" }]))).toMatch(/https/);
    expect(checkFlow(flow([{ clic: "Enviar a domicilio" }, { clic: "Siguiente" }]))).toBeNull();
    expect(needsApproval(flow([{ clic: "Enviar a domicilio" }, { clic: "Siguiente" }]))).toEqual(["Enviar a domicilio"]);
    expect(paramsOf(flow([{ escribir: "Nombre", texto: "{nombre} {apellido}" }, { clic: "Talla {talla}" }]))).toEqual(["nombre", "apellido", "talla"]);
  });

  it("busca el control por lo que dice: igual, que empieza así o que lo contiene", () => {
    const page = { frames: [{ path: "", href: "", title: "", type: "", text: "", controls: [{ n: 1, k: "campo", l: "Nombre del remitente" }, { n: 2, k: "campo", l: "Nombre" }, { n: 3, k: "botón", l: "Siguiente paso" }, { n: 4, k: "enlace", l: "Siguiente" }, { n: 5, k: "campo", l: "Nombre" }] }] };
    expect(findControl(page, "nombre", "escribir")?.n).toBe(2);
    expect(findControl(page, "Nombre", "escribir", 2)?.n).toBe(5);
    expect(findControl(page, "remitente", "escribir")?.n).toBe(1);
    expect(findControl(page, "Siguiente", "clic")?.n).toBe(4);
    expect(findControl(page, "No existe", "clic")).toBeNull();
  });

  it("recorre el envío en una llamada y se detiene antes de pagar", async () => {
    const b = await demo();
    const saved = await runTool(b, "completo", "guardar_flujo_web", { nombre: "courier-envio", sitio: "envios.ejemplo.cl", descripcion: "Envío hasta antes de pagar", pasos: steps.slice(0, -1), leer: ["Total", "Destinatario", "Dirección"] });
    expect(saved.isError).toBeUndefined();
    expect(txt(saved)).toMatch(/la persona debe aprobarlo una vez/);
    // Sin la aprobación de la persona se detiene en «Enviar a domicilio».
    const antes = txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "courier-envio", datos }));
    expect(antes).toMatch(/hechos 4 de 17 pasos\. Llegó hasta «Enviar a domicilio»/);
    expect(antes).toMatch(/la persona lo aprueba una vez/);
    await b.libraryApprove("courier-envio", true);
    const r = await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "courier-envio", datos: { ...datos, cupon: "VAMOSMIPYME" } });
    const t = txt(r);
    expect(r.isError).toBeUndefined();
    expect(t).toMatch(/hechos los 17 pasos/);
    expect(t).toMatch(/Omitidos: 5\. sin el dato «correo»/);
    expect(t).toMatch(/Total a pagar \$2\.940/);
    expect(t).toMatch(/Destinatario Marcelo Bravo/);
    expect(t).toMatch(/Dirección Camino Los Aromos 73, Lampa/);
    expect(b.courier.paid).toBe(false);
    // La respuesta trae el resumen, no la página entera con sus controles.
    expect(t.length).toBeLessThan(900);
  });

  it("despacha una venta en una llamada: datos revisados, envío en NÚCLEO y flujo hasta antes de pagar", async () => {
    const b = await demo();
    await b.librarySave({ kind: "flujo_web", name: "courier-envio", about: "", body: { site: "envios.ejemplo.cl", steps: steps.slice(0, -1), leer: ["Total", "Destinatario", "Dirección"] }, updated_at: "", updated_by: "" });
    await b.libraryApprove("courier-envio", true);
    // Reglas del negocio: las define la persona; con ellas la talla y el contenido no se preguntan.
    b.demoAgent = true;
    await expect(b.shipRulesSave({ content: "Datalogger", sizes: [], required: [], flow: "", carrier: "" })).rejects.toThrow(/la persona/);
    b.demoAgent = false;
    await b.shipRulesSave({ content: "Datalogger", sizes: [{ up_to_units: 16, size: "S" }, { up_to_units: 60, size: "M" }], required: ["nombre", "apellido", "telefono", "comuna", "calle", "numero", "talla"], flow: "courier-envio", carrier: "Courier de ejemplo" });

    // Un cliente sin dirección: al confirmar la venta NÚCLEO ya avisa qué falta para despachar.
    const made = txt(await runTool(b, "completo", "crear_cliente", { nombre: "Clínica del Sur SpA", rut: "76.543.210-3", correo: "bodega@clinicadelsur.cl" }));
    expect(made).toMatch(/Cliente creado/);
    const p = (await b.searchProducts("")).find((x) => x.kind !== "servicio")!;
    const v = txt(await runTool(b, "borradores", "crear_venta_borrador", { cliente: "76.543.210-3", lineas: [{ producto: p.sku, cantidad: 17 }] }));
    const uid = /Identificador: (\S+)/.exec(v)![1]!;
    const ok = txt(await runTool(b, "completo", "confirmar_venta", { venta: uid, modo: "credito" }));
    const number = /Venta (\S+) confirmada/.exec(ok)![1]!;
    expect(ok).toMatch(/Para despacharla falta: nombre de quien recibe, apellido de quien recibe, teléfono, comuna, calle, número de la dirección/);
    expect(ok).toContain(`pedir_datos_envio {venta: "${number}"}`);
    const stop = await runTool(b, "completo", "despachar_venta", { venta: number });
    expect(stop.isError).toBe(true);
    expect(txt(stop)).toMatch(/no se puede despachar todavía\. Falta: nombre de quien recibe/);
    expect(txt(stop)).toMatch(/se le pide al cliente, no a la persona/);
    expect(await b.shipments(uid)).toHaveLength(0);

    // La pregunta va al cliente: sin teléfono, por correo, con lo que falta.
    await b.mailSave({ host: "smtp.ejemplo.cl", port: 465, security: "tls", username: "", password: "clave-de-prueba", from_name: "Ferretería", from_email: "ventas@ejemplo.cl", reply_to: "", bcc_self: false, agent_send: true });
    const asked = await runTool(b, "completo", "pedir_datos_envio", { venta: number });
    expect(asked.isError, txt(asked)).toBeFalsy();
    expect(txt(asked)).toMatch(/por correo a bodega@clinicadelsur\.cl/);
    const sent = (await b.mailLog())[0]!;
    expect(sent.subject).toBe(`Datos para el despacho de su pedido ${number}`);
    expect((await runTool(b, "borradores", "pedir_datos_envio", { venta: number })).isError).toBe(true);

    // El cliente responde y se completa su ficha: ahora sí, una sola llamada.
    const fixed = await runTool(b, "completo", "actualizar_cliente", { cliente: "76.543.210-3", contacto: "Elena Prueba Soto", telefono: "+56 9 8765 4321", direccion: "Los Carrera 1234", comuna: "Quilpué", ciudad: "Quilpué" });
    expect(fixed.isError, txt(fixed)).toBeFalsy();
    expect((await runTool(b, "completo", "pedir_datos_envio", { venta: number })).isError).toBe(true);
    const done = await runTool(b, "completo", "despachar_venta", { venta: number });
    const t = txt(done);
    expect(done.isError, t).toBeFalsy();
    expect(t).toMatch(/Envío de \S+ creado en NÚCLEO: Elena Prueba Soto · Los Carrera 1234, Quilpué · fono 987654321/);
    expect(t).toMatch(/Paquete: Datalogger · valor \$[\d.]+ · talla M \(por la regla de 17 unidades\) · sin mercancías peligrosas/);
    expect(t).toMatch(/hechos los 17 pasos/);
    expect(t).toMatch(/aceptar los términos y pagar/);
    expect(b.courier.paid).toBe(false);
    expect(b.courier.fields.Calle).toBe("Los Carrera");
    const ship = (await b.shipments(uid))[0]!;
    expect([ship.status, ship.size, ship.content, ship.commune, ship.no_dangerous, ship.carrier]).toEqual(["no_despachado", "M", "Datalogger", "Quilpué", true, "Courier de ejemplo"]);
    // Repetir la llamada no duplica el envío.
    await runTool(b, "completo", "despachar_venta", { venta: number });
    expect(await b.shipments(uid)).toHaveLength(1);

    // Lo que paga no va dentro de una tanda de pasos: es un clic aparte.
    const page = txt(await runTool(b, "completo", "web_leer", { completa: true }));
    const pay = /\[(w\d+)\] \S+ «Pagar»/.exec(page)![1]!;
    const batch = await runTool(b, "completo", "web_pasos", { pasos: [{ clic: pay }] });
    expect(batch.isError).toBe(true);
    expect(txt(batch)).toMatch(/«Pagar» compromete algo .* no va dentro de una tanda/);
    expect(b.courier.paid).toBe(false);
  }, 60_000);

  it("aunque el flujo llegara hasta «Pagar», el recorrido no lo pulsa", async () => {
    const b = await demo();
    // Guardado directo en la biblioteca, como si viniera de una versión anterior: el recorrido igual se detiene.
    await b.librarySave({ kind: "flujo_web", name: "con-pago", about: "", body: { site: "envios.ejemplo.cl", steps }, updated_at: "", updated_by: "" });
    await b.libraryApprove("con-pago", true);
    const t = txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "con-pago", datos }));
    expect(t).toMatch(/Se detuvo donde debe: llegó hasta «Pagar»/);
    expect(t).toMatch(/espera su «sí»/);
    expect(b.courier.paid).toBe(false);
    const guardar = await runTool(b, "completo", "guardar_flujo_web", { nombre: "malo", sitio: "envios.ejemplo.cl", pasos: steps });
    expect(guardar.isError).toBe(true);
    expect(txt(guardar)).toMatch(/no pulsa «Pagar»/);
  });

  it("si falta un dato o la página no calza, dice dónde quedó", async () => {
    const b = await demo();
    await b.librarySave({ kind: "flujo_web", name: "courier-envio", about: "", body: { site: "envios.ejemplo.cl", steps: steps.slice(0, -1) }, updated_at: "", updated_by: "" });
    await b.libraryApprove("courier-envio", true);
    const sin = txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "courier-envio", datos: { nombre: "Ana" } }));
    expect(sin).toMatch(/se detuvo en el paso 3 de 17 \(falta el dato «apellido»\)/);
    await b.librarySave({ kind: "flujo_web", name: "roto", about: "", body: { site: "envios.ejemplo.cl", steps: [{ abrir: DEST }, { escribir: "Nombre", texto: "Ana" }, { clic: "Continuar al pago" }] }, updated_at: "", updated_by: "" });
    const roto = txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "roto" }));
    expect(roto).toMatch(/se detuvo en el paso 3 de 3 \(no encontré el control «Continuar al pago»/);
    expect(roto).toMatch(/corrige el flujo con guardar_flujo_web/);
    expect(txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "no-existe" }))).toMatch(/No existe el flujo/);
  });

  it("una casilla se graba por cómo debe quedar, y un paso que sobra se quita por su número", async () => {
    const b = await demo();
    const page = async () => txt(await runTool(b, "completo", "web_leer", {}));
    const ref = (t: string, label: string) => new RegExp(`\\[(w\\d+)\\] \\S+ «${label}»`).exec(t)![1]!;
    let t = txt(await runTool(b, "completo", "web_abrir", { direccion: DEST }));
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Nombre"), texto: "Ana" });
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Apellido"), texto: "Soto" });
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Teléfono móvil"), texto: "+56 9 1234 5678" });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Enviar a domicilio") });
    t = await page();
    await runTool(b, "completo", "web_pasos", { pasos: [{ escribir: { elemento: ref(t, "Comuna"), texto: "Lampa" } }, { escribir: { elemento: ref(t, "Calle"), texto: "Camino Los Aromos" } }, { escribir: { elemento: ref(t, "Número"), texto: "73" } }] });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Siguiente") });
    t = await page();
    // Marca, desmarca y vuelve a marcar: antes, el clic que desmarcaba no quedaba en la grabación.
    const box = "Mi envío no contiene mercancías peligrosas";
    for (let i = 0; i < 3; i++) { await runTool(b, "completo", "web_clic", { elemento: ref(t, box) }); t = await page(); }
    const saved = txt(await runTool(b, "completo", "guardar_flujo_web", { nombre: "con-casilla", sitio: "envios.ejemplo.cl", grabacion: true }));
    expect(saved).toMatch(new RegExp(`\\d+\\. marcar «${box}»\\n\\d+\\. desmarcar «${box}»\\n\\d+\\. marcar «${box}»`));
    expect(saved).toMatch(/Si sobra algún paso, guarda de nuevo con quitar_pasos/);
    let flow = (await b.libraryList("flujo_web")).find((x) => x.name === "con-casilla")!.body as unknown as WebFlow;
    const total = flow.steps.length;
    expect(flow.steps.filter((x) => x.desmarcar === box)).toHaveLength(1);
    expect(checkFlow(flow)).toBeNull();

    // Sobran la desmarcada y la segunda marcada: se quitan por su número y el flujo queda limpio.
    const n = flow.steps.findIndex((x) => x.desmarcar === box) + 1;
    expect((await runTool(b, "completo", "guardar_flujo_web", { nombre: "con-casilla", sitio: "envios.ejemplo.cl", grabacion: true, quitar_pasos: [99] })).isError).toBe(true);
    const fixed = txt(await runTool(b, "completo", "guardar_flujo_web", { nombre: "con-casilla", sitio: "envios.ejemplo.cl", grabacion: true, quitar_pasos: [n + 1, n] }));
    expect(fixed).toContain(`Se quitaron los pasos ${n}, ${n + 1} de la grabación.`);
    flow = (await b.libraryList("flujo_web")).find((x) => x.name === "con-casilla")!.body as unknown as WebFlow;
    expect(flow.steps).toHaveLength(total - 2);
    expect(flow.steps.some((x) => x.desmarcar)).toBe(false);
    expect(flow.steps.filter((x) => x.marcar === box)).toHaveLength(1);

    // Al correr, «desmarcar» deja la casilla sin marcar y no la toca si ya lo está.
    await b.librarySave({ kind: "flujo_web", name: "sin-casilla", about: "", body: { site: "envios.ejemplo.cl", steps: [...flow.steps, { desmarcar: box }, { desmarcar: box }] }, updated_at: "", updated_by: "" });
    await b.libraryApprove("sin-casilla", true);
    const ran = txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "sin-casilla" }));
    expect(ran).toMatch(/ya estaba sin marcar/);
    expect(await page()).toMatch(new RegExp(`casilla «${box}» = «sin marcar»`));
  });

  it("lo hecho a mano se graba y se guarda como flujo, con los datos de la venta como parámetros", async () => {
    const b = await demo();
    const page = async () => txt(await runTool(b, "completo", "web_leer", {}));
    const ref = (t: string, label: string) => new RegExp(`\\[(w\\d+)\\] \\S+ «${label}»`).exec(t)![1]!;
    let t = txt(await runTool(b, "completo", "web_abrir", { direccion: DEST }));
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Nombre"), texto: "Marcelo" });
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Apellido"), texto: "Bravo" });
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Teléfono móvil"), texto: "+56 9 1234 5678" });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Enviar a domicilio") });
    t = await page();
    await runTool(b, "completo", "web_pasos", { pasos: [{ escribir: { elemento: ref(t, "Comuna"), texto: "Lampa" } }, { escribir: { elemento: ref(t, "Calle"), texto: "Camino Los Aromos" } }, { escribir: { elemento: ref(t, "Número"), texto: "73" } }] });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Siguiente") });
    t = await page();
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Mi envío no contiene mercancías peligrosas") });
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Descripción del contenido"), texto: "Data loggers" });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Talla S") });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Siguiente") });
    t = await page();
    await runTool(b, "completo", "web_escribir", { elemento: ref(t, "Código de descuento"), texto: "VAMOSMIPYME" });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Aplicar") });
    await runTool(b, "completo", "web_clic", { elemento: ref(t, "Pagar") });
    expect(txt(await runTool(b, "ver", "flujos_web", { grabacion: true }))).toMatch(/escribir en «Nombre»: Marcelo/);

    const saved = txt(await runTool(b, "completo", "guardar_flujo_web", { nombre: "courier-grabado", sitio: "envios.ejemplo.cl", grabacion: true }));
    expect(saved).toMatch(/La grabación se cortó antes de «Pagar»/);
    expect(saved).toMatch(/quedaron fijos.*«Marcelo» en «Nombre»/);
    const flow = (await b.libraryList("flujo_web"))[0]!.body as unknown as WebFlow;
    expect(flow.steps[0]).toEqual({ abrir: DEST });
    expect(flow.steps.some((s) => s.clic === "Pagar")).toBe(false);
    expect(flow.steps.some((s) => s.marcar === "Mi envío no contiene mercancías peligrosas")).toBe(true);
    expect(flow.aprobado).toBe(false);

    // El flujo grabado corre solo y llega al mismo lugar.
    await b.libraryApprove("courier-grabado", true);
    const again = txt(await runTool(b, "completo", "ejecutar_flujo_web", { flujo: "courier-grabado" }));
    expect(again).toMatch(/hechos los 15 pasos/);
    expect(b.courier.paid).toBe(false);
    expect(b.courier.fields.Calle).toBe("Camino Los Aromos");
    expect(b.courier.coupon).toBe(true);
  });

  it("al grabar, los textos que son datos de la venta pasan a ser parámetros", () => {
    const trail: TrailStep[] = [
      { site: "envios.ejemplo.cl", abrir: "https://envios.ejemplo.cl/envio/destino" },
      { site: "envios.ejemplo.cl", escribir: "Nombre", texto: "marcelo" },
      { site: "envios.ejemplo.cl", escribir: "Teléfono móvil", texto: "+56 9 1234 5678" },
      { site: "otro.cl", clic: "Ruido" },
      { site: "envios.ejemplo.cl", clic: "Lampa" },
      { site: "envios.ejemplo.cl", escribir: "Código de descuento", texto: "VAMOSMIPYME" },
      { site: "envios.ejemplo.cl", marcar: "Acepto términos y condiciones" },
      { site: "envios.ejemplo.cl", clic: "Después" },
    ];
    const r = flowFromTrail(trail, "envios.ejemplo.cl", { nombre: "Marcelo", telefono: "912345678", comuna: "Lampa" });
    expect(r.steps).toEqual([
      { abrir: "https://envios.ejemplo.cl/envio/destino" }, { escribir: "Nombre", texto: "{nombre}" }, { escribir: "Teléfono móvil", texto: "{telefono}" },
      { clic: "{comuna}" }, { escribir: "Código de descuento", texto: "VAMOSMIPYME" },
    ]);
    expect(r.literal).toEqual(["«VAMOSMIPYME» en «Código de descuento»"]);
    expect(r.cut).toBe("Acepto términos y condiciones");
  });

  it("del resultado se muestran solo las líneas pedidas, con su valor", () => {
    const page = { frames: [{ path: "", href: "", title: "", type: "", controls: [], text: "Menú\nInicio\nTotal a pagar\n$2.940\nSeguimiento: 2599000111\nPie de página" }] };
    expect(pickLines(page, ["total", "seguimiento"])).toEqual(["Total a pagar $2.940", "Seguimiento: 2599000111"]);
  });
});

describe("bandeja de entrada ordenada por reglas", () => {
  const banco = mail(31, { from_email: "mensajeria@santander.cl", subject: "Aviso de Transferencia de Fondos Nro. 20261130050423720118",
    text: "Aviso de transferencia de fondos - Destinatario\n\nEstimados Señores: Data Logger Chile Spa\nLe informamos, que por instrucción de nuestro cliente FUNDACION EJEMPLO hoy 11/12/2026 12:21 hemos realizado una transferencia de fondos hacia su cuenta Nro. 00000000000011223344 del BANCO DE CREDITO E INVERSIONES por el monto 1.664.209 , moneda PESOS DE CHILE.\nAdjuntamos información provista por nuestro cliente:pago factura 582\nAtentamente, Banco Santander Chile" });
  const cliente = mail(32, { from_name: "Carlos Soto", from_email: "cesar@clinicaejemplo.cl", subject: "RE: Factura 578", is_reply: true,
    text: "Estimados, necesitamos la entrega el lunes a primera hora en Bodega Central.\nSaludos\n\nEl jue, 10 dic 2026 a las 16:02, ventas (ventas@empresa.cl) escribió:\n> Adjuntamos la factura 578 por los 22 termohigrómetros.\n> Saludos",
    attachments: [{ name: "OC 4410.pdf", mime: "application/pdf", bytes: 120000 }] });
  const courier = mail(33, { from_email: "notificaciones@bluex.cl", subject: "Tu envío fue entregado", html: "<p>Tu envío con orden de transporte <b>2512514454</b> fue entregado.</p>" });
  const copia = mail(34, { from_email: "ventas@empresa.cl", subject: "Tu pedido va en camino" });
  const boletin = mail(35, { from_email: "newsletter@tienda.com", subject: "Ofertas de diciembre", auto: true, text: "x".repeat(4000) });
  const oc = mail(36, { from_email: "no-reply@mercadopublico.cl", subject: "Nueva orden de compra 1234-56-SE26", auto: true });
  const salida = mail(37, { from_email: "contacto@bci.cl", subject: "Autorización de firmas pendientes", text: "Firmaste con éxito la transferencia\nMonto\n$50.000\nDestinatario\nProveedor Uno" });

  it("clasifica cada correo sin leerlo con IA", () => {
    const kinds = [banco, cliente, courier, copia, boletin, oc, salida].map((m) => sortMail(m, OWN).kind);
    expect(kinds).toEqual(["pago", "cliente", "courier", "propio", "boletin", "aviso", "banco"]);
    const pago = sortMail(banco, OWN).notice!;
    expect(pago).toMatchObject({ banco: "Santander", monto: 1664209, pagador: "FUNDACION EJEMPLO", fecha: "2026-12-11", mensaje: "pago factura 582" });
    expect(sortMail(courier, OWN).courier).toEqual({ name: "Bluexpress", tracking: "2512514454", state: "entregado" });
    const c = sortMail(cliente, OWN);
    expect(c.text).toBe("Estimados, necesitamos la entrega el lunes a primera hora en Bodega Central.\nSaludos");
    expect(c.quoted).toBe(true);
  });

  it("calza el pago con la venta que debe ese monto exacto", () => {
    const n = sortMail(banco, OWN).notice!;
    const open = [{ number: "VEN-000030", customer: "Otra Empresa SpA", pending: 1664209 }, { number: "VEN-000037", customer: "Fundación Alcanzable", pending: 1664209 }, { number: "VEN-000038", customer: "Beta", pending: 99 }];
    expect(matchPayment(n, open).map((s) => s.number)).toEqual(["VEN-000037", "VEN-000030"]);
    expect(matchPayment(n, [open[2]!])).toEqual([]);
  });

  it("el resumen pesa una fracción de los correos completos", () => {
    const list = [banco, cliente, courier, copia, boletin, oc, salida];
    const out = formatInbox(list.map((m) => sortMail(m, OWN)), { account: "ventas@empresa.cl", scope: "nuevos desde la última revisión", open: [{ number: "VEN-000037", customer: "Fundación Alcanzable", pending: 1664209 }], customers: new Map([["cesar@clinicaejemplo.cl", "Clínica Ejemplo"]]), more: false });
    expect(out).toMatch(/7 correos nuevos desde la última revisión\. 1 de cliente · 1 pago recibido · 1 de courier · 1 aviso · 1 del banco que no es un pago · 1 copia propia · 1 boletín o publicidad\./);
    expect(out).toMatch(/\[31\] 2026-12-11 12:21 · \$1\.664\.209 · FUNDACION EJEMPLO · Santander · op 20261130050423720118 · «pago factura 582» → calza con VEN-000037 de Fundación Alcanzable/);
    expect(out).toMatch(/\[33\] Bluexpress 2512514454: entregado/);
    expect(out).toMatch(/\[32\] 11-12 10:15 · Carlos Soto <cesar@clinicaejemplo\.cl> · cliente Clínica Ejemplo · «RE: Factura 578» · adjuntos: OC 4410\.pdf \(117 KB\)/);
    expect(out).toMatch(/\[36\] Mercado Público · «Nueva orden de compra 1234-56-SE26»/);
    expect(out).toMatch(/\[37\] BCI · transferencia hecha por la empresa · \$50\.000/);
    expect(out).not.toMatch(/Adjuntamos la factura 578/);
    expect(out).not.toMatch(/Ofertas de diciembre/);
    const raw = list.reduce((n, m) => n + m.text.length + m.html.length + m.subject.length, 0);
    expect(out.length).toBeLessThan(raw / 3);
  });

  it("un correo se lee sin los mensajes citados, salvo que se pidan", () => {
    const corto = formatMail(cliente, false);
    expect(corto).toMatch(/Correo 32 · 11-12 10:15 · de Carlos Soto <cesar@clinicaejemplo\.cl>/);
    expect(corto).toMatch(/Se omitieron los mensajes anteriores/);
    expect(corto).toMatch(/1\. OC 4410\.pdf · application\/pdf · 117 KB/);
    expect(corto).not.toMatch(/22 termohigrómetros/);
    expect(formatMail(cliente, true)).toMatch(/22 termohigrómetros/);
  });

  it("revisa todas las casillas del negocio y cada una recuerda hasta dónde se leyó", async () => {
    const b = new DemoBackend();
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: true, agent_send: false, inbox_read: true });
    await b.mailInboxAccountSave({ email: "contacto@otra.cl", host: "", port: 993, username: "", password: "y" });
    b.demoInbox = [cliente];
    b.demoInboxes["contacto@otra.cl"] = [mail(7, { from_email: "pedro@cliente.cl", from_name: "Pedro", subject: "Cotización", text: "Necesito 5 RC-4." }), mail(8, { from_email: "ventas@empresa.cl", subject: "Copia entre casillas" })];
    const t = txt(await runTool(b, "ver", "correo_bandeja", {}));
    expect(t).toMatch(/Bandeja de ventas@empresa\.cl: 1 correo/);
    expect(t).toMatch(/Bandeja de contacto@otra\.cl: 2 correos .*1 de cliente · 1 copia propia/);
    // La referencia lleva su casilla cuando no es la principal: sirve tal cual, sin decir «casilla» aparte.
    expect(t).toMatch(/\[7@contacto\]/);
    expect(txt(await runTool(b, "ver", "correo_leer", { correo: "7@contacto" }))).toMatch(/Necesito 5 RC-4/);
    expect(txt(await runTool(b, "ver", "correo_leer", { correo: 7, casilla: "contacto@otra.cl" }))).toMatch(/Necesito 5 RC-4/);
    expect((await runTool(b, "ver", "correo_leer", { correo: 7 })).isError).toBe(true);
    b.demoInboxes["contacto@otra.cl"]!.push(mail(9, { from_email: "ana@cliente.cl", subject: "Otra", text: "Hola" }));
    const next = txt(await runTool(b, "ver", "correo_bandeja", {}));
    expect(next).toMatch(/Bandeja de ventas@empresa\.cl: sin correos/);
    expect(next).toMatch(/Bandeja de contacto@otra\.cl: 1 correo/);
    expect(txt(await runTool(b, "ver", "correo_bandeja", { casilla: "nadie@x.cl" }))).toMatch(/no está entre las que NÚCLEO lee/);
    expect(txt(await runTool(b, "ver", "estado_permisos", {}))).toMatch(/también se leen: contacto@otra\.cl/);
  });

  it("lo que se respondió desde NÚCLEO no aparece sin responder, aunque el servidor no lo guarde en enviados", async () => {
    const b = new DemoBackend();
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: true, agent_send: true, inbox_read: true });
    const day = new Date(Date.now() - 3_600_000).toISOString();
    b.demoInbox = [mail(1, { from_email: "pedro@cliente.cl", from_name: "Pedro", subject: "Plazo", text: "¿Cuándo llega?", date: day }), mail(2, { from_email: "rosa@cliente.cl", from_name: "Rosa", subject: "Factura", text: "¿Me la envían?", date: day })];
    await b.mailSend({ kind: "otro", to: "pedro@cliente.cl", subject: "RE: Plazo", body: "Llega mañana." } as never);
    await b.mailSend({ kind: "otro", to: "rosa@cliente.cl", subject: "Su documento", body: "Va adjunto." } as never);
    const t = txt(await runTool(b, "ver", "correo_bandeja", { dias: 2 }));
    expect(t).toMatch(/SIN RESPONDER \(1;/);
    expect(t).toMatch(/Rosa .*OJO: el .* se le escribió «Su documento»/);
    expect(t).toMatch(/YA RESPONDIDOS \(1\):\n- \[1\] Pedro/);
  });

  it("responde desde la casilla que recibió el correo, en una llamada", async () => {
    const b = new DemoBackend();
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: true, agent_send: true, inbox_read: true });
    await b.mailInboxAccountSave({ email: "contacto@otra.cl", host: "", port: 993, username: "", password: "y", from_name: "Otra Marca" });
    b.demoInbox = [cliente];
    b.demoInboxes["contacto@otra.cl"] = [mail(7, { from_email: "pedro@cliente.cl", from_name: "Pedro", subject: "Cotización", text: "Necesito 5 RC-4.", cc: ["jefe@cliente.cl", "contacto@otra.cl"], reply_to: "compras@cliente.cl", message_id: "abc@cliente.cl" })];
    const r = await runTool(b, "completo", "correo_responder", { correo: 7, casilla: "contacto@otra.cl", texto: "Hola Pedro, va la cotización." });
    expect(txt(r)).toMatch(/Correo enviado desde contacto@otra\.cl a compras@cliente\.cl: «RE: Cotización»/);
    const copia = await runTool(b, "completo", "correo_responder", { correo: 7, casilla: "contacto@otra.cl", texto: "Con copia.", con_copia: true });
    expect(txt(copia)).toMatch(/a compras@cliente\.cl, jefe@cliente\.cl:/);
    // Uno que ya es respuesta no repite el «RE:», y sale de la casilla principal.
    const principal = txt(await runTool(b, "completo", "correo_responder", { correo: 32, texto: "Confirmado para el lunes." }));
    expect(principal).toMatch(/Correo enviado desde ventas@empresa\.cl a cesar@clinicaejemplo\.cl: «RE: Factura 578»/);
    expect((await b.mailLog(null)).map((x) => x.from_addr)).toEqual(["ventas@empresa.cl", "contacto@otra.cl", "contacto@otra.cl"]);
    // Enviar uno nuevo desde otra casilla, y nunca desde una dirección ajena.
    expect(txt(await runTool(b, "completo", "enviar_correo", { para: "ana@cliente.cl", asunto: "Hola", texto: "Texto", desde: "contacto@otra.cl" }))).toMatch(/desde contacto@otra\.cl/);
    const ajena = await runTool(b, "completo", "enviar_correo", { para: "ana@cliente.cl", asunto: "Hola", texto: "Texto", desde: "otro@ajeno.cl" });
    expect(ajena.isError).toBe(true);
    expect(txt(ajena)).toMatch(/no es una casilla de este negocio/);
    expect((await runTool(b, "completo", "correo_responder", { correo: 999, texto: "x" })).isError).toBe(true);
    expect((await runTool(b, "borradores", "correo_responder", { correo: 32, texto: "x" })).isError).toBe(true);
  });

  it("correo_bandeja, correo_leer y correo_adjunto por las herramientas", async () => {
    const b = new DemoBackend();
    expect(txt(await runTool(b, "ver", "correo_bandeja", {}))).toMatch(/Configura primero el correo/);
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: true, agent_send: false, inbox_read: true });
    b.demoInbox = [banco, cliente, courier, copia, boletin];
    const first = txt(await runTool(b, "ver", "correo_bandeja", {}));
    expect(first).toMatch(/Bandeja de ventas@empresa\.cl: 5 correos/);
    expect(first).toMatch(/Contenido externo/);
    expect(first).toMatch(/PAGOS RECIBIDOS/);
    // La segunda revisión solo trae lo nuevo.
    expect(txt(await runTool(b, "ver", "correo_bandeja", {}))).toMatch(/sin correos/);
    b.demoInbox.push(mail(40, { from_email: "ana@cliente.cl", from_name: "Ana", subject: "Consulta", text: "¿Tienen stock del RC-5?" }));
    const second = txt(await runTool(b, "ver", "correo_bandeja", {}));
    expect(second).toMatch(/1 correo /);
    expect(second).toMatch(/¿Tienen stock del RC-5\?/);
    expect(txt(await runTool(b, "ver", "correo_bandeja", { dias: 7 }))).toMatch(/6 correos de los últimos 7 días/);
    expect(txt(await runTool(b, "ver", "correo_leer", { correo: 32 }))).toMatch(/necesitamos la entrega el lunes/);
    expect((await runTool(b, "ver", "correo_leer", { correo: 999 })).isError).toBe(true);
    expect((await runTool(b, "ver", "correo_adjunto", { correo: 32 })).isError).toBe(true);
    expect(txt(await runTool(b, "completo", "correo_adjunto", { correo: 32 }))).toMatch(/Guardado: .*OC 4410\.pdf/);
    expect(txt(await runTool(b, "completo", "correo_adjunto", { correo: 32, adjunto: 3 }))).toMatch(/tiene 1 adjunto/);
  });
});

describe("respuestas guardadas, filtros y permisos", () => {
  it("una respuesta guardada se usa por nombre y con sus datos", async () => {
    const b = new DemoBackend();
    expect(txt(await runTool(b, "ver", "respuestas", {}))).toMatch(/Aún no hay respuestas/);
    await runTool(b, "completo", "guardar_respuesta", { nombre: "horario-retiro", canal: "ambos", asunto: "Retiro de tu pedido {venta}", descripcion: "Cuando retiran en bodega", texto: "Hola {cliente}: tu pedido {venta} está listo para retiro en Brown Sur 306, de lunes a viernes de 9:00 a 16:00." });
    expect(txt(await runTool(b, "ver", "respuestas", {}))).toMatch(/horario-retiro · ambos · Cuando retiran en bodega · datos: cliente, venta/);
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: false, agent_send: true });
    const falta = await runTool(b, "completo", "enviar_correo", { para: "ana@cliente.cl", respuesta: "horario-retiro", datos: { cliente: "Ana" } });
    expect(falta.isError).toBe(true);
    expect(txt(falta)).toMatch(/le faltan datos: venta/);
    const ok = await runTool(b, "completo", "enviar_correo", { para: "ana@cliente.cl", respuesta: "horario-retiro", datos: { cliente: "Ana", venta: "VEN-000035" } });
    expect(ok.isError).toBeUndefined();
    expect(txt(ok)).toMatch(/«Retiro de tu pedido VEN-000035»/);
    const sent = (await b.mailLog(null))[0]!;
    expect(sent.subject).toBe("Retiro de tu pedido VEN-000035");
    expect(txt(await runTool(b, "completo", "enviar_correo", { para: "ana@cliente.cl", respuesta: "no-existe" }))).toMatch(/No existe la respuesta/);
  });

  it("la mesa se pide por paso y devuelve una línea por pedido", async () => {
    const b = new DemoBackend();
    const all = txt(await runTool(b, "ver", "mesa_pedidos", { detalle: true }));
    const cobrar = txt(await runTool(b, "ver", "mesa_pedidos", { paso: "cobrar" }));
    expect((await runTool(b, "ver", "mesa_pedidos", { paso: "otro" })).isError).toBe(true);
    if (/^\d+ pedidos por cobrar/.test(cobrar)) {
      expect(cobrar).toMatch(/· debe \$/);
      expect(cobrar.length).toBeLessThan(all.length);
      expect(cobrar.split("\n").slice(1).every((l) => l.startsWith("- "))).toBe(true);
    } else expect(cobrar).toMatch(/No hay pedidos por cobrar/);
  });

  it("estado_permisos dice qué está permitido sin abrir pantallas", async () => {
    const b = new DemoBackend();
    const t = txt(await runTool(b, "ver", "estado_permisos", {}));
    expect(t).toMatch(/Nivel de acceso del agente: solo ver/);
    expect(t).toMatch(/Correo: sin configurar · enviar: no · leer la bandeja de entrada: no/);
    expect(t).toMatch(/WhatsApp: enviar los mensajes aprobados: no/);
    expect(t).toMatch(/Navegador: sitios permitidos: .*sii\.cl/);
    expect(t.length).toBeLessThan(1200);
  });

  it("pasada_del_dia junta pedidos, correo y WhatsApp en una respuesta", async () => {
    const b = new DemoBackend();
    await b.mailSave({ host: "smtp.titan.email", port: 465, security: "tls", username: "", password: "x", from_name: "Empresa", from_email: "ventas@empresa.cl", reply_to: "", bcc_self: false, agent_send: false, inbox_read: true });
    b.demoInbox = [mail(50, { from_email: "ana@cliente.cl", from_name: "Ana", subject: "Consulta", text: "¿Tienen stock del RC-5?" })];
    const t = txt(await runTool(b, "ver", "pasada_del_dia", {}));
    expect(t).toMatch(/PEDIDOS/);
    expect(t).toMatch(/CORREO\nBandeja de ventas@empresa\.cl: 1 correo/);
    expect(t).toMatch(/WHATSAPP: /);
    expect(t).toMatch(/No incluye: el banco/);
  });
});
