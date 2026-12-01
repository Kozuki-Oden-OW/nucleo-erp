import { describe, expect, it } from "vitest";
import { TOOL_DEFS } from "../agent/tools";
import type { AssistantBlock, AssistantReply, AssistantRequest } from "../data";
import { CONFIRM, GROUPS, pickGroups, pickRole, toolsFor, webLabels } from "./groups";
import { MAX_RESULT, MAX_STEPS, clp, compact, runAssistant, usd, type LoopDeps, type LoopEvent } from "./loop";
import { systemPrompt } from "./prompt";
import { RECIPE_NAMES } from "./recipes";

const reply = (content: AssistantBlock[], stop = "end_turn"): AssistantReply => ({ content, stop_reason: stop, model: "m", input_tokens: 100, output_tokens: 10, cache_write_tokens: 0, cache_read_tokens: 50, cost_nano: 1000, month_cost_nano: 0, usd_clp: 950 });
const use = (id: string, name: string, input: Record<string, unknown> = {}): AssistantBlock => ({ type: "tool_use", id, name, input });

function harness(script: AssistantReply[], over: Partial<LoopDeps> = {}) {
  const sent: AssistantRequest[] = [];
  const ran: { name: string; args: Record<string, unknown> }[] = [];
  const asked: string[] = [];
  const events: LoopEvent[] = [];
  const deps: LoopDeps = {
    send: async (req) => { sent.push(JSON.parse(JSON.stringify(req))); const r = script.shift(); if (!r) throw new Error("sin más respuestas"); return r; },
    exec: async (name, args) => { ran.push({ name, args }); return { content: [{ type: "text", text: `resultado de ${name}` }] }; },
    facts: async () => "FECHA DE HOY: 2026-11-29",
    confirm: async (a) => { asked.push(a.tool); return true; },
    onEvent: (e) => events.push(e),
    ...over,
  };
  const input = { text: "¿Cuánto vendí hoy?", history: [], mode: "auto" as const, system: "s", runId: "r1", level: "completo" as const };
  return { deps, sent, ran, asked, events, input };
}

describe("grupos de herramientas", () => {
  it("toda herramienta de NÚCLEO está en algún grupo y los grupos no nombran herramientas inexistentes", () => {
    const grouped = new Set(GROUPS.flatMap((g) => g.tools));
    expect(TOOL_DEFS.map((t) => t.name).filter((n) => !grouped.has(n))).toEqual([]);
    const real = new Set(TOOL_DEFS.map((t) => t.name));
    expect([...grouped].filter((n) => !real.has(n))).toEqual([]);
    expect(Object.keys(CONFIRM).filter((n) => !real.has(n))).toEqual([]);
  });

  it("parte con lo que el pedido sugiere y manda muchas menos definiciones que el total", () => {
    expect(pickGroups("¿cuánto vendí hoy?")).toEqual(["base", "ventas"]);
    expect(pickGroups("emite la factura de la venta 120")).toEqual(["base", "ventas", "facturacion"]);
    expect(pickGroups("revisa el seguimiento en bluexpress")).toEqual(["base", "envios", "navegador"]);
    expect(pickGroups("hola", ["banco", "no-existe"])).toEqual(["base", "banco"]);
    const some = toolsFor(["base"], "completo", RECIPE_NAMES);
    expect(some.length).toBeLessThan(20);
    expect(some.map((t) => t.name)).toEqual(expect.arrayContaining(["panorama_del_dia", "mas_herramientas", "receta", "resumen_negocio"]));
    // Con todos los grupos activos ya no se ofrece pedir más.
    expect(toolsFor(GROUPS.map((g) => g.id), "completo", []).some((t) => t.name === "mas_herramientas")).toBe(false);
    // El nivel «solo ver» no recibe herramientas que registran.
    expect(toolsFor(["base", "ventas"], "ver", []).some((t) => t.name === "confirmar_venta")).toBe(false);
  });

  it("lo rutinario va al modelo rápido y lo que pide criterio al otro", () => {
    expect(pickRole("registra el pago de la factura 12", "auto")).toBe("rapido");
    expect(pickRole("¿qué me conviene comprar este mes?", "auto")).toBe("criterio");
    expect(pickRole("analiza las ventas", "rapido")).toBe("rapido");
    expect(pickRole("hola", "criterio")).toBe("criterio");
  });

  it("las instrucciones nombran grupos, recetas y reglas", () => {
    const p = systemPrompt({ company: "Data Logger", user: "nico", today: "2026-11-29", level: "completo" });
    expect(p).toContain("Data Logger");
    expect(p).toContain("mas_herramientas");
    expect(p).toContain("solo lectura");
    expect(RECIPE_NAMES).toContain("cierre-diario");
    expect(RECIPE_NAMES).not.toContain("certificacion-sii-paso-a-paso");
    expect(p).toContain("cierre-diario");
  });
});

describe("conversación del asistente", () => {
  it("ejecuta lo que pide el modelo, devuelve el resultado y suma el gasto", async () => {
    const h = harness([reply([{ type: "text", text: "Reviso." }, use("t1", "listar_ventas", { desde: "2026-11-29" })], "tool_use"), reply([{ type: "text", text: "Vendiste $120.000." }])]);
    const r = await runAssistant(h.input, h.deps);
    expect(r.text).toBe("Vendiste $120.000.");
    expect(r.calls).toBe(2);
    expect(r.steps).toBe(1);
    expect(r.cost_nano).toBe(2000);
    expect(r.end).toBe("listo");
    expect(h.ran).toEqual([{ name: "listar_ventas", args: { desde: "2026-11-29" } }]);
    // La segunda llamada lleva el uso de la herramienta y su resultado.
    const m = h.sent[1]!.messages;
    expect(m).toHaveLength(3);
    expect(m[2]!).toEqual({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "resultado de listar_ventas" }] });
    expect(h.sent[0]!.role).toBe("rapido");
    expect(h.sent[0]!.task).toBe("¿Cuánto vendí hoy?");
  });

  it("el panorama, las recetas y pedir más herramientas se resuelven sin salir de NÚCLEO", async () => {
    const h = harness([
      reply([use("a", "panorama_del_dia"), use("b", "mas_herramientas", { grupos: ["banco"] }), use("c", "receta", { nombre: "cierre-diario" })], "tool_use"),
      reply([{ type: "text", text: "Listo." }]),
    ]);
    const r = await runAssistant(h.input, h.deps);
    expect(h.ran).toEqual([]);
    expect(r.groups).toContain("banco");
    const blocks = h.sent[1]!.messages[2]!.content as AssistantBlock[];
    expect(blocks[0]).toMatchObject({ type: "tool_result", content: "FECHA DE HOY: 2026-11-29" });
    expect((blocks[2] as { content: string }).content).toContain("cierre diario");
    // La llamada siguiente ya trae las herramientas del banco.
    expect(h.sent[0]!.tools.some((t) => t.name === "conciliacion_banco")).toBe(false);
    expect(h.sent[1]!.tools.some((t) => t.name === "conciliacion_banco")).toBe(true);
  });

  it("lo que no se deshace se confirma con la persona; si dice que no, no se ejecuta", async () => {
    const h = harness([reply([use("t1", "emitir_venta_sii", { venta: "V-1" })], "tool_use"), reply([{ type: "text", text: "No la emití." }])], { confirm: async () => false });
    const r = await runAssistant({ ...h.input, text: "emite la factura" }, h.deps);
    expect(h.ran).toEqual([]);
    const block = (h.sent[1]!.messages[2]!.content as AssistantBlock[])[0];
    expect(block).toMatchObject({ type: "tool_result", is_error: true });
    expect(r.text).toBe("No la emití.");
    expect(h.events.some((e) => e.type === "herramienta" && e.status === "rechazada")).toBe(true);

    const ok = harness([reply([use("t1", "enviar_correo", { para: "a@b.cl" })], "tool_use"), reply([{ type: "text", text: "Enviado." }])]);
    await runAssistant(ok.input, ok.deps);
    expect(ok.asked).toEqual(["enviar_correo"]);
    expect(ok.ran.map((x) => x.name)).toEqual(["enviar_correo"]);
  });

  it("en una página web, un clic que compromete algo o cuyo rótulo no se conoce se confirma", async () => {
    const labels = new Map<string, string>();
    webLabels("[w3] botón «Buscar»\n[w4] botón «Pagar ahora»\n[w5] campo «RUT» = «1-9»", labels);
    expect([...labels]).toEqual([["w3", "Buscar"], ["w4", "Pagar ahora"], ["w5", "RUT"]]);

    const page = "[w3] botón «Buscar»\n[w4] botón «Pagar ahora»";
    const h = harness([
      reply([use("a", "web_abrir", { direccion: "https://x.cl" })], "tool_use"),
      reply([use("b", "web_clic", { elemento: "w3" }), use("c", "web_clic", { elemento: "w4" }), use("d", "web_clic", { elemento: "w99" })], "tool_use"),
      reply([{ type: "text", text: "Hecho." }]),
    ], { exec: async (name, args) => { h.ran.push({ name, args }); return { content: [{ type: "text", text: page }] }; }, confirm: async (a) => { h.asked.push(String(a.args.elemento)); return false; } });
    await runAssistant({ ...h.input, text: "abre el sitio" }, h.deps);
    expect(h.asked).toEqual(["w4", "w99"]);
    expect(h.ran.map((x) => `${x.name}:${x.args.elemento ?? ""}`)).toEqual(["web_abrir:", "web_clic:w3"]);

    // Varios pasos de una vez: pasan solos si sus clics son inocuos; con uno que compromete algo, o uno
    // que no se ha leído, se confirma el conjunto.
    const p = harness([
      reply([use("a", "web_abrir", { direccion: "https://x.cl" })], "tool_use"),
      reply([use("b", "web_pasos", { pasos: [{ escribir: { elemento: "w5", texto: "1-9" } }, { clic: "w3" }] }),
        use("c", "web_pasos", { pasos: [{ clic: "w3" }, { clic: "w4" }] }), use("d", "web_pasos", { pasos: [{ clic: "w77" }] })], "tool_use"),
      reply([{ type: "text", text: "Hecho." }]),
    ], { exec: async (name, args) => { p.ran.push({ name, args }); return { content: [{ type: "text", text: page }] }; }, confirm: async (a) => { p.asked.push(a.what); return false; } });
    await runAssistant({ ...p.input, text: "abre el sitio" }, p.deps);
    expect(p.ran.map((x) => x.name)).toEqual(["web_abrir", "web_pasos"]);
    expect(p.asked).toEqual(["hacer varios pasos en la página, con clic en «Pagar ahora»", "hacer varios pasos en la página, con clic en w77 (no sé qué dicen)"]);
  });

  it("un resultado enorme se recorta, y los de pedidos anteriores se resumen", async () => {
    const big = "x".repeat(MAX_RESULT + 500);
    const h = harness([reply([use("t1", "web_leer")], "tool_use"), reply([{ type: "text", text: "ok" }])], { exec: async () => ({ content: [{ type: "text", text: big }] }) });
    const r = await runAssistant(h.input, h.deps);
    const sentResult = ((h.sent[1]!.messages[2]!.content as AssistantBlock[])[0] as { content: string }).content;
    expect(sentResult.length).toBeLessThan(MAX_RESULT + 200);
    expect(sentResult).toContain("recortado");
    const old = compact(r.messages);
    expect(((old[2]!.content as AssistantBlock[])[0] as { content: string }).content.length).toBeLessThan(600);
    expect(old[0]!).toEqual(r.messages[0]!);
  });

  it("se detiene cuando la persona lo pide y tiene un máximo de pasos", async () => {
    let stop = false;
    const h = harness([reply([use("t1", "listar_ventas"), use("t2", "listar_gastos")], "tool_use"), reply([{ type: "text", text: "no debería" }])], {
      exec: async (name) => { stop = true; return { content: [{ type: "text", text: name }] }; }, stopped: () => stop,
    });
    const r = await runAssistant(h.input, h.deps);
    expect(r.end).toBe("detenido");
    expect(r.calls).toBe(1);
    // Cada uso de herramienta queda con su resultado, aunque se haya detenido.
    expect((r.messages[2]!.content as AssistantBlock[]).map((b) => b.type)).toEqual(["tool_result", "tool_result"]);

    const many = Array.from({ length: MAX_STEPS + 5 }, (_, i) => reply([use(`t${i}`, "listar_ventas")], "tool_use"));
    const h2 = harness(many);
    const r2 = await runAssistant(h2.input, h2.deps);
    expect(r2.end).toBe("pasos");
    expect(r2.calls).toBe(MAX_STEPS);
    expect(r2.text).toContain("pasos");
  });

  it("muestra el gasto en dólares y en pesos", () => {
    expect(usd(900_000)).toBe("US$0,0009");
    expect(usd(16_000_000)).toBe("US$0,016");
    expect(usd(2_500_000_000)).toBe("US$2,50");
    expect(clp(16_000_000, 950)).toBe("$15");
    expect(clp(900_000, 950)).toBe("menos de $1");
    expect(clp(0, 950)).toBe("$0");
  });
});
