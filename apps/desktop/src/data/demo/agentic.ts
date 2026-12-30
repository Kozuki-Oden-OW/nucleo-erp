// NÚCLEO Agéntico en la demostración: la misma forma que el programa de verdad (política, bandeja,
// misiones con sus pasos, Director, objetivos y memoria), en memoria y sin enviar nada.
import { parseHours } from "./team";
import { AppError } from "../backend";
import type {
  AgentEvent, AgentGoal, AgentGoalInput, AgentPolicy, AgentPolicyInput, AgentProfile, AgentProfileInput, AgentsOverview, ApprovalRequest,
  BudgetView, CollectResult, CollectRound, Dashboard, MailTemplate, MemoryInput, MemoryItem, MetricSpec, Mission, MissionEffect, MissionStep, TickReport,
} from "../types";

/** Lo que este módulo necesita del resto de la demostración. */
export interface AgenticHost {
  today(): string;
  collectRound(): Promise<CollectRound>;
  collectSend(uids?: string[] | null): Promise<CollectResult>;
  dashboard(): Promise<Dashboard>;
  /** Cotizaciones enviadas hace tres días o más que siguen sin respuesta. */
  quotesWaiting(): { number: string; customer: string; days: number; total_minor: number }[];
  /** Ventas de la Mesa de pedidos detenidas hace más de dos días, como «VEN-000012 · Cliente · del 10-12 → Emitir la factura». */
  stuckOrders(): Promise<string[]>;
}

const PRESETS: Record<string, Record<string, boolean>> = {
  prudente: { correo: true, whatsapp: true, cobranza: true, compra: true },
  equilibrado: { correo: true, whatsapp: true, cobranza: false, compra: true },
  autonomo: { correo: false, whatsapp: false, cobranza: false, compra: false },
};

export const DEMO_METRICS: MetricSpec[] = [
  { id: "cobranza.vencido", name: "Plata vencida por cobrar", unit: "pesos", direction: "bajar", template: "cobranza" },
  { id: "cotizaciones.sin_respuesta", name: "Cotizaciones sin respuesta", unit: "cantidad", direction: "bajar", template: "seguimiento" },
  { id: "stock.por_agotarse", name: "Productos por agotarse", unit: "cantidad", direction: "bajar", template: "reposicion" },
  { id: "pedidos.sin_venta", name: "Órdenes de compra sin venta", unit: "cantidad", direction: "bajar", template: "pedidos" },
  { id: "ventas.mes", name: "Ventas del mes", unit: "pesos", direction: "subir", template: "" },
];

type Spec = Pick<AgentProfile, "id" | "name" | "purpose" | "flows" | "tools" | "recipe" | "evaluated" | "stage" | "parts">;
const CATALOG: Spec[] = [
  { id: "cobranza", name: "Cobranza", purpose: "Recuerda a los clientes lo que deben, con la plantilla del negocio y sin repetir.", flows: ["cobranza"], tools: ["ronda_cobranza", "enviar_cobranza"], recipe: "docs/recetas/misiones-y-agentes.md", evaluated: true, stage: "operativo", parts: [] },
  { id: "comercial", name: "Comercial", purpose: "Vuelve a escribir a quien recibió una cotización y no respondió.", flows: ["seguimiento"], tools: ["listar_cotizaciones", "enviar_correo"], recipe: "docs/recetas/misiones-y-agentes.md", evaluated: true, stage: "operativo", parts: ["clientes"] },
  { id: "reposicion", name: "Inventario", purpose: "Detecta lo que se va a agotar y deja las órdenes de compra en borrador.", flows: ["reposicion"], tools: ["buscar_productos"], recipe: "docs/recetas/misiones-y-agentes.md", evaluated: true, stage: "operativo", parts: ["inventario"] },
  { id: "correo", name: "Correo", purpose: "Lee la bandeja y propone respuestas.", flows: [], tools: ["correo_bandeja", "correo_responder"], recipe: "docs/recetas/pasada-diaria.md", evaluated: false, stage: "operativo", parts: ["correos"] },
  { id: "whatsapp", name: "WhatsApp", purpose: "Responde consultas con las respuestas guardadas.", flows: [], tools: ["whatsapp_chats", "whatsapp_enviar"], recipe: "docs/recetas/whatsapp-consultas-y-respuestas.md", evaluated: false, stage: "operativo", parts: ["whatsapp"] },
  { id: "pedidos", name: "Pedidos", purpose: "Vigila que ningún pedido se quede esperando: órdenes de compra que llegan por correo sin venta, pedidos en borrador y ventas detenidas. Entrega la siguiente acción de cada uno; no crea ventas ni factura.", flows: ["pedidos"], tools: ["mesa_pedidos"], recipe: "docs/recetas/mesa-de-pedidos.md", evaluated: true, stage: "operativo", parts: ["tiendas", "pedidos"] },
  { id: "despacho", name: "Despacho", purpose: "Prepara los envíos y avisa al cliente.", flows: [], tools: ["despachar_venta", "avisar_pedido"], recipe: "docs/recetas/despachar-una-venta.md", evaluated: false, stage: "operativo", parts: ["envios"] },
  { id: "caja", name: "Caja y banco", purpose: "Cuadra los movimientos del banco con lo registrado.", flows: [], tools: ["conciliacion_banco"], recipe: "docs/recetas/cobranza-y-banco.md", evaluated: false, stage: "operativo", parts: ["banco", "tarjetas"] },
  { id: "impuestos", name: "Impuestos", purpose: "Prepara el IVA del mes y avisa lo que falta.", flows: [], tools: ["resumen_negocio"], recipe: "docs/recetas/cierre-diario.md", evaluated: false, stage: "operativo", parts: ["sii"] },
];

const TEMPLATES: Record<string, { agent: string; title: string; kind: string; steps: [string, string, string][] }> = {
  cobranza: { agent: "cobranza", title: "Cobrar lo vencido", kind: "cobranza", steps: [["cobranza.ronda", "Revisar quién debe", "interno"], ["cobranza.aprobar", "Pedir tu aprobación", "aprobacion"], ["cobranza.enviar", "Enviar los recordatorios", "externo"], ["cobranza.cerrar", "Anotar la ronda", "operacion"], ["cobranza.verificar", "Comprobar que cuadra", "interno"]] },
  seguimiento: { agent: "comercial", title: "Seguir las cotizaciones sin respuesta", kind: "correo", steps: [["seguimiento.buscar", "Buscar cotizaciones sin respuesta", "interno"], ["seguimiento.aprobar", "Pedir tu aprobación", "aprobacion"], ["seguimiento.enviar", "Enviar los correos de seguimiento", "externo"], ["seguimiento.anotar", "Anotar el seguimiento", "operacion"], ["seguimiento.verificar", "Comprobar que cuadra", "interno"]] },
  reposicion: { agent: "reposicion", title: "Reponer lo que se agota", kind: "compra", steps: [["reposicion.cobertura", "Calcular cuánto dura el stock", "interno"], ["reposicion.caja", "Revisar la caja", "interno"], ["reposicion.aprobar", "Pedir tu aprobación", "aprobacion"], ["reposicion.ordenes", "Dejar las órdenes en borrador", "operacion"], ["reposicion.verificar", "Comprobar que cuadra", "interno"]] },
  pedidos: { agent: "pedidos", title: "Revisar los pedidos que esperan", kind: "", steps: [["pedidos.revisar", "Buscar OC sin venta, pedidos en borrador y ventas detenidas", "interno"], ["pedidos.informe", "Dejar la lista con la siguiente acción de cada pedido", "interno"]] },
};

const EVENT_OF: Record<string, [string, string]> = { "cobranza.vencida": ["cobranza", "cobranza"], "cotizacion.sin_respuesta": ["seguimiento", "comercial"], "stock.bajo": ["reposicion", "reposicion"], "pedido.detenido": ["pedidos", "pedidos"] };
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const bad = (m: string) => new AppError("validacion", m);

export class DemoAgentic {
  private policy: AgentPolicy = { paused: false, profile: "prudente", ask: { ...PRESETS.prudente }, inherited: false, hours: { enabled: true, from: "08:30", to: "18:00", weekdays_only: false }, updated_by: null, updated_at: null };
  private profiles: Record<string, { enabled: boolean; autonomy: string; budget_cents: number; hours: string }> = {};
  private requests: ApprovalRequest[] = [];
  private missions: Mission[] = [];
  private events: AgentEvent[] = [];
  private goals: (AgentGoal & { id: number })[] = [];
  private memory: MemoryItem[] = [];
  private followup: MailTemplate = { subject: "Seguimiento de la cotización {numero}", body: "Hola {cliente}:\n\nTe escribo por la cotización {numero} que te enviamos el {fecha}. ¿Pudiste revisarla? Quedo atento a cualquier duda.\n\nSaludos,\n{empresa}" };
  private seq = 1;
  /** Lo que encontró cada misión, para ejecutarlo después de la aprobación. */
  private found: Record<number, { count: number; detail: string; title: string }> = {};

  constructor(private host: AgenticHost) {}

  private now() { return new Date().toISOString(); }
  private profileOf(a: Spec): AgentProfile {
    const p = this.profiles[a.id];
    const decided = this.requests.filter((r) => r.agent === a.id && (r.status === "aprobada" || r.status === "rechazada")).reverse();
    const approved = decided.filter((r) => r.status === "aprobada").length;
    let streak = 0;
    for (const r of decided) { if (r.status !== "aprobada") break; streak++; }
    const autonomy = p?.autonomy ?? "aprobacion";
    return {
      ...a, enabled: p?.enabled ?? false, autonomy, budget_cents: p?.budget_cents ?? 0, configured: !!p, hours: p?.hours ?? "", can_go_alone: a.evaluated,
      missions_done: this.missions.filter((m) => m.agent === a.id && m.status === "terminada" && !m.shadow).length,
      approved, rejected: decided.length - approved, streak,
      suggestion: autonomy === "aprobacion" && a.evaluated && streak >= 10 ? `Llevas ${streak} aprobaciones seguidas sin rechazar nada de ${a.name}: podrías dejarlo trabajar solo en lo rutinario.`
        : p?.enabled && !p.hours && a.parts.length && !a.flows.length ? "Está encendido pero sin horas: elige a qué hora trabaja, por ejemplo 08:45 y 14:00."
        : autonomy === "propone" && a.flows.length ? "Está en modo sombra: anota lo que haría sin hacerlo. Cuando te convenza, pásalo a «con tu aprobación»." : null,
    };
  }

  async metric(id: string): Promise<number> {
    if (id === "cobranza.vencido") return (await this.host.dashboard()).receivable_overdue_minor;
    if (id === "ventas.mes") return (await this.host.dashboard()).month_sales_minor;
    if (id === "cotizaciones.sin_respuesta") return this.host.quotesWaiting().length;
    if (id === "stock.por_agotarse") return (await this.host.dashboard()).low_stock.length;
    if (id === "pedidos.sin_venta") return 0;
    throw bad(`Indicador desconocido: ${id}.`);
  }

  private async goalView(g: AgentGoal & { id: number }): Promise<AgentGoal> {
    const current = await this.metric(g.metric);
    const span = g.direction === "bajar" ? g.baseline - g.target : g.target - g.baseline;
    const done = g.direction === "bajar" ? g.baseline - current : current - g.baseline;
    const ok = g.direction === "bajar" ? current <= g.target : current >= g.target;
    const { id: _id, ...rest } = g;
    return { ...rest, current, progress: span <= 0 ? (ok ? 100 : 0) : Math.max(0, Math.min(100, Math.floor((done * 100) / span))) };
  }

  hoursWait(): string | null {
    const h = this.policy.hours;
    if (!h.enabled) return null;
    const d = new Date();
    const hhmm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const dayOk = (w: number) => !h.weekdays_only || (w >= 1 && w <= 5);
    if (dayOk(d.getDay()) && hhmm >= h.from && hhmm < h.to) return null;
    let add = dayOk(d.getDay()) && hhmm < h.from ? 0 : 1;
    while (!dayOk((d.getDay() + add) % 7)) add++;
    const open = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
    return `${open.getFullYear()}-${String(open.getMonth() + 1).padStart(2, "0")}-${String(open.getDate()).padStart(2, "0")} ${h.from}`;
  }

  async overview(): Promise<AgentsOverview> {
    const active = this.missions.filter((m) => ["en_curso", "espera_aprobacion", "pausada"].includes(m.status));
    const rest = this.missions.filter((m) => !active.includes(m)).slice(-30).reverse();
    return {
      policy: structuredClone(this.policy), hours_wait: this.hoursWait(),
      pending: this.requests.filter((r) => r.status === "pendiente").reverse(),
      missions: structuredClone([...active.slice().reverse(), ...rest]),
      agents: CATALOG.map((a) => this.profileOf(a)),
      events: this.events.filter((e) => e.status === "nuevo").map((e) => ({ ...e, agent_enabled: !!this.profiles[e.agent]?.enabled })).reverse(),
      goals: await Promise.all(this.goals.filter((g) => g.status !== "archivado").map((g) => this.goalView(g))),
      unknown_effects: [], memory_proposed: this.memory.filter((m) => m.status === "propuesta").length, metrics: DEMO_METRICS, budget: this.budget(),
    };
  }

  budget(): BudgetView {
    return { month: this.host.today().slice(0, 7), budget_nano: 0, spent_nano: 0, held_nano: 0, usd_clp: 950, by_agent: [], not_measured: "Aquí está lo que gasta el asistente de NÚCLEO con tu llave. Lo que haces con Claude (la extensión) corre por tu plan de Claude y no se mide aquí." };
  }

  policySet(input: AgentPolicyInput): AgentPolicy {
    if (!["prudente", "equilibrado", "autonomo", "personalizado"].includes(input.profile)) throw bad(`Perfil desconocido: ${input.profile}.`);
    const h = input.hours ?? this.policy.hours;
    if (!/^\d\d:\d\d$/.test(h.from) || !/^\d\d:\d\d$/.test(h.to) || h.from >= h.to) throw bad("El horario de envío va como HH:MM y la apertura es antes del cierre (por ejemplo, de 08:30 a 18:00).");
    const ask = PRESETS[input.profile] ?? { ...PRESETS.prudente, ...(input.ask ?? {}) };
    this.policy = { ...this.policy, profile: input.profile, ask: { ...ask }, hours: { ...h }, inherited: false, updated_by: "demo", updated_at: this.now() };
    return structuredClone(this.policy);
  }
  pause(paused: boolean): AgentPolicy { this.policy = { ...this.policy, paused, updated_by: "demo", updated_at: this.now() }; return structuredClone(this.policy); }

  profileSet(input: AgentProfileInput): AgentProfile {
    const a = CATALOG.find((x) => x.id === input.agent);
    if (!a) throw new AppError("no_encontrado", `No se encontró el especialista «${input.agent}».`);
    if (!["propone", "aprobacion", "solo"].includes(input.autonomy)) throw bad(`Autonomía desconocida: ${input.autonomy}.`);
    if (input.enabled && a.flows.length === 0 && a.parts.length === 0) throw bad(`${a.name} todavía no tiene un flujo propio: por ahora ese trabajo lo hace el asistente cuando se lo pides.`);
    if (input.autonomy === "solo" && !a.evaluated) throw bad(`${a.name} todavía no se gana trabajar solo: necesita 10 propuestas seguidas aprobadas sin corregir. Mientras tanto puede proponer o trabajar con tu aprobación.`);
    if (input.hours && !a.parts.length) throw bad(`${a.name} no trabaja en turnos: actúa cuando hay algo vencido.`);
    this.profiles[a.id] = { enabled: input.enabled, autonomy: input.autonomy, budget_cents: Math.max(0, input.budget_cents), hours: input.hours === undefined || input.hours === null ? this.profiles[a.id]?.hours ?? "" : parseHours(input.hours) };
    return this.profileOf(a);
  }

  approvals(onlyPending = true): ApprovalRequest[] { return structuredClone(this.requests.filter((r) => !onlyPending || r.status === "pendiente").reverse()); }

  private mission(id: number): Mission {
    const m = this.missions.find((x) => x.id === id);
    if (!m) throw new AppError("no_encontrado", "No se encontró la misión.");
    return m;
  }
  private step(m: Mission, effect: string): MissionStep | undefined { return m.steps.find((s) => s.effect === effect || s.kind.endsWith(`.${effect}`)); }
  private finish(m: Mission, status: string, summary: string, rest: string) {
    for (const s of m.steps) if (s.status !== "hecho") { s.status = rest; s.finished_at = this.now(); }
    m.status = status; m.summary = summary; m.status_note = null; m.finished_at = this.now(); m.updated_at = this.now();
  }

  private async find(m: Mission): Promise<{ count: number; detail: string; title: string } | string> {
    if (m.template === "cobranza") {
      const round = await this.host.collectRound();
      if (!round.mail_ready) throw bad("Configura primero el correo de la empresa (Configuración → Integraciones → Correo).");
      const ready = round.items.filter((i) => i.state === "listo");
      if (ready.length === 0) return "No hay clientes con deuda vencida a los que hoy les toque un recordatorio.";
      return { count: ready.length, title: `Enviar ${ready.length} recordatorio(s) de cobro por ${pesos(ready.reduce((a, i) => a + i.total_minor, 0))}`, detail: ready.map((i) => `- ${i.customer_name}: ${pesos(i.total_minor)} (${i.max_days_late} días de atraso) → ${i.email ?? ""}`).join("\n") };
    }
    if (m.template === "seguimiento") {
      const q = this.host.quotesWaiting();
      if (q.length === 0) return "No hay cotizaciones enviadas hace 3 día(s) o más que sigan sin respuesta.";
      return { count: q.length, title: `Enviar ${q.length} correo(s) de seguimiento de cotizaciones`, detail: q.map((x) => `- ${x.number} · ${x.customer} · ${pesos(x.total_minor)} · hace ${x.days} días`).join("\n") };
    }
    if (m.template === "pedidos") {
      const stuck = (await this.host.stuckOrders()).slice(0, 20);
      if (stuck.length === 0) return "Todo al día: no hay OC sin venta, pedidos en borrador ni ventas detenidas.";
      return { count: stuck.length, title: `${stuck.length} venta(s) detenida(s)`, detail: stuck.map((x) => `- ${x}`).join("\n") };
    }
    const low = (await this.host.dashboard()).low_stock;
    if (low.length === 0) return "El stock de todo lo que se vende cubre 30 días o más: no hay nada que reponer.";
    return { count: low.length, title: `Dejar órdenes de compra en borrador para ${low.length} producto(s)`, detail: `${low.map((p) => `- ${p.name}: quedan ${p.on_hand_milli / 1000}`).join("\n")}\n\nLas órdenes quedan EN BORRADOR: no se envían al proveedor ni se paga nada.` };
  }

  private async advance(m: Mission): Promise<void> {
    if (this.policy.paused) { m.status_note = "Los agentes están en pausa: reanúdalos en Agentes."; return; }
    const t = TEMPLATES[m.template]!;
    const first = m.steps[0]!;
    if (first.status !== "hecho") {
      const got = await this.find(m);
      if (typeof got === "string") { this.finish(m, "terminada", got, "omitido"); first.status = "hecho"; return; }
      this.found[m.id] = got;
      first.status = "hecho"; first.finished_at = this.now(); first.result = { resumen: got.title };
      for (const s of m.steps) if (s.effect === "interno" && s.seq < (this.step(m, "aprobacion")?.seq ?? 0)) { s.status = "hecho"; s.finished_at = this.now(); }
    }
    const got = this.found[m.id]!;
    if (m.template === "pedidos") { this.finish(m, "terminada", `Pedidos que esperan (${got.title}):\n${got.detail}`, "hecho"); return; }
    if (m.shadow) { this.finish(m, "terminada", `En sombra: habría hecho esto y no hizo nada. ${got.title}.`, "omitido"); return; }
    const ap = this.step(m, "aprobacion");
    if (ap && ap.status !== "hecho") {
      const solo = this.profiles[t.agent]?.autonomy === "solo" && !this.policy.ask[t.kind];
      if (!solo) {
        if (!this.requests.some((r) => r.mission_id === m.id && r.status === "pendiente")) {
          this.requests.push({ id: this.seq++, at: this.now(), kind: t.kind, title: got.title, detail: got.detail, origin: "mision", agent: t.agent, mission_id: m.id, step_id: ap.id, requested_by: "demo", status: "pendiente", decided_by: null, decided_at: null, note: null, expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString() });
        }
        ap.status = "espera_aprobacion"; m.status = "espera_aprobacion"; m.updated_at = this.now();
        return;
      }
      ap.status = "hecho"; ap.detail = "política del negocio"; ap.finished_at = this.now();
    }
    let done = got.count;
    if (m.template === "cobranza") { const r = await this.host.collectSend(null); done = r.sent; }
    const what = m.template === "cobranza" ? `Envió ${done} recordatorio(s) de cobro.` : m.template === "seguimiento" ? `Envió ${done} correo(s) de seguimiento (demostración: no salió ningún correo).` : `Dejó en borrador las órdenes de compra de ${done} producto(s) (demostración).`;
    this.finish(m, "terminada", what, "hecho");
  }

  async missionCreate(template: string, _params: Record<string, unknown> = {}, shadow = false, origin = "persona", eventId: number | null = null): Promise<Mission> {
    const t = TEMPLATES[template];
    if (!t) throw bad(`Plantilla de misión desconocida: ${template}. Las que hay: ${Object.keys(TEMPLATES).join(", ")}.`);
    const sh = shadow || this.profiles[t.agent]?.autonomy === "propone";
    const same = this.missions.find((m) => m.template === template && m.shadow === sh && ["en_curso", "espera_aprobacion", "pausada"].includes(m.status));
    if (same) throw bad(`Ya hay una misión igual en curso (N.º ${same.id}: ${same.title}): termínala o cancélala antes de empezar otra.`);
    const id = this.seq++;
    const goal = this.goals.find((g) => g.status === "activo" && DEMO_METRICS.find((x) => x.id === g.metric)?.template === template);
    const m: Mission = {
      id, uid: `mis-${id}`, created_at: this.now(), updated_at: this.now(), template, agent: t.agent, title: t.title, origin, created_by: "demo", shadow: sh, status: "en_curso", status_note: null,
      params: {}, summary: null, event_id: eventId, goal_id: goal?.id ?? null, budget_nano: null, spent_nano: 0, finished_at: null,
      steps: t.steps.map(([kind, title, effect], i) => ({ id: id * 100 + i, seq: i + 1, kind, title, effect, status: "pendiente", result: null, detail: null, attempts: 0, started_at: null, finished_at: null })),
    };
    this.missions.push(m);
    await this.advance(m);
    return structuredClone(m);
  }
  missionGet(id: number): Mission { return structuredClone(this.mission(id)); }
  missionsList(onlyActive = false): Mission[] { return structuredClone(this.missions.filter((m) => !onlyActive || ["en_curso", "espera_aprobacion", "pausada"].includes(m.status)).reverse()); }
  async missionRun(id: number): Promise<Mission> {
    const m = this.mission(id);
    if (m.status === "en_curso") await this.advance(m);
    return structuredClone(m);
  }
  missionCancel(id: number, note = ""): Mission {
    const m = this.mission(id);
    if (!["en_curso", "espera_aprobacion", "pausada"].includes(m.status)) throw bad(`Esa misión ya está ${m.status}.`);
    for (const r of this.requests) if (r.mission_id === id && r.status === "pendiente") r.status = "anulada";
    this.finish(m, "cancelada", note || "Cancelada por la persona.", "omitido");
    return structuredClone(m);
  }
  missionPause(id: number, paused: boolean): Mission {
    const m = this.mission(id);
    if (paused && m.status === "en_curso") m.status = "pausada";
    else if (!paused && m.status === "pausada") m.status = "en_curso";
    m.updated_at = this.now();
    return structuredClone(m);
  }
  missionEffects(_id: number): MissionEffect[] { return []; }

  async approvalDecide(id: number, approve: boolean, note = ""): Promise<ApprovalRequest> {
    const r = this.requests.find((x) => x.id === id);
    if (!r) throw new AppError("no_encontrado", "No se encontró la solicitud.");
    if (r.status !== "pendiente") throw bad(`Esa solicitud ya está ${r.status}.`);
    r.status = approve ? "aprobada" : "rechazada"; r.decided_by = "demo"; r.decided_at = this.now(); r.note = note || null;
    const m = this.missions.find((x) => x.id === r.mission_id);
    if (m) {
      if (approve) {
        const ap = this.step(m, "aprobacion");
        if (ap) { ap.status = "hecho"; ap.finished_at = this.now(); ap.detail = "aprobado por demo"; }
        m.status = "en_curso";
        await this.advance(m);
      } else this.finish(m, "cancelada", `La persona no lo aprobó${note ? `: ${note}` : ""}.`, "omitido");
    }
    return structuredClone(r);
  }

  private async scan(): Promise<AgentEvent[]> {
    const today = this.host.today();
    for (const e of this.events) if (e.status === "nuevo" && !e.at.startsWith(today)) e.status = "descartado";
    const add = (kind: string, title: string, payload: Record<string, unknown>): AgentEvent | null => {
      if (this.events.some((e) => e.kind === kind && e.at.startsWith(today))) return null;
      const [template, agent] = EVENT_OF[kind]!;
      const e: AgentEvent = { id: this.seq++, at: `${today}T${new Date().toISOString().slice(11)}`, kind, title, payload, status: "nuevo", mission_id: null, template, agent, agent_enabled: !!this.profiles[agent]?.enabled };
      this.events.push(e);
      return e;
    };
    const out: (AgentEvent | null)[] = [];
    const round = await this.host.collectRound().catch(() => null);
    if (round && round.ready > 0) out.push(add("cobranza.vencida", `${round.ready} cliente(s) con deuda vencida listos para un recordatorio`, { clientes: round.ready, vencido: round.overdue_minor }));
    const q = this.host.quotesWaiting();
    if (q.length) out.push(add("cotizacion.sin_respuesta", `${q.length} cotización(es) sin respuesta hace 3 días o más`, { cotizaciones: q.length }));
    const stuck = await this.host.stuckOrders();
    if (stuck.length) out.push(add("pedido.detenido", `${stuck.length} pedido(s) detenido(s): ventas sin terminar hace más de 2 días`, { detenidas: stuck.length }));
    const low = (await this.host.dashboard()).low_stock;
    if (low.length) out.push(add("stock.bajo", `${low.length} producto(s) por agotarse`, { productos: low.length }));
    return out.filter((e): e is AgentEvent => !!e);
  }

  async tick(): Promise<TickReport> {
    const report: TickReport = { paused: this.policy.paused, events: [], missions: [], skipped: [], goals_reached: [] };
    if (this.policy.paused) return report;
    report.events = structuredClone(await this.scan());
    for (const e of this.events.filter((x) => x.status === "nuevo" && this.profiles[x.agent]?.enabled)) {
      try { report.missions.push(await this.eventTake(e.id, "evento")); } catch (err) { report.skipped.push(`${e.title}: ${err instanceof Error ? err.message : String(err)}`); }
    }
    for (const g of this.goals.filter((x) => x.status === "activo")) {
      const v = await this.goalView(g);
      if (v.direction === "bajar" ? v.current <= v.target : v.current >= v.target) { g.status = "logrado"; report.goals_reached.push(g.title); }
    }
    return report;
  }
  async eventsList(onlyNew = true): Promise<AgentEvent[]> {
    if (this.events.length === 0) await this.scan();
    return structuredClone(this.events.filter((e) => !onlyNew || e.status === "nuevo").reverse());
  }
  async eventTake(id: number, origin = "persona"): Promise<Mission> {
    const e = this.events.find((x) => x.id === id);
    if (!e) throw new AppError("no_encontrado", "No se encontró el evento.");
    if (e.status !== "nuevo") throw bad("Ese evento ya fue atendido o descartado.");
    const m = await this.missionCreate(e.template, {}, false, origin, e.id);
    e.status = "tomado"; e.mission_id = m.id;
    return m;
  }
  eventDismiss(id: number): void {
    const e = this.events.find((x) => x.id === id && x.status === "nuevo");
    if (!e) throw new AppError("no_encontrado", "No se encontró el evento (o ya fue atendido).");
    e.status = "descartado";
  }

  async goalsList(archived = false): Promise<AgentGoal[]> { return Promise.all(this.goals.filter((g) => archived || g.status !== "archivado").map((g) => this.goalView(g))); }
  async goalSave(input: AgentGoalInput): Promise<AgentGoal> {
    const spec = DEMO_METRICS.find((m) => m.id === input.metric);
    if (!spec) throw bad(`Indicador desconocido: ${input.metric}. Los que NÚCLEO calcula: ${DEMO_METRICS.map((m) => m.id).join(", ")}.`);
    const title = input.title.trim();
    if (!title || title.length > 120) throw bad("El objetivo lleva un nombre de hasta 120 caracteres.");
    if (input.target < 0) throw bad("La meta no puede ser negativa.");
    if (input.due_on && !/^\d{4}-\d\d-\d\d$/.test(input.due_on)) throw bad("La fecha del objetivo va como AAAA-MM-DD.");
    let g = this.goals.find((x) => x.uid === input.uid);
    if (g) Object.assign(g, { title, target: input.target, due_on: input.due_on ?? null, status: "activo" });
    else {
      const id = this.seq++;
      const baseline = await this.metric(spec.id);
      g = { id, uid: `obj-${id}`, title, metric: spec.id, metric_name: spec.name, unit: spec.unit, direction: spec.direction, baseline, target: input.target, current: baseline, progress: 0, due_on: input.due_on ?? null, status: "activo", created_by: "demo", created_at: this.now() };
      this.goals.push(g);
    }
    return this.goalView(g);
  }
  goalArchive(uid: string): void {
    const g = this.goals.find((x) => x.uid === uid);
    if (!g) throw new AppError("no_encontrado", "No se encontró el objetivo.");
    g.status = "archivado";
  }

  private cleanMemory(m: MemoryInput): { kind: string; topic: string; text: string; until: string | null } {
    if (!["regla", "hecho", "preferencia", "aprendizaje"].includes(m.kind)) throw bad(`Tipo de recuerdo desconocido: ${m.kind}.`);
    const text = m.text.replace(/\s+/g, " ").trim();
    if (text.length < 8) throw bad("El recuerdo está vacío o es demasiado corto: escribe una frase completa.");
    if (text.length > 600) throw bad(`El recuerdo tiene ${text.length} caracteres y el máximo es 600: una idea por recuerdo.`);
    if (/(\d[ .-]?){12,}/.test(text)) throw bad("La memoria no guarda números de cuenta, de tarjeta ni claves.");
    const until = (m.valid_until ?? "").trim() || null;
    if (until && !/^\d{4}-\d\d-\d\d$/.test(until)) throw bad("La fecha de vencimiento va como AAAA-MM-DD.");
    return { kind: m.kind, topic: fold(m.topic).slice(0, 40), text, until };
  }
  private memView(m: MemoryItem): MemoryItem { return { ...m, expired: !!m.valid_until && m.valid_until < this.host.today() }; }
  memoryAdd(input: MemoryInput, byAgent = false): MemoryItem {
    const c = this.cleanMemory(input);
    const same = this.memory.find((x) => x.status !== "retirada" && fold(x.text) === fold(c.text));
    if (same) return this.memView(same);
    const m: MemoryItem = { uid: `mem-${this.seq++}`, kind: c.kind, topic: c.topic, text: c.text, source: byAgent ? "agente" : input.from_document ? "documento" : "persona", source_ref: input.source_ref?.trim() || null, author: byAgent ? "demo (Claude)" : "demo", status: byAgent ? "propuesta" : "vigente", valid_from: this.host.today(), valid_until: c.until, expired: false, created_at: this.now(), updated_at: this.now() };
    this.memory.push(m);
    return this.memView(m);
  }
  memoryCorrect(uid: string, input: MemoryInput): MemoryItem {
    const old = this.memory.find((x) => x.uid === uid && x.status !== "retirada");
    if (!old) throw new AppError("no_encontrado", "No se encontró el recuerdo (o ya está retirado).");
    const c = this.cleanMemory(input);
    old.status = "retirada"; old.updated_at = this.now();
    const m: MemoryItem = { ...old, uid: `mem-${this.seq++}`, kind: c.kind, topic: c.topic, text: c.text, source: "correccion", author: "demo", status: "vigente", valid_from: this.host.today(), valid_until: c.until, created_at: this.now(), updated_at: this.now() };
    this.memory.push(m);
    return this.memView(m);
  }
  memoryResolve(uid: string, accept: boolean): MemoryItem {
    const m = this.memory.find((x) => x.uid === uid && x.status === "propuesta");
    if (!m) throw new AppError("no_encontrado", "No se encontró la propuesta (o ya fue resuelta).");
    m.status = accept ? "vigente" : "retirada"; m.updated_at = this.now();
    return this.memView(m);
  }
  memoryRetire(uid: string): void {
    const m = this.memory.find((x) => x.uid === uid && x.status !== "retirada");
    if (!m) throw new AppError("no_encontrado", "No se encontró el recuerdo (o ya está retirado).");
    m.status = "retirada"; m.updated_at = this.now();
  }
  memoryList(status = "", topic = ""): MemoryItem[] {
    const t = fold(topic);
    return this.memory.filter((m) => (status ? m.status === status : m.status !== "retirada") && (!t || m.topic === t)).map((m) => this.memView(m)).reverse();
  }
  memorySearch(query: string, limit = 8): MemoryItem[] {
    const words = fold(query).split(" ").filter((w) => w.length >= 3);
    if (!words.length) return [];
    return this.memory.map((m) => this.memView(m)).filter((m) => m.status === "vigente" && !m.expired)
      .map((m) => ({ m, hits: words.filter((w) => fold(`${m.text} ${m.topic}`).split(" ").some((x) => x.startsWith(w))).length }))
      .filter((x) => x.hits > 0).sort((a, b) => b.hits - a.hits).slice(0, limit).map((x) => x.m);
  }

  followupTemplate(): MailTemplate { return { ...this.followup }; }
  followupTemplateSave(t: MailTemplate): MailTemplate {
    if (!t.subject.trim() || !t.body.trim()) throw bad("La plantilla necesita asunto y texto.");
    this.followup = { subject: t.subject.trim(), body: t.body.trim() };
    return { ...this.followup };
  }
}
