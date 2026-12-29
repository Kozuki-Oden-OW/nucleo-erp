// La pasada completa (D-ASIST-13). La lleva NÚCLEO, no el modelo: NÚCLEO sabe qué partes tiene este
// negocio (correos, WhatsApp, tiendas, banco, tarjetas, pedidos, envíos, SII), consulta él mismo lo
// de cada una y le encarga al modelo una parte a la vez, con todas las herramientas a mano y con las
// reglas y procedimientos del negocio. Una parte que falla no detiene las demás, lo avanzado queda
// guardado y se retoma donde quedó.
//
// En la pasada nada sale del negocio ni se registra dinero: lo que respondería, cobraría, emitiría o
// despacharía queda como propuesta con sus datos completos, y se ejecuta cuando la persona dice que
// sí. Eso lo decide `passGate`, no el modelo.
import { TOOL_DEFS, allowed, type AgentLevel } from "../agent/tools";
import { HARD_STOP, RISKY_CLICK, needsApproval, type WebFlow } from "../agent/webFlow";
import type { AssistantMessage, AssistantPass, AssistantPassProposal, AssistantPassStep, AssistantTool, Backend, ConfirmLevel, DeskOrder, PassProposalKind } from "../data";
import { confirmTool } from "./groups";
import { runAssistant, type LoopDeps, type LoopInput, type ToolText } from "./loop";
import type { RecipeBook } from "./recipes";

/* ───────── Qué tiene este negocio ───────── */

export interface PassSite { name: string; granted: boolean; password: boolean }
export interface PassContext {
  mail: { read: boolean; configured: boolean; boxes: string[] };
  whatsapp: boolean;
  woo: boolean;
  ml: boolean;
  /** Mercado Libre se lee en su portal con un acceso guardado (sin la conexión directa). */
  mlPortal: PassSite | null;
  banks: PassSite[];
  cards: PassSite[];
  couriers: PassSite[];
  /** Cuentas de banco de NÚCLEO que se concilian. */
  accounts: string[];
  sii: boolean;
  /** Días hacia atrás que se miran los correos: desde la última pasada terminada. */
  days: number;
}

const BANKS = /\b(bci|santander|banco|bancoestado|scotiabank|ita[uú]|bice|falabella|security|consorcio|chile\b.*empresa)/i;
const CARDS = /transbank|getnet|klap|tuu|compra ?qu[ií]|sumup/i;
const COURIERS = /blue ?express|bluex|starken|chilexpress|correos ?chile|shipit/i;

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export async function passContext(backend: Backend, today: string): Promise<PassContext> {
  const ok = async <T,>(p: Promise<T>): Promise<T | null> => p.catch(() => null);
  const [mail, br, ml, woo, sii, money, last] = await Promise.all([ok(backend.mailStatus()), ok(backend.browserInfo()), ok(backend.mlStatus()), ok(backend.wooStatus()), ok(backend.siiStatus()), ok(backend.moneyAccounts()), ok(backend.assistantPasses(20))]);
  const sites = (re: RegExp, not?: RegExp): PassSite[] => (br?.accesses ?? []).filter((x) => { const k = `${x.name} ${x.login_url}`; return re.test(k) && !(not?.test(k)); }).map((x) => ({ name: x.name, granted: x.granted_today, password: x.has_password }));
  const done = (last ?? []).find((p) => p.status === "lista");
  return {
    mail: { read: !!mail?.inbox_read, configured: !!mail?.configured, boxes: mail ? [mail.from_email, ...mail.extra_inboxes.map((x) => x.email)].filter(Boolean) : [] },
    whatsapp: !!br?.allowed.some((h) => /whatsapp/i.test(h)),
    woo: !!woo?.connected, ml: !!ml?.connected,
    mlPortal: ml?.connected ? null : sites(/mercado ?libre/i)[0] ?? null,
    banks: sites(BANKS, CARDS), cards: sites(CARDS), couriers: sites(COURIERS),
    accounts: (money ?? []).filter((a) => a.kind === "banco" && !a.archived && !a.por_rendir && !a.channel).map((a) => a.name),
    sii: !!sii?.folios.length,
    days: done ? Math.min(7, Math.max(2, dayDiff(done.day, today) + 1)) : 3,
  };
}

/* ───────── Las partes ───────── */

interface PassPart {
  id: string;
  label: string;
  /** Este negocio todavía no la tiene conectada: no entra en su pasada. */
  absent?(c: PassContext): boolean;
  /** Por qué hoy no se puede. Null = se hace. */
  skip?(c: PassContext): string | null;
  /** Lo que la persona tiene que habilitar para que esta parte quede completa. */
  needs?(c: PassContext): { title: string; detail: string } | null;
  /** Lo que NÚCLEO consulta solo, antes de encargar nada. */
  before(c: PassContext): { tool: string; args: Record<string, unknown> }[];
  /** El encargo. Vacío: la parte la hace NÚCLEO sin el modelo. */
  ask(c: PassContext): string;
  /** Alguna de estas tiene que haberse usado; si no, se le insiste una vez. */
  must?(c: PassContext): string[];
  steps?: number;
}

const blocked = (s: PassSite[]) => s.filter((x) => !x.granted);
const today_ok = (s: PassSite[]) => s.filter((x) => x.granted);
const authorize = (s: PassSite[], what: string) => (blocked(s).length ? { title: `Autoriza por hoy ${blocked(s).map((x) => `«${x.name}»`).join(" y ")}`, detail: `Sin ese permiso no puedo entrar a revisar ${what}. Se da en Configuración → Integraciones → Navegador, con «Autorizar por hoy». Después pulsa «Revisar lo que faltó».` } : null);

export const PASS_PARTS: PassPart[] = [
  {
    id: "inicio", label: "Estado del negocio",
    before: () => [{ tool: "panorama_del_dia", args: {} }, { tool: "estado_permisos", args: {} }],
    ask: () => "",
  },
  {
    id: "tiendas", label: "Tiendas en línea",
    absent: (c) => !c.woo && !c.ml && !c.mlPortal,
    needs: (c) => (c.mlPortal ? authorize([c.mlPortal], "las ventas de Mercado Libre") : null),
    before: (c) => [
      ...(c.woo ? [{ tool: "sincronizar_woocommerce", args: {} }, { tool: "pedidos_woocommerce", args: { limite: 20 } }] : []),
      ...(c.ml ? [{ tool: "sincronizar_mercadolibre", args: {} }] : []),
      ...(c.ml || c.mlPortal ? [{ tool: "pedidos_mercadolibre", args: { limite: 20 } }] : []),
    ],
    ask: (c) => [
      "Revisa las tiendas en línea.",
      "- Qué pedidos nuevos entraron y cuáles quedaron en borrador, por revisar o sin venta: di por qué y propón cómo se resuelve cada uno.",
      "- Mercado Libre: las ventas Full las despacha y las documenta Mercado Libre; no hay nada que hacer con ellas. Las que van por el courier, di su hora límite de despacho si aparece.",
      c.mlPortal?.granted ? `- NÚCLEO no tiene la conexión directa con Mercado Libre: lee las ventas nuevas en su portal con el acceso «${c.mlPortal.name}» (web_ingresar) siguiendo la receta mercadolibre-revision-ventas, solo lo que NÚCLEO no tiene. Propón registrar_ventas_mercadolibre con lo que leas.` : "",
      "- Cancelaciones, reclamos o preguntas de compradores que esperan respuesta: propón la respuesta o pide ayuda.",
    ].filter(Boolean).join("\n"),
    steps: 30,
  },
  {
    id: "correos", label: "Correos",
    absent: (c) => !c.mail.configured,
    skip: (c) => (!c.mail.read ? "falta permitir que se lea la bandeja" : null),
    needs: (c) => (!c.mail.read ? { title: "Permite leer la bandeja de entrada", detail: "Está en Configuración → Integraciones → Correo. Sin eso no puedo revisar los correos de clientes." } : null),
    // Una consulta por casilla: así ninguna deja a otra fuera por largo.
    before: (c) => [...(c.mail.boxes.length > 1 ? c.mail.boxes.map((casilla) => ({ tool: "correo_bandeja", args: { dias: c.days, casilla } })) : [{ tool: "correo_bandeja", args: { dias: c.days } }]), { tool: "correos_enviados", args: { limite: 40 } }],
    ask: (c) => [
      `Revisa los correos de ${c.mail.boxes.length === 1 ? "la casilla" : `las ${c.mail.boxes.length} casillas`} (${c.mail.boxes.join(", ")}). Arriba está la bandeja ya ordenada y lo último que se envió.`,
      "- Por cada correo de un cliente o proveedor que espera algo y no se ha respondido: ábrelo con correo_leer, busca en NÚCLEO lo que haga falta (su venta, stock, precio, cotización, seguimiento, su factura) y deja lista la respuesta con correo_responder, con el texto completo y listo para enviar.",
      "- Si para responder falta un dato o una decisión de la persona, usa proponer con tipo «ayuda»: qué pide el cliente, qué averiguaste y la pregunta concreta.",
      "- Pagos avisados que calzan con una sola venta: propón registrar_cobro. Órdenes de compra o pedidos nuevos: propón la venta o la cotización con sus datos.",
      "- Correos automáticos y publicidad: solo di cuántos hay.",
    ].join("\n"),
    must: () => ["correo_leer", "correo_responder", "proponer", "ver_venta", "registrar_cobro"],
    steps: 40,
  },
  {
    id: "whatsapp", label: "WhatsApp",
    absent: (c) => !c.whatsapp,
    before: () => [{ tool: "whatsapp_chats", args: { limite: 40 } }],
    ask: () => [
      "Revisa WhatsApp. Arriba están los chats recientes.",
      "- Lee con whatsapp_leer cada chat con mensajes sin leer y los de hoy o ayer donde el último mensaje es del cliente. No pidas marcar_leido.",
      "- Por cada uno que espera respuesta, busca en NÚCLEO lo que haga falta y deja listo el mensaje con whatsapp_enviar (una o dos líneas, con el trato que usa el negocio).",
      "- Si falta un dato o una decisión, usa proponer con tipo «ayuda».",
    ].join("\n"),
    steps: 30,
  },
  {
    id: "banco", label: "Banco",
    absent: (c) => !c.accounts.length,
    needs: (c) => (c.banks.length ? authorize(c.banks, "los movimientos del banco") : null),
    before: (c) => c.accounts.slice(0, 2).map((cuenta) => ({ tool: "conciliacion_banco", args: { cuenta } })),
    ask: (c) => [
      "Revisa el banco. Arriba está la conciliación de NÚCLEO.",
      today_ok(c.banks).length
        ? `- Entra con web_ingresar (acceso «${today_ok(c.banks)[0]!.name}»), abre los últimos movimientos o la cartola y guarda los que falten con registrar_movimientos_banco (cuenta «${c.accounts[0] ?? ""}»), tal como aparecen. Es solo lectura: no entres a pagar ni a transferir. Si no sabes cómo llegar, lee la receta navegador-sii-y-banco. Después vuelve a pedir conciliacion_banco.`
        : "- Hoy no hay permiso para entrar al sitio del banco: trabaja con lo que ya está en NÚCLEO y no lo intentes.",
      "- Por cada movimiento pendiente que calza con una venta, un cobro, un gasto o un traspaso: propón conciliar_movimiento_banco con proponer, y en el detalle escribe quién, cuánto, qué fecha y con qué calza.",
      "- Lo que llega de Mercado Pago o Transbank es un traspaso desde su cuenta de canal, no una venta nueva. Un pago que ya está registrado se vincula; no se cobra dos veces.",
      "- Lo que no se sabe qué es: proponer con tipo «ayuda», todos juntos en una sola propuesta.",
    ].join("\n"),
    must: (c) => (today_ok(c.banks).length ? ["web_ingresar", "web_abrir", "registrar_movimientos_banco"] : []),
    steps: 40,
  },
  {
    id: "tarjetas", label: "Transbank y tarjetas",
    absent: (c) => !c.cards.length,
    skip: (c) => (!today_ok(c.cards).length ? "falta «Autorizar por hoy»" : null),
    needs: (c) => authorize(c.cards, "los abonos de las tarjetas"),
    before: () => [],
    ask: (c) => `Revisa los abonos de las tarjetas: entra con web_ingresar (acceso «${today_ok(c.cards)[0]?.name ?? ""}») y lee los abonos de los últimos ${Math.max(7, c.days)} días: fecha, monto, comisión y a qué ventas corresponden. Compáralos con los movimientos del banco y con los cobros con tarjeta de NÚCLEO, y propón lo que falte registrar o conciliar. Es solo lectura.`,
    must: () => ["web_ingresar", "web_abrir", "web_leer"],
    steps: 25,
  },
  {
    id: "pedidos", label: "Pedidos y ventas",
    before: () => ["confirmar", "cobrar", "enviar", "series", "emitir", "avisar"].map((paso) => ({ tool: "mesa_pedidos", args: { paso } })),
    ask: (c) => [
      "Avanza los pedidos. Arriba está cada pedido según lo que le falta.",
      "- Por confirmar: revisa que tengan cliente, productos y monto, y propón confirmar_venta (o di qué les falta).",
      "- Por cobrar: mira si el pago ya apareció en los correos o en el banco de esta pasada; si calza, propón registrar_cobro. Si lleva días sin pago, propón un recordatorio.",
      `- Por emitir: propón emitir_venta_sii con confirmar=true${c.sii ? "" : " (o di que falta la facturación electrónica)"}. No propongas emitir una venta Full de Mercado Libre.`,
      "- Por enviar: si no le falta ningún dato, propón despachar_venta; si le falta, búscalo en la venta y en los correos, y si no está propón pedir_datos_envio.",
      "- Por avisar: mira el texto con aviso_pedido y propón avisar_pedido.",
      "- Sin series: no las inventes; júntalas todas en una sola propuesta de tipo «ayuda» con el pedido, el producto y cuántas faltan.",
      "- No mezcles las compras de Mercado Público (referencia OC con guiones) con las demás: di aparte cuáles son.",
    ].join("\n"),
    steps: 40,
  },
  {
    id: "envios", label: "Envíos en camino",
    before: () => [{ tool: "listar_envios", args: {} }],
    ask: () => [
      "Revisa los envíos que ya salieron y siguen sin entregar.",
      "- Si llevan dos días o más, mira su seguimiento (web_abrir con su enlace) y di dónde van. No revises los ya entregados.",
      "- Atrasos, devoluciones o direcciones con problema: propón el aviso al cliente o pide ayuda.",
      "- Envíos que quedaron de más: propón anular_envio.",
    ].join("\n"),
    steps: 20,
  },
  {
    id: "sii", label: "Documentos del SII",
    absent: (c) => !c.sii,
    before: () => [{ tool: "listar_documentos_sii", args: { limite: 40 } }, { tool: "notas_credito", args: {} }],
    ask: () => [
      "Revisa los documentos tributarios.",
      "- Firmados y sin enviar: propón enviar_documentos_sii con todos juntos.",
      "- Rechazados o con reparos: di por qué y qué hay que corregir (proponer, tipo «ayuda»).",
      "- Notas de crédito sin registrar: propón registrar_nota_credito.",
      "- Reclamadas por el cliente: no se pagan. Propón una ayuda por cada una con la nota de crédito que la anula (emitir_documento_sii) y la factura que la reemplaza; no las emitas por tu cuenta.",
      "- Con «FALTA enviar el XML»: si el cliente tiene casilla, propón enviar_xml_cliente; si no, búscala en su orden de compra o en sus correos y propónla con «para».",
      "- Si está todo al día, dilo en una línea.",
    ].join("\n"),
    steps: 12,
  },
];
export const REPORT_ID = "informe";

export function passSteps(): AssistantPassStep[] {
  return [...PASS_PARTS.map((p) => ({ id: p.id, label: p.label, state: "pendiente" as const, result: "" })), { id: REPORT_ID, label: "Informe", state: "pendiente" as const, result: "" }];
}

/** Herramientas con que parte todo encargo de la pasada: las de todas sus partes, siempre las mismas
 *  (así lo que el modelo lee de ellas queda en caché de una parte a la otra). */
export const PASS_GROUPS = ["base", "ventas", "pedidos", "facturacion", "banco", "tiendas", "envios", "navegador", "mensajes", "documentos", "memoria"];

export const PASS_RULES = [
  "",
  "Estás haciendo la pasada completa del negocio",
  "- NÚCLEO te la entrega por partes y ya consultó lo principal de cada una. Hazla entera, hasta el final: nadie va a responder preguntas mientras tanto.",
  "- En la pasada se revisa, se trae información y se prepara. Nada sale del negocio ni se registra dinero: cuando corresponda responder, cobrar, emitir, enviar, despachar o anular, llama a la herramienta con todos sus datos definitivos y NÚCLEO la deja como propuesta con un número, para que la persona la apruebe al final. Que diga «quedó como propuesta» es lo esperado: no la repitas.",
  "- Usa proponer para agregar una propuesta con un título y una explicación claros (siempre en las de dinero) y para pedir la ayuda de la persona (tipo «ayuda»).",
  "- No digas que revisaste algo que no revisaste. Si un sitio no abrió o falta un permiso, dilo.",
  "- Al terminar cada parte responde con un resumen de no más de diez líneas: qué revisaste, qué encontraste y qué no se pudo revisar. No repitas ahí el texto de las propuestas.",
].join("\n");

/* ───────── Propuestas ───────── */

const KIND_OF: Record<string, PassProposalKind> = {
  correo_responder: "respuesta", enviar_correo: "respuesta", whatsapp_enviar: "respuesta", pedir_datos_envio: "respuesta", avisar_pedido: "respuesta", enviar_cobranza: "respuesta",
  registrar_cobro: "dinero", conciliar_movimiento_banco: "dinero", registrar_gasto: "dinero", mover_cobro: "dinero", cobros_a_su_canal: "dinero", ajustar_saldo: "dinero", anular_cobro: "dinero", guardar_regla_banco: "dinero", registrar_nota_credito: "dinero", usar_saldo_cliente: "dinero",
  enviar_xml_cliente: "venta",
  despachar_venta: "envio", registrar_envio: "envio", anular_envio: "envio", retira_en_bodega: "envio", marcar_avisado: "envio", ejecutar_flujo_web: "envio",
};
const VENTA = /^(crear_|confirmar_venta|corregir_venta|documentar_venta|emitir_|enviar_documentos|facturar_guia|registrar_ventas|registrar_series|anular_venta|actualizar_)/;
export const kindOf = (tool: string): PassProposalKind => KIND_OF[tool] ?? (VENTA.test(tool) ? "venta" : "otro");
const KINDS: PassProposalKind[] = ["respuesta", "dinero", "envio", "venta", "ayuda", "otro"];

const short = (v: unknown, n = 80): string => { const s = (typeof v === "string" ? v : typeof v === "number" ? v.toLocaleString("es-CL") : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : "")).filter(Boolean).join(", ") : "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const human = (tool: string) => { const s = tool.replace(/_/g, " ").replace(/\bsii\b/g, "en el SII").replace("en el SII en el SII", "en el SII"); return s.charAt(0).toUpperCase() + s.slice(1); };

/** Título de una propuesta que llegó sin uno: lo que se haría y sobre qué, con sus datos. */
export function titleOf(tool: string, a: Record<string, unknown>): string {
  const sale = short(a.venta, 30);
  if (tool === "correo_responder") return `Responder a ${short(a.para, 60) || "el cliente"}${a.asunto ? `: ${short(a.asunto, 70)}` : ""}`;
  if (tool === "enviar_correo") return `Correo a ${short(a.para, 60)}${a.asunto ? `: ${short(a.asunto, 70)}` : ""}`;
  if (tool === "whatsapp_enviar") return `WhatsApp a ${short(a.chat, 50) || short(a.telefono, 30)}`;
  if (tool === "pedir_datos_envio") return `Pedir los datos que faltan de ${sale}`;
  if (tool === "avisar_pedido") return `Avisar al cliente su pedido ${sale}`;
  if (tool === "registrar_cobro") return `Registrar el cobro de ${sale} por $${short(a.monto)}`;
  if (tool === "emitir_venta_sii") return `Emitir en el SII el documento de ${sale}`;
  if (tool === "enviar_documentos_sii") return `Enviar al SII: ${short(a.documentos)}`;
  if (tool === "enviar_xml_cliente") return `Enviarle al cliente el XML de ${short(a.documentos)}`;
  if (tool === "despachar_venta") return `Preparar el despacho de ${sale} (hasta antes de pagar)`;
  const what = [sale, short(a.cliente, 40), short(a.nombre, 40), short(a.producto, 40), a.monto !== undefined ? `$${short(a.monto)}` : ""].filter(Boolean).join(" · ");
  return `${human(tool)}${what ? ` · ${what}` : ""}`;
}

/** Campos que la persona puede corregir antes de que salga. */
export const TEXT_ARG: Record<string, string> = { correo_responder: "texto", enviar_correo: "texto", whatsapp_enviar: "texto", pedir_datos_envio: "texto", avisar_pedido: "texto" };

/** Comprueba una herramienta y sus datos antes de dejarla como propuesta. Texto = qué está mal. */
export function checkCall(tool: string, args: Record<string, unknown>, level: AgentLevel): string | null {
  const def = TOOL_DEFS.find((t) => t.name === tool);
  if (!def) return `No existe la herramienta «${tool}».`;
  if (!allowed(def, level)) return `El nivel de acceso de este negocio no permite ${tool}. Déjalo como «ayuda» para que lo haga la persona.`;
  const schema = def.inputSchema as { required?: string[]; properties?: Record<string, unknown> };
  const missing = (schema.required ?? []).filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
  // Una respuesta ya resuelta trae «para» y «asunto» en vez del número del correo.
  if (missing.length && !(tool === "correo_responder" && args.para && args.asunto)) return `A ${tool} le faltan datos: ${missing.join(", ")}.`;
  if (TEXT_ARG[tool] && ["correo_responder", "enviar_correo", "whatsapp_enviar"].includes(tool) && !String(args.texto ?? "").trim() && !args.respuesta) return `Falta el texto completo del mensaje.`;
  return null;
}

const same = (a: AssistantPassProposal, tool: string | null, args: Record<string, unknown>, title: string) => a.tool === tool && (tool ? JSON.stringify(a.args) === JSON.stringify(args) : a.title === title);

/** Agrega una propuesta (o devuelve la que ya estaba). Las de la pasada se numeran desde 1. */
export function addProposal(list: AssistantPassProposal[], p: { kind: PassProposalKind; title: string; detail: string; tool: string | null; args: Record<string, unknown> }): { list: AssistantPassProposal[]; item: AssistantPassProposal; repeated: boolean } {
  const old = list.find((x) => x.state !== "descartada" && same(x, p.tool, p.args, p.title));
  if (old) return { list, item: old, repeated: true };
  const item: AssistantPassProposal = { id: Math.max(0, ...list.map((x) => x.id)) + 1, state: "propuesta", outcome: "", ...p };
  return { list: [...list, item], item, repeated: false };
}

export const PROPOSE_TOOL: AssistantTool = {
  name: "proponer",
  description: "Deja una propuesta para la persona al final de la pasada. Con «herramienta» y «datos» queda lista para ejecutarse tal cual cuando ella diga que sí. Con tipo «ayuda» (sin herramienta) le pides un dato, una decisión o algo que solo hace ella. Con «numero» corrige una propuesta que ya dejaste.",
  input_schema: { type: "object", additionalProperties: false, required: ["tipo", "titulo", "detalle"], properties: {
    tipo: { type: "string", enum: KINDS, description: "respuesta = mensaje a un cliente; dinero = cobro, gasto o conciliación; envio; venta = venta o documento; ayuda = lo necesitas de la persona; otro" },
    titulo: { type: "string", description: "Qué se haría y para quién, en una línea" },
    detalle: { type: "string", description: "Por qué, con los datos que lo respaldan: quién, cuánto, fecha, con qué calza. En una ayuda, la pregunta concreta" },
    herramienta: { type: "string", description: "Herramienta de NÚCLEO que lo ejecuta" },
    datos: { type: "object", description: "Datos completos para esa herramienta", additionalProperties: true },
    numero: { type: "integer", description: "Número de la propuesta que corriges" },
  } },
};

/* ───────── Qué puede correr durante la pasada ───────── */

/** Además de lo que solo consulta: traer pedidos de las tiendas y movimientos del banco, y moverse por
 *  las páginas. No duplican y no comprometen nada. */
const RUNS = new Set(["sincronizar_woocommerce", "sincronizar_mercadolibre", "registrar_movimientos_banco", "consultar_rut", "web_ingresar", "web_escribir", "web_clic", "web_pasos"]);
/** Un control que nombra un pago pero solo muestra: «Transferencias recibidas», «Ver detalle del pago». */
const READ_CLICK = /movimiento|cartola|recibid|histor|consult|detalle|^\s*ver\b|abono|reporte|informe|comprobante|buscar|filtrar/i;

export interface GateInput { level: AgentLevel; confirm: ConfirmLevel; /** ¿Ese flujo guardado solo recorre y lee? */ readsOnly(flow: string): Promise<boolean> }

/** Null = la herramienta corre. «proponer» = queda como propuesta. Texto = no se hace, y por qué. */
export async function passGate(g: GateInput, name: string, args: Record<string, unknown>, clicks: { ref: string; label: string | undefined }[]): Promise<null | "proponer" | string> {
  const def = TOOL_DEFS.find((t) => t.name === name);
  if (!def) return null;
  if (name === "whatsapp_leer" && args.marcar_leido === true) return "En la pasada los chats no se marcan como leídos: pide whatsapp_leer sin marcar_leido.";
  if (name === "emitir_venta_sii" && args.confirmar !== true) return null;
  if (name === "ejecutar_flujo_web") return (await g.readsOnly(String(args.flujo ?? ""))) ? null : "proponer";
  if (name === "web_clic" || name === "web_pasos") {
    const blind = clicks.filter((c) => c.label === undefined);
    if (blind.length) return `No sé qué dice ${blind.map((c) => c.ref).join(", ")}: lee la página con web_leer antes de pulsarlo.`;
    const risky = clicks.filter((c) => (HARD_STOP.test(c.label!) || RISKY_CLICK.test(c.label!)) && !READ_CLICK.test(c.label!));
    if (risky.length) return `En la pasada no se pulsa ${risky.map((c) => `«${c.label}»`).join(", ")}: solo se consulta. Si hace falta, déjalo con proponer (tipo «ayuda»).`;
  }
  const enter = name === "web_escribir" ? args.enter === true : name === "web_pasos" && Array.isArray(args.pasos) && (args.pasos as { escribir?: { enter?: boolean }; enter?: boolean }[]).some((p) => p?.escribir?.enter === true || p?.enter === true);
  if (enter) return "En la pasada no se presiona Enter (podría enviar un mensaje): escribe y pulsa el botón de buscar.";
  if (def.nivel === "ver") return null;
  if (RUNS.has(name)) return confirmTool(g.confirm, name, args) ? "proponer" : null;
  return "proponer";
}

/** ¿Un flujo guardado solo consulta? No pulsa nada que envíe, guarde o confirme. */
export async function flowReadsOnly(backend: Backend, name: string): Promise<boolean> {
  const it = (await backend.libraryList("flujo_web").catch(() => [])).find((x) => x.name === name.trim().toLowerCase());
  if (!it) return true; // no existe: la herramienta lo dice
  const f = it.body as unknown as WebFlow;
  return !needsApproval(f).length && !f.steps.some((s) => HARD_STOP.test(s.clic ?? ""));
}

/* ───────── Pedidos por despachar (lo arma NÚCLEO, no el modelo) ───────── */

export interface ShipRow { number: string; reference: string; customer: string; products: string; missing: string; serials: string; publicBuying: boolean }
/** Referencia de una orden de compra de Mercado Público: «OC 1234-56-SE26». */
const PUBLIC_OC = /\b\d{2,7}-\d{1,6}-[a-z]{2}\d{2}\b/i;
export function shipRows(orders: DeskOrder[]): ShipRow[] {
  return orders.filter((o) => o.shipping.state === "pendiente" && !o.ml_full && o.commercial_state !== "anulada").map((o) => ({
    number: o.number, reference: o.reference ?? "", customer: o.customer_name, products: o.products ?? "", publicBuying: PUBLIC_OC.test(o.reference ?? ""),
    missing: o.next === "enviar" ? (o.ship_missing?.length ? `falta ${o.ship_missing.join(", ")}` : "listo para despachar") : o.next_label,
    serials: o.serials.state === "pendiente" ? o.serials.label || "faltan" : o.serials.state === "hecho" ? "listas" : "no lleva",
  }));
}
function rowsText(rows: ShipRow[]): string[] { return rows.map((r) => `- ${r.number}${r.reference ? ` (${r.reference})` : ""} · ${r.customer} · ${r.products || "sin productos"} · ${r.missing}${r.serials === "no lleva" ? "" : ` · series: ${r.serials}`}`); }

/* ───────── La pasada ───────── */

export interface PassDeps {
  loop: LoopDeps;
  context(): Promise<PassContext>;
  orders(): Promise<DeskOrder[]>;
  /** Guarda el avance y lo muestra. */
  save(p: AssistantPass): Promise<void>;
  readsOnly(flow: string): Promise<boolean>;
}
export interface PassInput {
  system: string;
  level: AgentLevel;
  confirm: ConfirmLevel;
  runId: string;
  book?: RecipeBook;
  /** El procedimiento del negocio para la pasada, si la persona lo explicó. */
  procedure?: string;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n[… sigue]` : s);
const BEFORE_CHARS = 9_000;

/** Hace la pasada desde donde esté: las partes listas no se repiten. Modifica y devuelve `pass`. */
export async function runPass(pass: AssistantPass, input: PassInput, deps: PassDeps): Promise<AssistantPass> {
  let p = structuredClone(pass);
  p.status = "en_curso";
  const put = async (patch: Partial<AssistantPass>) => { p = { ...p, ...patch }; await deps.save(p); };
  const setStep = (id: string, patch: Partial<AssistantPassStep>) => put({ steps: p.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const ctx = await deps.context();
  const stopped = () => deps.loop.stopped?.() ?? false;
  const propose = async (x: Parameters<typeof addProposal>[1]) => { const r = addProposal(p.proposals, x); if (!r.repeated) await put({ proposals: r.list }); return r; };

  const own = async (name: string, args: Record<string, unknown>): Promise<ToolText | null> => {
    if (name !== "proponer") return deps.loop.own?.(name, args) ?? null;
    const kind = KINDS.find((k) => k === args.tipo) ?? "otro";
    const title = String(args.titulo ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const detail = String(args.detalle ?? "").trim().slice(0, 4000);
    const tool = typeof args.herramienta === "string" && args.herramienta.trim() ? args.herramienta.trim() : null;
    let data = args.datos && typeof args.datos === "object" && !Array.isArray(args.datos) ? (args.datos as Record<string, unknown>) : {};
    if (title.length < 4) return { text: "La propuesta necesita un título.", error: true };
    const num = typeof args.numero === "number" ? args.numero : null;
    const old = num === null ? undefined : p.proposals.find((x) => x.id === num && x.state === "propuesta");
    if (num !== null && !old) return { text: `No hay una propuesta n.º ${num} esperando.`, error: true };
    if (tool) {
      if (TOOL_DEFS.find((t) => t.name === tool)?.nivel === "ver") return { text: `${tool} solo consulta: úsala ahora, no la dejes como propuesta.`, error: true };
      if (deps.loop.expand && needsExpand(tool, data)) data = await deps.loop.expand(tool, data);
      const bad = checkCall(tool, data, input.level);
      if (bad) return { text: bad, error: true };
    } else if (kind !== "ayuda" && kind !== "otro" && !old?.tool) return { text: "Falta la herramienta y sus datos para poder ejecutarla. Si lo tiene que hacer la persona, usa tipo «ayuda».", error: true };
    if (old) {
      const next = { ...old, kind: tool || !old.tool ? kind : old.kind, title, detail, ...(tool ? { tool, args: data } : {}) };
      await put({ proposals: p.proposals.map((x) => (x.id === old.id ? next : x)) });
      return { text: `Propuesta n.º ${old.id} corregida.` };
    }
    const r = await propose({ kind, title, detail, tool, args: data });
    return { text: r.repeated ? `Eso ya estaba como propuesta n.º ${r.item.id}: no la repitas.` : `Quedó como propuesta n.º ${r.item.id}. Sigue con lo demás.` };
  };
  const gate = async (name: string, args: Record<string, unknown>, clicks: { ref: string; label: string | undefined }[]): Promise<ToolText | null> => {
    const v = await passGate({ level: input.level, confirm: input.confirm, readsOnly: deps.readsOnly }, name, args, clicks);
    if (v === null) return null;
    if (v !== "proponer") return { text: v, error: true };
    const bad = checkCall(name, args, input.level);
    if (bad) return { text: bad, error: true };
    const { _pedido: _p, ...data } = args;
    const r = await propose({ kind: kindOf(name), title: titleOf(name, data), detail: "", tool: name, args: data });
    return { text: r.repeated ? `Eso ya estaba como propuesta n.º ${r.item.id}: no la repitas.` : `Quedó como propuesta n.º ${r.item.id} («${r.item.title}»): la persona la aprueba al final. ${r.item.kind === "respuesta" ? "" : "Agrégale el porqué con proponer y su número. "}Sigue con lo demás.` };
  };
  const loop: LoopDeps = { ...deps.loop, own, gate };
  const base = (task: string): Omit<LoopInput, "text" | "history"> => ({
    mode: "rapido", system: `${input.system}\n${PASS_RULES}${input.procedure ? `\n\nAsí quiere la persona que se haga la pasada (manda sobre lo anterior, salvo en lo que no se ejecuta sin su «sí»):\n${input.procedure}` : ""}${p.extra.trim() ? `\n\nLo que pidió para esta pasada:\n${p.extra.trim()}` : ""}`,
    runId: input.runId, level: input.level, confirm: input.confirm, groups: PASS_GROUPS, extra: [PROPOSE_TOOL], scripted: true, task: `Pasada: ${task}`, book: input.book,
  });

  // Lo que el negocio no tiene conectado no es una parte pendiente: sale de la lista y se nombra al final.
  const absent = PASS_PARTS.filter((x) => x.absent?.(ctx) && p.steps.some((s) => s.id === x.id && s.state !== "listo"));
  if (absent.length) await put({ steps: p.steps.filter((s) => !absent.some((x) => x.id === s.id)) });

  let failures = 0;
  for (const part of PASS_PARTS) {
    const st = p.steps.find((s) => s.id === part.id);
    if (!st || st.state === "listo") continue;
    if (stopped()) break;
    const need = part.needs?.(ctx) ?? null;
    if (need) await propose({ kind: "ayuda", title: need.title, detail: need.detail, tool: null, args: {} });
    // Lo que la vez anterior faltaba y ya está habilitado deja de pedirse.
    else if (part.needs) await put({ proposals: p.proposals.map((x) => (x.kind === "ayuda" && !x.tool && x.state === "propuesta" && x.title.startsWith("Autoriza por hoy") && oldNeed(part, ctx, x.title) ? { ...x, state: "hecha", outcome: "Ya está autorizado." } : x)) });
    const why = part.skip?.(ctx) ?? null;
    if (why) { await setStep(part.id, { state: "omitido", result: why.charAt(0).toUpperCase() + why.slice(1) + "." }); continue; }
    await setStep(part.id, { state: "haciendo", result: "" });
    const seen: string[] = [];
    let bad = 0;
    const calls = part.before(ctx);
    for (const c of calls) {
      if (stopped()) break;
      const held = c.tool === "panorama_del_dia" ? null : await gate(c.tool, c.args, []);
      if (held) { seen.push(`── ${c.tool}: ${held.text}`); continue; }
      let text: string; let error = false;
      deps.loop.onEvent?.({ type: "herramienta", id: `${part.id}-${c.tool}`, name: c.tool, args: c.args, status: "inicio" });
      try {
        if (c.tool === "panorama_del_dia") text = await deps.loop.facts();
        else { const r = await deps.loop.exec(c.tool, c.args); text = r.content.map((x) => x.text).join("\n"); error = !!r.isError; }
      } catch (e) { text = e instanceof Error ? e.message : String(e); error = true; }
      deps.loop.onEvent?.({ type: "herramienta", id: `${part.id}-${c.tool}`, name: c.tool, args: c.args, status: error ? "error" : "ok" });
      if (error) bad += 1;
      seen.push(`── ${c.tool}${Object.keys(c.args).length ? ` ${JSON.stringify(c.args)}` : ""}${error ? " (no resultó)" : ""}:\n${clip(text, BEFORE_CHARS)}`);
    }
    if (stopped()) { await setStep(part.id, { state: "pendiente", result: "" }); break; }
    const ask = part.ask(ctx);
    if (!ask) {
      await setStep(part.id, bad && bad === calls.length ? { state: "error", result: clip(seen.join("\n"), 2000) } : { state: "listo", result: clip(seen.join("\n\n"), 6000) });
      continue;
    }
    if (calls.length && bad === calls.length) {
      // Si nada de lo que NÚCLEO consulta respondió, el modelo no tiene con qué trabajar.
      await setStep(part.id, { state: "error", result: clip(seen.join("\n").replace(/── \w+[^\n]*\(no resultó\):\n/g, ""), 2000) });
      continue;
    }
    const waiting = p.proposals.filter((x) => x.state === "propuesta");
    const text = [
      `PARTE: ${part.label}`, ask,
      waiting.length ? `Propuestas que ya están (no las repitas): ${waiting.map((x) => `${x.id}. ${x.title}`).join("; ")}.` : "",
      seen.length ? `LO QUE NÚCLEO YA CONSULTÓ:\n${seen.join("\n\n")}` : "",
    ].filter(Boolean).join("\n\n");
    try {
      const used = new Set<string>();
      const watch: LoopDeps = { ...loop, onEvent: (e) => { if (e.type === "herramienta" && e.status === "inicio") used.add(e.name); if (e.type !== "texto") deps.loop.onEvent?.(e); } };
      let r = await runAssistant({ ...base(part.label), text, history: [], maxSteps: part.steps ?? 30 }, watch);
      let cost = r.cost_nano;
      const must = part.must?.(ctx) ?? [];
      if (r.end === "listo" && must.length && !must.some((m) => used.has(m))) {
        r = await runAssistant({ ...base(part.label), text: `Todavía no hiciste lo principal de esta parte (${part.label}): no usaste ninguna de estas herramientas: ${must.join(", ")}. Si de verdad no hay nada que hacer, di en una línea qué viste que lo confirma; si no, hazlo ahora.`, history: r.messages, maxSteps: part.steps ?? 30 }, watch);
        cost += r.cost_nano;
      }
      failures = 0;
      await put({ cost_nano: p.cost_nano + cost });
      if (r.end === "detenido") { await setStep(part.id, { state: "pendiente", result: "" }); break; }
      await setStep(part.id, { state: "listo", result: clip(r.text.trim() || "Revisado, sin novedades.", 6000) });
    } catch (e) {
      const why2 = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
      await setStep(part.id, { state: "error", result: why2.slice(0, 1000) });
      // Dos partes seguidas sin respuesta del modelo (sin conexión, sin saldo, tope del mes): no se insiste.
      failures += 1;
      if (failures >= 2) break;
    }
  }

  if (stopped() || failures >= 2) { await put({ status: "detenida" }); return p; }

  // El informe: los pedidos los pone NÚCLEO; el modelo solo escribe el resumen de arriba.
  await setStep(REPORT_ID, { state: "haciendo", result: "" });
  const rows = shipRows(await deps.orders().catch(() => []));
  const summary = await writeSummary(p, input, deps, rows).catch(() => ({ text: "", cost: 0 }));
  await put({ cost_nano: p.cost_nano + summary.cost, report: reportText(p, rows, summary.text, PASS_PARTS.filter((x) => x.absent?.(ctx)).map((x) => x.label)) });
  await setStep(REPORT_ID, { state: "listo", result: "" });
  await put({ status: "lista" });
  return p;
}

const needsExpand = (tool: string, a: Record<string, unknown>) => tool === "correo_responder" || tool === "pedir_datos_envio" || (typeof a.respuesta === "string" && !!a.respuesta.trim());
/** ¿Esa petición de permiso era de esta parte? (sus sitios aparecen en el título) */
function oldNeed(part: PassPart, c: PassContext, title: string): boolean {
  const sites = part.id === "banco" ? c.banks : part.id === "tarjetas" ? c.cards : part.id === "tiendas" && c.mlPortal ? [c.mlPortal] : [];
  return sites.length > 0 && sites.every((s) => s.granted) && sites.some((s) => title.includes(`«${s.name}»`));
}

async function writeSummary(p: AssistantPass, input: PassInput, deps: PassDeps, rows: ShipRow[]): Promise<{ text: string; cost: number }> {
  const open = p.proposals.filter((x) => x.state === "propuesta");
  const reply = await deps.loop.send({
    task: "Pasada: informe", run_id: input.runId, role: "rapido", max_tokens: 1500, tools: [],
    system: "Escribes el resumen con que termina la pasada diaria de un negocio chileno. En español de Chile, de tú, texto simple sin Markdown ni tablas. Máximo doce líneas. Primero lo urgente (lo que vence hoy, un cliente molesto, un pedido con hora límite, dinero que no cuadra), después cómo está el negocio en dos líneas. No repitas la lista de propuestas ni la de pedidos: la persona las ve debajo. No inventes nada que no esté en los datos.",
    messages: [{ role: "user", content: [
      ...p.steps.filter((s) => s.id !== REPORT_ID).map((s) => `${s.label.toUpperCase()} (${s.state}):\n${clip(s.result, 3500)}`),
      `PROPUESTAS (${open.length}): ${open.map((x) => `${x.id}. ${x.title}`).join("; ") || "ninguna"}`,
      `PEDIDOS POR DESPACHAR: ${rows.length}`,
    ].join("\n\n") }],
  });
  const text = (Array.isArray(reply.content) ? reply.content : []).map((b) => (b.type === "text" ? b.text : "")).join("\n").trim();
  return { text, cost: reply.cost_nano };
}

/** El informe completo en texto: queda guardado y es lo que el asistente recuerda después. */
export function reportText(p: AssistantPass, rows: ShipRow[], summary: string, absent: string[] = []): string {
  const out: string[] = [];
  if (summary) out.push(summary);
  const missed = p.steps.filter((s) => s.id !== REPORT_ID && (s.state === "omitido" || s.state === "error" || s.state === "pendiente"));
  const mine = rows.filter((r) => !r.publicBuying);
  const pub = rows.filter((r) => r.publicBuying);
  if (mine.length) out.push(["PEDIDOS POR DESPACHAR", ...rowsText(mine)].join("\n"));
  if (pub.length) out.push(["MERCADO PÚBLICO, POR DESPACHAR", ...rowsText(pub)].join("\n"));
  if (missed.length) out.push(["NO SE REVISÓ", ...missed.map((s) => `- ${s.label}: ${s.result.split("\n")[0] || "quedó pendiente"}`)].join("\n"));
  if (absent.length) out.push(["SIN CONECTAR TODAVÍA", ...absent.map((x) => `- ${x}`)].join("\n"));
  return out.join("\n\n");
}

/** Las propuestas que esperan, en texto, para que la persona pueda pedirlas por su número en la conversación. */
export function waitingText(p: AssistantPass | null, max = 5000): string {
  const open = (p?.proposals ?? []).filter((x) => x.state === "propuesta" || x.state === "fallo");
  if (!open.length) return "";
  let out = "";
  for (const x of open) {
    const body = TEXT_ARG[x.tool ?? ""] ? String(x.args[TEXT_ARG[x.tool ?? ""]!] ?? "") : x.detail;
    const line = `${x.id}. [${x.kind}] ${x.title}${body ? ` — ${short(body, 260)}` : ""}\n`;
    if (out.length + line.length > max) { out += "(hay más: la persona las ve en la conversación)"; break; }
    out += line;
  }
  return out.trim();
}

export const RESOLVE_TOOL: AssistantTool = {
  name: "resolver_propuesta",
  description: "Hace, corrige o descarta una propuesta de la última pasada, cuando la persona lo pide en su mensaje («haz la 1 y la 3», «en la 4 cambia el saludo», «descarta la 2»). Una llamada por propuesta.",
  input_schema: { type: "object", additionalProperties: false, required: ["numero", "accion"], properties: {
    numero: { type: "integer" }, accion: { type: "string", enum: ["hacer", "cambiar", "descartar"] },
    datos: { type: "object", description: "Con «cambiar» (o «hacer» con un cambio): solo los datos que cambian, por ejemplo {\"texto\": \"…\"}", additionalProperties: true },
  } },
};

/** El mensaje con que la pasada queda en la conversación: lo que después el modelo tiene a la vista. */
export function passMessages(ask: string, p: AssistantPass): AssistantMessage[] {
  const w = waitingText(p);
  return [{ role: "user", content: ask }, { role: "assistant", content: [{ type: "text", text: `${p.report || "La pasada quedó a medias."}${w ? `\n\nPROPUESTAS QUE ESPERAN TU SÍ\n${w}` : ""}` }] }];
}
