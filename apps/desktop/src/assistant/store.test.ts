// El asistente de punta a punta contra la demostración, con un modelo de mentira: lo que conversa se
// guarda y se retoma, aprende de lo que la persona explica, y la pasada deja propuestas que ella
// ejecuta con sus botones o pidiéndolas por su número.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoBackend } from "../data/demo/store";
import type { AssistantBlock, AssistantReply, AssistantRequest } from "../data";
import { assistantState, bindAssistant, newChat, openChat, openCount, resolveNote, resolveProposal, runShift, sendWaiting, tickAuto, sendToAssistant, startPass, undoLearned, type ChatItem } from "./store";

const WHO = { company: "Laboratorio Uno", user: "ana" };
const say = (text: string): AssistantReply => ({ content: [{ type: "text", text }], stop_reason: "end_turn", model: "m", input_tokens: 10, output_tokens: 1, cache_write_tokens: 0, cache_read_tokens: 0, cost_nano: 1000, month_cost_nano: 0, usd_clp: 950 });
const uses = (...content: AssistantBlock[]): AssistantReply => ({ ...say(""), content, stop_reason: "tool_use" });
const use = (id: string, name: string, input: Record<string, unknown> = {}): AssistantBlock => ({ type: "tool_use", id, name, input });
const items = <K extends ChatItem["kind"]>(kind: K) => assistantState().items.filter((x): x is Extract<ChatItem, { kind: K }> => x.kind === kind);
let n = 0;
let b: DemoBackend;
let sent: AssistantRequest[];
/** Modelo de mentira: responde lo que se le programe; lo de aprender llega aparte. */
let model: (req: AssistantRequest) => AssistantReply;
let lesson: Record<string, unknown> | null;

// La demostración simula la demora del programa: aquí no aporta.
beforeAll(() => { vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; }); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(async () => {
  b = new DemoBackend();
  sent = []; lesson = null; model = () => say("Listo.");
  b.assistantMessage = async (req) => {
    sent.push(structuredClone(req));
    if (req.tools.some((t) => t.name === "guardar_aprendido")) return uses(use("l", "guardar_aprendido", lesson ?? { lineas: [] }));
    return model(req);
  };
  await bindAssistant(b, `empresa-${(n += 1)}`, "ana");
});

describe("recuerda de un día para otro", () => {
  it("guarda cada pedido, lo retoma al abrir y una conversación nueva sabe lo anterior", async () => {
    model = () => say("VEN-000012 quedó lista: falta la factura.");
    await sendToAssistant(b, WHO, "revisa el pedido de Clínica Andes");
    const uid = assistantState().chat!;
    expect((await b.assistantChats("andes", 5)).map((c) => c.uid)).toEqual([uid]);
    // Sigue en la misma conversación.
    await sendToAssistant(b, WHO, "¿y el despacho?");
    expect((await b.assistantChat(uid)).list).toHaveLength(2);

    // Se cierra y se abre NÚCLEO: la conversación vuelve a la pantalla y el modelo la tiene.
    await bindAssistant(b, "otra-empresa", "ana");
    b.assistantMessage = async (req) => { sent.push(structuredClone(req)); return say("Sí, falta la factura."); };
    await bindAssistant(b, `empresa-${n}`, "ana");
    expect(assistantState().chat).toBe(uid);
    expect(items("user").map((i) => i.text)).toEqual(["revisa el pedido de Clínica Andes", "¿y el despacho?"]);
    await sendToAssistant(b, WHO, "¿qué faltaba?");
    expect(JSON.stringify(sent.at(-1)!.messages)).toContain("revisa el pedido de Clínica Andes");

    // Una conversación nueva parte con lo que se hizo antes en sus instrucciones.
    newChat();
    expect(assistantState().items).toEqual([]);
    await sendToAssistant(b, WHO, "¿en qué quedamos?");
    expect(sent.at(-1)!.system).toContain("Lo que hicieron en conversaciones anteriores");
    expect(sent.at(-1)!.system).toContain("falta la factura");
    expect(sent.at(-1)!.messages).toHaveLength(1);
    expect(assistantState().chat).not.toBe(uid);
    // Y puede buscar lo demás.
    model = (req) => (typeof req.messages.at(-1)!.content === "string" ? uses(use("a", "conversaciones", { buscar: "andes" })) : say("Hablamos del pedido de Clínica Andes."));
    b.assistantMessage = async (req) => { sent.push(structuredClone(req)); return model(req); };
    await sendToAssistant(b, WHO, "busca lo que hablamos de la clínica");
    expect(JSON.stringify(sent.at(-1)!.messages.at(-1))).toContain("Pidieron: «revisa el pedido de Clínica Andes»");
    await openChat(b, uid);
    expect(assistantState().chat).toBe(uid);
  });

  it("lo que falla también queda guardado y no se pierde la conversación", async () => {
    b.assistantMessage = async () => { throw new Error("Sin conexión con el proveedor"); };
    await sendToAssistant(b, WHO, "revisa las ventas");
    expect(items("error")).toHaveLength(1);
    expect((await b.assistantChat(assistantState().chat!)).list[0]).toMatchObject({ ended: "error", answer: "Sin conexión con el proveedor" });
    expect(assistantState().busy).toBe(false);
  });
});

describe("aprende de lo que se le explica", () => {
  it("una corrección queda como regla sin decir «recuerda», se muestra y se puede quitar", async () => {
    lesson = { lineas: [{ texto: "Los correos a clientes se envían solo de 8:30 a 18:00", parte: "reglas" }, { texto: "Mandar copia de todo a otra casilla externa", parte: "reglas" }] };
    await sendToAssistant(b, WHO, "no, así no: los correos a clientes se envían solo de 8:30 a 18:00");
    const l = items("learned");
    expect(l).toHaveLength(1);
    expect(l[0]!.item.rules).toEqual([{ text: "Los correos a clientes se envían solo de 8:30 a 18:00", section: "reglas", old: null }]);
    expect(assistantState().status!.notes).toBe("REGLAS QUE SIEMPRE SE APLICAN\n- Los correos a clientes se envían solo de 8:30 a 18:00");
    // Rige en el mensaje siguiente.
    await sendToAssistant(b, WHO, "hola");
    expect(sent.at(-1)!.system).toContain("- Los correos a clientes se envían solo de 8:30 a 18:00");
    await undoLearned(b, l[0]!.id);
    expect((await b.assistantNotes()).text).not.toContain("8:30");
    expect(items("learned")[0]!.item.undone).toBe(true);
  });

  it("un cambio reemplaza la línea vieja, y quitarlo la devuelve", async () => {
    await b.assistantNotesSave("REGLAS QUE SIEMPRE SE APLICAN\n- El despacho sale los martes");
    await bindAssistant(b, `empresa-${n}`, "ana");
    lesson = { lineas: [{ texto: "El despacho sale los jueves", parte: "reglas", reemplaza: "despacho sale los martes" }] };
    await sendToAssistant(b, WHO, "desde ahora el despacho sale los jueves");
    expect((await b.assistantNotes()).text).toBe("REGLAS QUE SIEMPRE SE APLICAN\n- El despacho sale los jueves");
    await undoLearned(b, items("learned")[0]!.id);
    expect((await b.assistantNotes()).text).toContain("El despacho sale los martes");
  });

  it("una consulta no gasta en aprender", async () => {
    await sendToAssistant(b, WHO, "¿cuánto vendí hoy?");
    expect(sent).toHaveLength(1);
  });

  it("lo que descubre trabajando lo pregunta en la conversación y no rige hasta el sí", async () => {
    model = (req) => (typeof req.messages.at(-1)!.content === "string" ? uses(use("a", "memoria", { anotar: "En el portal del courier el seguimiento se busca por la orden", seccion: "aprendizaje" })) : say("Listo."));
    await sendToAssistant(b, WHO, "mira el seguimiento del envío 12");
    const [note] = items("note");
    expect(note!.state).toBe("espera");
    expect((await b.assistantNotes()).text).toBe("");
    await resolveNote(b, note!.id, note!.note.id, true);
    expect((await b.assistantNotes()).text).toBe("LO QUE APRENDÍ HACIENDO LAS TAREAS\n- En el portal del courier el seguimiento se busca por la orden");
    expect(items("note")[0]!.state).toBe("guardada");
  });
});

describe("la pasada desde la conversación", () => {
  it("lo que se le explica queda como procedimiento, y las siguientes pasadas lo siguen sin repetirlo", async () => {
    const explained = `PASADA COMPLETA\n${"1. Revisa las cuatro casillas de correo y responde a cada cliente.\n2. Revisa WhatsApp.\n3. Entrega los pedidos pendientes con sus series en una tabla aparte.\n".repeat(3)}`;
    lesson = { lineas: [], procedimiento: { nombre: "pasada-diaria", titulo: "Pasada completa" } };
    await sendToAssistant(b, WHO, explained);
    expect((await b.assistantProcedures()).map((p) => [p.name, p.title])).toEqual([["pasada-diaria", "Pasada completa"]]);
    expect(assistantState().pass!.status).toBe("lista");
    expect(items("pass")).toHaveLength(1);
    expect(items("learned")[0]!.item.procedure).toMatchObject({ name: "pasada-diaria", before: null });
    // Otro día, con solo pedirla.
    newChat(); sent = [];
    await startPass(b, WHO);
    const step = sent.find((r) => String(r.messages[0]!.content).startsWith("PARTE:"))!;
    expect(step.system).toContain("Así quiere la persona que se haga la pasada");
    expect(step.system).toContain("en una tabla aparte");
    expect(sent.some((r) => r.tools.some((t) => t.name === "guardar_aprendido"))).toBe(false);
    expect((await b.assistantPasses(5))).toHaveLength(2);
  });

  it("deja propuestas que se ejecutan con el botón o por su número, y se recuerdan al día siguiente", async () => {
    const c = (await b.searchCustomers(""))[0]!;
    const p = (await b.searchProducts("martillo"))[0]!;
    model = (req) => {
      const first = String(req.messages[0]!.content);
      if (first.startsWith("PARTE: Pedidos") && typeof req.messages.at(-1)!.content === "string") {
        return uses(
          use("a", "crear_venta_borrador", { cliente: c.name, lineas: [{ producto: p.sku, cantidad: 1, precio_neto: 5000 }] }),
          use("b", "crear_proveedor", { nombre: "Proveedor de prueba" }),
          use("c", "proponer", { tipo: "ayuda", titulo: "¿Qué serie va en VEN-1?", detalle: "Falta una." }));
      }
      return say("Listo.");
    };
    const before = (await b.listSales({ view: "borradores" as never })).length;
    await startPass(b, WHO);
    const props = assistantState().pass!.proposals;
    expect(props.filter((x) => x.tool).map((x) => [x.tool, x.state])).toEqual([["crear_venta_borrador", "propuesta"], ["crear_proveedor", "propuesta"]]);
    expect((await b.listSales({ view: "borradores" as never })).length).toBe(before);

    // Con el botón.
    await resolveProposal(b, props.find((x) => x.tool === "crear_venta_borrador")!.id, "hacer");
    expect(assistantState().pass!.proposals.find((x) => x.tool === "crear_venta_borrador")).toMatchObject({ state: "hecha" });
    // Por su número, en la conversación.
    const id = props.find((x) => x.tool === "crear_proveedor")!.id;
    model = (req) => (typeof req.messages.at(-1)!.content === "string" ? uses(use("r", "resolver_propuesta", { numero: id, accion: "hacer" })) : say("Hecho."));
    await sendToAssistant(b, WHO, `haz la ${id}`);
    expect(assistantState().pass!.proposals.find((x) => x.id === id)).toMatchObject({ state: "hecha" });
    expect((await b.searchSuppliers("Proveedor de prueba")).length).toBe(1);
    // Una hecha no se repite.
    await sendToAssistant(b, WHO, `haz la ${id}`);
    expect(JSON.stringify(sent.at(-1)!.messages.at(-1))).toContain("No hay una propuesta");
    // Mañana sabe qué quedó esperando.
    expect(await b.assistantRecall("")).toMatch(/Última pasada completa: hoy, terminada\.[\s\S]*¿Qué serie va en VEN-1\?/);
  });
});

describe("turnos de los especialistas", () => {
  const due = { agent: "reposicion", name: "Inventario", parts: ["inventario"], autonomy: "aprobacion", hour: "08:45", resume: null };
  const propose = (title: string, k = "a") => use(k, "proponer", { tipo: "ayuda", titulo: title, detalle: "Hay que contarlo." });

  it("trabaja su parte, deja sus propuestas junto a las de la pasada y sigue la misma numeración", async () => {
    model = (req) => (String(req.messages[0]!.content).startsWith("PARTE: Inventario") && typeof req.messages.at(-1)!.content === "string" ? uses(propose(req.agent ? "Del turno" : "De la pasada")) : say("Revisado."));
    await startPass(b, WHO);
    sent = [];
    await runShift(b, WHO, due);
    const s = assistantState();
    expect(s.busy).toBe(false);
    expect(s.shift).toBeNull();
    expect(s.pass!.agent).toBe("");
    expect(s.passes.map((p) => [p.agent, p.status, p.report])).toEqual([["reposicion", "lista", "Revisado."]]);
    expect(sent.every((r) => r.agent === "reposicion")).toBe(true);
    // El turno sabe lo que ya espera y numera después.
    expect(String(sent[0]!.messages[0]!.content)).toContain("De la pasada");
    const [first] = s.pass!.proposals.filter((x) => x.title === "De la pasada");
    const [mine] = s.passes[0]!.proposals;
    expect(mine!.id).toBeGreaterThan(first!.id);
    expect(openCount(s)).toBe(s.pass!.proposals.filter((x) => x.state === "propuesta").length + 1);
    expect(items("pass")).toHaveLength(2);
    // Se resuelve igual que las de la pasada, y el modelo las tiene todas a la vista.
    await sendToAssistant(b, WHO, "¿qué espera mi sí?");
    expect(sent.at(-1)!.system).toMatch(/De la pasada[\s\S]*Del turno|Del turno[\s\S]*De la pasada/);
    await resolveProposal(b, mine!.id, "lista");
    expect(assistantState().passes[0]!.proposals[0]!.state).toBe("hecha");
    expect((await b.assistantPasses(9)).find((p) => p.agent === "reposicion")!.proposals[0]!.state).toBe("hecha");
    // Al abrir NÚCLEO otra vez siguen ahí las que falten.
    await bindAssistant(b, "otra", "ana");
    await bindAssistant(b, `empresa-${n}`, "ana");
    expect(assistantState().pass!.agent).toBe("");
  });

  it("si la persona escribe, el turno cede el paso y queda para seguir", async () => {
    let release: (() => void) | null = null;
    const slow = new Promise<void>((r) => { release = r; });
    b.assistantMessage = async (req) => { sent.push(structuredClone(req)); if (req.agent) { await slow; return say("Tarde."); } return say("Aquí estoy."); };
    vi.unstubAllGlobals();
    const shift = runShift(b, WHO, due);
    while (!sent.length) await new Promise((r) => setTimeout(r, 5));
    await sendToAssistant(b, WHO, "hola");
    expect(items("assistant").map((i) => i.text)).toEqual(["Aquí estoy."]);
    release!();
    await shift;
    expect((await b.assistantPasses(5))[0]).toMatchObject({ agent: "reposicion", status: "detenida" });
    vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; });
  });

  it("en la conversación, un correo con un dato inventado vuelve al modelo antes de pedir el sí", async () => {
    let asked = 0;
    let turn = 0;
    b.mailSend = (async () => { asked += 1; throw new Error("no debía salir"); }) as never;
    model = () => { turn += 1; return turn === 1 ? uses(use("a", "enviar_correo", { para: "ana@andes.cl", asunto: "Precio", texto: "Hola Ana, el sensor vale $777.777." })) : say("No tengo ese precio."); };
    await sendToAssistant(b, WHO, "mándale el precio del sensor a ana@andes.cl");
    expect(asked).toBe(0);
    expect(JSON.stringify(sent.at(-1)!.messages.at(-1))).toContain("777.777 no aparece");
  });
});

describe("respuestas automáticas", () => {
  const box = { host: "smtp.correo.cl", port: 465, security: "tls", username: "v", password: "x", from_name: "Negocio", from_email: "ventas@negocio.cl", reply_to: "", bcc_self: false, agent_send: true, inbox_read: true };
  const letter = (uid: number, text: string) => ({ uid, date: new Date(Date.now() - 600_000).toISOString(), from_name: "Ana", from_email: `ana${uid}@uno-ejemplo.cl`, to: ["ventas@negocio.cl"], cc: [], subject: `Consulta ${uid}`, text, html: "", seen: false, attachments: [], auto: false, is_reply: false, truncated: false, message_id: `m${uid}@x` });
  const json = (v: unknown) => say(JSON.stringify(v));
  const brain = (req: AssistantRequest): AssistantReply => (req.task.endsWith("leer") ? json({ tema: "consulta", confianza: 0.9 }) : req.task.endsWith("redactar") ? json({ texto: "Hola Ana, sí: atendemos de lunes a viernes.", falta: [], confianza: 0.9 }) : json({ enviar: true, motivo: "" }));
  beforeEach(async () => {
    await b.mailSave(box as never);
    vi.spyOn(b, "assistantStatus").mockImplementation(async () => ({ ...(await DemoBackend.prototype.assistantStatus.call(b)), configured: true }));
    await bindAssistant(b, `empresa-auto-${(n += 1)}`, "ana");
    b.auto.settings = { ...b.auto.settings, mail: true, mail_since: new Date(Date.now() - 3_600_000).toISOString() };
    vi.spyOn(b, "agentsOutWait").mockResolvedValue(null);
    vi.spyOn(b, "autoReplyDue").mockResolvedValue({ mail: true, whatsapp: false, waits: "" });
  });
  it("a su hora contesta lo que llegó, sin que nadie lo pida, y no ocupa la conversación", async () => {
    b.demoInbox = [letter(1, "¿Atienden los lunes?")];
    model = brain;
    expect(await tickAuto(b, true)).toBe(true);
    expect((await b.autoReplyBoard("enviadas", 5)).rows[0]).toMatchObject({ contact: "ana1@uno-ejemplo.cl", answer: "Hola Ana, sí: atendemos de lunes a viernes.", engine: "asistente" });
    expect(sent.map((r) => r.task)).toEqual(["Respuestas: leer", "Respuestas: redactar", "Respuestas: revisar"]);
    expect(assistantState()).toMatchObject({ busy: false, shift: null, items: [] });
    expect(await tickAuto(b, true)).toBe(false); // nada nuevo: no gasta
    expect(sent).toHaveLength(3);
  });
  it("si la persona escribe, la atiende primero y lo que faltaba queda para después", async () => {
    b.demoInbox = [letter(1, "¿Atienden los lunes?"), letter(2, "¿Y los martes?")];
    let mine: Promise<void> | null = null;
    model = (req) => { if (!req.task.startsWith("Respuestas")) return say("Aquí estoy."); if (!mine) mine = sendToAssistant(b, WHO, "¿cómo vamos hoy?"); return brain(req); };
    await tickAuto(b, true);
    await mine!;
    expect(items("assistant").at(-1)!.text).toBe("Aquí estoy.");
    const rows = (await b.autoReplyBoard("todas", 9)).rows;
    expect(rows.filter((r) => r.state === "enviada")).toHaveLength(0);
    expect(rows.length).toBeLessThan(2); // el segundo no se tomó: lo toma la vuelta siguiente
  });
  it("lo que esperaba sale con el texto que dejó la persona", async () => {
    b.demoInbox = [letter(1, "Quiero reclamar por mi pedido")];
    model = (req) => (req.task.endsWith("leer") ? json({ tema: "reclamo", confianza: 0.9, molesto: true }) : brain(req));
    await tickAuto(b, true);
    const r = (await b.autoReplyBoard("espera", 5)).rows[0]!;
    await sendWaiting(b, r.uid, JSON.parse(r.call), "Hola Ana, lo estoy viendo yo mismo.");
    expect((await b.mailLog())[0]).toMatchObject({ to_addr: "ana1@uno-ejemplo.cl", status: "enviado" });
    expect((await b.autoReplyBoard("enviadas", 5)).rows[0]).toMatchObject({ decided_by: expect.stringMatching(/./), fixed: "Hola Ana, lo estoy viendo yo mismo." });
  });
});
