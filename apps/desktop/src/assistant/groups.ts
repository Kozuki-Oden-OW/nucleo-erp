// Herramientas del asistente de NÚCLEO por grupo. El modelo no recibe las 102 herramientas en cada
// llamada (solo sus definiciones pesan más de 25.000 tokens): parte con el grupo «base» y los
// grupos que el pedido sugiere, y pide otros con `mas_herramientas` cuando la tarea lo necesita.
import { TOOL_DEFS, allowed, type AgentLevel } from "../agent/tools";
import type { AssistantTool, ConfirmLevel } from "../data";
import { HARD_STOP, RISKY_CLICK } from "../agent/webFlow";
import { MEMORY_ASK, SECTIONS } from "./memory";

export { MEMORY_ASK } from "./memory";

export interface ToolGroup { id: string; label: string; hint: string; tools: string[]; match?: RegExp }

export const GROUPS: ToolGroup[] = [
  { id: "base", label: "Consultar", hint: "ver ventas, clientes, productos, gastos, cuentas, envíos y lo pendiente del día",
    tools: ["pasada_del_dia", "resumen_negocio", "informe_negocio", "buscar", "buscar_clientes", "buscar_productos", "buscar_proveedores", "listar_ventas", "ver_venta", "listar_gastos", "cuentas_dinero", "listar_envios", "mesa_pedidos", "listar_cotizaciones", "estado_permisos", "ir_a"] },
  { id: "ventas", label: "Vender", hint: "clientes, productos, ventas, cotizaciones, cobros y series",
    match: /vend|venta|cotiz|client|cobr|pedido|producto|precio|serie|stock/i,
    tools: ["datos_de_apoyo", "crear_cliente", "actualizar_cliente", "consultar_rut", "crear_producto", "actualizar_productos", "crear_venta_borrador", "confirmar_venta", "corregir_venta", "documentar_venta", "facturar_guia", "anular_venta", "saldos_cliente", "usar_saldo_cliente", "registrar_cobro", "crear_cotizacion", "emitir_cotizacion", "buscar_series", "registrar_series", "cobros_recurrentes"] },
  { id: "pedidos", label: "Seguir pedidos", hint: "lo que pide un pedido ya vendido: registrar su cobro, sus series y los datos que le faltan al cliente",
    match: /cobro|pag[oóa]|serie|pendiente/i,
    tools: ["registrar_cobro", "buscar_series", "registrar_series", "actualizar_cliente", "documentar_venta"] },
  { id: "facturacion", label: "Facturar", hint: "emitir y enviar el documento de una venta al SII, consultar su estado, guardar su PDF, enviarle el XML al cliente y registrar notas de crédito",
    match: /factur|boleta|gu[ií]a|notas? de (cr|d)|\bsii\b|\bdte\b|emit|tributari/i,
    tools: ["listar_documentos_sii", "borrador_venta_sii", "emitir_venta_sii", "facturar_guia", "enviar_documentos_sii", "guardar_pdf_sii", "consultar_estado_sii", "enviar_xml_cliente", "documentar_venta", "notas_credito", "registrar_nota_credito", "anular_venta"] },
  { id: "libros", label: "Libros y folios del SII", hint: "folios, documentos sueltos, libros de ventas, compras y guías, y respuestas de intercambio",
    match: /folio|libro|intercambio|certificaci|set de prueba/i,
    tools: ["cargar_folios_sii", "emitir_documento_sii", "crear_libro_sii", "enviar_libro_sii", "consultar_libro_sii", "responder_intercambio_sii"] },
  { id: "banco", label: "Banco y gastos", hint: "cuadrar el banco con lo registrado, cartola, conciliación, reglas, gastos y cobros",
    match: /banco|cartola|concili|movimiento|gasto|transfer|\bbci\b|cuadr|dep[oó]sito|abono/i,
    tools: ["registrar_movimientos_banco", "conciliacion_banco", "conciliar_movimiento_banco", "reglas_banco", "guardar_regla_banco", "registrar_gasto", "registrar_cobro", "anular_cobro", "mover_cobro", "cobros_a_su_canal", "ajustar_saldo", "cuentas_dinero", "datos_de_apoyo", "cuadre_banco", "conciliar_lote"] },
  { id: "compras", label: "Inventario y compras", hint: "stock, lo que se agota, ajustar o contar inventario, órdenes de compra a proveedores y su recepción",
    match: /compra|proveedor|orden de compra|reponer|abastec|inventario|bodega|\bstock\b|agot|quiebre|contar (el|los)|recib[ií]/i,
    tools: ["inventario", "ajustar_stock", "ordenes_compra", "crear_orden_compra", "recibir_orden_compra", "crear_proveedor", "registrar_gasto", "datos_de_apoyo"] },
  { id: "crecer", label: "Clientes nuevos", hint: "oportunidades con clientes conocidos (cotizaciones sin respuesta, los que dejaron de comprar) y posibles clientes nuevos",
    match: /oportunidad|clientes? nuev|nuevos? clientes?|prospect|posibles? clientes?|dejaron de comprar|a qui[eé]n(es)? (le )?(vend|llam|escrib|ofrec)|busca\w* (m[aá]s )?clientes|captar|vender m[aá]s|crecer/i,
    tools: ["oportunidades", "posibles_clientes", "guardar_posible_cliente", "enviar_correo", "listar_cotizaciones", "crear_cotizacion", "emitir_cotizacion"] },
  { id: "recados", label: "Recados del equipo", hint: "leer y dejar recados a las otras personas del negocio",
    match: /\brecado|\b(dile|d[ií]gale|av[ií]sale|d[eé]jale|com[eé]ntale|preg[uú]ntale|p[ií]dele)\b/i,
    tools: ["recados", "dejar_recado"] },
  { id: "tiendas", label: "Tiendas en línea", hint: "Mercado Libre y WooCommerce",
    match: /mercado ?libre|woo|tienda|\bml\b|wordpress|publicaci/i,
    tools: ["sincronizar_mercadolibre", "pedidos_mercadolibre", "registrar_ventas_mercadolibre", "equivalencias_mercadolibre", "sincronizar_woocommerce", "pedidos_woocommerce", "comparar_woocommerce", "equivalencias_woocommerce", "guardar_equivalencias_woocommerce"] },
  { id: "envios", label: "Envíos", hint: "despachar una venta (datos del courier, envío y flujo hasta el pago), pedirle al cliente lo que falta y registrar seguimientos",
    match: /env[ií]o|despach|bluex|seguimiento|etiqueta|courier|starken|chilexpress/i,
    tools: ["despachar_venta", "pedir_datos_envio", "registrar_envio", "anular_envio", "retira_en_bodega", "aviso_pedido"] },
  { id: "navegador", label: "Navegador de NÚCLEO", hint: "abrir y leer sitios (SII, banco, courier, tiendas) dentro de NÚCLEO y recorrer flujos guardados",
    match: /naveg|p[aá]gina|sitio|\bweb\b|portal|bluex|banco|\bsii\b|mercado p[uú]blico|seguimiento|cartola|flujo|transbank/i,
    tools: ["listar_accesos", "flujos_web", "ejecutar_flujo_web", "web_abrir", "web_leer", "web_clic", "web_escribir", "web_pasos", "web_ingresar"] },
  { id: "archivos_web", label: "Archivos y lectores del navegador", hint: "guardar o subir archivos en un sitio, firmar en el SII, y crear lectores de página y flujos",
    match: /descarg|sub[ie]r|adjunt|firmar|lector|grabar|guardar (el |un )?flujo/i,
    tools: ["web_guardar", "web_subir", "web_firmar", "lectores_web", "guardar_lector_web", "guardar_flujo_web"] },
  { id: "mensajes", label: "Correo y WhatsApp", hint: "leer la bandeja de entrada y WhatsApp, y enviar correos, avisos de pedido y mensajes",
    match: /correo|mail|bandeja|whats|\bwsp\b|mensaje|avis|respond|contest/i,
    tools: ["contexto_cliente", "correo_bandeja", "correo_leer", "correo_responder", "correo_adjunto", "enviar_correo", "aviso_pedido", "avisar_pedido", "marcar_avisado", "whatsapp_chats", "whatsapp_leer", "whatsapp_enviar", "respuestas"] },
  { id: "documentos", label: "Documentos del computador", hint: "buscar y leer fichas, certificados, protocolos y otros archivos de las carpetas autorizadas, para adjuntarlos a un correo o a un WhatsApp",
    match: /ficha|adjunt|archivo|carpeta|certificad|protocolo|manual|cat[aá]logo|lista de precios/i,
    tools: ["archivos_listar", "archivo_leer"] },
  { id: "memoria", label: "Memoria del asistente", hint: "anotar o borrar en tu memoria lo que la persona te pide recordar: costumbres del negocio, lo aprendido, tareas y recordatorios",
    match: MEMORY_ASK,
    tools: ["memoria"] },
  { id: "cobranza", label: "Cobranza y correos programados", hint: "ronda de cobranza, correos programados, firmas y respuestas guardadas",
    match: /cobranza|recordatorio|programad|firma de correo|guardar (la |una )?respuesta|plantilla/i,
    tools: ["ronda_cobranza", "enviar_cobranza", "correos_programados", "cancelar_correo_programado", "firmas_correo", "guardar_firma_correo", "correos_enviados", "guardar_respuesta"] },
  { id: "agentes", label: "Agentes y misiones", hint: "misiones de los especialistas, lo que espera aprobación y la memoria ordenada del negocio",
    match: /agente|misi[oó]n|especialista|director|objetivo|por aprobar|centro de control|seguimiento de cotiz|sin respuesta|reponer|reposici[oó]n|cobra(r|nza) (lo )?vencid|pedidos? (detenid|que esperan|sin venta)|oc sin venta/i,
    tools: ["agentes_estado", "misiones", "crear_mision", "seguir_mision", "memoria_negocio"] },
  { id: "pantalla", label: "Pantalla de NÚCLEO", hint: "mirar y operar las pantallas del programa cuando no hay una herramienta directa",
    match: /pantalla|men[uú]|bot[oó]n|secci[oó]n/i,
    tools: ["ver_pantalla", "desplazar", "clic", "escribir", "elegir", "tecla"] },
  { id: "importar", label: "Importar", hint: "cargar clientes o ventas históricas en bloque",
    match: /import|hist[oó]ric|planilla|excel|csv/i,
    tools: ["importar_clientes", "importar_ventas_historicas"] },
];

/** «¿Qué hay pendiente?» usa siempre lo mismo (la pasada completa va por `pass.ts`): se parte con esos grupos para no pedirlos a mitad de camino
 *  (cada cambio de herramientas obliga a pagar de nuevo todo lo que estaba en caché). */
const DAILY = /pasada|revisa todo|qu[eé] hay pendiente|pendientes de hoy|empecemos el d[ií]a|rutina diaria/i;
const DAILY_GROUPS = ["pedidos", "envios", "mensajes", "navegador"];

/** La persona pide la pasada completa: la lleva NÚCLEO paso a paso (`pass.ts`), no un solo encargo al
 *  modelo. Preguntar por una pasada anterior («¿qué quedó de la pasada de ayer?») es una pregunta. */
const PASS_ASK = /\bpasada (completa|diaria|del d[ií]a|de hoy|general)\b|\b(haz|hace|hagamos|haga|hacer|realiza\w*|ejecuta\w*|empieza|empecemos|comienza|parte con|inicia\w*|corre|dame|quiero|necesito|sigue|contin[uú]a\w*|termina\w*|retoma\w*)\b[^.?!\n]{0,40}\bpasada\b|^\s*pasada\b|\brevisa(r|lo|me)? todo\b(?! (el|la|los|las|lo) )|\brutina (del d[ií]a|diaria)\b/i;
const PASS_QUESTION = /^\s*¿?\s*(qu[eé]|c[oó]mo|cu[aá]\w*|por ?qu[eé]|d[oó]nde|qui[eé]n|hiciste|hicimos|terminaste|te acuerdas|recuerdas)(?=[\s,?]|$)|pasada (de ayer|del|anterior|de la semana)(?! d[ií]a)/i;
export function wantsPass(text: string): boolean {
  const first = text.trim().split("\n")[0] ?? "";
  return PASS_ASK.test(text) && !(text.length < 300 && PASS_QUESTION.test(first));
}
/** «Sigue con la pasada», «retoma la pasada»: no empieza otra. */
export function wantsResume(text: string): boolean { return /\b(sigue|segu[ií]r?|contin[uú]a\w*|termina\w*|retoma\w*|reintenta\w*)\b[^.?!\n]{0,40}\bpasada\b/i.test(text); }

export const GROUP_IDS = GROUPS.map((g) => g.id);

/** Grupos con que parte una tarea según lo que pide la persona («base» siempre). */
export function pickGroups(text: string, keep: string[] = []): string[] {
  const out = new Set<string>(["base", ...keep.filter((k) => GROUP_IDS.includes(k))]);
  for (const g of GROUPS) if (g.match?.test(text)) out.add(g.id);
  if (DAILY.test(text)) DAILY_GROUPS.forEach((g) => out.add(g));
  return GROUP_IDS.filter((id) => out.has(id));
}

/** Lo que pide análisis, recomendar, escribirle a un cliente o cuadrar dinero: va al modelo de criterio. */
const JUDGMENT = /analiz|an[aá]lisis|recomi|conviene|por ?qu[eé]|estrategi|compar|proyec|eval[uú]|suger|qu[eé] har[ií]as|presupuest|rentab|decid|diagn[oó]st|prioriz|opin|deber[ií]a|plan de|c[oó]mo mejor|qu[eé] comprar|cu[aá]nto comprar|\b(resp[oó]nd|contest|redact|escr[ií]b)|\bcuadr|clientes? nuev|prospect|oportunidad|posibles? clientes?/i;

export function pickRole(text: string, mode: "auto" | "rapido" | "criterio"): "rapido" | "criterio" {
  if (mode !== "auto") return mode;
  return JUDGMENT.test(text) ? "criterio" : "rapido";
}

/** Definiciones que se envían al modelo: herramientas propias del asistente + las de los grupos activos. */
export function toolsFor(groups: string[], level: AgentLevel, recipes: string[]): AssistantTool[] {
  // Su memoria va siempre: aprender no puede depender de pedir otra herramienta.
  const names = new Set<string>(["memoria"]);
  for (const g of GROUPS) if (groups.includes(g.id)) g.tools.forEach((t) => names.add(t));
  const missing = GROUPS.filter((g) => !groups.includes(g.id));
  const own: AssistantTool[] = [
    { name: "panorama_del_dia", description: "Lo que NÚCLEO ya calculó hoy del negocio: ventas, plata disponible, lo que te deben y lo que debes con sus fechas, pagos y cobros que vencen, IVA y F29 con su fecha de vencimiento, alertas y productos por agotarse con la compra sugerida. Úsalo primero cuando pregunten cómo va el negocio, qué hay que hacer hoy, qué vence o qué comprar.", input_schema: { type: "object", properties: {}, additionalProperties: false } },
  ];
  own.push({ name: "conversaciones", description: "Lo que esta persona te pidió y le respondiste en días anteriores. Úsala cuando se refiera a algo que hablaron («lo de ayer», «como te dije», «el pedido que vimos») y no esté en tus instrucciones. Sin datos entrega lo último; con «buscar» filtra por palabras; con «ver» entrega un pedido completo por su número.", input_schema: { type: "object", properties: { buscar: { type: "string", description: "Palabras que aparecieron en la conversación" }, fecha: { type: "string", description: "AAAA-MM-DD" }, ver: { type: "integer", description: "Número del pedido (n.º) para leerlo completo" } }, additionalProperties: false } });
  if (recipes.length) own.push({ name: "receta", description: "Devuelve la receta paso a paso de un flujo de este negocio (cómo se hace aquí, con sus reglas). Léela antes de empezar un flujo que no hayas hecho en esta conversación y síguela tal cual.", input_schema: { type: "object", properties: { nombre: { type: "string", enum: recipes } }, required: ["nombre"], additionalProperties: false } });
  // La lista admite todos los grupos, no solo los que faltan: pedir uno ya activo no es un error, y un
  // modelo que veía solo cuatro creía que los demás no existían (ya los tenía cargados).
  if (missing.length) own.push({ name: "mas_herramientas", description: `Agrega herramientas a esta conversación. Ya tienes: ${groups.join(", ")}. Puedes agregar: ${missing.map((g) => `${g.id} (${g.hint})`).join("; ")}. Si sabes el nombre de la herramienta y no la ves, ponla en «herramientas» y NÚCLEO agrega su grupo.`, input_schema: { type: "object", properties: { grupos: { type: "array", items: { type: "string", enum: GROUP_IDS } }, herramientas: { type: "array", items: { type: "string" } } }, additionalProperties: false } });
  // El asistente recibe la versión breve de cada descripción cuando existe: las reglas largas ya
  // están en sus instrucciones y en las recetas, y este texto se vuelve a leer en cada paso.
  const defs = TOOL_DEFS.filter((t) => names.has(t.name) && allowed(t, level)).map((t) => ({ name: t.name, description: t.breve ?? t.description, input_schema: t.name === "memoria" ? withSections(t.inputSchema) : t.inputSchema }));
  return [...own, ...defs];
}

/** Las partes de la memoria que conoce el asistente (con «reglas», que va primero). */
function withSections(schema: unknown): unknown {
  const s = structuredClone(schema) as { properties?: Record<string, { enum?: string[] }> };
  if (s.properties?.seccion) s.properties.seccion.enum = SECTIONS.map((x) => x.id);
  return s;
}

/** Lo que pide `mas_herramientas`: grupos por su nombre y herramientas sueltas (NÚCLEO busca su grupo).
 *  Devuelve los grupos activos desde ahora y qué responderle al modelo. */
export function moreTools(active: string[], args: Record<string, unknown>, level: AgentLevel): { groups: string[]; text: string; error: boolean } {
  const list = (k: string) => (Array.isArray(args[k]) ? (args[k] as unknown[]) : typeof args[k] === "string" ? [args[k]] : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  // Un nombre de herramienta puesto en «grupos» también sirve (y al revés).
  const asked = [...list("grupos"), ...list("herramientas")];
  if (!asked.length) return { groups: active, text: `Indica qué necesitas: un grupo (${GROUP_IDS.filter((g) => !active.includes(g)).join(", ")}) o el nombre de una herramienta.`, error: true };
  const add = new Set<string>();
  const out: string[] = [];
  for (const a of new Set(asked)) {
    if (GROUP_IDS.includes(a)) { if (active.includes(a)) out.push(`El grupo ${a} ya lo tenías: ${toolNames(a, level)}.`); else add.add(a); continue; }
    const def = TOOL_DEFS.find((t) => t.name === a);
    if (!def) { out.push(`«${a}» no existe en NÚCLEO: no la busques por otro nombre. Si hace falta, dile a la persona que esa función no está.`); continue; }
    if (!allowed(def, level)) { out.push(`${a} existe, pero el nivel de acceso de este negocio no la permite: la persona lo cambia en Configuración → Claude.`); continue; }
    const home = GROUPS.filter((g) => g.tools.includes(a));
    const has = home.find((g) => active.includes(g.id));
    if (has) out.push(`${a} ya la tenías (grupo ${has.id}).`);
    else if (home[0]) add.add(home[0].id);
  }
  const groups = GROUP_IDS.filter((g) => active.includes(g) || add.has(g));
  const gained = [...add].map((g) => `${g}: ${toolNames(g, level)}`);
  if (gained.length) out.unshift(`Listo: desde ahora tienes ${gained.join("; ")}.`);
  return { groups, text: out.join("\n"), error: !gained.length && out.every((l) => l.startsWith("«")) };
}
const toolNames = (group: string, level: AgentLevel): string => (GROUPS.find((g) => g.id === group)?.tools ?? []).filter((n) => allowed(TOOL_DEFS.find((t) => t.name === n), level)).join(", ") || "nada en tu nivel de acceso";

/* ───────── Acciones que NÚCLEO confirma con la persona antes de ejecutarlas ───────── */

/** Lo que no se deshace o sale del negocio: una confirmación por cada llamada. Enviar al SII
 *  (documentos y libros) no está aquí: lo aprueba la persona en un aviso del sistema que arma el
 *  backend (approval.rs), tanto para el asistente como para Claude. */
export const CONFIRM: Record<string, string> = {
  emitir_documento_sii: "emitir un documento tributario en el SII (no se puede deshacer)",
  emitir_venta_sii: "emitir el documento tributario de una venta en el SII (no se puede deshacer)",
  responder_intercambio_sii: "responder al emisor de un documento recibido",
  enviar_correo: "enviar un correo",
  correo_responder: "responder un correo",
  enviar_xml_cliente: "enviar el XML de una factura a la casilla del cliente",
  enviar_cobranza: "enviar avisos de cobranza por correo",
  whatsapp_enviar: "enviar un mensaje de WhatsApp",
  pedir_datos_envio: "pedirle al cliente los datos que faltan para despachar su pedido",
  web_subir: "subir archivos a un sitio web",
  correo_adjunto: "guardar en el computador un adjunto de un correo",
  registrar_ventas_mercadolibre: "registrar ventas de Mercado Libre (descuenta stock)",
  importar_clientes: "importar clientes en bloque",
  importar_ventas_historicas: "importar ventas históricas en bloque",
  sincronizar_woocommerce: "sincronizar con la tienda WooCommerce",
  anular_cobro: "anular un cobro (la venta vuelve a «Te deben»)",
  conciliar_lote: "conciliar varios movimientos del banco de una vez",
  ajustar_stock: "corregir el stock de tus productos",
  recibir_orden_compra: "sumar al stock lo que llegó de una orden de compra",
  mover_cobro: "pasar un cobro a otra cuenta de dinero",
  cobros_a_su_canal: "pasar cobros de la tienda y de Mercado Libre a su cuenta y anotar comisiones",
  registrar_nota_credito: "registrar una nota de crédito (anula o rebaja una factura en NÚCLEO)",
  anular_venta: "anular una venta (devuelve su stock)",
  usar_saldo_cliente: "usar o devolver el dinero de una venta anulada",
  ajustar_saldo: "ajustar el saldo de una cuenta (comisión o corrección)",
};

export { RISKY_CLICK } from "../agent/webFlow";

/* Cuándo se le pide permiso a la persona (D-ASIST-09). Lo elige ella en Configuración → Asistente:
 *  - «minimo»: solo lo que no se deshace (emitir un documento tributario; pagar, firmar, aceptar
 *    condiciones o borrar en un sitio).
 *  - «envios»: además, lo que sale hacia un tercero (correos, WhatsApp, cobranza).
 *  - «todo»: además, cada clic que guarda o envía algo en un sitio y el resto de CONFIRM.
 *  Un aviso por cada clic de «Siguiente» le quitaba a la persona más tiempo que hacer el trámite. */
const ALWAYS = ["emitir_documento_sii", "emitir_venta_sii", "responder_intercambio_sii", "registrar_nota_credito", "anular_venta", "usar_saldo_cliente", "conciliar_lote"];
/** No se deshace: aunque la persona pulse «Hacer» en una propuesta, se le pregunta una vez más. */
export const irreversible = (name: string): boolean => ALWAYS.includes(name);
const OUTBOUND = ["enviar_correo", "correo_responder", "enviar_xml_cliente", "enviar_cobranza", "whatsapp_enviar", "pedir_datos_envio"];

/** Herramientas cuya salida NÚCLEO puede aprobar con su propio aviso, y el tipo de salida que la
 *  política del negocio mira (Agentes → Permisos y horario). */
export const OUT_KIND: Record<string, string> = {
  enviar_correo: "correo", correo_responder: "correo", enviar_xml_cliente: "correo", pedir_datos_envio: "correo", enviar_cobranza: "cobranza", whatsapp_enviar: "whatsapp",
};

/** Lo que se le pregunta a la persona antes de ejecutar una herramienta, o nada. */
export function confirmTool(level: ConfirmLevel, name: string, args: Record<string, unknown> = {}): string | undefined {
  const what = CONFIRM[name];
  if (!what) return undefined;
  // Sin «confirmar» solo muestra el borrador: no timbra, no usa folio y no hay nada que autorizar.
  if (name === "emitir_venta_sii" && args.confirmar !== true) return undefined;
  // Calzar con lo que ya estaba registrado no mueve dinero: se puede deshacer y no hay qué autorizar.
  if (name === "conciliar_lote" && args.solo === "registrados") return level === "todo" ? what : undefined;
  if (level === "todo" || ALWAYS.includes(name) || (level === "envios" && OUTBOUND.includes(name))) return what;
  return undefined;
}

/** Lo que se le pregunta antes de un clic en una página, según lo que dice el control. */
export function confirmClick(level: ConfirmLevel, label: string | undefined, ref: string): string | undefined {
  if (label === undefined) return level === "todo" ? `hacer clic en el control ${ref} de la página (no sé qué dice)` : undefined;
  if (HARD_STOP.test(label) || (level === "todo" && RISKY_CLICK.test(label))) return `hacer clic en «${label}» en la página web`;
  return undefined;
}

/** Rótulos de los controles («w12» → «Pagar») leídos en los resultados del navegador. */
export function webLabels(result: string, into: Map<string, string>): void {
  for (const m of result.matchAll(/\[(w\d+)\] \S+ «([^»]*)»/g)) into.set(m[1] ?? "", m[2] ?? "");
}
