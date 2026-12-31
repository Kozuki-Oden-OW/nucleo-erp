// Los datos con que se contesta un mensaje (D-AG-26): quién escribe y si eso está comprobado, qué
// producto nombra, qué documento pide y si es suyo. Lo decide el programa: la IA redacta con lo que
// sale de aquí y no puede agregarle nada.
import type { Backend, Customer, DeskOrder, Product, PurchaseOrderDetail, SiiDocument } from "../data";
import { formatDate, formatMoney } from "../lib/format";
import { normalizar } from "./mailText";

const ok = async <T,>(p: Promise<T>, or: T): Promise<T> => p.catch(() => or);
const pesos = (n: number) => formatMoney(Math.round(n));
export const digits9 = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-9);
export const FREE_MAIL = /@(gmail|hotmail|outlook|live|yahoo|icloud|vtr|msn|me|proton|protonmail)\./i;
const rutKey = (s: string | null | undefined) => (s ?? "").replace(/[^0-9kK]/g, "").toUpperCase();

/* ───────── Quién escribe ───────── */

export interface Known { customer: Customer | null; /** Cómo se le reconoció. Por el nombre no basta para entregarle datos suyos. */ by: "correo" | "dominio" | "telefono" | "nombre" | null }
export async function identify(backend: Backend, w: { email?: string; phone?: string; name?: string }): Promise<Known> {
  const email = (w.email ?? "").toLowerCase().trim();
  const has = (c: Customer, f: (m: string) => boolean) => [c.email, c.invoice_email].some((m) => f((m ?? "").toLowerCase()));
  if (email) {
    const exact = (await ok(backend.searchCustomers(email), [] as Customer[])).filter((c) => has(c, (m) => m === email));
    if (exact.length) return { customer: exact[0]!, by: "correo" };
    if (!FREE_MAIL.test(email)) {
      const d = email.split("@")[1] ?? "";
      const by = d ? (await ok(backend.searchCustomers(d), [] as Customer[])).filter((c) => has(c, (m) => m.endsWith(`@${d}`))) : [];
      if (by.length === 1) return { customer: by[0]!, by: "dominio" };
    }
  }
  const phone = digits9(w.phone);
  if (phone.length === 9) {
    const by = (await ok(backend.searchCustomers(phone), [] as Customer[])).filter((c) => digits9(c.phone) === phone);
    if (by.length === 1) return { customer: by[0]!, by: "telefono" };
  }
  const name = (w.name ?? "").trim();
  if (name.length > 3) {
    const hits = await ok(backend.searchCustomers(name), [] as Customer[]);
    const c = hits.find((x) => normalizar(x.name) === normalizar(name)) ?? (hits.length === 1 ? hits[0] : undefined);
    if (c) return { customer: c, by: "nombre" };
  }
  return { customer: null, by: null };
}
/** ¿Se le pueden entregar datos de esa ficha (facturas, pedidos, lo que debe)? */
export const isVerified = (k: Known): boolean => !!k.customer && (k.by === "correo" || k.by === "dominio" || k.by === "telefono");

/* ───────── Qué producto ───────── */

interface Code { core: string; suffix: string; at: number }
const CODE = /\b([a-z]{1,8})([ -]?)(\d{1,5})[ -]?([a-z]{0,4}\+?)(?![a-z0-9])/g;
const UNIT = /^(?:de|a|y|o|c|cm|mm|ml|lt|lts|kg|un|und|hr|hrs|cada|por|con|sin|dias?|para|en)$/;
const NOT_CODE = /^(?:rut|fono|tel|oc|n|no|nro|num|art|piso|of|depto|cel|iso|rango|de|a|y|o|entre|son|las?|los|ip|cot|ven|necesito|quiero|cotizar|precio|total|unos|unas|x|por|al|hasta|desde|menos|minimo|usb|wifi|ano|anos)$/;
export function codesIn(text: string): Code[] {
  const t = normalizar(text).replace(/[|,;:()/]/g, " ").replace(/\s+/g, " ");
  const out: Code[] = [];
  for (const m of t.matchAll(CODE)) {
    // «8 °C, 30 días» no es un modelo «C 30».
    if (NOT_CODE.test(m[1]!) || (m[1]!.length === 1 && m[2] === " ")) continue;
    const suffix = UNIT.test(m[4]!) ? "" : m[4]!;
    out.push({ core: `${m[1]}${Number(m[3])}`, suffix, at: m.index });
  }
  return out;
}
const words = (s: string) => normalizar(s).replace(/[^a-z0-9+ ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !/^(?:de|del|la|el|los|las|con|y|o|a|rango|c|hr|un|una)$/.test(w));

/** Lo que acompaña a un equipo y lleva su mismo código en el nombre. */
const ACCESSORY = /^(?:sondas?|soportes?|kits?|fundas?|cargador(?:es)?|baterias?|pilas?|repuestos?|cables?|estuches?|maletin(?:es)?|filtros?|adaptador(?:es)?|tapas?|bases?|correas?|licencias?|servicios?|verificacion(?:es)?|calibracion(?:es)?|arriendos?|cursos?|instalacion(?:es)?|membresias?)$/;
/** El producto que nombra un texto. `sure`: el código calza y ningún otro calza igual de bien. */
export function matchProduct(text: string, products: Product[]): { product: Product; sure: boolean } | null {
  const asked = codesIn(text);
  if (!asked.length) return null;
  let best: { p: Product; n: number }[] = [];
  const plain = normalizar(text).replace(/[|,;:()/]/g, " ").replace(/\s+/g, " ");
  for (const code of asked) {
    const before = new Set(words(plain.slice(0, code.at))), after = new Set(words(plain.slice(code.at)));
    const list = products.map((p) => ({ p, c: codesIn(p.name)[0] })).filter((x) => x.c?.core === code.core);
    if (!list.length) continue;
    // «RC-4HC» no es «RC-4H»: si existe el que calza entero, es ese.
    const same = list.filter((x) => x.c!.suffix === code.suffix);
    const pool = same.length && code.suffix ? same : list;
    const scored = pool.map(({ p, c }) => {
      const name = normalizar(p.name);
      const head = words(name.slice(0, c!.at));
      const tail = words(name.slice(c!.at)).slice(1).filter((w) => !/^[-+]?\d/.test(w));
      let n = 5;
      if (c!.suffix !== code.suffix) n -= code.suffix && c!.suffix ? 2 : 1;
      for (const w of head) n += before.has(w) ? 1 : ACCESSORY.test(w) ? -3 : -0.5;   // «Sonda RC-5+» no es el equipo
      for (const w of tail.slice(0, 5)) n += after.has(w) || (before.has(w) && !ACCESSORY.test(w)) ? 1.5 : -1;
      return { p, n };
    }).sort((a, b) => b.n - a.n);
    if (scored[0] && (!best.length || scored[0].n > best[0]!.n)) best = scored;
  }
  if (!best.length) return null;
  return { product: best[0]!.p, sure: best[0]!.n >= 3 && (best.length === 1 || best[0]!.n - best[1]!.n >= 1) };
}

/** Precio y stock de un producto, como se le dicen a un cliente. El stock exacto no se cuenta. */
export function productFact(p: Product, ivaPpm: number | null, qty: number | null, eta: string | null): string {
  const iva = ivaPpm && p.taxable ? ` + IVA, ${pesos(p.price_minor * (1 + ivaPpm / 1_000_000))} con IVA incluido` : "";
  const have = Math.floor(p.on_hand_milli / 1000);
  const stock = p.kind === "servicio" ? "es un servicio"
    // En negativo no es «no queda»: es que falta anotar una entrada, y no se sabe cuánto hay.
    : have < 0 && !eta ? "disponibilidad por confirmar"
    : have <= 0 ? `sin stock ahora${eta ? `; llega el ${formatDate(eta)}` : "; no hay fecha de llegada anotada"}`
    : qty && have < qty ? `hay stock de ${have}, no alcanza para ${qty}${eta ? `; llegan más el ${formatDate(eta)}` : ""}` : "con stock disponible";
  return `${p.name}: ${p.price_minor > 0 ? `${pesos(p.price_minor)} cada uno${iva}` : "sin precio de lista"}; ${stock}.`;
}
/** Cuándo llega lo que está pedido a un proveedor. */
export async function etaOf(backend: Backend, uids: string[], today: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!uids.length) return out;
  const open = (await ok(backend.listPurchaseOrders(""), [])).filter((o) => o.expected_date && o.expected_date >= today && !/anulad|recibid|cerrad/.test(o.status)).slice(0, 12);
  for (const o of open) {
    const d = await ok(backend.purchaseOrder(o.uid), null as PurchaseOrderDetail | null);
    for (const l of d?.lines ?? []) if (l.product_uid && uids.includes(l.product_uid) && l.qty_milli > l.received_milli && (!out.has(l.product_uid) || out.get(l.product_uid)! > o.expected_date!)) out.set(l.product_uid, o.expected_date!);
  }
  return out;
}

/* ───────── Sus pedidos y sus documentos ───────── */

export function orderFact(o: DeskOrder): string {
  const ship = o.pickup ? (o.shipping.state === "hecho" ? "ya se retiró" : "se retira en bodega")
    : o.tracking ? `despachado por ${o.carrier ?? "courier"}, número de seguimiento ${o.tracking}${o.tracking_url ? ` (${o.tracking_url})` : ""}${o.shipping.label ? `, estado: ${o.shipping.label.toLowerCase()}` : ""}`
    : o.shipping.state === "pendiente" ? "todavía no se despacha" : o.shipping.label.toLowerCase();
  return `Su compra ${o.number}${o.reference ? ` (${o.reference})` : ""} del ${formatDate(o.issue_date)}: ${o.products ?? "sin detalle"}; ${ship}${o.invoice_label ? `; ${o.invoice_label}` : ""}.`;
}
/** Un documento tributario se le entrega solo a su dueño: el RUT de su ficha es el del documento. */
export const ownsDoc = (k: Known, d: SiiDocument): boolean => isVerified(k) && !!rutKey(d.receptor_rut) && rutKey(d.receptor_rut) === rutKey(k.customer!.rut);
/** Facturas, boletas y guías vigentes de ese cliente, la más nueva primero. */
export function docsOf(k: Known, docs: SiiDocument[], ambiente: string): SiiDocument[] {
  return docs.filter((d) => d.ambiente === ambiente && [33, 34, 39, 41, 52].includes(d.tipo) && (d.estado === "aceptado" || d.estado === "reparos") && !/anulad/i.test(d.related ?? "") && ownsDoc(k, d))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.folio - a.folio);
}

/** Compra pública: la lleva otra persona y no se contesta sola. */
const PUBLIC_OC = /\b\d{2,7}-\d{1,6}-(?:[a-z]{2}|cot)\d{2}\b/i;
export const isPublicBuying = (text: string, email: string): boolean => PUBLIC_OC.test(text) || /@(?:[\w.-]+\.)?(?:gob\.cl|redsalud\.\w+|mercadopublico\.cl)$/i.test(email) || /mercado p[uú]blico|compra [aá]gil/i.test(text);
