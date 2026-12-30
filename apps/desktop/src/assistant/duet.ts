// NÚCLEO DUET, primera entrega: los pendientes que el asistente le avisa a la persona, y lo que él
// puede hacer con cada uno. Los calcula NÚCLEO con los datos del negocio (Mesa de pedidos y
// facturación del SII): no se le pregunta a ningún modelo, no sale nada del computador y no cuesta.
// Cada aviso puede traer un encargo ya redactado: al aceptarlo, se le pasa al asistente tal cual.
import type { AssistantPass, BankSquare, DeskOrder, MoneyAccount, Opportunity, SiiDocument, SiiFolios, TeamNote } from "../data";
import { formatMoney } from "../lib/format";

export interface DuetNotice {
  /** Estable mientras el aviso no cambie: sirve para «ocultar por hoy». */
  id: string;
  severity: "alta" | "media" | "info";
  title: string;
  /** Los casos concretos, en una línea. */
  detail: string;
  /** Lo que el asistente puede hacer: el encargo que recibe si la persona acepta. */
  ask?: string;
  /** Dónde lo ve la persona. */
  href: string;
}

export interface DuetInput {
  orders: DeskOrder[];
  sii?: { ambiente: string; folios: SiiFolios[]; docs: SiiDocument[] } | null;
  /** Cuentas de dinero (si la persona puede verlas): las por rendir con saldo se avisan. */
  accounts?: MoneyAccount[] | null;
  /** El cuadre de la cuenta de banco principal, si la persona ve el dinero. */
  bank?: BankSquare | null;
  /** Lo vencido por cobrar: cuánto y de cuántos clientes. */
  overdue?: { amount: number; customers: number } | null;
  /** A quién conviene escribirle. */
  growth?: Opportunity[] | null;
  /** Recados sin leer de otras personas del negocio. */
  notes?: TeamNote[] | null;
  /** Turnos de los especialistas con propuestas por decidir. */
  shifts?: { name: string; open: number; titles: string[]; uid: string }[] | null;
  /** Respuestas automáticas: cuántos mensajes esperan a la persona y de quién son. */
  replies?: { waiting: number; from: string[] } | null;
  /** La última pasada completa y qué día es hoy (solo con el asistente conectado). */
  pass?: { last: AssistantPass | null; today: string; running: boolean } | null;
}

/** Con cuántos folios disponibles o menos se avisa. */
export const FEW_FOLIOS = 3;

const pesos = (minor: number) => formatMoney(Math.round(minor));
const some = (xs: string[], max = 4) => `${xs.slice(0, max).join(", ")}${xs.length > max ? ` y ${xs.length - max} más` : ""}`;
const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const who = (o: DeskOrder) => `${o.number} (${o.customer_name ?? "sin cliente"})`;

/** Los avisos de hoy, lo más urgente primero. */
export function duetNotices(input: DuetInput): DuetNotice[] {
  const out: DuetNotice[] = [];
  // Un recado de una persona va antes que cualquier aviso del programa.
  for (const r of (input.notes ?? []).slice(0, 3)) {
    out.push({ id: `recado:${r.uid}`, severity: "alta", title: `Recado de ${r.from}${r.about ? ` sobre ${r.about}` : ""}`, detail: r.text.length > 220 ? `${r.text.slice(0, 219)}…` : r.text, href: "/recados" });
  }
  const rp = input.replies;
  if (rp?.waiting) out.push({ id: `respuestas:${rp.waiting}:${rp.from[0] ?? ""}`, severity: "alta", title: n(rp.waiting, "mensaje espera tu respuesta", "mensajes esperan tu respuesta"), detail: `${some(rp.from, 4)}. Cada uno tiene su borrador o el motivo.`, href: "/asistente/respuestas" });
  for (const t of input.shifts ?? []) {
    if (t.open) out.push({ id: `turno:${t.uid}:${t.open}`, severity: "media", title: `${t.name}: ${n(t.open, "propuesta espera tu sí", "propuestas esperan tu sí")}`, detail: some(t.titles, 3), href: "/asistente" });
  }
  // La pasada del día: sin hacer, a medias o con propuestas que esperan a la persona.
  const ps = input.pass;
  if (ps && !ps.running) {
    const p = ps.last?.day === ps.today ? ps.last : null;
    const open = p ? p.proposals.filter((x) => x.state === "propuesta") : [];
    if (!p) {
      out.push({ id: `pasada:${ps.today}`, severity: "media", title: "La pasada de hoy está sin hacer", detail: "Reviso correos, WhatsApp, tiendas, banco, pedidos, envíos y documentos, y te dejo listo lo que hay que responder y aprobar.", ask: "Haz la pasada completa.", href: "/asistente" });
    } else if (p.status !== "lista") {
      const at = p.steps.find((x) => x.state === "haciendo" || x.state === "pendiente");
      out.push({ id: `pasada:${p.uid}:${at?.id ?? ""}`, severity: "media", title: "La pasada de hoy quedó a medias", detail: `Falta desde «${at?.label ?? "el informe"}». Lo ya revisado no se repite.`, ask: "Sigue con la pasada donde quedó.", href: "/asistente" });
    } else if (open.length) {
      out.push({ id: `pasada:${p.uid}:${open.length}`, severity: "media", title: n(open.length, "propuesta de la pasada espera tu sí", "propuestas de la pasada esperan tu sí"), detail: some(open.map((x) => x.title), 3), href: "/asistente/memoria/pasadas" });
    }
  }
  const sii = input.sii;
  if (sii) {
    // Un documento firmado que no llegó al SII no existe para el cliente ni para el SII.
    const signed = sii.docs.filter((d) => d.ambiente === sii.ambiente && d.estado === "firmado");
    if (signed.length) {
      out.push({
        id: `sii-firmados:${signed.map((d) => `${d.tipo}-${d.folio}`).join(",")}`, severity: "alta",
        title: n(signed.length, "documento firmado sin enviar al SII", "documentos firmados sin enviar al SII"),
        detail: some(signed.map((d) => `${d.tipo_nombre} ${d.folio} · ${d.receptor} · ${pesos(d.total_minor)}`), 3),
        ask: "Envía al SII los documentos que están firmados y sin enviar, y dime cómo quedó cada uno.",
        href: "/config/facturacion",
      });
    }
    const rejected = sii.docs.filter((d) => d.ambiente === sii.ambiente && d.estado === "rechazado");
    if (rejected.length) {
      out.push({
        id: `sii-rechazados:${rejected.map((d) => `${d.tipo}-${d.folio}`).join(",")}`, severity: "alta",
        title: n(rejected.length, "documento rechazado por el SII", "documentos rechazados por el SII"),
        detail: some(rejected.map((d) => `${d.tipo_nombre} ${d.folio} · ${d.receptor}${d.glosa ? ` · ${d.glosa}` : ""}`), 3),
        ask: "Revisa los documentos que el SII rechazó, dime por qué y qué hay que corregir en cada uno.",
        href: "/config/facturacion",
      });
    }
    // Una factura reclamada no se paga; una que no le llegó al cliente va camino a ser reclamada.
    const claimed = sii.docs.filter((d) => d.claim === "reclamada" && !(d.related ?? "").startsWith("ANULADA"));
    if (claimed.length) {
      out.push({
        id: `sii-reclamadas:${claimed.map((d) => `${d.tipo}-${d.folio}`).join(",")}`, severity: "alta",
        title: n(claimed.length, "factura reclamada por el cliente", "facturas reclamadas por los clientes"),
        detail: some(claimed.map((d) => `${d.folio} · ${d.receptor} · ${pesos(d.total_minor)}`), 3),
        ask: `Los clientes reclamaron en el SII estas facturas: ${claimed.map((d) => d.folio).join(", ")}. Muéstrame, para cada una, la nota de crédito que la anula y la factura que la reemplaza, y revisa que el cliente tenga anotada su casilla para el XML. No timbres nada sin mi «sí».`,
        href: "/config/facturacion",
      });
    }
    const unsent = sii.docs.filter((d) => d.xml_needed && !d.xml_to);
    if (unsent.length) {
      out.push({
        id: `sii-sin-casilla:${unsent.map((d) => `${d.tipo}-${d.folio}`).join(",")}`, severity: "alta",
        title: n(unsent.length, "factura del Estado sin enviar a su casilla", "facturas del Estado sin enviar a su casilla"),
        detail: some(unsent.map((d) => `${d.folio} · ${d.receptor}`), 3),
        ask: `Busca en los correos y en las órdenes de compra la casilla para el XML de estos clientes y muéstramelas para anotarlas: ${unsent.map((d) => `factura ${d.folio} de ${d.receptor}`).join("; ")}.`,
        href: "/config/facturacion",
      });
    }
    // Folios por tipo en el ambiente en uso: se avisa antes de quedar sin poder emitir.
    const left = new Map<number, { name: string; left: number }>();
    for (const f of sii.folios) {
      if (f.ambiente !== sii.ambiente) continue;
      const cur = left.get(f.tipo) ?? { name: f.tipo_nombre, left: 0 };
      cur.left += Math.max(0, f.restantes);
      left.set(f.tipo, cur);
    }
    for (const [tipo, f] of left) {
      if (f.left > FEW_FOLIOS) continue;
      out.push({
        id: `folios:${tipo}:${f.left}`, severity: f.left === 0 ? "alta" : "media",
        title: f.left === 0 ? `Sin folios de ${f.name.toLowerCase()}` : `${n(f.left, "folio queda", "folios quedan")} de ${f.name.toLowerCase()}`,
        detail: "Sin folios no se puede emitir ese documento. Se piden en el SII y se cargan en NÚCLEO.",
        ask: `Pide más folios de ${f.name.toLowerCase()} en el SII y cárgalos en NÚCLEO.`,
        href: "/config/facturacion",
      });
    }
  }

  // Dinero de la empresa que tiene otra persona (por ejemplo, transferencias al dueño para pagar
  // cuotas o el IVA): hasta que se anote en qué se usó, el banco no muestra la utilidad real.
  const toRender = (input.accounts ?? []).filter((a) => !a.archived && a.por_rendir && a.balance_minor > 0);
  if (toRender.length) {
    const total = toRender.reduce((x, a) => x + a.balance_minor, 0);
    out.push({
      id: `por-rendir:${toRender.map((a) => `${a.uid}=${a.balance_minor}`).join(",")}`, severity: "media",
      title: `${pesos(total)} por rendir: falta anotar en qué se usó`,
      detail: some(toRender.map((a) => `${a.name}: ${pesos(a.balance_minor)}`), 3),
      ask: `Ayúdame a rendir el dinero de ${toRender.map((a) => `«${a.name}»`).join(" y ")}: pregúntame en qué se usó cada transferencia (cuotas, IVA, insumos…) y regístralo como gasto pagado desde esa cuenta. No inventes montos.`,
      href: "/dinero?tab=cuentas",
    });
  }

  // El banco no cuadra: cuánto y por qué, sin que nadie tenga que ir a mirarlo.
  const bk = input.bank;
  if (bk) {
    const pend = bk.in_pending.count + bk.out_pending.count;
    if (pend) out.push({
      id: `banco:${bk.date}:${pend}:${bk.diff_minor}`, severity: pend > 10 ? "media" : "info",
      title: n(pend, "movimiento del banco sin registrar", "movimientos del banco sin registrar"),
      detail: `${bk.account}: entró ${pesos(bk.in_pending.amount_minor)} y salió ${pesos(-bk.out_pending.amount_minor)} que NÚCLEO no conoce${bk.diff_minor ? `; el saldo difiere en ${pesos(Math.abs(bk.diff_minor))}` : ""}.`,
      ask: "Cuadra el banco con lo registrado: muéstrame de dónde sale la diferencia, los movimientos que se pueden conciliar con seguridad y los que no sabes qué son.",
      href: "/dinero?tab=conciliacion",
    });
  }
  if (input.overdue && input.overdue.amount > 0) {
    out.push({
      id: `vencido:${input.overdue.customers}:${Math.round(input.overdue.amount / 50_000)}`, severity: "media",
      title: `${pesos(input.overdue.amount)} vencidos por cobrar`, detail: `${n(input.overdue.customers, "cliente está atrasado", "clientes están atrasados")}.`,
      ask: "¿Quién me debe plata vencida? Comprueba primero si alguno ya pagó (banco y avisos de pago) y prepárame el recordatorio de los que de verdad deben.", href: "/dinero?tab=por_cobrar",
    });
  }
  const grow = input.growth ?? [];
  if (grow.length) {
    out.push({
      id: `crecer:${grow.length}:${grow[0]!.reference}`, severity: "info",
      title: n(grow.length, "oportunidad de venta con un cliente conocido", "oportunidades de venta con clientes conocidos"),
      detail: some(grow.map((o) => `${o.customer} (${o.kind === "cotizacion" ? "cotización sin respuesta" : o.kind === "aniversario" ? "hace un año que compró" : "dejó de comprar"})`), 3),
      ask: "Revisa las oportunidades con clientes conocidos y prepárame los cinco correos que más conviene enviar, uno por cliente.", href: "/clientes/nuevos",
    });
  }

  const at = (next: DeskOrder["next"]) => input.orders.filter((o) => o.next === next);
  const key = (kind: string, os: DeskOrder[]) => `mesa-${kind}:${os.map((o) => o.number).join(",")}`;

  const notify = at("avisar");
  if (notify.length) {
    out.push({
      id: key("avisar", notify), severity: "media",
      title: n(notify.length, "pedido listo para avisarle al cliente", "pedidos listos para avisarles a los clientes"),
      detail: some(notify.map(who)),
      ask: "Prepara los avisos de los pedidos que están por avisar y muéstramelos antes de enviarlos.",
      href: "/pedidos",
    });
  }
  const stuck = at("enviar").filter((o) => (o.ship_missing ?? []).length > 0);
  if (stuck.length) {
    out.push({
      id: key("faltan-datos", stuck), severity: "media",
      title: n(stuck.length, "pedido detenido: falta un dato del cliente para despachar", "pedidos detenidos: faltan datos del cliente para despachar"),
      detail: some(stuck.map((o) => `${who(o)}: ${(o.ship_missing ?? []).join(", ")}`), 3),
      ask: `Pídeles a los clientes los datos que faltan para despachar estos pedidos: ${stuck.map((o) => o.number).join(", ")}. Muéstrame cada mensaje antes de enviarlo.`,
      href: "/pedidos",
    });
  }
  const ship = at("enviar").filter((o) => !(o.ship_missing ?? []).length);
  if (ship.length) {
    out.push({
      id: key("enviar", ship), severity: "media",
      title: n(ship.length, "pedido por despachar", "pedidos por despachar"),
      detail: some(ship.map(who)),
      ask: `Prepara el despacho de estos pedidos y detente antes de pagar: ${ship.map((o) => o.number).join(", ")}.`,
      href: "/pedidos",
    });
  }
  const pay = at("cobrar");
  if (pay.length) {
    out.push({
      id: key("cobrar", pay), severity: "info",
      title: n(pay.length, "pedido sin pago anotado", "pedidos sin pago anotado"),
      detail: some(pay.map(who)),
      ask: "Revisa los avisos de pago que llegaron por correo y dime cuáles de los pedidos sin pago ya están pagados.",
      href: "/pedidos",
    });
  }
  // Estos tres son de la persona: el asistente avisa, pero no los hace.
  // Una guía ya enviada al SII espera su factura («Facturar la guía», D-GUIA-02).
  const guides = at("emitir").filter((o) => o.next_label === "Facturar la guía");
  const invoice = at("emitir").filter((o) => o.next_label !== "Facturar la guía");
  if (invoice.length) {
    out.push({ id: key("emitir", invoice), severity: "info", title: n(invoice.length, "venta lista para que la emitas en el SII", "ventas listas para que las emitas en el SII"), detail: some(invoice.map(who)), href: "/pedidos" });
  }
  if (guides.length) {
    out.push({ id: key("facturar", guides), severity: "info", title: n(guides.length, "guía de despacho espera su factura", "guías de despacho esperan su factura"), detail: some(guides.map(who)), href: "/pedidos" });
  }
  const serials = at("series");
  if (serials.length) {
    out.push({ id: key("series", serials), severity: "info", title: n(serials.length, "pedido espera sus números de serie", "pedidos esperan sus números de serie"), detail: some(serials.map(who)), href: "/pedidos" });
  }
  const draft = at("confirmar");
  if (draft.length) {
    out.push({ id: key("confirmar", draft), severity: "info", title: n(draft.length, "venta en borrador por confirmar", "ventas en borrador por confirmar"), detail: some(draft.map(who)), href: "/pedidos" });
  }

  const rank = { alta: 0, media: 1, info: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/* ───── «Ocultar por hoy»: de este computador, y mañana vuelve si sigue pendiente ───── */

const KEY = "nucleo.duet.ocultos";
export function hiddenToday(today: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { day?: string; ids?: string[] };
    return v.day === today && Array.isArray(v.ids) ? v.ids : [];
  } catch { return []; }
}
export function hideToday(today: string, id: string): string[] {
  const ids = [...new Set([...hiddenToday(today), id])];
  try { localStorage.setItem(KEY, JSON.stringify({ day: today, ids })); } catch { /* sin almacenamiento: vale para esta sesión */ }
  return ids;
}
