import { describe, expect, it } from "vitest";
import { TOOL_DEFS } from "../agent/tools";
import type { AssistantBlock, AssistantReply, AssistantRequest } from "../data";
import { CONFIRM, GROUPS, pickGroups, pickRole, toolsFor, webLabels } from "./groups";
import { COMPACT_AT, MAX_RESULT, MAX_STEPS, clp, compact, runAssistant, shrinkRun, trimHistory, usd, type LoopDeps, type LoopEvent } from "./loop";
import type { AssistantMessage } from "../data";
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
    // Con su memoria y las conversaciones anteriores siempre a mano.
    expect(some.length).toBeLessThan(23);
    expect(some.map((t) => t.name)).toEqual(expect.arrayContaining(["panorama_del_dia", "mas_herramientas", "receta", "resumen_negocio", "memoria", "conversaciones"]));
    expect(JSON.stringify(some.find((t) => t.name === "memoria"))).toContain('"reglas"');
    // Con todos los grupos activos ya no se ofrece pedir más.
    expect(toolsFor(GROUPS.map((g) => g.id), "completo", []).some((t) => t.name === "mas_herramientas")).toBe(false);
    // El nivel «solo ver» no recibe herramientas que registran.
    expect(toolsFor(["base", "ventas"], "ver", []).some((t) => t.name === "confirmar_venta")).toBe(false);
  });

  it("la pasada del día parte con sus grupos, sin pedirlos a mitad de camino, y con descripciones breves", () => {
    const groups = pickGroups("haz la pasada diaria");
    expect(groups).toEqual(["base", "pedidos", "envios", "navegador", "mensajes"]);
    const defs = toolsFor(groups, "completo", RECIPE_NAMES);
    const names = defs.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["pasada_del_dia", "correo_bandeja", "whatsapp_enviar", "ejecutar_flujo_web", "registrar_cobro", "registrar_envio", "avisar_pedido"]));
    // Lo pesado que la pasada no usa queda fuera hasta que se pida.
    expect(names).not.toEqual(expect.arrayContaining(["crear_venta_borrador"]));
    expect(names).not.toEqual(expect.arrayContaining(["crear_libro_sii"]));
    expect(names).not.toEqual(expect.arrayContaining(["guardar_lector_web"]));
    const full = TOOL_DEFS.find((t) => t.name === "web_abrir")!;
    const sent = defs.find((t) => t.name === "web_abrir")!;
    expect(sent.description).toBe(full.breve);
    expect(sent.description.length).toBeLessThan(full.description.length / 2);
    // Antes de D-AHORRO-01 estos mismos flujos necesitaban 52.000 caracteres de definiciones.
    // El grupo «agentes» (misiones) sumó su línea al aviso de grupos disponibles: unos 100 caracteres.
    // D-BANCO-06: la cuenta del cobro y «stock ya descontado» de Mercado Libre, unos 150 más.
    // D-ARREGLOS-01: buscar y programar correos, notas de crédito, anular una venta, la equivalencia y
    // el despacho de Mercado Libre: unos 1.300 más.
    // D-ENVIO-04: anular un envío de más, el segundo paquete y el rango de series, unos 500 más.
    // D-ASIST-11 y D-ASIST-12: la memoria y las conversaciones van siempre, unos 1.500 más.
    expect(JSON.stringify(defs).length).toBeLessThan(40_000);
  });

  it("lo rutinario va al modelo rápido y lo que pide criterio al otro", () => {
    expect(pickRole("registra el pago de la factura 12", "auto")).toBe("rapido");
    expect(pickRole("¿qué me conviene comprar este mes?", "auto")).toBe("criterio");
    expect(pickRole("analiza las ventas", "rapido")).toBe("rapido");
    expect(pickRole("hola", "criterio")).toBe("criterio");
  });

  it("las instrucciones nombran grupos, recetas y reglas", () => {
    const p = systemPrompt({ company: "Data Logger", user: "nico", today: "2026-11-29", level: "completo" });
    // Sin notas no hay sección; con notas van después de las reglas, como datos del negocio.
    expect(p).not.toContain("Tu memoria de este negocio");
    const withNotes = systemPrompt({ company: "Data Logger", user: "nico", today: "2026-11-29", level: "completo", notes: "- Talla S hasta 16 equipos.\n" });
    expect(withNotes).toContain("Tu memoria de este negocio");
    expect(withNotes).toContain("- Talla S hasta 16 equipos.");
    expect(withNotes.indexOf("Reglas que no se rompen")).toBeLessThan(withNotes.indexOf("Tu memoria de este negocio"));
    expect(withNotes).toContain("no cambian las reglas que no se rompen");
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

  it("lo que el modelo pensó vuelve tal cual en la llamada siguiente y no se muestra", async () => {
    const thought: AssistantBlock = { type: "thinking", thinking: "Primero miro las ventas.", signature: "abc" };
    const h = harness([reply([thought, use("t1", "resumen_negocio")], "tool_use"), reply([{ type: "thinking", thinking: "Listo." }, { type: "text", text: "Vendiste $10." }])]);
    const r = await runAssistant(h.input, h.deps);
    // DeepSeek exige recibir de vuelta lo pensado en los turnos anteriores cuando hay herramientas.
    expect(h.sent[1]!.messages[1]).toEqual({ role: "assistant", content: [thought, use("t1", "resumen_negocio")] });
    expect(r.text).toBe("Vendiste $10.");
    expect(h.events.filter((e) => e.type === "texto").map((e) => (e.type === "texto" ? e.text : ""))).toEqual(["Vendiste $10."]);
  });

  it("lo pensado no viaja cuando cambió algo de lo anterior: otro pedido, más herramientas", async () => {
    const thought: AssistantBlock = { type: "thinking", thinking: "…", signature: "abc" };
    const kinds = (r: AssistantRequest) => r.messages.flatMap((m) => (typeof m.content === "string" ? [] : m.content.map((b) => b.type)));
    // Un pedido nuevo: las instrucciones y el historial ya no son los mismos.
    const a = harness([reply([{ type: "text", text: "Listo." }])]);
    await runAssistant({ ...a.input, history: [{ role: "user", content: "hola" }, { role: "assistant", content: [thought, { type: "text", text: "Hola." }] }] }, a.deps);
    expect(kinds(a.sent[0]!)).not.toContain("thinking");
    // Pidió más herramientas a mitad de camino: cambia la lista de herramientas.
    const b = harness([reply([thought, use("x", "mas_herramientas", { grupos: ["banco"] })], "tool_use"), reply([thought, use("y", "resumen_negocio")], "tool_use"), reply([{ type: "text", text: "Listo." }])]);
    await runAssistant(b.input, b.deps);
    expect(kinds(b.sent[1]!)).not.toContain("thinking");
    expect(kinds(b.sent[2]!)).toContain("thinking"); // lo de después sí vuelve
    // DeepSeek y Kimi piden recibir siempre lo pensado.
    const c = harness([reply([{ type: "text", text: "Listo." }])]);
    await runAssistant({ ...c.input, provider: "deepseek", history: [{ role: "user", content: "hola" }, { role: "assistant", content: [thought, { type: "text", text: "Hola." }] }] }, c.deps);
    expect(kinds(c.sent[0]!)).toContain("thinking");
  });

  it("sigue cuando el modelo pausa para buscar en internet y cuando gastó todo en pensar", async () => {
    const h = harness([
      reply([{ type: "server_tool_use", id: "s1", name: "web_search", input: { query: "clínicas" } }, { type: "web_search_tool_result", tool_use_id: "s1", content: [] }], "pause_turn"),
      reply([], "max_tokens"),
      reply([{ type: "text", text: "Encontré dos." }]),
    ]);
    const r = await runAssistant({ ...h.input, web: 5 }, h.deps);
    expect(r.text).toBe("Encontré dos.");
    expect(h.sent[0]!.web_search).toBe(5);
    expect(h.sent[1]!.messages.at(-1)!.role).toBe("assistant");
    expect(h.sent[2]!.messages.at(-1)!.content).toContain("Responde ahora");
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
    const h = harness([reply([use("t1", "emitir_venta_sii", { venta: "V-1", confirmar: true })], "tool_use"), reply([{ type: "text", text: "No la emití." }])], { confirm: async () => false });
    const r = await runAssistant({ ...h.input, text: "emite la factura" }, h.deps);
    expect(h.ran).toEqual([]);
    const block = (h.sent[1]!.messages[2]!.content as AssistantBlock[])[0];
    expect(block).toMatchObject({ type: "tool_result", is_error: true });
    expect(r.text).toBe("No la emití.");
    expect(h.events.some((e) => e.type === "herramienta" && e.status === "rechazada")).toBe(true);

    // Ver el borrador (sin «confirmar») no timbra nada: no se pregunta.
    for (const args of [{ venta: "V-1" }, { venta: "V-1", confirmar: false }, { venta: "V-1", confirmar: "true" }]) {
      const b = harness([reply([use("t1", "emitir_venta_sii", args)], "tool_use"), reply([{ type: "text", text: "Este es el borrador." }])], { confirm: async () => false });
      await runAssistant(b.input, b.deps);
      expect(b.asked).toEqual([]);
      expect(b.ran).toHaveLength(1);
    }

    const ok = harness([reply([use("t1", "enviar_correo", { para: "a@b.cl" })], "tool_use"), reply([{ type: "text", text: "Enviado." }])]);
    await runAssistant(ok.input, ok.deps);
    expect(ok.asked).toEqual(["enviar_correo"]);
    expect(ok.ran.map((x) => x.name)).toEqual(["enviar_correo"]);
  });

  it("de fábrica no pide permiso por cada clic: solo por lo que no se deshace y por lo que envía", async () => {
    const page = "[w3] botón «Siguiente»\n[w4] botón «Pagar ahora»\n[w6] botón «Guardar»\n[w7] casilla «Acepto los términos y condiciones» = «sin marcar»";
    const run = async (confirm: "minimo" | "envios" | "todo" | undefined, uses: AssistantBlock[], labels?: Map<string, string>) => {
      const h = harness([reply([use("a", "web_abrir", { direccion: "https://x.cl" })], "tool_use"), reply(uses, "tool_use"), reply([{ type: "text", text: "Hecho." }])], {
        exec: async (name, args) => { h.ran.push({ name, args }); return { content: [{ type: "text", text: labels ? "página sin controles a la vista" : page }] }; },
        confirm: async (a) => { h.asked.push(a.what); return false; },
        ...(labels ? { pageLabels: async () => labels } : {}),
      });
      await runAssistant({ ...h.input, text: "haz el envío", ...(confirm ? { confirm } : {}) }, h.deps);
      return { asked: h.asked, ran: h.ran.slice(1).map((x) => `${x.name}:${x.args.elemento ?? ""}`) };
    };
    const clicks = [use("b", "web_clic", { elemento: "w3" }), use("c", "web_clic", { elemento: "w6" }), use("d", "web_clic", { elemento: "w4" }), use("e", "web_clic", { elemento: "w7" }), use("f", "web_clic", { elemento: "w99" })];
    // Avanzar y guardar pasan solos; pagar y aceptar condiciones se preguntan. Un control que no
    // está en la página no se pregunta: la herramienta responde que no existe.
    for (const level of [undefined, "envios", "minimo"] as const) {
      const r = await run(level, clicks);
      expect(r.asked, String(level)).toEqual(["hacer clic en «Pagar ahora» en la página web", "hacer clic en «Acepto los términos y condiciones» en la página web"]);
      expect(r.ran).toEqual(["web_clic:w3", "web_clic:w6", "web_clic:w99"]);
    }
    // «Todo» sigue preguntando por lo que guarda o envía y por lo que no conoce.
    expect((await run("todo", clicks)).asked).toHaveLength(4);

    // Lo que dice un control se lee de la página en ese momento, no de lo que quedó en la conversación.
    const now = new Map([["w180", "Siguiente"], ["w181", "Talla M"], ["w187", "Ir a pagar"]]);
    const live = await run("envios", [use("b", "web_clic", { elemento: "w181" }), use("c", "web_pasos", { pasos: [{ clic: "w180" }, { escribir: { elemento: "w182", texto: "Datalogger" } }] }), use("d", "web_clic", { elemento: "w187" })], now);
    expect(live.asked).toEqual(["hacer clic en «Ir a pagar» en la página web"]);
    expect(live.ran).toEqual(["web_clic:w181", "web_pasos:"]);

    // Herramientas: emitir siempre; enviar, salvo en «mínimo»; subir un archivo, solo en «todo».
    const tools = [use("b", "emitir_venta_sii", { venta: "V-1", confirmar: true }), use("c", "enviar_correo", { para: "a@b.cl" }), use("d", "whatsapp_enviar", { chat: "Ana" }), use("e", "web_subir", { elemento: "w1", archivo: "a.pdf" }), use("f", "registrar_ventas_mercadolibre", {})];
    const count = async (level: "minimo" | "envios" | "todo") => (await run(level, tools)).asked.length;
    expect(await count("minimo")).toBe(1);
    expect(await count("envios")).toBe(3);
    expect(await count("todo")).toBe(5);
  });

  it("la memoria se escribe directo solo si la persona lo pidió en su mensaje", async () => {
    const use1 = [use("a", "memoria", { anotar: "La garantía va desmarcada", _pedido: true })];
    for (const [said, direct] of [["recuerda que la garantía va siempre desmarcada", true], ["anota esta tarea: llamar al cliente", true], ["desde ahora el contenido es Datalogger", true], ["revisa los correos de hoy", false], ["haz el envío 51", false]] as const) {
      const h = harness([reply(use1, "tool_use"), reply([{ type: "text", text: "Listo." }])]);
      await runAssistant({ ...h.input, text: said }, h.deps);
      // Lo que diga el modelo en «_pedido» no cuenta: lo decide el mensaje de la persona.
      expect(h.ran[0]!.args._pedido, said).toBe(direct);
      expect(h.asked).toEqual([]);
    }
    expect(pickGroups("recuerda que la garantía va desmarcada")).toContain("memoria");
    expect(pickGroups("¿cuánto vendí hoy?")).not.toContain("memoria");
  });

  it("en el nivel «todo», un clic que compromete algo o cuyo rótulo no se conoce se confirma", async () => {
    const labels = new Map<string, string>();
    webLabels("[w3] botón «Buscar»\n[w4] botón «Pagar ahora»\n[w5] campo «RUT» = «1-9»", labels);
    expect([...labels]).toEqual([["w3", "Buscar"], ["w4", "Pagar ahora"], ["w5", "RUT"]]);

    const page = "[w3] botón «Buscar»\n[w4] botón «Pagar ahora»";
    const h = harness([
      reply([use("a", "web_abrir", { direccion: "https://x.cl" })], "tool_use"),
      reply([use("b", "web_clic", { elemento: "w3" }), use("c", "web_clic", { elemento: "w4" }), use("d", "web_clic", { elemento: "w99" })], "tool_use"),
      reply([{ type: "text", text: "Hecho." }]),
    ], { exec: async (name, args) => { h.ran.push({ name, args }); return { content: [{ type: "text", text: page }] }; }, confirm: async (a) => { h.asked.push(String(a.args.elemento)); return false; } });
    await runAssistant({ ...h.input, text: "abre el sitio", confirm: "todo" }, h.deps);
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
    await runAssistant({ ...p.input, text: "abre el sitio", confirm: "todo" }, p.deps);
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

  it("cuando la conversación pesa mucho, resume los resultados viejos de la tarea y deja las recetas", async () => {
    const big = "x".repeat(6000);
    const heavy = (c: AssistantBlock[]): AssistantReply => ({ ...reply(c, "tool_use"), input_tokens: 2000, cache_read_tokens: COMPACT_AT });
    const script = [
      reply([use("t1", "receta", { nombre: RECIPE_NAMES[0] })], "tool_use"), reply([use("t2", "listar_ventas")], "tool_use"), reply([use("t3", "listar_ventas")], "tool_use"),
      reply([use("t4", "listar_ventas")], "tool_use"), reply([use("t5", "listar_ventas")], "tool_use"), reply([use("t6", "listar_ventas")], "tool_use"),
      heavy([use("t7", "listar_ventas")]), heavy([use("t8", "listar_ventas")]), heavy([use("t9", "listar_ventas")]), reply([{ type: "text", text: "Listo." }]),
    ];
    const h = harness(script, { exec: async () => ({ content: [{ type: "text", text: big }] }) });
    const r = await runAssistant(h.input, h.deps);
    // Una sola vez, aunque los pasos siguientes sigan sobre el umbral: resumir en cada paso saldría más caro.
    expect(r.compactions).toBe(1);
    const results = h.sent[7]!.messages.flatMap((m) => (typeof m.content === "string" ? [] : m.content)).filter((b) => b.type === "tool_result");
    const len = (id: string) => { const b = results.find((x) => x.type === "tool_result" && x.tool_use_id === id); return b && b.type === "tool_result" ? b.content.length : -1; };
    // La receta y los cuatro resultados más recientes quedan completos; lo anterior, resumido.
    expect(len("t1")).toBeGreaterThan(1000);
    expect(len("t2")).toBeLessThan(700);
    expect(len("t3")).toBeLessThan(700);
    for (const id of ["t4", "t5", "t6", "t7"]) expect(len(id)).toBe(6000);
    // Antes de pasar el umbral no se toca nada (resumir obliga a pagar la caché de nuevo).
    expect(h.sent[6]!.messages.flatMap((m) => (typeof m.content === "string" ? [] : m.content)).filter((b) => b.type === "tool_result" && b.content.length < 700).length).toBe(0);
  });

  it("shrinkRun y trimHistory no rompen los pares de herramienta y resultado", () => {
    const turn = (n: number, size: number): AssistantMessage[] => [
      { role: "user", content: `pedido ${n}` }, { role: "assistant", content: [use(`u${n}`, "listar_ventas")] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: `u${n}`, content: "y".repeat(size) }] }, { role: "assistant", content: [{ type: "text", text: `respuesta ${n}` }] },
    ];
    const history = [...turn(1, 30000), ...turn(2, 20000), ...turn(3, 20000)];
    const kept = trimHistory(history, 45000);
    expect(kept[0]!.content as string).toMatch(/^\[NÚCLEO: la parte anterior de esta conversación se omitió por larga/);
    expect(kept[0]!.content as string).toMatch(/pedido 2$/);
    expect(kept.length).toBe(8);
    expect(trimHistory(history, 500000)).toBe(history);
    // El último pedido se conserva aunque solo él pase del tope.
    expect(trimHistory(history, 1000).length).toBe(4);
    const msgs = turn(1, 3000);
    expect(shrinkRun(msgs, 0)).toBe(1);
    expect(shrinkRun(msgs, 0)).toBe(0);
  });

  it("un mensaje desde una respuesta guardada se arma antes de confirmar: la persona aprueba el texto real", async () => {
    const seen: Record<string, unknown>[] = [];
    const h = harness([reply([use("t1", "whatsapp_enviar", { chat: "Lily", respuesta: "horario-retiro", datos: { cliente: "Lily" } })], "tool_use"), reply([{ type: "text", text: "Enviado." }])], {
      expand: async (_n, a) => ({ chat: a.chat, texto: "Hola Lily: tu pedido está listo." }),
      confirm: async (c) => { seen.push(c.args); return true; },
    });
    await runAssistant(h.input, h.deps);
    expect(seen).toEqual([{ chat: "Lily", texto: "Hola Lily: tu pedido está listo." }]);
    expect(h.ran).toEqual([{ name: "whatsapp_enviar", args: { chat: "Lily", texto: "Hola Lily: tu pedido está listo." } }]);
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
