// Lo que el asistente ofrece según la pantalla en que está la persona: su avatar acompaña en todo
// NÚCLEO y, al tocarlo, propone lo que tiene sentido ahí (facturar, despachar, analizar un cliente,
// comprar, cuadrar el stock con la tienda…). Son encargos ya redactados: un clic y se los pasa.
export interface ScreenHelp {
  /** Nombre de la pantalla, como lo ve la persona. */
  title: string;
  ideas: string[];
}

const GENERAL: ScreenHelp = {
  title: "NÚCLEO",
  ideas: [
    "¿Cómo va el negocio hoy y qué debería atender primero?",
    "¿Qué vence esta semana?",
    "¿Quién me debe y hace cuánto?",
    "Dame tres ideas concretas para vender más este mes, con mis datos.",
  ],
};

const STOCK = [
  "¿Qué productos están por quedarse sin stock?",
  "Compara el stock y los precios con la tienda WooCommerce y dime las diferencias.",
  "¿Qué me conviene comprar para no quedar sin stock?",
  "¿Qué productos me dejan más margen y cuáles menos?",
];

/** La ayuda de una pantalla. `path` es la ruta partida: ["ventas", "nueva"], ["clientes", "<id>"]… */
export function screenHelp(path: string[]): ScreenHelp {
  const [section, second] = path;
  const one = !!second && second !== "nueva" && second !== "nuevo"; // la ficha de algo ya creado
  switch (section) {
    case "inicio":
      return { title: "Inicio", ideas: ["¿Cómo va el negocio hoy y qué debería atender primero?", "¿Qué pedidos puedo despachar hoy?", "¿Qué vence esta semana?", "¿Qué documentos del SII están sin enviar?"] };
    case "ventas":
      if (second === "nueva") return { title: "Nueva venta", ideas: ["Ayúdame a armar esta venta: te digo el cliente y los productos.", "Crea la venta desde una cotización aceptada.", "Revisa si al cliente le falta algún dato para facturar."] };
      if (one) return { title: "esta venta", ideas: ["Revisa esta venta y dime qué le falta para facturarla.", "Prepara el envío de esta venta.", "Redacta el aviso al cliente con su factura y su seguimiento.", "Anota las series de los equipos de esta venta."] };
      return { title: "Ventas", ideas: ["¿Qué ventas están sin facturar?", "¿Qué ventas siguen sin pago y hace cuánto?", "Crea una venta: te digo el cliente y los productos.", "¿Hay borradores repetidos o ventas por confirmar?"] };
    case "cotizaciones":
      return { title: "Cotizaciones", ideas: ["Arma una cotización: te digo el cliente y los productos.", "¿Qué cotizaciones enviadas siguen sin respuesta?", "Convierte en venta la cotización que te indique.", "Redacta el correo para enviar una cotización."] };
    case "pedidos":
      return { title: "Mesa de pedidos", ideas: ["¿Qué pedidos puedo despachar hoy y cuáles están detenidos?", "Pídeles a los clientes los datos que faltan para despachar.", "¿A quién falta avisarle su despacho o su factura?", "¿Qué ventas están listas para facturar?"] };
    case "envios":
      return { title: "Envíos", ideas: ["¿Qué envíos van atrasados o con problemas?", "Prepara el envío de la venta que te indique.", "Revisa en el courier el estado de los envíos en camino.", "¿Qué paquetes están esperando que el cliente los retire?"] };
    case "clientes":
      if (one) return { title: "este cliente", ideas: ["Analiza este cliente: qué compra, cuánto debe y qué le puedo ofrecer.", "Completa los datos de este cliente con el SII.", "Redacta un correo para este cliente.", "Arma una cotización para este cliente."] };
      return { title: "Clientes", ideas: ["¿Qué clientes no compran hace tiempo y conviene contactar?", "¿Quién me debe y hace cuánto?", "¿Qué clientes tienen la ficha incompleta para facturar?", "¿Cuáles son mis mejores clientes este año?"] };
    case "productos":
      return { title: one ? "este producto" : "Productos", ideas: one ? ["Analiza este producto: cuánto se vende, su margen y su stock.", ...STOCK.slice(1, 3)] : STOCK };
    case "inventario":
      return { title: "Inventario", ideas: STOCK };
    case "compras":
    case "proveedores":
      return { title: section === "compras" ? "Compras" : "Proveedores", ideas: ["¿Qué me conviene comprar para no quedar sin stock?", "Propón una orden de compra con lo que más se vende y menos stock tiene.", "¿Qué les debo a los proveedores y cuándo vence?", "Registra una compra: te digo el proveedor y los productos."] };
    case "dinero":
      return { title: "Dinero", ideas: ["Cuadra los movimientos del banco con las ventas y los gastos.", "¿Quién me debe y hace cuánto? Arma la ronda de cobranza.", "¿Cuánto dinero tendré disponible este mes?", "¿Qué pagos vencen esta semana?"] };
    case "gastos":
      return { title: "Gastos", ideas: ["¿En qué estoy gastando más este mes?", "Registra un gasto: te digo cuánto y en qué.", "¿Qué gastos se repiten cada mes?"] };
    case "contabilidad":
      return { title: "Impuestos", ideas: ["¿Cuánto IVA llevo este mes?", "¿Qué documentos del SII están sin enviar o con reparos?", "¿Qué folios se me están acabando?"] };
    case "analisis":
      return { title: "Análisis y reportes", ideas: ["Resume cómo va el negocio este mes frente al anterior.", "¿Qué productos y clientes me dejan más margen?", "Dame tres ideas concretas para vender más este mes, con mis datos.", "¿Qué debería dejar de vender?"] };
    case "comex":
      return { title: "COMEX", ideas: ["Calcula el costo final de una importación: te doy los datos.", "¿A qué precio debo vender un producto importado para ganar lo que quiero?", "Compara dos formas de traer la misma carga."] };
    case "promociones":
      return { title: "Descuentos y promociones", ideas: ["¿Qué productos conviene poner en promoción por tener mucho stock?", "¿Qué descuento puedo dar sin perder margen?", ...GENERAL.ideas.slice(3)] };
    case "documentos":
      return { title: "Documentos", ideas: ["Busca un documento: te digo de qué cliente o venta.", "¿Qué facturas están sin su PDF guardado?", ...GENERAL.ideas.slice(0, 1)] };
    default:
      return GENERAL;
  }
}

/**
 * El encargo con la pantalla en que se pidió, para que «esta venta» o «este cliente» se entienda: el
 * asistente puede mirar esa pantalla con su herramienta antes de responder.
 */
export function askFromScreen(text: string, path: string[]): string {
  const where = screenHelp(path).title;
  const route = `/${path.join("/")}`;
  return `${text.trim()}\n(Te lo pido desde la pantalla de ${where}, ruta ${route}: si hace falta, mírala antes de responder.)`;
}

/** Lo que la persona escribió, sin la línea que agrega NÚCLEO con la pantalla en que estaba. */
export function withoutScreen(text: string): string { return text.replace(/\n\(Te lo pido desde la pantalla de [^\n]*\)\s*$/, "").trim(); }

/* ───────────── Dónde está el avatar y si la persona lo ocultó (en este computador) ───────────── */

export interface DockPrefs { hidden: boolean; /** Distancia al borde derecho e inferior, en píxeles. */ right: number; bottom: number }
export const DOCK_SIZE = 72;
const MARGIN = 8;
const KEY = "nucleo.asistente.dock";
const DEFAULT: DockPrefs = { hidden: false, right: 16, bottom: 16 };

/** Deja el avatar dentro de la ventana, aunque la ventana se achique. */
export function clampDock(right: number, bottom: number, width: number, height: number, size = DOCK_SIZE): { right: number; bottom: number } {
  const fit = (v: number, room: number) => Math.round(Math.max(MARGIN, Math.min(v, Math.max(MARGIN, room - size - MARGIN))));
  return { right: fit(right, width), bottom: fit(bottom, height) };
}

export function loadDock(): DockPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<DockPrefs>;
    return { hidden: v.hidden === true, right: Number.isFinite(v.right) ? Number(v.right) : DEFAULT.right, bottom: Number.isFinite(v.bottom) ? Number(v.bottom) : DEFAULT.bottom };
  } catch { return { ...DEFAULT }; }
}
export function saveDock(p: DockPrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* sin almacenamiento: vale para esta sesión */ }
}
