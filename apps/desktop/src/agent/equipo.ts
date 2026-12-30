// Herramientas del equipo de NÚCLEO (D-AG-21 a D-AG-24): todo lo que hay que saber de un cliente
// para contestarle, el cuadre explicado del banco, inventario y órdenes de compra, a quién venderle y
// recados. Cada una junta en una sola llamada lo que antes eran cinco o seis consultas.
import type { Backend } from "../data";
import type { BankSquare, BankSuggestion, Customer, InboxMail, MoneyAccount, Opportunity, Product, Prospect, PurchaseOrderDetail, ReconcileKind, StatementLineView, StockAnalysis } from "../data/types";
import { formatMoney, todayIso } from "../lib/format";
import { normalizar, recortar, sinCita, textoLimpio } from "./mailText";
import { shortDate } from "./inbox";
import { answeredBy, ownWords } from "./replies";
import type { ToolResult } from "./tools";

type Args = Record<string, unknown>;
export interface TeamHelpers {
  findMail(b: Backend, a: Args): Promise<{ mail: InboxMail; account: string }>;
  bankAccount(b: Backend, ref: string): Promise<MoneyAccount>;
  sure(g: BankSuggestion | undefined): boolean;
  actionOf(line: string, g: BankSuggestion): Record<string, unknown>;
  /** Ejecuta otra herramienta con sus mismas reglas. */
  run(name: string, a: Args): Promise<ToolResult>;
  changed(): void;
}

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });
const str = (a: Args, k: string): string => (typeof a[k] === "string" ? (a[k] as string).trim() : typeof a[k] === "number" ? String(a[k]) : "");
const num = (a: Args, k: string): number | null => (typeof a[k] === "number" && Number.isFinite(a[k]) ? (a[k] as number) : null);
const pesos = (n: number) => formatMoney(Math.round(n));
const qty = (m: number | null | undefined) => ((m ?? 0) / 1000).toLocaleString("es-CL", { maximumFractionDigits: 3 });
const ok = async <T,>(p: Promise<T>, or: T): Promise<T> => p.catch(() => or);
const one = (s: string) => s.replace(/\s*\n\s*/g, " ⏎ ").trim();
const digits9 = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-9);
const FREE = /@(gmail|hotmail|outlook|live|yahoo|icloud|vtr)\./i;

/* ───────── Todo lo de un cliente para contestarle ───────── */

/** Códigos («RC-51H», «GSP-6») y palabras con que buscar los productos que nombra un mensaje. */
export function productHints(t: string): string[] {
  const codes = [...t.matchAll(/\b[A-Za-z]{1,6}[- ]?\d{1,4}[A-Za-z+]{0,4}\b/g)].map((m) => m[0]).filter((c) => !/^(rut|fono|tel|oc|n|no|nro|art|piso|of|depto|cel|iso|hrs?|kg|cm|mm|ml|lt)[- ]?\d/i.test(c));
  const STOP = new Set("hola buenas buenos tardes dias noches estimado estimada estimados gracias favor necesito necesitamos quiero quisiera cotizar cotizacion precio valor cuanto cuesta tienen disponible stock envio enviar factura orden compra correo datos cliente empresa saludos atentamente junto adjunto podrian puede pueden ustedes nosotros sobre desde hasta para como este esta estos estas cual cuales donde cuando favor consulta informacion solicito solicitud unidades unidad equipo equipos producto productos muchas quedo atento atenta espera".split(" "));
  const words = normalizar(t).replace(/[^a-z0-9ñ ]+/g, " ").split(/\s+/).filter((w) => w.length > 4 && !STOP.has(w) && !/\d/.test(w));
  return [...new Set([...codes, ...words])].slice(0, 14);
}

/** El número de la orden de compra que nombra un texto («OC 1234-56-SE26», «Orden de Compra N° 228»). */
export function ocOf(t: string): string {
  const m = /(?:\borden(?:es)?\s+(?:de\s+)?compra|\bo\.?\s?c\.?)\s*(?:n[°ºo.]*|nro\.?|n[uú]mero|#|:)?\s*[:#]?\s*(\d[\dA-Za-z]*(?:[-/.][\dA-Za-z]+){0,4})/i.exec(t.replace(/_/g, " "));
  const v = (m?.[1] ?? "").replace(/[-/.]$/, "").toUpperCase().replace(/\.PDF$/i, "");
  return v.replace(/\D/g, "").length >= 2 ? v : "";
}
/** La misma orden escrita de otra forma («2274/304», «OC 2274-0304»). */
export const sameOc = (a: string, b: string): boolean => {
  const key = (s: string) => (s.toUpperCase().replace(/^.*?(?=\d)/, "").match(/[A-Z]*\d+|[A-Z]+/g) ?? []).map((p) => p.replace(/^0+(?=\d)/, "")).join("-");
  return !!key(a) && key(a) === key(b);
};

export async function productsFor(backend: Backend, t: string, max = 5): Promise<Product[]> {
  const score = new Map<string, { p: Product; n: number }>();
  for (const h of productHints(t)) {
    const code = /\d/.test(h);
    const hits = await ok(backend.searchProducts(h), [] as Product[]);
    // Una palabra que calza con medio catálogo no dice cuál es.
    if (!hits.length || (!code && hits.length > 12)) continue;
    for (const p of hits.slice(0, 8)) { const s = score.get(p.uid) ?? { p, n: 0 }; s.n += code ? 5 : 1 / Math.sqrt(hits.length); score.set(p.uid, s); }
  }
  return [...score.values()].filter((s) => s.n >= 0.5).sort((a, b) => b.n - a.n).slice(0, max).map((s) => s.p);
}

async function clientContext(backend: Backend, a: Args, h: TeamHelpers): Promise<string> {
  let email = "", phone = "", name = str(a, "cliente"), question = str(a, "texto"), channel: "correo" | "whatsapp" = "whatsapp";
  const out: string[] = [];
  let mail: InboxMail | null = null;
  if (str(a, "correo")) {
    const got = await h.findMail(backend, a);
    mail = got.mail; channel = "correo";
    email = (mail.reply_to || mail.from_email).toLowerCase();
    name = name || mail.from_name;
    const body = sinCita(textoLimpio({ text: mail.text, html: mail.html })).texto;
    question = `${mail.subject}\n${body}`;
    const box = got.account === (await backend.mailStatus()).from_email ? null : got.account;
    const [inn, sent] = await Promise.all([ok(backend.mailInbox({ from: email, limit: 12, account: box }).then((r) => r.mails), [] as InboxMail[]), ok(backend.mailInbox({ sent: true, to: email, limit: 12, account: box }).then((r) => r.mails), [] as InboxMail[])]);
    const done = answeredBy(mail, sent);
    out.push(`CORREO DE ${mail.from_name || email} <${email}> · ${shortDate(mail.date)} · «${mail.subject}»`, recortar(body, 2500));
    const po = ocOf(`${mail.subject} ${mail.attachments.map((x) => x.name).join(" ")} ${body.slice(0, 600)}`);
    if (po) {
      const has = (await ok(backend.deskOrders(null), [])).filter((o) => sameOc(o.reference ?? "", po) && o.commercial_state !== "anulada");
      out.push(has.length ? `La orden de compra ${po} YA TIENE su venta: ${has.map((o) => `${o.number} (${o.next_label})`).join(", ")}. No crees otra.` : `Trae la orden de compra ${po} y no se ve una venta con ella: comprueba con listar_ventas antes de crearla.`);
    }
    if (mail.attachments.length) out.push(`Adjuntos: ${mail.attachments.map((x) => x.name).join(", ")} (léelos con correo_adjunto si hacen falta)`);
    out.push(done ? `YA SE LE RESPONDIÓ el ${shortDate(done.date)}: ${recortar(one(ownWords(done)), 400)}. No le escribas lo mismo otra vez.` : "Todavía no se le responde.");
    const thread = [...inn.filter((m) => m.message_id !== mail!.message_id).map((m) => ({ m, us: false })), ...sent.map((m) => ({ m, us: true }))].sort((x, y) => Date.parse(x.m.date) - Date.parse(y.m.date)).slice(-7);
    if (thread.length) out.push("", "LO CONVERSADO POR CORREO (del más antiguo al más nuevo)", ...thread.map(({ m, us }) => `- ${shortDate(m.date)} · ${us ? "el negocio" : m.from_name || email} · «${recortar(m.subject, 60)}»: ${recortar(one(us ? ownWords(m) : sinCita(textoLimpio({ text: m.text, html: m.html })).texto), 420)}`));
  } else {
    const chat = str(a, "chat") || str(a, "telefono");
    if (chat) { if (digits9(chat).length === 9) phone = digits9(chat); else name = name || chat; }
    if (!chat && !name) throw new Error("Indica a quién hay que contestarle: «correo» (su número en la bandeja), «chat», «telefono» o «cliente».");
  }

  // Quién es, según las fichas: por su correo, su teléfono, su dominio o su nombre.
  let c: Customer | null = null;
  if (email) {
    const hits = await ok(backend.searchCustomers(email), [] as Customer[]);
    c = hits.find((x) => [x.email, x.invoice_email].some((m) => (m ?? "").toLowerCase() === email)) ?? null;
    if (!c && !FREE.test(email)) { const d = email.split("@")[1]!; const by = (await ok(backend.searchCustomers(d), [] as Customer[])).filter((x) => [x.email, x.invoice_email].some((m) => (m ?? "").toLowerCase().endsWith(`@${d}`))); if (by.length === 1) c = by[0]!; }
  }
  if (!c && phone) c = (await ok(backend.searchCustomers(phone), [] as Customer[])).find((x) => digits9(x.phone) === phone) ?? null;
  if (!c && name) { const hits = await ok(backend.searchCustomers(name), [] as Customer[]); const k = normalizar(name); c = hits.find((x) => normalizar(x.name) === k) ?? (hits.length === 1 ? hits[0]! : null); }

  if (c) {
    const [d, orders, quotes] = await Promise.all([backend.customer(c.uid), ok(backend.deskOrders(null), []), ok(backend.listQuotes(c.name), [])]);
    out.push("", `CLIENTE ${c.name} · RUT ${c.rut ?? "—"} · ${c.email ?? "sin correo"} · ${c.phone ?? "sin teléfono"} · ${[c.address, c.commune, c.city].filter(Boolean).join(", ") || "sin dirección"} · ${c.credit_enabled ? `crédito a ${c.payment_terms_days} días` : "paga al contado"}${c.requires_po ? " · trabaja con orden de compra" : ""}`,
      `Ha comprado ${d.sales_count} ${d.sales_count === 1 ? "vez" : "veces"}${d.last_sale_date ? `, la última el ${d.last_sale_date}` : ""}. ${d.receivable_minor > 0 ? `Debe ${pesos(d.receivable_minor)}.` : "No debe nada."}`);
    const mine = new Map(orders.filter((o) => o.customer_name === c!.name).map((o) => [o.number, o]));
    const recent = d.recent.filter((s) => s.commercial_state !== "anulada").slice(0, 5);
    if (recent.length) out.push("Sus últimas ventas:", ...recent.map((s) => {
      const o = mine.get(s.number);
      return `- ${s.number || "(borrador)"} del ${s.issue_date} · ${pesos(s.total_minor)}${s.commercial_state === "borrador" ? " · sin confirmar" : s.total_minor > s.paid_minor ? ` · debe ${pesos(s.total_minor - s.paid_minor)}` : " · pagada"}${o ? `${o.reference ? ` · ${o.reference}` : ""}${o.products ? ` · ${o.products}` : ""}${o.invoice_label ? ` · ${o.invoice_label}` : " · sin factura todavía"}${o.tracking ? ` · despachado por ${o.carrier ?? "courier"}, seguimiento ${o.tracking}${o.tracking_url ? ` ${o.tracking_url}` : ""}` : o.pickup ? " · retira en bodega" : o.shipping.state === "pendiente" ? ` · sin despachar${o.ship_missing?.length ? ` (falta ${o.ship_missing.join(", ")})` : ""}` : ""}` : ""}`;
    }));
    const q = quotes.filter((x) => x.status !== "anulada").slice(0, 4);
    if (q.length) out.push("Sus cotizaciones:", ...q.map((x) => `- ${x.number} del ${x.issue_date} · ${pesos(x.total_minor)} · ${x.status}${x.valid_until ? ` · vale hasta el ${x.valid_until}` : ""}`));
  } else out.push("", `No está entre los clientes de NÚCLEO${email ? ` (${email})` : ""}: puede ser alguien nuevo.`);

  const b = await ok(backend.business(), null);
  const items = await productsFor(backend, question);
  if (items.length) {
    const rate = b?.tax_enabled ? (b.tax_rate_ppm ?? 0) : 0;
    out.push("", "PRODUCTOS QUE PARECE NOMBRAR (comprueba que sea ese)", ...items.map((p) => `- ${p.name} · SKU ${p.sku || "—"} · ${pesos(p.price_minor)} neto${rate && p.taxable ? ` (${pesos(p.price_minor * (1 + rate / 1_000_000))} con IVA)` : ""} · ${p.kind === "servicio" ? "servicio" : p.on_hand_milli > 0 ? `${qty(p.on_hand_milli)} en stock` : "SIN STOCK"}`));
  }
  if (b) out.push("", `EL NEGOCIO: ${[b.name, b.legal_name && b.legal_name !== b.name ? b.legal_name : "", b.rut ? `RUT ${b.rut}` : "", b.address, b.phone, b.email].filter(Boolean).join(" · ")}`);
  const saved = await ok(backend.libraryList("respuesta"), []);
  if (saved.length) out.push(`Respuestas guardadas: ${saved.slice(0, 15).map((x) => `${x.name}${x.about ? ` (${recortar(x.about, 60)})` : ""}`).join("; ")}.`);
  const like = question ? await ok(backend.replyExamplesFind(question, email || name, channel, 3), []) : [];
  if (like.length) out.push("", "ASÍ HA RESPONDIDO EL NEGOCIO ANTES (imita el trato y el largo; los datos de entonces pueden haber cambiado)", ...like.map((e) => `- Preguntaron: ${recortar(one(e.question), 260)}\n  Respondió: ${recortar(one(e.answer), 700)}`));
  return out.join("\n").slice(0, 12_000);
}

/* ───────── El cuadre del banco ───────── */

export function squareText(s: BankSquare): string {
  const row = (label: string, v: { count: number; amount_minor: number }, sign: 1 | -1) => (v.count ? `- ${label}: ${v.count} por ${pesos(Math.abs(v.amount_minor))} → ${sign * v.amount_minor >= 0 ? "+" : "−"}${pesos(Math.abs(v.amount_minor))}` : "");
  const head = `${s.account} al ${s.date}: el banco dice ${pesos(s.bank_minor)} y NÚCLEO ${pesos(s.books_minor)}.`;
  if (s.diff_minor === 0 && !s.in_pending.count && !s.out_pending.count) return `${head} Está cuadrada.`;
  return [
    `${head} Diferencia: ${pesos(s.diff_minor)}${s.diff_minor > 0 ? " (el banco tiene más)" : s.diff_minor < 0 ? " (el banco tiene menos)" : ""}.`,
    "De dónde sale:",
    row("Entró al banco y no está en NÚCLEO", s.in_pending, 1),
    row("Salió del banco y no está en NÚCLEO", s.out_pending, 1),
    row("Marcados como ignorados", s.ignored, 1),
    row("Cobros o traspasos en NÚCLEO que no llegaron al banco", s.in_missing, -1),
    row("Pagos o traspasos en NÚCLEO que no salieron del banco", s.out_missing, -1),
    s.opening_minor ? `- Antes del ${s.first_date} (saldo inicial mal puesto o días sin cartola): ${s.opening_minor > 0 ? "+" : "−"}${pesos(Math.abs(s.opening_minor))}` : "",
    s.crossed_minor ? `- Conciliados con fecha o monto distinto a cada lado: ${s.crossed_minor > 0 ? "+" : "−"}${pesos(Math.abs(s.crossed_minor))}` : "",
  ].filter(Boolean).join("\n");
}

const MONEY: ReconcileKind[] = ["cobrar", "cobrar_varias", "pagar_compra", "pagar_gasto", "gasto", "traspaso"];
const lineShort = (l: StatementLineView) => `${l.date} · ${l.amount_minor > 0 ? "abono" : "cargo"} ${pesos(Math.abs(l.amount_minor))} · ${recortar(l.description, 60)}${l.counterparty_name ? ` · ${l.counterparty_name}` : ""}`;

async function square(backend: Backend, a: Args, h: TeamHelpers): Promise<string> {
  const acc = await h.bankAccount(backend, str(a, "cuenta"));
  const [s, v] = await Promise.all([backend.bankSquare(acc.uid), backend.bankReconciliation(acc.uid)]);
  const pend = v.lines.filter((l) => l.status === "pendiente");
  const sure = pend.filter((l) => h.sure(l.suggestions[0]));
  const open = pend.filter((l) => !h.sure(l.suggestions[0])).sort((x, y) => Math.abs(y.amount_minor) - Math.abs(x.amount_minor));
  return [
    s ? squareText(s) : `${acc.name}: el banco todavía no informa un saldo (se carga con la cartola).`,
    ...(sure.length ? ["", `CON UNA SUGERENCIA SEGURA (${sure.length}): se resuelven juntos con conciliar_lote, después de mostrárselos a la persona`, ...sure.slice(0, 40).map((l) => { const g = l.suggestions[0]!; return `- ${lineShort(l)} → ${g.action.replace(/_/g, " ")}: ${g.label}${MONEY.includes(g.action) ? " (registra dinero)" : " (ya estaba registrado)"} · movimiento ${l.uid}`; })] : []),
    ...(open.length ? ["", `SIN IDENTIFICAR (${open.length}), de mayor a menor`, ...open.slice(0, 30).map((l) => `- ${lineShort(l)}${l.party ? ` · es tu ${l.party.kind} ${l.party.name}` : ""}${l.suggestions[0] ? ` · ¿${l.suggestions[0].label}?` : ""} · movimiento ${l.uid}`)] : []),
    ...(v.unmatched.length ? ["", `EN NÚCLEO Y NO EN EL BANCO (${v.unmatched.length})`, ...v.unmatched.slice(0, 20).map((u) => `- ${u.date} · ${u.document} · ${u.detail} · ${pesos(u.amount_minor)}`)] : []),
  ].join("\n");
}

async function reconcileBatch(backend: Backend, a: Args, h: TeamHelpers): Promise<ToolResult> {
  const acc = await h.bankAccount(backend, str(a, "cuenta"));
  const v = await backend.bankReconciliation(acc.uid);
  const asked = Array.isArray(a.movimientos) ? (a.movimientos as unknown[]).map(String) : [];
  const only = str(a, "solo") === "registrados";
  if (!asked.length && a.todos_seguros !== true) throw new Error("Indica los movimientos (identificadores de cuadre_banco) o todos_seguros=true.");
  const rows = v.lines.filter((l) => l.status === "pendiente" && h.sure(l.suggestions[0]) && (asked.length ? asked.includes(l.uid) : true) && (!only || !MONEY.includes(l.suggestions[0]!.action)));
  const lost = asked.filter((u) => !rows.some((l) => l.uid === u));
  if (!rows.length) return text(`No hay movimientos con una sugerencia segura entre los pedidos${lost.length ? `: ${lost.join(", ")} ya no están pendientes o hay que resolverlos uno a uno con conciliar_movimiento_banco` : ""}.`, asked.length > 0);
  const done: string[] = [], bad: string[] = [];
  for (const l of rows.slice(0, 60)) {
    // Cada uno vuelve a mirar su sugerencia: conciliar el anterior puede haber usado la misma venta.
    const now = (await backend.bankReconciliation(acc.uid)).lines.find((x) => x.uid === l.uid);
    const g = now?.suggestions[0];
    if (!now || now.status !== "pendiente" || !h.sure(g) || g!.target_uid !== l.suggestions[0]!.target_uid || g!.action !== l.suggestions[0]!.action) { bad.push(`- ${lineShort(l)}: cambió mientras se conciliaba, revísalo aparte`); continue; }
    try { const r = await h.run("conciliar_movimiento_banco", h.actionOf(l.uid, g!)); (r.isError ? bad : done).push(`- ${lineShort(l)} → ${g!.label}${r.isError ? `: ${r.content[0]?.text ?? "no resultó"}` : ""}`); }
    catch (e) { bad.push(`- ${lineShort(l)}: ${e instanceof Error ? e.message : String((e as { message?: string }).message ?? e)}`); }
  }
  h.changed();
  const s = await ok(backend.bankSquare(acc.uid), null);
  return text([`Conciliados ${done.length} de ${rows.length} en ${acc.name}:`, ...done, ...(bad.length ? ["No se pudo:", ...bad] : []), ...(lost.length ? [`Sin sugerencia segura o ya resueltos: ${lost.join(", ")}.`] : []), "", s ? squareText(s) : ""].join("\n").trim(), !done.length);
}

/* ───────── Inventario y compras ───────── */

const stockLine = (r: StockAnalysis) => `- ${r.name} · SKU ${r.sku || "—"} · hay ${qty(r.on_hand_milli)} ${r.unit}${r.reserved_milli ? ` (${qty(r.reserved_milli)} comprometidos)` : ""}${r.in_purchase_milli ? ` · vienen ${qty(r.in_purchase_milli)}${r.next_arrival ? ` el ${r.next_arrival}` : ""}` : ""}${r.velocity_milli ? ` · vende ${qty(r.velocity_milli * 30)} al mes` : ""}${r.coverage_days !== null ? ` · alcanza ${Math.round(r.coverage_days)} días` : ""}${r.advice.quantity_milli ? ` · conviene comprar ${qty(r.advice.quantity_milli)}` : ""}`;

async function inventory(backend: Backend, a: Args): Promise<string> {
  const what = str(a, "producto");
  if (what) {
    const p = await pickProduct(backend, what);
    const v = await backend.productInventory(p.uid);
    return [`${p.name} · SKU ${p.sku || "—"}`, v.analysis ? stockLine(v.analysis).slice(2) : "Sin análisis de venta.", v.analysis?.advice.explanation ?? "",
      v.by_warehouse.length > 1 ? `Por bodega: ${v.by_warehouse.map((w) => `${w.warehouse_name} ${qty(w.on_hand_milli)}`).join(" · ")}` : "",
      v.kardex.length ? "Últimos movimientos:" : "Sin movimientos.", ...v.kardex.slice(0, 15).map((k) => `- ${k.date} · ${k.kind.replace(/_/g, " ")} · ${k.document} · ${qty(k.qty_milli)} · queda ${qty(k.balance_milli)}`)].filter(Boolean).join("\n");
  }
  const v = await backend.inventoryOverview();
  const view = str(a, "ver") || "por_agotarse";
  const quiet = (r: StockAnalysis) => r.on_hand_milli > 0 && !r.sold_milli;
  const rows = view === "negativos" ? v.rows.filter((r) => r.on_hand_milli < 0) : view === "sin_movimiento" ? v.rows.filter(quiet).sort((x, y) => y.stock_value_minor - x.stock_value_minor)
    : view === "todo" ? v.rows : v.rows.filter((r) => r.advice.kind === "comprar" || (r.on_hand_milli <= 0 && (r.velocity_milli ?? 0) > 0)).sort((x, y) => (x.coverage_days ?? 0) - (y.coverage_days ?? 0));
  const title = { por_agotarse: "Por agotarse o agotados que se venden", negativos: "Con stock negativo: se vendió más de lo que había registrado; hay que contar y ajustar", sin_movimiento: `Con stock y sin ventas en ${v.window_days} días`, todo: "Todo el inventario" }[view] ?? view;
  return [`Inventario: ${v.rows.length} productos · invertido ${pesos(v.total_value_minor)} · a precio de venta ${pesos(v.total_sale_value_minor)}.`, `${title} (${rows.length}):`, ...rows.slice(0, 40).map(stockLine), ...(rows.length > 40 ? [`… y ${rows.length - 40} más.`] : []), rows.length ? "" : "Ninguno.", view === "por_agotarse" && rows.length ? "Para pedirlos: crear_orden_compra con el proveedor de cada uno." : ""].filter(Boolean).join("\n");
}

async function pickProduct(backend: Backend, ref: string): Promise<Product> {
  const hits = await backend.searchProducts(ref);
  const k = normalizar(ref);
  const exact = hits.filter((p) => normalizar(p.sku) === k || normalizar(p.name) === k);
  if (exact.length === 1) return exact[0]!;
  if (hits.length === 1) return hits[0]!;
  throw new Error(hits.length ? `Hay varios productos que calzan con «${ref}»: ${hits.slice(0, 6).map((p) => `${p.name} (${p.sku || "sin SKU"})`).join("; ")}. Indica el SKU.` : `No hay un producto «${ref}».`);
}

async function adjust(backend: Backend, a: Args, h: TeamHelpers): Promise<string> {
  const raw = Array.isArray(a.productos) ? (a.productos as Args[]) : [];
  const reason = str(a, "motivo");
  if (!raw.length || reason.length < 4) throw new Error("Indica los productos y el motivo del ajuste.");
  const counted = raw.every((r) => num(r, "contado") !== null);
  if (!counted && !raw.every((r) => num(r, "diferencia") !== null)) throw new Error("Cada producto lleva «contado» (cuánto hay de verdad) o «diferencia» (cuánto sumar o restar), todos de la misma forma.");
  const list = await backend.warehouses();
  const w = list.find((x) => normalizar(x.name) === normalizar(str(a, "bodega"))) ?? list.find((x) => x.is_default) ?? list[0];
  if (!w) throw new Error("No hay una bodega.");
  const lines = [];
  const before: string[] = [];
  for (const r of raw) {
    const p = await pickProduct(backend, str(r, "producto"));
    const n = Math.round((num(r, counted ? "contado" : "diferencia") ?? 0) * 1000);
    if (counted && n < 0) throw new Error(`Lo contado de ${p.name} no puede ser negativo.`);
    lines.push({ product_uid: p.uid, qty_milli: n });
    // Se cuenta una bodega: lo que hay en las otras no cambia.
    const had = (await backend.productInventory(p.uid)).by_warehouse.find((x) => x.warehouse_uid === w.uid)?.on_hand_milli ?? 0;
    const other = p.on_hand_milli - had;
    before.push(`- ${p.name}: ${qty(had)} → ${qty(counted ? n : had + n)}${other ? ` (en otras bodegas hay ${qty(other)})` : ""}`);
  }
  const d = await backend.adjustStock({ warehouse_uid: w.uid, date: todayIso(), kind: counted ? "conteo" : "ajuste", reason, lines });
  h.changed();
  return [`${d.number} registrado en ${w.name}: ${d.moved_lines} ${d.moved_lines === 1 ? "producto cambió" : "productos cambiaron"}.`, ...before].join("\n");
}

const PO: Record<string, string> = { borrador: "borrador", emitida: "emitida, por recibir", parcial: "recibida en parte", recibida: "recibida", anulada: "anulada" };
const poText = (o: PurchaseOrderDetail) => [`${o.number} · ${o.supplier_name} · ${o.issue_date} · ${PO[o.status] ?? o.status}${o.expected_date ? ` · llega el ${o.expected_date}` : ""} · total ${pesos(o.total_minor)}`,
  ...o.lines.map((l) => `- ${l.line_no}. ${l.description} · pedidas ${qty(l.qty_milli)}${l.received_milli ? ` · recibidas ${qty(l.received_milli)}` : ""} · costo neto ${pesos(l.unit_cost_minor)} c/u`)].join("\n");
async function findPo(backend: Backend, ref: string): Promise<PurchaseOrderDetail> {
  const hits = await backend.listPurchaseOrders(ref);
  const o = hits.find((x) => normalizar(x.number) === normalizar(ref)) ?? (hits.length === 1 ? hits[0] : undefined);
  if (!o) throw new Error(`No encontré la orden de compra «${ref}».`);
  return backend.purchaseOrder(o.uid);
}

async function createPo(backend: Backend, a: Args, h: TeamHelpers): Promise<string> {
  const who = str(a, "proveedor");
  const sup = await backend.searchSuppliers(who);
  const s = sup.find((x) => normalizar(x.name) === normalizar(who)) ?? (sup.length === 1 ? sup[0] : undefined);
  if (!s) throw new Error(sup.length ? `Hay varios proveedores que calzan: ${sup.slice(0, 6).map((x) => x.name).join("; ")}.` : `No hay un proveedor «${who}»: créalo con crear_proveedor.`);
  const raw = Array.isArray(a.lineas) ? (a.lineas as Args[]) : [];
  if (!raw.length) throw new Error("La orden necesita al menos un producto.");
  const lines = [];
  for (const r of raw) {
    const p = await pickProduct(backend, str(r, "producto"));
    const q = num(r, "cantidad");
    if (!q || q <= 0) throw new Error(`Falta cuántas unidades de ${p.name}.`);
    lines.push({ product_uid: p.uid, description: p.name, qty_milli: Math.round(q * 1000), unit_cost_minor: Math.round(num(r, "costo_neto") ?? p.cost_e4 / 10_000), taxable: p.taxable });
  }
  let o = await backend.savePurchaseOrder({ supplier_uid: s.uid, issue_date: todayIso(), expected_date: str(a, "llega") || null, lines, ...(str(a, "nota") ? { notes: str(a, "nota") } : {}) });
  if (a.emitir === true) o = await backend.issuePurchaseOrder(o.uid);
  h.changed();
  return `${poText(o)}\n${a.emitir === true ? `Quedó emitida: envíasela al proveedor${s.email ? ` (${s.email})` : ", que no tiene correo en su ficha"} con enviar_correo. Cuando llegue, recibir_orden_compra suma el stock.` : "Quedó en borrador: la persona la revisa en Compras, o emítela tú si te lo pide."}`;
}

async function receivePo(backend: Backend, a: Args, h: TeamHelpers): Promise<string> {
  const o = await findPo(backend, str(a, "orden"));
  const raw = Array.isArray(a.lineas) ? (a.lineas as Args[]) : [];
  const lines = raw.length
    ? raw.map((r) => { const n = num(r, "linea"); const l = o.lines.find((x) => x.line_no === n); if (!l) throw new Error(`${o.number} no tiene la línea ${n}.`); return { line_no: l.line_no, qty_milli: Math.round((num(r, "cantidad") ?? 0) * 1000) }; })
    : o.lines.map((l) => ({ line_no: l.line_no, qty_milli: l.qty_milli - l.received_milli })).filter((l) => l.qty_milli > 0);
  if (!lines.length) throw new Error(`${o.number} ya está recibida completa.`);
  const r = await backend.receivePurchaseOrder(o.uid, lines, str(a, "fecha") || todayIso());
  h.changed();
  return `Recibida: el stock ya se sumó.\n${poText(r)}`;
}

/* ───────── A quién venderle ───────── */

const KIND: Record<Opportunity["kind"], string> = { cotizacion: "COTIZACIONES SIN RESPUESTA", dejo_de_comprar: "CLIENTES QUE DEJARON DE COMPRAR", aniversario: "COMPRAS QUE CUMPLEN UN AÑO" };
const oppLine = (o: Opportunity) => `- ${o.customer}${o.reference ? ` · ${o.reference}` : ""} · ${o.why} · ${pesos(o.amount_minor)}${o.products.length ? ` · ${o.products.slice(0, 3).map((p) => recortar(p, 50)).join(", ")}` : ""} · ${o.email ?? "sin correo"}${o.phone ? ` · ${o.phone}` : ""}${o.last_contact ? ` · último correo ${o.last_contact.slice(0, 10)}` : ""}${o.public_buying ? " · COMPRA POR MERCADO PÚBLICO" : ""}`;
const STATUS: Record<string, string> = { nuevo: "sin contactar", contactado: "contactado, sin respuesta", respondio: "RESPONDIÓ", cotizado: "cotizado", cliente: "ya es cliente", descartado: "descartado", no_contactar: "pidió que no le escriban" };
const prospectLine = (p: Prospect) => `- ${p.name}${p.activity ? ` · ${p.activity}` : ""}${p.place ? ` · ${p.place}` : ""} · ${STATUS[p.status] ?? p.status}${p.contact_name ? ` · ${p.contact_name}` : ""}${p.email ? ` · ${p.email}` : " · sin correo"}${p.phone ? ` · ${p.phone}` : ""}${p.website ? ` · ${p.website}` : ""}${p.why ? ` · por qué: ${recortar(p.why, 160)}` : ""}${p.last_contact_at ? ` · último contacto ${p.last_contact_at.slice(0, 10)}` : ""}${p.next_on ? ` · retomar el ${p.next_on}` : ""} · id ${p.uid}`;

async function opportunities(backend: Backend, a: Args): Promise<string> {
  const list = await backend.opportunities(a.todas === true);
  if (!list.length) return "No hay oportunidades nuevas entre los clientes conocidos: las cotizaciones están respondidas, nadie dejó de comprar y ya se les escribió a los demás.";
  const out = [`${list.length} oportunidades entre los clientes conocidos (las calculó NÚCLEO; no incluye a los que se les escribió hace poco):`];
  for (const k of ["cotizacion", "dejo_de_comprar", "aniversario"] as const) { const r = list.filter((o) => o.kind === k); if (r.length) out.push("", KIND[k], ...r.slice(0, 15).map(oppLine), ...(r.length > 15 ? [`… y ${r.length - 15} más.`] : [])); }
  return out.join("\n");
}
async function prospectBoard(backend: Backend, a: Args): Promise<string> {
  const v = await backend.prospects(str(a, "estado"), str(a, "buscar"), num(a, "limite") ?? 40);
  return [`Posibles clientes: ${v.counts.map(([s, n]) => `${n} ${STATUS[s] ?? s}`).join(" · ") || "ninguno anotado todavía"}. Hoy pueden salir ${v.left_today} primeros contactos más (tope ${v.settings.daily_max}).`,
    v.settings.target ? `A quién buscar, según la persona: ${v.settings.target}` : "La persona todavía no dice a quién buscar (Clientes → Clientes nuevos).",
    `Un primer contacto termina con: «${v.settings.optout}»`, ...v.rows.map(prospectLine)].join("\n");
}
async function prospectWrite(backend: Backend, a: Args, h: TeamHelpers): Promise<ToolResult> {
  const id = str(a, "id");
  const status = str(a, "estado");
  if (id && status) {
    const p = await backend.prospectMove(id, status, str(a, "nota"), str(a, "retomar") || null);
    h.changed();
    return text(prospectLine(p).slice(2));
  }
  const raw = Array.isArray(a.lista) ? (a.lista as Args[]) : [a];
  const out: string[] = [];
  let fine = 0;
  for (const r of raw.slice(0, 25)) {
    const name = str(r, "nombre");
    try {
      const s = await backend.prospectSave({ uid: id, name, rut: str(r, "rut") || null, activity: str(r, "rubro"), place: str(r, "lugar"), contact_name: str(r, "contacto"), email: str(r, "correo"), phone: str(r, "telefono"), website: str(r, "sitio"), source: str(r, "fuente"), why: str(r, "por_que"), notes: str(r, "nota") });
      if (s.customer) out.push(`- ${name}: ya es tu cliente (${s.customer}), no se anota.`);
      else { fine += 1; out.push(`${prospectLine(s.prospect!)}${s.existed ? " · ya estaba anotado" : ""}`); }
    } catch (e) { out.push(`- ${name || "(sin nombre)"}: ${e instanceof Error ? e.message : String((e as { message?: string }).message ?? e)}`); }
  }
  h.changed();
  return text(out.join("\n"), fine === 0 && !out.some((l) => l.includes("ya es tu cliente")));
}

/* ───────── Recados ───────── */

async function notes(backend: Backend, a: Args): Promise<string> {
  const v = await backend.teamBoard(a.hechos !== true, num(a, "limite") ?? 40);
  const fresh = v.notes.filter((n) => !n.read && !n.done_at);
  if (fresh.length) await backend.teamNotesRead(fresh.map((n) => n.uid)).catch(() => undefined);
  if (!v.notes.length) return `No hay recados abiertos. En este negocio están: ${v.people.map((p) => `${p.name}${p.me ? " (tú)" : ""}`).join(", ")}.`;
  return [`${v.notes.length} ${v.notes.length === 1 ? "recado" : "recados"}${fresh.length ? ` · ${fresh.length} sin leer` : ""}:`, ...v.notes.map((n) => `- ${n.created_at.slice(0, 16).replace("T", " ")} · de ${n.from}${n.to ? ` para ${n.to}` : " para todos"}${n.about ? ` · ${n.about}` : ""}: ${n.text}${n.done_at ? ` · HECHO por ${n.done_by ?? "alguien"}` : ""} · id ${n.uid}`)].join("\n");
}
async function leaveNote(backend: Backend, a: Args, h: TeamHelpers): Promise<string> {
  const done = str(a, "hecho");
  if (done) { await backend.teamNoteDone(done, true); h.changed(); return "Recado dado por hecho."; }
  const n = await backend.teamNoteSend(str(a, "para"), str(a, "texto"), str(a, "sobre"));
  h.changed();
  return `Recado para ${n.to || "todos"}: «${n.text}». Lo ve al abrir NÚCLEO.`;
}

/** Null = no es una herramienta de aquí. */
export async function execTeam(backend: Backend, name: string, a: Args, h: TeamHelpers): Promise<ToolResult | null> {
  switch (name) {
    case "contexto_cliente": return text(await clientContext(backend, a, h));
    case "cuadre_banco": return text(await square(backend, a, h));
    case "conciliar_lote": return reconcileBatch(backend, a, h);
    case "inventario": return text(await inventory(backend, a));
    case "ajustar_stock": return text(await adjust(backend, a, h));
    case "ordenes_compra": { const r = str(a, "orden"); if (r) return text(poText(await findPo(backend, r))); const l = await backend.listPurchaseOrders(str(a, "buscar")); return text(l.length ? l.slice(0, 40).map((o) => `- ${o.number} · ${o.supplier_name} · ${o.issue_date} · ${PO[o.status] ?? o.status}${o.expected_date ? ` · llega el ${o.expected_date}` : ""} · ${pesos(o.total_minor)}`).join("\n") : "No hay órdenes de compra a proveedores."); }
    case "crear_orden_compra": return text(await createPo(backend, a, h));
    case "recibir_orden_compra": return text(await receivePo(backend, a, h));
    case "oportunidades": return text(await opportunities(backend, a));
    case "posibles_clientes": return text(await prospectBoard(backend, a));
    case "guardar_posible_cliente": return prospectWrite(backend, a, h);
    case "recados": return text(await notes(backend, a));
    case "dejar_recado": return text(await leaveNote(backend, a, h));
    default: return null;
  }
}
