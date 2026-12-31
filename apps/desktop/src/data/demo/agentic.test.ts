// NÚCLEO Agéntico en la demostración: misiones con aprobación, sombra, Director, objetivos y
// memoria, y las herramientas con que Claude y el asistente los usan.
import { describe, expect, it } from "vitest";
import { runTool } from "../../agent/tools";
import { OUT_KIND, pickGroups } from "../../assistant/groups";
import { PROFILES, goalValue, usd } from "../../lib/agentes";
import { DemoBackend } from "./store";

const MAIL = { host: "smtp.titan.email", port: null, security: "tls", username: "ventas@demo.cl", password: "x", from_name: "Demo", from_email: "ventas@demo.cl", reply_to: "", bcc_self: false, agent_send: true };
const say = (r: { content: { text: string }[] }) => r.content.map((c) => c.text).join("\n");

async function ready() {
  const b = new DemoBackend();
  await b.mailSave(MAIL as Parameters<DemoBackend["mailSave"]>[0]);
  return b;
}

describe("NÚCLEO Agéntico (demostración)", () => {
  it("un negocio nuevo pregunta todo, con horario de envío, y los perfiles cambian lo que se pregunta", async () => {
    const b = await ready();
    const o = await b.agentsOverview();
    expect(o.policy.profile).toBe("prudente");
    expect(Object.values(o.policy.ask).every(Boolean)).toBe(true);
    expect(o.policy.hours).toEqual({ enabled: true, from: "08:30", to: "18:00", weekdays_only: false });
    expect(o.agents.filter((a) => a.stage === "operativo").map((a) => a.id).sort()).toEqual(["caja", "cobranza", "comercial", "correo", "despacho", "impuestos", "pedidos", "reposicion", "whatsapp"]);
    expect(o.agents.every((a) => !a.enabled)).toBe(true);
    const p = await b.agentsPolicySet({ profile: "equilibrado" });
    expect(p.ask).toEqual({ correo: true, whatsapp: true, cobranza: false, compra: true });
    await expect(b.agentsPolicySet({ profile: "temerario" })).rejects.toThrow(/Perfil desconocido/);
    await expect(b.agentsPolicySet({ profile: "prudente", hours: { enabled: true, from: "19:00", to: "08:00", weekdays_only: false } })).rejects.toThrow(/HH:MM/);
    // Los perfiles de la pantalla dicen lo mismo que aplica el programa.
    expect(PROFILES.find((x) => x.value === "equilibrado")?.ask).toEqual(p.ask);
    // Los que trabajan en turnos llevan sus horas, y «solo» se gana.
    expect(await b.agentsProfileSet({ agent: "correo", enabled: true, autonomy: "aprobacion", budget_cents: 0, hours: "14:00, 8:45" })).toMatchObject({ enabled: true, hours: "08:45,14:00", parts: ["correos"] });
    expect((await b.agentsProfileSet({ agent: "correo", enabled: true, autonomy: "propone", budget_cents: 0 })).hours).toBe("08:45,14:00");
    await expect(b.agentsProfileSet({ agent: "cobranza", enabled: true, autonomy: "aprobacion", budget_cents: 0, hours: "09:00" })).rejects.toThrow(/no trabaja en turnos/);
    await expect(b.agentsProfileSet({ agent: "caja", enabled: false, autonomy: "solo", budget_cents: 0 })).rejects.toThrow(/no se gana trabajar solo/);
  });

  it("una misión de cobranza espera la aprobación y recién entonces envía; rechazada, no sale nada", async () => {
    const b = await ready();
    const round = await b.collectRound();
    expect(round.ready).toBeGreaterThan(0);
    const before = (await b.mailLog()).length;
    const m = await b.missionCreate("cobranza");
    expect(m.status).toBe("espera_aprobacion");
    expect((await b.mailLog()).length).toBe(before);
    const [req] = await b.agentsApprovals();
    expect(req?.kind).toBe("cobranza");
    expect(req?.title).toContain(`${round.ready} recordatorio(s)`);
    // No se puede empezar otra igual mientras esta sigue abierta.
    await expect(b.missionCreate("cobranza")).rejects.toThrow(/ya hay una misión igual/i);
    await b.agentsApprovalDecide(req!.id, true);
    const done = await b.missionGet(m.id);
    expect(done.status).toBe("terminada");
    expect(done.summary).toContain("recordatorio(s) de cobro");
    expect((await b.mailLog()).length).toBe(before + round.ready);
    await expect(b.agentsApprovalDecide(req!.id, true)).rejects.toThrow(/ya está aprobada/);

    const other = await ready();
    const m2 = await other.missionCreate("cobranza");
    const [r2] = await other.agentsApprovals();
    await other.agentsApprovalDecide(r2!.id, false, "todavía no");
    expect((await other.missionGet(m2.id)).status).toBe("cancelada");
    expect((await other.mailLog()).length).toBe(0);
  });

  it("en sombra anota lo que haría; trabajando solo y sin preguntar, lo hace; en pausa, nada avanza", async () => {
    const b = await ready();
    const shadow = await b.missionCreate("cobranza", {}, true);
    expect(shadow.status).toBe("terminada");
    expect(shadow.shadow).toBe(true);
    expect(shadow.summary).toContain("En sombra");
    expect((await b.mailLog()).length).toBe(0);
    expect(await b.agentsApprovals()).toHaveLength(0);
    // Solo + política que no pregunta por la cobranza: sale sin pasar por la bandeja.
    await b.agentsPolicySet({ profile: "equilibrado" });
    await b.agentsProfileSet({ agent: "cobranza", enabled: true, autonomy: "solo", budget_cents: 0 });
    const auto = await b.missionCreate("cobranza");
    expect(auto.status).toBe("terminada");
    expect((await b.mailLog()).length).toBeGreaterThan(0);
    // En pausa una misión nueva no avanza.
    await b.agentsPause(true);
    const held = await b.missionCreate("reposicion");
    expect(held.status).toBe("en_curso");
    expect(held.status_note).toContain("pausa");
    expect((await b.agentsTick()).paused).toBe(true);
  });

  it("el Director anota lo que encuentra una vez y pone a trabajar al especialista encendido", async () => {
    const b = await ready();
    const first = await b.agentsTick();
    expect(first.events.map((e) => e.kind)).toContain("cobranza.vencida");
    expect(first.missions).toHaveLength(0);
    expect((await b.agentsTick()).events).toHaveLength(0);
    await b.agentsProfileSet({ agent: "cobranza", enabled: true, autonomy: "aprobacion", budget_cents: 0 });
    const second = await b.agentsTick();
    expect(second.missions.map((m) => [m.template, m.origin, m.status])).toEqual([["cobranza", "evento", "espera_aprobacion"]]);
    expect((await b.agentsOverview()).pending).toHaveLength(1);
    expect((await b.agentsTick()).missions).toHaveLength(0);
  });

  it("los objetivos parten del valor de hoy y la memoria distingue lo que dice la persona de lo que propone el agente", async () => {
    const b = await ready();
    const overdue = (await b.dashboard()).receivable_overdue_minor;
    const g = await b.goalSave({ title: "Bajar la plata vencida", metric: "cobranza.vencido", target: Math.floor(overdue / 2) });
    expect([g.baseline, g.current, g.progress, g.direction]).toEqual([overdue, overdue, 0, "bajar"]);
    await expect(b.goalSave({ title: "X", metric: "ganas", target: 1 })).rejects.toThrow(/Indicador desconocido/);
    await b.goalSave({ uid: g.uid, title: g.title, metric: g.metric, target: overdue + 1 });
    expect((await b.agentsTick()).goals_reached).toEqual(["Bajar la plata vencida"]);

    const rule = await b.memoryAdd({ kind: "regla", topic: "Correo", text: "Los correos a clientes salen solo de 8:30 a 18:00." });
    expect([rule.status, rule.source, rule.topic]).toEqual(["vigente", "persona", "correo"]);
    await expect(b.memoryAdd({ kind: "regla", topic: "", text: "Cuenta 1234 5678 9012 3456" })).rejects.toThrow(/no guarda números/);
    // Lo que anota el agente con su herramienta queda como propuesta y no aparece al buscar.
    const pass = await b.agentCallBegin("memoria_negocio", {});
    const r = await runTool(b, "ver", "memoria_negocio", { proponer: { tipo: "aprendizaje", tema: "envios", texto: "Los pedidos con verificación de puntos no se despachan hasta verificar." } });
    await b.agentCallEnd(pass, true);
    expect(say(r)).toContain("Quedó como propuesta");
    expect(say(await runTool(b, "ver", "memoria_negocio", { buscar: "verificación puntos" }))).toContain("No hay nada vigente");
    expect(say(await runTool(b, "ver", "memoria_negocio", { buscar: "a qué hora salen los correos" }))).toContain("8:30 a 18:00");
    const [proposal] = await b.memoryList("propuesta");
    await b.memoryResolve(proposal!.uid, true);
    expect(say(await runTool(b, "ver", "memoria_negocio", { tema: "envios" }))).toContain("verificación de puntos");
    const fixed = await b.memoryCorrect(rule.uid, { kind: "regla", topic: "correo", text: "Los correos a clientes salen de lunes a viernes, de 8:30 a 18:00." });
    expect(fixed.source).toBe("correccion");
    expect(await b.memorySearch("correos clientes")).toHaveLength(1);
  });

  it("Claude y el asistente usan las misiones con sus herramientas, sin poder aprobar", async () => {
    const b = await ready();
    // Empezar una misión pide «Acceso completo».
    expect((await runTool(b, "borradores", "crear_mision", { plantilla: "cobranza" })).isError).toBe(true);
    const made = say(await runTool(b, "completo", "crear_mision", { plantilla: "cobranza" }));
    expect(made).toMatch(/Misión N\.º \d+ · Cobrar lo vencido · espera aprobacion/);
    expect(made).toContain("Agentes → Por aprobar");
    const state = say(await runTool(b, "ver", "agentes_estado", {}));
    expect(state).toContain("Esperan la aprobación de la persona");
    expect(state).toContain("Horario de envío de los agentes: 08:30 a 18:00");
    const id = Number(/N\.º (\d+)/.exec(made)![1]);
    expect(say(await runTool(b, "ver", "misiones", { mision: id }))).toContain("No la reintentes");
    // «continuar» no salta la aprobación.
    expect(say(await runTool(b, "completo", "seguir_mision", { mision: id, accion: "continuar" }))).toContain("Sigue esperando a la persona");
    expect((await b.mailLog()).length).toBe(0);
    expect(say(await runTool(b, "completo", "seguir_mision", { mision: id, accion: "cancelar", motivo: "lo pidió la persona" }))).toContain("cancelada");
    expect(say(await runTool(b, "ver", "misiones", {}))).toContain("No hay misiones activas");
  });

  it("pedidos informa lo detenido sin crear ventas ni pedir aprobación", async () => {
    const b = await ready();
    const before = (await b.listSales({})).length;
    const m = await b.missionCreate("pedidos");
    expect(m.status).toBe("terminada");
    expect(m.summary ?? "").toMatch(/Pedidos que esperan|Todo al día/);
    expect(await b.agentsApprovals()).toHaveLength(0);
    expect((await b.listSales({})).length).toBe(before);
    expect(say(await runTool(b, "completo", "crear_mision", { plantilla: "pedidos" }))).toMatch(/Revisar los pedidos que esperan · terminada/);
  });

  it("las herramientas de salida conocen su tipo y el grupo «agentes» entra cuando se habla de misiones", () => {
    expect(OUT_KIND).toMatchObject({ enviar_correo: "correo", whatsapp_enviar: "whatsapp", enviar_cobranza: "cobranza" });
    expect(pickGroups("empieza una misión de cobranza")).toContain("agentes");
    expect(pickGroups("¿cuánto vendí hoy?")).not.toContain("agentes");
    expect(pickGroups("¿hay pedidos detenidos o alguna OC sin venta?")).toContain("agentes");
    expect(usd(12_340_000_000)).toBe("US$12,34");
    expect(goalValue("pesos", 480000)).toBe("$480.000");
    expect(goalValue("cantidad", 7)).toBe("7");
  });
});
