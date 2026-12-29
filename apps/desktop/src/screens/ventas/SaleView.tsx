// Ficha de una venta: estado en tres ejes, cadena documental, acciones del ciclo y línea de tiempo.
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, ArrowLeftRight, BadgeCheck, Ban, BellOff, FileWarning, HandCoins, Pencil, PencilLine, Truck } from "lucide-react";
import { useBackend, errorMessage, type BusinessSettings, type CreditNoteView, type PendingDispatch, type SaleDetail, type Shipment, type ShipmentInput } from "../../data";
import { ShipmentDrawer, ShipStatusBadge, recipientFromCustomer } from "../envios/Shipments";
import { DispatchDialog, DispatchStatus } from "../inventario/Dispatches";
import { formatDate, formatMoney, formatPpm, formatQty } from "../../lib/format";
import { useTerm } from "../../lib/glosario";
import { usePrefs } from "../../lib/prefs";
import { goBack, navigate } from "../../lib/router";
import { DocChain, SaleStatus } from "../../ui/doc";
import { SaleSerialsCard } from "../inventario/Serials";
import { Badge, Button, Card, DefinitionList, Field, Notice, PageHeader, Select, Spinner, cx } from "../../ui/kit";
import { Dialog, useToast } from "../../ui/overlay";
import { useSession } from "../../lib/session";
import { useAccounts } from "../dinero/common";
import { CorrectDialog, DocumentDialog, EffectDialog, PaymentDialog, VoidDialog } from "./dialogs";
import { PrintButton, PrintDoc } from "./PrintDoc";
import { SaleSiiButton } from "./SaleSii";
import { SaleXmlNotice } from "../config/SiiXml";
import { GuideActions } from "./GuideInvoice";
import { SettleMoneyDialog } from "./Balances";
import { PURCHASE_KINDS, TRANSFER_KINDS, documentLabel, eboletaDetail, paymentText, referenceLabel, siiPayment } from "../../data/saleTerms";
import type { SaleTerms } from "../../data";
import { formatRut } from "../../lib/format";

function TermsCard({ terms, lines }: { terms: SaleTerms; lines: { description: string; qty_milli: number }[] }) {
  const r = terms.receiver;
  return (
    <Card title="Condiciones del documento">
      <div className="flex flex-col gap-4">
        <DefinitionList items={[
          ...(terms.document ? [{ label: "Documento", value: documentLabel(terms.document) }] : []),
          ...(terms.document === "boleta" ? [{ label: "Detalle para la e-Boleta", value: eboletaDetail(lines) }] : []),
          ...(terms.document === "guia" ? [{ label: "Tipo de traslado", value: TRANSFER_KINDS.find((k) => k.value === (terms.transfer_kind ?? 1))?.label ?? "—" }] : []),
          ...(terms.payment ? [{ label: "Forma de pago", value: `${terms.document === "factura" ? `${siiPayment(terms)} · ` : ""}${paymentText(terms, formatDate)}`.replace("Crédito · Crédito", "Crédito") }] : []),
          ...(terms.transport ? [{ label: "Transporte", value: [terms.transport.rut && `RUT ${formatRut(terms.transport.rut)}`, terms.transport.plate && `patente ${terms.transport.plate}`, terms.transport.driver_name, terms.transport.driver_rut && `RUT chofer ${formatRut(terms.transport.driver_rut)}`].filter(Boolean).join(" · ") }] : []),
          ...terms.references.map((x) => ({ label: referenceLabel(x.kind), value: `N.º ${x.folio}${x.date ? ` del ${formatDate(x.date)}` : ""}${x.note ? ` · ${x.note}` : ""}` })),
        ]} />
        {r && (
          <div className="rounded-lg bg-surface-2 px-4 py-3 text-sm">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Receptor</div>
            <div className="font-medium text-ink">{r.name}{r.rut ? ` · RUT ${formatRut(r.rut)}` : ""}</div>
            {r.activity && <div className="text-muted">Giro: {r.activity}</div>}
            {(r.purchase_kind || r.requester_rut) && <div className="text-muted">{[r.purchase_kind && `Tipo de compra: ${PURCHASE_KINDS.find((k) => k.value === r.purchase_kind)?.label}`, r.requester_rut && `Solicita: RUT ${formatRut(r.requester_rut)}`].filter(Boolean).join(" · ")}</div>}
            {(r.address || r.commune) && <div className="text-muted">{[r.address, r.commune, r.city, r.region].filter(Boolean).join(", ")}</div>}
            {(r.contact || r.email || r.phone) && <div className="text-muted">{[r.contact, r.email, r.phone].filter(Boolean).join(" · ")}</div>}
          </div>
        )}
      </div>
    </Card>
  );
}

type Open = null | "effect" | "pay" | "doc" | "void" | "correct" | "settle";

export function SaleView({ uid, creditNote = false }: { uid: string; creditNote?: boolean }) {
  const backend = useBackend();
  const toast = useToast();
  const t = useTerm();
  const { prefs } = usePrefs();
  const [s, setS] = useState<SaleDetail | null>(null);
  const [biz, setBiz] = useState<BusinessSettings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(creditNote ? "void" : null);
  const [snoozed, setSnoozed] = useState(false);
  const [dispatching, setDispatching] = useState<PendingDispatch | null>(null);
  const [ships, setShips] = useState<Shipment[]>([]);
  const [notes, setNotes] = useState<CreditNoteView[]>([]);
  const [shipping, setShipping] = useState<(ShipmentInput & { sale_number?: string | null }) | null>(null);
  const [paying, setPaying] = useState<PaymentFix | null>(null);
  const { can } = useSession();
  const canCollect = can("cobros.registrar");

  const load = useCallback(() => {
    backend.sale(uid).then(setS).catch((e) => setErr(errorMessage(e)));
    backend.shipments(uid).then(setShips).catch(() => setShips([]));
  }, [backend, uid]);
  useEffect(load, [load]);
  // Las notas de crédito rebajan lo que deben, pero no son plata que haya entrado.
  useEffect(() => { backend.creditNotes(uid).then(setNotes).catch(() => setNotes([])); }, [backend, uid, s?.paid_minor, s?.commercial_state]);
  const credited = notes.filter((n) => n.kind === "descuenta").reduce((a, n) => a + n.applied_minor, 0);
  useEffect(() => { backend.business().then(setBiz).catch(() => {}); }, [backend]);

  if (err) return <Notice tone="danger">{err}</Notice>;
  if (!s) return <Spinner />;

  const editable = ["borrador", "cotizada", "aceptada"].includes(s.commercial_state);
  const effected = s.commercial_state === "efectuada" || s.commercial_state === "cerrada";
  // La guía no se cobra: la deuda está en su factura.
  const due = effected && !s.guide && !s.billed_by ? s.total_minor - s.paid_minor : 0;
  // Se corrige mientras su documento no exista fuera de NÚCLEO (una factura timbrada y no enviada se descarta).
  const correctable = effected && !s.historical && (s.documentation_state !== "documentada" || s.external_ref?.observation === "Emitida con NÚCLEO");
  const profit = s.totals.net_minor + s.totals.exempt_minor - s.cost_minor;
  // Anulada con cobros: lo que se anuló con ella (y quizá sí llegó) o lo que sigue como saldo.
  const former = s.former_payments ?? [];
  const undecided = s.commercial_state === "anulada" ? former.reduce((a, p) => a + p.open_minor, 0) : 0;
  const taxPpm = s.totals.tax_minor > 0 && biz?.tax_rate_ppm ? biz.tax_rate_ppm : null;

  return (
    <>
    <PrintDoc kind={s.doc_type} doc={s} biz={biz} />
    <div className="anim-in print:hidden">
      <PageHeader
        back={<button onClick={() => goBack("/ventas")} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft size={15} /> Ventas</button>}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span className="font-mono">{s.number}</span>
            {s.doc_type === "FV" && <Badge tone="accent">Factura interna</Badge>}
            <SaleStatus s={s} />
          </span>
        }
        subtitle={[
          s.customer_name,
          formatDate(s.issue_date),
          s.payment_method,
          s.created_by && `Hecha por ${s.created_by}`,
          s.issued_by && `Emitida en el SII por ${s.issued_by}`,
        ].filter(Boolean).join(" · ")}
        actions={
          <>
            {editable && <Button variant="secondary" icon={Pencil} onClick={() => navigate(`/ventas/${s.uid}/editar`)}>Editar</Button>}
            {editable && <Button icon={BadgeCheck} onClick={() => setOpen("effect")}>{s.terms?.document === "guia" ? "Confirmar guía" : "Venta efectuada"}</Button>}
            {effected && due > 0 && <Button icon={HandCoins} onClick={() => setOpen("pay")}>Registrar pago</Button>}
            <SaleSiiButton sale={s} onChanged={load} />
            <GuideActions sale={s} />
            {s.commercial_state !== "anulada" && !editable && <PrintButton kind={s.doc_type} doc={s} biz={biz} />}
            {correctable && <Button variant="secondary" icon={PencilLine} onClick={() => setOpen("correct")}>Corregir</Button>}
            {s.commercial_state !== "anulada" && <Button variant="ghost" icon={Ban} onClick={() => setOpen("void")}>Anular</Button>}
          </>
        }
      />

      {effected && (s.billed_by || s.guide) && <div className="mb-6"><Notice tone="info" title={s.billed_by ? `Se cobra con la factura ${s.billed_by}` : "Guía por facturar"}>{s.billed_by ? "Esta guía acompañó el despacho. La venta y lo que te deben están en su factura; aquí no se registra el pago." : "La guía acompaña el despacho y no se cobra: cuando la factures, la deuda queda en la factura."}</Notice></div>}
      {s.documentation_state === "pendiente" && !s.guide && !s.billed_by && !s.ml_full && s.commercial_state !== "anulada" && !snoozed && (
        <div className="mb-6">
          <Notice
            tone="warning"
            icon={FileWarning}
            title="Esta venta está pendiente de documentación tributaria"
            actions={
              <>
                <Button size="sm" icon={BadgeCheck} onClick={() => setOpen("doc")}>Marcar como documentada</Button>
                <Button size="sm" variant="secondary" icon={BellOff} onClick={() => { setSnoozed(true); toast("info", "Te lo recordaremos en la lista de pendientes y en las alertas."); }}>Recordármelo después</Button>
                <Button size="sm" variant="ghost" onClick={async () => { setS(await backend.setDocumentationNotApplicable(s.uid)); toast("info", "Marcada como “no aplica”."); }}>No aplica</Button>
              </>
            }
          >
            Emite su factura o boleta: si lo haces con NÚCLEO queda anotada sola; si la hiciste en otro sistema, anota aquí su número.
          </Notice>
        </div>
      )}
      {effected && s.documentation_state === "documentada" && <SaleXmlNotice saleUid={s.uid} />}
      {s.historical && <div className="mb-6"><Notice tone="info" title="Venta histórica">Importada desde un documento ya emitido ({s.external_ref?.doc_kind ?? "documento"} Nº {s.external_ref?.external_number ?? s.number}).{s.commercial_state === "efectuada" && s.paid_minor < s.total_minor ? " Es una factura a crédito por cobrar: no movió stock; registra el cobro cuando llegue el pago." : " Sirve para reportes y análisis: no movió stock, no registró cobros en NÚCLEO y no genera asientos contables."}</Notice></div>}
      {s.commercial_state === "anulada" && <div className="mb-6"><Notice tone="danger" icon={Ban} title="Venta anulada" actions={undecided > 0 && can("ventas.anular") && canCollect && <Button size="sm" variant="secondary" onClick={() => setOpen("settle")}>Cambiar qué pasa con el dinero</Button>}>
        {s.void_reason}
        {notes.map((n) => <span key={n.uid} className="block">{n.kind === "anula" ? "La anula" : "La rebajó"} la nota de crédito N.º {n.folio} del {formatDate(n.issue_date)}{n.ref_folio ? `, que corrige la factura ${n.ref_folio}` : ""}.</span>)}
      </Notice></div>}
      {editable && (
        <div className="mb-6">
          <Notice tone="info" title="Borrador">Todavía no mueve stock ni dinero. Cuando el cliente confirme, presiona “Venta efectuada”.</Notice>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card title="Cadena del documento" subtitle="Cómo llegó esta venta hasta aquí, sin volver a digitar">
            <DocChain chain={s.chain} current={s.number} />
          </Card>

          <Card title="Detalle" padded={false}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-semibold uppercase tracking-wide text-muted">
                    <th className="px-5 py-2.5">Descripción</th>
                    <th className="px-3 py-2.5 text-right">Cantidad</th>
                    <th className="px-3 py-2.5 text-right">Precio</th>
                    <th className="px-3 py-2.5 text-right">Desc.</th>
                    <th className="px-5 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {s.lines.map((l) => (
                    <tr key={l.line_no} className="border-b border-line last:border-0">
                      <td className="px-5 py-2.5 text-ink">{l.description}{l.detail && <div className="mt-0.5 whitespace-pre-line text-xs text-muted">{l.detail}</div>}</td>
                      <td className="num px-3 py-2.5 text-right">{formatQty(l.qty_milli)}</td>
                      <td className="num px-3 py-2.5 text-right">{formatMoney(l.unit_price_minor)}</td>
                      <td className="num px-3 py-2.5 text-right text-muted">{l.discount_ppm ? formatPpm(l.discount_ppm, 0) : "—"}</td>
                      <td className="num px-5 py-2.5 text-right font-medium">{formatMoney(l.net_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {s.terms && <TermsCard terms={s.terms} lines={s.lines} />}

          {s.dispatch.length > 0 && (
            <Card title="Por despachar" subtitle="Productos que toman reservas: se descuentan del stock al despachar." padded={false}>
              <ul className="divide-y divide-line">
                {s.dispatch.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0 flex-1 font-medium text-ink">{d.product_name}</span>
                    <span className="num text-muted">Faltan {formatQty(d.pending_milli)} de {formatQty(d.ordered_milli)} {d.unit}</span>
                    <DispatchStatus d={d} />
                    <Button size="sm" icon={Truck} disabled={d.reserved_milli === 0} onClick={() => setDispatching(d)}>Despachar</Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {effected && (
            <Card title="Envíos" subtitle="Agencia, seguimiento y estado del despacho al cliente." padded={false}
              actions={<Button size="sm" variant="secondary" icon={Truck} onClick={async () => {
                const c = s.customer_uid ? await backend.customer(s.customer_uid).catch(() => null) : null;
                const goods = s.lines.filter((l) => !/env[ií]o|despacho/i.test(l.description));
                setShipping({
                  status: "no_despachado", sale_uid: s.uid, sale_number: s.number, ...recipientFromCustomer(c),
                  content: goods.map((l) => l.description).join(", ").slice(0, 200) || null,
                  declared_value_minor: goods.reduce((a, l) => a + Math.round(l.net_minor * (l.taxable && taxPpm ? 1 + taxPpm / 1_000_000 : 1)), 0) || null,
                });
              }}>Crear envío</Button>}>
              {ships.length === 0 ? <p className="px-5 py-4 text-sm text-muted">Sin envíos registrados.</p> : (
                <ul className="divide-y divide-line">
                  {ships.map((e) => (
                    <li key={e.uid}>
                      <button type="button" onClick={() => navigate(`/envios?ver=${e.uid}`)} className="flex w-full flex-wrap items-center gap-3 px-5 py-3 text-left text-sm hover:bg-surface-2">
                        <span className="font-mono text-[13px]">{e.number}</span>
                        <span className="min-w-0 flex-1 text-muted">{[e.carrier, e.tracking && `N.º ${e.tracking}`, e.void_reason, e.spare_of && `sobra: el que cuenta es ${e.spare_of}`].filter(Boolean).join(" · ") || "Sin agencia"}</span>
                        <ShipStatusBadge shipment={e} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {shipping && <ShipmentDrawer shipment={null} preset={shipping} onClose={() => setShipping(null)} onSaved={() => { setShipping(null); load(); }} />}
          {dispatching && <DispatchDialog d={dispatching} onClose={() => setDispatching(null)} onDone={() => { setDispatching(null); load(); }} />}

          {s.payments.length > 0 && (
            <Card title="Pagos recibidos" padded={false}>
              <ul className="divide-y divide-line text-sm">
                {s.payments.map((p) => (
                  <li key={p.number} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5">
                    <span className="font-mono text-[13px] text-muted">{p.number}</span>
                    <span className="num text-muted">{formatDate(p.date)}</span>
                    <span className="min-w-0 flex-1 text-ink">{p.method}{p.account && <span className="text-muted"> · {p.account}</span>}{p.reconciled && <span className="text-muted"> · conciliado</span>}{p.from_sale && <span className="text-muted"> · venía de {p.from_sale}</span>}</span>
                    <span className="num font-medium">{formatMoney(p.amount_minor)}</span>
                    {canCollect && effected && (!p.reconciled || p.from_sale) && (
                      <span className="flex gap-1">
                        <Button size="sm" variant="ghost" icon={ArrowLeftRight} onClick={() => setPaying({ number: p.number, action: "move", account: p.account_uid ?? "" })}>Mover</Button>
                        <Button size="sm" variant="ghost" icon={Ban} onClick={() => setPaying({ number: p.number, action: "void", account: "" })}>Anular</Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {former.length > 0 && (
            <Card title={s.commercial_state === "anulada" ? "Dinero que tenía esta venta" : "Cobros que ya no la pagan"} padded={false}>
              <ul className="divide-y divide-line text-sm">
                {former.map((p, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5">
                    <span className="font-mono text-[13px] text-muted">{p.number}</span>
                    <span className="num text-muted">{formatDate(p.date)}</span>
                    <span className="min-w-0 flex-1 text-ink">{p.text}<span className="text-muted"> · {p.account}</span></span>
                    <span className={cx("num font-medium", p.state === "anulado" && "text-faint line-through")}>{formatMoney(p.amount_minor)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {paying && <PaymentFixDialog sale={s} fix={paying} onClose={() => setPaying(null)} onDone={(x) => { setPaying(null); if (x) setS(x); else load(); }} />}

          <SaleSerialsCard sale={s} />
          <Card title="Historial">
            <ol className="relative ml-2 border-l border-line">
              {s.timeline.map((e, i) => (
                <li key={i} className="mb-3 ml-4 last:mb-0">
                  <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent" aria-hidden />
                  <div className="text-sm text-ink">{e.text}</div>
                  <div className="text-xs text-muted">{new Date(e.at).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" })}{e.by ? ` · ${e.by}` : ""}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <aside className="flex flex-col gap-6">
          <Card title="Montos">
            <dl className="flex flex-col gap-2 text-sm">
              {s.totals.discount_minor > 0 && <div className="flex justify-between"><dt className="text-muted">Descuentos</dt><dd className="num">− {formatMoney(s.totals.discount_minor)}</dd></div>}
              {s.totals.tax_minor > 0 && <div className="flex justify-between"><dt className="text-muted">{t("neto")}</dt><dd className="num">{formatMoney(s.totals.net_minor)}</dd></div>}
              {s.totals.tax_minor > 0 && s.totals.exempt_minor > 0 && <div className="flex justify-between"><dt className="text-muted">{t("exento")}</dt><dd className="num">{formatMoney(s.totals.exempt_minor)}</dd></div>}
              {s.totals.tax_minor > 0 && <div className="flex justify-between"><dt className="text-muted">{t("impuesto")}{taxPpm ? ` (${formatPpm(taxPpm, 0)})` : ""}</dt><dd className="num">{formatMoney(s.totals.tax_minor)}</dd></div>}
              <div className="flex items-baseline justify-between border-t border-line pt-2"><dt className="font-semibold">Total</dt><dd className="num text-xl font-semibold">{formatMoney(s.total_minor)}</dd></div>
              {effected && (
                <>
                  <div className="flex justify-between"><dt className="text-muted">Pagado</dt><dd className="num text-success">{formatMoney(s.paid_minor - credited)}</dd></div>
                  {notes.filter((n) => n.kind === "descuenta").map((n) => <div key={n.uid} className="flex justify-between"><dt className="text-muted">Nota de crédito N.º {n.folio}</dt><dd className="num">−{formatMoney(n.total_minor)}</dd></div>)}
                  <div className="flex justify-between"><dt className="text-muted">Saldo</dt><dd className={`num font-medium ${due > 0 ? "text-warning" : "text-faint"}`}>{formatMoney(due)}</dd></div>
                  {s.due_date && due > 0 && <div className="flex justify-between"><dt className="text-muted">Vence</dt><dd className="num">{formatDate(s.due_date)}</dd></div>}
                </>
              )}
            </dl>
          </Card>

          {effected && (
            <Card title={t("margen")} subtitle={prefs.view === "contador" ? "Costo promedio congelado al efectuar" : "Lo que te queda después del costo de los productos"}>
              <DefinitionList
                items={[
                  { label: t("costo_venta"), value: <span className="num">{formatMoney(s.cost_minor)}</span> },
                  { label: t("margen"), value: <span className={`num font-semibold ${profit < 0 ? "text-danger" : "text-success"}`}>{formatMoney(profit)}</span> },
                  { label: "Margen sobre la venta", value: <span className="num">{s.totals.net_minor + s.totals.exempt_minor > 0 ? `${((profit / (s.totals.net_minor + s.totals.exempt_minor)) * 100).toFixed(1).replace(".", ",")} %` : "—"}</span> },
                  { label: "Ganancia sobre el costo", value: <span className="num">{s.cost_minor > 0 ? `${((profit / s.cost_minor) * 100).toFixed(1).replace(".", ",")} %` : "—"}</span> },
                ]}
              />
            </Card>
          )}

          <Card title="Documentación tributaria">
            {s.documentation_state === "documentada" && s.external_ref ? (
              <DefinitionList
                items={[
                  { label: "Estado", value: notes.some((n) => n.kind === "anula") ? <Badge tone="neutral" icon={Ban}>Documento anulado</Badge> : <Badge tone="success" icon={BadgeCheck}>Documentada</Badge> },
                  { label: "Documento", value: [s.external_ref.doc_kind, s.external_ref.external_number && `Nº ${s.external_ref.external_number}`].filter(Boolean).join(" ") || "—" },
                  { label: "Fecha", value: formatDate(s.external_ref.issue_date) },
                  ...(s.external_ref.observation ? [{ label: "Observación", value: s.external_ref.observation }] : []),
                  ...notes.map((n) => ({ label: `Nota de crédito N.º ${n.folio}`, value: n.kind === "anula" ? "La anula" : `La rebaja en ${formatMoney(n.total_minor)}` })),
                ]}
              />
            ) : s.commercial_state === "anulada" ? (
              <p className="text-sm text-muted">Una venta anulada no se documenta.</p>
            ) : s.documentation_state === "pendiente" && s.ml_full ? (
              <div className="flex flex-col gap-3 text-sm">
                <p className="text-muted">Es una venta Full: su boleta o factura la emite Mercado Libre. No emitas otra, duplicaría el IVA. Si tienes su número, puedes anotarlo.</p>
                <Button size="sm" variant="secondary" icon={BadgeCheck} onClick={() => setOpen("doc")}>Anotar su número</Button>
              </div>
            ) : s.documentation_state === "pendiente" ? (
              <div className="flex flex-col gap-3 text-sm">
                <Badge tone="warning" icon={FileWarning}>Pendiente</Badge>
                <Button size="sm" variant="secondary" icon={BadgeCheck} onClick={() => setOpen("doc")}>Marcar como documentada</Button>
              </div>
            ) : (
              <p className="text-sm text-muted">{effected ? "No aplica para esta venta." : "Se define al efectuar la venta, según la configuración de tu negocio."}</p>
            )}
          </Card>
        </aside>
      </div>

      <EffectDialog sale={s} open={open === "effect"} onClose={() => setOpen(null)} onDone={setS} />
      {open === "pay" && <PaymentDialog sale={s} open onClose={() => setOpen(null)} onDone={setS} />}
      <DocumentDialog sale={s} open={open === "doc"} onClose={() => setOpen(null)} onDone={setS} />
      <CorrectDialog sale={s} open={open === "correct"} onClose={() => setOpen(null)} onDone={(x) => { setS(x); navigate(`/ventas/${x.uid}/editar`); }} />
      {open === "settle" && <SettleMoneyDialog sale={s} amount={undecided} canVoid={former.some((p) => p.state === "por_devolver" || p.state === "a_favor")} onClose={() => setOpen(null)} onDone={() => { setOpen(null); load(); }} />}
      <VoidDialog sale={s} open={open === "void" && s.commercial_state !== "anulada"} onClose={() => setOpen(null)} onDone={setS} creditNote={creditNote} />
    </div>
    </>
  );
}

/** Mover un cobro a otra cuenta o anularlo sin anular la venta (D-BANCO-06). */
interface PaymentFix { number: string; action: "move" | "void"; account: string }

function PaymentFixDialog({ sale, fix, onClose, onDone }: { sale: SaleDetail; fix: PaymentFix; onClose: () => void; onDone: (s: SaleDetail | null) => void }) {
  const backend = useBackend();
  const toast = useToast();
  const accounts = useAccounts();
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const p = sale.payments.find((x) => x.number === fix.number);
  const move = fix.action === "move";
  async function go() {
    setBusy(true); setErr(null);
    try {
      if (move) {
        const r = await backend.movePayment(fix.number, to, reason.trim());
        toast("success", `${r.payment} pasó de ${r.from} a ${r.to}.`);
        onDone(null);
      } else {
        const s = await backend.voidSalePayment(fix.number, reason.trim(), sale.uid);
        toast("info", `${fix.number} ya no paga ${s.number}: vuelve a «Te deben».`);
        onDone(s);
      }
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  }
  const options = (accounts ?? []).filter((a) => a.uid !== fix.account && !a.por_rendir);
  return (
    <Dialog open onClose={onClose} size="sm" title={move ? `Mover ${fix.number} a otra cuenta` : p?.from_sale ? `Quitar ${fix.number} de esta venta` : `Anular el cobro ${fix.number}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button>
        <Button variant={move ? "primary" : "danger"} icon={move ? ArrowLeftRight : Ban} onClick={go} disabled={busy || reason.trim().length < 3 || (move && !to)}>{move ? "Mover" : p?.from_sale ? "Quitar de esta venta" : "Anular cobro"}</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">{move
          ? `El cobro de ${p ? formatMoney(p.amount_minor) : ""} queda en otra cuenta. La venta no cambia: úsalo cuando el pago entró por otro lado (por ejemplo, Webpay o Mercado Pago en vez del banco).`
          : p?.from_sale ? `Este dinero venía de ${p.from_sale}: deja de pagar esta venta y vuelve al saldo del cliente. No se pierde ni sale de la cuenta.`
          : `La venta sigue vigente y vuelve a «Te deben» con ${p ? formatMoney(p.amount_minor) : "ese monto"}. Úsalo cuando el pago se anotó y no llegó.`}</p>
        {move && <Select label="Cuenta" value={to} onChange={(e) => setTo(e.target.value)} options={[{ value: "", label: "Elige la cuenta" }, ...options.map((a) => ({ value: a.uid, label: a.name }))]} />}
        <Field label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={move ? "Ej. pagó por Webpay" : "Ej. no llegó al banco (revisado el 26-12)"} hint="Queda en el historial de la venta y en la auditoría." data-autofocus />
        {err && <Notice tone="danger">{err}</Notice>}
      </div>
    </Dialog>
  );
}
