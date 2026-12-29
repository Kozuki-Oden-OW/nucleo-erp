// La pasada completa: NÚCLEO recorre sus partes, nada sale del negocio mientras tanto, lo que saldría
// queda como propuesta con sus datos y se retoma donde quedó.
import { describe, expect, it } from "vitest";
import type { AssistantBlock, AssistantPass, AssistantReply, AssistantRequest, DeskOrder } from "../data";
import type { LoopDeps } from "./loop";
import { PASS_PARTS, addProposal, checkCall, passGate, passSteps, reportText, runPass, shipRows, titleOf, waitingText, type PassContext } from "./pass";

const say = (text: string): AssistantReply => ({ content: [{ type: "text", text }], stop_reason: "end_turn", model: "m", input_tokens: 10, output_tokens: 1, cache_write_tokens: 0, cache_read_tokens: 0, cost_nano: 1000, month_cost_nano: 0, usd_clp: 950 });
const uses = (...content: AssistantBlock[]): AssistantReply => ({ ...say(""), content, stop_reason: "tool_use" });
const use = (id: string, name: string, input: Record<string, unknown> = {}): AssistantBlock => ({ type: "tool_use", id, name, input });
const G = { level: "completo" as const, confirm: "envios" as const, readsOnly: async (f: string) => f === "ver-cartola" };
const full: PassContext = { mail: { read: true, configured: true, boxes: ["ventas@laboratorio.cl"] }, whatsapp: true, woo: true, ml: true, mlPortal: null, banks: [{ name: "BCI", granted: true, password: true }], cards: [], couriers: [], accounts: ["Banco"], sii: true, days: 2 };
const bare: PassContext = { mail: { read: false, configured: false, boxes: [] }, whatsapp: false, woo: false, ml: false, mlPortal: null, banks: [], cards: [], couriers: [], accounts: [], sii: false, days: 3 };
const start = (): AssistantPass => ({ uid: "p1", day: "2026-12-29", status: "en_curso", extra: "", steps: passSteps(), proposals: [], report: "", cost_nano: 0, started_at: "", updated_at: "" });

function world(ctx: PassContext, model: (req: AssistantRequest, n: number) => AssistantReply, over: Partial<LoopDeps> = {}) {
  const ran: string[] = [];
  const saves: AssistantPass[] = [];
  const sent: AssistantRequest[] = [];
  const loop: LoopDeps = {
    send: async (req) => { sent.push(structuredClone(req)); return model(req, sent.length); },
    exec: async (name, args) => { ran.push(name); return { content: [{ type: "text", text: `resultado de ${name} ${JSON.stringify(args)}` }] }; },
    facts: async () => "HOY VENCE: el IVA",
    confirm: async () => { throw new Error("la pasada no pregunta a mitad de camino"); },
    ...over,
  };
  const deps = { loop, context: async () => ctx, orders: async () => [] as DeskOrder[], save: async (p: AssistantPass) => { saves.push(structuredClone(p)); }, readsOnly: G.readsOnly };
  const input = { system: "S", level: "completo" as const, confirm: "envios" as const, runId: "r" };
  return { ran, saves, sent, deps, input };
}
const partOf = (req: AssistantRequest) => /^PARTE: (.+)$/m.exec(typeof req.messages[0]!.content === "string" ? (req.messages[0]!.content as string) : "")?.[1] ?? "";

describe("qué corre en la pasada", () => {
  it("consulta y trae información; lo que sale o registra dinero queda como propuesta", async () => {
    for (const t of ["correo_leer", "listar_ventas", "whatsapp_chats", "conciliacion_banco", "sincronizar_woocommerce", "registrar_movimientos_banco", "web_ingresar"]) expect(await passGate(G, t, {}, []), t).toBeNull();
    for (const t of ["enviar_correo", "correo_responder", "whatsapp_enviar", "registrar_cobro", "conciliar_movimiento_banco", "despachar_venta", "anular_venta", "crear_venta_borrador", "enviar_documentos_sii", "web_firmar", "web_subir", "registrar_gasto", "avisar_pedido"]) expect(await passGate(G, t, {}, []), t).toBe("proponer");
    // Timbrar sin confirmar solo muestra el borrador.
    expect(await passGate(G, "emitir_venta_sii", { venta: "V" }, [])).toBeNull();
    expect(await passGate(G, "emitir_venta_sii", { venta: "V", confirmar: true }, [])).toBe("proponer");
    // Con «todo», hasta traer la tienda se pregunta: queda propuesto.
    expect(await passGate({ ...G, confirm: "todo" }, "sincronizar_woocommerce", {}, [])).toBe("proponer");
    expect(await passGate(G, "ejecutar_flujo_web", { flujo: "ver-cartola" }, [])).toBeNull();
    expect(await passGate(G, "ejecutar_flujo_web", { flujo: "bluexpress-envio" }, [])).toBe("proponer");
  });

  it("en una página se navega, pero no se pulsa lo que compromete ni a ciegas, ni se envía con Enter", async () => {
    const click = (label?: string) => passGate(G, "web_clic", { elemento: "w1" }, [{ ref: "w1", label }]);
    for (const l of ["Últimos movimientos", "Transferencias recibidas", "Siguiente", "Ver detalle del pago"]) expect(await click(l), l).toBeNull();
    for (const l of ["Transferir", "Pagar", "Enviar mensaje", "Aceptar", "Eliminar"]) expect(await click(l), l).toMatch(/no se pulsa/);
    expect(await click(undefined)).toMatch(/web_leer/);
    expect(await passGate(G, "web_escribir", { elemento: "w1", texto: "hola", enter: true }, [])).toMatch(/Enter/);
    expect(await passGate(G, "web_pasos", { pasos: [{ escribir: { elemento: "w1", texto: "x", enter: true } }] }, [])).toMatch(/Enter/);
    expect(await passGate(G, "whatsapp_leer", { chat: "Ana", marcar_leido: true }, [])).toMatch(/no se marcan/);
  });

  it("una propuesta lleva sus datos completos, no se repite y dice qué haría", () => {
    expect(checkCall("registrar_cobro", { venta: "V-1" }, "completo")).toMatch(/faltan datos: monto/);
    expect(checkCall("whatsapp_enviar", { chat: "Ana" }, "completo")).toMatch(/texto completo/);
    expect(checkCall("no_existe", {}, "completo")).toMatch(/No existe/);
    expect(checkCall("registrar_cobro", { venta: "V-1", monto: 10 }, "ver")).toMatch(/nivel de acceso/);
    expect(checkCall("registrar_cobro", { venta: "V-1", monto: 10 }, "completo")).toBeNull();
    const a = addProposal([], { kind: "dinero", title: "Uno", detail: "", tool: "registrar_cobro", args: { venta: "V-1", monto: 10 } });
    const b = addProposal(a.list, { kind: "dinero", title: "Otro título", detail: "", tool: "registrar_cobro", args: { venta: "V-1", monto: 10 } });
    expect(b.repeated).toBe(true);
    expect(b.list).toHaveLength(1);
    expect(titleOf("registrar_cobro", { venta: "VEN-000012", monto: 119000 })).toBe("Registrar el cobro de VEN-000012 por $119.000");
    expect(titleOf("correo_responder", { para: "ana@andes.cl", asunto: "RE: Cotización" })).toBe("Responder a ana@andes.cl: RE: Cotización");
  });
});

describe("la pasada", () => {
  it("recorre todas las partes del negocio, deja propuestas y termina con el informe", async () => {
    const w = world(full, (req) => {
      if (!req.tools.length) return say("Hoy vence el IVA.");
      const last = req.messages[req.messages.length - 1]!;
      const part = partOf(req);
      if (typeof last.content !== "string") return say(`Listo: ${part}.`);
      if (part === "Correos") return uses(use("a", "correo_leer", { correo: 12 }), use("b", "enviar_correo", { para: "ana@andes.cl", asunto: "Cotización", texto: "Hola Ana, va la cotización." }), use("c", "enviar_correo", { para: "ana@andes.cl", asunto: "Cotización", texto: "Hola Ana, va la cotización." }));
      if (part === "Banco") return uses(use("a", "web_ingresar", { acceso: "BCI" }), use("b", "proponer", { tipo: "dinero", titulo: "Vincular el abono de Clínica Andes", detalle: "$119.000 del 28-12 calza con VEN-000012", herramienta: "conciliar_movimiento_banco", datos: { movimiento: "m1", accion: "vincular", destino: "v1" } }));
      if (part === "WhatsApp") return uses(use("a", "proponer", { tipo: "ayuda", titulo: "¿Qué precio le doy a Pedro?", detalle: "Pide 20 equipos." }));
      return say(`Sin novedades en ${part}.`);
    });
    const p = await runPass(start(), w.input, w.deps);
    expect(p.status).toBe("lista");
    expect(p.steps.every((s) => s.state === "listo")).toBe(true);
    expect(p.steps.map((s) => s.id)).not.toContain("tarjetas");
    // NÚCLEO consultó solo lo principal, sin depender del modelo.
    expect(w.ran).toEqual(expect.arrayContaining(["estado_permisos", "sincronizar_woocommerce", "sincronizar_mercadolibre", "correo_bandeja", "correos_enviados", "whatsapp_chats", "conciliacion_banco", "mesa_pedidos", "listar_envios", "listar_documentos_sii"]));
    // Nada salió: el correo quedó una vez como propuesta, con su texto.
    expect(w.ran).not.toContain("enviar_correo");
    expect(w.ran).not.toContain("conciliar_movimiento_banco");
    expect(p.proposals.map((x) => [x.id, x.kind, x.tool, x.state])).toEqual([[1, "respuesta", "enviar_correo", "propuesta"], [2, "ayuda", null, "propuesta"], [3, "dinero", "conciliar_movimiento_banco", "propuesta"]]);
    expect(p.proposals[0]!.args.texto).toContain("va la cotización");
    expect(p.report).toContain("Hoy vence el IVA.");
    expect(p.report).toContain("SIN CONECTAR TODAVÍA\n- Transbank y tarjetas");
    expect(p.report).not.toContain("NO SE REVISÓ");
    expect(p.cost_nano).toBeGreaterThan(0);
    // Cada avance quedó guardado.
    expect(w.saves.length).toBeGreaterThan(PASS_PARTS.length);
    // Todas las partes usan las mismas herramientas (quedan en caché) y llevan «proponer».
    const defs = w.sent.filter((r) => r.tools.length).map((r) => JSON.stringify(r.tools));
    expect(new Set(defs).size).toBe(1);
    expect(defs[0]).toContain('"proponer"');
    expect(waitingText(p)).toMatch(/^1\. \[respuesta\] Correo a ana@andes\.cl: Cotización — Hola Ana/);
  });

  it("si el modelo no hace lo principal de una parte se le insiste, y si inventa que lo hizo se nota", async () => {
    let asked = 0;
    const w = world(full, (req) => {
      const text = req.messages.map((m) => (typeof m.content === "string" ? m.content : "")).join("\n");
      if (partOf(req) !== "Banco") return say("Listo.");
      if (/Todavía no hiciste lo principal/.test(text)) { asked += 1; return say("El sitio pide una clave que no tengo."); }
      return say("Revisé el banco y está todo bien.");
    });
    const p = await runPass(start(), w.input, w.deps);
    expect(asked).toBe(1);
    expect(p.steps.find((s) => s.id === "banco")!.result).toContain("pide una clave");
  });

  it("un negocio que recién parte tiene su pasada con lo que hay, y dice qué falta habilitar", async () => {
    const w = world({ ...bare, mail: { read: false, configured: true, boxes: ["a@b.cl"] }, accounts: ["Banco"], banks: [{ name: "BCI", granted: false, password: true }] }, () => say("Listo."));
    const p = await runPass(start(), w.input, w.deps);
    expect(p.status).toBe("lista");
    expect(p.steps.map((s) => [s.id, s.state])).toEqual([["inicio", "listo"], ["correos", "omitido"], ["banco", "listo"], ["pedidos", "listo"], ["envios", "listo"], ["informe", "listo"]]);
    expect(p.report).toContain("NO SE REVISÓ\n- Correos: Falta permitir que se lea la bandeja.");
    expect(p.proposals.map((x) => x.title)).toEqual(["Permite leer la bandeja de entrada", "Autoriza por hoy «BCI»"]);
    expect(p.proposals.every((x) => x.kind === "ayuda")).toBe(true);
    // El banco se revisa con lo que ya está en NÚCLEO, sin intentar entrar.
    expect(w.sent.find((r) => partOf(r) === "Banco")!.messages[0]!.content).toContain("no lo intentes");
  });

  it("una parte que falla no detiene las demás, y al retomarla no se repite lo listo", async () => {
    let fail = true;
    const model = (req: AssistantRequest) => { if (partOf(req) === "WhatsApp" && fail) throw new Error("El modelo no respondió"); return say("Listo."); };
    const w = world({ ...full, banks: [] }, model);
    const p = await runPass(start(), w.input, w.deps);
    expect(p.status).toBe("lista");
    expect(p.steps.find((s) => s.id === "whatsapp")).toMatchObject({ state: "error", result: "El modelo no respondió" });
    fail = false;
    const again = world({ ...full, banks: [] }, model);
    const q = await runPass({ ...p, steps: p.steps.map((s) => (["whatsapp", "informe"].includes(s.id) ? { ...s, state: "pendiente" as const } : s)) }, again.input, again.deps);
    // Lo demás no se repite.
    expect(again.ran).toEqual(["whatsapp_chats"]);
    expect(q.steps.find((s) => s.id === "whatsapp")!.state).toBe("listo");
  });

  it("sin conexión con el modelo se detiene pronto y queda para seguir; «Detener» también la guarda", async () => {
    const w = world(full, () => { throw new Error("Sin conexión"); });
    const p = await runPass(start(), w.input, w.deps);
    expect(p.status).toBe("detenida");
    expect(p.steps.filter((s) => s.state === "error")).toHaveLength(2);
    expect(p.steps.find((s) => s.id === "informe")!.state).toBe("pendiente");
    let stop = false;
    const v = world(full, (req) => { if (partOf(req) === "Correos") stop = true; return say("Listo."); }, { stopped: () => stop });
    const q = await runPass(start(), v.input, v.deps);
    expect(q.status).toBe("detenida");
    expect(q.steps.find((s) => s.id === "tiendas")!.state).toBe("listo");
    expect(q.steps.find((s) => s.id === "whatsapp")!.state).toBe("pendiente");
  });

  it("los pedidos por despachar los arma NÚCLEO, con sus series y Mercado Público aparte", () => {
    const step = (state: string, label = "") => ({ state, label });
    const order = (o: Partial<DeskOrder>): DeskOrder => ({ number: "VEN-1", customer_name: "Clínica Andes", reference: null, products: "10 x RC-51H", commercial_state: "efectuada", shipping: step("pendiente"), serials: step("pendiente", "faltan 10"), next: "enviar", next_label: "Crear el envío", ship_missing: [], ...o }) as unknown as DeskOrder;
    const rows = shipRows([order({}), order({ number: "VEN-2", reference: "OC 1234-56-SE26", ship_missing: ["teléfono"] }), order({ number: "VEN-3", ml_full: true }), order({ number: "VEN-4", shipping: step("hecho") as never })]);
    expect(rows.map((r) => [r.number, r.publicBuying, r.missing])).toEqual([["VEN-1", false, "listo para despachar"], ["VEN-2", true, "falta teléfono"]]);
    const t = reportText(start(), rows, "Resumen.");
    expect(t).toContain("PEDIDOS POR DESPACHAR\n- VEN-1 · Clínica Andes · 10 x RC-51H · listo para despachar · series: faltan 10");
    expect(t).toContain("MERCADO PÚBLICO, POR DESPACHAR\n- VEN-2 (OC 1234-56-SE26)");
  });
});
