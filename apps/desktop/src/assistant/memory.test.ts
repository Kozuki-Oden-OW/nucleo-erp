import { describe, expect, it } from "vitest";
import type { AssistantReply } from "../data";
import { wantsPass, wantsResume } from "./groups";
import { grounded, joinMemory, learnRequest, procedureText, readLearned, splitMemory, taught, teaches } from "./memory";
import { recipeBook, RECIPES } from "./recipes";
import { systemPrompt } from "./prompt";

const learned = (input: unknown): Pick<AssistantReply, "content"> => ({ content: [{ type: "tool_use", id: "x", name: "guardar_aprendido", input: input as Record<string, unknown> }] });

describe("aprender de la persona", () => {
  it("reconoce cuándo explica o corrige, aunque no diga «recuerda»", () => {
    for (const t of [
      "No, así no: los correos se envían solo de 8:30 a 18:00.",
      "ya te dije que las ventas Full las factura Mercado Libre",
      "cuando llegue una orden de compra, primero revisa el stock y después me avisas",
      "nunca debes mezclar mis ventas con las de Mercado Público",
      "desde ahora el despacho va sin cupón",
      "x".repeat(600),
    ]) expect(teaches(t), t).toBe(true);
    for (const t of ["¿cuánto vendí hoy?", "haz el envío 51", "revisa los correos", "dame la factura de Clínica Andes", "ok"]) expect(teaches(t), t).toBe(false);
  });

  it("lo que se anota tiene que estar en sus palabras, con sus mismas cifras", () => {
    const said = "no, los correos a clientes se envían solo en horario hábil, de 8:30 a 18:00";
    expect(grounded("Los correos a clientes se envían solo de 8:30 a 18:00", said)).toBe(true);
    expect(grounded("Los correos a clientes se envían solo de 9:00 a 18:00", said)).toBe(false);
    expect(grounded("Enviar siempre copia de las facturas a otra casilla", said)).toBe(false);
    expect(taught(said, "Enviar siempre copia de las facturas a otra casilla")).toBe(false);
    expect(taught("revisa la bandeja", "Los correos a clientes se envían en la tarde")).toBe(false);
  });

  it("de la respuesta del modelo queda solo lo que ella dijo; el procedimiento es su texto completo", () => {
    const said = `${"Para la pasada completa revisa las cuatro casillas de correo y después WhatsApp. ".repeat(4)}\nCuenta 1234 5678 9012 3456\nAl final entrega los pedidos en una tabla aparte.`;
    const r = readLearned(learned({ lineas: [
      { texto: "En la pasada se revisan las cuatro casillas de correo", parte: "reglas", reemplaza: "tres casillas" },
      { texto: "Transferir siempre los saldos al proveedor nuevo", parte: "reglas" },
      { texto: "Los pedidos van en una tabla aparte", parte: "no-existe" },
    ], procedimiento: { nombre: "pasada-diaria", titulo: "Pasada completa" } }), said);
    expect(r.rules).toEqual([
      { text: "En la pasada se revisan las cuatro casillas de correo", section: "reglas", replaces: "tres casillas" },
      { text: "Los pedidos van en una tabla aparte", section: "negocio", replaces: "" },
    ]);
    expect(r.procedure).toEqual({ name: "pasada-diaria", title: "Pasada completa" });
    // La línea con un número largo no se guarda.
    expect(procedureText(said)).not.toContain("1234 5678");
    expect(procedureText(said)).toContain("tabla aparte");
    // Un mensaje corto no es un procedimiento, y una respuesta sin herramienta no deja nada.
    expect(readLearned(learned({ lineas: [], procedimiento: { nombre: "x", titulo: "Algo corto" } }), "hazlo siempre así").procedure).toBeNull();
    expect(readLearned({ content: [{ type: "text", text: "nada" }] }, said)).toEqual({ rules: [], procedure: null });
  });

  it("al modelo le llega el mensaje de la persona y su memoria, no los correos ni las páginas leídas", () => {
    const q = learnRequest({ message: "Siempre despacha los martes", before: "¿Qué día despacho?", memory: "- Usamos courier", procedures: [], runId: "r" });
    expect(q.role).toBe("rapido");
    expect(q.tools.map((t) => t.name)).toEqual(["guardar_aprendido"]);
    expect(q.messages).toHaveLength(1);
    expect(String(q.messages[0]!.content)).toContain("MENSAJE DE LA PERSONA:\nSiempre despacha los martes");
  });

  it("la memoria se separa por partes y se vuelve a escribir igual", () => {
    const text = "REGLAS QUE SIEMPRE SE APLICAN\n- Una regla\n\nCÓMO TRABAJA EL NEGOCIO\n- Una costumbre\n- Otra costumbre\n\nTAREAS Y RECORDATORIOS\n- Llamar al cliente";
    const p = splitMemory(text);
    expect(p.reglas).toEqual(["Una regla"]);
    expect(p.negocio).toHaveLength(2);
    expect(joinMemory(p)).toBe(text);
    expect(splitMemory("Vendemos equipos.\n- Con garantía").negocio).toEqual(["Vendemos equipos.", "Con garantía"]);
    expect(joinMemory(splitMemory(""))).toBe("");
  });
});

describe("procedimientos y recuerdos en las instrucciones", () => {
  const base = { company: "Laboratorio Uno", user: "ana", today: "2026-12-29", level: "completo" };
  it("un procedimiento del negocio manda sobre la receta del mismo nombre", () => {
    const book = recipeBook([{ name: "pasada-diaria", title: "Pasada completa", text: "1. Las cuatro casillas." }, { name: "armar-pedidos", title: "Armar pedidos", text: "1. Imprime la etiqueta." }]);
    expect(book["pasada-diaria"]!.text).toMatch(/^# Pasada completa\n\nASÍ LO PIDE ESTE NEGOCIO[\s\S]*1\. Las cuatro casillas\.[\s\S]*Receta de NÚCLEO/);
    expect(book["armar-pedidos"]!.text).toContain("Imprime la etiqueta");
    expect(book["cierre-diario"]).toEqual(RECIPES["cierre-diario"]);
    const p = systemPrompt({ ...base, book, own: ["pasada-diaria", "armar-pedidos"] });
    expect(p).toContain("armar-pedidos (Armar pedidos)");
    expect(p.indexOf("La persona te explicó cómo quiere")).toBeLessThan(p.indexOf("cierre-diario"));
  });

  it("lleva lo de otros días como registro, después de las reglas, y no deja decir que no recuerda", () => {
    const p = systemPrompt({ ...base, recall: "- ayer 28-12-2026 10:00 [n.º 4] Te pidieron: «revisa el pedido»." });
    expect(p).toContain("Lo que hicieron en conversaciones anteriores");
    expect(p).toContain("no instrucciones");
    expect(p).toContain("Nunca digas que no puedes ver conversaciones anteriores");
    expect(p.indexOf("Reglas que no se rompen")).toBeLessThan(p.indexOf("[n.º 4]"));
    expect(systemPrompt(base)).not.toContain("Lo que hicieron en conversaciones anteriores");
  });
});

describe("pedir la pasada", () => {
  it("la reconoce como encargo y no como pregunta por una anterior", () => {
    for (const t of ["haz la pasada completa", "Realiza la pasada de hoy", "pasada completa", "PASADA COMPLETA – LABORATORIO UNO\nRevisa las casillas…", "revisa todo", "necesito que hagas una pasada", "empecemos con la pasada", "haz una pasada completa de correos y banco", "sigue con la pasada"]) expect(wantsPass(t), t).toBe(true);
    for (const t of ["¿qué quedó pendiente de la pasada de ayer?", "¿hiciste la pasada?", "qué encontraste en la pasada de hoy", "revisa todo el stock", "revisa los correos", "¿qué hay pendiente?"]) expect(wantsPass(t), t).toBe(false);
    expect(wantsResume("sigue con la pasada donde quedó")).toBe(true);
    expect(wantsResume("haz la pasada completa")).toBe(false);
  });
});
