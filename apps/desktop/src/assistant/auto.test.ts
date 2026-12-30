// Las respuestas automáticas contra la demostración, con una IA de mentira: qué sale solo, qué espera
// a la persona y por qué, y que nada se conteste dos veces ni a quien no corresponde.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AutoReplySettings, InboxMail } from "../data";
import { DemoBackend } from "../data/demo/store";
import { runTool, type ToolResult } from "../agent/tools";
import { autoRound, chatIncoming, chatsToAnswer, chatTime, promises, rehearse, saidQty, workOut, type AutoCtx, type Incoming } from "./auto";
import { bothBrains, docsAsked, firstJson, isClosing, localBrain, readingOf, type Brain, type Draft, type Reading } from "./brain";

const NOW = Date.now();
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const MAILBOX = { host: "smtp.correo.cl", port: 465, security: "tls", username: "ventas@negocio.cl", password: "x", from_name: "Negocio", from_email: "ventas@negocio.cl", reply_to: "", bcc_self: false, agent_send: true, inbox_read: true };
const mail = (p: Partial<InboxMail>): InboxMail => ({ uid: 1, date: ago(1), from_name: "Ana Soto", from_email: "ana@clinica-ejemplo.cl", to: ["ventas@negocio.cl"], cc: [], subject: "Consulta", text: "", html: "", seen: false, attachments: [], auto: false, is_reply: false, truncated: false, message_id: `m${p.uid ?? 1}@x`, ...p });
const reading = (p: Partial<Reading>): Reading => ({ topic: "consulta", confidence: 0.9, upset: false, items: [], docs: [], docNumber: "", discount: false, credit: false, company: "", rut: "", name: "Ana", ...p });
/** Una IA que lee lo que se le diga y escribe con los datos que recibe. */
function fake(read: Partial<Reading> | ((t: string) => Partial<Reading>), write?: (a: Parameters<Brain["write"]>[0]) => Partial<Draft>, check: ((a: string) => boolean) | null = () => true): Brain & { asks: Parameters<Brain["write"]>[0][] } {
  const asks: Parameters<Brain["write"]>[0][] = [];
  return {
    name: "prueba", asks,
    read: async (m) => ({ value: reading(typeof read === "function" ? read(m.text) : read), cost: 1000, engine: "prueba" }),
    write: async (a) => { asks.push(a); return { value: { text: a.files.length ? `Hola Ana, le adjunto ${a.files.join(" y ")}. Saludos.` : `Hola Ana. ${a.facts.find((f) => /cada uno/.test(f)) ?? "Sí, atendemos de lunes a viernes."}`, missing: [], confidence: 0.9, blocked: false, ...write?.(a) }, cost: 1000, engine: "prueba" }; },
    ...(check ? { check: async (x: { answer: string }) => ({ value: { ok: check(x.answer), why: "la revisión encontró un problema" }, cost: 500, engine: "prueba" }) } : {}),
  };
}

let b: DemoBackend;
const ctx = (brain: Brain, x: Partial<AutoCtx> = {}): AutoCtx => ({ backend: b, brain, level: "completo", settings: b.auto.settings, exec: (t, a) => runTool(b, "completo", t, a), stopped: () => false, ...x });
const on = async (s: Partial<AutoReplySettings> = {}) => { b.auto.settings = { ...b.auto.settings, mail: true, mail_since: ago(48), whatsapp_since: ago(48), ...s }; };
const row = async (view = "todas") => (await b.autoReplyBoard(view, 50)).rows;

beforeAll(() => { vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; }); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(async () => {
  b = new DemoBackend();
  await b.mailSave(MAILBOX as never);
  vi.spyOn(b, "agentsOutWait").mockResolvedValue(null); // a cualquier hora, para que la prueba no dependa del reloj
  const info = (await b.assistantStatus()).providers[0]!;
  await b.assistantSave({ key: `sk-ant-${"x".repeat(60)}`, provider: info.id, model_fast: "claude-haiku-5-5", model_smart: "claude-sonnet-5-6", api_version: "2023-06-01", usd_clp: 950 } as never).catch(() => undefined);
  await b.addProduct({ name: "Registrador TK-6 PRO, rango de -40 a 85", sku: "TK6P", price_minor: 41_933, taxable: true, kind: "producto" } as never);
});

describe("qué trata un mensaje, sin IA", () => {
  it("un agradecimiento no espera respuesta; una pregunta sí", () => {
    for (const t of ["Muchas gracias!", "Ok, perfecto. Quedo atenta. Saludos", "👍", "Recibido, muchas gracias Nicolás. Un abrazo"]) expect(isClosing(t), t).toBe(true);
    for (const t of ["Gracias, ¿cuándo llega?", "Ok, entonces envíenme 20 unidades más del mismo modelo por favor", "Perfecto. Mi RUT es 76.111.111-6"]) expect(isClosing(t), t).toBe(false);
  });
  it("reconoce los documentos que pide", () => {
    expect(docsAsked("Reitero solicitud de envío de la factura 607")).toEqual(["factura"]);
    expect(docsAsked("¿Me envían la ficha técnica y un certificado de ejemplo?")).toEqual(["ficha", "certificado"]);
    expect(docsAsked("Necesito los datos bancarios para el pago")).toEqual(["datos_bancarios"]);
    expect(docsAsked("Quiero comprar con factura 3 equipos")).toEqual([]);
  });
  it("lee el JSON aunque venga con texto y descarta lo que no existe", () => {
    expect(firstJson("Claro:\n```json\n{\"tema\":\"consulta\"}\n```")).toEqual({ tema: "consulta" });
    expect(firstJson("nada")).toBeNull();
    expect(readingOf({ tema: "Cotización", confianza: 90, productos: [{ texto: "TK-6", cantidad: "3" }, { texto: "" }], documentos: ["ficha", "clave"] }, "")).toMatchObject({ topic: "cotizacion", confidence: 0.9, items: [{ text: "TK-6", qty: 3 }], docs: ["ficha"] });
    expect(readingOf(null, "hola")).toMatchObject({ topic: "otro", confidence: 0 });
  });
});

describe("correos que se contestan solos", () => {
  it("una consulta de producto sale con su precio, en la misma conversación, y no se repite", async () => {
    b.demoInbox = [mail({ uid: 5, subject: "Precio", text: "Hola, ¿qué valor tiene el TK-6 PRO?" })];
    await on();
    const br = fake({ items: [{ text: "TK-6 PRO", sku: "TK6P", qty: null }] });
    expect(await autoRound(ctx(br), { mail: true, whatsapp: false })).toMatchObject({ answered: 1, waiting: 0 });
    const r = (await row())[0]!;
    expect(r).toMatchObject({ state: "enviada", topic: "consulta", contact: "ana@clinica-ejemplo.cl", decided_by: "" });
    expect(r.answer).toContain("$49.900 con IVA");
    const m = (await b.mailLog())[0]!;
    expect(m).toMatchObject({ to_addr: "ana@clinica-ejemplo.cl", subject: "RE: Precio" });
    expect(await autoRound(ctx(br), { mail: true, whatsapp: false })).toMatchObject({ answered: 0, waiting: 0 });
  });
  it("una cotización se crea, se emite y va adjunta; la misma no se hace dos veces", async () => {
    b.demoInbox = [mail({ uid: 6, subject: "Cotización", text: "Favor cotizar 3 TK-6 PRO" }), mail({ uid: 7, subject: "Cotización de nuevo", text: "¿Me mandan la cotización de 3 TK-6 PRO?" })];
    await on();
    const before = (await b.listQuotes("")).length;
    await autoRound(ctx(fake({ topic: "cotizacion", company: "Clínica Ejemplo", items: [{ text: "TK-6 PRO", sku: "", qty: 3 }] })), { mail: true, whatsapp: false });
    const rows = await row();
    expect(rows.map((r) => r.state)).toEqual(["enviada", "enviada"]);
    const quotes = await b.listQuotes("");
    expect(quotes.length).toBe(before + 1);
    expect(quotes[0]).toMatchObject({ customer_name: "Clínica Ejemplo", status: "enviada", total_minor: 149_701 });
    expect(rows[0]!.facts).toContain("la misma que ya se le había hecho");
    expect(rows[0]!.files).toContain(quotes[0]!.number);
  });
  it("sobre el tope, con descuento, sin modelo claro o fuera de catálogo, espera con el borrador hecho", async () => {
    await on({ quote_max_units: 50 });
    const ask = (r: Partial<Reading>) => workOut(incoming("Favor cotizar 130 unidades, y aparte 2 más"), ctx(fake({ topic: "cotizacion", ...r }), { dry: true }));
    expect(await ask({ items: [{ text: "TK-6 PRO", sku: "", qty: 130 }] })).toMatchObject({ state: "espera", why: expect.stringMatching(/tope de \$1\.000\.000.*130 unidades/) });
    expect(await ask({ discount: true, items: [{ text: "TK-6 PRO", sku: "", qty: 2 }] })).toMatchObject({ state: "espera", why: expect.stringContaining("descuento"), answer: expect.stringContaining("Hola") });
    expect(await ask({ items: [{ text: "registrador para bodega", sku: "TK6P", qty: 2 }] })).toMatchObject({ state: "espera", why: expect.stringContaining("modelo exacto") });
    expect(await ask({ items: [{ text: "Refrigerador de 1355 litros", sku: "", qty: 1 }] })).toMatchObject({ state: "espera", why: expect.stringMatching(/no encuentro en tus productos/i) });
    // Sin cantidad no hay nada que cotizar todavía: se le pregunta.
    const q = await ask({ items: [{ text: "TK-6 PRO", sku: "", qty: null }] });
    expect(q.state).toBe("enviada");
    expect(q.facts.join(" ")).toContain("Falta saber cuántas unidades");
  });
  it("una factura sale solo para su dueño", async () => {
    const c = await b.addCustomer({ name: "Clínica Ejemplo", rut: "76.123.456-0", kind: "empresa", email: "ana@clinica-ejemplo.cl" });
    const doc = { ambiente: (await b.siiStatus()).ambiente, tipo: 33, tipo_nombre: "Factura", receptor: c.name, total_minor: 99_800, estado: "aceptado", track_id: null, glosa: null, created_at: "", fecha: new Date().toISOString().slice(0, 10) };
    vi.spyOn(b, "siiDocuments").mockResolvedValue([{ ...doc, id: 1, folio: 607, receptor_rut: "76123456-0" }, { ...doc, id: 2, folio: 608, receptor_rut: "77222222-2" }] as never);
    await on();
    const br = () => fake({ topic: "documento", docs: ["factura"] });
    const mine = await workOut(incoming("Reitero: envíenme la factura 607"), ctx(br()));
    expect(mine).toMatchObject({ state: "enviada", args: { facturas: ["33-607"] }, files: ["Factura N° 607 en PDF"] });
    expect(await workOut(incoming("Envíenme la factura 608"), ctx(br()))).toMatchObject({ state: "espera", why: expect.stringContaining("no es un documento vigente de Clínica Ejemplo") });
    const other = await workOut(incoming("Envíenme la factura 607", { contact: "otro@gmail.com", name: "Clínica Ejemplo" }), ctx(br()));
    expect(other).toMatchObject({ state: "espera", why: expect.stringContaining("no reconozco su correo") });
    expect(other.args.facturas).toBeUndefined();
  });
  it("la ficha técnica sale de la carpeta pública, la del modelo exacto", async () => {
    await b.addProduct({ name: "Registrador KR-51H, rango -30 a 70", sku: "KR51H", price_minor: 35_294, taxable: true, kind: "producto" } as never);
    vi.spyOn(b, "docList").mockImplementation(async (folder, sub) => ({ folder, sub: sub ?? "", more: false, entries: sub ? [{ name: "Fichas/Ficha Tecnica KR-51H.pdf", dir: false, bytes: 1, modified: "" }, { name: "Fichas/Ficha Tecnica KR-51.pdf", dir: false, bytes: 1, modified: "" }] : [{ name: "Fichas", dir: true, bytes: 0, modified: "" }, { name: "Certificado ejemplo.pdf", dir: false, bytes: 1, modified: "" }] }));
    const br = () => fake({ topic: "documento", docs: ["ficha", "certificado"], items: [{ text: "KR-51H", sku: "", qty: null }] });
    expect((await workOut(incoming("¿Me envían la ficha técnica del KR-51H y un certificado de ejemplo?"), ctx(br()))).why).toContain("no has elegido la carpeta");
    await on({ share_folder: "fichas" });
    expect(await workOut(incoming("¿Me envían la ficha técnica del KR-51H y un certificado de ejemplo?"), ctx(br()))).toMatchObject({ why: "", state: "enviada", args: { archivos: [{ carpeta: "fichas", archivo: "Fichas/Ficha Tecnica KR-51H.pdf" }, { carpeta: "fichas", archivo: "Certificado ejemplo.pdf" }] } });
  });
  it("lo de Mercado Público, un reclamo o un pago lo ve la persona; un gracias no molesta a nadie", async () => {
    b.demoInbox = [
      mail({ uid: 1, from_email: "a@hospital.cl", subject: "Despacho OC 1540-2743-AG26", text: "¿Cuándo llega?" }), mail({ uid: 2, from_email: "b@uno.cl", subject: "Reclamo", text: "Llevo dos semanas esperando" }),
      mail({ uid: 3, from_email: "c@dos.cl", subject: "Pago", text: "Adjunto el comprobante" }), mail({ uid: 4, from_email: "d@tres.cl", subject: "Re: Factura", text: "Muchas gracias!" }),
    ];
    await on();
    const br = fake((t) => (/semanas/.test(t) ? { topic: "reclamo", upset: true } : { topic: "pago" }), () => ({ text: "Hola, lo revisamos y le confirmamos." }));
    expect(await autoRound(ctx(br), { mail: true, whatsapp: false })).toMatchObject({ answered: 0, waiting: 3, skipped: 1 });
    const by = new Map((await row()).map((r) => [r.contact, r]));
    expect(by.get("a@hospital.cl")).toMatchObject({ topic: "publico", state: "espera", answer: "" });
    expect(by.get("b@uno.cl")!.why).toContain("reclamo");
    expect(by.get("c@dos.cl")).toMatchObject({ state: "espera", answer: "Hola, lo revisamos y le confirmamos." });
    expect(by.get("d@tres.cl")!.state).toBe("omitida");
  });
  it("no toca lo anterior a encenderlo, lo ya contestado ni la copia que llegó a otra casilla", async () => {
    await b.mailInboxAccountSave({ email: "contacto@negocio.cl", host: "imap", port: 993, username: "", password: "x", from_name: "" } as never);
    const twice = { from_email: "salva@taller.cl", subject: "Cotización urgente", text: "Favor cotizar 2 TK-6 PRO", date: ago(2) };
    b.demoInbox = [mail({ uid: 1, date: ago(60), text: "viejo", message_id: "v" }), mail({ uid: 2, from_email: "luis@otro.cl", subject: "Horario", text: "¿Atienden el sábado?", message_id: "h" }), mail({ uid: 3, ...twice, message_id: "s1" })];
    (b as unknown as { inboxes?: Record<string, InboxMail[]> }).inboxes = {};
    b.demoSent["ventas@negocio.cl"] = [mail({ uid: 90, date: ago(0.5), from_email: "ventas@negocio.cl", to: ["luis@otro.cl"], subject: "RE: Horario", text: "Hola Luis, no: de lunes a viernes de 9 a 16." })];
    await on({ mail_since: ago(24) });
    const inbox = b.mailInbox.bind(b);
    vi.spyOn(b, "mailInbox").mockImplementation(async (a) => (a.account === "contacto@negocio.cl" ? { account: a.account, mails: a.sent ? [] : [mail({ uid: 44, ...twice, to: ["contacto@negocio.cl"], message_id: "s2" })], exists: 1, more: false, previous_check: null } : inbox(a)));
    const r = await autoRound(ctx(fake({ topic: "cotizacion", items: [{ text: "TK-6 PRO", sku: "", qty: 2 }] })), { mail: true, whatsapp: false });
    expect(r.answered).toBe(1);
    expect((await row()).map((x) => [x.reference, x.state]).sort()).toEqual([["s1", "enviada"], ["s2", "omitida"]]);
  });
  it("lo contestado desde NÚCLEO cuenta aunque solo quede la copia en la bandeja, o salga de otra casilla", async () => {
    await b.mailInboxAccountSave({ email: "contacto@negocio.cl", host: "imap", port: 993, username: "", password: "x", from_name: "" } as never);
    b.demoInbox = [
      mail({ uid: 1, from_email: "uno@cliente-uno.cl", subject: "Precio", text: "¿Precio del TK-6 PRO?", message_id: "u1", date: ago(3) }),
      mail({ uid: 2, from_email: "ventas@negocio.cl", to: ["uno@cliente-uno.cl"], subject: "RE: Precio", text: "Hola, vale $49.900.", message_id: "c1", replies_to: ["u1"], date: ago(2) }),
      mail({ uid: 3, from_email: "dos@cliente-dos.cl", subject: "Stock", text: "¿Tienen stock del TK-6 PRO?", message_id: "d1", date: ago(3) }),
      mail({ uid: 4, from_email: "tres@cliente-tres.cl", subject: "Mi factura", text: "¿Me la envían?", message_id: "t1", date: ago(3) }),
    ];
    b.demoSent["contacto@negocio.cl"] = [mail({ uid: 9, from_email: "contacto@negocio.cl", to: ["dos@cliente-dos.cl"], subject: "RE: Stock", text: "Hola, sí tenemos.", message_id: "c2", replies_to: ["d1"], date: ago(1) })];
    b.demoSent["ventas@negocio.cl"] = [mail({ uid: 10, from_email: "ventas@negocio.cl", to: ["tres@cliente-tres.cl"], subject: "Factura N° 700", text: "Va su factura.", message_id: "c3", date: ago(1) })];
    await on();
    expect(await autoRound(ctx(fake({ items: [{ text: "TK-6 PRO", sku: "", qty: null }] })), { mail: true, whatsapp: false })).toMatchObject({ answered: 0, waiting: 1 });
    expect(await row()).toMatchObject([{ contact: "tres@cliente-tres.cl", state: "espera", why: expect.stringContaining("Factura N° 700") }]);
  });
  it("la consulta del formulario de la página se le contesta a quien la escribió", async () => {
    b.demoInbox = [mail({ uid: 8, from_name: "Negocio", from_email: "ventas@negocio.cl", subject: "Consulta web", text: "Nombre: Paula Inventada\nCorreo: paula@inventada-uno.cl\nProducto: TK-6 PRO\nMensaje:\n¿Tienen stock?" })];
    await on();
    await autoRound(ctx(fake({ items: [{ text: "TK-6 PRO", sku: "", qty: null }] })), { mail: true, whatsapp: false });
    expect((await row())[0]).toMatchObject({ state: "enviada", contact: "paula@inventada-uno.cl" });
    expect((await b.mailLog())[0]).toMatchObject({ to_addr: "paula@inventada-uno.cl", subject: "Su consulta por TK-6 PRO" });
  });
});

const incoming = (text: string, x: Partial<Incoming> = {}): Incoming => ({ channel: "correo", reference: "r", account: "ventas@negocio.cl", contact: "ana@clinica-ejemplo.cl", phone: "", name: "Ana", subject: "", text, at: ago(1), attachments: [], thread: [], to: { para: "ana@clinica-ejemplo.cl", asunto: "RE: x", desde: "ventas@negocio.cl" }, ...x });

describe("lo que frena una respuesta", () => {
  const consult = { items: [{ text: "TK-6 PRO", sku: "", qty: null }] };
  it("un precio que no salió de NÚCLEO se corrige o espera", async () => {
    let n = 0;
    const fixes = fake(consult, () => ({ text: (n += 1) === 1 ? "Vale $39.990." : "Vale $49.900 con IVA incluido." }));
    expect(await workOut(incoming("¿Precio?"), ctx(fixes))).toMatchObject({ state: "enviada", answer: "Vale $49.900 con IVA incluido." });
    expect(fixes.asks[1]!.fix).toContain("$39.990");
    expect(await workOut(incoming("¿Precio?"), ctx(fake(consult, () => ({ text: "Vale $39.990." }))))).toMatchObject({ state: "espera", why: expect.stringContaining("$39.990") });
  });
  it("con el stock en negativo no dice que hay ni que no hay: espera a la persona", async () => {
    const list = await b.searchProducts("");
    vi.spyOn(b, "searchProducts").mockResolvedValue(list.map((p) => (/TK-6/.test(p.name) ? { ...p, on_hand_milli: -16_000 } : p)));
    const o = await workOut(incoming("¿Tienen TK-6 PRO?"), ctx(fake(consult)));
    expect(o).toMatchObject({ state: "espera", why: expect.stringContaining("en negativo en NÚCLEO") });
    expect(o.facts.join("\n")).toContain("disponibilidad por confirmar");
  });
  it("lo que no sabe, la segunda lectura en contra o poca seguridad la dejan esperando", async () => {
    expect((await workOut(incoming("¿Cuánto dura la batería?"), ctx(fake(consult, () => ({ missing: ["duración de la batería"] }))))).why).toContain("duración de la batería");
    expect((await workOut(incoming("¿Precio?"), ctx(fake(consult, undefined, () => false)))).why).toContain("La revisión encontró un problema");
    expect((await workOut(incoming("¿Precio?"), ctx(fake({ ...consult, confidence: 0.4 })))).why).toContain("No estoy seguro de qué pide");
    // Sin segunda lectura (solo la IA local) se exige más seguridad.
    expect((await workOut(incoming("¿Precio?"), ctx(fake(consult, () => ({ confidence: 0.7 }), null)))).state).toBe("espera");
  });
  it("no promete adjuntos, descuentos ni reservas que no existen", () => {
    const g = { files: [], facts: [], approved: [] };
    expect(promises("Le adjunto la ficha", g, { topic: "consulta" })).toHaveLength(1);
    expect(promises("Le hacemos un 5 % de descuento y se lo reservamos; queda reservado", g, { topic: "consulta" })).toHaveLength(2);
    expect(promises("Sí, tenemos stock.", g, { topic: "consulta" })).toEqual([]);
    expect(promises("Sí, tenemos stock.", { ...g, files: ["COT-1.pdf"] }, { topic: "cotizacion" })[0]).toContain("no menciona");
  });
  it("con el tope de la persona o el tema detenido, la compuerta no la deja salir", async () => {
    await on({ per_contact_day: 1 });
    b.demoInbox = [mail({ uid: 1, subject: "Uno", text: "¿Precio del TK-6 PRO?" }), mail({ uid: 2, subject: "Dos", text: "¿Y tienen stock del TK-6 PRO?" })];
    expect(await autoRound(ctx(fake(consult)), { mail: true, whatsapp: false })).toMatchObject({ answered: 1, waiting: 1 });
    expect((await row("espera"))[0]!.why).toContain("sigue tú la conversación");
  });
  it("si alguien lo contestó mientras se redactaba, no se le escribe otra vez", async () => {
    await on();
    b.demoInbox = [mail({ uid: 1, subject: "Precio", text: "¿Precio del TK-6 PRO?" })];
    const br = fake(consult, () => { b.demoSent["ventas@negocio.cl"] = [mail({ uid: 91, date: new Date().toISOString(), from_email: "ventas@negocio.cl", to: ["ana@clinica-ejemplo.cl"], subject: "RE: Precio", text: "Hola Ana, le escribo yo." })]; return {}; });
    expect(await autoRound(ctx(br), { mail: true, whatsapp: false })).toMatchObject({ answered: 0, skipped: 1 });
  });
});

describe("la persona corrige y el programa aprende", () => {
  it("dos equivocaciones detienen el tema hasta que ella lo reactiva", async () => {
    await on({ per_contact_day: 9 });
    b.demoInbox = [1, 2, 3].map((i) => mail({ uid: i, subject: `P${i}`, text: `¿Precio del TK-6 PRO? (${i})` }));
    const br = fake({ items: [{ text: "TK-6 PRO", sku: "", qty: null }] });
    await autoRound(ctx(br), { mail: true, whatsapp: false }, 2);
    for (const r of await row("enviadas")) await b.autoReplyJudge(r.uid, false, "Hola Ana, el TK-6 PRO vale $49.900 con IVA y lo despachamos hoy.");
    expect((await b.autoReplyBoard("todas", 1)).topics.find((t) => t.id === "consulta")).toMatchObject({ paused: true, bad: 2 });
    expect((await b.replyExamplesFind("precio del registrador TK-6", "", "correo", 3))[0]!.answer).toContain("lo despachamos hoy");
    await autoRound(ctx(br), { mail: true, whatsapp: false });
    expect((await row("espera"))[0]!.why).toContain("dejó de salir solo");
    await b.autoReplySettingsSave({ ...b.auto.settings, resumed: { consulta: "ahora" } });
    expect((await b.autoReplyBoard("todas", 1)).topics.find((t) => t.id === "consulta")!.paused).toBe(false);
  });
  it("lo aprobado por la persona se usa; lo que guardó el agente no, hasta que lo apruebe", async () => {
    await b.librarySave({ kind: "respuesta", name: "horario-retiro", about: "Horario de retiro", body: { texto: "Se retira de lunes a viernes de 9:00 a 16:00." }, updated_at: "", updated_by: "" });
    await b.agentCallBegin("guardar_respuesta", {});
    await b.librarySave({ kind: "respuesta", name: "cuenta-nueva", about: "Cuenta para pagar", body: { texto: "Transfiera a la cuenta 999." }, updated_at: "", updated_by: "" });
    await b.agentCallEnd(1, true, "");
    const br = fake({});
    await workOut(incoming("¿En qué horario retiro?"), ctx(br));
    expect(br.asks[0]!.approved).toEqual(["Horario de retiro: Se retira de lunes a viernes de 9:00 a 16:00."]);
    await b.libraryApproveReply("cuenta-nueva", true);
    await workOut(incoming("¿Cuenta?"), ctx(br));
    expect(br.asks[1]!.approved).toHaveLength(2);
  });
  it("el ensayo muestra lo que respondería junto a lo que se respondió, sin enviar ni crear nada", async () => {
    b.demoInbox = [mail({ uid: 1, date: ago(30), subject: "Cotización", text: "Cotizar 2 TK-6 PRO" })];
    b.demoSent["ventas@negocio.cl"] = [mail({ uid: 90, date: ago(28), from_email: "ventas@negocio.cl", to: ["ana@clinica-ejemplo.cl"], subject: "RE: Cotización", text: "Hola Ana, va la cotización por 2 equipos." })];
    const quotes = (await b.listQuotes("")).length;
    const seen: string[] = [];
    expect(await rehearse(ctx(fake({ topic: "cotizacion", items: [{ text: "TK-6 PRO", sku: "", qty: 2 }] })), 5, (r) => seen.push(`${r.real} | ${r.out.state} | ${r.out.answer}`))).toBe(1);
    expect(seen[0]).toMatch(/^Hola Ana, va la cotización por 2 equipos\. \| enviada \| Hola Ana, le adjunto la cotización en PDF/);
    expect((await b.listQuotes("")).length).toBe(quotes);
    expect(await row()).toEqual([]);
  });
});

describe("WhatsApp", () => {
  const now = new Date(2026, 11, 30, 11, 30, 20);
  it("toma los chats sin leer, desde que se encendió y cuando dejaron de escribir", () => {
    expect(chatTime("9:55 a. m.", now)!.getHours()).toBe(9);
    expect(chatTime("1:05 p.m.", now)!.getHours()).toBe(13);
    expect(chatTime("Ayer", now)!.getDate()).toBe(29);
    expect(chatTime("lunes", now)!.getDate()).toBe(28);
    const c = (name: string, time: string, unread = 1) => ({ name, time, preview: "", unread });
    expect(chatsToAnswer([c("A", "11:20"), c("B", "11:30"), c("C", "10:00", 0), c("D", "Ayer"), c("E", "9:00")], new Date(2026, 11, 30, 10, 0).toISOString(), now).map((x) => x.name)).toEqual(["A"]);
  });
  it("junta todo lo que escribió desde la última respuesta", () => {
    const m = (who: "nosotros" | "cliente" | "sin confirmar", text: string) => ({ who, text, time: "10:00", day: "Hoy" });
    const i = chatIncoming("+56 9 1111 2222", [m("cliente", "Hola"), m("nosotros", "Hola, sí dime"), m("cliente", "¿Tienen el TK-6 PRO?"), m("cliente", "Necesito 2")], "2026-12-30")!;
    expect(i).toMatchObject({ text: "¿Tienen el TK-6 PRO?\nNecesito 2", phone: "56911112222", name: "" });
    expect(i.thread).toHaveLength(2);
    expect(chatIncoming("Ana", [m("cliente", "Hola"), m("nosotros", "Hola")], "2026-12-30")).toBeNull();
    expect(chatIncoming("Ana", [m("cliente", "0:14")], "2026-12-30")!.unclear).toContain("audio");
    expect(chatIncoming("Ana", [m("sin confirmar", "ok")], "2026-12-30")!.unclear).toBeTruthy();
  });
  it("contesta, y si siguió escribiendo mientras tanto le contesta todo junto", async () => {
    await on({ mail: false, whatsapp: true });
    const at = new Date(Date.now() - 5 * 60_000);
    const hhmm = `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
    const talk = [{ who: "cliente", text: "¿Precio del TK-6 PRO?", time: hhmm, day: "Hoy" }];
    let reads = 0; let more = false; const sent: Record<string, unknown>[] = [];
    const exec = async (t: string, a: Record<string, unknown>): Promise<ToolResult> => {
      const ok = (data?: unknown): ToolResult => ({ content: [{ type: "text", text: "ok" }], data });
      if (t === "whatsapp_chats") return ok([{ name: "+56 9 1111 2222", time: hhmm, preview: "", unread: 1 }]);
      if (t === "whatsapp_leer") { reads += 1; return ok({ name: "+56 9 1111 2222", messages: more && reads >= 2 ? [...talk, { who: "cliente", text: "¿y despachan?", time: hhmm, day: "Hoy" }] : talk }); }
      if (t === "whatsapp_enviar") { sent.push(a); return ok(); }
      return runTool(b, "completo", t, a);
    };
    const br = fake({ items: [{ text: "TK-6 PRO", sku: "", qty: null }] });
    more = true;
    expect(await autoRound(ctx(br, { exec }), { mail: false, whatsapp: true })).toMatchObject({ answered: 1, waiting: 0 });
    expect((await row()).map((r) => [r.state, r.question])).toEqual([["enviada", "¿Precio del TK-6 PRO?\n¿y despachan?"], ["omitida", "¿Precio del TK-6 PRO?"]]);
    b.auto.rows = []; sent.length = 0; more = false; reads = 0;
    expect(await autoRound(ctx(br, { exec }), { mail: false, whatsapp: true })).toMatchObject({ answered: 1 });
    expect(sent).toEqual([{ chat: "+56 9 1111 2222", texto: expect.stringContaining("$49.900") }]);
  });
});

describe("con la IA de NÚCLEO primero", () => {
  it("usa la local y, si no responde o no queda segura, el modelo del asistente", async () => {
    const calls: string[] = [];
    let conf = 0.95;
    const local = localBrain(async (a) => { calls.push(a.que); return { off: false, fail: null, notes: [], result: a.que === "clasificar" ? { categoria: "consulta_producto", confianza: 0.9 } : a.que === "extraer" ? { lineas: [{ descripcion: "TK-6 PRO", cantidad: 1, sku: "TK6P" }] } : { texto: "Vale $49.900 con IVA incluido.", confianza: conf, falta: [] } }; });
    const br = bothBrains(local, fake({}, () => ({ text: "Vale $49.900 con IVA." })));
    expect(await workOut(incoming("¿Precio del TK-6 PRO?"), ctx(br))).toMatchObject({ state: "enviada", engine: "IA de NÚCLEO", answer: "Vale $49.900 con IVA incluido." });
    expect(calls).toEqual(["clasificar", "extraer", "borrador"]);
    conf = 0.3;
    expect(await workOut(incoming("¿Precio del TK-6 PRO?"), ctx(br))).toMatchObject({ engine: "prueba", answer: "Vale $49.900 con IVA." });
    const down = bothBrains(localBrain(async () => ({ off: false, fail: { kind: "red", message: "sin conexión" }, result: null, notes: [] })), fake({ items: [{ text: "TK-6 PRO", sku: "", qty: null }] }));
    expect((await workOut(incoming("¿Precio?"), ctx(down))).engine).toBe("prueba");
  });
});

describe("la cantidad", () => {
  it("vale solo si el mensaje la dice, con número o con palabra", () => {
    expect(saidQty(20, "Necesito 20 RC-51H")).toBe(20);
    expect(saidQty(1200, "serían 1.200 unidades")).toBe(1200);
    expect(saidQty(3, "quiero tres sensores")).toBe(3);
    expect(saidQty(12, "una docena, por favor")).toBe(12);
    expect(saidQty(51, "cotizar el RC-51 y RC51H")).toBeNull();
    expect(saidQty(10, "necesito varios")).toBeNull();
    expect(saidQty(1, "me cotiza el TK-6")).toBe(1);
  });
});
