// El asistente de punta a punta contra la demostración, con un modelo de mentira: lo que conversa se
// guarda y se retoma, aprende de lo que la persona explica, y la pasada deja propuestas que ella
// ejecuta con sus botones o pidiéndolas por su número.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoBackend } from "../data/demo/store";
import type { AssistantBlock, AssistantReply, AssistantRequest } from "../data";
import { assistantState, bindAssistant, newChat, openChat, resolveNote, resolveProposal, sendToAssistant, startPass, undoLearned, type ChatItem } from "./store";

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
