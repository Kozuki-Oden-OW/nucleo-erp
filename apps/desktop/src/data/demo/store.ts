// Backend de demostración: implementa el mismo puerto que el escritorio, con datos ficticios en memoria.
// Sirve para el navegador (prueba de usabilidad de la Fase 3) y para desarrollar pantallas antes de
// que exista su comando Rust. No persiste nada: al recargar la página vuelve al estado inicial.
import { DemoAgentic } from "./agentic";
import { DemoAuto } from "./auto";
import { DemoTeam } from "./team";
import { simulate } from "./iaSim";
import { DEMO_PROVIDERS } from "../../assistant/providers";
import { AppError, type Backend, type Feature, type FileSource, type ImportView, type PurchaseFilter, type SaleFilter } from "../backend";
import type { AutoReply, AutoReplyBoard, AutoReplyDue, AutoReplySettings, BankSquare, GrowthSettings, Opportunity, Prospect, ProspectBoard, ProspectSaved, ReplyExample, ShiftDue, ShiftSettings, SquareSum, TeamBoard, TeamNote, DocContent, DocFolder, DocFoldersView, DocList, DocPick, AgentCall, AgentDelegation, AgentDelegationInput,
  WebReader, ExtraInbox, InboxAsk, InboxFetch, InboxMail, SavedAttachment, LibraryItem, BusinessNotes, PendingNote, NoteWritten, ShipRules, ShipCheck, ConfirmLevel, LibraryKind, AssistantBlock, AssistantBrief, AssistantTurnInput, AssistantChat, AssistantChatHead, AssistantProcedure, AssistantPass, AssistantPassSave, AssistantPassStep, AssistantPersona, AssistantPrice, AssistantReply, AssistantRequest, AssistantSetup, AssistantStatus, IaSetup, IaStatus, IaAsk, IaDecision, IaOrigin, IaOutcome, IaRun, IaProposal, IaSummary, IaSummaryRow, IaValue, AssistantUsage, MailTemplate, AgentsOverview, AgentPolicy, AgentPolicyInput, AgentProfile, AgentProfileInput, ApprovalRequest, Mission, MissionEffect, TickReport, AgentEvent, AgentGoal, AgentGoalInput, MemoryItem, MemoryInput, BudgetView, AssistantUsageGroup, 
  AutoDone, BankRule, BankRuleInput, CollectDoc, CollectItem, CollectResult, CollectRound, CollectSettings, CollectState, DigestPreview, DigestSettings, GoalProgress,
  RecurringNow, RecurringSale, RecurringSaleInput, Serial, SerialBulkReport, SerialFilter, SerialInput, StartFile, StartReport, GuideStatus,
} from "../types";
import { computeLines, computeTotals, lineIsValid } from "../calc";
import type {
  SiiDocument, SiiIssueInput, SiiIntercambioGuardado, SiiIntercambioInput, SiiIntercambioResumen, SiiLibro, SiiLibroInput, SiiPrintDoc, SiiSavedPdf, SiiSetup, SiiStatus, MailDraft, MailLogRow, MailPreset, MailSetup, MailStatus, MailTemplates, DeskOrder, NoticeDraft, ScheduledMail, UserSignature,
  MlBilling, MlManualOrder, MlOrderRow, MlStatus, MlSyncReport, CreditNoteCandidate, CreditNoteDone, CreditNoteInput, CreditNoteView, CustomerBalance, FormerPayment, KnownParty, RefundInput, VoidMoney, MlLink, MlShipping, AutoMatch, AccessInput, AccessRow, BrowserActResult, BrowserControl, BrowserPageState, BrowserRead, BrowserSavedFile, BrowserSignOutcome, SigningKeyStatus, BrowserSettings, BrowserView, QuoteDocSettings, QuoteEmitted, QuoteNumbering, QuoteTerms, WspDraft, WspPlan, WspSetup, WspStatus, SyncNetReport, SyncOutcome, SyncPairedDevice, SyncPairingCode, SyncPeer, SyncView, WooCatalogItem, WooComponent, WooEquivalenceInput, WooConnectInput, WooOrderRow, WooPushReport, WooStatus, WooSyncReport, AlertItem, AlertSettings, CustomerInsights, ProductInsights, TrendPoint, HistoricalReport, HistoricalSale,
  AccountingMap, JournalEntry, LedgerAccount, LedgerAccountInput, ManualEntryInput, PeriodRow,
  ImportStatementResult, ReconcileAction, ReconciliationView, StatementLineInput, StatementLineView, BankSuggestion,
  F22Inputs, F22View,
  IndicatorsView, LreExport, PayrollIndicators, PayrollRow, PayrollSettings, PayrollView, PayslipMonth, PayslipView, PreviredView, SeveranceForm, SeveranceView, Worker, WorkerInput,
  F29Inputs, F29Source, F29View, RcvImportReport, TaxDocInput, TaxDocLine, TaxProfile,
  AppInfo, AttachmentRow, CreditDocInput, CustomerCredit, PendingDispatch, Promotion, PromotionInput, PromoRule, Shipment, ShipmentInput, StockPolicy, WarehouseStockRow, AuditRow, BackupDone, BusinessProfile, BusinessSettings, ChainReport, CreatedCompany, CurrencyRow,
  Customer, CustomerDetail, Dashboard, DocLink, EffectInput, EntityRef, ExternalRef, ExternalRefInput, Line, LineInput,
  NewCustomer, NewProduct, NewUser, Payment, PermissionRow,
  AdjustmentInput, InventoryOverview, InventorySettings, KardexRow, ProductInventory, ReorderInput, ReorderSettings, StockAnalysis, StockDocDone, StockDocRow, StockEntryInput, TransferInput, Warehouse, PriceHistoryRow, Product, ProductCategory, ProductPatch, PurchaseOrderDetail, PurchaseOrderSummary,
  BuyLineInput, NewSupplier, PoLine, PoStatus, PurchaseDetail, PurchaseInput, PurchaseLine, PurchaseOrderInput, PurchaseSummary, ReceiveLine, Supplier, SupplierDetail, QuoteDetail,
  QuoteInput, QuoteStatus, QuoteSummary, RateRow, RoleRow, SaleDetail, SaleDocType, SaleInput, SaleSummary, SearchHit,
  SecuritySettings, SequenceRow, SessionInfo, Totals, UserPatch, UserRow,
  Report, ReportDef, ReportParams, SaleTerms,
  AccountInput, AccountKind, CalendarItem, CategoryInput, ReferenceKind, ExpenseInsights, DueRow, ExpenseCategory, ExpenseDetail, ExpenseFilter, ExpenseInput, ExpenseSummary, LedgerRow,
  MoneyAccount, MoneyOverview, MoneyTransferInput, Recurring, RecurringInput, ChannelReclass, PaymentMoved, BalanceAdjustInput, BalanceAdjusted,
  EtaChange, ImportCostInput, ImportDetail, ImportInput, ImportItemRow, ImportReceiveLine, ImportStage, ImportSummary, IncotermDef, StageChange, TransportMode,
} from "../types";
import incotermsJson from "./incoterms.json";
import { COST_LABEL, STAGE_LABEL, landedCost, toClp, type Basis, type CostKind, type LandedResult } from "../comex";
import { buildInsights } from "./gastos";
import { lineTotal } from "../gastos";
import { DEMO_CATEGORIES, PROJECTION_WEEKS, agingAdd, emptyAging, methodCode, occurrences } from "./money";
import { DEMO_PERMISSIONS, DEMO_ROLES } from "./roles";
import { CURRENCY_DIGITS, addDays, daysBetween, formatCLP, formatQty, todayIso } from "../../lib/format";
import { guessCategory } from "../../lib/cartola";
import { BASE_CHART, CONCEPTS, DEFAULT_GROUPS, accountingReport, buildJournal, resolveMap, type AccFacts } from "./accounting";
import { computeCostSheet, costSheetUsed, type CostSheet } from "../costing";
import { REPORT_DEFS, buildReport, reportCatalog, type Facts } from "./reports";
import { CUSTOM_KIND_PREFIX, EMPTY_TERMS, REFERENCE_KINDS, normalizeTerms } from "../saleTerms";
import { DOC_KINDS, buildCredit, type CreditDocRowLike } from "../credit";
import { EMPTY_RULE } from "../promos";
import { CUSTOMER_NAMES, DEMO_ACTIVITIES, DEMO_COMMUNES, DEMO_COMPANY, DEMO_PRODUCT_CATEGORIES, DEMO_STREETS, EMPTY_PROFILE, PAYMENT_METHODS, PRODUCT_ROWS, SUPPLIER_NAMES, rng, rutDv } from "./seed";
import reglas from "./reglas-demo.json";
import { DEFAULT_PERSONA, personaTone } from "../../assistant/persona";
import { MANUAL_CODES, computeF29, type F29Note, type PurchaseKind } from "../f29";
import indicadoresDemo from "./indicadores-demo.json";
import { EMPTY_MONTH, buildPayslipInput, computeFor, inPeriod, indicatorsNote, lreRows, periodRange, previredRows, suggestedDays } from "../payrollApp";
import { buildLre, lreFileName, LRE_FORMAT } from "../lre";
import { computeSeverance } from "../severance";
import { PICKUP_CARRIER, isPickupCarrier, currentShipment, isOpenShipment, shipmentView, viewLabel, type ShipmentFacts } from "../../lib/shipping";
import { EMPTY_F22_INPUTS, assembleF22, expenseCode, type F22Acc } from "../f22App";
import { r17Kind } from "../f22";
import type { PayslipInput, PayslipResult } from "../payroll";
import { parseRcv, rcvPurchaseKind, rcvSaleNotOfBusiness, siiTypeFromText } from "../rcv";

const TAX_PPM: number = reglas.values[0]!.value;
const TAX_SOURCE = `${reglas.code} · ${reglas.values[0]!.source}`;

interface QuoteRec {
  uid: string; number: string; customer_uid: string | null; prospect_name: string | null; issue_date: string;
  valid_until: string | null; status: QuoteStatus; lines: Line[]; totals: Totals; notes: string | null; sale_uid: string | null;
}
interface SaleRec {
  uid: string; doc_type: SaleDocType; number: string; customer_uid: string | null; issue_date: string; due_date: string | null;
  commercial_state: SaleDetail["commercial_state"]; documentation_state: SaleDetail["documentation_state"];
  lines: Line[]; totals: Totals; cost_minor: number; payment_method: string | null; notes: string | null;
  quote_uid: string | null; payments: Payment[]; external_ref: ExternalRef | null; void_reason: string | null;
  timeline: { at: string; text: string }[]; terms: SaleTerms | null;
  /** Importada como historial: se considera pagada y no movió stock ni dinero. */
  historical?: boolean;
  /** Histórica a crédito por cobrar: sus cobros se registran como los de cualquier venta. */
  receivable?: boolean;
  /** Cobros que se anularon con la venta. */
  former?: Payment[];
}
interface PoRec {
  uid: string; number: string; supplier_uid: string; issue_date: string; expected_date: string | null; status: PoStatus;
  lines: PoLine[]; totals: Totals; notes: string | null; void_reason: string | null; receipts: { number: string; date: string }[];
  timeline: { at: string; text: string }[];
}
interface MoveRec {
  id: number; date: string; product_uid: string; wh: string; kind: KardexRow["kind"]; document: string; source_type: string;
  source_uid: string | null; qty: number; cost_e4: number; reason: string | null;
}
interface WhRec { uid: string; code: string; name: string; is_default: boolean; archived: boolean }
interface PurRec {
  uid: string; number: string; supplier_uid: string; doc_kind: string | null; doc_number: string | null; issue_date: string;
  due_date: string | null; status: "registrada" | "anulada"; lines: PurchaseLine[]; totals: Totals; order_uid: string | null;
  payments: Payment[]; received_stock: boolean; notes: string | null; void_reason: string | null; timeline: { at: string; text: string }[];
}
interface AccRec { uid: string; kind: AccountKind; name: string; bank_name: string | null; account_label: string | null; opening_minor: number; opening_date: string | null; archived: boolean; por_rendir?: boolean; channel?: "mercadopago" | "transbank" | null }
interface AdjRec { uid: string; acc: string; date: string; amount: number; reason: string }
interface TransferRec { uid: string; from: string; to: string; date: string; amount: number; notes: string | null }
interface GasRec {
  uid: string; number: string; category_id: number; supplier_uid: string | null; date: string; due_date: string | null; description: string;
  net: number; tax: number; total: number; status: "registrado" | "anulado"; payments: Payment[]; void_reason: string | null; notes: string | null;
  recurring_id: number | null; timeline: { at: string; text: string }[]; qty: number | null; unit: number | null;
}
type ImpItemRec = ImportItemRow;
interface ImpCostRec {
  id: number; kind: CostKind; description: string | null; supplier_uid: string | null; currency_code: string; currency_decimals: number;
  amount_minor: number; rate_e6: number | null; is_estimate: boolean; recoverable_tax: boolean; allocation_basis: Basis | null;
  status: "vigente" | "anulado"; document_ref: string | null; cost_date: string | null; created_at: string;
  payable: { due: string; amount: number; status: "abierta" | "pagada" | "anulada" } | null;
  payments: (Payment & { status: "vigente" | "anulado" })[];
}
interface ImpRec {
  uid: string; number: string; supplier_uid: string | null; incoterm: string | null; incoterm_version: string | null; transport_mode: TransportMode | null;
  origin_country: string | null; origin_port: string | null; destination_port: string | null; currency_code: string; rate_e6: number | null;
  stage: ImportStage; purchase_date: string | null; production_eta: string | null; shipment_date: string | null; eta: string | null;
  arrival_date: string | null; reception_date: string | null; allocation_basis: Basis; vat_ppm: number | null; vat_recoverable: boolean; notional_insurance_ppm: number | null; transport_freight_minor: number | null;
  fob_minor: number | null; landed_total_clp: number | null; estimated_landed_clp: number | null; estimated_at: string | null;
  notes: string | null; void_reason: string | null; created_at: string; items: ImpItemRec[]; costs: ImpCostRec[];
  stages: StageChange[]; etas: EtaChange[]; receipts: { number: string; date: string }[]; timeline: { at: string; text: string }[];
}
const INCOTERMS = incotermsJson as IncotermDef[];

let uidSeq = 0;
const uid = (p: string) => `${p}-${(++uidSeq).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
/** Un plazo que cae en sábado o domingo se corre al lunes (igual que el programa de verdad). */
function dueOn(date: string | null): { due_date: string | null; due_moved_from: string | null } {
  if (!date) return { due_date: null, due_moved_from: null };
  const d = new Date(`${date}T12:00:00Z`);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  const due = d.toISOString().slice(0, 10);
  return { due_date: due, due_moved_from: due === date ? null : date };
}

const wait = <T,>(v: T, ms = 60) => new Promise<T>((r) => setTimeout(() => r(structuredClone(v)), ms));
/** Pesos como en los textos del escritorio ("$43.811"). */
const fmtClp = (v: number) => `${v < 0 ? "−" : ""}$${String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const now = () => new Date().toISOString().slice(0, 19) + "Z";
const dmy = (x: string) => x.split("-").reverse().join("-");

/** Venta que cuenta como venta: efectuada o cerrada y que no es una guía de despacho (D-GUIA-02). */
function isRevenue(s: { commercial_state: string; terms?: { document?: string } | null }): boolean {
  return (s.commercial_state === "efectuada" || s.commercial_state === "cerrada") && s.terms?.document !== "guia";
}

export class DemoBackend implements Backend {
  readonly kind = "demo" as const;
  readonly features: ReadonlySet<Feature> = new Set<Feature>([
    "dashboard", "clientes", "productos", "ventas", "compras", "comex", "negocio", "busqueda",
    "usuarios", "documentos", "numeracion", "monedas", "auditoria", "inventario", "dinero", "impuestos", "remuneraciones", "reportes", "promociones", "envios", "gastos",
  ]);
  private company = { uid: "demo-company", name: DEMO_COMPANY, profile: "empresa" as BusinessProfile, created_at: "2026-01-02T12:00:00Z" };
  private biz: BusinessSettings;
  private customers: Customer[] = [];
  private products: Product[] = [];
  private pcats: ProductCategory[] = [];
  private quotes: QuoteRec[] = [];
  private sales: SaleRec[] = [];
  private pos: PoRec[] = [];
  private suppliers: Supplier[] = [];
  private whs: WhRec[] = [];
  private moves: MoveRec[] = [];
  private stockDocs: StockDocRow[] = [];
  private reorder: Record<string, ReorderSettings> = {};
  private allowNegative = true;
  /** Ventas por despachar (productos con reservas). */
  private resv: { id: number; sale_uid: string; line_no: number; product_uid: string; wh: string; qty: number; dispatched: number; status: "activa" | "consumida" | "liberada" }[] = [];
  private purchases: PurRec[] = [];
  private seq: Record<string, number> = {};
  private history: Record<string, number> = {};
  private accs: AccRec[] = [];
  private payAcc: Record<string, string> = {};
  private adjs: AdjRec[] = [];
  private transfers: TransferRec[] = [];
  private cats: ExpenseCategory[] = structuredClone(DEMO_CATEGORIES);
  private gastos: GasRec[] = [];
  private recs: Recurring[] = [];
  private imps: ImpRec[] = [];
  private impItemSeq = 0;
  private auditRows: AuditRow[] = [];
  private today = todayIso();
  private users: (UserRow & { password: string | null })[] = [];
  private roleList: RoleRow[] = structuredClone(DEMO_ROLES);
  private current: string | null = null;
  private lockMinutes = 15;
  private seqCfg: Record<string, { name: string; prefix: string; width: number }> = {
    COT: { name: "Cotización", prefix: "COT", width: 6 }, VEN: { name: "Venta", prefix: "VEN", width: 6 },
    FV: { name: "Factura interna", prefix: "FV", width: 6 }, PAG: { name: "Comprobante de pago", prefix: "PAG", width: 6 },
    OC: { name: "Orden de compra", prefix: "OC", width: 6 }, ENV: { name: "Envío", prefix: "ENV", width: 6 },
  };
  private rateRows: RateRow[] = [];
  private files: (AttachmentRow & { dataUrl: string; archived: boolean })[] = [];
  private creditDocs = new Map<string, CreditDocRowLike[]>();
  private promos: (Omit<Promotion, "status" | "products" | "category" | "category_product_uids" | "customers"> & { archived: boolean })[] = [];
  private ships: (Omit<Shipment, "sale_number" | "customer_name">)[] = [];

  constructor() {
    this.biz = {
      name: DEMO_COMPANY, profile: "empresa", rut: "76.543.210-3", legal_name: "Comercial Los Andes SpA (ficticia)",
      activity: "Venta al por menor de artículos de ferretería", address: "Av. Ejemplo 1234, Puerto Ejemplo", phone: "+56 9 5555 0000",
      email: "contacto@ejemplo.cl", documentation_reminder: true, tax_enabled: true, tax_rate_ppm: TAX_PPM, tax_rule_source: TAX_SOURCE, tax_rate_user_ppm: null, logo: null, accent: null,
    };
    this.seed();
    this.seedInventory();
    this.seedMoney();
    this.seedComex();
    this.seedPromosAndShipments();
  }

  private next(docType: string): string {
    this.seq[docType] = (this.seq[docType] ?? 0) + 1;
    const cfg = this.seqCfg[docType] ?? { prefix: docType, width: 6 };
    return `${cfg.prefix}-${String(this.seq[docType]).padStart(cfg.width, "0")}`;
  }
  private me(): UserRow & { password: string | null } {
    const u = this.users.find((x) => x.uid === this.current);
    if (!u) throw new AppError("inicio_sesion", "Inicia sesión para continuar.");
    return u;
  }
  private perms(u: UserRow): Set<string> {
    return new Set(this.roleList.filter((r) => u.roles.includes(r.code)).flatMap((r) => r.permissions));
  }
  private require(perm: string): void {
    if (!this.perms(this.me()).has(perm)) {
      const label = DEMO_PERMISSIONS.find((p) => p.code === perm)?.description.toLowerCase() ?? "realizar esta acción";
      throw new AppError("sin_permiso", `No tienes permiso para ${label}.`);
    }
  }
  private log(action: string, entity: string, id: string | null, reason: string | null = null): void {
    const user = this.users.find((x) => x.uid === this.current)?.username ?? "sistema";
    this.auditRows.unshift({ id: this.auditRows.length + 1, ts_utc: now(), user_name: user, action, entity, entity_id: id, before_json: null, after_json: null, reason });
  }
  private taxPpm(): number | null { return this.biz.tax_enabled ? this.biz.tax_rate_ppm : null; }

  /* ───────────── Datos iniciales ───────────── */

  private seed(): void {
    const r = rng(20261005);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    CUSTOMER_NAMES.forEach((name, i) => {
      const body = 10_000_000 + Math.floor(r() * 15_000_000);
      const company = /Ltda|SpA|S\.A\.|Constructora|Inmobiliaria|Municipalidad|Colegio|Club|Empresa/.test(name);
      const rutBody = company ? 76_000_000 + Math.floor(r() * 999_999) : body;
      this.customers.push({
        id: i + 1, uid: uid("cli"), name, rut: r() < 0.85 ? `${rutBody}-${rutDv(rutBody)}` : null,
        email: r() < 0.6 ? `${norm(name).replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "")}@ejemplo.cl` : null,
        phone: r() < 0.7 ? `+56 9 ${Math.floor(1000 + r() * 8999)} ${Math.floor(1000 + r() * 8999)}` : null,
        created_at: "2026-01-10T12:00:00Z",
        ...EMPTY_PROFILE,
        ...(company ? {
          kind: "empresa" as const, business_activity: pick(DEMO_ACTIVITIES), address: `${pick(DEMO_STREETS)} ${100 + Math.floor(r() * 2900)}`,
          commune: pick(DEMO_COMMUNES), city: "Santiago", region: "Metropolitana", payment_terms_days: r() < 0.5 ? 30 : 0,
        } : {}),
      });
      const last = this.customers[this.customers.length - 1]!;
      last.credit_enabled = last.payment_terms_days > 0;
    });
    for (const [name] of DEMO_PRODUCT_CATEGORIES) this.pcats.push({ uid: uid("cat"), name, product_count: 0 });
    for (const [sku, name, unit, price, cost, stock, min, service] of PRODUCT_ROWS) {
      const ci = DEMO_PRODUCT_CATEGORIES.findIndex(([, skus]) => skus.includes(sku));
      this.products.push({
        uid: uid("pro"), sku, name, unit, kind: service ? "servicio" : "producto", price_minor: price, cost_e4: cost * 10_000,
        on_hand_milli: stock * 1000, min_milli: min * 1000, taxable: true,
        category_uid: ci >= 0 ? this.pcats[ci]!.uid : null, category: null, extra_category_uids: [], extra_categories: [], cost_sheet: null, has_movements: false,
        stock_policy: "general",
      });
    }
    // Historia mensual agregada (12 meses) para el gráfico.
    for (let m = 11; m >= 1; m--) {
      const d = new Date(`${this.today}T12:00:00`);
      d.setDate(1); d.setMonth(d.getMonth() - m);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const season = 1 + 0.25 * Math.sin((d.getMonth() + 2) / 12 * Math.PI * 2);
      this.history[ym] = Math.round((9_500_000 + r() * 3_000_000) * season / 1000) * 1000;
    }
    // Ventas detalladas desde el 1 del mes anterior (un mes completo para los promedios).
    const goods = this.products.filter((p) => p.kind === "producto");
    const prevFirst = (() => { const d = new Date(`${this.today}T12:00:00Z`); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
    const span = Math.round((Date.parse(`${this.today}T12:00:00Z`) - Date.parse(`${prevFirst}T12:00:00Z`)) / 86_400_000) + 1;
    for (let i = 0; i < 80; i++) {
      const date = addDays(this.today, -Math.floor(r() * span));
      const n = 1 + Math.floor(r() * 4);
      const lines: LineInput[] = [];
      for (let k = 0; k < n; k++) {
        const p = pick(goods);
        if (lines.some((l) => l.product_uid === p.uid)) continue;
        lines.push({ product_uid: p.uid, description: p.name, qty_milli: (1 + Math.floor(r() * (p.unit === "m" ? 30 : 4))) * 1000, unit_price_minor: p.price_minor, discount_ppm: r() < 0.15 ? 50_000 : 0, taxable: true });
      }
      const cust = r() < 0.2 ? null : pick(this.customers);
      const credit = cust !== null && r() < 0.35;
      const s = this.makeSale("VEN", cust?.uid ?? null, date, lines, null);
      s.commercial_state = "efectuada";
      s.cost_minor = this.costOf(s.lines);
      s.payment_method = credit ? "Crédito 30 días" : pick(PAYMENT_METHODS);
      s.due_date = credit ? addDays(date, 30) : null;
      s.documentation_state = r() < 0.12 ? "pendiente" : "documentada";
      if (s.documentation_state === "documentada") {
        s.external_ref = { doc_kind: cust?.rut && cust.rut.startsWith("7") ? "Factura" : "Boleta", external_number: String(4000 + i), issue_date: date, observation: null, marked_at: `${date}T18:00:00Z` };
      }
      if (!credit) s.payments.push({ number: this.next("PAG"), date, amount_minor: s.totals.total_minor, method: s.payment_method });
      else if (r() < 0.4) s.payments.push({ number: this.next("PAG"), date: addDays(date, 10) < this.today ? addDays(date, 10) : this.today, amount_minor: Math.round(s.totals.total_minor / 2), method: "Transferencia" });
      s.timeline.push({ at: `${date}T12:00:00Z`, text: "Venta efectuada" });
      this.autoClose(s);
      this.sales.push(s);
    }
    this.sales.sort((a, b) => a.issue_date.localeCompare(b.issue_date));
    // Renumerar en orden cronológico para que los folios internos sean correlativos.
    this.seq = {};
    for (const s of this.sales) { s.number = this.next(s.doc_type); for (const p of s.payments) p.number = this.next("PAG"); }

    // Un caso armado para la prueba de usabilidad: cotización aceptada lista para convertir.
    const constructora = this.customers[0]!;
    const q = this.makeQuote(constructora.uid, null, addDays(this.today, -3), [
      { product_uid: this.products[0]!.uid, description: this.products[0]!.name, qty_milli: 3000, unit_price_minor: this.products[0]!.price_minor, discount_ppm: 50_000, taxable: true },
      { product_uid: this.products[10]!.uid, description: this.products[10]!.name, qty_milli: 40_000, unit_price_minor: this.products[10]!.price_minor, discount_ppm: 0, taxable: true },
    ]);
    q.status = "aceptada";
    this.quotes.push(q);
    const q2 = this.makeQuote(this.customers[2]!.uid, null, addDays(this.today, -8), [
      { product_uid: this.products[13]!.uid, description: this.products[13]!.name, qty_milli: 12_000, unit_price_minor: this.products[13]!.price_minor, discount_ppm: 0, taxable: true },
      { product_uid: this.products[15]!.uid, description: this.products[15]!.name, qty_milli: 10_000, unit_price_minor: this.products[15]!.price_minor, discount_ppm: 0, taxable: true },
    ]);
    q2.status = "enviada";
    this.quotes.push(q2);

    // Proveedores, órdenes de compra y un documento de compra por pagar.
    SUPPLIER_NAMES.forEach((name, i) => {
      const body = 76_100_000 + Math.floor(r() * 899_999);
      this.suppliers.push({ id: i + 1, uid: uid("prv"), rut: `${body}-${rutDv(body)}`, name, email: null, phone: null, payment_terms_days: i % 2 === 0 ? 30 : 0, created_at: "2026-01-05T12:00:00Z" });
    });
    const supplierLines = (idx: number[]): PoLine[] => idx.map((i, n) => {
      const p = this.products[i]!;
      const qty = (10 + Math.floor(r() * 20)) * 1000;
      const cost = Math.round(p.cost_e4 / 10_000);
      return { line_no: n + 1, product_uid: p.uid, description: p.name, qty_milli: qty, received_milli: 0, unit_cost_minor: cost, taxable: true, net_minor: Math.round((qty * cost) / 1000) };
    });
    const poDefs: [number, number[], number, PoStatus][] = [[0, [10, 11, 18, 19], -6, "emitida"], [2, [13, 14, 17], -2, "emitida"], [4, [23, 24, 25], -20, "recibida"]];
    for (const [si, idx, days, status] of poDefs) {
      const lines = supplierLines(idx);
      if (status === "recibida") lines.forEach((l) => (l.received_milli = l.qty_milli));
      const date = addDays(this.today, days);
      const po: PoRec = { uid: uid("oc"), number: this.next("OC"), supplier_uid: this.suppliers[si]!.uid, issue_date: date, expected_date: addDays(date, 7), status, lines, totals: this.buyTotals(lines), notes: null, void_reason: null, receipts: [], timeline: [{ at: `${date}T13:00:00Z`, text: "Emitida: pendiente de recepción" }] };
      if (status === "recibida") {
        po.receipts.push({ number: this.next("REC"), date: addDays(date, 6) });
        po.timeline.push({ at: `${addDays(date, 6)}T15:00:00Z`, text: "Recibida completa: stock y costo promedio actualizados" });
        this.purchases.push({ uid: uid("com"), number: this.next("COM"), supplier_uid: po.supplier_uid, doc_kind: "Factura", doc_number: "4471", issue_date: addDays(date, 6), due_date: addDays(this.today, 9), status: "registrada", lines: lines.map(({ received_milli: _r, ...l }) => l), totals: po.totals, order_uid: po.uid, payments: [], received_stock: false, notes: null, void_reason: null, timeline: [{ at: `${addDays(date, 6)}T16:00:00Z`, text: "Registrado Factura Nº 4471" }] });
      }
      this.pos.push(po);
    }
    // Usuarios de ejemplo: el dueño opera sin contraseña (modo de un solo usuario).
    const mk = (username: string, display_name: string, roles: string[], i: number) => ({
      id: i, uid: `usr-${username}`, username, display_name, has_password: false, is_active: true, last_login_at: null,
      created_at: "2026-01-02T12:00:00Z", roles, password: null as string | null,
    });
    this.users = [mk("dueno", "Dueño", ["dueno"], 1), mk("maria.lopez", "María López", ["ventas"], 2), mk("contador", "Estudio contable (externo)", ["contador"], 3)];
    this.users[2]!.is_active = false;
    this.current = "usr-dueno";
    // Historia de auditoría coherente con los datos sembrados.
    this.auditRows = [];
    this.log("empresa.crear", "empresa", "demo-company");
    for (const s of this.sales) this.log("venta.efectuar", "venta", s.number);
    for (const q of this.quotes) this.log("cotizacion.crear", "cotizacion", q.number);
    this.rateRows = [
      { currency_code: "USD", rate_date: addDays(this.today, -1), rate_e6: 951_340_000, note: "Tasa de referencia anotada a mano", created_at: now() },
      { currency_code: "USD", rate_date: addDays(this.today, -8), rate_e6: 946_120_000, note: null, created_at: now() },
      { currency_code: "EUR", rate_date: addDays(this.today, -1), rate_e6: 1_032_800_000, note: null, created_at: now() },
    ];
    const pdf = "data:application/pdf;base64,JVBERi0xLjQKJURFTU8K";
    const addFile = (file_name: string, mime: string, description: string, links: string[], days: number) =>
      this.files.push({ id: this.files.length + 1, uid: uid("doc"), sha256: "", file_name, mime_type: mime, size_bytes: 48_000 + this.files.length * 9_100, description, created_by: "Dueño", created_at: `${addDays(this.today, -days)}T15:00:00Z`, links, dataUrl: pdf, archived: false });
    addFile("contrato-arriendo-local.pdf", "application/pdf", "Contrato de arriendo del local (vence en marzo)", [], 40);
    addFile("factura-proveedor-OC-000003.pdf", "application/pdf", "Factura del proveedor eléctrico", ["orden_compra:3"], 18);
    addFile("orden-compra-constructora-sur.pdf", "application/pdf", "Orden de compra enviada por el cliente", [`cliente:${this.customers[0]!.uid}`], 4);
  }

  private costOf(lines: Line[]): number {
    return lines.reduce((sum, l) => {
      const p = this.products.find((x) => x.uid === l.product_uid);
      return sum + (p ? Math.round((p.cost_e4 / 10_000) * (l.qty_milli / 1000)) : 0);
    }, 0);
  }

  private makeQuote(customer_uid: string | null, prospect: string | null, date: string, input: LineInput[]): QuoteRec {
    const lines = computeLines(input);
    return { uid: uid("cot"), number: this.next("COT"), customer_uid, prospect_name: prospect, issue_date: date, valid_until: addDays(date, 15), status: "borrador", lines, totals: computeTotals(input, this.taxPpm()), notes: null, sale_uid: null };
  }

  private makeSale(doc: SaleDocType, customer_uid: string | null, date: string, input: LineInput[], quote_uid: string | null): SaleRec {
    const lines = computeLines(input);
    return {
      uid: uid("ven"), doc_type: doc, number: this.next(doc), customer_uid, issue_date: date, due_date: null, commercial_state: "borrador",
      documentation_state: "no_aplica", lines, totals: computeTotals(input, this.taxPpm()), cost_minor: 0, payment_method: null, notes: null,
      quote_uid, payments: [], external_ref: null, void_reason: null, timeline: [{ at: `${date}T12:00:00Z`, text: "Creada como borrador" }], terms: null,
    };
  }

  private paid(s: SaleRec): number {
    if (s.commercial_state === "anulada") return 0;
    if (s.historical && !s.receivable) return s.totals.total_minor;
    return s.payments.reduce((a, p) => a + p.amount_minor, 0) + (this.creditApplied[s.uid] ?? 0);
  }
  /** Notas de crédito registradas y lo que cada una rebajó de la deuda de su venta. */
  private creditList: CreditNoteView[] = [];
  private creditApplied: Record<string, number> = {};
  /** Notas que «existen en el SII» sin registrar: las deja una prueba. */
  demoCreditNotes: CreditNoteCandidate[] = [];
  private payState(s: SaleRec): SaleSummary["payment_state"] {
    const p = this.paid(s);
    return p <= 0 ? "sin_pago" : p < s.totals.total_minor ? "abonada" : "pagada";
  }
  private autoClose(s: SaleRec): void {
    if (s.commercial_state === "efectuada" && this.payState(s) === "pagada" && s.documentation_state !== "pendiente") {
      s.commercial_state = "cerrada";
      s.timeline.push({ at: now(), text: "Cerrada automáticamente: pagada y sin documentación pendiente" });
    }
  }
  private customerName(uidv: string | null, prospect?: string | null): string {
    if (!uidv) return prospect ?? "Cliente ocasional";
    return this.customers.find((c) => c.uid === uidv)?.name ?? "Cliente";
  }
  /** Venta Full: la despacha y la documenta Mercado Libre. */
  private mlFull(saleUid: string): boolean {
    return this.ships.some((e) => e.sale_uid === saleUid && !e.voided_at && /^mercado libre full/i.test(e.carrier ?? ""));
  }
  private summary(s: SaleRec): SaleSummary {
    return {
      uid: s.uid, doc_type: s.doc_type, number: s.number, customer_name: this.customerName(s.customer_uid), issue_date: s.issue_date,
      due_date: s.due_date, commercial_state: s.commercial_state, payment_state: this.payState(s), documentation_state: s.documentation_state,
      total_minor: s.totals.total_minor, paid_minor: this.paid(s), historical: !!s.historical, ...(s.terms?.document === "guia" ? { guide: true } : {}),
      ...(this.mlFull(s.uid) ? { ml_full: true } : {}),
      ...(this.creditList.some((n) => n.sale_uid === s.uid) ? { credit_notes: this.creditList.filter((n) => n.sale_uid === s.uid).map((n) => n.folio).sort((a, b) => a - b).join(", ") } : {}),
    };
  }
  private detail(s: SaleRec): SaleDetail {
    const q = s.quote_uid ? this.quotes.find((x) => x.uid === s.quote_uid) : undefined;
    const chain: DocLink[] = [];
    if (q) chain.push({ number: q.number, kind: "COT", uid: q.uid, label: "Cotización" });
    chain.push({ number: s.number, kind: s.doc_type, uid: s.uid, label: s.doc_type === "FV" ? "Factura interna" : "Venta" });
    for (const p of s.payments) chain.push({ number: p.number, kind: "PAG", uid: null, label: `Pago · ${p.method}` });
    if (s.external_ref) chain.push({ number: [s.external_ref.doc_kind, s.external_ref.external_number && `Nº ${s.external_ref.external_number}`].filter(Boolean).join(" ") || "Documentada", kind: "REF", uid: null, label: "Referencia externa" });
    return {
      ...this.summary(s), customer_uid: s.customer_uid, lines: s.lines, totals: s.totals, cost_minor: s.cost_minor, payment_method: s.payment_method,
      notes: s.notes, quote_uid: s.quote_uid, quote_number: q?.number ?? null, payments: s.payments.map((p) => { const a = this.payAcc[p.number]; return a ? { ...p, account: this.accName(a), account_uid: a } : p; }), former_payments: this.formerPayments(s), external_ref: s.external_ref,
      void_reason: s.void_reason, chain, timeline: s.timeline, terms: s.terms, dispatch: this.allocate().filter((d) => d.sale_uid === s.uid),
    };
  }
  /* ───────── Dinero de una venta anulada (D-SALDO-01) ───────── */
  private balanceList: CustomerBalance[] = [];
  private formerPayments(s: SaleRec): FormerPayment[] {
    const acc = (p: Payment) => this.accName(this.payAcc[p.number] ?? this.accountFor(null, p.method));
    return [
      ...(s.former ?? []).map((p): FormerPayment => ({ number: p.number, date: p.date, amount_minor: p.amount_minor, method: p.method, account: acc(p), state: "anulado", text: `anulado: Venta anulada: ${s.void_reason ?? ""}`, open_minor: p.amount_minor })),
      ...this.balanceList.filter((b) => b.sale_uid === s.uid).map((b): FormerPayment => ({
        number: b.payment_number, date: b.payment_date, amount_minor: b.amount_minor, method: b.method, account: b.account, state: b.left_minor === 0 ? "usado" : b.intent === "devolver" ? "por_devolver" : "a_favor",
        text: [...(b.left_minor > 0 ? [`quedan ${formatCLP(b.left_minor)} ${b.intent === "devolver" ? "por devolver al cliente" : "a favor del cliente"}`] : []),
          ...b.moves.map((m) => m.kind === "aplicado" ? `${formatCLP(m.amount_minor)} pagaron ${m.sale_number}` : m.kind === "devuelto" ? `${formatCLP(m.amount_minor)} devueltos el ${m.date} (${m.refund_number})` : `${formatCLP(m.amount_minor)} volvieron al saldo`)].join("; "),
        open_minor: b.left_minor,
      })),
    ];
  }
  private dueOf(s: SaleRec): number {
    const due = s.totals.total_minor - this.paid(s);
    if (s.commercial_state !== "efectuada" || due <= 0) throw new AppError("validacion", `${s.number} no tiene deuda que pagar: el saldo se aplica a una venta confirmada y por cobrar.`);
    return due;
  }
  private spendBalance(b: CustomerBalance, dest: SaleRec, amount: number): number {
    const take = Math.min(amount, b.left_minor, this.dueOf(dest));
    b.used_minor += take; b.left_minor -= take;
    b.moves.push({ date: this.today, kind: "aplicado", amount_minor: take, sale_uid: dest.uid, sale_number: dest.number, refund_number: null, note: `Venía de ${b.sale_number}` });
    dest.payments.push({ number: b.payment_number, date: b.payment_date, amount_minor: take, method: b.method, from_sale: b.sale_number });
    dest.timeline.push({ at: now(), text: `${formatCLP(take)} de ${b.payment_number} (cobro de ${b.sale_number}) pagan esta venta` });
    this.autoClose(dest);
    return take;
  }
  /** Lo cobrado de una venta deja de pagarla: según lo que diga la persona, se anula o queda como saldo. */
  private settleMoney(s: SaleRec, pays: Payment[], open: CustomerBalance[], money: VoidMoney, reason: string): string[] {
    const total = pays.reduce((a, p) => a + p.amount_minor, 0) + open.reduce((a, b) => a + b.left_minor, 0);
    const names = [...pays.map((p) => p.number), ...open.map((b) => b.payment_number)].join(", ");
    if (money.fate === "anular") {
      const bank = pays.find((p) => this.bankLines.some((l) => l.payment === p.number));
      if (bank) throw new AppError("validacion", `${bank.number} está conciliado con un movimiento del banco: ese dinero llegó. Elige si se devuelve, queda a favor del cliente o paga otra venta.`);
      if (pays.some((p) => p.from_sale) || open.some((b) => b.used_minor > 0)) throw new AppError("validacion", "Ese cobro también es de otra venta: elige si se devuelve, queda a favor del cliente o paga otra venta.");
      s.former = [...(s.former ?? []), ...pays, ...open.map((b) => ({ number: b.payment_number, date: b.payment_date, amount_minor: b.amount_minor, method: b.method }))];
      this.balanceList = this.balanceList.filter((b) => !open.includes(b));
      return [`Cobros anulados (${names}, ${formatCLP(total)}): ese dinero no se recibió`];
    }
    const dest = money.fate === "otra_venta" ? this.findSale(money.to_sale_uid ?? "") : null;
    if (dest?.uid === s.uid) throw new AppError("validacion", "Elige una venta distinta de la que se anula.");
    if (dest) this.dueOf(dest);
    const intent = money.fate === "devolver" ? "devolver" as const : "a_favor" as const;
    const list = [...open];
    for (const p of pays) {
      const from = p.from_sale ? this.balanceList.find((b) => b.payment_number === p.number) : undefined;
      if (from) {
        from.used_minor -= p.amount_minor; from.left_minor += p.amount_minor;
        from.moves.push({ date: this.today, kind: "repuesto", amount_minor: p.amount_minor, sale_uid: s.uid, sale_number: s.number, refund_number: null, note: reason });
        list.push(from);
      } else {
        const acc = this.payAcc[p.number] ?? this.accountFor(null, p.method);
        const b: CustomerBalance = { uid: uid("saldo"), payment_number: p.number, payment_date: p.date, method: p.method, account: this.accName(acc), account_uid: acc, sale_uid: s.uid, sale_number: s.number, customer_uid: s.customer_uid, customer_name: this.customerName(s.customer_uid), amount_minor: p.amount_minor, used_minor: 0, left_minor: p.amount_minor, intent, reason: `Venta anulada: ${reason}`, created_at: now(), moves: [] };
        this.balanceList.push(b); list.push(b);
      }
    }
    for (const b of list) b.intent = intent;
    if (!dest) return [intent === "devolver" ? `${formatCLP(total)} por devolver al cliente (${names})` : `${formatCLP(total)} quedan a favor del cliente (${names})`];
    let used = 0;
    for (const b of list) if (dest.commercial_state === "efectuada" && dest.totals.total_minor > this.paid(dest) && b.left_minor > 0) used += this.spendBalance(b, dest, b.left_minor);
    return [`${formatCLP(used)} pasaron a pagar ${dest.number} (${names})`, ...(used < total ? [`${formatCLP(total - used)} quedan a favor del cliente`] : [])];
  }
  async settleVoidMoney(saleUid: string, money: VoidMoney): Promise<SaleDetail> {
    this.require("ventas.anular");
    const s = this.findSale(saleUid);
    if (s.commercial_state !== "anulada") throw new AppError("validacion", `${s.number} no está anulada: el destino del dinero se decide al anularla.`);
    const open = this.balanceList.filter((b) => b.sale_uid === s.uid && b.left_minor > 0), back = money.fate === "anular" ? [] : s.former ?? [];
    if (!open.length && !back.length) throw new AppError("validacion", `${s.number} no tiene dinero por decidir.`);
    // El mismo pedido de la tienda ya está registrado de nuevo y pagado: es el mismo dinero.
    const orders = (x: SaleRec) => (x.terms?.references ?? []).filter((r) => r.kind === "WEB" || r.kind === "ML").map((r) => `${r.kind} ${r.folio.trim()}`);
    const again = back.length ? this.sales.find((x) => x.uid !== s.uid && (x.commercial_state === "efectuada" || x.commercial_state === "cerrada") && this.payState(x) === "pagada" && orders(x).some((o) => orders(s).includes(o))) : undefined;
    if (again) throw new AppError("validacion", `Ese dinero ya está anotado en ${again.number}, que es el mismo pedido y está pagada: contarlo otra vez lo duplicaría.`);
    const texts = this.settleMoney(s, back, open, money, s.void_reason ?? "");
    if (money.fate !== "anular") s.former = [];
    for (const t of texts) s.timeline.push({ at: now(), text: t });
    this.log("venta.dinero_anulada", "venta", s.number);
    return wait(this.detail(s));
  }
  async customerBalances(customerUid?: string | null, all?: boolean): Promise<CustomerBalance[]> {
    this.require("ventas.ver");
    return wait(structuredClone(this.balanceList.filter((b) => (!customerUid || b.customer_uid === customerUid) && (all || b.left_minor > 0)).slice().reverse()));
  }
  private findBalance(u: string): CustomerBalance {
    const b = this.balanceList.find((x) => x.uid === u);
    if (!b) throw new AppError("no_encontrado", "No encontramos ese saldo.");
    if (b.left_minor <= 0) throw new AppError("validacion", "Ese saldo ya se usó completo.");
    return b;
  }
  async applyCustomerBalance(creditUid: string, saleUid: string, amountMinor?: number | null): Promise<SaleDetail> {
    this.require("cobros.registrar");
    const b = this.findBalance(creditUid), dest = this.findSale(saleUid);
    if (dest.uid === b.sale_uid) throw new AppError("validacion", `El saldo viene de ${b.sale_number}: elige otra venta.`);
    const max = Math.min(b.left_minor, this.dueOf(dest)), amount = amountMinor ?? max;
    if (!(amount > 0) || amount > max) throw new AppError("validacion", `El monto va de $1 a ${formatCLP(max)}.`);
    this.spendBalance(b, dest, amount);
    this.log("pago.reasignar", "venta", dest.number);
    return wait(this.detail(dest));
  }
  async refundCustomerBalance(creditUid: string, input: RefundInput): Promise<SaleDetail> {
    this.require("dinero.registrar");
    const b = this.findBalance(creditUid), amount = input.amount_minor ?? b.left_minor;
    if (!(amount > 0) || amount > b.left_minor) throw new AppError("validacion", `El monto va de $1 a ${formatCLP(b.left_minor)}, lo que queda del saldo.`);
    const number = this.next("EGR");
    this.payAcc[number] = this.accountFor(input.account_uid ?? null, input.method || "Transferencia");
    b.used_minor += amount; b.left_minor -= amount;
    b.moves.push({ date: input.date, kind: "devuelto", amount_minor: amount, sale_uid: null, sale_number: null, refund_number: number, note: input.reference ?? null });
    const s = this.findSale(b.sale_uid);
    s.timeline.push({ at: now(), text: `${formatCLP(amount)} devueltos al cliente (${number})` });
    this.log("pago.devolver", "venta", s.number);
    return wait(this.detail(s));
  }
  private quoteSummary(q: QuoteRec): QuoteSummary {
    return { uid: q.uid, number: q.number, customer_name: this.customerName(q.customer_uid, q.prospect_name), issue_date: q.issue_date, valid_until: q.valid_until, status: q.status, total_minor: q.totals.total_minor };
  }
  private quoteDetail(q: QuoteRec): QuoteDetail {
    const s = q.sale_uid ? this.sales.find((x) => x.uid === q.sale_uid) : undefined;
    return { ...this.quoteSummary(q), customer_uid: q.customer_uid, lines: q.lines, totals: q.totals, notes: q.notes, sale_uid: q.sale_uid, sale_number: s?.number ?? null };
  }
  private findSale(u: string): SaleRec {
    const s = this.sales.find((x) => x.uid === u);
    if (!s) throw new AppError("no_encontrado", "No encontramos esa venta.");
    return s;
  }
  private findQuote(u: string): QuoteRec {
    const q = this.quotes.find((x) => x.uid === u);
    if (!q) throw new AppError("no_encontrado", "No encontramos esa cotización.");
    return q;
  }
  private validateLines(lines: LineInput[]): void {
    if (lines.length === 0) throw new AppError("sin_lineas", "Agrega al menos un producto o servicio.");
    const bad = lines.findIndex((l) => !lineIsValid(l));
    if (bad >= 0) throw new AppError("linea_invalida", `Revisa la línea ${bad + 1}: necesita descripción, cantidad mayor que cero y precio.`);
  }

  /* ───────────── Núcleo ───────────── */

  async appInfo(): Promise<AppInfo> {
    return wait({ version: `${__APP_VERSION__}-demo`, data_dir: "(memoria del navegador)", backups_dir: "(no disponible en la demostración)", companies: this.allCompanies(), mode: "demo" as const });
  }
  /** En la demostración todas las empresas comparten los datos ficticios; solo cambian nombre y color. */
  private others: { uid: string; name: string; profile: BusinessProfile; created_at: string; accent: string | null }[] = [
    { uid: "demo-company-2", name: "Distribuidora del Sur (demo)", profile: "negocio", created_at: "2026-03-01T12:00:00Z", accent: "morado" },
  ];
  private allCompanies() {
    const cur = { ...this.company, accent: this.biz.accent };
    const all = [cur, ...this.others].sort((a, b) => a.created_at.localeCompare(b.created_at));
    return all.map(({ accent: _a, ...c }) => c);
  }
  async createCompany(name: string, profile: BusinessProfile): Promise<CreatedCompany> {
    const c = { uid: uid("emp"), name, profile, created_at: now(), accent: null };
    this.others.push(c);
    const { accent: _a, ...info } = c;
    return wait({ company: info, recovery_key: "DEMO-SIN-CLAVE-REAL" });
  }
  async openCompany(u: string): Promise<SessionInfo> {
    if (u !== this.company.uid) {
      const next = this.others.find((c) => c.uid === u);
      if (next) {
        this.others = this.others.filter((c) => c.uid !== u);
        this.others.push({ ...this.company, accent: this.biz.accent });
        this.company = { uid: next.uid, name: next.name, profile: next.profile, created_at: next.created_at };
        this.biz = { ...this.biz, name: next.name, profile: next.profile, accent: next.accent };
      }
    }
    return wait(this.session());
  }
  async launchCompany(): Promise<string | null> { return wait(null); }
  async openNewWindow(): Promise<void> {
    window.open(window.location.href.split("#")[0], "_blank", "noopener");
    return wait(undefined);
  }
  async windowAttention(): Promise<void> { return wait(undefined); }
  async setWindowTitle(title: string): Promise<void> { document.title = title; return wait(undefined); }
  async recoverKey(): Promise<void> { return wait(undefined); }
  async business(): Promise<BusinessSettings> { return wait(this.biz); }
  async updateBusiness(patch: Partial<BusinessSettings>): Promise<BusinessSettings> {
    this.require("config.editar");
    if (patch.name !== undefined && !patch.name.trim()) throw new AppError("nombre", "El nombre del negocio no puede quedar vacío.");
    this.biz = { ...this.biz, ...patch, logo: this.biz.logo };
    this.log("negocio.editar", "negocio", null);
    return wait(this.biz);
  }
  async setBusinessLogo(logo: string | null): Promise<BusinessSettings> {
    this.require("config.editar");
    if (logo !== null && !/^data:image\/(png|jpeg|webp);base64,/.test(logo)) throw new AppError("validacion", "El logo debe ser una imagen PNG, JPG o WebP.");
    if (logo !== null && logo.length > 560_000) throw new AppError("validacion", "El logo es demasiado grande (máximo 400 KB).");
    this.biz = { ...this.biz, logo };
    this.log(logo ? "negocio.logo" : "negocio.logo_quitar", "negocio", null);
    return wait(this.biz);
  }
  async ruleValue(code: string): Promise<{ value: number; source: string } | null> {
    const v = reglas.values.find((x) => x.code === code);
    return wait(v ? { value: v.value, source: `${reglas.code} · ${v.source}` } : null);
  }
  async verifyAudit(): Promise<ChainReport> { return wait({ entries: this.auditRows.length, ok: true, broken_at: null }, 300); }
  async auditLog(query: string, beforeId?: number): Promise<AuditRow[]> {
    this.require("auditoria.ver");
    const q = norm(query.trim());
    return wait(this.auditRows.filter((r) => (beforeId === undefined || r.id < beforeId) && (!q || norm(`${r.user_name} ${r.action} ${r.entity} ${r.entity_id ?? ""}`).includes(q))).slice(0, 100));
  }
  async security(): Promise<SecuritySettings> { return wait({ lock_minutes: this.lockMinutes }); }
  async updateSecurity(s: SecuritySettings): Promise<SecuritySettings> {
    this.require("usuarios.gestionar");
    if (s.lock_minutes < 0 || s.lock_minutes > 480) throw new AppError("validacion", "El bloqueo por inactividad puede ser de hasta 480 minutos.");
    this.lockMinutes = s.lock_minutes;
    this.log("seguridad.editar", "negocio", null);
    return wait({ lock_minutes: this.lockMinutes });
  }

  /* ───────────── Sesión y usuarios ───────────── */

  private session(): SessionInfo {
    const u = this.users.find((x) => x.uid === this.current) ?? null;
    return {
      company: { ...this.company, name: this.biz.name, profile: this.biz.profile }, cipher_version: "demostración (sin cifrado)",
      customers: this.customers.length, audit: { entries: this.auditRows.length, ok: true, broken_at: null },
      login_required: u === null,
      user: u && { uid: u.uid, username: u.username, display_name: u.display_name, roles: u.roles, permissions: [...this.perms(u)] },
      login_users: this.users.filter((x) => x.is_active && x.password).map((x) => [x.username, x.display_name] as [string, string]),
      lock_minutes: u ? this.lockMinutes : 0,
    };
  }
  private anyPassword(): boolean { return this.users.some((u) => u.is_active && u.password); }
  private ensureOwnerCanLogIn(): void {
    if (this.anyPassword() && !this.users.some((u) => u.is_active && u.password && u.roles.some((r) => r === "dueno" || r === "admin"))) {
      throw new AppError("validacion", "Primero asigna una contraseña a un usuario Dueño o Administrador: al activar contraseñas, NÚCLEO pedirá iniciar sesión.");
    }
  }
  private publicUser(u: UserRow & { password: string | null }): UserRow {
    const { password, ...rest } = u;
    return { ...rest, has_password: !!password };
  }
  async sessionInfo(): Promise<SessionInfo> { return wait(this.session()); }
  async login(username: string, password: string): Promise<SessionInfo> {
    const u = this.users.find((x) => x.username === username.trim().toLowerCase() && x.is_active);
    if (!u || !u.password || u.password !== password) throw new AppError("credenciales", "Usuario o contraseña incorrectos.");
    this.current = u.uid;
    u.last_login_at = now();
    this.log("sesion.iniciar", "usuario", u.uid);
    return wait(this.session());
  }
  async logout(): Promise<SessionInfo> {
    this.log("sesion.cerrar", "usuario", this.current);
    this.current = this.anyPassword() ? null : (this.users.find((u) => u.is_active && u.roles.includes("dueno"))?.uid ?? null);
    return wait(this.session());
  }
  async listUsers(): Promise<UserRow[]> { this.require("usuarios.gestionar"); return wait(this.users.map((u) => this.publicUser(u))); }
  async roles(): Promise<{ roles: RoleRow[]; permissions: PermissionRow[] }> {
    this.require("usuarios.gestionar");
    return wait({ roles: this.roleList, permissions: DEMO_PERMISSIONS });
  }
  async createUser(input: NewUser): Promise<UserRow> {
    this.require("usuarios.gestionar");
    const username = input.username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,60}$/.test(username)) throw new AppError("validacion", "El usuario debe tener entre 2 y 60 caracteres: letras sin tilde, números, punto o guion.");
    if (!input.display_name.trim()) throw new AppError("validacion", "El nombre es obligatorio.");
    if (input.roles.length === 0) throw new AppError("validacion", "Asigna al menos un rol al usuario.");
    if (this.users.some((u) => u.username === username)) throw new AppError("duplicado", "Ya existe un registro con el mismo nombre de usuario.");
    if (input.password && input.password.length < 8) throw new AppError("validacion", "La contraseña debe tener al menos 8 caracteres.");
    const u = { id: this.users.length + 1, uid: uid("usr"), username, display_name: input.display_name.trim(), has_password: !!input.password, is_active: true, last_login_at: null, created_at: now(), roles: input.roles, password: input.password || null };
    this.users.push(u);
    try { this.ensureOwnerCanLogIn(); } catch (e) { this.users.pop(); throw e; }
    this.log("usuario.crear", "usuario", u.uid);
    return wait(this.publicUser(u));
  }
  async updateUser(uidv: string, patch: UserPatch): Promise<UserRow> {
    this.require("usuarios.gestionar");
    const u = this.users.find((x) => x.uid === uidv);
    if (!u) throw new AppError("no_encontrado", "No encontramos ese usuario.");
    if (patch.roles.length === 0) throw new AppError("validacion", "Asigna al menos un rol al usuario.");
    const before = structuredClone(u);
    Object.assign(u, { display_name: patch.display_name.trim(), is_active: patch.is_active, roles: patch.roles });
    const owners = this.users.filter((x) => x.is_active && x.roles.some((r) => r === "dueno" || r === "admin")).length;
    try {
      if (owners === 0) throw new AppError("validacion", "Debe quedar al menos un usuario activo con rol Dueño o Administrador.");
      this.ensureOwnerCanLogIn();
    } catch (e) { Object.assign(u, before); throw e; }
    this.log("usuario.editar", "usuario", u.uid);
    return wait(this.publicUser(u));
  }
  async setPassword(uidv: string, password: string | null): Promise<void> {
    if (this.current !== uidv) this.require("usuarios.gestionar");
    const u = this.users.find((x) => x.uid === uidv);
    if (!u) throw new AppError("no_encontrado", "No encontramos ese usuario.");
    if (password && password.length < 8) throw new AppError("validacion", "La contraseña debe tener al menos 8 caracteres.");
    const before = u.password;
    u.password = password || null;
    try { this.ensureOwnerCanLogIn(); } catch (e) { u.password = before; throw e; }
    this.log(password ? "usuario.contrasena" : "usuario.quitar_contrasena", "usuario", u.uid);
    return wait(undefined);
  }
  async updateRolePermissions(role: string, permissions: string[]): Promise<RoleRow> {
    this.require("usuarios.gestionar");
    if (role === "dueno" || role === "admin") throw new AppError("validacion", "Los roles Dueño y Administrador siempre tienen todos los permisos.");
    const r = this.roleList.find((x) => x.code === role);
    if (!r) throw new AppError("no_encontrado", "No encontramos ese rol.");
    r.permissions = [...permissions].sort();
    this.log("rol.permisos", "rol", role);
    return wait(r);
  }

  /* ───────────── Numeración y monedas ───────────── */

  async sequences(): Promise<SequenceRow[]> {
    return wait(Object.entries(this.seqCfg).map(([doc_type, c]) => ({ doc_type, name: c.name, prefix: c.prefix, width: c.width, next_number: (this.seq[doc_type] ?? 0) + 1, last_used: this.seq[doc_type] ?? 0 })));
  }
  async updateSequence(docType: string, prefix: string, nextNumber: number, width: number): Promise<SequenceRow> {
    this.require("config.editar");
    const c = this.seqCfg[docType];
    if (!c) throw new AppError("no_encontrado", "Tipo de documento desconocido.");
    const p = prefix.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,6}$/.test(p)) throw new AppError("validacion", "El prefijo debe tener de 1 a 6 letras o números, sin tildes.");
    if (width < 3 || width > 12) throw new AppError("validacion", "El largo del número debe estar entre 3 y 12 dígitos.");
    const used = this.seq[docType] ?? 0;
    if (nextNumber <= used) throw new AppError("validacion", `El siguiente número debe ser mayor que ${used}, el último ya usado.`);
    if (nextNumber >= 10 ** width) throw new AppError("validacion", "El siguiente número no cabe en el largo elegido.");
    Object.assign(c, { prefix: p, width });
    this.seq[docType] = nextNumber - 1;
    this.log("numeracion.editar", "numeracion", docType);
    return wait({ doc_type: docType, name: c.name, prefix: p, width, next_number: nextNumber, last_used: used });
  }
  async currencies(): Promise<CurrencyRow[]> {
    const base: [string, string, number, string][] = [["CLP", "Peso chileno", 0, "$"], ["USD", "Dólar estadounidense", 2, "US$"], ["EUR", "Euro", 2, "€"], ["CNY", "Yuan chino", 2, "CN¥"]];
    return wait(base.map(([code, name, decimals, symbol]) => {
      const last = this.rateRows.filter((r) => r.currency_code === code).sort((a, b) => b.rate_date.localeCompare(a.rate_date))[0];
      return { code, name, decimals, symbol, last_rate_e6: last?.rate_e6 ?? null, last_rate_date: last?.rate_date ?? null };
    }));
  }
  async rates(currency: string): Promise<RateRow[]> {
    return wait(this.rateRows.filter((r) => r.currency_code === currency).sort((a, b) => b.rate_date.localeCompare(a.rate_date)));
  }
  async setRate(currency: string, date: string, rateE6: number, note?: string): Promise<void> {
    this.require("config.editar");
    if (currency === "CLP") throw new AppError("validacion", "El peso chileno es la moneda base: no lleva tipo de cambio.");
    if (!(rateE6 > 0)) throw new AppError("validacion", "El tipo de cambio debe ser mayor que cero.");
    this.rateRows = this.rateRows.filter((r) => !(r.currency_code === currency && r.rate_date === date));
    this.rateRows.push({ currency_code: currency, rate_date: date, rate_e6: rateE6, note: note ?? null, created_at: now() });
    this.log("moneda.tasa", "moneda", currency);
    return wait(undefined);
  }

  /* ───────────── Documentos adjuntos ───────────── */

  private linkKey(link: EntityRef): string { return `${link.entity}:${link.uid}`; }
  async addAttachment(source: FileSource, description: string | null, link: EntityRef | null): Promise<AttachmentRow> {
    this.require("documentos.subir");
    if (!("file" in source)) throw new AppError("archivo", "Elige un archivo.");
    const f = source.file;
    if (f.size > 50 * 1024 * 1024) throw new AppError("documento", "El archivo supera el máximo de 50 MB.");
    const dataUrl = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(fr.error); fr.readAsDataURL(f); });
    const sha256 = await sha256Hex(f);
    const row = { id: this.files.length + 1, uid: uid("doc"), sha256, file_name: f.name, mime_type: f.type || "application/octet-stream", size_bytes: f.size, description: description?.trim() || null, created_by: this.me().display_name, created_at: now(), links: link ? [this.linkKey(link)] : [], dataUrl, archived: false };
    this.files.push(row);
    this.log("documento.adjuntar", "documento", row.uid);
    const { dataUrl: _d, archived: _a, ...pub } = row;
    return wait(pub);
  }
  async listAttachments(query: string, link: EntityRef | null): Promise<AttachmentRow[]> {
    this.require("documentos.ver");
    const q = norm(query.trim());
    return wait(this.files
      .filter((f) => !f.archived && (!link || f.links.includes(this.linkKey(link))) && (!q || norm(`${f.file_name} ${f.description ?? ""}`).includes(q)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ dataUrl: _d, archived: _a, ...pub }) => pub));
  }
  async exportAttachment(row: AttachmentRow): Promise<boolean> {
    this.require("documentos.ver");
    const f = this.files.find((x) => x.uid === row.uid);
    if (!f) throw new AppError("no_encontrado", "No encontramos ese documento.");
    const a = document.createElement("a");
    a.href = f.dataUrl;
    a.download = f.file_name;
    a.click();
    this.log("documento.exportar", "documento", f.uid);
    return true;
  }
  async attachmentPreview(uidv: string): Promise<string | null> {
    const f = this.files.find((x) => x.uid === uidv);
    return wait(f && f.mime_type.startsWith("image/") ? f.dataUrl : null);
  }
  async archiveAttachment(uidv: string, reason: string): Promise<void> {
    this.require("documentos.quitar");
    if (!reason.trim()) throw new AppError("validacion", "Escribe por qué quitas el documento: queda en la auditoría.");
    const f = this.files.find((x) => x.uid === uidv && !x.archived);
    if (!f) throw new AppError("no_encontrado", "No encontramos ese documento.");
    f.archived = true;
    this.log("documento.quitar", "documento", f.uid, reason.trim());
    return wait(undefined);
  }
  async createBackup(): Promise<BackupDone> {
    throw new AppError("demo", "En la demostración no se crean respaldos. En el programa instalado quedan cifrados en tu computador.");
  }
  async restoreBackup(): Promise<{ name: string }> {
    throw new AppError("demo", "En la demostración no se restauran respaldos.");
  }

  async globalSearch(query: string): Promise<SearchHit[]> {
    const q = norm(query.trim());
    if (!q) return wait([]);
    const hits: SearchHit[] = [];
    for (const c of this.customers) if (norm(`${c.name} ${c.rut ?? ""} ${c.email ?? ""}`).includes(q)) hits.push({ kind: "cliente", uid: c.uid, title: c.name, subtitle: c.rut ? `RUT ${c.rut}` : "Cliente" });
    for (const p of this.products) if (norm(`${p.name} ${p.sku}`).includes(q)) hits.push({ kind: "producto", uid: p.uid, title: p.name, subtitle: `${p.sku} · stock ${p.on_hand_milli / 1000} ${p.unit}` });
    for (const s of this.sales) if (norm(`${s.number} ${this.customerName(s.customer_uid)}`).includes(q)) hits.push({ kind: "venta", uid: s.uid, title: `${s.number} · ${this.customerName(s.customer_uid)}`, subtitle: s.issue_date });
    for (const x of this.quotes) if (norm(`${x.number} ${this.customerName(x.customer_uid, x.prospect_name)}`).includes(q)) hits.push({ kind: "cotizacion", uid: x.uid, title: `${x.number} · ${this.customerName(x.customer_uid, x.prospect_name)}`, subtitle: x.issue_date });
    for (const o of this.pos) if (norm(`${o.number} ${this.supplierName(o.supplier_uid)}`).includes(q)) hits.push({ kind: "orden_compra", uid: o.uid, title: `${o.number} · ${this.supplierName(o.supplier_uid)}`, subtitle: o.issue_date });
    for (const v of this.suppliers) if (norm(`${v.name} ${v.rut ?? ""}`).includes(q)) hits.push({ kind: "proveedor", uid: v.uid, title: v.name, subtitle: v.rut ?? "Proveedor" });
    for (const f of this.files) if (!f.archived && norm(`${f.file_name} ${f.description ?? ""}`).includes(q)) hits.push({ kind: "documento", uid: f.uid, title: f.file_name, subtitle: f.description ?? "Documento adjunto" });
    return wait(hits.slice(0, 30), 30);
  }

  /* ───────────── Inicio ───────────── */

  async dashboard(): Promise<Dashboard> {
    const t = this.today;
    const ym = t.slice(0, 7);
    const prev = (() => { const d = new Date(`${t}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
    const live = this.liveSales();
    const sumBy = (pred: (s: SaleRec) => boolean, f: (s: SaleRec) => number) => live.filter(pred).reduce((a, s) => a + f(s), 0);
    const today = live.filter((s) => s.issue_date === t);
    const month = sumBy((s) => s.issue_date.startsWith(ym), (s) => s.totals.total_minor);
    const monthNet = sumBy((s) => s.issue_date.startsWith(ym), (s) => s.totals.net_minor + s.totals.exempt_minor);
    const monthCost = sumBy((s) => s.issue_date.startsWith(ym), (s) => s.cost_minor);
    const monthTax = sumBy((s) => s.issue_date.startsWith(ym), (s) => s.totals.tax_minor);
    const ms = `${ym}-01`;
    const gastosMes = this.gastos.filter((g) => g.status === "registrado" && g.date >= ms);
    // El pago del F29 y el capital de un crédito no son gasto (D-BANCO-05).
    const expenses = gastosMes.filter((g) => this.isCost(g.category_id)).reduce((x, g) => x + g.net, 0);
    const prevMonth = (this.history[prev] ?? 0) + sumBy((s) => s.issue_date.startsWith(prev), (s) => s.totals.total_minor);
    const { rec, pay } = this.dues();
    const receivable = rec.reduce((x, d) => x + d.pending_minor, 0);
    const overdue = rec.filter((d) => d.due_date < t).reduce((x, d) => x + d.pending_minor, 0);
    const payable = pay.reduce((x, d) => x + d.pending_minor, 0);
    const accRows = this.accountRows();
    const cash = accRows.filter((a) => !a.archived && !a.por_rendir).reduce((x, a) => x + a.balance_minor, 0);
    const porRendir = accRows.filter((a) => !a.archived && a.por_rendir && a.balance_minor !== 0).map((a) => ({ uid: a.uid, name: a.name, balance_minor: a.balance_minor }));
    const purchaseCredit = this.purchases.filter((c) => c.status === "registrada" && c.issue_date >= ms).reduce((a, c) => a + c.totals.tax_minor, 0)
      + gastosMes.reduce((x, g) => x + g.tax, 0);
    const series: Dashboard["series"] = [];
    for (let m = 11; m >= 0; m--) {
      const d = new Date(`${t}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() - m);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const hist = this.history[key] ?? 0;
      series.push({
        month: key, sales_minor: hist + sumBy((s) => s.issue_date.startsWith(key), (s) => s.totals.total_minor),
        margin_minor: Math.round(((hist * 1_000_000) / (1_000_000 + (this.taxPpm() ?? 0))) * 0.34) + sumBy((s) => s.issue_date.startsWith(key), (s) => s.totals.net_minor + s.totals.exempt_minor - s.cost_minor),
      });
    }
    const day = Number(t.slice(8, 10));
    const prevSame = `${prev}-${String(day).padStart(2, "0")}`;
    const prevDays = new Date(Number(prev.slice(0, 4)), Number(prev.slice(5, 7)), 0).getDate();
    const prevSameMinor = Math.round((this.history[prev] ?? 0) * Math.min(day, prevDays) / prevDays) + sumBy((s) => s.issue_date.startsWith(prev) && s.issue_date <= prevSame, (s) => s.totals.total_minor);
    const upcoming: Dashboard["upcoming_payments"] = [...rec, ...pay].filter((d) => d.due_date >= t).sort((x, y) => x.due_date.localeCompare(y.due_date))
      .map((d) => ({ label: `${d.document} · ${d.party}`, date: d.due_date, amount_minor: d.pending_minor, kind: d.kind }));
    return wait({
      today_sales_minor: today.reduce((a, s) => a + s.totals.total_minor, 0), today_sales_count: today.length,
      month_sales_minor: month, month_prev_sales_minor: prevMonth, month_expenses_minor: expenses,
      month_profit_minor: monthNet - monthCost - expenses, receivable_minor: receivable, receivable_overdue_minor: overdue,
      payable_minor: payable, cash_minor: cash, por_rendir: porRendir,
      tax_estimate_minor: this.biz.tax_enabled ? Math.max(0, monthTax - purchaseCredit) : null,
      low_stock: this.products.filter((p) => p.kind === "producto" && p.on_hand_milli <= p.min_milli).map((p) => ({ uid: p.uid, name: p.name, on_hand_milli: p.on_hand_milli, min_milli: p.min_milli })),
      pending_documentation: live.filter((s) => s.documentation_state === "pendiente" && !this.mlFull(s.uid)).length,
      upcoming_payments: upcoming.slice(0, 6), series,
      today_profit_minor: today.reduce((a, s) => a + s.totals.net_minor + s.totals.exempt_minor - s.cost_minor, 0),
      today_customers: new Set(today.map((s) => s.customer_uid ?? s.uid)).size,
      month_net_minor: monthNet, month_margin_ppm: monthNet ? Math.round(((monthNet - monthCost) * 1_000_000) / monthNet) : null,
      month_purchases_minor: this.purchases.filter((c) => c.status === "registrada" && c.issue_date >= ms).reduce((a, c) => a + c.totals.net_minor + c.totals.exempt_minor, 0),
      month_prev_same_minor: prevSameMinor,
      alerts: this.demoAlerts(),
    }, 120);
  }

  /* ───────────── Alertas e inteligencia ───────────── */

  private alertCfg: AlertSettings = { disabled: [], idle_days: 90, due_soon_days: 7, price_rise_pct: 5, low_margin_pct: 10 };
  async alerts(): Promise<AlertItem[]> { return wait(this.demoAlerts()); }
  async alertSettings(): Promise<AlertSettings> { return wait({ ...this.alertCfg }); }
  async updateAlertSettings(x: AlertSettings): Promise<AlertSettings> {
    this.require("config.editar");
    if (x.idle_days < 15 || x.idle_days > 730) throw new AppError("valores", "Los días sin vender deben estar entre 15 y 730.");
    if (x.due_soon_days < 1 || x.due_soon_days > 60) throw new AppError("valores", "El aviso de pagos debe ser entre 1 y 60 días antes.");
    if (x.price_rise_pct < 1 || x.price_rise_pct > 100) throw new AppError("valores", "El alza de precio debe estar entre 1 % y 100 %.");
    if (x.low_margin_pct < 0 || x.low_margin_pct > 90) throw new AppError("valores", "El margen bajo debe estar entre 0 % y 90 %.");
    this.alertCfg = { ...x, disabled: [...new Set(x.disabled)].sort() };
    this.log("alertas.config", "negocio", "alertas");
    return wait({ ...this.alertCfg });
  }
  /** Lo que cuenta como venta: efectuada o cerrada y sin las guías de despacho (la guía se cuenta con su factura, D-GUIA-02). */
  private liveSales(): SaleRec[] { return this.sales.filter(isRevenue); }
  private lineCost(l: Line): number {
    const e4 = l.unit_cost_e4 ?? this.products.find((p) => p.uid === l.product_uid)?.cost_e4 ?? 0;
    return Math.round((l.qty_milli * e4) / 10_000_000);
  }
  private demoAlerts(): AlertItem[] {
    const c = this.alertCfg, t = this.today, on = (k: AlertItem["kind"]) => !c.disabled.includes(k);
    const out: AlertItem[] = [];
    const $ = (n: number) => formatCLP(n);
    const { rec, pay } = this.dues();
    const late = rec.filter((d) => d.due_date < t);
    const nc = this.demoCreditNotes.filter((n) => n.ready && !this.creditList.some((x) => x.folio === n.folio));
    const back = this.balanceList.filter((b) => b.left_minor > 0 && b.intent === "devolver");
    if (on("saldos_clientes") && back.length) out.push({ kind: "saldos_clientes", severity: "alta", title: back.length === 1 ? "Dinero por devolver a 1 cliente" : `Dinero por devolver a ${back.length} clientes`, detail: "Pagaron ventas que se anularon. Cuando lo devuelvas, anótalo para que salga de la cuenta.", count: back.length, amount_minor: back.reduce((a, b) => a + b.left_minor, 0), href: "/ventas?saldos=1", action: "Ver saldos de clientes", lines: [] });
    if (on("notas_credito") && nc.length) out.push({ kind: "notas_credito", severity: "media", title: nc.length === 1 ? "Una nota de crédito sin registrar" : `${nc.length} notas de crédito sin registrar`, detail: "Están en el SII; sus facturas siguen contando como venta y en lo que te deben.", count: nc.length, amount_minor: nc.reduce((a, n) => a + n.total_minor, 0), href: "/ventas?notas=1", action: "Revisar", lines: nc.slice(0, 5).map((n) => ({ label: `Nota ${n.folio}`, value: $(n.total_minor), href: null })) });
    if (on("cobros_vencidos") && late.length) {
      const by = new Map<string, [number, number]>();
      for (const d of late) { const x = by.get(d.party) ?? [0, 0]; by.set(d.party, [x[0] + d.pending_minor, Math.max(x[1], daysBetween(d.due_date, t))]); }
      const total = late.reduce((a, d) => a + d.pending_minor, 0);
      out.push({ kind: "cobros_vencidos", severity: "alta", title: `${by.size} ${by.size === 1 ? "cliente te debe" : "clientes te deben"} dinero atrasado`, detail: `${$(total)} vencido en ${late.length} ${late.length === 1 ? "venta" : "ventas"}.`, count: by.size, amount_minor: total, href: "/dinero?tab=por_cobrar", action: "Ver quién te debe",
        lines: [...by.entries()].sort((a, b) => b[1][0] - a[1][0]).slice(0, 5).map(([p, [a, d]]) => ({ label: p, value: `${$(a)} · ${d} d`, href: null })) });
    }
    const payLate = pay.filter((d) => d.due_date < t), soonTo = addDays(t, c.due_soon_days), soon = pay.filter((d) => d.due_date >= t && d.due_date <= soonTo);
    const pl = (d: DueRow) => ({ label: `${d.party} · ${d.document}`, value: `${$(d.pending_minor)} · ${d.due_date.split("-").reverse().join("-")}`, href: d.link });
    if (on("pagos_vencidos") && payLate.length) { const total = payLate.reduce((a, d) => a + d.pending_minor, 0); out.push({ kind: "pagos_vencidos", severity: "alta", title: `${payLate.length} ${payLate.length === 1 ? "pago atrasado" : "pagos atrasados"}`, detail: `Debes ${$(total)} que ya vencieron a proveedores o en gastos.`, count: payLate.length, amount_minor: total, href: "/dinero?tab=por_pagar", action: "Ver qué debes", lines: payLate.slice(0, 5).map(pl) }); }
    if (on("pagos_proximos") && soon.length) { const total = soon.reduce((a, d) => a + d.pending_minor, 0); out.push({ kind: "pagos_proximos", severity: "media", title: `${soon.length} ${soon.length === 1 ? "pago vence" : "pagos vencen"} en los próximos ${c.due_soon_days} días`, detail: `Necesitas ${$(total)} para cubrirlos.`, count: soon.length, amount_minor: total, href: "/dinero?tab=calendario", action: "Ver el calendario", lines: soon.slice(0, 5).map(pl) }); }
    const live = this.liveSales(), from90 = addDays(t, -89), from30 = addDays(t, -29);
    const sold90 = new Map<string, number>(); const m30 = new Map<string, [number, number]>(); const last = new Map<string, string>();
    for (const s of live) for (const l of s.lines) {
      if (!l.product_uid) continue;
      if (s.issue_date >= from90) sold90.set(l.product_uid, (sold90.get(l.product_uid) ?? 0) + l.qty_milli);
      if (s.issue_date >= from30) { const x = m30.get(l.product_uid) ?? [0, 0]; m30.set(l.product_uid, [x[0] + l.net_minor, x[1] + this.lineCost(l)]); }
      if ((last.get(l.product_uid) ?? "") < s.issue_date) last.set(l.product_uid, s.issue_date);
    }
    const goods = this.products.filter((p) => p.kind === "producto");
    const out0 = goods.filter((p) => p.on_hand_milli <= 0 && sold90.has(p.uid)).sort((a, b) => sold90.get(b.uid)! - sold90.get(a.uid)!);
    if (on("sin_stock") && out0.length) out.push({ kind: "sin_stock", severity: "alta", title: `${out0.length} ${out0.length === 1 ? "producto que se vende está" : "productos que se venden están"} sin stock`, detail: "Se vendieron en los últimos 90 días y hoy no tienes unidades: podrías estar perdiendo ventas.", count: out0.length, amount_minor: null, href: "/inventario?filtro=sin_stock", action: "Ver en inventario", lines: out0.slice(0, 5).map((p) => ({ label: p.name, value: `vendió ${formatQty(sold90.get(p.uid)!)} ${p.unit} en 90 d`, href: `/inventario/producto/${p.uid}` })) });
    const low = goods.filter((p) => p.min_milli > 0 && p.on_hand_milli > 0 && p.on_hand_milli <= p.min_milli);
    if (on("bajo_minimo") && low.length) out.push({ kind: "bajo_minimo", severity: "media", title: `${low.length} ${low.length === 1 ? "producto está" : "productos están"} por agotarse`, detail: "Quedan en o bajo el stock mínimo que definiste.", count: low.length, amount_minor: null, href: "/inventario?filtro=bajo_minimo", action: "Ver qué reponer", lines: low.slice(0, 5).map((p) => ({ label: p.name, value: `quedan ${formatQty(p.on_hand_milli)} · mín. ${formatQty(p.min_milli)}`, href: `/inventario/producto/${p.uid}` })) });
    const lowM = [...m30.entries()].filter(([, [n, k]]) => n > 0 && k > 0 && (n - k) * 100 < n * c.low_margin_pct).map(([u, [n, k]]) => ({ p: this.products.find((x) => x.uid === u)!, n, k })).filter((x) => x.p);
    if (on("margen_bajo") && lowM.length) out.push({ kind: "margen_bajo", severity: lowM.some((x) => x.k > x.n) ? "alta" : "media", title: `${lowM.length} ${lowM.length === 1 ? "producto se vende" : "productos se venden"} con margen bajo`, detail: `En los últimos 30 días dejaron menos de ${c.low_margin_pct} % sobre la venta. Revisa el precio o el costo.`, count: lowM.length, amount_minor: null, href: "/analisis?tab=productos&filtro=margen_bajo", action: "Ver el análisis", lines: lowM.slice(0, 5).map((x) => ({ label: x.p.name, value: `margen ${(((x.n - x.k) / x.n) * 100).toFixed(1).replace(".", ",")} %`, href: `/inventario/producto/${x.p.uid}` })) });
    const cut = addDays(t, -c.idle_days);
    const idle = goods.filter((p) => p.on_hand_milli > 0 && (last.get(p.uid) ?? "0000") <= cut).map((p) => ({ p, v: Math.round((p.on_hand_milli * p.cost_e4) / 10_000_000) })).sort((a, b) => b.v - a.v);
    if (on("detenidos") && idle.length) { const v = idle.reduce((a, x) => a + x.v, 0); out.push({ kind: "detenidos", severity: "info", title: `${idle.length} ${idle.length === 1 ? "producto lleva" : "productos llevan"} más de ${c.idle_days} días sin venderse`, detail: `Tienes ${$(v)} invertido en ese stock detenido. Considera una promoción o liquidarlo.`, count: idle.length, amount_minor: v, href: "/analisis?tab=productos&filtro=detenidos", action: "Ver los productos", lines: idle.slice(0, 5).map((x) => ({ label: x.p.name, value: `${$(x.v)} · ${last.has(x.p.uid) ? `${daysBetween(last.get(x.p.uid)!, t)} d` : "nunca vendido"}`, href: `/inventario/producto/${x.p.uid}` })) }); }
    const risk = this.demoCustomerRows().filter((r) => r.state === "en_riesgo");
    if (on("clientes_riesgo") && risk.length) out.push({ kind: "clientes_riesgo", severity: "info", title: `${risk.length} ${risk.length === 1 ? "cliente frecuente dejó" : "clientes frecuentes dejaron"} de comprar`, detail: "Compraban con regularidad y ya pasó más del doble de su tiempo habitual entre compras.", count: risk.length, amount_minor: null, href: "/analisis?tab=clientes&filtro=en_riesgo", action: "Ver los clientes", lines: risk.slice(0, 5).map((r) => ({ label: r.name, value: `hace ${r.days_since} d`, href: `/clientes/${r.uid}` })) });
    const pend = live.filter((s) => s.documentation_state === "pendiente" && !this.mlFull(s.uid)).length;
    if (on("documentar") && pend) out.push({ kind: "documentar", severity: "media", title: `${pend} ${pend === 1 ? "venta pendiente" : "ventas pendientes"} de documentar`, detail: "Aún no anotas el documento tributario (boleta o factura) con que las respaldaste.", count: pend, amount_minor: null, href: "/ventas?tab=pendientes_doc", action: "Revisar y marcar", lines: [] });
    const rank = { alta: 0, media: 1, info: 2 } as const;
    return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }
  private abc(values: number[]): ("A" | "B" | "C" | "")[] {
    const total = values.filter((v) => v > 0).reduce((a, v) => a + v, 0);
    const idx = values.map((_, i) => i).sort((a, b) => values[b]! - values[a]!);
    const out: ("A" | "B" | "C" | "")[] = values.map(() => "");
    let acc = 0;
    for (const i of idx) { const v = values[i]!; if (v <= 0 || total <= 0) continue; const before = acc; acc += v; out[i] = before * 100 < total * 80 ? "A" : before * 100 < total * 95 ? "B" : "C"; }
    return out;
  }
  async productInsights(windowDays: number): Promise<ProductInsights> {
    this.require("ventas.ver");
    const w = [30, 90, 180, 365].includes(windowDays) ? windowDays : 90, t = this.today, c = this.alertCfg;
    const from = addDays(t, -w + 1), pFrom = addDays(t, -2 * w + 1), pTo = addDays(t, -w), cut = addDays(t, -c.idle_days);
    type Acc = { q: number; n: number; k: number; cnt: Set<string>; prev: number; last: string | null };
    const acc = new Map<string, Acc>();
    for (const s of this.liveSales()) for (const l of s.lines) {
      if (!l.product_uid) continue;
      const a = acc.get(l.product_uid) ?? { q: 0, n: 0, k: 0, cnt: new Set(), prev: 0, last: null };
      if (s.issue_date >= from && s.issue_date <= t) { a.q += l.qty_milli; a.n += l.net_minor; a.k += this.lineCost(l); a.cnt.add(s.uid); }
      if (s.issue_date >= pFrom && s.issue_date <= pTo) a.prev += l.net_minor;
      if (!a.last || a.last < s.issue_date) a.last = s.issue_date;
      acc.set(l.product_uid, a);
    }
    const prods = this.products;
    const base = prods.map((p) => ({ p, a: acc.get(p.uid) ?? { q: 0, n: 0, k: 0, cnt: new Set<string>(), prev: 0, last: null } }));
    const classes = this.abc(base.map((x) => x.a.n - x.a.k));
    const sold = base.filter((x) => x.a.n > 0);
    const med = (v: number[]) => { const s2 = [...v].sort((a, b) => a - b); const n = s2.length; return n === 0 ? 0 : n % 2 ? s2[(n - 1) / 2]! : (s2[n / 2 - 1]! + s2[n / 2]!) / 2; };
    const mNet = med(sold.map((x) => x.a.n)), mMar = med(sold.map((x) => ((x.a.n - x.a.k) * 1e6) / x.a.n));
    const $ = (n: number) => formatCLP(n), pct = (ppm: number) => `${(ppm / 10_000).toFixed(1).replace(".", ",")} %`;
    const rows = base.map(({ p, a }, i) => {
      const margin = a.n - a.k, mppm = a.n ? Math.round((margin * 1e6) / a.n) : null, growth = a.prev > 0 ? Math.round(((a.n - a.prev) * 1e6) / a.prev) : null;
      const value = p.kind === "producto" && p.on_hand_milli > 0 ? Math.round((p.on_hand_milli * p.cost_e4) / 10_000_000) : 0;
      const idle = p.kind === "producto" && p.on_hand_milli > 0 && (a.last ?? "0000") <= cut;
      const quadrant = a.n <= 0 ? "sin_ventas" : (a.n >= mNet ? (mppm! >= mMar ? "estrella" : "volumen") : (mppm! >= mMar ? "oportunidad" : "revisar"));
      const why: string[] = [];
      if (a.n > 0) {
        why.push(`Vendió ${formatQty(a.q)} ${p.unit} por ${$(a.n)} en ${a.cnt.size} ${a.cnt.size === 1 ? "venta" : "ventas"}`);
        if (mppm !== null) why.push(`deja ${$(margin)} de margen (${pct(mppm)})`);
        if (growth !== null) why.push(`${growth >= 0 ? "sube" : "baja"} ${pct(Math.abs(growth))} contra los ${w} días anteriores`); else why.push(`sin ventas en los ${w} días anteriores`);
      } else why.push(a.last ? `Sin ventas en ${w} días; la última fue hace ${daysBetween(a.last, t)} días` : "Nunca se ha vendido");
      if (idle) why.push(`tiene ${$(value)} inmovilizado en stock`);
      return {
        uid: p.uid, sku: p.sku, name: p.name, category: p.category, unit: p.unit, is_service: p.kind === "servicio",
        qty_milli: a.q, net_minor: a.n, cost_minor: a.k, margin_minor: margin, margin_ppm: mppm, prev_net_minor: a.prev, growth_ppm: growth,
        sales_count: a.cnt.size, last_sale: a.last, days_since_sale: a.last ? daysBetween(a.last, t) : null, on_hand_milli: p.on_hand_milli,
        stock_value_minor: value, abc: classes[i]!, quadrant: quadrant as ProductInsights["rows"][number]["quadrant"], idle,
        low_margin: mppm !== null && mppm < c.low_margin_pct * 10_000, growing: growth !== null && growth >= 200_000, falling: growth !== null && growth <= -200_000,
        explanation: `${why.join("; ")}.`,
      };
    }).sort((a, b) => b.net_minor - a.net_minor || a.name.localeCompare(b.name, "es"));
    return wait({
      from, to: t, window_days: w, costs_visible: true, idle_days: c.idle_days, low_margin_pct: c.low_margin_pct,
      total_net_minor: rows.reduce((a, r) => a + r.net_minor, 0), total_margin_minor: rows.reduce((a, r) => a + r.margin_minor, 0),
      idle_value_minor: rows.filter((r) => r.idle).reduce((a, r) => a + r.stock_value_minor, 0), rows,
    }, 120);
  }
  async productTrend(u: string): Promise<TrendPoint[]> {
    const out: TrendPoint[] = [];
    for (let m = 11; m >= 0; m--) {
      const d = new Date(`${this.today}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() - m);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      let q = 0, n = 0, k = 0;
      for (const s of this.liveSales()) if (s.issue_date.startsWith(key)) for (const l of s.lines) if (l.product_uid === u) { q += l.qty_milli; n += l.net_minor; k += this.lineCost(l); }
      out.push({ month: key, qty_milli: q, net_minor: n, cost_minor: k });
    }
    return wait(out);
  }
  private demoCustomerRows(): CustomerInsights["rows"] {
    const t = this.today, y = addDays(t, -364);
    const { rec } = this.dues();
    const base = this.customers.map((c) => {
      const mine = this.liveSales().filter((s) => s.customer_uid === c.uid).sort((a, b) => a.issue_date.localeCompare(b.issue_date));
      const y12 = mine.filter((s) => s.issue_date >= y);
      const net = y12.reduce((a, s) => a + s.totals.net_minor + s.totals.exempt_minor, 0);
      const margin = y12.reduce((a, s) => a + s.totals.net_minor + s.totals.exempt_minor - s.cost_minor, 0);
      const debts = rec.filter((d) => d.party === c.name);
      return { c, mine, net, margin, n12: y12.length, pending: debts.reduce((a, d) => a + d.pending_minor, 0), overdue: debts.filter((d) => d.due_date < t).reduce((a, d) => a + d.pending_minor, 0) };
    });
    const classes = this.abc(base.map((b) => b.net));
    return base.map((b, i) => {
      const n = b.mine.length, first = b.mine[0]?.issue_date ?? null, last = b.mine.at(-1)?.issue_date ?? null;
      const since = last ? daysBetween(last, t) : null;
      const avg = n >= 2 && first && last ? Math.max(1, Math.floor(daysBetween(first, last) / (n - 1))) : null;
      let state: CustomerInsights["rows"][number]["state"] = "sin_compras", why = "Aún no tiene compras registradas.";
      if (n === 1 && since !== null) { state = since <= 30 ? "nuevo" : since > 180 ? "perdido" : "ocasional"; why = since <= 30 ? `Hizo su primera compra hace ${since} días.` : `Compró una sola vez, hace ${since} días.`; }
      else if (n >= 2 && since !== null && avg !== null) {
        const risk = Math.max(2 * avg, 30), lost = Math.max(4 * avg, 180), base2 = `Compra cada ${avg} días en promedio (${n} compras); la última fue hace ${since} días`;
        if (since > lost) { state = "perdido"; why = `${base2}: más de ${lost} días sin volver.`; }
        else if (since > risk) { state = "en_riesgo"; why = `${base2}: ya pasó más del doble de lo habitual.`; }
        else { state = first && daysBetween(first, t) <= 30 ? "nuevo" : "activo"; why = `${base2}.`; }
      }
      return { uid: b.c.uid, name: b.c.name, rut: b.c.rut, purchases: n, first_purchase: first, last_purchase: last, days_since: since, avg_interval_days: avg,
        net_12m_minor: b.net, margin_12m_minor: b.margin, purchases_12m: b.n12, avg_ticket_minor: b.n12 ? Math.round(b.net / b.n12) : 0,
        pending_minor: b.pending, overdue_minor: b.overdue, abc: classes[i]!, state, explanation: why };
    }).sort((a, b) => b.net_12m_minor - a.net_12m_minor || a.name.localeCompare(b.name, "es"));
  }
  /* ───────────── Conciliación bancaria ───────────── */

  private bankLines: (StatementLineInput & { uid: string; acc: string; statement: string; fp: string; status: StatementLineView["status"]; payment: string | null; transfer: string | null; note: string | null })[] = [];
  private bankStatements: { uid: string; acc: string; file_name: string | null; period_from: string | null; period_to: string | null; lines: number; imported_at: string }[] = [];
  /** Quién es la contraparte según las fichas: por su RUT o, sin RUT, por su nombre completo. */
  private partyOf(rut: string | null | undefined, name: string | null | undefined, inbound: boolean): KnownParty | undefined {
    const r = (x: string | null | undefined) => (x ?? "").replace(/[^0-9kK]/g, "").toUpperCase();
    const n = (x: string | null | undefined) => norm(x ?? "").replace(/[^a-z0-9]+/g, " ").replace(/\b(spa|ltda|limitada|sa|eirl|s)\b/g, " ").trim().replace(/\s+/g, " ");
    const all = [...this.customers.map((c) => ({ kind: "cliente" as const, uid: c.uid, name: c.name, rut: r(c.rut) })), ...this.suppliers.map((c) => ({ kind: "proveedor" as const, uid: c.uid, name: c.name, rut: r(c.rut) }))]
      .sort((a, b) => Number(a.kind !== (inbound ? "cliente" : "proveedor")) - Number(b.kind !== (inbound ? "cliente" : "proveedor")));
    const own = r(rut) !== "" && r(rut) === r(this.biz.rut);
    if (own) return undefined;
    const hit = (r(rut) && all.find((x) => x.rut === r(rut))) || undefined;
    if (hit) return { kind: hit.kind, uid: hit.uid, name: hit.name, by_rut: true };
    const m = n(name).length >= 5 ? all.find((x) => n(x.name) === n(name) && (!r(rut) || !x.rut)) : undefined;
    return m ? { kind: m.kind, uid: m.uid, name: m.name, by_rut: false } : undefined;
  }
  private bankCandidates(acc: string) {
    const used = new Set(this.bankLines.flatMap((l) => [l.payment, l.transfer]).filter(Boolean));
    return this.cashMoves().filter((m) => m.acc === acc && m.status === "vigente" && (m.kind === "cobro" || m.kind === "pago" || m.kind.startsWith("traspaso")))
      .map((m) => ({ key: m.kind.startsWith("traspaso") ? `${m.kind}:${m.seq}` : m.document, transfer: m.kind.startsWith("traspaso"), date: m.date, amount: m.amount_minor, label: `${m.document} · ${m.detail}`, link: m.link }))
      .filter((c) => !used.has(c.key));
  }
  private bankAutoMatch(acc: string, statement = ""): AutoMatch[] {
    const done: AutoMatch[] = [];
    const cands = this.bankCandidates(acc);
    const pending = this.bankLines.filter((l) => l.acc === acc && l.status === "pendiente");
    const opts = pending.map((l) => cands.filter((c) => c.amount === l.amount_minor && Math.abs(daysBetween(c.date, l.date)) <= 7));
    const demand = new Map<string, number>();
    opts.flat().forEach((c) => demand.set(c.key, (demand.get(c.key) ?? 0) + 1));
    pending.forEach((l, i) => {
      const o = opts[i]!;
      if (o.length === 1 && demand.get(o[0]!.key) === 1) { l.status = "conciliado"; if (o[0]!.transfer) l.transfer = o[0]!.key; else l.payment = o[0]!.key; l.note = "Conciliado automáticamente"; done.push({ line_uid: l.uid, date: l.date, description: l.description, amount_minor: l.amount_minor, action: o[0]!.transfer ? "vincular_traspaso" : "vincular", target_uid: o[0]!.key, label: o[0]!.label, new: l.statement === statement }); }
    });
    return done;
  }
  async importBankStatement(accountUid: string, fileName: string | null, lines: StatementLineInput[]): Promise<ImportStatementResult> {
    this.require("dinero.registrar");
    if (!this.accs.some((a) => a.uid === accountUid)) throw new AppError("no_encontrado", "No encontramos la cuenta.");
    if (!lines.length) throw new AppError("validacion", "La cartola no trae movimientos.");
    const st = uid("cart"), seen = new Map<string, number>();
    let added = 0, dup = 0;
    for (const l of lines) {
      const base = `${l.date}|${l.amount_minor}|${l.description.toLowerCase().trim()}|${l.reference ?? ""}`;
      const n = seen.get(base) ?? 0; seen.set(base, n + 1);
      const fp = `${base}|${n}`;
      if (this.bankLines.some((x) => x.acc === accountUid && x.fp === fp)) { dup++; continue; }
      this.bankLines.push({ ...l, uid: uid("mov"), acc: accountUid, statement: st, fp, status: "pendiente", payment: null, transfer: null, note: null });
      added++;
    }
    const dates = lines.map((l) => l.date).sort();
    this.bankStatements.unshift({ uid: st, acc: accountUid, file_name: fileName, period_from: dates[0] ?? null, period_to: dates.at(-1) ?? null, lines: added, imported_at: new Date().toISOString() });
    const matches = this.bankAutoMatch(accountUid, st);
    this.log("banco.cartola", "cuenta", accountUid);
    return wait({ statement_uid: st, added, duplicates: dup, auto_matched: matches.length, matches });
  }
  async bankReconciliation(accountUid: string): Promise<ReconciliationView> {
    this.require("dinero.ver");
    const account = this.accountRows().find((a) => a.uid === accountUid);
    if (!account) throw new AppError("no_encontrado", "No encontramos la cuenta.");
    const cands = this.bankCandidates(accountUid);
    const moves = this.cashMoves();
    const { rec, pay } = this.dues();
    const lines: StatementLineView[] = this.bankLines.filter((l) => l.acc === accountUid).sort((a, b) => b.date.localeCompare(a.date)).map((l) => {
      const m = l.payment ? moves.find((x) => x.document === l.payment) : l.transfer ? moves.find((x) => `${x.kind}:${x.seq}` === l.transfer) : undefined;
      const sug: BankSuggestion[] = [];
      const party = this.partyOf(l.counterparty_rut, l.counterparty_name, l.amount_minor > 0);
      const mine = (name: string) => party?.kind === "cliente" && party.name === name;
      if (l.status === "pendiente") {
        for (const c of cands.filter((c) => c.amount === l.amount_minor && Math.abs(daysBetween(c.date, l.date)) <= 30)) sug.push({ action: c.transfer ? "vincular_traspaso" : "vincular", target_uid: c.key, label: c.label, detail: `Registrado el ${c.date.split("-").reverse().join("-")} · ya está en NÚCLEO`, score: 95 - Math.abs(daysBetween(c.date, l.date)) * 4, category_id: null, category: null });
        const hit = (name: string) => name.toLowerCase().split(/\s+/).filter((w) => w.length >= 4).some((w) => l.description.toLowerCase().includes(w));
        if (l.amount_minor > 0) for (const r of rec.filter((r) => r.pending_minor === l.amount_minor)) sug.push({ action: "cobrar", target_uid: r.link.replace("/ventas/", ""), label: `Cobro de ${r.document} · ${r.party}`, detail: `Por cobrar ${formatCLP(r.pending_minor)}`, score: mine(r.party) ? 94 : hit(r.party) ? 85 : 60, category_id: null, category: null });
        else {
          for (const p of pay.filter((p) => p.pending_minor === -l.amount_minor && !p.link.startsWith("/comex"))) sug.push({ action: p.link.startsWith("/compras") ? "pagar_compra" : "pagar_gasto", target_uid: p.link.split("/").at(-1)!, label: `Pago de ${p.document} · ${p.party}`, detail: `Por pagar ${formatCLP(p.pending_minor)}`, score: hit(p.party) ? 85 : 60, category_id: null, category: null });
          const g = guessCategory(l.description), cat = g ? this.cats.find((c) => c.name === g) : undefined;
          sug.push({ action: "gasto", target_uid: null, label: cat ? `Registrar gasto: ${cat.name}` : "Registrar como gasto", detail: cat ? "Categoría sugerida por la descripción del banco" : "Elige la categoría", score: cat ? 55 : 25, category_id: cat?.id ?? null, category: cat?.name ?? null });
        }
        const transferLike = /traspaso|deposito efectivo|giro cajero|retiro|cuenta propia/i.test(l.description.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
        for (const a of this.accs.filter((a) => a.uid !== accountUid && !a.archived)) sug.push({ action: "traspaso", target_uid: a.uid, label: `Traspaso ${l.amount_minor > 0 ? "desde" : "a"} ${a.name}`, detail: party ? `Ojo: ${party.name} es tu ${party.kind}, no una cuenta tuya: sería un ${party.kind === "cliente" ? "cobro" : "pago"}` : "Movimiento entre tus propias cuentas", score: party ? 5 : transferLike ? 70 : 15, category_id: null, category: null });
        sug.sort((a, b) => b.score - a.score);
      }
      return { uid: l.uid, date: l.date, description: l.description, reference: l.reference, amount_minor: l.amount_minor, balance_minor: l.balance_minor, status: l.status,
        matched: m ? { kind: l.transfer ? "traspaso" : "pago", label: `${m.document} · ${m.detail}`, link: m.link } : null, note: l.note, suggestions: sug.slice(0, 6),
        counterparty_rut: l.counterparty_rut ?? null, counterparty_name: l.counterparty_name ?? null, comment: l.comment ?? null, ...(party ? { party } : {}) };
    });
    const withBal = this.bankLines.filter((l) => l.acc === accountUid && l.balance_minor !== null).sort((a, b) => b.date.localeCompare(a.date))[0];
    const balAt = (d: string) => account.opening_minor + moves.filter((m) => m.acc === accountUid && m.status === "vigente" && m.date <= d).reduce((a, m) => a + m.amount_minor, 0);
    const mine = this.bankLines.filter((l) => l.acc === accountUid).map((l) => l.date).sort();
    const used = new Set(this.bankLines.flatMap((l) => [l.payment, l.transfer]));
    const unmatched = mine.length ? moves.filter((m) => m.acc === accountUid && m.status === "vigente" && m.date >= mine[0]! && m.date <= mine.at(-1)! && !used.has(m.kind.startsWith("traspaso") ? `${m.kind}:${m.seq}` : m.document))
      .map((m) => ({ date: m.date, document: m.document, detail: m.detail, amount_minor: m.amount_minor, link: m.link })) : [];
    return wait({
      account, statements: this.bankStatements.filter((x) => x.acc === accountUid).map(({ acc: _a, ...x }) => x), lines,
      statement_balance_minor: withBal?.balance_minor ?? null, statement_date: withBal?.date ?? null, nucleo_balance_minor: withBal ? balAt(withBal.date) : null,
      pending: lines.filter((l) => l.status === "pendiente").length, reconciled: lines.filter((l) => l.status === "conciliado").length, ignored: lines.filter((l) => l.status === "ignorado").length, unmatched,
    }, 90);
  }
  async reconcileBankLine(lineUid: string, a: ReconcileAction): Promise<ReconciliationView> {
    this.require("dinero.registrar");
    const l = this.bankLines.find((x) => x.uid === lineUid);
    if (!l) throw new AppError("no_encontrado", "No encontramos el movimiento.");
    if (a.kind !== "deshacer" && l.status !== "pendiente") throw new AppError("validacion", "Ese movimiento ya está conciliado o ignorado: deshazlo primero.");
    if (a.kind === "cobrar_varias") {
      // Un abono que paga varias ventas: el movimiento se divide en una parte por venta y cada
      // parte se concilia como un abono cualquiera. Se revisa todo antes de dividir.
      const parts = a.parts ?? [];
      if (l.status !== "pendiente") throw new AppError("validacion", "Ese movimiento ya está conciliado o ignorado: deshazlo primero.");
      if (l.amount_minor <= 0) throw new AppError("validacion", "Solo un abono puede ser el cobro de ventas.");
      if (parts.length < 2) throw new AppError("validacion", "Para un abono que paga varias ventas indica al menos dos, cada una con su monto; si paga una sola, usa «cobrar».");
      if (parts.length > 20) throw new AppError("validacion", "Un abono se divide en hasta 20 ventas.");
      if (parts.some((p) => !(p.amount_minor > 0))) throw new AppError("validacion", "Cada venta lleva un monto mayor que cero.");
      const total = parts.reduce((n, p) => n + p.amount_minor, 0);
      if (total !== l.amount_minor) throw new AppError("validacion", `Los montos suman $${total.toLocaleString("es-CL")} y el abono es de $${l.amount_minor.toLocaleString("es-CL")}: tienen que calzar exacto.`);
      if (new Set(parts.map((p) => p.sale_uid)).size !== parts.length) throw new AppError("validacion", "Una venta está dos veces: junta sus montos en una sola parte.");
      for (const p of parts) {
        const s = this.sales.find((x) => x.uid === p.sale_uid);
        if (!s) throw new AppError("no_encontrado", "No encontramos esa venta.");
        if (s.commercial_state !== "efectuada") throw new AppError("validacion", `La venta ${s.number} no está por cobrar: solo se cobran ventas confirmadas con saldo pendiente.`);
        const due = s.totals.total_minor - this.paid(s);
        if (p.amount_minor > due) throw new AppError("validacion", `A la venta ${s.number} le quedan $${due.toLocaleString("es-CL")} por cobrar y se le asignaron $${p.amount_minor.toLocaleString("es-CL")}.`);
      }
      const base = l.description;
      const made = parts.map((p, i) => {
        if (i === 0) { l.amount_minor = p.amount_minor; l.description = `${base} (parte 1 de ${parts.length})`; return l; }
        const child = { ...l, uid: uid("mov"), fp: `${l.fp}|parte${i + 1}`, amount_minor: p.amount_minor, description: `${base} (parte ${i + 1} de ${parts.length})`, status: "pendiente" as const, payment: null, transfer: null, note: null };
        this.bankLines.push(child);
        return child;
      });
      for (const [i, p] of parts.entries()) await this.reconcileBankLine(made[i]!.uid, { kind: "cobrar", target_uid: p.sale_uid });
      return this.bankReconciliation(l.acc);
    }
    const abs = Math.abs(l.amount_minor);
    const before = new Set(this.cashMoves().map((m) => `${m.document}:${m.seq}`));
    // El movimiento recién creado: nuevo, en esta cuenta y por el mismo monto de la línea del banco.
    const newest = () => this.cashMoves().filter((m) => !before.has(`${m.document}:${m.seq}`) && m.acc === l.acc && m.amount_minor === l.amount_minor).at(-1);
    switch (a.kind) {
      case "vincular": l.payment = a.target_uid!; l.status = "conciliado"; break;
      case "vincular_traspaso": l.transfer = a.target_uid!; l.status = "conciliado"; break;
      case "cobrar": await this.registerPayment(a.target_uid!, abs, "Transferencia", l.date, l.acc); l.payment = newest()?.document ?? null; l.status = "conciliado"; break;
      case "pagar_compra": await this.payPurchase(a.target_uid!, abs, "Transferencia", l.date, l.acc); l.payment = newest()?.document ?? null; l.status = "conciliado"; break;
      case "pagar_gasto": await this.payExpense(a.target_uid!, abs, "Transferencia", l.date, l.acc); l.payment = newest()?.document ?? null; l.status = "conciliado"; break;
      case "gasto": {
        if (!a.category_id) throw new AppError("validacion", "Elige la categoría del gasto.");
        await this.registerExpense({ category_id: a.category_id, supplier_uid: a.supplier_uid ?? null, date: l.date, description: a.description?.trim() || l.description.slice(0, 120), total_minor: abs, tax_included: a.tax_included ?? false, due_date: null, paid_method: "Transferencia", paid_account_uid: l.acc, notes: `Desde la cartola: ${l.description}`, recurring_id: null });
        l.payment = newest()?.document ?? null; l.status = "conciliado"; break;
      }
      case "traspaso": {
        const other = a.target_uid!;
        const who = a.explicit ? undefined : this.partyOf(l.counterparty_rut, l.counterparty_name, l.amount_minor > 0);
        if (who) throw new AppError("validacion", `${who.name} es tu ${who.kind}: esto parece un ${who.kind === "cliente" ? "cobro" : "pago"}, no un traspaso entre tus cuentas. Si de verdad es un traspaso, confírmalo.`);
        await this.transferMoney(l.amount_minor > 0 ? { from_uid: other, to_uid: l.acc, date: l.date, amount_minor: abs, notes: l.description } : { from_uid: l.acc, to_uid: other, date: l.date, amount_minor: abs, notes: l.description });
        const m = newest(); l.transfer = m ? `${m.kind}:${m.seq}` : null; l.status = "conciliado"; break;
      }
      case "ignorar": if (!a.note?.trim()) throw new AppError("validacion", "Escribe por qué se ignora."); l.status = "ignorado"; l.note = a.note.trim(); break;
      case "deshacer": l.status = "pendiente"; l.payment = null; l.transfer = null; l.note = null; break;
    }
    this.log("banco.conciliar", "cuenta", l.acc);
    return this.bankReconciliation(l.acc);
  }
  async autoReconcileBank(accountUid: string): Promise<ReconciliationView> { this.require("dinero.registrar"); this.bankAutoMatch(accountUid); return this.bankReconciliation(accountUid); }
  async deleteBankStatement(statementUid: string): Promise<void> {
    this.require("dinero.registrar");
    this.bankLines = this.bankLines.filter((l) => l.statement !== statementUid);
    this.bankStatements = this.bankStatements.filter((s) => s.uid !== statementUid);
    return wait(undefined);
  }

  /* ───────────── Contabilidad ───────────── */

  private chart: LedgerAccount[] = structuredClone(BASE_CHART);
  private accMap: AccountingMap = { concepts: {}, groups: {} };
  private manualEntries: JournalEntry[] = [];
  private closedPeriods = new Map<string, { at: string; by: string; entries: JournalEntry[] }>();
  private accFacts(): AccFacts {
    const live = this.liveSales();
    const accKind = (number: string, method: string) => { const uid = this.payAcc[number] ?? this.accountFor(null, method); return this.accs.find((a) => a.uid === uid)?.kind === "caja"; };
    const stockNet = (lines: PurchaseLine[]) => lines.reduce((a, l) => a + (l.product_uid && this.products.find((x) => x.uid === l.product_uid)?.kind === "producto" ? l.net_minor : 0), 0);
    return {
      sales: live.map((x) => ({ uid: x.uid, number: x.number, date: x.issue_date, party: this.customerName(x.customer_uid), total: x.totals.total_minor, tax: x.totals.tax_minor, cost: x.cost_minor })),
      cobros: this.sales.filter((x) => x.commercial_state !== "anulada").flatMap((x) => x.payments.map((p) => ({ key: p.number, number: p.number, date: p.date, amount: p.amount_minor, cash: accKind(p.number, p.method), party: this.customerName(x.customer_uid) }))),
      pagos: [
        ...this.purchases.flatMap((c) => c.payments.map((p) => ({ key: p.number, number: p.number, date: p.date, amount: p.amount_minor, cash: accKind(p.number, p.method), party: this.supplierName(c.supplier_uid), expense: false }))),
        ...this.gastos.filter((g) => g.status === "registrado").flatMap((g) => g.payments.map((p) => ({ key: p.number, number: p.number, date: p.date, amount: p.amount_minor, cash: accKind(p.number, p.method), party: g.supplier_uid ? this.supplierName(g.supplier_uid) : g.description, expense: true }))),
      ],
      purchases: this.purchases.filter((c) => c.status === "registrada").map((c) => ({ uid: c.uid, ref: c.doc_kind && c.doc_number ? `${c.doc_kind} ${c.doc_number}` : c.number, date: c.issue_date, party: this.supplierName(c.supplier_uid), total: c.totals.total_minor, tax: c.totals.tax_minor, stock: stockNet(c.lines) })),
      expenses: this.gastos.filter((g) => g.status === "registrado").map((g) => { const k = this.cats.find((c) => c.id === g.category_id); return { uid: g.uid, number: g.number, date: g.date, desc: g.description, cat: k?.name ?? "Otros", group: k?.group_name ?? "Otros", total: g.total, tax: g.tax, nature: k?.nature ?? "gasto" }; }),
      openings: this.accs.filter((a) => a.opening_minor).map((a) => ({ key: a.uid, date: a.opening_date ?? this.today, name: a.name, cash: a.kind === "caja", amount: a.opening_minor })),
      transfers: this.transfers.map((t) => ({ key: t.uid, date: t.date, amount: t.amount, fromCash: this.accs.find((a) => a.uid === t.from)?.kind === "caja", toCash: this.accs.find((a) => a.uid === t.to)?.kind === "caja", from: this.accName(t.from), to: this.accName(t.to) })),
    };
  }
  private journalRange(from: string, to: string): JournalEntry[] {
    const auto = buildJournal(this.accFacts(), this.accMap, this.chart, from, to).filter((e) => !this.closedPeriods.has(e.date.slice(0, 7)));
    const stored = [...this.closedPeriods.values()].flatMap((c) => c.entries).filter((e) => e.date >= from && e.date <= to);
    return [...auto, ...stored, ...this.manualEntries.filter((e) => e.date >= from && e.date <= to)].sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));
  }
  async ledgerAccounts(): Promise<LedgerAccount[]> { this.require("contabilidad.ver"); return wait(structuredClone(this.chart)); }
  async saveLedgerAccount(input: LedgerAccountInput): Promise<LedgerAccount[]> {
    this.require("contabilidad.editar");
    const name = input.name.trim();
    if (!name) throw new AppError("nombre", "Escribe el nombre de la cuenta.");
    if (input.code) {
      const a = this.chart.find((x) => x.code === input.code);
      if (!a) throw new AppError("no_encontrado", "No encontramos esa cuenta.");
      a.name = name; a.simple_name = input.simple_name?.trim() || null;
    } else {
      const parent = this.chart.find((x) => x.code === input.parent_code);
      if (!parent) throw new AppError("validacion", "Elige la cuenta madre.");
      if (parent.level >= 4) throw new AppError("validacion", "Se permiten hasta 4 niveles de cuentas.");
      const kids = this.chart.filter((x) => x.parent_code === parent.code).map((x) => Number(x.code.split(".").at(-1))).filter((n) => n < 90);
      const code = `${parent.code}.${String(Math.max(0, ...kids) + 1).padStart(2, "0")}`;
      if (parent.postable) {
        parent.postable = false;
        for (const k of Object.keys(this.accMap.concepts)) if (this.accMap.concepts[k] === parent.code) this.accMap.concepts[k] = code;
        for (const [k, def] of CONCEPTS) if (def === parent.code && !this.accMap.concepts[k]) this.accMap.concepts[k] = code;
      }
      this.chart.push({ code, name, simple_name: input.simple_name?.trim() || null, nature: parent.nature, postable: true, parent_code: parent.code, archived: false, level: parent.level + 1 });
      this.chart.sort((a, b) => a.code.localeCompare(b.code, "es", { numeric: true }));
    }
    this.log("contabilidad.cuenta", "contabilidad", "plan");
    return this.ledgerAccounts();
  }
  async accountingMap(): Promise<AccountingMap> {
    this.require("contabilidad.ver");
    const r = resolveMap(this.accMap, this.chart);
    const groups = [...new Set([...this.cats.map((c) => c.group_name), ...Object.keys(DEFAULT_GROUPS)])].filter((g) => g !== "Otros").sort();
    return wait({ concepts: Object.fromEntries(CONCEPTS.map(([k]) => [k, r.concept(k)])), groups: Object.fromEntries(groups.map((g) => [g, r.group(g)])) });
  }
  async updateAccountingMap(m: AccountingMap): Promise<AccountingMap> {
    this.require("contabilidad.editar");
    for (const code of [...Object.values(m.concepts), ...Object.values(m.groups)]) if (!this.chart.some((a) => a.code === code && a.postable)) throw new AppError("validacion", `La cuenta ${code} no existe o es de agrupación: elige una cuenta de detalle.`);
    this.accMap = structuredClone(m);
    this.log("contabilidad.asignacion", "contabilidad", "plan");
    return this.accountingMap();
  }
  async journal(from: string, to: string): Promise<JournalEntry[]> { this.require("contabilidad.ver"); return wait(this.journalRange(from, to), 90); }
  async accountingPeriods(): Promise<PeriodRow[]> {
    this.require("contabilidad.ver");
    const auto = buildJournal(this.accFacts(), this.accMap, this.chart, addDays(this.today, -730), this.today);
    const by = new Map<string, [number, number]>();
    for (const e of auto) { const k = e.date.slice(0, 7), x = by.get(k) ?? [0, 0]; by.set(k, [x[0] + 1, x[1] + e.lines.reduce((a, l) => a + l.debit_minor, 0)]); }
    for (const k of this.closedPeriods.keys()) if (!by.has(k)) by.set(k, [0, 0]);
    if (!by.has(this.today.slice(0, 7))) by.set(this.today.slice(0, 7), [0, 0]);
    return wait([...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([period, [n, d]]) => {
      const c = this.closedPeriods.get(period);
      const sd = c ? c.entries.reduce((a, e) => a + e.lines.reduce((x, l) => x + l.debit_minor, 0), 0) : d;
      return { period, status: c ? "cerrado" : "abierto", entries: c ? c.entries.length : n, debit_minor: sd, changed: !!c && (sd !== d || c.entries.length !== n), current_debit_minor: d, closed_at: c?.at ?? null, closed_by: c?.by ?? null };
    }));
  }
  async closePeriod(period: string): Promise<PeriodRow[]> {
    this.require("contabilidad.editar");
    const [yy, mm] = period.split("-").map(Number);
    const end = new Date(Date.UTC(yy!, mm!, 0)).toISOString().slice(0, 10);
    if (period >= this.today.slice(0, 7)) throw new AppError("validacion", "Solo se cierran meses ya terminados.");
    if (this.closedPeriods.has(period)) throw new AppError("validacion", "Ese mes ya está cerrado.");
    const entries = buildJournal(this.accFacts(), this.accMap, this.chart, `${period}-01`, end).map((e) => ({ ...e, status: "contabilizado" as const }));
    this.closedPeriods.set(period, { at: new Date().toISOString(), by: this.me().display_name, entries });
    this.log("contabilidad.cierre", "periodo", period);
    return this.accountingPeriods();
  }
  async reopenPeriod(period: string, reason: string): Promise<PeriodRow[]> {
    this.require("contabilidad.editar");
    if (!reason.trim()) throw new AppError("validacion", "Escribe el motivo para reabrir el mes.");
    if (!this.closedPeriods.delete(period)) throw new AppError("validacion", "Ese mes no está cerrado.");
    this.log("contabilidad.reapertura", "periodo", period, reason.trim());
    return this.accountingPeriods();
  }
  async addManualEntry(input: ManualEntryInput): Promise<JournalEntry> {
    this.require("contabilidad.editar");
    if (!input.description.trim()) throw new AppError("validacion", "Escribe la glosa del asiento.");
    if (input.lines.length < 2) throw new AppError("validacion", "Un asiento lleva al menos 2 líneas.");
    input.lines.forEach((l, i) => {
      if (!this.chart.some((a) => a.code === l.account_code && a.postable)) throw new AppError("validacion", `Línea ${i + 1}: elige una cuenta de detalle.`);
      if ((l.debit_minor > 0) === (l.credit_minor > 0)) throw new AppError("validacion", `Línea ${i + 1}: anota el monto en el debe o en el haber.`);
    });
    const d = input.lines.reduce((a, l) => a + l.debit_minor, 0), c = input.lines.reduce((a, l) => a + l.credit_minor, 0);
    if (d !== c) throw new AppError("validacion", `El asiento no cuadra: debe ${formatCLP(d)} y haber ${formatCLP(c)}.`);
    if (this.closedPeriods.has(input.date.slice(0, 7))) throw new AppError("validacion", "Ese mes está cerrado: reábrelo para agregar asientos.");
    const e: JournalEntry = { key: uid("as"), date: input.date, reference: `AS-${String(this.manualEntries.filter((x) => !x.reference.endsWith("-R")).length + 1).padStart(6, "0")}`, description: input.description.trim(), origin: "manual", source_type: null, link: null, status: "contabilizado",
      lines: input.lines.map((l) => ({ account_code: l.account_code, account_name: this.chart.find((a) => a.code === l.account_code)!.name, debit_minor: l.debit_minor, credit_minor: l.credit_minor, memo: l.memo?.trim() || null })) };
    this.manualEntries.push(e);
    this.log("contabilidad.asiento", "asiento", e.reference);
    return wait(structuredClone(e));
  }
  async reverseManualEntry(u: string, reason: string): Promise<JournalEntry> {
    this.require("contabilidad.editar");
    if (!reason.trim()) throw new AppError("validacion", "Escribe el motivo de la reversa.");
    const e = this.manualEntries.find((x) => x.key === u);
    if (!e || e.status !== "contabilizado" || e.reference.endsWith("-R")) throw new AppError("validacion", "Solo se reversan asientos manuales vigentes.");
    e.status = "reversado";
    const r: JournalEntry = { ...e, key: uid("as"), date: this.closedPeriods.has(e.date.slice(0, 7)) ? this.today : e.date, reference: `${e.reference}-R`, description: `Reversa de ${e.reference}: ${reason.trim()}`, status: "contabilizado", lines: e.lines.map((l) => ({ ...l, debit_minor: l.credit_minor, credit_minor: l.debit_minor })) };
    this.manualEntries.push(r);
    this.log("contabilidad.reversa", "asiento", e.reference, reason.trim());
    return wait(structuredClone(r));
  }

  async customerInsights(): Promise<CustomerInsights> {
    this.require("ventas.ver");
    const rows = this.demoCustomerRows();
    const total = rows.reduce((a, r) => a + r.net_12m_minor, 0), top = rows.filter((r) => r.abc === "A").reduce((a, r) => a + r.net_12m_minor, 0);
    return wait({ costs_visible: true, total_net_12m_minor: total, top_share_ppm: total ? Math.round((top * 1e6) / total) : 0, rows }, 120);
  }

  /* ───────────── Clientes y productos ───────────── */

  async searchCustomers(query: string): Promise<Customer[]> {
    const q = norm(query.trim());
    const rows = q ? this.customers.filter((c) => norm(`${c.name} ${c.rut ?? ""} ${(c.rut ?? "").replace(/\D/g, "")} ${c.email ?? ""}`).includes(q)) : this.customers;
    return wait([...rows].sort((a, b) => a.name.localeCompare(b.name, "es")), 40);
  }
  async customer(u: string): Promise<CustomerDetail> {
    const c = this.customers.find((x) => x.uid === u);
    if (!c) throw new AppError("no_encontrado", "No encontramos ese cliente.");
    const own = this.sales.filter((s) => s.customer_uid === u && s.commercial_state !== "anulada" && s.commercial_state !== "borrador").sort((a, b) => b.issue_date.localeCompare(a.issue_date));
    const dates = [...new Set(own.map((s) => s.issue_date))].sort();
    let gaps = 0;
    for (let i = 1; i < dates.length; i++) gaps += daysBetween(dates[i - 1]!, dates[i]!);
    return wait({
      ...c, sales_count: own.length, revenue_minor: own.reduce((a, s) => a + s.totals.total_minor, 0),
      receivable_minor: own.reduce((a, s) => a + s.totals.total_minor - this.paid(s), 0), last_sale_date: own[0]?.issue_date ?? null,
      avg_days_between: dates.length > 1 ? Math.round(gaps / (dates.length - 1)) : null, recent: own.slice(0, 8).map((s) => this.summary(s)),
    });
  }
  private customerFields(input: NewCustomer, selfUid?: string): Omit<Customer, "id" | "uid" | "created_at"> {
    if (!input.name.trim()) throw new AppError("nombre", "El nombre del cliente es obligatorio.");
    let rut: string | null = null;
    if (input.rut?.trim()) {
      const clean = input.rut.replace(/[.\s]/g, "").toUpperCase();
      const m = /^(\d{1,8})-?([\dK])$/.exec(clean);
      if (!m || rutDv(Number(m[1])) !== m[2]) throw new AppError("rut", "El RUT no es válido: revisa el dígito verificador.");
      rut = `${m[1]}-${m[2]}`;
      if (this.customers.some((c) => c.rut === rut && c.uid !== selfUid)) throw new AppError("rut_duplicado", "Ya existe un cliente con ese RUT.");
    }
    if (input.email?.trim() && !input.email.includes("@")) throw new AppError("correo", "El correo no tiene un formato válido.");
    if (input.invoice_email?.trim() && !input.invoice_email.includes("@")) throw new AppError("correo", "El correo para facturas no tiene un formato válido.");
    const dte = (input.dte_email ?? "").toLowerCase().split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const badDte = dte.find((e) => !/^\S+@\S+\.\S+$/.test(e));
    if (badDte) throw new AppError("correo", `La casilla para el XML no es un correo válido: ${badDte}`);
    const days = input.payment_terms_days ?? 0;
    if (days < 0 || days > 365) throw new AppError("validacion", "Los días de crédito van de 0 a 365.");
    if ((input.credit_limit_minor ?? 0) < 0) throw new AppError("validacion", "El cupo de crédito no puede ser negativo.");
    if ((input.credit_conditions ?? "").trim().length > 2000) throw new AppError("validacion", "Las condiciones del crédito admiten hasta 2.000 caracteres.");
    const t = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
    return {
      name: input.name.trim(), rut, email: input.email?.trim() || null, phone: input.phone?.trim() || null,
      kind: input.kind === "empresa" ? "empresa" : "persona", trade_name: t(input.trade_name), business_activity: t(input.business_activity),
      address: t(input.address), commune: t(input.commune), city: t(input.city), region: t(input.region), contact_name: t(input.contact_name),
      invoice_email: t(input.invoice_email), payment_terms_days: days, credit_limit_minor: input.credit_limit_minor ?? null, notes: t(input.notes),
      credit_enabled: !!input.credit_enabled, credit_conditions: t(input.credit_conditions), preferred: !!input.preferred,
      requires_po: !!input.requires_po, dte_email: dte.join(", ") || null,
    };
  }
  async addCustomer(input: NewCustomer): Promise<Customer> {
    this.require("clientes.editar");
    const c: Customer = { id: this.customers.length + 1, uid: uid("cli"), ...this.customerFields(input), created_at: now() };
    this.customers.push(c);
    this.log("cliente.crear", "cliente", c.uid);
    return wait(c);
  }
  async updateCustomer(u: string, input: NewCustomer): Promise<Customer> {
    this.require("clientes.editar");
    const c = this.customers.find((x) => x.uid === u);
    if (!c) throw new AppError("no_encontrado", "No encontramos ese cliente.");
    Object.assign(c, this.customerFields(input, u));
    this.log("cliente.editar", "cliente", c.uid);
    return wait({ ...c });
  }
  async customerCredit(u: string): Promise<CustomerCredit> {
    const c = this.customers.find((x) => x.uid === u);
    if (!c) throw new AppError("no_encontrado", "No encontramos ese cliente.");
    const t = this.today;
    const own = this.dues().rec.filter((d) => this.sales.find((s) => `/ventas/${s.uid}` === d.link)?.customer_uid === u);
    const debt = own.reduce((a, d) => a + d.pending_minor, 0);
    const overdue = own.filter((d) => d.due_date < t).reduce((a, d) => a + d.pending_minor, 0);
    const rows = (this.creditDocs.get(u) ?? []).map((r) => ({ ...r, file_name: r.attachment_uid ? this.files.find((f) => f.uid === r.attachment_uid)?.file_name ?? null : null }));
    return wait(buildCredit(c, rows, debt, overdue, t));
  }
  async saveCreditDoc(u: string, kind: string, input: CreditDocInput): Promise<CustomerCredit> {
    this.require("clientes.editar");
    if (!this.customers.some((x) => x.uid === u)) throw new AppError("no_encontrado", "No encontramos ese cliente.");
    if (!DOC_KINDS.some((k) => k.code === kind)) throw new AppError("validacion", "Tipo de documento no válido.");
    const att = input.attachment_uid || null;
    const f = att ? this.files.find((x) => x.uid === att && !x.archived) : null;
    if (att && !f) throw new AppError("no_encontrado", "No encontramos el documento adjunto.");
    if ((input.note ?? "").trim().length > 1000) throw new AppError("validacion", "La nota admite hasta 1.000 caracteres.");
    if (f && !f.links.includes(`cliente:${u}`)) f.links.push(`cliente:${u}`);
    const list = (this.creditDocs.get(u) ?? []).filter((r) => r.kind !== kind);
    list.push({ kind, status: input.status || "pendiente", attachment_uid: att, file_name: null, issued_on: input.issued_on || null, verified_on: input.verified_on || null, note: input.note?.trim() || null });
    this.creditDocs.set(u, list);
    this.log("cliente.credito_documento", "cliente", u, kind);
    return this.customerCredit(u);
  }
  async exportCustomerFolder(_u: string): Promise<{ folder: string; files: number } | null> {
    throw new AppError("demo", "En la demostración no se crean carpetas. En el programa instalado se crea una carpeta por cliente con sus documentos.");
  }
  async searchProducts(query: string): Promise<Product[]> {
    const q = norm(query.trim());
    const words = q.split(/\s+/).filter(Boolean);
    const rows = words.length ? this.products.filter((p) => { const h = norm(`${p.name} ${p.sku} ${this.catName(p.category_uid) ?? ""} ${p.extra_category_uids.map((c) => this.catName(c)).join(" ")}`); return words.every((w) => h.includes(w)); }) : this.products;
    return wait(rows.map((p) => this.prodView(p)), 30);
  }
  private extraCats(uids: string[]): string[] {
    if (uids.length > 20) throw new AppError("validacion", "Un producto puede tener hasta 20 categorías.");
    return [...new Set(uids.filter(Boolean).map((u) => this.checkCat(u)!))];
  }
  private catName(u: string | null): string | null { return u ? this.pcats.find((c) => c.uid === u)?.name ?? null : null; }
  /** Producto con los datos derivados (nombre de la categoría y si tiene movimientos). */
  private policy(v: string | undefined | null): StockPolicy | null {
    if (!v) return null;
    if (!["general", "bloquear", "vender", "reservar"].includes(v)) throw new AppError("validacion", "Regla de stock no válida.");
    return v as StockPolicy;
  }
  private prodView(p: Product): Product {
    const extras = p.extra_category_uids.filter((c) => this.pcats.some((k) => k.uid === c) && c !== p.category_uid)
      .sort((a, b) => (this.catName(a) ?? "").localeCompare(this.catName(b) ?? "", "es"));
    return { ...p, category: this.catName(p.category_uid), extra_category_uids: extras, extra_categories: extras.map((c) => this.catName(c)!),
      has_movements: this.moves.some((m) => m.product_uid === p.uid) };
  }
  private checkCat(u: string | null | undefined): string | null {
    if (!u) return null;
    if (!this.pcats.some((c) => c.uid === u)) throw new AppError("no_encontrado", "No encontramos esa categoría.");
    return u;
  }
  private sheetCost(sheet: CostSheet | null | undefined): { e4: number; sheet: CostSheet } | null {
    if (!costSheetUsed(sheet)) return null;
    const s = { ...sheet!, currency: (sheet!.currency || "CLP").toUpperCase() };
    s.currency_digits = s.currency === "CLP" ? 0 : CURRENCY_DIGITS[s.currency] ?? 2;
    const r = computeCostSheet(s, this.taxPpm());
    if (r.total === 0) throw new AppError("costo", r.notes[0] ?? "El costo avanzado quedó en cero.");
    return { e4: r.unit_cost_e4, sheet: s };
  }
  async productCategories(): Promise<ProductCategory[]> {
    return wait(this.pcats.map((c) => ({ ...c, product_count: this.products.filter((p) => p.category_uid === c.uid || p.extra_category_uids.includes(c.uid)).length })).sort((a, b) => a.name.localeCompare(b.name, "es")));
  }
  async saveCategory(u: string | null, name: string): Promise<ProductCategory[]> {
    this.require("productos.editar");
    const n = name.trim();
    if (!n || n.length > 80) throw new AppError("nombre", "El nombre de la categoría es obligatorio (hasta 80 caracteres).");
    if (this.pcats.some((c) => c.uid !== u && norm(c.name) === norm(n))) throw new AppError("duplicado", "Ya existe una categoría con ese nombre.");
    if (u) {
      const c = this.pcats.find((x) => x.uid === u);
      if (!c) throw new AppError("no_encontrado", "No encontramos esa categoría.");
      c.name = n;
      this.log("categoria.renombrar", "categoria", u);
    } else {
      const c = { uid: uid("cat"), name: n, product_count: 0 };
      this.pcats.push(c);
      this.log("categoria.crear", "categoria", c.uid);
    }
    return this.productCategories();
  }
  async deleteCategory(u: string): Promise<ProductCategory[]> {
    this.require("productos.editar");
    this.checkCat(u);
    this.pcats = this.pcats.filter((c) => c.uid !== u);
    for (const p of this.products) {
      p.extra_category_uids = p.extra_category_uids.filter((c) => c !== u);
      if (p.category_uid === u) {
        const next = [...p.extra_category_uids].sort((a, b) => (this.catName(a) ?? "").localeCompare(this.catName(b) ?? "", "es"))[0] ?? null;
        p.category_uid = next;
        p.extra_category_uids = p.extra_category_uids.filter((c) => c !== next);
      }
    }
    this.log("categoria.eliminar", "categoria", u);
    return this.productCategories();
  }
  async assignCategory(productUids: string[], categoryUid: string | null): Promise<ProductCategory[]> {
    this.require("productos.editar");
    const cat = this.checkCat(categoryUid);
    for (const u of productUids) {
      const p = this.products.find((x) => x.uid === u);
      if (!p) throw new AppError("no_encontrado", "No encontramos ese producto.");
      // Agregar: sin categoría queda como principal; con otra, se suma.
      if (cat === null) p.category_uid = null;
      else if (!p.category_uid) p.category_uid = cat;
      else if (p.category_uid !== cat && !p.extra_category_uids.includes(cat)) p.extra_category_uids = [...p.extra_category_uids, cat];
    }
    this.log("categoria.asignar", "categoria", cat ?? "sin categoría");
    return this.productCategories();
  }
  private refKinds: { id: number; label: string }[] = [];
  async referenceKinds(): Promise<ReferenceKind[]> {
    this.require("ventas.ver");
    const base = REFERENCE_KINDS.filter((k) => k.value !== "OTRO").map((k) => ({ code: k.value, label: k.label, custom_id: null }));
    const own = [...this.refKinds].sort((a, b) => a.label.localeCompare(b.label, "es")).map((k) => ({ code: `${CUSTOM_KIND_PREFIX}${k.label}`, label: k.label, custom_id: k.id }));
    return wait([...base, ...own, { code: "OTRO", label: "Otro", custom_id: null }]);
  }
  async addReferenceKind(label: string): Promise<ReferenceKind[]> {
    this.require("ventas.crear");
    const l = label.trim();
    if (!l || l.length > 40) throw new AppError("validacion", "Escribe el nombre del tipo (hasta 40 caracteres).");
    if (REFERENCE_KINDS.some((k) => norm(k.label) === norm(l)) || this.refKinds.some((k) => norm(k.label) === norm(l))) throw new AppError("duplicado", "Ese tipo ya existe.");
    this.refKinds.push({ id: Math.max(0, ...this.refKinds.map((k) => k.id)) + 1, label: l });
    this.log("referencia.tipo", "tipo_referencia", l);
    return this.referenceKinds();
  }
  async archiveReferenceKind(id: number): Promise<ReferenceKind[]> {
    this.require("ventas.crear");
    if (!this.refKinds.some((k) => k.id === id)) throw new AppError("no_encontrado", "No encontramos ese tipo de referencia.");
    this.refKinds = this.refKinds.filter((k) => k.id !== id);
    return this.referenceKinds();
  }
  async removeProductCategory(productUid: string, categoryUid: string): Promise<ProductCategory[]> {
    this.require("productos.editar");
    const p = this.products.find((x) => x.uid === productUid);
    if (!p) throw new AppError("no_encontrado", "No encontramos ese producto.");
    p.extra_category_uids = p.extra_category_uids.filter((c) => c !== categoryUid);
    if (p.category_uid === categoryUid) { p.category_uid = p.extra_category_uids[0] ?? null; p.extra_category_uids = p.extra_category_uids.slice(1); }
    this.log("categoria.quitar", "producto", productUid);
    return this.productCategories();
  }
  async updateProduct(u: string, patch: ProductPatch): Promise<Product> {
    this.require("productos.editar");
    const p = this.products.find((x) => x.uid === u);
    if (!p) throw new AppError("no_encontrado", "No encontramos ese producto.");
    if (!patch.name.trim()) throw new AppError("nombre", "El nombre del producto es obligatorio.");
    if (!patch.sku.trim()) throw new AppError("codigo", "El código es obligatorio.");
    if (this.products.some((x) => x.uid !== u && x.sku.toLowerCase() === patch.sku.trim().toLowerCase())) throw new AppError("duplicado", "Ya existe un producto con ese código.");
    const category_uid = this.checkCat(patch.category_uid);
    const extras = patch.extra_category_uids == null ? p.extra_category_uids : this.extraCats(patch.extra_category_uids);
    const sheet = this.sheetCost(patch.cost_sheet);
    const moved = this.moves.some((m) => m.product_uid === p.uid);
    if (sheet) {
      p.cost_sheet = sheet.sheet;
      if (!moved) p.cost_e4 = sheet.e4;
    } else {
      if (patch.cost_sheet !== undefined) p.cost_sheet = null;
      if (patch.cost_minor != null && patch.cost_minor * 10_000 !== p.cost_e4) {
        if (moved) throw new AppError("regla", "El producto ya tiene movimientos de stock: su costo promedio lo mueven las compras y los ajustes.");
        p.cost_e4 = patch.cost_minor * 10_000;
      }
    }
    Object.assign(p, { name: patch.name.trim(), sku: patch.sku.trim(), unit: patch.unit, price_minor: patch.price_minor, taxable: patch.taxable, min_milli: patch.min_milli, category_uid, extra_category_uids: extras.filter((c) => c !== category_uid) });
    const pol = this.policy(patch.stock_policy);
    if (pol && p.kind === "producto") p.stock_policy = pol;
    this.log("producto.editar", "producto", p.uid);
    return wait(this.prodView(p));
  }
  async addProduct(input: NewProduct): Promise<Product> {
    if (!input.name.trim()) throw new AppError("nombre", "El nombre del producto es obligatorio.");
    const sheet = this.sheetCost(input.cost_sheet);
    const p: Product = {
      uid: uid("pro"), sku: input.sku?.trim() || `P-${this.products.length + 1}`, name: input.name.trim(), unit: input.unit || "un", kind: input.kind,
      price_minor: input.price_minor, cost_e4: sheet ? sheet.e4 : (input.cost_minor ?? 0) * 10_000, on_hand_milli: input.kind === "producto" ? Math.max(0, input.initial_stock_milli ?? 0) : 0, min_milli: 0, taxable: input.taxable ?? true,
      category_uid: this.checkCat(input.category_uid), category: null, extra_category_uids: [], extra_categories: [], cost_sheet: sheet?.sheet ?? null, has_movements: false,
      stock_policy: input.kind === "producto" ? this.policy(input.stock_policy) ?? "general" : "general",
    };
    p.extra_category_uids = this.extraCats(input.extra_category_uids ?? []).filter((c) => c !== p.category_uid);
    this.products.push(p);
    if (p.on_hand_milli > 0) this.mv(p.uid, p.on_hand_milli, "inicial", "Stock inicial", "AJU", null, "Stock inicial", this.today, p.cost_e4);
    this.log("producto.crear", "producto", p.uid);
    return wait(this.prodView(p));
  }

  /* ───────────── Ventas ───────────── */

  async listQuotes(query = ""): Promise<QuoteSummary[]> {
    const q = norm(query);
    return wait(this.quotes.map((x) => this.quoteSummary(x)).filter((x) => !q || norm(`${x.number} ${x.customer_name}`).includes(q)).sort((a, b) => b.number.localeCompare(a.number)));
  }
  async quote(u: string): Promise<QuoteDetail> { return wait(this.quoteDetail(this.findQuote(u))); }
  async saveQuote(input: QuoteInput, u?: string): Promise<QuoteDetail> {
    this.validateLines(input.lines);
    if (!input.customer_uid && !input.prospect_name?.trim()) throw new AppError("cliente", "Elige un cliente o escribe el nombre del interesado.");
    if (u) {
      const q = this.findQuote(u);
      if (q.status === "convertida" || q.status === "anulada") throw new AppError("bloqueada", "Esta cotización ya no se puede modificar.");
      Object.assign(q, { customer_uid: input.customer_uid, prospect_name: input.prospect_name ?? null, issue_date: input.issue_date, valid_until: input.valid_until, lines: computeLines(input.lines), totals: computeTotals(input.lines, this.taxPpm()), notes: input.notes ?? null });
      this.log("cotizacion.editar", "cotizacion", q.number);
      return wait(this.quoteDetail(q));
    }
    const q = this.makeQuote(input.customer_uid, input.prospect_name ?? null, input.issue_date, input.lines);
    q.valid_until = input.valid_until;
    q.notes = input.notes ?? null;
    this.quotes.push(q);
    this.log("cotizacion.crear", "cotizacion", q.number);
    return wait(this.quoteDetail(q));
  }
  async setQuoteStatus(u: string, status: "enviada" | "aceptada" | "rechazada" | "anulada"): Promise<QuoteDetail> {
    const q = this.findQuote(u);
    if (q.status === "convertida") throw new AppError("bloqueada", "La cotización ya se convirtió en venta.");
    q.status = status;
    this.log("cotizacion.estado", "cotizacion", q.number);
    return wait(this.quoteDetail(q));
  }
  async convertQuote(u: string): Promise<SaleDetail> {
    const q = this.findQuote(u);
    if (q.status === "convertida") throw new AppError("ya_convertida", "Esta cotización ya se convirtió en venta.");
    if (q.status === "anulada" || q.status === "rechazada") throw new AppError("estado", "Una cotización anulada o rechazada no se puede convertir.");
    const input: LineInput[] = q.lines.map(({ product_uid, description, qty_milli, unit_price_minor, discount_ppm, taxable }) => ({ product_uid, description, qty_milli, unit_price_minor, discount_ppm, taxable }));
    const s = this.makeSale("VEN", q.customer_uid, this.today, input, q.uid);
    s.commercial_state = "aceptada";
    s.timeline = [{ at: now(), text: `Creada desde ${q.number} sin volver a digitar` }];
    q.status = "convertida";
    q.sale_uid = s.uid;
    this.sales.push(s);
    this.log("cotizacion.convertir", "cotizacion", q.number);
    return wait(this.detail(s));
  }
  async listSales(filter: SaleFilter): Promise<SaleSummary[]> {
    const q = norm(filter.query ?? "");
    let rows = this.sales.map((s) => this.summary(s));
    if (q) rows = rows.filter((s) => norm(`${s.number} ${s.customer_name}`).includes(q));
    switch (filter.view) {
      case "por_cobrar": rows = rows.filter((s) => (s.commercial_state === "efectuada" || s.commercial_state === "cerrada") && s.payment_state !== "pagada"); break;
      case "pendientes_doc": rows = rows.filter((s) => s.documentation_state === "pendiente" && (s.commercial_state === "efectuada" || s.commercial_state === "cerrada") && !s.guide && !s.ml_full); break;
      case "borradores": rows = rows.filter((s) => ["borrador", "cotizada", "aceptada"].includes(s.commercial_state)); break;
      case "anuladas": rows = rows.filter((s) => s.commercial_state === "anulada"); break;
      // Una anulada no se mezcla con las vigentes, salvo que se busque por su número exacto.
      default: rows = rows.filter((s) => s.commercial_state !== "anulada" || norm(s.number) === q);
    }
    return wait(rows.sort((a, b) => b.issue_date.localeCompare(a.issue_date) || b.number.localeCompare(a.number)), 50);
  }
  async sale(u: string): Promise<SaleDetail> { return wait(this.detail(this.findSale(u))); }
  async saleByRef(reference: string): Promise<SaleDetail | null> {
    const q = reference.trim(), low = norm(q);
    const exact = this.sales.find((s) => s.uid === q || norm(s.number) === low);
    if (exact) return wait(this.detail(exact));
    const folio = q.replace(/\D/g, ""), word = low.replace(/[^a-z]+/g, " ").replace(/\b(n|no|nro|folio|numero|de|la|electronica|exenta)\b/g, " ").trim().replace(/\s+/g, " ");
    if (!folio) return wait(null);
    if (word === "nc" || word === "nota credito") { const n = this.creditList.find((x) => String(x.folio) === folio); return wait(n ? this.detail(this.findSale(n.sale_uid)) : null); }
    const kind = ["", "factura", "fe", "fac"].includes(word) ? /^factura/i : ["boleta", "be", "bol"].includes(word) ? /^boleta/i : null;
    if (!kind) return wait(null);
    const hits = this.sales.filter((s) => s.external_ref?.external_number === folio && kind.test(s.external_ref.doc_kind ?? ""));
    const s = hits.find((x) => x.commercial_state !== "anulada") ?? hits[0];
    return wait(s ? this.detail(s) : null);
  }
  async saveSale(input: SaleInput, u?: string): Promise<SaleDetail> {
    this.validateLines(input.lines);
    if (u) {
      const s = this.findSale(u);
      if (!["borrador", "cotizada", "aceptada"].includes(s.commercial_state)) throw new AppError("bloqueada", "Una venta efectuada no se modifica: anúlala o registra una devolución.");
      Object.assign(s, { customer_uid: input.customer_uid, issue_date: input.issue_date, lines: computeLines(input.lines), totals: computeTotals(input.lines, this.taxPpm()), notes: input.notes ?? null, terms: normalizeTerms(input.terms, input.issue_date) });
      this.agree(s);
      this.log("venta.editar", "venta", s.number);
      return wait(this.detail(s));
    }
    const terms = normalizeTerms(input.terms, input.issue_date);
    // El cliente que compra con orden de compra queda recordado.
    if (terms?.references.some((r) => r.kind === "801")) { const c = this.customers.find((x) => x.uid === input.customer_uid); if (c) c.requires_po = true; }
    const s = this.makeSale(input.doc_type, input.customer_uid, input.issue_date, input.lines, null);
    s.notes = input.notes ?? null;
    s.terms = terms;
    this.agree(s);
    this.sales.push(s);
    this.log("venta.crear", "venta", s.number);
    return wait(this.detail(s));
  }
  /** Total que pagó el comprador: solo corrige redondeo, como el programa. */
  private agree(s: SaleRec): void {
    const total = s.terms?.agreed_total, tax = this.taxPpm() ?? 0;
    if (!total || !tax || Math.abs(total - s.totals.total_minor) > s.lines.reduce((a, l) => a + Math.trunc(l.qty_milli / 1000) + 1, 0) + 1) return;
    const net = Math.round(((total - s.totals.exempt_minor) * 1_000_000) / (1_000_000 + tax));
    s.totals = { ...s.totals, net_minor: net, tax_minor: total - s.totals.exempt_minor - net, total_minor: total };
  }
  async guideStatus(u: string): Promise<GuideStatus> {
    const s = await this.sale(u);
    const kind = s.terms?.transfer_kind ?? 1;
    const guide = s.terms?.document === "guia";
    const moves = [1, 2, 3, 4, 8, 9].includes(kind);
    return { is_guide: guide, transfer_kind: kind, moves_stock: guide && moves, folio: null, folio_date: null, invoice_uid: null, invoice_number: null, invoiceable: guide && [1, 2, 3, 6, 9].includes(kind), invoice_moves_stock: guide && !moves };
  }
  async invoiceFromGuide(): Promise<SaleDetail> {
    throw new AppError("validacion", "En la demostración no se emiten guías en el SII: la factura de una guía se hace con la guía ya emitida.");
  }
  async effectSale(u: string, input: EffectInput): Promise<SaleDetail> {
    const s = this.findSale(u);
    if (!["borrador", "cotizada", "aceptada"].includes(s.commercial_state)) throw new AppError("estado", "Esta venta ya fue efectuada o anulada.");
    if (input.mode === "credito" && !s.customer_uid) throw new AppError("credito", "Para vender a crédito elige un cliente: necesitamos saber quién te debe.");
    if (input.mode === "credito" && !input.due_date) throw new AppError("vencimiento", "Indica la fecha en que te pagarán.");
    const wh = this.defWh().uid;
    const short = s.lines.filter((l) => {
      const p = this.products.find((x) => x.uid === l.product_uid);
      if (!p || p.kind !== "producto") return false;
      const check = p.stock_policy === "bloquear" || (p.stock_policy === "general" && !this.allowNegative);
      return check && this.whQty(p.uid, wh) - this.committed(p.uid) < l.qty_milli;
    });
    if (short.length) throw new AppError("sin_stock", `No hay stock suficiente en la bodega principal: ${short.map((l) => l.description).join(", ")}. Registra la compra o un ajuste, o en la ficha del producto elige vender sin stock o tomar reservas.`);
    let reserved = 0;
    for (const l of s.lines) {
      const p = this.products.find((x) => x.uid === l.product_uid);
      if (!p || p.kind !== "producto") continue;
      l.unit_cost_e4 = p.cost_e4;
      if (p.stock_policy === "reservar") {
        this.resv.push({ id: this.resv.length + 1, sale_uid: s.uid, line_no: l.line_no, product_uid: p.uid, wh, qty: l.qty_milli, dispatched: 0, status: "activa" });
        reserved++;
        continue;
      }
      p.on_hand_milli -= l.qty_milli; this.mv(p.uid, -l.qty_milli, "salida", s.number, s.doc_type, s.uid, null, s.issue_date);
    }
    s.cost_minor = this.costOf(s.lines);
    s.commercial_state = "efectuada";
    s.payment_method = input.mode === "credito" ? "Crédito" : input.method;
    s.due_date = input.mode === "credito" ? input.due_date : null;
    s.documentation_state = this.biz.documentation_reminder ? "pendiente" : "no_aplica";
    s.timeline.push({ at: now(), text: "Venta efectuada: se descontó stock y se fijaron costo y margen" });
    if (reserved) s.timeline.push({ at: now(), text: `${reserved} ${reserved === 1 ? "producto queda" : "productos quedan"} por despachar: se descuenta del stock al despachar (Inventario → Por despachar)` });
    if (input.mode === "contado") {
      const acc = this.accountFor(input.account_uid, input.method);
      const pnum = this.next("PAG");
      this.payAcc[pnum] = acc;
      const payDate = s.terms?.payment === "transferencia" && s.terms.transfer_date && input.method.startsWith("Transferencia") ? s.terms.transfer_date : this.today;
      s.payments.push({ number: pnum, date: payDate, amount_minor: s.totals.total_minor, method: input.method });
      s.timeline.push({ at: now(), text: `Pago registrado (${input.method})` });
    } else {
      s.timeline.push({ at: now(), text: "Queda en Dinero que te deben" });
    }
    if (s.documentation_state === "pendiente") s.timeline.push({ at: now(), text: "Pendiente de documentación tributaria" });
    this.autoClose(s);
    this.log("venta.efectuar", "venta", s.number);
    return wait(this.detail(s), 150);
  }
  async registerPayment(u: string, amount: number, method: string, date: string, accountUid?: string): Promise<SaleDetail> {
    const s = this.findSale(u);
    if (s.commercial_state !== "efectuada") throw new AppError("estado", "Solo se registran pagos de ventas efectuadas.");
    const due = s.totals.total_minor - this.paid(s);
    if (amount <= 0) throw new AppError("monto", "El monto debe ser mayor que cero.");
    if (amount > due) throw new AppError("monto", `El pago supera el saldo pendiente.`);
    const acc = this.accountFor(accountUid, method);
    const pnum = this.next("PAG");
    this.payAcc[pnum] = acc;
    s.payments.push({ number: pnum, date, amount_minor: amount, method });
    s.timeline.push({ at: now(), text: amount === due ? `Pago final registrado (${method})` : `Abono registrado (${method})` });
    this.autoClose(s);
    this.log("pago.registrar", "venta", s.number);
    return wait(this.detail(s));
  }
  async markDocumented(u: string, ref: ExternalRefInput): Promise<SaleDetail> {
    const s = this.findSale(u);
    if (s.commercial_state === "anulada" || s.commercial_state === "borrador") throw new AppError("estado", "Solo se documentan ventas efectuadas.");
    s.documentation_state = "documentada";
    s.external_ref = { doc_kind: ref.doc_kind || null, external_number: ref.external_number || null, issue_date: ref.issue_date || null, observation: ref.observation || null, marked_at: now() };
    s.timeline.push({ at: now(), text: `Marcada como documentada${ref.doc_kind ? ` · ${ref.doc_kind}` : ""}${ref.external_number ? ` Nº ${ref.external_number}` : ""}` });
    this.autoClose(s);
    this.log("venta.documentar", "venta", s.number);
    return wait(this.detail(s));
  }
  async importHistoricalSales(items: HistoricalSale[]): Promise<HistoricalReport> {
    this.require("ventas.crear");
    if (items.length > 100) throw new AppError("validacion", "Se importan hasta 100 documentos por vez.");
    const rep: HistoricalReport = { imported: 0, updated: 0, skipped: 0, errors: 0, customers_created: 0, results: [] };
    const key = (r: string | null | undefined) => (r ?? "").replace(/[.\s]/g, "").toUpperCase();
    for (const it of items) {
      const kind = it.doc_kind.trim();
      const folio = it.number.trim();
      const dup = this.sales.find((x) => x.external_ref?.doc_kind?.toLowerCase() === kind.toLowerCase() && x.external_ref?.external_number === folio);
      if (dup) {
        const reopen = !!it.due_date && dup.historical && !dup.receivable && dup.commercial_state !== "anulada" && !it.void_reason;
        const fill = !dup.terms && !!it.terms;
        if (reopen || fill) {
          if (it.terms) dup.terms = it.terms;
          if (reopen) {
            dup.receivable = true; dup.commercial_state = "efectuada"; dup.due_date = it.due_date ?? null;
            dup.terms = { ...(dup.terms ?? it.terms ?? EMPTY_TERMS), payment: "credito", due_date: it.due_date ?? null };
          }
          rep.updated = (rep.updated ?? 0) + 1;
          rep.results.push({ number: folio, status: "actualizada", sale_uid: dup.uid, sale_number: dup.number, message: reopen ? `queda por cobrar, vence el ${it.due_date}` : "condiciones completadas" });
        } else {
          rep.skipped++; rep.results.push({ number: folio, status: "ya_existia", sale_uid: dup.uid, sale_number: dup.number, message: null });
        }
        continue;
      }
      const sum = it.lines.reduce((a, l) => a + l.net_minor, 0);
      const exempt = it.exempt_minor ?? 0;
      if (!it.lines.length || Math.abs(sum - (it.net_minor + exempt)) > 5 || Math.abs(it.net_minor + exempt + it.tax_minor - it.total_minor) > 5) {
        rep.errors++; rep.results.push({ number: folio, status: "error", sale_uid: null, sale_number: null, message: `los montos no cuadran (líneas ${sum}, neto ${it.net_minor}, IVA ${it.tax_minor}, total ${it.total_minor})` }); continue;
      }
      let customer_uid: string | null = null;
      if (it.customer?.name) {
        const found = it.customer.rut ? this.customers.find((c) => key(c.rut) === key(it.customer!.rut)) : this.customers.find((c) => !c.rut && c.name.toLowerCase() === it.customer!.name.toLowerCase());
        if (found) customer_uid = found.uid;
        else {
          const c: Customer = { id: this.customers.length + 1, uid: uid("cli"), ...this.customerFields({ name: it.customer.name, rut: it.customer.rut ?? undefined, email: it.customer.email ?? undefined, business_activity: it.customer.business_activity ?? null, address: it.customer.address ?? null, commune: it.customer.commune ?? null, city: it.customer.city ?? null }), created_at: now() };
          this.customers.push(c); customer_uid = c.uid; rep.customers_created++;
        }
      }
      let cost = 0;
      const lines: Line[] = it.lines.map((l, i) => {
        const p = l.product_sku ? this.products.find((x) => x.sku === l.product_sku) : undefined;
        const gross = Math.round((l.qty_milli * l.unit_price_minor) / 1000);
        const unitCost = p ? p.cost_e4 : null;
        if (unitCost !== null) cost += Math.round((unitCost * l.qty_milli) / 10_000_000);
        return { line_no: i + 1, product_uid: p?.uid ?? null, description: l.description, qty_milli: l.qty_milli, unit_price_minor: l.unit_price_minor,
          discount_ppm: gross > 0 ? Math.round(((gross - l.net_minor) * 1_000_000) / gross) : 0, taxable: l.taxable !== false, net_minor: l.net_minor,
          discount_minor: Math.max(0, gross - l.net_minor), unit_cost_e4: unitCost };
      });
      const voided = it.void_reason?.trim() || null;
      const documented = it.documented !== false;
      const due = !voided && it.due_date ? it.due_date : null;
      const prefix = /gu/i.test(kind) ? "GD" : /bolet/i.test(kind) ? "BE" : "FE";
      const s: SaleRec = {
        uid: uid("ven"), doc_type: "VEN", number: `${prefix}-${folio}`, customer_uid, issue_date: it.issue_date, due_date: due,
        commercial_state: voided ? "anulada" : documented && !due ? "cerrada" : "efectuada", documentation_state: documented ? "documentada" : "pendiente",
        lines, totals: { net_minor: it.net_minor, exempt_minor: exempt, discount_minor: lines.reduce((a, l) => a + l.discount_minor, 0), tax_minor: it.tax_minor, total_minor: it.total_minor },
        cost_minor: voided ? 0 : cost, payment_method: it.payment_terms ?? null,
        notes: `Importada como historial desde ${kind} Nº ${folio}: no movió stock ni dinero en NÚCLEO.${it.payment_terms ? ` Forma de pago: ${it.payment_terms}.` : ""}`,
        quote_uid: null, payments: [], external_ref: { doc_kind: kind, external_number: folio, issue_date: it.issue_date, observation: it.references ?? null, marked_at: now() },
        void_reason: voided, timeline: [{ at: now(), text: `Importada como historial: ${kind} Nº ${folio}` }],
        terms: due ? { ...(it.terms ?? EMPTY_TERMS), payment: "credito", due_date: due } : it.terms ?? null, historical: true, receivable: !!due,
      };
      this.sales.push(s);
      this.log("venta.historial", "venta", s.number);
      rep.imported++; rep.results.push({ number: folio, status: "importada", sale_uid: s.uid, sale_number: s.number, message: null });
    }
    return wait(rep);
  }
  async setDocumentationNotApplicable(u: string): Promise<SaleDetail> {
    const s = this.findSale(u);
    s.documentation_state = "no_aplica";
    s.timeline.push({ at: now(), text: "Documentación tributaria: no aplica" });
    this.autoClose(s);
    this.log("venta.no_aplica", "venta", s.number);
    return wait(this.detail(s));
  }
  async voidSale(u: string, reason: string, money?: VoidMoney | null): Promise<SaleDetail> {
    const s = this.findSale(u);
    if (!reason.trim()) throw new AppError("motivo", "Escribe el motivo de la anulación: queda en la auditoría.");
    if (s.commercial_state === "anulada") throw new AppError("estado", "La venta ya está anulada.");
    let texts: string[] = [];
    if (s.payments.length) {
      if (!money) throw new AppError("validacion", `${s.number} tiene cobros por ${formatCLP(s.payments.reduce((a, p) => a + p.amount_minor, 0))} (${s.payments.map((p) => p.number).join(", ")}): di qué pasa con ese dinero. Se anulan (nunca llegó), se devuelven, quedan a favor del cliente o pagan otra venta.`);
      texts = this.settleMoney(s, s.payments, [], money, reason.trim());
      s.payments = [];
    }
    for (const e of this.ships) if (e.sale_uid === s.uid && !e.voided_at && isOpenShipment(e)) Object.assign(e, { voided_at: now(), void_reason: `Venta anulada: ${reason.trim()}` });
    if (s.commercial_state === "efectuada" || s.commercial_state === "cerrada") {
      const open = this.resv.filter((r) => r.sale_uid === s.uid && r.status === "activa");
      // Una venta histórica nunca sacó stock: anularla no devuelve nada.
      for (const l of s.historical ? [] : s.lines) {
        const p = this.products.find((x) => x.uid === l.product_uid);
        const pending = open.filter((r) => r.line_no === l.line_no).reduce((a, r) => a + r.qty - r.dispatched, 0);
        const back = l.qty_milli - pending;
        if (p && p.kind === "producto" && back > 0) { p.on_hand_milli += back; this.mv(p.uid, back, "ajuste", s.number, s.doc_type, s.uid, `Anulación de ${s.number}`); }
      }
      for (const r of open) r.status = "liberada";
      if (open.length) s.timeline.push({ at: now(), text: "Reservas por despachar liberadas" });
    }
    s.commercial_state = "anulada";
    s.void_reason = reason.trim();
    s.timeline.push({ at: now(), text: `Anulada: ${reason.trim()} (stock devuelto)` });
    for (const t of texts) s.timeline.push({ at: now(), text: t });
    this.log("venta.anular", "venta", s.number);
    return wait(this.detail(s));
  }
  async creditNotes(saleUid?: string | null): Promise<CreditNoteView[]> { return wait(this.creditList.filter((n) => !saleUid || n.sale_uid === saleUid)); }
  async creditNotesPending(): Promise<CreditNoteCandidate[]> { return wait(this.demoCreditNotes.filter((n) => !this.creditList.some((x) => x.folio === n.folio))); }
  async registerCreditNote(input: CreditNoteInput): Promise<CreditNoteDone> {
    this.require("ventas.anular");
    if (!(input.folio > 0)) throw new AppError("validacion", "Falta el folio de la nota de crédito.");
    const prev = this.creditList.find((n) => n.folio === input.folio);
    if (prev) throw new AppError("validacion", `La nota de crédito ${prev.folio} ya está registrada en ${prev.sale_number}.`);
    const s = input.sale_uid ? this.findSale(input.sale_uid) : this.sales.find((x) => x.external_ref?.external_number === String(input.invoice_folio ?? "") || x.number === `FE-${input.invoice_folio}`);
    if (!s) throw new AppError("no_encontrado", input.invoice_folio ? `No encontramos la venta de la factura ${input.invoice_folio}.` : "Indica qué factura corrige: su folio o su venta.");
    if (!["efectuada", "cerrada", "anulada"].includes(s.commercial_state)) throw new AppError("validacion", `${s.number} no está confirmada: una nota de crédito corrige una factura emitida.`);
    const full = s.totals.total_minor, total = input.total_minor ?? full;
    const before = this.creditList.filter((n) => n.sale_uid === s.uid && n.kind === "descuenta").reduce((a, n) => a + n.total_minor, 0);
    if (total <= 0 || total > full) throw new AppError("validacion", "El total de la nota debe estar entre $1 y el de la factura.");
    if (total < full && total > full - before) throw new AppError("validacion", "Con las notas anteriores se rebaja más de lo que queda de la factura.");
    const kind = total === full ? "anula" as const : "descuenta" as const;
    const due = Math.max(0, full - this.paid(s));
    const changes: string[] = [];
    let applied = 0;
    if (kind === "anula") {
      applied = due;
      if (s.commercial_state === "anulada") changes.push(`${s.number} ya estaba anulada: quedó enlazada con la nota`);
      else { await this.voidSale(s.uid, `Nota de crédito N° ${input.folio}${input.reason ? `: ${input.reason}` : ""}`, input.money); changes.push(`${s.number} quedó anulada por la nota de crédito`); if (due) changes.push(`deja de deberse $${due.toLocaleString("es-CL")}`); }
    } else {
      applied = Math.min(due, total);
      this.creditApplied[s.uid] = (this.creditApplied[s.uid] ?? 0) + applied;
      changes.push(`${s.number} baja $${total.toLocaleString("es-CL")}: ahora deben $${(due - applied).toLocaleString("es-CL")}`);
      if (applied < total) changes.push(`ya estaba pagada: $${(total - applied).toLocaleString("es-CL")} quedan a favor del cliente`);
    }
    const note: CreditNoteView = { uid: uid("nc"), folio: input.folio, issue_date: input.issue_date, sale_uid: s.uid, sale_number: s.number, customer_name: this.customerName(s.customer_uid), kind, total_minor: total, applied_minor: applied, reason: input.reason ?? null, source: this.demoCreditNotes.some((n) => n.folio === input.folio) ? "registro_sii" : "manual",
      ref_type: 33, ref_folio: Number(s.external_ref?.external_number ?? s.number.replace(/^FE-/, "")) || null, sii_status: this.demoCreditNotes.find((n) => n.folio === input.folio)?.sii_status ?? null };
    this.creditList.unshift(note);
    this.log("venta.nota_credito", "venta", s.number);
    return wait({ note, sale: this.detail(s), changes });
  }

  async reopenSale(u: string, reason: string): Promise<SaleDetail> {
    const s = this.findSale(u);
    if (!reason.trim()) throw new AppError("motivo", "Escribe qué vas a corregir: queda en la auditoría.");
    if (s.commercial_state !== "efectuada" && s.commercial_state !== "cerrada") throw new AppError("estado", s.commercial_state === "anulada" ? "La venta está anulada." : "La venta todavía es borrador: edítala directamente.");
    if (s.historical) throw new AppError("estado", "Una venta histórica viene de un documento ya emitido: no se corrige aquí.");
    if (s.documentation_state === "documentada") throw new AppError("documentada", "La venta ya está documentada: si ese documento existe, corrígelo con una nota de crédito.");
    if (s.payment_method === "Crédito" && s.payments.length) throw new AppError("abonos", `La venta tiene abonos registrados (${s.payments.map((p) => p.number).join(", ")}): anúlalos antes de corregirla.`);
    const open = this.resv.filter((r) => r.sale_uid === s.uid && r.status === "activa");
    for (const l of s.lines) {
      const p = this.products.find((x) => x.uid === l.product_uid);
      const pending = open.filter((r) => r.line_no === l.line_no).reduce((a, r) => a + r.qty - r.dispatched, 0);
      const back = l.qty_milli - pending;
      if (p && p.kind === "producto" && back > 0) { p.on_hand_milli += back; this.mv(p.uid, back, "ajuste", s.number, s.doc_type, s.uid, `Corrección de ${s.number}`); }
    }
    for (const r of open) r.status = "liberada";
    s.timeline.push({ at: now(), text: `Vuelve a borrador para corregirla: ${reason.trim()}` });
    if (s.payments.length) s.timeline.push({ at: now(), text: "Cobro del contado anulado: se registra otra vez al confirmarla" });
    s.payments = [];
    s.commercial_state = "borrador";
    s.payment_method = null;
    s.due_date = null;
    s.documentation_state = "no_aplica";
    s.cost_minor = 0;
    this.log("venta.corregir", "venta", s.number);
    return wait(this.detail(s));
  }

  /* ───────────── Descuentos y promociones ───────────── */

  private seedPromosAndShipments(): void {
    const bySku = (sku: string) => this.products.find((p) => p.sku === sku)?.uid;
    const pick = (...skus: string[]) => skus.map(bySku).filter((u): u is string => !!u);
    const [a, b] = pick("TAL-18V", "ESM-115");
    const base = { starts_on: null, ends_on: null, active: true, notes: null, created_at: now(), archived: false };
    if (a && b) this.promos.push({ ...base, uid: uid("prm"), name: "Kit taladro + esmeril", kind: "pack", rule: { ...EMPTY_RULE, items: [{ product_uid: a, qty_milli: 1000 }, { product_uid: b, qty_milli: 1000 }], pack_price_minor: 84_990 } });
    this.promos.push({ ...base, uid: uid("prm"), name: "Mayorista: más unidades, más descuento", kind: "cantidad", rule: { ...EMPTY_RULE, all_products: true, mixed: true, tiers: [{ min_milli: 20_000, pct_ppm: 50_000 }, { min_milli: 50_000, pct_ppm: 100_000 }] } });
    const guantes = pick("GUA-NIT");
    if (guantes.length) this.promos.push({ ...base, uid: uid("prm"), name: "Guantes 3x2", kind: "lleva_paga", rule: { ...EMPTY_RULE, items: guantes.map((u) => ({ product_uid: u, qty_milli: 0 })), buy: 3, pay: 2 } });
    this.promos.push({ ...base, uid: uid("prm"), name: "Clientes preferenciales 5 %", kind: "preferencial", rule: { ...EMPTY_RULE, all_products: true, pct_ppm: 50_000 } });
    // Dos clientes preferenciales de ejemplo.
    this.customers.filter((c) => c.kind === "empresa").slice(0, 2).forEach((c) => { c.preferred = true; });
    // Envíos de ejemplo.
    // Uno por cada estado que muestra Envíos: el quinto es un retiro que el cliente ya pasó a buscar
    // («Retirado bodega»), el sexto ya tiene su N° de seguimiento («Envío creado») y el séptimo ya se
    // dejó en el punto del courier («Punto Blue»).
    const sales = this.sales.filter((s) => s.customer_uid && (s.commercial_state === "efectuada" || s.commercial_state === "cerrada")).slice(0, 7);
    const carriers = ["Starken", "Chilexpress", "Blue Express", "Correos de Chile", PICKUP_CARRIER, "Blue Express", "Blue Express"];
    const states: Shipment["status"][] = ["entregado", "en_camino", "no_despachado", "no_entregado", "entregado", "no_despachado", "no_despachado"];
    sales.forEach((s, i) => {
      const c = this.customers.find((x) => x.uid === s.customer_uid)!;
      const status = states[i]!;
      this.ships.push({
        uid: uid("env"), number: this.next("ENV"), sale_uid: s.uid, customer_uid: c.uid, carrier: carriers[i]!, tracking: (status === "no_despachado" && i < 5) || isPickupCarrier(carriers[i]) ? null : String(70_000_000 + i * 1_337_771),
        first_name: c.kind === "persona" ? c.name.split(" ")[0]! : "Recepción", last_name: c.kind === "persona" ? c.name.split(" ").slice(1).join(" ") : c.name, phone: c.phone, address: c.address, commune: c.commune, city: c.city, region: c.region,
        voided_at: null, void_reason: null, shipped_on: status === "no_despachado" ? null : addDays(s.issue_date, 1), delivered_on: status === "entregado" ? addDays(s.issue_date, 3) : null, dropped_on: i === 6 ? addDays(s.issue_date, 1) : null,
        status, notes: status === "no_entregado" ? "Dirección incompleta: llamar al cliente para reprogramar." : null, created_at: now(), updated_at: null,
        email: c.email, street: null, street_number: null, unit: null, reference: null, delivery_mode: "domicilio", origin_point: null,
        service: null, content: "Productos de ferretería", declared_value_minor: s.totals.total_minor, size: "S", weight_g: 2_000,
        length_cm: null, width_cm: null, height_cm: null, no_dangerous: true, cost_minor: status === "no_despachado" ? null : 4_990, payment_ref: null,
      });
    });
  }
  private promoView(p: (typeof this.promos)[number]): Promotion {
    const t = this.today;
    const status: Promotion["status"] = !p.active ? "pausada" : p.starts_on && p.starts_on > t ? "programada" : p.ends_on && p.ends_on < t ? "vencida" : "activa";
    const products = p.rule.items.map((i) => {
      const x = this.products.find((y) => y.uid === i.product_uid);
      return x ? { uid: x.uid, sku: x.sku, name: x.name, unit: x.unit, price_minor: x.price_minor, cost_e4: x.cost_e4, qty_milli: i.qty_milli } : null;
    }).filter((x): x is NonNullable<typeof x> => !!x);
    return {
      ...p, status, products, category: this.catName(p.rule.category_uid),
      category_product_uids: p.rule.category_uid ? this.products.filter((x) => x.category_uid === p.rule.category_uid || x.extra_category_uids.includes(p.rule.category_uid!)).map((x) => x.uid) : [],
      customers: p.rule.customer_uids.map((u) => this.customers.find((c) => c.uid === u)).filter((c): c is Customer => !!c).map((c) => ({ uid: c.uid, name: c.name })),
    };
  }
  async promotions(): Promise<Promotion[]> {
    return wait(this.promos.filter((p) => !p.archived).slice().reverse().map((p) => this.promoView(p)));
  }
  async savePromotion(u: string | null, input: PromotionInput): Promise<Promotion[]> {
    this.require("productos.editar");
    const name = input.name.trim();
    if (!name) throw new AppError("validacion", "El nombre de la promoción es obligatorio.");
    const r: PromoRule = { ...EMPTY_RULE, ...input.rule };
    const pct = (v: number | null | undefined) => v != null && v > 0 && v < 1_000_000;
    const scoped = r.all_products || !!r.category_uid || r.items.length > 0;
    switch (input.kind) {
      case "pack":
        if (r.items.length < 2 && r.items.reduce((a, i) => a + i.qty_milli, 0) < 2000) throw new AppError("validacion", "Un pack necesita al menos dos productos o dos unidades.");
        if (r.items.some((i) => i.qty_milli <= 0)) throw new AppError("validacion", "Cada producto del pack necesita una cantidad.");
        if ((r.pack_price_minor == null) === (r.pct_ppm == null) || (r.pack_price_minor != null && r.pack_price_minor <= 0) || (r.pct_ppm != null && !pct(r.pct_ppm)))
          throw new AppError("validacion", "Indica el precio del pack o el porcentaje de descuento (uno de los dos).");
        break;
      case "cantidad":
        if (!scoped) throw new AppError("validacion", "Elige los productos, una categoría o todos los productos.");
        if (!r.tiers.length || r.tiers.some((t) => t.min_milli <= 0 || !pct(t.pct_ppm))) throw new AppError("validacion", "Revisa los tramos: cantidad mínima y porcentaje entre 0 y 100.");
        r.tiers = [...r.tiers].sort((a, b) => a.min_milli - b.min_milli);
        break;
      case "lleva_paga":
        if (!scoped) throw new AppError("validacion", "Elige los productos, una categoría o todos los productos.");
        if (r.buy < 2 || r.pay < 1 || r.pay >= r.buy) throw new AppError("validacion", "En «lleva X paga Y», Y debe ser menor que X (ej. lleva 3 paga 2).");
        break;
      default:
        if (!scoped) r.all_products = true;
        if (!pct(r.pct_ppm)) throw new AppError("validacion", "El porcentaje debe ser mayor que 0 y menor que 100.");
        if (input.kind === "cliente" && !r.customer_uids.length) throw new AppError("validacion", "Elige al menos un cliente.");
    }
    if (input.starts_on && input.ends_on && input.ends_on < input.starts_on) throw new AppError("validacion", "La promoción termina antes de empezar.");
    const data = { name, kind: input.kind, rule: r, starts_on: input.starts_on || null, ends_on: input.ends_on || null, active: input.active ?? true, notes: input.notes?.trim() || null };
    if (u) {
      const p = this.promos.find((x) => x.uid === u && !x.archived);
      if (!p) throw new AppError("no_encontrado", "No encontramos esa promoción.");
      Object.assign(p, data);
    } else {
      this.promos.push({ ...data, uid: uid("prm"), created_at: now(), archived: false });
    }
    this.log(u ? "promocion.editar" : "promocion.crear", "promocion", name);
    return this.promotions();
  }
  async setPromotionActive(u: string, active: boolean): Promise<Promotion[]> {
    this.require("productos.editar");
    const p = this.promos.find((x) => x.uid === u && !x.archived);
    if (!p) throw new AppError("no_encontrado", "No encontramos esa promoción.");
    p.active = active;
    this.log("promocion.estado", "promocion", p.name);
    return this.promotions();
  }
  async deletePromotion(u: string): Promise<Promotion[]> {
    this.require("productos.editar");
    const p = this.promos.find((x) => x.uid === u && !x.archived);
    if (!p) throw new AppError("no_encontrado", "No encontramos esa promoción.");
    p.archived = true; p.active = false;
    this.log("promocion.eliminar", "promocion", p.name);
    return this.promotions();
  }

  /* ───────────── Mercado Libre (simulado) ───────────── */

  private ml = {
    clientId: "", secret: false, redirect: "https://www.nucleoerp.cl/ml/", connected: false, nickname: null as string | null,
    connectedAt: null as string | null, lastSync: null as string | null, pending: false,
    orders: [] as MlOrderRow[], links: new Map<string, string>(),
  };

  async mlStatus(): Promise<MlStatus> {
    const m = this.ml;
    return wait({ configured: !!m.clientId && m.secret, connected: m.connected, client_id: m.clientId || null, redirect_uri: m.redirect, has_secret: m.secret,
      user_id: m.connected ? "123456789" : null, nickname: m.nickname, connected_at: m.connectedAt, last_sync_at: m.lastSync });
  }
  async mlSaveApp(clientId: string, clientSecret: string, redirectUri?: string | null): Promise<MlStatus> {
    this.require("config.editar");
    const id = clientId.trim();
    if (!/^\d{1,40}$/.test(id)) throw new AppError("validacion", "El App ID de Mercado Libre es un número (lo ves en developers.mercadolibre.cl → Mis aplicaciones).");
    if (id !== this.ml.clientId) Object.assign(this.ml, { connected: false, nickname: null, connectedAt: null, secret: false });
    this.ml.clientId = id;
    if (clientSecret.trim()) this.ml.secret = true;
    if (!this.ml.secret) throw new AppError("validacion", "Falta la clave secreta de la aplicación.");
    const r = (redirectUri ?? "").trim();
    if (r) {
      if (!r.startsWith("https://")) throw new AppError("validacion", "La dirección de retorno debe empezar con https://.");
      this.ml.redirect = r;
    }
    this.log("integracion.editar", "integracion", "mercadolibre");
    return this.mlStatus();
  }
  async mlConnect(): Promise<string> {
    if (!this.ml.clientId || !this.ml.secret) throw new AppError("validacion", "Primero guarda el App ID y la clave secreta de tu aplicación.");
    this.ml.pending = true;
    return wait(`https://auth.mercadolibre.cl/authorization?response_type=code&client_id=${this.ml.clientId}&redirect_uri=${encodeURIComponent(this.ml.redirect)}&state=demo`);
  }
  private mlDone(): Promise<MlStatus> {
    Object.assign(this.ml, { connected: true, nickname: "VENDEDOR_DEMO", connectedAt: new Date().toISOString(), pending: false });
    this.log("integracion.conectar", "integracion", "mercadolibre");
    return this.mlStatus();
  }
  async mlWait(): Promise<MlStatus> {
    if (!this.ml.pending) throw new AppError("validacion", "Primero presiona «Conectar».");
    return this.mlDone();
  }
  async mlFinish(input: string): Promise<MlStatus> {
    if (!input.trim()) throw new AppError("validacion", "Pega el código que te mostró la página.");
    return this.mlDone();
  }
  async mlDisconnect(): Promise<MlStatus> {
    Object.assign(this.ml, { connected: false, nickname: null, connectedAt: null });
    return this.mlStatus();
  }
  async mlOrders(limit = 200): Promise<MlOrderRow[]> {
    return wait(this.ml.orders.map((o) => {
      const s = o.sale_uid ? this.sales.find((x) => x.uid === o.sale_uid) : undefined;
      return { ...o, sale_number: s?.number ?? null, sale_state: s?.commercial_state ?? null };
    }).sort((a, b) => b.date_created.localeCompare(a.date_created) || b.order_id.localeCompare(a.order_id)).slice(0, limit));
  }
  private mlSku(sku: string): string | null {
    const k = sku.trim();
    return this.ml.links.get(`SKU:${k.toUpperCase()}|`) ?? this.products.find((p) => p.sku.toLowerCase() === k.toLowerCase())?.uid ?? null;
  }
  private async mlShip(saleUid: string, sh: MlShipping): Promise<string | null> {
    const cur = (await this.shipments(saleUid))[0];
    const rank = (x: string) => (x === "no_despachado" ? 0 : x === "en_camino" ? 1 : 2);
    if (cur ? rank(sh.status) <= rank(cur.status) : sh.status === "no_despachado" && !sh.full) return null;
    const saved = await this.saveShipment(cur?.uid ?? null, { ...(cur ?? {}), sale_uid: saleUid, status: sh.full && sh.status === "no_despachado" ? "en_camino" : sh.status, carrier: cur?.carrier ?? (sh.full ? "Mercado Libre Full" : "Mercado Envíos"), tracking: cur?.tracking ?? sh.tracking ?? null, address: cur?.address ?? sh.address ?? null, commune: cur?.commune ?? sh.commune ?? null } as ShipmentInput);
    return `envío ${saved.number} ${cur ? "actualizado" : "creado"} · ${sh.status === "entregado" ? "entregado" : sh.status === "en_camino" ? "en camino" : "por despachar"}`;
  }
  async mlLinks(): Promise<MlLink[]> {
    return wait([...this.ml.links].map(([k, p]) => { const [item, variation] = k.split("|"); const prod = this.products.find((x) => x.uid === p); return { item_id: item!, variation_id: variation ?? "", title: null, product_uid: p, product_sku: prod?.sku ?? null, product_name: prod?.name ?? "" }; }));
  }
  async mlLinkSku(sku: string, productUid: string): Promise<void> {
    if (!sku.trim()) throw new AppError("validacion", "El código de Mercado Libre no es válido (hasta 40 caracteres).");
    return this.mlLinkItem(`SKU:${sku.trim()}`, null, productUid);
  }
  async mlLinkItem(itemId: string, variationId: string | null, productUid: string): Promise<void> {
    if (!this.products.some((p) => p.uid === productUid)) throw new AppError("no_encontrado", "No encontramos el producto.");
    this.ml.links.set(`${itemId.trim().toUpperCase()}|${variationId ?? ""}`, productUid);
    return wait(undefined);
  }
  /* Correo de la empresa (simulado: en la demostración no sale ningún correo). */
  private mail = {
    cfg: null as (MailSetup & { password: string }) | null,
    lastTest: null as string | null,
    log: [] as MailLogRow[],
    templates: {
      envio: { subject: "Tu pedido va en camino — {empresa}", body: "Hola {cliente}:\n\nTu pedido {venta} fue despachado por {courier}.\nNúmero de seguimiento: {seguimiento}\nDestino: {destino}\n\nSaludos,\n{firma}" },
      cobro: { subject: "Documentos pendientes de pago — {empresa}", body: "Hola {cliente}:\n\nTe recordamos los documentos pendientes de pago:\n\n{detalle}\n\nTotal pendiente: {total}{vencido}\n\nSaludos,\n{firma}" },
      promocion: { subject: "Novedades de {empresa}", body: "Hola {cliente}:\n\n(escribe aquí la promoción)\n\nSaludos,\n{firma}\n\nSi no quieres recibir más promociones, responde este correo con la palabra BAJA." },
      retiro: { subject: "Tu pedido está listo para retirar — {empresa}", body: "Hola {cliente}:\n\nTu {pedido} está listo para retirar.\nProductos: {productos}\n\n{factura}\n\nSaludos,\n{firma}" },
    } as MailTemplates,
  };
  /* ───────── WhatsApp (demostración: WhatsApp Web simulado en el Navegador de NÚCLEO) ───────── */
  private wsp = {
    cfg: { agent_send: false, ignore: [] as string[] },
    /** Lo que muestra la página simulada: la búsqueda, el chat abierto, lo escrito y los archivos por enviar. */
    web: { search: "", open: null as string | null, draft: "", pending: [] as string[] },
    chats: [
      { nombre: "Laboratorio Alfa", telefono: "56911111111", no_leidos: 2, hora: "9:55 a.m.", mensajes: [["c", "Hola, buenas tardes", "9:54 a.m."], ["c", "¿Tienen stock del taladro percutor? Necesito 4, con factura.", "9:55 a.m."]] },
      { nombre: "+56 9 2222 2222", telefono: "56922222222", no_leidos: 0, hora: "Ayer", mensajes: [["c", "¿Me puede enviar la cotización por acá?", "4:10 p.m."], ["yo", "Claro, se la envío en unos minutos.", "4:28 p.m."]] },
      { nombre: "Mamá", telefono: "56977777777", no_leidos: 1, hora: "lunes", mensajes: [["c", "¿Vienes a almorzar el domingo?", "1:02 p.m."]] },
    ] as { nombre: string; telefono: string; no_leidos: number; hora: string; mensajes: [string, string, string][] }[],
  };
  private quotePdfNames = new Map<string, string>();
  private isWhatsAppWeb(): boolean { try { return this.browser.open && new URL(this.browser.url).hostname === "web.whatsapp.com"; } catch { return false; } }
  private wspShown() {
    const q = this.wsp.web.search.trim().toLowerCase();
    if (!q) return this.wsp.chats;
    const d = q.replace(/\D/g, "");
    return this.wsp.chats.filter((c) => c.nombre.toLowerCase().includes(q) || (d.length >= 4 && c.telefono.includes(d)));
  }
  /** La página de WhatsApp Web como la entrega el navegador: lista de chats, chat abierto y sus controles. */
  private wspPage(): BrowserRead["page"] {
    const w = this.wsp.web;
    const unread = this.wsp.chats.filter((c) => c.no_leidos > 0).length;
    const lines = ["Visualiza llamadas recientes o inicia una nueva con hasta 32 personas.", "Todos", "No leídos", String(unread), "Favoritos", "Grupos"];
    if (w.search.trim()) lines.push("Chats");
    for (const c of this.wspShown()) {
      if (/^[a-záéíóúñ]/i.test(c.nombre)) lines.push(c.nombre.charAt(0).toUpperCase());
      if (c.no_leidos) lines.push(`${c.no_leidos} ${c.no_leidos === 1 ? "mensaje no leído" : "mensajes no leídos"}`);
      lines.push(c.nombre, c.hora, c.mensajes[c.mensajes.length - 1]?.[1] ?? "");
      if (c.no_leidos) lines.push(String(c.no_leidos));
    }
    const controls: BrowserControl[] = [{ n: 1, k: "campo", l: "Buscar un chat o iniciar uno nuevo", v: w.search }];
    const open = this.wsp.chats.find((c) => c.nombre === w.open);
    if (!open) lines.push("Las llamadas y videollamadas ya están disponibles", "Ahora puedes hacer llamadas y unirte a ellas en WhatsApp Web.", "Tus mensajes personales están cifrados de extremo a extremo");
    else {
      lines.push(open.nombre, "haz clic aquí para ver la información de contacto", "Hoy");
      open.mensajes.forEach(([who, texto, hora], i) => {
        lines.push(texto, hora);
        if (who === "yo") controls.push({ n: 30 + i, k: "botón", l: hora });
      });
      for (const f of w.pending) lines.push(f, "1 página", "Añade un comentario");
      lines.push(w.draft || "Escribe un mensaje");
      controls.push({ n: 20, k: "botón", l: "Adjuntar", v: "cerrado" }, { n: 21, k: "campo", l: `Escribir un mensaje para ${open.nombre}`, v: w.draft }, { n: 22, k: "archivo", l: "campo de archivo", h: 1 });
      if (w.draft.trim()) controls.push({ n: 23, k: "botón", l: "Enviar" });
      // La vista previa de un archivo, como la muestra WhatsApp Web: su botón no dice solo «Enviar».
      if (w.pending.length) controls.push({ n: 24, k: "botón", l: "Cerrar" }, { n: 25, k: "campo", l: "Añade un comentario", v: "" }, { n: 26, k: "botón", l: "Quitar archivo adjunto" },
        { n: 27, k: "botón", l: `Enviar ${w.pending.length} ${w.pending.length === 1 ? "seleccionado" : "seleccionados"}` }, { n: 28, k: "archivo", l: "campo de archivo", h: 1 });
    }
    return { url: this.browser.url, title: `(${unread}) WhatsApp Business`, frames: [{ path: "", href: this.browser.url, title: "WhatsApp", type: "text/html", text: lines.join("\n"), controls }] };
  }
  private wspAct(op: string, target: number | null, text: string | null, enter: boolean): BrowserActResult["result"] {
    const w = this.wsp.web;
    if (op === "escribir" && target === 1) {
      w.search = text ?? "";
      if (enter) {
        const first = this.wspShown()[0];
        if (first) { w.open = first.nombre; w.draft = ""; w.pending = []; first.no_leidos = 0; }
      }
      return { ok: "escrito en «Buscar un chat o iniciar uno nuevo»" };
    }
    const open = this.wsp.chats.find((c) => c.nombre === w.open);
    if (op === "escribir" && target === 21 && open) { w.draft = text ?? ""; return { ok: `escrito en «Escribir un mensaje para ${open.nombre}»` }; }
    if (op === "clic" && target === 24 && open && w.pending.length) { w.pending = []; return { ok: "clic en «Cerrar»" }; }
    if (op === "clic" && open && ((target === 23 && w.draft.trim()) || (target === 27 && w.pending.length))) {
      if (target === 27) { for (const f of w.pending) open.mensajes.push(["yo", `${f} • 1 página`, "10:43 a.m."]); w.pending = []; }
      else { open.mensajes.push(["yo", w.draft.trim(), "10:42 a.m."]); w.draft = ""; }
      open.hora = "10:43 a.m.";
      w.search = "";
      this.wsp.chats = [open, ...this.wsp.chats.filter((c) => c !== open)];
      return { ok: "clic en «Enviar»" };
    }
    return { error: `no conozco «w${target}»: vuelve a leer la página` };
  }
  /* ───────── Asistente (demostración: responde un modelo simulado, sin red ni costo real) ───────── */
  private asst = {
    provider: "anthropic" as string,
    keys: { anthropic: "demo" } as Record<string, string>,
    thinking: true, effort_fast: "low", effort_smart: "high",
    cfg: { model_fast: "claude-haiku-5-5", model_smart: "claude-sonnet-5-6", api_version: "2023-06-01", budget_cents: 0, usd_clp: 950, auto_brief: true, confirm: "envios" as ConfirmLevel,
      prices: [
        { model: "claude-haiku-5-5", input: 100, output: 500, cache_write: 125, cache_read: 10 },
        { model: "claude-sonnet-5-6", input: 2000, output: 10000, cache_write: 2500, cache_read: 100 },
      ] as AssistantPrice[] },
    usage: [] as { at: string; day: string; run_id: string; task: string; model: string; input_tokens: number; output_tokens: number; cache_write_tokens: number; cache_read_tokens: number; cost_nano: number }[],
    brief: null as AssistantBrief | null,
    persona: { ...DEFAULT_PERSONA } as AssistantPersona,
  };
  private asstMonthCost(): number { const m = this.today.slice(0, 7); return this.asst.usage.filter((u) => u.day.startsWith(m)).reduce((a, u) => a + u.cost_nano, 0); }
  async assistantStatus(): Promise<AssistantStatus> {
    const c = this.asst.cfg; const m = this.today.slice(0, 7);
    const key = this.asst.keys[this.asst.provider] ?? "";
    const info = DEMO_PROVIDERS.find((x) => x.id === this.asst.provider) ?? DEMO_PROVIDERS[0]!;
    return wait({ configured: !!key, key_hint: key ? key.slice(-4) : "", provider: info.id, provider_name: info.name, thinking: this.asst.thinking, effort_fast: this.asst.effort_fast, effort_smart: this.asst.effort_smart, providers: DEMO_PROVIDERS.map((x) => ({ ...x, prices: x.prices.map((q) => ({ ...q })) })), with_key: DEMO_PROVIDERS.filter((x) => this.asst.keys[x.id]).map((x) => x.id), ...c, prices: c.prices.map((p) => ({ ...p })), persona: { ...this.asst.persona }, tone: personaTone(this.asst.persona), month: m, month_cost_nano: this.asstMonthCost(), month_calls: this.asst.usage.filter((u) => u.day.startsWith(m)).length, confirm: c.confirm, notes: this.notes.text, notes_pending: this.notes.pending.length });
  }
  /* ───────── Lo que el asistente sabe del negocio (demostración) ───────── */
  private notes: { text: string; pending: PendingNote[]; updated_at: string | null } = { text: "", pending: [], updated_at: null };
  /** En la demostración, lo que hace un agente se marca aquí (las pruebas lo usan). */
  demoAgent = false;
  private notesView(): BusinessNotes { return { text: this.notes.text, pending: structuredClone(this.notes.pending), max_chars: 16000, max_note_chars: 600, updated_at: this.notes.updated_at, updated_by: this.notes.updated_at ? "demo" : null }; }
  private notesPerson(): void {
    this.require("config.editar");
    if (this.demoAgent) throw new AppError("validacion", "Lo que el asistente sabe del negocio lo escribe y lo aprueba la persona en Asistente → Memoria.");
  }
  async assistantNotes(): Promise<BusinessNotes> { return wait(this.notesView()); }
  async assistantNotesSave(text: string): Promise<BusinessNotes> {
    this.notesPerson();
    const clean = text.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (clean.length > 16000) throw new AppError("validacion", `Las notas del negocio tienen ${clean.length} caracteres y el máximo es 16000: deja lo que sirve en todas las conversaciones.`);
    this.notes.text = clean; this.notes.updated_at = now();
    return wait(this.notesView());
  }
  async assistantNotePropose(text: string, section = "negocio"): Promise<PendingNote> {
    const note = text.replace(/\s+/g, " ").trim().replace(/^[-•* ]+/, "");
    const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9ñ ]/g, "").replace(/\s+/g, " ").trim();
    if (note.length < 8) throw new AppError("validacion", "La nota está vacía o es demasiado corta: escribe una frase completa.");
    if (note.length > 600) throw new AppError("validacion", `La nota tiene ${note.length} caracteres y el máximo es 600: una idea por nota.`);
    if (/(\d[ .-]?){12,}/.test(note)) throw new AppError("validacion", "Una nota no guarda números de cuenta, de tarjeta ni claves.");
    if (fold(this.notes.text).includes(fold(note))) throw new AppError("validacion", "Eso ya está en las notas del negocio.");
    const same = this.notes.pending.find((p) => fold(p.text) === fold(note));
    if (same) return wait(structuredClone(same));
    if (this.notes.pending.length >= 20) throw new AppError("validacion", "Ya hay 20 notas esperando a la persona: se revisan en Asistente → Memoria.");
    const made: PendingNote = { id: Math.max(0, ...this.notes.pending.map((p) => p.id)) + 1, text: note, section, by: this.demoAgent ? "demo (Claude)" : "demo", at: now() };
    this.notes.pending.push(made);
    return wait(structuredClone(made));
  }
  private static readonly NOTE_SECTIONS: [string, string][] = [["reglas", "REGLAS QUE SIEMPRE SE APLICAN"], ["negocio", "CÓMO TRABAJA EL NEGOCIO"], ["aprendizaje", "LO QUE APRENDÍ HACIENDO LAS TAREAS"], ["tareas", "TAREAS Y RECORDATORIOS"], ["identidad", "QUIÉN SOY Y CÓMO HABLO"]];
  private noteFold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9ñ ]/g, "").replace(/\s+/g, " ").trim();
  private noteInsert(sec: [string, string], note: string): string {
    const fold = this.noteFold;
    const lines = this.notes.text ? this.notes.text.split("\n") : [];
    const start = lines.findIndex((l) => fold(l) === fold(sec[1]));
    if (start < 0) {
      // Las reglas van primero: es lo que se lee antes que todo.
      if (sec[0] === "reglas" && this.notes.text.trim()) return `${sec[1]}\n- ${note}\n\n${this.notes.text.trimStart()}`;
      return `${this.notes.text.trimEnd()}${this.notes.text.trim() ? "\n\n" : ""}${sec[1]}\n- ${note}`;
    }
    let end = lines.findIndex((l, i) => i > start && DemoBackend.NOTE_SECTIONS.some(([, t]) => fold(t) === fold(l)));
    if (end < 0) end = lines.length;
    while (end > start + 1 && !lines[end - 1]!.trim()) end -= 1;
    lines.splice(end, 0, `- ${note}`);
    return lines.join("\n");
  }
  async assistantNoteWrite(text: string, section: string, direct: boolean): Promise<NoteWritten> {
    const fold = this.noteFold;
    const sec = DemoBackend.NOTE_SECTIONS.find(([id, title]) => !section.trim() ? id === "negocio" : id === fold(section) || fold(title) === fold(section));
    if (!sec) throw new AppError("validacion", `La memoria tiene estas partes: ${DemoBackend.NOTE_SECTIONS.map(([id]) => id).join(", ")}.`);
    if (!direct) { const p = await this.assistantNotePropose(text, sec[0]); return { text: p.text, section: sec[0], pending: true }; }
    const note = text.replace(/\s+/g, " ").trim().replace(/^[-•* ]+/, "");
    if (note.length < 8) throw new AppError("validacion", "La nota está vacía o es demasiado corta: escribe una frase completa.");
    if (note.length > 600) throw new AppError("validacion", `La nota tiene ${note.length} caracteres y el máximo es 600: una idea por línea.`);
    if (/(\d[ .-]?){12,}/.test(note)) throw new AppError("validacion", "La memoria no guarda números de cuenta, de tarjeta ni claves.");
    if (fold(this.notes.text).includes(fold(note))) throw new AppError("validacion", "Eso ya está en la memoria.");
    const next = this.noteInsert(sec, note);
    if (next.length > 16000) throw new AppError("validacion", "La memoria está llena (16000 caracteres): antes hay que borrar o acortar algo. Dile a la persona qué línea ya no sirve.");
    this.notes.text = next; this.notes.updated_at = now();
    return wait({ text: note, section: sec[0], pending: false });
  }
  async assistantNoteForget(text: string, section = ""): Promise<string> {
    const only = section.trim() ? DemoBackend.NOTE_SECTIONS.find(([id, title]) => id === this.noteFold(section) || this.noteFold(title) === this.noteFold(section))?.[0] : undefined;
    if (section.trim() && !only) throw new AppError("validacion", `La memoria tiene estas partes: ${DemoBackend.NOTE_SECTIONS.map(([id]) => id).join(", ")}.`);
    const key = this.noteFold(text);
    if (key.length < 4) throw new AppError("validacion", "Indica qué línea de la memoria se borra.");
    const lines = this.notes.text.split("\n");
    let part = "negocio";
    const hits: number[] = [];
    lines.forEach((l, i) => {
      const title = DemoBackend.NOTE_SECTIONS.find(([, t]) => this.noteFold(t) === this.noteFold(l));
      if (title) part = title[0];
      else if (l.trimStart().startsWith("-") && this.noteFold(l).includes(key) && (!only || only === part)) hits.push(i);
    });
    if (!hits.length) throw new AppError("validacion", only ? `No hay una línea así en la parte «${only}» de la memoria.` : "No hay una línea así en la memoria.");
    if (hits.length > 1) throw new AppError("validacion", `${hits.length} líneas de la memoria calzan con eso: indica más palabras de la que se borra.`);
    const gone = lines[hits[0]!]!.trim();
    this.notes.text = lines.filter((_, i) => i !== hits[0]).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    this.notes.updated_at = now();
    return wait(gone);
  }
  async assistantNoteResolve(id: number, accept: boolean): Promise<BusinessNotes> {
    this.notesPerson();
    const i = this.notes.pending.findIndex((p) => p.id === id);
    if (i < 0) throw new AppError("validacion", "Esa nota ya no está esperando.");
    if (accept) {
      const p = this.notes.pending[i]!;
      const next = this.noteInsert(DemoBackend.NOTE_SECTIONS.find(([id]) => id === (p.section || "negocio")) ?? DemoBackend.NOTE_SECTIONS[1]!, p.text);
      if (next.length > 16000) throw new AppError("validacion", "La nota no cabe: las notas del negocio llegan a 16000 caracteres. Acorta o borra algo antes.");
      this.notes.text = next; this.notes.updated_at = now();
    }
    this.notes.pending.splice(i, 1);
    return wait(this.notesView());
  }
  /* ───────── Lo que recuerda de un día para otro (demostración: vive en memoria) ───────── */
  private chats: (AssistantChat & { day: string })[] = [];
  private procedures: AssistantProcedure[] = [];
  private passes: AssistantPass[] = [];
  private turnSeq = 0;
  private chatHead(c: AssistantChat): AssistantChatHead { const last = c.list.at(-1)?.answer ?? ""; return { uid: c.uid, title: c.title, started_at: c.started_at, last_at: c.last_at, turns: c.list.length, preview: last.replace(/\s+/g, " ").slice(0, 160) }; }
  async assistantChatSave(t: AssistantTurnInput): Promise<string> {
    if (!t.ask.trim()) throw new AppError("validacion", "No hay nada que guardar.");
    let c = this.chats.find((x) => x.uid === t.chat_uid);
    if (!c) { c = { uid: `chat-${this.chats.length + 1}`, title: t.ask.replace(/\s+/g, " ").trim().slice(0, 80), started_at: now(), last_at: now(), turns: 0, preview: "", list: [], messages: [], day: this.today }; this.chats.unshift(c); }
    c.list.push({ id: (this.turnSeq += 1), at: now(), ask: t.ask.trim(), answer: t.answer.trim(), actions: t.actions, cost_nano: t.cost_nano, ended: t.ended });
    c.last_at = now(); c.messages = structuredClone(t.messages);
    return wait(c.uid);
  }
  async assistantChats(query: string, limit: number): Promise<AssistantChatHead[]> {
    const q = query.trim().toLowerCase();
    return wait(this.chats.filter((c) => !q || c.list.some((t) => `${t.ask} ${t.answer}`.toLowerCase().includes(q))).sort((a, b) => b.last_at.localeCompare(a.last_at)).slice(0, limit).map((c) => this.chatHead(c)));
  }
  async assistantChat(uid: string): Promise<AssistantChat> {
    const c = this.chats.find((x) => x.uid === uid);
    if (!c) throw new AppError("no_encontrado", "No se encontró esa conversación.");
    return wait(structuredClone({ ...this.chatHead(c), list: c.list, messages: c.messages }));
  }
  async assistantChatDelete(uid: string): Promise<void> {
    if (this.demoAgent) throw new AppError("validacion", "Las conversaciones las borra la persona.");
    this.chats = this.chats.filter((c) => c.uid !== uid);
    return wait(undefined);
  }
  async assistantRecall(current: string): Promise<string> {
    const cut = (s: string, n: number) => { const o = s.replace(/\s+/g, " ").trim(); return o.length > n ? `${o.slice(0, n - 1)}…` : o; };
    const out: string[] = [];
    const p = this.passes[0];
    if (p) {
      const open = p.proposals.filter((x) => x.state === "propuesta");
      const missed = p.steps.filter((x) => ["error", "omitido", "pendiente"].includes(x.state)).map((x) => x.label);
      out.push(`- Última pasada completa: ${p.day === this.today ? "hoy" : dmy(p.day)}, ${p.status === "lista" ? "terminada" : p.status === "en_curso" ? "sin terminar" : "detenida"}.${missed.length ? ` No se revisó: ${missed.join(", ")}.` : ""}${open.length ? ` Quedó esperando el sí de la persona (${open.length}): ${open.map((x) => x.title).join("; ")}.` : ""}`);
    }
    for (const c of this.chats) if (c.uid !== current) for (const t of [...c.list].reverse()) out.push(`- ${c.day === this.today ? "hoy" : dmy(c.day)} [n.º ${t.id}] Te pidieron: «${cut(t.ask, 220)}». Respondiste: ${cut(t.answer, 700)}`);
    return wait(out.slice(0, 12).join("\n"));
  }
  async assistantHistory(query: string, day: string, id: number): Promise<string> {
    const all = this.chats.flatMap((c) => c.list.map((t) => ({ ...t, day: c.day }))).sort((a, b) => b.id - a.id);
    if (id > 0) { const t = all.find((x) => x.id === id); if (!t) throw new AppError("no_encontrado", "No se encontró ese pedido anterior."); return wait(`[n.º ${t.id}]\nPIDIERON: ${t.ask}\n\nRESPONDISTE: ${t.answer}`); }
    const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    const hits = all.filter((t) => (!day || t.day === day) && words.every((w) => `${t.ask} ${t.answer}`.toLowerCase().includes(w))).slice(0, 12);
    return wait(hits.length ? [`${hits.length} pedidos anteriores (el más reciente primero).`, ...hits.map((t) => `- [n.º ${t.id}] Pidieron: «${t.ask.slice(0, 200)}». Respondiste: ${t.answer.slice(0, 500)}`)].join("\n") : "No hay conversaciones guardadas que calcen con eso.");
  }
  async assistantProcedures(): Promise<AssistantProcedure[]> { return wait(structuredClone(this.procedures)); }
  async assistantProcedureSave(name: string, title: string, text: string): Promise<AssistantProcedure> {
    const key = this.noteFold((name.trim() || title).replace(/[-_]/g, " ")).replace(/ñ/g, "n").replace(/ /g, "-").slice(0, 60);
    if (key.length < 3 || title.trim().length < 4) throw new AppError("validacion", "El procedimiento necesita un nombre.");
    if (text.trim().length < 40) throw new AppError("validacion", "Escribe los pasos del procedimiento.");
    if (text.length > 12000) throw new AppError("validacion", `El procedimiento tiene ${text.length} caracteres y el máximo es 12000: deja los pasos y las reglas.`);
    if (text.split("\n").some((l) => /(\d[ .-]?){12,}/.test(l))) throw new AppError("validacion", "Un procedimiento no guarda claves ni números de cuenta o de tarjeta.");
    const p: AssistantProcedure = { name: key, title: title.trim(), text: text.trim(), updated_at: now(), updated_by: "demo" };
    this.procedures = [...this.procedures.filter((x) => x.name !== key), p].sort((a, b) => a.title.localeCompare(b.title));
    return wait({ ...p });
  }
  async assistantProcedureDelete(name: string): Promise<void> {
    if (this.demoAgent) throw new AppError("validacion", "Los procedimientos los borra la persona.");
    this.procedures = this.procedures.filter((x) => x.name !== name);
    return wait(undefined);
  }
  async assistantPassStart(extra: string, steps: AssistantPassStep[], agent = ""): Promise<AssistantPass> {
    for (const p of this.passes) if (p.status === "en_curso") p.status = "detenida";
    const p: AssistantPass = { agent, uid: `pasada-${this.passes.length + 1}`, day: this.today, status: "en_curso", extra, steps: structuredClone(steps), proposals: [], report: "", cost_nano: 0, started_at: now(), updated_at: now() };
    this.passes.unshift(p);
    return wait(structuredClone(p));
  }
  async assistantPassSave(uid: string, save: AssistantPassSave): Promise<AssistantPass> {
    const p = this.passes.find((x) => x.uid === uid);
    if (!p) throw new AppError("no_encontrado", "No se encontró esa pasada.");
    Object.assign(p, structuredClone(save), { updated_at: now() });
    return wait(structuredClone(p));
  }
  async assistantPasses(limit: number): Promise<AssistantPass[]> { return wait(structuredClone(this.passes.slice(0, limit))); }
  async assistantSave(s: AssistantSetup): Promise<AssistantStatus> {
    this.require("config.editar");
    const key = s.key.trim();
    const prov = s.provider.trim() || this.asst.provider;
    const info = DEMO_PROVIDERS.find((x) => x.id === prov);
    if (!info) throw new AppError("validacion", "Ese proveedor del asistente no existe: elige Anthropic o DeepSeek.");
    const shape = prov === "anthropic" ? key.startsWith("sk-ant-") && key.length >= 40 : !key.startsWith("sk-ant-") && key.length >= 20;
    if (key && (!shape || /\s/.test(key))) throw new AppError("validacion", `La llave no parece una llave de ${info.name}: es como «${info.key_example}» y se copia completa desde ${info.console} → API keys.`);
    if (!/^[\w.:@-]{3,80}$/.test(s.model_fast.trim()) || !/^[\w.:@-]{3,80}$/.test(s.model_smart.trim())) throw new AppError("validacion", `El nombre de un modelo no es válido (ejemplo: ${info.model_fast}).`);
    if (s.usd_clp < 100 || s.usd_clp > 100000) throw new AppError("validacion", "El valor del dólar se escribe en pesos, por ejemplo 950.");
    if (key) this.asst.keys[prov] = key;
    this.asst.provider = prov;
    if (s.thinking != null) this.asst.thinking = s.thinking;
    if (s.effort_fast) this.asst.effort_fast = s.effort_fast;
    if (s.effort_smart) this.asst.effort_smart = s.effort_smart;
    if (s.confirm && !["minimo", "envios", "todo"].includes(s.confirm)) throw new AppError("validacion", "Elige cuándo pide permiso el asistente: solo lo que no se deshace, también lo que envía, o todo.");
    this.asst.cfg = { confirm: s.confirm || this.asst.cfg.confirm, model_fast: s.model_fast.trim(), model_smart: s.model_smart.trim(), api_version: s.api_version.trim(), budget_cents: s.budget_cents, usd_clp: s.usd_clp, auto_brief: s.auto_brief, prices: s.prices.filter((p) => p.model.trim()).map((p) => ({ ...p, model: p.model.trim() })) };
    return this.assistantStatus();
  }
  async assistantSavePersona(p: AssistantPersona): Promise<AssistantStatus> {
    this.require("config.editar");
    const name = p.name.trim();
    if (name.length < 2 || name.length > 24) throw new AppError("validacion", "El nombre del asistente lleva entre 2 y 24 caracteres.");
    this.asst.persona = { ...p, name };
    return this.assistantStatus();
  }
  async assistantDisconnect(): Promise<AssistantStatus> { this.require("config.editar"); delete this.asst.keys[this.asst.provider]; return this.assistantStatus(); }
  private asstNoKey(): string { return `El asistente no está conectado: la persona pega la llave de ${DEMO_PROVIDERS.find((x) => x.id === this.asst.provider)?.name ?? "Anthropic"} en Configuración → Asistente.`; }
  private ia: IaStatus = { mode: "apagado", url: "", has_key: false, key_hint: "", consent_at: null, consent_by: null, needs_consent: true, checked_at: null, check: null, contract: 1 };
  private iaConsentUrl = "";
  async iaStatus(): Promise<IaStatus> { return wait({ ...this.ia, check: this.ia.check ? { ...this.ia.check } : null }); }
  async iaSave(s: IaSetup): Promise<IaStatus> {
    this.require("config.editar");
    const url = s.url.trim().replace(/\/+$/, "");
    const home = /^http:\/\/(localhost|127\.\d+\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|[\w.-]+\.ts\.net)(:\d+)?(\/|$)/;
    if (url && !/^https:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(url) && !home.test(url)) throw new AppError("validacion", "La dirección del servidor de IA debe empezar con https://; http:// solo se acepta en este mismo computador o dentro de Tailscale.");
    const key = s.key.trim();
    if (key && !/^nia_[\w-]{20,196}$/.test(key)) throw new AppError("validacion", "La llave no parece una llave de la IA de NÚCLEO: empieza con «nia_» y se copia completa.");
    const next = { ...this.ia, url, has_key: this.ia.has_key || !!key, key_hint: key ? key.slice(-4) : this.ia.key_hint };
    if (url !== this.ia.url) { next.check = null; next.checked_at = null; }
    if (s.mode === "local") {
      if (!url) throw new AppError("validacion", "Escribe la dirección del servidor de IA.");
      if (!next.has_key) throw new AppError("validacion", "Escribe la llave de este negocio para la IA de NÚCLEO.");
      if (!next.consent_at || this.iaConsentUrl !== url) {
        if (!s.consent) throw new AppError("validacion", "Para encender la IA marca que leíste el aviso: el texto de los mensajes viaja al servidor solo para procesarse.");
        next.consent_at = new Date().toISOString(); next.consent_by = "demo"; this.iaConsentUrl = url;
      }
    }
    this.ia = { ...next, mode: s.mode, needs_consent: !next.consent_at || this.iaConsentUrl !== url };
    return this.iaStatus();
  }
  async iaDisconnect(): Promise<IaStatus> { this.require("config.editar"); this.ia = { ...this.ia, mode: "apagado", has_key: false, key_hint: "", check: null, checked_at: null }; return this.iaStatus(); }
  async iaTest(): Promise<IaStatus> {
    this.require("config.editar");
    if (this.ia.mode === "apagado") throw new AppError("validacion", "La IA de NÚCLEO está apagada: elige «De prueba» o «Servidor» y guarda antes de probar.");
    const sim = this.ia.mode === "simulado";
    this.ia = { ...this.ia, checked_at: new Date().toISOString(), check: sim
      ? { ok: true, mode: "simulado", message: "Responde bien: clasificó el mensaje de prueba como «cotizacion» (nivel 0).", version: "simulada-1", models: ["reglas"], ms: 1 }
      : { ok: false, mode: "local", message: "En la demostración no hay servidor de IA: la prueba real se hace desde el programa instalado.", version: "", models: [], ms: 0 } };
    return this.iaStatus();
  }
  private iaBox: IaProposal[] = [];
  private iaCalls: { endpoint: string; level: number; ms: number }[] = [];
  private iaFichaValue: IaValue | null = null;
  async iaRun(ask: IaAsk): Promise<IaRun> {
    if (this.ia.mode === "apagado") return wait({ off: true, fail: null, result: null, notes: [] });
    if (this.ia.mode === "local") return wait({ off: false, fail: { kind: "red", message: "En la demostración no hay servidor de IA; usa el modo «De prueba»." }, result: null, notes: [] });
    const { level, result } = simulate(ask, this.products.filter((p) => p.sku).slice(0, 200).map((p) => ({ sku: p.sku, nombre: p.name })));
    this.iaCalls.push({ endpoint: ask.que, level, ms: 1 });
    return wait({ off: false, fail: null, result: result as IaValue, notes: [] });
  }
  async iaAsk(ask: IaAsk, origin: IaOrigin, _ficha: boolean): Promise<IaOutcome> {
    this.require(ask.que === "sugerir_conciliacion" ? "cobros.registrar" : ask.que === "ficha_empresa" ? "config.editar" : "ventas.crear");
    if (this.ia.mode === "apagado") return wait({ off: true, proposal: null, fail: null });
    if (this.ia.mode === "local") return wait({ off: false, proposal: null, fail: { kind: "red", message: "En la demostración no hay servidor de IA; usa el modo «De prueba»." } });
    const text = "texto" in ask ? ask.texto : "mensaje" in ask ? ask.mensaje : "";
    if (ask.que !== "sugerir_conciliacion" && ask.que !== "ficha_empresa" && !text.trim()) throw new AppError("validacion", "No hay texto que procesar.");
    const products = this.products.filter((p) => p.sku).slice(0, 200).map((p) => ({ sku: p.sku, nombre: p.name }));
    const { level, result } = simulate(ask, products);
    this.iaCalls.push({ endpoint: ask.que, level, ms: 1 });
    const ref = origin.source_ref ?? "";
    if (ref) this.iaBox = this.iaBox.map((p) => (p.status === "pendiente" && p.kind === ask.que && p.source === origin.source && p.source_ref === ref ? { ...p, status: "descartada" } : p));
    const { que: _que, ...body } = ask;
    const p: IaProposal = {
      uid: uid("ia"), created_at: new Date().toISOString(), kind: ask.que, origin: "ia", mode: "simulado", source: origin.source, source_ref: ref,
      title: origin.title || (("asunto" in ask && ask.asunto) || text || ("movimiento" in ask ? ask.movimiento.glosa : "Ficha del negocio")).replace(/\s+/g, " ").slice(0, 80),
      request: { ...body, contrato: 1 }, proposed: result, notes: [], blocked: false, level, status: "pendiente", final: null, reason: null, reason_note: null, resolved_at: null, resolved_by: null,
    };
    this.iaBox.push(p);
    return wait({ off: false, proposal: { ...p }, fail: null });
  }
  async iaProposals(status: "pendiente" | "resueltas" | "todas", limit: number): Promise<IaProposal[]> {
    const done = ["aprobada", "editada", "rechazada"];
    const list = this.iaBox.filter((p) => status === "todas" || (status === "pendiente" ? p.status === "pendiente" : done.includes(p.status)));
    return wait((status === "pendiente" ? list : [...list].reverse()).slice(0, limit).map((p) => ({ ...p })));
  }
  async iaResolve(id: string, d: IaDecision): Promise<IaProposal> {
    const p = this.iaBox.find((x) => x.uid === id);
    if (!p) throw new AppError("no_encontrado", "No se encontró la propuesta.");
    if (p.status !== "pendiente") throw new AppError("validacion", "Esa propuesta ya fue resuelta.");
    const note = (d.note ?? "").trim().slice(0, 300);
    if (d.action === "rechazar") {
      if (!["equivocada", "datos", "tono", "no_corresponde", "otro"].includes(d.reason ?? "")) throw new AppError("validacion", "Indica por qué la rechazas.");
      if (d.reason === "otro" && !note) throw new AppError("validacion", "Con el motivo «otro», escribe en una línea qué estaba mal.");
      Object.assign(p, { status: "rechazada", reason: d.reason, final: null });
    } else {
      const value = d.action === "editar" && d.value ? d.value : p.proposed;
      const same = JSON.stringify(value) === JSON.stringify(p.proposed);
      if (p.blocked && same && !d.confirm_flagged) throw new AppError("validacion", "Este borrador tiene cifras o enlaces que NÚCLEO no entregó: corrígelo, o marca que los revisaste.");
      Object.assign(p, { status: same && !p.blocked ? "aprobada" : "editada", final: value });
      if (p.kind === "ficha_empresa") this.iaFichaValue = value.ficha ?? null;
    }
    Object.assign(p, { reason_note: note || null, resolved_at: new Date().toISOString(), resolved_by: "demo" });
    return wait({ ...p });
  }
  async iaSummary(days: number): Promise<IaSummary> {
    const row = (endpoint: string): IaSummaryRow => {
      const calls = this.iaCalls.filter((c) => endpoint === "total" || c.endpoint === endpoint);
      const box = this.iaBox.filter((p) => endpoint === "total" || p.kind === endpoint);
      const n = (s: string) => box.filter((p) => p.status === s).length;
      return { endpoint, calls: calls.length, failed: 0, no_model: calls.filter((c) => c.level <= 3).length, tokens_in: 0, tokens_out: 0, p50_ms: calls.length ? 1 : 0, p95_ms: calls.length ? 1 : 0, pending: n("pendiente"), approved: n("aprobada"), edited: n("editada"), rejected: n("rechazada") };
    };
    return wait({ days, rows: [...new Set(this.iaCalls.map((c) => c.endpoint))].sort().map(row), total: row("total") });
  }
  async iaFicha(): Promise<IaValue | null> { return wait(this.iaFichaValue); }
  async iaExport(): Promise<number | null> { throw new AppError("validacion", "En la demostración no se guardan archivos."); }
  async assistantTest(): Promise<string[]> { return wait([`${this.asst.cfg.model_fast} respondió (demostración)`, `${this.asst.cfg.model_smart} respondió (demostración)`]); }
  private asstRecord(task: string, run_id: string, model: string, input_tokens: number, output_tokens: number, cache_read_tokens: number): number {
    const p = this.asst.cfg.prices.find((x) => model.startsWith(x.model));
    const cost_nano = p ? input_tokens * p.input + output_tokens * p.output + cache_read_tokens * p.cache_read : 0;
    this.asst.usage.push({ at: `${this.today} ${new Date().toTimeString().slice(0, 8)}`, day: this.today, run_id, task, model, input_tokens, output_tokens, cache_write_tokens: 0, cache_read_tokens, cost_nano });
    return cost_nano;
  }
  async assistantMessage(req: AssistantRequest): Promise<AssistantReply> {
    if (!this.asst.keys[this.asst.provider]) throw new AppError("validacion", this.asstNoKey());
    const c = this.asst.cfg;
    if (c.budget_cents > 0 && this.asstMonthCost() >= c.budget_cents * 10_000_000) throw new AppError("validacion", "El asistente llegó al tope de gasto de este mes. El dueño puede subirlo en Configuración → Asistente.");
    const model = req.role === "criterio" ? c.model_smart : c.model_fast;
    const last = req.messages[req.messages.length - 1];
    const results = Array.isArray(last?.content) ? last.content.filter((b) => b.type === "tool_result") : [];
    let content: AssistantBlock[];
    const lesson = this.demoLesson(req) ?? this.demoPass(req, results.length > 0);
    if (lesson) content = lesson;
    else if (results.length) {
      const seen = results.map((b) => (b.type === "tool_result" ? b.content : "")).join("\n").split("\n").filter((l) => l.trim()).slice(0, 14).join("\n");
      content = [{ type: "text", text: `Esto es lo que NÚCLEO tiene hoy:\n\n${seen}\n\n(Demostración: aquí responde un modelo simulado. En NÚCLEO instalado responde el modelo del proveedor que elijas, con la llave del negocio.)` }];
    } else if (req.tools.some((t) => t.name === "panorama_del_dia")) {
      content = [{ type: "tool_use", id: `demo_${this.asst.usage.length + 1}`, name: "panorama_del_dia", input: {} }];
    } else {
      content = [{ type: "text", text: "Hoy no hay nada urgente. (Demostración: aquí responde un modelo simulado.)" }];
    }
    const size = Math.round(JSON.stringify(req.messages).length / 4);
    const cost_nano = this.asstRecord(req.task || "conversación", req.run_id, model, 400 + size, 120, 6000);
    return wait({ content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", model, input_tokens: 400 + size, output_tokens: 120, cache_write_tokens: 0, cache_read_tokens: 6000, cost_nano, month_cost_nano: this.asstMonthCost(), usd_clp: c.usd_clp });
  }
  /** Modelo simulado que «aprende»: toma la frase con que la persona dio la regla. */
  private demoLesson(req: AssistantRequest): AssistantBlock[] | null {
    if (!req.tools.some((t) => t.name === "guardar_aprendido")) return null;
    const said = String(req.messages[0]?.content ?? "").split("MENSAJE DE LA PERSONA:\n").pop() ?? "";
    const rule = said.split(/\n|(?<=[.!?])\s+/).map((x) => x.trim().replace(/^\d+[.)]\s*/, "").replace(/^(no,?\s*)?as[ií] no[:,.]?\s*/i, "")).find((x) => x.length > 15 && x.length < 300 && /siempre|nunca|solo|cuando|desde ahora|no se|hay que/i.test(x));
    return [{ type: "tool_use", id: `demo_l${this.asst.usage.length + 1}`, name: "guardar_aprendido", input: { lineas: rule ? [{ texto: rule.charAt(0).toUpperCase() + rule.slice(1), parte: "reglas" }] : [], ...(said.length >= 250 ? { procedimiento: { nombre: /pasada/i.test(said) ? "pasada-diaria" : "", titulo: /pasada/i.test(said) ? "Pasada completa" : said.split("\n")[0]!.slice(0, 60) } } : {}) } }];
  }
  /** Modelo simulado para la pasada: deja una propuesta de cada tipo, para ver cómo se aprueban. */
  private demoPass(req: AssistantRequest, answered: boolean): AssistantBlock[] | null {
    const first = String(req.messages[0]?.content ?? "");
    if (!req.tools.length && /pasada diaria/i.test(req.system)) return [{ type: "text", text: "Hay un cliente esperando precio desde ayer y pedidos listos para salir: partiría por ahí. Lo demás está al día.\n(Demostración: aquí responde un modelo simulado.)" }];
    const part = /^PARTE: (.+)$/m.exec(first)?.[1];
    if (!part) return null;
    const id = `demo_p${this.asst.usage.length + 1}`;
    if (!answered && part === "Pedidos y ventas") return [
      { type: "tool_use", id, name: "proponer", input: { tipo: "respuesta", titulo: "Responder a Constructora Ejemplo: precio de 20 martillos", detalle: "Preguntó ayer por precio y plazo. Hay stock.", herramienta: "enviar_correo", datos: { para: "compras@constructora-ejemplo.cl", asunto: "RE: Precio de martillos", texto: "Estimados:\n\nTenemos los 20 martillos en stock. Le envío la cotización hoy mismo; el despacho es al día siguiente de confirmar.\n\nSaludos cordiales" } } },
      { type: "tool_use", id: `${id}b`, name: "proponer", input: { tipo: "ayuda", titulo: "¿Qué descuento le doy a Constructora Ejemplo por 20 unidades?", detalle: "Pide un mejor precio por cantidad y no tengo una regla para eso." } },
    ];
    if (!answered && part === "Banco") return [{ type: "tool_use", id, name: "proponer", input: { tipo: "dinero", titulo: "Registrar el pago de la luz por $48.500", detalle: "Aparece en el banco el día 28 y no está en los gastos.", herramienta: "registrar_gasto", datos: { descripcion: "Luz del local", categoria: "Servicios básicos", total: 48500 } } }];
    return [{ type: "text", text: `Revisado: ${part.toLowerCase()}. ${answered ? "Dejé propuesto lo que falta." : "Sin novedades."} (Demostración)` }];
  }
  async assistantUsage(month: string): Promise<AssistantUsage> {
    const m = /^\d{4}-\d{2}$/.test(month) ? month : this.today.slice(0, 7);
    const rows = this.asst.usage.filter((u) => u.day.startsWith(m));
    const group = (key: (u: (typeof rows)[number]) => string): AssistantUsageGroup[] => {
      const map = new Map<string, AssistantUsageGroup>();
      for (const u of rows) {
        const g = map.get(key(u)) ?? { key: key(u), calls: 0, input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, cost_nano: 0 };
        g.calls += 1; g.input_tokens += u.input_tokens; g.output_tokens += u.output_tokens; g.cache_write_tokens += u.cache_write_tokens; g.cache_read_tokens += u.cache_read_tokens; g.cost_nano += u.cost_nano;
        map.set(g.key, g);
      }
      return [...map.values()].sort((a, b) => b.cost_nano - a.cost_nano);
    };
    const total = group(() => m)[0] ?? { key: m, calls: 0, input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0, cost_nano: 0 };
    const runs = group((u) => u.run_id).map((g) => { const first = rows.find((u) => u.run_id === g.key)!; return { run_id: g.key, task: first.task, at: first.at, calls: g.calls, models: [...new Set(rows.filter((u) => u.run_id === g.key).map((u) => u.model))].join(","), cost_nano: g.cost_nano }; }).sort((a, b) => b.at.localeCompare(a.at));
    return wait({ month: m, usd_clp: this.asst.cfg.usd_clp, budget_cents: this.asst.cfg.budget_cents, total, by_day: group((u) => u.day).sort((a, b) => b.key.localeCompare(a.key)), by_model: group((u) => u.model), by_task: group((u) => u.task), runs });
  }
  async assistantFacts(): Promise<string> {
    const out = [`FECHA DE HOY: ${this.today}`, ""];
    try { out.push((await this.digestPreview()).body, ""); } catch { /* sin permiso para ver dinero */ }
    const alerts = this.demoAlerts();
    if (alerts.length) { out.push(`ALERTAS DE NÚCLEO: ${alerts.length}`, ...alerts.map((a) => `- [${a.severity}] ${a.title} — ${a.detail}`)); }
    return wait(out.join("\n").trim());
  }
  async assistantBriefToday(): Promise<AssistantBrief | null> { return wait(this.asst.brief && this.asst.brief.day === this.today ? { ...this.asst.brief } : null); }
  async assistantBrief(): Promise<AssistantBrief> {
    if (!this.asst.keys[this.asst.provider]) throw new AppError("validacion", this.asstNoKey());
    const d = await this.dashboard();
    const alerts = this.demoAlerts();
    const text = [
      `Hoy: ${alerts.length ? alerts.slice(0, 2).map((a) => a.title.toLowerCase()).join("; ") : "nada urgente"}.`,
      `Plata: tienes ${formatCLP(d.cash_minor)} disponibles, te deben ${formatCLP(d.receivable_minor)} y debes ${formatCLP(d.payable_minor)}.`,
      "Haría hoy: 1) cobrar lo atrasado, 2) revisar los productos con poco stock, 3) dejar registradas las ventas de ayer.",
      "(Demostración: en NÚCLEO instalado este resumen lo escribe Claude con los datos del negocio.)",
    ].join("\n");
    const cost_nano = this.asstRecord("Resumen del día", `resumen-${this.today}`, this.asst.cfg.model_smart, 2600, 260, 0);
    this.asst.brief = { day: this.today, text, model: this.asst.cfg.model_smart, cost_nano: (this.asst.brief?.cost_nano ?? 0) + cost_nano, created_at: `${this.today} ${new Date().toTimeString().slice(0, 5)}` };
    return wait({ ...this.asst.brief });
  }
  private agentLog: AgentCall[] = [];
  /** Hay una herramienta del agente en curso: lo que se haga rige como hecho por la IA. */
  private agentCalling = false;
  async agentCallBegin(tool: string, args: Record<string, unknown>): Promise<number | null> {
    this.agentCalling = true;
    const id = this.agentLog.length + 1;
    this.agentLog.unshift({ id, at: new Date().toISOString(), origin: "asistente", username: "demo", tool, risk: "", level: "completo", args_json: JSON.stringify(args).slice(0, 2000), outcome: "en_curso", detail: null, ms: null, after_external: null });
    return id;
  }
  async agentCallEnd(id: number | null, ok: boolean, detail?: string): Promise<void> {
    this.agentCalling = false;
    const c = this.agentLog.find((x) => x.id === id);
    if (c) { c.outcome = ok ? "ok" : "error"; c.detail = detail || null; c.ms = Math.max(0, Date.now() - Date.parse(c.at)); }
  }
  async agentCalls(limit = 100): Promise<AgentCall[]> { return wait(this.agentLog.slice(0, limit)); }
  private delegation: AgentDelegationInput & { updated_by: string | null; updated_at: string | null } = { permissions: null, max_sale_minor: null, max_collect_minor: null, max_spend_minor: null, expires_on: null, updated_by: null, updated_at: null };
  async agentDelegation(): Promise<AgentDelegation> {
    const d = this.delegation;
    const never = ["usuarios.gestionar", "respaldos.restaurar"];
    return wait({
      all_permissions: d.permissions === null,
      permissions: DEMO_PERMISSIONS.map((p) => ({ ...p, delegable: !never.includes(p.code), delegated: !never.includes(p.code) && (d.permissions === null || d.permissions.includes(p.code)) })),
      max_sale_minor: d.max_sale_minor, max_collect_minor: d.max_collect_minor, max_spend_minor: d.max_spend_minor,
      expires_on: d.expires_on, expired: d.expires_on !== null && d.expires_on < this.today, updated_by: d.updated_by, updated_at: d.updated_at,
    });
  }
  async agentDelegationSet(input: AgentDelegationInput): Promise<AgentDelegation> {
    this.require("usuarios.gestionar");
    for (const v of [input.max_sale_minor, input.max_collect_minor, input.max_spend_minor]) if (v !== null && (!Number.isFinite(v) || v < 0)) throw new AppError("validacion", "El tope no es un monto válido.");
    if (input.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(input.expires_on)) throw new AppError("validacion", "La fecha de vencimiento no es una fecha válida.");
    this.delegation = { ...input, permissions: input.permissions ? [...new Set(input.permissions)].sort() : null, expires_on: input.expires_on || null, updated_by: "demo", updated_at: new Date().toISOString() };
    return this.agentDelegation();
  }

  async wspStatus(): Promise<WspStatus> {
    const c = this.wsp.cfg;
    return wait({ agent_send: c.agent_send, ignore: [...c.ignore] });
  }
  async wspSave(setup: WspSetup): Promise<WspStatus> {
    this.require("config.editar");
    const ignore = setup.ignore.map((n) => n.trim().replace(/\s+/g, " ")).filter(Boolean).map((n) => (/\p{L}/u.test(n) ? n : n.replace(/\D/g, "")));
    if (ignore.some((n) => (/\p{L}/u.test(n) ? n.length > 60 : n.length < 8 || n.length > 15))) throw new AppError("validacion", "Un chat excluido no parece un teléfono: escríbelo con código de país, o escribe el nombre del contacto.");
    this.wsp.cfg = { agent_send: setup.agent_send, ignore: [...new Set(ignore)] };
    this.log("whatsapp.configurar", "integracion", "whatsapp");
    return this.wspStatus();
  }
  async wspPlan(d: WspDraft): Promise<WspPlan> {
    const chat = d.chat.trim().replace(/\s+/g, " ");
    const typed = d.telefono.replace(/\D/g, "");
    if (!chat && !typed) throw new AppError("validacion", "Indica el chat (como aparece en WhatsApp) o el teléfono del destinatario.");
    if (d.telefono.trim() && (typed.length < 8 || typed.length > 15)) throw new AppError("validacion", "El teléfono debe ir con código de país, por ejemplo +56 9 1234 5678.");
    const phone = typed || (/^[\d+\s().-]+$/.test(chat) && chat.replace(/\D/g, "").length >= 8 ? chat.replace(/\D/g, "") : "");
    if ((phone && this.wsp.cfg.ignore.some((n) => /^\d+$/.test(n) && (n === phone || n.endsWith(phone) || phone.endsWith(n)))) || this.wsp.cfg.ignore.some((n) => !/^\d+$/.test(n) && n.toLowerCase() === chat.toLowerCase())) throw new AppError("validacion", "Ese chat está excluido en Configuración → Integraciones → WhatsApp.");
    const picks = d.files ?? [];
    if (!d.texto.trim() && !d.quote_uids.length && !picks.length) throw new AppError("validacion", "Falta el texto del mensaje.");
    if (d.quote_uids.length + picks.length > 3) throw new AppError("validacion", "Hasta 3 archivos por mensaje.");
    if (d.texto.length > 4000) throw new AppError("validacion", "El mensaje es demasiado largo (máximo 4.000 caracteres).");
    const quotes = d.quote_uids.map((u) => this.findQuote(u));
    const missing = quotes.find((q) => !this.quoteEmitted.has(q.uid));
    if (missing) throw new AppError("validacion", `La cotización ${missing.number} aún no tiene su PDF en la carpeta: emítela primero («Emitir documento»).`);
    const quoteFiles = quotes.map((q) => this.quotePdfNames.get(q.uid) ?? `${q.number}.pdf`);
    const found = picks.map((p) => this.docFind(p));
    return wait({ destino: chat || `+${phone}`, telefono: phone, texto: d.texto.trim(), archivos: [...quoteFiles, ...found.map((f) => f.name)], adjuntos: [...quoteFiles.map((f) => ({ folder: "cotizaciones", file: f })), ...found.map((f) => ({ folder: f.folder, file: f.file }))], referencia: [...quotes.map((q) => q.number), ...found.map((f) => f.name)].join(", ") });
  }
  async wspRecord(plan: WspPlan, sent: boolean, detail = ""): Promise<void> {
    this.log(sent ? "whatsapp.enviar" : "whatsapp.fallo", "whatsapp", plan.destino, sent ? null : detail || null);
    return wait(undefined);
  }

  async mailStatus(): Promise<MailStatus> {
    const c = this.mail.cfg;
    return wait({
      configured: !!c, host: c?.host ?? "", port: c?.port ?? 465, security: c?.security ?? "tls", username: c?.username ?? "", has_password: !!c?.password,
      from_name: c?.from_name ?? "", from_email: c?.from_email ?? "", reply_to: c?.reply_to ?? "", bcc_self: c?.bcc_self ?? false, agent_send: c?.agent_send ?? false,
      imap_host: c?.imap_host || (c?.host ?? "").replace(/^smtp\./, "imap."), imap_port: c?.imap_port ?? 993, inbox_read: c?.inbox_read ?? false,
      extra_inboxes: this.extraInboxes.map((e) => ({ email: e, host: "", port: 993, username: "", has_password: true, from_name: "" })), last_test_at: this.mail.lastTest,
    });
  }
  async mailPresets(): Promise<MailPreset[]> {
    return wait([
      { name: "Titan (Hostinger)", host: "smtp.titan.email", port: 465, security: "tls", note: "Usuario: la dirección completa; clave: la de la casilla." },
      { name: "Gmail / Google Workspace", host: "smtp.gmail.com", port: 465, security: "tls", note: "Requiere verificación en dos pasos y una «contraseña de aplicación»." },
      { name: "Outlook / Microsoft 365", host: "smtp.office365.com", port: 587, security: "starttls", note: "El administrador debe permitir SMTP autenticado en la casilla." },
    ]);
  }
  async mailSave(setup: MailSetup): Promise<MailStatus> {
    this.require("config.editar");
    if (!setup.host.trim() || /[/: ]/.test(setup.host.trim())) throw new AppError("validacion", "Escribe el servidor SMTP sin «https://» ni puerto (ej. smtp.titan.email).");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(setup.from_email.trim())) throw new AppError("validacion", "La dirección del remitente no es válida.");
    const password = setup.password || this.mail.cfg?.password || "";
    if (!password) throw new AppError("validacion", "Falta la clave de la casilla (o la contraseña de aplicación).");
    this.mail.cfg = { ...setup, port: setup.port ?? (setup.security === "starttls" ? 587 : 465), from_email: setup.from_email.trim().toLowerCase(), password };
    return this.mailStatus();
  }
  async mailDisconnect(): Promise<MailStatus> { this.mail.cfg = null; return this.mailStatus(); }

  /** Bandejas de la demostración: los correos que una prueba deja en `demoInbox` (casilla principal) o en `demoInboxes[dirección]`. */
  demoInbox: InboxMail[] = [];
  demoInboxes: Record<string, InboxMail[]> = {};
  /** Correos enviados por cada casilla (la carpeta de enviados). */
  demoSent: Record<string, InboxMail[]> = {};
  private extraInboxes: string[] = [];
  private inboxSeen: Record<string, number> = {};
  private inboxOf(account?: string | null): { key: string; list: InboxMail[] } {
    const main = this.mail.cfg!.from_email;
    const key = (account ?? "").trim().toLowerCase() || main;
    if (key !== main && !this.extraInboxes.includes(key)) throw new AppError("validacion", `La casilla ${key} no está entre las que NÚCLEO lee (Configuración → Integraciones → Correo).`);
    return { key, list: key === main ? this.demoInbox : (this.demoInboxes[key] ?? []) };
  }
  async mailInbox(ask: InboxAsk): Promise<InboxFetch> {
    this.require("ventas.ver");
    if (!this.mail.cfg) throw new AppError("validacion", "Configura primero el correo de la empresa (Configuración → Integraciones → Correo).");
    const { key, list } = this.inboxOf(ask.account);
    const all = [...list].sort((a, b) => a.uid - b.uid);
    const seen = this.inboxSeen[key] ?? 0;
    const search = !!(ask.from || ask.subject || ask.words || ask.since || ask.until);
    if (ask.sent) {
      // Igual que el programa: la carpeta de enviados, las copias propias de la bandeja y lo que consta en el registro.
      const own = [this.mail.cfg.from_email, ...this.extraInboxes].map((x) => x.toLowerCase());
      const copies = all.filter((m) => own.includes(m.from_email.toLowerCase()) && ![...m.to, ...m.cc].every((t) => own.includes(t.toLowerCase())));
      const kept = [...(this.demoSent[key] ?? []), ...copies];
      const logged = this.mail.log.filter((r) => r.status === "enviado" && r.kind !== "prueba" && (r.from_addr ?? own[0]) === key && !kept.some((m) => m.subject === r.subject && m.to.some((t) => r.to_addr.toLowerCase().includes(t.toLowerCase()))))
        .map((r): InboxMail => ({ uid: 0, date: r.sent_at, from_name: "", from_email: key, to: r.to_addr.split(/[,;]/).map((t) => t.trim().toLowerCase()), cc: [], subject: r.subject, text: "", html: "", seen: true, attachments: [], auto: false, is_reply: false, truncated: false, message_id: "", folder: "registro de NÚCLEO" }));
      const out = [...kept, ...logged].filter((m) => (!ask.to || m.to.join(" ").toLowerCase().includes(ask.to.toLowerCase())) && (!ask.words || norm(`${m.subject} ${m.text}`).includes(norm(ask.words))));
      return wait({ account: key, mails: out.slice(-(ask.limit ?? 40)), exists: out.length, more: false, previous_check: null });
    }
    const fresh = !!ask.fresh && !ask.days && !ask.uid && !ask.message_id && !search;
    const has = (hay: string, want?: string | null) => !want || norm(want).split(" ").every((w) => norm(hay).includes(w));
    const id = (ask.message_id ?? "").replace(/[<>]/g, "");
    const mails = ask.uid ? all.filter((m) => m.uid === ask.uid && !m.folder) : id ? all.filter((m) => m.message_id === id)
      : search ? all.filter((m) => has(`${m.from_name} ${m.from_email}`, ask.from) && has(m.subject, ask.subject) && has(`${m.subject} ${m.text} ${m.from_name} ${m.from_email}`, ask.words) && (!ask.since || m.date.slice(0, 10) >= ask.since) && (!ask.until || m.date.slice(0, 10) <= ask.until)) : fresh ? all.filter((m) => m.uid > seen) : all;
    if (fresh) this.inboxSeen[key] = Math.max(seen, ...all.map((m) => m.uid));
    const got: InboxFetch = { account: key, mails: mails.slice(-(ask.limit ?? 40)), exists: all.length, more: false, previous_check: null };
    this.team.fromInbox(got);
    return wait(got);
  }
  async mailInboxAttachment(uid: number, index: number, account?: string | null, messageId?: string | null): Promise<SavedAttachment> {
    const a = this.inboxOf(account).list.find((m) => (messageId ? m.message_id === messageId : m.uid === uid))?.attachments[index];
    if (!a) throw new AppError("validacion", "Ese correo no tiene ese adjunto.");
    return wait({ name: a.name, path: `C:\\Descargas\\${a.name}`, bytes: a.bytes, mime: a.mime, pdf_b64: null });
  }
  async mailInboxAccountSave(account: ExtraInbox): Promise<MailStatus> {
    this.require("config.editar");
    const email = account.email.trim().toLowerCase();
    if (!this.mail.cfg) throw new AppError("validacion", "Configura primero la casilla principal del correo.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new AppError("validacion", "La dirección de la casilla no es válida.");
    if (!this.extraInboxes.includes(email)) { if (!account.password) throw new AppError("validacion", "Falta la clave de esa casilla."); this.extraInboxes.push(email); }
    return this.mailStatus();
  }
  async mailInboxAccountDelete(email: string): Promise<MailStatus> { this.require("config.editar"); this.extraInboxes = this.extraInboxes.filter((e) => e !== email.trim().toLowerCase()); return this.mailStatus(); }

  private library: LibraryItem[] = [];
  async libraryList(kind: LibraryKind): Promise<LibraryItem[]> { return wait(this.library.filter((x) => x.kind === kind).map((x) => ({ ...x }))); }
  async librarySave(item: LibraryItem): Promise<LibraryItem[]> {
    this.require("config.editar");
    const name = item.name.trim().toLowerCase();
    if (!/^[a-z0-9-]{2,48}$/.test(name)) throw new AppError("validacion", "El nombre va en minúsculas, con letras, números y guiones (ejemplo: bluexpress-envio).");
    const prev = this.library.find((x) => x.kind === item.kind && x.name === name);
    const same = !!prev && JSON.stringify(prev.body.steps) === JSON.stringify(item.body.steps) && prev.body.site === item.body.site;
    const body = item.kind === "flujo_web" ? { ...item.body, aprobado: same ? prev.body.aprobado === true : false }
      // Una respuesta que guarda el agente la aprueba la persona, salvo que sea la misma ya aprobada.
      : { ...item.body, aprobado: !this.agentCalling || (prev?.body.aprobado === true && prev.body.texto === item.body.texto) };
    this.library = [...this.library.filter((x) => x !== prev), { ...item, body, name, updated_at: new Date().toISOString(), updated_by: "demo" }].sort((a, b) => a.name.localeCompare(b.name));
    return this.libraryList(item.kind);
  }
  async libraryApprove(name: string, approved: boolean): Promise<LibraryItem[]> {
    this.require("config.editar");
    const it = this.library.find((x) => x.kind === "flujo_web" && x.name === name);
    if (!it) throw new AppError("validacion", "Ese flujo no existe.");
    it.body = { ...it.body, aprobado: approved };
    return this.libraryList("flujo_web");
  }
  async libraryApproveReply(name: string, approved: boolean): Promise<LibraryItem[]> {
    this.require("config.editar"); this.onlyPerson("aprobar una respuesta");
    const it = this.library.find((x) => x.kind === "respuesta" && x.name === name);
    if (!it) throw new AppError("validacion", "Esa respuesta no existe.");
    it.body = { ...it.body, aprobado: approved };
    return this.libraryList("respuesta");
  }
  async libraryDelete(kind: LibraryKind, name: string): Promise<LibraryItem[]> { this.require("config.editar"); this.library = this.library.filter((x) => !(x.kind === kind && x.name === name)); return this.libraryList(kind); }
  async mailTemplates(): Promise<MailTemplates> { return wait(structuredClone(this.mail.templates)); }
  async mailSaveTemplates(t: MailTemplates): Promise<MailTemplates> {
    for (const m of [t.envio, t.cobro, t.promocion, t.retiro]) if (!m.subject.trim() || !m.body.trim()) throw new AppError("validacion", "Cada plantilla necesita asunto y texto.");
    this.mail.templates = structuredClone(t);
    return this.mailTemplates();
  }
  async mailDraft(kind: "envio" | "cobro" | "promocion", reference: string): Promise<MailDraft> {
    const b = await this.business();
    const firma = [b.name, b.phone, b.email].filter(Boolean).join("\n");
    const fill = (txt: string, v: Record<string, string>) => txt.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);
    const t = this.mail.templates[kind];
    if (kind === "envio") {
      const sh = this.ships.find((x) => x.uid === reference);
      if (!sh) throw new AppError("no_encontrado", "No encontramos el envío.");
      const c = this.customers.find((x) => x.uid === sh.customer_uid);
      const v = { cliente: c?.name ?? [sh.first_name, sh.last_name].filter(Boolean).join(" "), empresa: b.legal_name ?? b.name, venta: sh.number, courier: sh.carrier ?? "el courier", seguimiento: sh.tracking ?? "(por informar)", destino: [sh.address, sh.commune, sh.city].filter(Boolean).join(", ") || "—", firma };
      return wait({ kind, to: c?.email ?? "", subject: fill(t.subject, v), body: fill(t.body, v), customer_uid: sh.customer_uid, reference: sh.number });
    }
    const c = this.customers.find((x) => x.uid === reference);
    if (!c) throw new AppError("no_encontrado", "No encontramos ese cliente.");
    let detalle = "", total = 0, vencido = 0;
    if (kind === "cobro") {
      const own = this.sales.filter((s) => s.customer_uid === c.uid && (s.commercial_state === "efectuada" || s.commercial_state === "cerrada") && s.totals.total_minor > this.paid(s));
      if (!own.length) throw new AppError("validacion", `${c.name} no tiene documentos pendientes de pago.`);
      detalle = own.map((s) => {
        const saldo = s.totals.total_minor - this.paid(s);
        total += saldo;
        const late = !!s.due_date && s.due_date < this.today;
        if (late) vencido += saldo;
        return `• ${s.number} del ${s.issue_date.split("-").reverse().join("-")} — ${formatCLP(saldo)}${s.due_date ? (late ? ` (venció el ${s.due_date.split("-").reverse().join("-")})` : ` (vence el ${s.due_date.split("-").reverse().join("-")})`) : ""}`;
      }).join("\n");
    }
    const v = { cliente: c.name, empresa: b.legal_name ?? b.name, detalle, total: formatCLP(total), vencido: vencido ? ` (vencido: ${formatCLP(vencido)})` : "", firma };
    return wait({ kind, to: c.email ?? "", subject: fill(t.subject, v), body: fill(t.body, v), customer_uid: c.uid, reference: null });
  }
  async mailSend(d: MailDraft): Promise<MailLogRow> {
    if (!this.mail.cfg) throw new AppError("validacion", "Configura primero el correo de la empresa (Configuración → Integraciones → Correo).");
    if (!d.to.trim()) throw new AppError("validacion", "Falta el destinatario (el cliente no tiene correo en su ficha).");
    if (!d.subject.trim() || !d.body.trim()) throw new AppError("validacion", "El correo necesita asunto y texto.");
    const xmls = (d.sii_xmls ?? []).map((id) => this.siiDocs.find((x) => x.id === id));
    if (xmls.some((x) => !x || !["aceptado", "reparos"].includes(x.estado))) throw new AppError("validacion", "El documento todavía no está aceptado por el SII: el XML se le envía al cliente después.");
    const from = (d.from ?? "").trim().toLowerCase() || this.mail.cfg.from_email;
    if (from !== this.mail.cfg.from_email && !this.extraInboxes.includes(from)) throw new AppError("validacion", `${from} no es una casilla de este negocio: se agregan en Configuración → Integraciones → Correo.`);
    // Adjuntos: solo cotizaciones ya emitidas (en la demostración, las que pasaron por «Emitir documento»).
    const attached = (d.quote_uids ?? []).map((u) => this.findQuote(u));
    const missing = attached.find((q) => !this.quoteEmitted.has(q.uid));
    if (missing) throw new AppError("validacion", `La cotización ${missing.number} aún no tiene su PDF en la carpeta: emítela primero («Emitir documento»).`);
    const files = (d.files ?? []).map((p) => this.docFind(p));
    this.team.outreachCheck(d.to, d.body, this.agentCalling);
    this.team.outreachSent(d.to);
    if (attached.length + files.length > 5) throw new AppError("validacion", "Hasta 5 adjuntos por correo.");
    const row: MailLogRow = { id: this.mail.log.length + 1, kind: d.kind, to_addr: d.to, subject: d.subject, customer_name: this.customers.find((c) => c.uid === d.customer_uid)?.name ?? null, reference: d.reference || [...attached.map((q) => q.number), ...files.map((f) => f.name)].join(", ") || null, status: "enviado", error: null, user_name: "demo", sent_at: new Date().toISOString(), from_addr: from };
    this.mail.log.unshift(row);
    for (const id of d.sii_xmls ?? []) { const doc = this.siiDocs.find((x) => x.id === id); if (doc) { doc.xml_sent_at = new Date().toISOString(); doc.xml_sent_to = d.to; } }
    return wait(row);
  }
  async mailSchedule(): Promise<ScheduledMail> { throw new AppError("validacion", "En la demostración no se programan correos."); }
  async mailScheduled(): Promise<ScheduledMail[]> { return wait([]); }
  async mailCancelScheduled(): Promise<ScheduledMail> { throw new AppError("no_encontrado", "No hay correos programados en la demostración."); }
  private signatures: UserSignature[] = [{ username: "demo", display_name: "Usuario de demostración", text: "", html: "" }];
  async mailSignatures(): Promise<UserSignature[]> { return wait(structuredClone(this.signatures)); }
  async mailSaveSignature(username: string, text: string, html: string): Promise<UserSignature[]> {
    this.signatures = this.signatures.map((s) => (s.username === username ? { ...s, text, html } : s));
    return this.mailSignatures();
  }
  async mailTest(to?: string | null): Promise<MailLogRow> {
    if (!this.mail.cfg) throw new AppError("validacion", "Configura primero el correo de la empresa.");
    this.mail.lastTest = new Date().toISOString();
    return this.mailSend({ kind: "prueba", to: to || this.mail.cfg.from_email, subject: "Prueba de correo desde NÚCLEO", body: "Demostración: no se envió ningún correo.", customer_uid: null, reference: null });
  }
  async mailLog(customerUid?: string | null): Promise<MailLogRow[]> {
    const name = customerUid ? this.customers.find((c) => c.uid === customerUid)?.name : null;
    return wait(customerUid ? this.mail.log.filter((r) => r.customer_name === name) : [...this.mail.log]);
  }
  /* ───────── Lo que NÚCLEO hace solo (demostración: nada sale de verdad) ───────── */
  private collectCfg: CollectSettings = { enabled: false, mode: "avisar", weekdays: [1, 4], hour: 10, min_days: 1, before_days: 0, repeat_days: 7, max_per_run: 20, excluded: [] };
  private collectLast: CollectState = { last_run_date: null, last_run_at: null, last_sent: 0, last_failed: 0, last_kind: "" };
  private digestCfg: DigestSettings = { enabled: false, weekdays: [1, 2, 3, 4, 5], hour: 8, to: "", goal_minor: 0 };
  private recurringSalesList: RecurringSale[] = [];
  private bankRuleList: BankRule[] = [];
  private serialList: Serial[] = [];
  private notAgentSetting(what: string) { this.require("config.editar"); void what; }
  async autoRun(): Promise<AutoDone[]> { return wait([]); }
  /* El equipo de NÚCLEO (demostración): ver `team.ts`. */
  readonly team: DemoTeam = new DemoTeam({
    today: () => this.today,
    me: () => { const u = this.me(); return { username: u.username, name: u.display_name }; },
    people: () => this.users.filter((u) => u.is_active).map((u) => ({ username: u.username, name: u.display_name })),
    customers: () => this.customers.map((c) => ({ uid: c.uid, name: c.name, email: c.email ?? null, phone: c.phone ?? null, rut: c.rut ?? null })),
    sales: () => this.sales.filter((x) => (x.commercial_state === "efectuada" || x.commercial_state === "cerrada") && x.customer_uid).map((x) => ({ customer_uid: x.customer_uid!, date: x.issue_date, number: x.number, net: x.totals.net_minor + x.totals.exempt_minor, items: x.lines.map((l) => l.description) })),
    quotes: () => this.quotes.filter((q) => q.status === "enviada").map((q) => ({ number: q.number, date: q.issue_date, total: q.totals.total_minor, customer_uid: q.customer_uid ?? null, customer: this.quoteSummary(q).customer_name })),
  });
  async replyExamplesAdd(examples: ReplyExample[]): Promise<number> { return wait(this.team.examplesAdd(examples)); }
  async replyExamplesFind(text: string, contact: string, channel: "correo" | "whatsapp", limit: number): Promise<ReplyExample[]> { return wait(this.team.examplesFind(text, contact, channel, limit)); }
  async replyExamplesCount(): Promise<[number, number]> { return wait(this.team.examplesCount()); }
  async replyExamplesList(limit: number): Promise<ReplyExample[]> { return wait(this.team.examples.slice().reverse().slice(0, limit)); }
  async replyExamplesClear(): Promise<number> { this.require("config.editar"); return wait(this.team.examplesClear()); }
  async growthSettings(): Promise<GrowthSettings> { return wait(this.team.growthGet()); }
  async growthSettingsSave(settings: GrowthSettings): Promise<GrowthSettings> { this.require("config.editar"); return wait(this.team.growthSet(settings)); }
  async opportunities(all: boolean): Promise<Opportunity[]> { this.require("ventas.ver"); return wait(this.team.opportunities(all)); }
  async prospects(status: string, query: string, limit: number): Promise<ProspectBoard> { return wait(this.team.prospects(status, query, limit)); }
  async prospectSave(prospect: Partial<Prospect> & { name: string; source: string }): Promise<ProspectSaved> { return wait(this.team.prospectSave(prospect)); }
  async prospectMove(uid: string, status: string, note: string, next_on: string | null): Promise<Prospect> { return wait(this.team.prospectMove(uid, status, note, next_on, this.agentCalling)); }
  async teamBoard(onlyOpen: boolean, limit: number): Promise<TeamBoard> { return wait(this.team.board(onlyOpen, limit)); }
  async teamNoteSend(to: string, text: string, about: string): Promise<TeamNote> { return wait(this.team.send(to, text, about)); }
  async teamNotesRead(uids: string[]): Promise<void> { this.team.read(uids); return wait(undefined); }
  async teamNoteDone(uid: string, done: boolean): Promise<void> { this.team.done(uid, done); return wait(undefined); }
  async shiftSettings(): Promise<ShiftSettings> { return wait(this.team.shiftGet()); }
  async shiftSettingsSave(settings: ShiftSettings): Promise<ShiftSettings> { this.require("config.editar"); return wait(this.team.shiftSet(settings)); }
  /** En la demostración nadie trabaja a sus horas: los turnos se parten a mano. */
  async shiftDue(): Promise<ShiftDue | null> { return wait(null); }
  /* Respuestas automáticas (D-AG-26) */
  private onlyPerson(what: string): void { if (this.agentCalling) throw new AppError("validacion", `${what} lo hace la persona en NÚCLEO, no el agente`); }
  readonly auto = new DemoAuto({
    local: () => this.ia.mode === "local", assistant: () => !!this.asst.keys[this.asst.provider], me: () => this.me().username, person: (w) => this.onlyPerson(w), teach: (e) => { this.team.examples = this.team.examples.filter((x) => x.reference !== e.reference); this.team.examplesAdd([e]); },
    folders: () => [...["descargas", "envios", "sii", "cotizaciones"].map((name) => ({ name, builtin: true })), ...this.docCustom.map((c) => ({ name: c.name, builtin: false }))],
    problems: (s) => {
      const out: string[] = [];
      if (!this.asst.keys[this.asst.provider] && this.ia.mode !== "local") out.push("Falta una IA que redacte: conecta la IA de NÚCLEO o el asistente en Configuración → Asistente.");
      if (s.mail && !this.mail.cfg) out.push("El correo del negocio no está conectado (Configuración → Integraciones → Correo).");
      return out;
    },
  });
  async autoReplyBoard(view: string, limit: number): Promise<AutoReplyBoard> { this.require("ventas.ver"); return wait(this.auto.board(view, limit)); }
  async autoReplySettings(): Promise<AutoReplySettings> { return wait(structuredClone(this.auto.settings)); }
  async autoReplySettingsSave(settings: AutoReplySettings): Promise<AutoReplySettings> { this.require("config.editar"); return wait(this.auto.save(settings)); }
  async autoReplyDue(): Promise<AutoReplyDue> { return wait(this.auto.due()); }
  async autoReplyKnown(channel: string, refs: string[]): Promise<string[]> { return wait(this.auto.known(channel, refs)); }
  async autoReplyOpen(message: AutoReply): Promise<AutoReply | null> { return wait(this.auto.open(message)); }
  async autoReplySave(message: AutoReply): Promise<AutoReply> { return wait(this.auto.put(message)); }
  async autoReplySend(uid: string): Promise<AutoReply> { return wait(this.auto.send(uid)); }
  async autoReplyResolve(uid: string, sent: boolean, text: string): Promise<AutoReply> { return wait(this.auto.resolve(uid, sent, text)); }
  async autoReplyJudge(uid: string, good: boolean, fixed: string): Promise<AutoReply> { return wait(this.auto.judge(uid, good, fixed)); }
  async trainingExport(): Promise<[number, number] | null> { throw new AppError("validacion", "En la demostración no se guardan archivos."); }
  async bankSquare(accountUid: string): Promise<BankSquare | null> {
    const v = await this.bankReconciliation(accountUid);
    if (v.statement_balance_minor === null || !v.statement_date || v.nucleo_balance_minor === null) return wait(null);
    const date = v.statement_date;
    const lines = v.lines.filter((l) => l.date <= date);
    const sum = (list: { amount_minor: number }[]): SquareSum => ({ count: list.length, amount_minor: list.reduce((n, x) => n + x.amount_minor, 0) });
    const gone = v.unmatched.filter((u) => u.date <= date);
    const pend = lines.filter((l) => l.status === "pendiente");
    const s = { in_pending: sum(pend.filter((l) => l.amount_minor > 0)), out_pending: sum(pend.filter((l) => l.amount_minor <= 0)), ignored: sum(lines.filter((l) => l.status === "ignorado")), in_missing: sum(gone.filter((u) => u.amount_minor > 0)), out_missing: sum(gone.filter((u) => u.amount_minor <= 0)) };
    const diff = v.statement_balance_minor - v.nucleo_balance_minor;
    const explained = s.in_pending.amount_minor + s.out_pending.amount_minor + s.ignored.amount_minor - s.in_missing.amount_minor - s.out_missing.amount_minor;
    return wait({ account: v.account.name, date, first_date: lines.map((l) => l.date).sort()[0] ?? date, bank_minor: v.statement_balance_minor, books_minor: v.nucleo_balance_minor, diff_minor: diff, opening_minor: diff - explained, ...s, crossed_minor: 0 });
  }
  /* NÚCLEO Agéntico (demostración): ver `agentic.ts`. */
  private agentic = new DemoAgentic({
    today: () => this.today,
    collectRound: () => this.collectRound(),
    collectSend: (uids) => this.collectSend(uids),
    dashboard: () => this.dashboard(),
    quotesWaiting: () => this.quotes
      .filter((q) => q.status === "enviada" && (!q.valid_until || q.valid_until >= this.today))
      .map((q) => ({ number: q.number, customer: this.quoteSummary(q).customer_name, days: Math.round((Date.parse(`${this.today}T12:00:00Z`) - Date.parse(`${q.issue_date}T12:00:00Z`)) / 86_400_000), total_minor: q.totals.total_minor }))
      .filter((q) => q.days >= 3),
    // La Mesa de pedidos no está en la demostración: «detenida» = efectuada hace más de 2 días y sin documento.
    stuckOrders: async () => this.sales
      .filter((x) => (x.commercial_state === "efectuada" || x.commercial_state === "cerrada") && x.documentation_state === "pendiente" && x.issue_date <= addDays(this.today, -2))
      .sort((a, b) => a.issue_date.localeCompare(b.issue_date))
      .map((x) => `${x.number} · ${this.customers.find((c) => c.uid === x.customer_uid)?.name ?? "Cliente ocasional"} · del ${x.issue_date.slice(8, 10)}-${x.issue_date.slice(5, 7)} → Anotar su boleta o factura`),
  });
  async agentsOverview(): Promise<AgentsOverview> { return wait(await this.agentic.overview()); }
  async agentsPolicySet(input: AgentPolicyInput): Promise<AgentPolicy> { return wait(this.agentic.policySet(input)); }
  async agentsPause(paused: boolean): Promise<AgentPolicy> { return wait(this.agentic.pause(paused)); }
  async agentsProfileSet(input: AgentProfileInput): Promise<AgentProfile> { return wait(this.agentic.profileSet(input)); }
  async agentsOutWait(): Promise<string | null> { return wait(this.agentCalling ? this.agentic.hoursWait() : null); }
  async agentsApprovals(onlyPending = true): Promise<ApprovalRequest[]> { return wait(this.agentic.approvals(onlyPending)); }
  async agentsApprovalDecide(id: number, approve: boolean, note?: string): Promise<ApprovalRequest> { return wait(await this.agentic.approvalDecide(id, approve, note)); }
  async missionCreate(template: string, params?: Record<string, unknown>, shadow = false): Promise<Mission> { return wait(await this.agentic.missionCreate(template, params, shadow, this.agentCalling ? "claude" : "persona")); }
  async missionGet(id: number): Promise<Mission> { return wait(this.agentic.missionGet(id)); }
  async missionsList(onlyActive = false): Promise<Mission[]> { return wait(this.agentic.missionsList(onlyActive)); }
  async missionRun(id: number): Promise<Mission> { return wait(await this.agentic.missionRun(id)); }
  async missionCancel(id: number, note?: string): Promise<Mission> { return wait(this.agentic.missionCancel(id, note)); }
  async missionPause(id: number, paused: boolean): Promise<Mission> { return wait(this.agentic.missionPause(id, paused)); }
  async missionEffects(id: number): Promise<MissionEffect[]> { return wait(this.agentic.missionEffects(id)); }
  async missionEffectResolve(): Promise<MissionEffect> { throw new AppError("no_encontrado", "En la demostración no hay envíos por resolver."); }
  async agentsTick(): Promise<TickReport> { return wait(await this.agentic.tick()); }
  async agentsEvents(onlyNew = true): Promise<AgentEvent[]> { return wait(await this.agentic.eventsList(onlyNew)); }
  async agentsEventTake(id: number): Promise<Mission> { return wait(await this.agentic.eventTake(id, this.agentCalling ? "claude" : "persona")); }
  async agentsEventDismiss(id: number): Promise<void> { this.agentic.eventDismiss(id); return wait(undefined); }
  async goalsList(archived = false): Promise<AgentGoal[]> { return wait(await this.agentic.goalsList(archived)); }
  async goalSave(goal: AgentGoalInput): Promise<AgentGoal> { return wait(await this.agentic.goalSave(goal)); }
  async goalArchive(uid: string): Promise<void> { this.agentic.goalArchive(uid); return wait(undefined); }
  async memoryList(status = "", topic = ""): Promise<MemoryItem[]> { return wait(this.agentic.memoryList(status, topic)); }
  async memorySearch(query: string, limit = 8): Promise<MemoryItem[]> { return wait(this.agentic.memorySearch(query, limit)); }
  async memoryAdd(item: MemoryInput): Promise<MemoryItem> { return wait(this.agentic.memoryAdd(item, this.agentCalling)); }
  async memoryCorrect(uid: string, item: MemoryInput): Promise<MemoryItem> { return wait(this.agentic.memoryCorrect(uid, item)); }
  async memoryResolve(uid: string, accept: boolean): Promise<MemoryItem> { return wait(this.agentic.memoryResolve(uid, accept)); }
  async memoryRetire(uid: string): Promise<void> { this.agentic.memoryRetire(uid); return wait(undefined); }
  async followupTemplate(): Promise<MailTemplate> { return wait(this.agentic.followupTemplate()); }
  async followupTemplateSave(template: MailTemplate): Promise<MailTemplate> { return wait(this.agentic.followupTemplateSave(template)); }
  async assistantBudget(): Promise<BudgetView> { return wait(this.agentic.budget()); }
  async collectRound(): Promise<CollectRound> {
    this.require("dinero.ver");
    const t = this.today, cfg = this.collectCfg;
    const by = new Map<string, CollectItem>();
    for (const s of this.sales) {
      if (!s.customer_uid || !(s.commercial_state === "efectuada" || s.commercial_state === "cerrada")) continue;
      const pending = s.totals.total_minor - this.paid(s);
      if (pending <= 0) continue;
      const c = this.customers.find((x) => x.uid === s.customer_uid);
      if (!c) continue;
      const due = s.due_date ?? s.issue_date;
      const late = daysBetween(due, t);
      const it = by.get(c.uid) ?? { customer_uid: c.uid, customer_name: c.name, email: c.email?.trim() || null, docs: [], total_minor: 0, overdue_minor: 0, max_days_late: -Infinity, last_reminder_at: null, state: "listo" as const };
      it.docs.push({ number: s.number, sale_uid: s.uid, due_date: due, pending_minor: pending, days_late: late });
      it.total_minor += pending;
      if (late > 0) it.overdue_minor += pending;
      it.max_days_late = Math.max(it.max_days_late, late);
      by.set(c.uid, it);
    }
    const qualifies = (d: CollectDoc) => d.days_late >= Math.max(cfg.min_days, 1) || (cfg.before_days > 0 && d.days_late <= 0 && -d.days_late <= cfg.before_days);
    const items = [...by.values()].filter((i) => i.docs.some(qualifies)).map((i) => {
      const last = this.mail.log.find((r) => r.kind === "cobro" && r.status === "enviado" && r.customer_name === i.customer_name)?.sent_at ?? null;
      const recent = !!last && daysBetween(last.slice(0, 10), t) < cfg.repeat_days;
      return { ...i, last_reminder_at: last, state: (cfg.excluded.includes(i.customer_uid) ? "excluido" : !i.email ? "sin_correo" : recent ? "reciente" : "listo") as CollectItem["state"] };
    }).sort((a, b) => b.max_days_late - a.max_days_late || b.overdue_minor - a.overdue_minor || a.customer_name.localeCompare(b.customer_name));
    return wait({
      today: t, mail_ready: !!this.mail.cfg, agent_send: !!this.mail.cfg?.agent_send, settings: structuredClone(cfg), last: { ...this.collectLast }, items,
      ready: items.filter((i) => i.state === "listo").length, total_minor: items.reduce((a, i) => a + i.total_minor, 0), overdue_minor: items.reduce((a, i) => a + i.overdue_minor, 0), due_now: false,
    });
  }
  async collectSaveSettings(v: CollectSettings): Promise<CollectSettings> {
    this.notAgentSetting("cobranza");
    if (!["avisar", "enviar"].includes(v.mode)) throw new AppError("validacion", "Modo: avisar o enviar.");
    if (v.enabled && !v.weekdays.length) throw new AppError("validacion", "Elige al menos un día para la ronda programada.");
    if (v.weekdays.some((d) => d < 1 || d > 7) || v.hour < 0 || v.hour > 23 || v.max_per_run < 1 || v.max_per_run > 200) throw new AppError("validacion", "Revisa los días, la hora y el tope de la ronda.");
    this.collectCfg = { ...structuredClone(v), weekdays: [...new Set(v.weekdays)].sort(), excluded: v.excluded.filter((u) => this.customers.some((c) => c.uid === u)) };
    return wait(structuredClone(this.collectCfg));
  }
  async collectSend(customerUids?: string[] | null): Promise<CollectResult> {
    const round = await this.collectRound();
    if (!round.mail_ready) throw new AppError("validacion", "Configura primero el correo de la empresa (Configuración → Integraciones → Correo).");
    const chosen = customerUids?.length
      ? customerUids.map((u) => {
        const it = round.items.find((i) => i.customer_uid === u);
        if (!it) throw new AppError("validacion", "Ese cliente no está en la ronda de cobranza de hoy.");
        if (it.state === "excluido") throw new AppError("validacion", `${it.customer_name} está marcado como «no enviar recordatorios».`);
        if (it.state === "sin_correo") throw new AppError("validacion", `${it.customer_name} no tiene correo en su ficha.`);
        return it;
      })
      : round.items.filter((i) => i.state === "listo").slice(0, round.settings.max_per_run);
    for (const it of chosen) await this.mailSend({ ...(await this.mailDraft("cobro", it.customer_uid)), reference: it.docs.map((d) => d.number).slice(0, 6).join(", ") });
    this.collectLast = { ...this.collectLast, last_run_at: new Date().toISOString(), last_sent: chosen.length, last_failed: 0, last_kind: "manual" };
    return wait({ sent: chosen.length, failed: 0, errors: [] });
  }
  async salesGoal(): Promise<GoalProgress | null> {
    const goal = this.digestCfg.goal_minor;
    if (goal <= 0) return wait(null);
    const ym = this.today.slice(0, 7);
    const sold = this.liveSales().filter((s) => s.issue_date.startsWith(ym)).reduce((a, s) => a + s.totals.total_minor, 0);
    let left = 0;
    for (let d = this.today; d.startsWith(ym); d = addDays(d, 1)) { const w = new Date(`${d}T12:00:00`).getDay(); if (w >= 1 && w <= 5) left++; }
    const remaining = Math.max(goal - sold, 0);
    return wait({ goal_minor: goal, sold_minor: sold, remaining_minor: remaining, progress_ppm: Math.floor((sold * 1_000_000) / goal), workdays_left: left, per_workday_minor: left ? Math.floor(remaining / left) : remaining });
  }
  async digestPreview(): Promise<DigestPreview> {
    this.require("dinero.ver");
    const d = await this.dashboard();
    const b = await this.business();
    const goal = await this.salesGoal();
    const body = [
      `Informe de ${b.name} — ${dmy(this.today)}`, "", "VENTAS",
      `Hoy, hasta ahora: ${formatCLP(d.today_sales_minor)} en ${d.today_sales_count} ${d.today_sales_count === 1 ? "venta" : "ventas"}`,
      `Este mes: ${formatCLP(d.month_sales_minor)} (el mes anterior, a la misma fecha: ${formatCLP(d.month_prev_same_minor)})`,
      ...(goal ? [goal.remaining_minor === 0
        ? `Meta del mes: ${formatCLP(goal.goal_minor)} · cumplida (${Math.round(goal.progress_ppm / 10_000)} %)`
        : `Meta del mes: ${formatCLP(goal.goal_minor)} · llevas ${Math.round(goal.progress_ppm / 10_000)} % · faltan ${formatCLP(goal.remaining_minor)} (${formatCLP(goal.per_workday_minor)} por día hábil; quedan ${goal.workdays_left})`] : []),
      "", "RESULTADO DEL MES", `Compras: ${formatCLP(d.month_purchases_minor)} · Gastos: ${formatCLP(d.month_expenses_minor)}`, `Utilidad estimada: ${formatCLP(d.month_profit_minor)}`,
      "", "DINERO", `Disponible: ${formatCLP(d.cash_minor)}`, `Te deben: ${formatCLP(d.receivable_minor)}${d.receivable_overdue_minor > 0 ? ` (atrasado: ${formatCLP(d.receivable_overdue_minor)})` : ""}`, `Debes: ${formatCLP(d.payable_minor)}`,
      ...(d.tax_estimate_minor !== null ? [`IVA estimado del mes: ${formatCLP(d.tax_estimate_minor)}`] : []),
      ...(d.alerts.length ? ["", "REQUIERE TU ATENCIÓN", ...d.alerts.map((a) => `- ${a.title}: ${a.detail}`)] : []),
      ...(d.low_stock.length ? ["", "POCO STOCK", ...d.low_stock.slice(0, 12).map((p) => `- ${p.name}: quedan ${p.on_hand_milli / 1000} (mínimo ${p.min_milli / 1000})`)] : []),
    ].join("\n");
    return wait({
      settings: structuredClone(this.digestCfg), last: { last_run_date: null, last_run_at: null, last_ok: false, last_error: null }, mail_ready: !!this.mail.cfg,
      to: this.digestCfg.to || this.mail.cfg?.from_email || "", subject: `Informe de ${b.name} — ${dmy(this.today)} · ventas del mes ${formatCLP(d.month_sales_minor)}`, body, goal,
    });
  }
  async digestSaveSettings(v: DigestSettings): Promise<DigestPreview> {
    this.notAgentSetting("informe");
    if (v.enabled && !v.weekdays.length) throw new AppError("validacion", "Elige al menos un día para el informe.");
    if (v.to.trim() && v.to.split(/[,;]/).some((a) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.trim()))) throw new AppError("validacion", "El destinatario del informe no es una dirección válida.");
    if (v.goal_minor < 0) throw new AppError("validacion", "La meta no es válida.");
    this.digestCfg = { ...structuredClone(v), to: v.to.trim().toLowerCase() };
    return this.digestPreview();
  }
  async digestSend(): Promise<string> {
    const p = await this.digestPreview();
    await this.mailSend({ kind: "informe", to: p.to, subject: p.subject, body: p.body, customer_uid: null, reference: null, quote_uids: [] });
    return p.to;
  }
  private recurringView(r: RecurringSale): RecurringSale {
    const c = this.customers.find((x) => x.uid === r.customer_uid);
    return { ...structuredClone(r), customer_name: c?.name ?? "", customer_email: c?.email?.trim() || null, total_minor: computeTotals(r.lines, this.taxPpm()).total_minor, due_now: r.active && r.next_date <= this.today };
  }
  async recurringSales(): Promise<RecurringSale[]> { this.require("ventas.ver"); return wait(this.recurringSalesList.map((r) => this.recurringView(r))); }
  async saveRecurringSale(input: RecurringSaleInput, uid?: string | null): Promise<RecurringSale> {
    this.require("ventas.crear");
    if (!input.name.trim()) throw new AppError("validacion", "Ponle un nombre al cobro, por ejemplo «Monitoreo mensual».");
    if (!this.customers.some((c) => c.uid === input.customer_uid)) throw new AppError("validacion", "Elige el cliente al que se le cobra.");
    if (!["mensual", "bimestral", "trimestral", "semestral", "anual"].includes(input.frequency)) throw new AppError("validacion", "Frecuencia: mensual, bimestral, trimestral, semestral o anual.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.next_date)) throw new AppError("validacion", "La fecha del próximo cobro no es una fecha válida.");
    if (input.end_date && input.end_date < input.next_date) throw new AppError("validacion", "La fecha de término es anterior al próximo cobro.");
    this.validateLines(input.lines);
    const prev = uid ? this.recurringSalesList.find((r) => r.uid === uid) : null;
    if (uid && !prev) throw new AppError("no_encontrado", "No encontramos ese cobro recurrente.");
    const rec: RecurringSale = { ...(prev ?? { uid: `rec-${this.recurringSalesList.length + 1}-${Date.now()}`, last_run_date: null, last_sale_uid: null, last_sale_number: null, runs: 0 }), ...structuredClone(input), name: input.name.trim(), customer_name: "", customer_email: null, total_minor: null, due_now: false };
    if (prev) Object.assign(prev, rec); else this.recurringSalesList.push(rec);
    return wait(this.recurringView(rec));
  }
  async deleteRecurringSale(uid: string): Promise<void> { this.require("ventas.crear"); this.recurringSalesList = this.recurringSalesList.filter((r) => r.uid !== uid); return wait(undefined); }
  async recurringRunNow(uid: string): Promise<RecurringNow> {
    const r = this.recurringSalesList.find((x) => x.uid === uid);
    if (!r) throw new AppError("no_encontrado", "No encontramos ese cobro recurrente.");
    const month = new Date(`${r.next_date}T12:00:00`).toLocaleDateString("es-CL", { month: "long", year: "numeric" });
    const sale = await this.saveSale({ doc_type: "VEN", customer_uid: r.customer_uid, issue_date: this.today, lines: structuredClone(r.lines), notes: `${r.name} · ${month}`, terms: null });
    let number = sale.number;
    if (r.confirm) number = (await this.effectSale(sale.uid, { mode: "credito", method: "", due_date: addDays(this.today, r.credit_days) })).number;
    const months = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 }[r.frequency];
    const d = new Date(`${r.next_date}T12:00:00`); d.setMonth(d.getMonth() + months);
    Object.assign(r, { next_date: d.toISOString().slice(0, 10), last_run_date: this.today, last_sale_uid: sale.uid, last_sale_number: number, runs: r.runs + 1 });
    if (r.end_date && r.next_date > r.end_date) r.active = false;
    return wait({ sales: [number], mails_sent: 0, notes: r.send_mail ? ["Demostración: el aviso al cliente no se envía."] : [] });
  }
  async bankRules(): Promise<BankRule[]> { this.require("dinero.ver"); return wait(structuredClone(this.bankRuleList)); }
  async saveBankRule(input: BankRuleInput, uid?: string | null): Promise<BankRule[]> {
    this.require("dinero.registrar");
    const fold = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const pattern = fold(input.pattern ?? "");
    const rut = input.rut?.trim() ? input.rut.replace(/[^0-9kK]/g, "").toUpperCase() : null;
    if (!rut && pattern.length < 3) throw new AppError("validacion", "Escribe el texto que debe aparecer en la glosa (al menos 3 letras) o el RUT.");
    let target = "se ignora";
    if (input.action === "cliente") { const c = this.customers.find((x) => x.uid === input.customer_uid); if (!c) throw new AppError("validacion", "Elige el cliente."); target = c.name; }
    else if (input.action === "proveedor") { const v = this.suppliers.find((x) => x.uid === input.supplier_uid); if (!v) throw new AppError("validacion", "Elige el proveedor."); target = v.name; }
    else if (input.action === "gasto") { const k = (await this.expenseCategories()).find((x) => x.id === input.category_id); if (!k) throw new AppError("validacion", "Elige la categoría del gasto."); target = `gasto de ${k.name}`; }
    else if (input.action === "traspaso") {
      const who = input.explicit ? undefined : this.partyOf(rut, pattern, input.direction !== "cargo");
      if (who) throw new AppError("validacion", `${who.name} es tu ${who.kind}: sus movimientos son ${who.kind === "cliente" ? "cobros" : "pagos"}, no traspasos entre tus cuentas. Haz la regla de ${who.kind}, o confirma que de verdad es un traspaso.`);
      const a = (await this.moneyAccounts()).find((x) => x.uid === input.account_uid); if (!a) throw new AppError("validacion", "Elige la otra cuenta."); target = `traspaso con ${a.name}`; }
    else if (!input.note?.trim()) throw new AppError("validacion", "Escribe por qué se ignoran esos movimientos.");
    const prev = uid ? this.bankRuleList.find((r) => r.uid === uid) : null;
    if (uid && !prev) throw new AppError("no_encontrado", "No encontramos esa regla.");
    const rule: BankRule = {
      uid: prev?.uid ?? `regla-${this.bankRuleList.length + 1}-${Date.now()}`, name: input.name?.trim() || `${pattern ? pattern.toUpperCase() : `RUT ${rut}`} → ${target}`, pattern, rut, direction: input.direction, action: input.action,
      customer_uid: input.action === "cliente" ? input.customer_uid ?? null : null, supplier_uid: input.action === "proveedor" ? input.supplier_uid ?? null : null,
      category_id: input.action === "gasto" ? input.category_id ?? null : null, account_uid: input.action === "traspaso" ? input.account_uid ?? null : null, target,
      tax_included: input.action === "gasto" ? !!input.tax_included : null, note: input.note?.trim() || null, origin: "manual", hits: prev?.hits ?? 0, last_hit_at: prev?.last_hit_at ?? null, active: input.active ?? true,
    };
    if (prev) Object.assign(prev, rule); else this.bankRuleList.push(rule);
    return this.bankRules();
  }
  async deleteBankRule(uid: string): Promise<BankRule[]> { this.require("dinero.registrar"); this.bankRuleList = this.bankRuleList.filter((r) => r.uid !== uid); return this.bankRules(); }
  private serialKey(t: string) { return t.replace(/[^\p{L}\p{N}]/gu, "").toUpperCase(); }
  private serialView(x: Serial): Serial {
    return { ...x, due_in_days: x.certificate_due ? daysBetween(this.today, x.certificate_due) : null };
  }
  async serials(f: SerialFilter = {}): Promise<Serial[]> {
    this.require("productos.ver");
    const q = f.query?.trim().toLowerCase() ?? "";
    const key = this.serialKey(q);
    const limit = f.due_within_days != null ? addDays(this.today, f.due_within_days) : null;
    return wait(this.serialList.filter((x) =>
      (!q || (key && this.serialKey(x.serial).includes(key)) || [x.product_name, x.product_sku, x.customer_name ?? "", x.certificate_number ?? ""].some((t) => t.toLowerCase().includes(q)))
      && (!f.product_uid || x.product_uid === f.product_uid) && (!f.customer_uid || x.customer_uid === f.customer_uid) && (!f.sale_uid || x.sale_uid === f.sale_uid)
      && (!f.status || x.status === f.status) && (!limit || (!!x.certificate_due && x.certificate_due <= limit && x.status !== "baja")),
    ).map((x) => this.serialView(x)));
  }
  async saveSerial(input: SerialInput, uid?: string | null): Promise<Serial> {
    this.require("productos.editar");
    const p = this.products.find((x) => x.uid === input.product_uid);
    if (!p) throw new AppError("validacion", "Elige el producto de esa serie.");
    const serial = input.serial.trim();
    if (!this.serialKey(serial)) throw new AppError("validacion", "Escribe el número de serie.");
    if (this.serialList.some((x) => x.uid !== uid && x.product_uid === p.uid && this.serialKey(x.serial) === this.serialKey(serial))) throw new AppError("validacion", `La serie ${serial} ya está registrada para ${p.name}.`);
    if (input.certificate_date && input.certificate_due && input.certificate_due < input.certificate_date) throw new AppError("validacion", "La próxima calibración es anterior a la fecha del certificado.");
    const prev = uid ? this.serialList.find((x) => x.uid === uid) : null;
    if (uid && !prev) throw new AppError("no_encontrado", "No encontramos esa serie.");
    if (prev?.status === "vendido" && input.status) throw new AppError("validacion", "Una serie vendida cambia de estado al quitarla de la venta.");
    const row: Serial = {
      ...(prev ?? { uid: `serie-${this.serialList.length + 1}-${Date.now()}`, sale_uid: null, sale_number: null, customer_uid: null, customer_name: null, sold_at: null }),
      serial, product_uid: p.uid, product_name: p.name, product_sku: p.sku, status: prev?.status === "vendido" ? "vendido" : input.status ?? prev?.status ?? "en_stock",
      certificate_number: input.certificate_number?.trim() || null, certificate_date: input.certificate_date || null, certificate_due: input.certificate_due || null,
      certificate_lab: input.certificate_lab?.trim() || null, certificate_file: input.certificate_file?.trim() || null, notes: input.notes?.trim() || null, due_in_days: null,
    };
    if (prev) Object.assign(prev, row); else this.serialList.unshift(row);
    return wait(this.serialView(row));
  }
  async addSerials(productUid: string, serials: string[]): Promise<SerialBulkReport> {
    const rep: SerialBulkReport = { added: 0, duplicates: [] };
    for (const raw of serials) {
      if (!this.serialKey(raw)) continue;
      try { await this.saveSerial({ product_uid: productUid, serial: raw }); rep.added++; } catch (e) { if (e instanceof AppError && e.message.includes("ya está registrada")) rep.duplicates.push(raw.trim()); else throw e; }
    }
    return rep;
  }
  async assignSerials(saleUid: string, serialUids: string[]): Promise<Serial[]> {
    this.require("ventas.crear");
    const s = this.findSale(saleUid);
    // Todo o nada: si una serie no corresponde, ninguna queda asignada.
    const before = structuredClone(this.serialList);
    try { this.assignEach(s, serialUids); } catch (e) { this.serialList = before; throw e; }
    return this.serials({ sale_uid: saleUid });
  }
  private assignEach(s: SaleRec, serialUids: string[]): void {
    const saleUid = s.uid;
    for (const u of serialUids) {
      const x = this.serialList.find((y) => y.uid === u);
      if (!x) throw new AppError("no_encontrado", "No encontramos esa serie.");
      if (x.status === "baja") throw new AppError("validacion", `La serie ${x.serial} está dada de baja.`);
      if (x.status === "vendido" && x.sale_uid !== saleUid) throw new AppError("validacion", `La serie ${x.serial} ya está en la venta ${x.sale_number}.`);
      const sold = s.lines.filter((l) => l.product_uid === x.product_uid).reduce((a, l) => a + l.qty_milli, 0);
      if (sold <= 0) throw new AppError("validacion", `La venta ${s.number} no incluye ${x.product_name} (serie ${x.serial}).`);
      const already = this.serialList.filter((y) => y.sale_uid === saleUid && y.product_uid === x.product_uid && y.uid !== u).length;
      if ((already + 1) * 1000 > sold) throw new AppError("validacion", `La venta ${s.number} tiene ${sold / 1000} unidad(es) de ${x.product_name} y ya tiene ${already} serie(s) asignadas.`);
      Object.assign(x, { status: "vendido", sale_uid: s.uid, sale_number: s.number, customer_uid: s.customer_uid, customer_name: s.customer_uid ? this.customerName(s.customer_uid) : null, sold_at: s.issue_date });
    }
  }
  async releaseSerial(uid: string): Promise<Serial> {
    const x = this.serialList.find((y) => y.uid === uid);
    if (!x || x.status !== "vendido") throw new AppError("validacion", "Esa serie no está asignada a una venta.");
    Object.assign(x, { status: "en_stock", sale_uid: null, sale_number: null, customer_uid: null, customer_name: null, sold_at: null });
    return wait(this.serialView(x));
  }
  async deleteSerial(uid: string): Promise<void> {
    const x = this.serialList.find((y) => y.uid === uid);
    if (x?.status === "vendido") throw new AppError("validacion", "Esa serie está en una venta: quítala de la venta primero.");
    this.serialList = this.serialList.filter((y) => y.uid !== uid);
    return wait(undefined);
  }
  async siiStartImport(files: StartFile[]): Promise<StartReport> {
    if (!files.length) throw new AppError("validacion", "Elige los archivos del Registro de Compras y Ventas que descargaste del SII.");
    const rep: StartReport = { files: [], periods: [], sales_docs: 0, sales_total_minor: 0, purchases_docs: 0, purchases_total_minor: 0, sales_imported: 0, sales_existing: 0, sales_errors: 0, customers_created: 0, suppliers_created: 0, credit_notes: 0, credit_notes_minor: 0, notes: [] };
    const seen = new Set<string>();
    for (const f of files) {
      const fail = (message: string) => rep.files.push({ name: f.name, direction: null, period: null, documents: 0, total_minor: 0, status: "error", message });
      const lower = f.name.toLowerCase();
      const header = (f.text.split(/\r?\n/).find((l) => l.trim()) ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const direction = lower.includes("venta") ? "venta" : lower.includes("compra") ? "compra" : header.includes("rutcliente") ? "venta" : header.includes("rutproveedor") ? "compra" : null;
      if (!direction) { fail("No se reconoce si es el registro de compras o el de ventas."); continue; }
      let rows;
      try { rows = parseRcv(f.text).rows; } catch (e) { fail((e as Error).message); continue; }
      const m = (f.name.match(/\d+/g) ?? []).find((r) => r.length === 6 && Number(r.slice(4)) >= 1 && Number(r.slice(4)) <= 12 && Number(r.slice(0, 4)) >= 2000);
      const period = m ? `${m.slice(0, 4)}-${m.slice(4)}` : rows.find((r) => r.issue_date)?.issue_date?.slice(0, 7) ?? null;
      if (!period) { fail("No se pudo saber de qué mes es el archivo."); continue; }
      if (seen.has(`${period}|${direction}`)) { fail(`Ya venía otro archivo de ${direction === "venta" ? "ventas" : "compras"} de ${period}: se usó el primero.`); continue; }
      seen.add(`${period}|${direction}`);
      try { await this.importRcv(period, direction, f.name, f.text); } catch (e) { fail((e as Error).message); continue; }
      const total = rows.reduce((a, r) => a + (r.sii_type === 61 ? -r.total : r.total), 0);
      if (direction === "venta") {
        rep.sales_docs += rows.length; rep.sales_total_minor += total;
        const nc = rows.filter((r) => r.sii_type === 61);
        rep.credit_notes += nc.length; rep.credit_notes_minor += nc.reduce((a, r) => a + r.total, 0);
      } else { rep.purchases_docs += rows.length; rep.purchases_total_minor += total; }
      if (!rep.periods.includes(period)) rep.periods.push(period);
      rep.files.push({ name: f.name, direction, period, documents: rows.length, total_minor: total, status: "ok", message: null });
    }
    rep.periods.sort();
    rep.notes.push("Demostración: los registros quedan cargados en Impuestos; las ventas históricas y los proveedores se crean en la aplicación de escritorio.");
    return wait(rep, 300);
  }
  /* Facturación electrónica propia (simulada: no hay SII en la demostración). */
  private sii = {
    setup: { ambiente: "certificacion", emisor: { giro: "", actecos: [], direccion: "", comuna: "", ciudad: "", sucursal: null, rut_envia: "", unidad_sii: "" }, resolucion_fecha: null, resolucion_numero: null } as SiiSetup,
    cert: null as SiiStatus["certificado"],
    folios: [] as SiiStatus["folios"],
  };
  async siiStatus(): Promise<SiiStatus> {
    const b = await this.business();
    const { setup, cert, folios } = this.sii;
    const e = setup.emisor;
    const falt: string[] = [];
    if (!b.rut) falt.push("el RUT de la empresa (Configuración → Mi negocio)");
    if (!e.giro.trim()) falt.push("el giro como está en el SII");
    if (!e.actecos.length) falt.push("al menos un código de actividad económica");
    if (!(e.direccion || b.address) || !e.comuna) falt.push("la dirección y comuna de la casa matriz");
    if (!setup.resolucion_fecha) falt.push("la fecha de resolución del SII");
    if (!cert) falt.push("el certificado digital (.pfx)");
    if (!folios.some((f) => f.ambiente === setup.ambiente && f.restantes > 0)) falt.push(`folios (CAF) del ambiente de ${setup.ambiente === "certificacion" ? "certificación" : "producción"}`);
    return wait({ ambiente: setup.ambiente, rut: b.rut, razon_social: b.legal_name ?? b.name, emisor: e, resolucion_fecha: setup.resolucion_fecha, resolucion_numero: setup.resolucion_numero, certificado: cert, folios, faltantes: falt });
  }
  async siiSaveSetup(setup: SiiSetup): Promise<SiiStatus> {
    this.require("config.editar");
    if (setup.emisor.actecos.length > 4) throw new AppError("validacion", "El SII admite hasta 4 actividades económicas por documento.");
    if (setup.resolucion_fecha && !/^\d{4}-\d{2}-\d{2}$/.test(setup.resolucion_fecha)) throw new AppError("validacion", "La fecha de resolución va como AAAA-MM-DD.");
    if (setup.ambiente === "produccion" && (!setup.resolucion_fecha || !setup.resolucion_numero)) throw new AppError("validacion", "Para emitir documentos reales se necesita la resolución que entrega el SII al terminar la certificación.");
    this.sii.setup = structuredClone(setup);
    return this.siiStatus();
  }
  async siiLoadCertificate(_path: string, password: string): Promise<SiiStatus> {
    this.require("config.editar");
    if (!password) throw new AppError("validacion", "La clave del certificado no es correcta.");
    this.sii.cert = { nombre: "PERSONA DE DEMOSTRACIÓN", rut: "11111111-1", vence: "Nov 22 12:00:00 2027 GMT" };
    return this.siiStatus();
  }
  async siiLoadCaf(_path: string): Promise<SiiStatus> {
    this.require("config.editar");
    const n = this.sii.folios.length;
    const desde = n * 50 + 1;
    this.sii.folios.push({ id: n + 1, ambiente: this.sii.setup.ambiente, tipo: 33, tipo_nombre: "Factura electrónica", desde, hasta: desde + 49, siguiente: desde, restantes: 50, reutilizables: 0, autorizado: this.today });
    return this.siiStatus();
  }
  async siiTestConnection(): Promise<string> {
    if (!this.sii.cert) throw new AppError("validacion", "Carga primero el certificado digital.");
    return wait("Demostración: en el escritorio NÚCLEO pide semilla y token al SII con tu certificado.");
  }
  private siiDocs: SiiDocument[] = [];
  private siiInputs = new Map<number, SiiIssueInput>();
  async siiPrintData(id: number): Promise<SiiPrintDoc> {
    const d = this.siiDocs.find((x) => x.id === id);
    const input = this.siiInputs.get(id);
    if (!d || !input) throw new AppError("no_encontrado", "No existe el documento.");
    const b = await this.business();
    const e = this.sii.setup.emisor;
    const ppm = input.tipo === 34 ? 0 : this.taxPpm() ?? 0;
    const netoL = input.detalle.filter((l) => !l.exento).reduce((a, l) => a + l.monto, 0);
    const exento = input.detalle.filter((l) => l.exento).reduce((a, l) => a + l.monto, 0);
    const neto = netoL - input.descuentos_globales.filter((g) => !g.exento).reduce((a, g) => a + (g.porcentaje ? Math.round((netoL * g.porcentaje) / 100) : g.monto ?? 0) * (g.recargo ? -1 : 1), 0);
    const iva = Math.round((neto * ppm) / 1_000_000);
    // Timbre de muestra: barras sin significado (el real lo arma el programa instalado).
    let bars = "", x = 0;
    for (let i = 0; x < 300; i++) { const w = 1 + ((i * 7 + id * 3) % 4); if (i % 2 === 0) bars += `M${x} 0h${w}v100h-${w}z`; x += w; }
    return wait({
      id, ambiente: d.ambiente, tipo: d.tipo, tipo_nombre: d.tipo_nombre, folio: d.folio, fecha: d.fecha, vencimiento: input.vencimiento, forma_pago: input.forma_pago, ind_traslado: input.ind_traslado,
      emisor: { rut: (b.rut ?? "").replace(/\./g, ""), razon_social: b.legal_name ?? b.name, giro: e.giro, direccion: e.direccion || b.address, comuna: e.comuna, ciudad: e.ciudad || null, telefono: b.phone, correo: b.email, contacto: null },
      receptor: { ...input.receptor, telefono: null },
      lineas: input.detalle.map((l) => ({ codigo: l.codigo, nombre: l.nombre, descripcion: l.descripcion, cantidad: l.cantidad_milli == null ? null : l.cantidad_milli / 1000, unidad: l.unidad, precio: l.precio,
        descuento_pct: l.descuento_pct, descuento_monto: l.descuento_monto, monto: l.monto, exento: l.exento })),
      globales: input.descuentos_globales.map((g) => ({ recargo: g.recargo, glosa: g.glosa, tipo_valor: g.porcentaje ? "%" : "$", valor: g.porcentaje ?? g.monto ?? 0, exento: g.exento })),
      referencias: input.referencias.map((r) => ({ tipo: r.tipo, tipo_nombre: r.tipo === "SET" ? "Set de pruebas" : `Documento ${r.tipo}`, folio: r.folio, fecha: r.fecha, codigo: r.codigo, razon: r.razon })),
      totales: { neto: netoL > 0 || exento === 0 ? neto : null, exento: exento || null, tasa_iva: ppm ? ppm / 10_000 : null, iva: netoL > 0 || exento === 0 ? iva : null, total: d.total_minor },
      unidad_sii: e.unidad_sii, resolucion_numero: this.sii.setup.resolucion_numero ?? 0, resolucion_anio: (this.sii.setup.resolucion_fecha ?? "").slice(0, 4),
      timbre_svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100" shape-rendering="crispEdges"><rect width="300" height="100" fill="#fff"/><path fill="#000" d="${bars}"/></svg>`,
      cedible: [33, 34, 52].includes(d.tipo),
    });
  }
  async siiSavePdf(id: number, folder: string | null, pdf: Uint8Array, cedible = false): Promise<SiiSavedPdf> {
    const d = this.siiDocs.find((x) => x.id === id);
    if (!d) throw new AppError("no_encontrado", "No existe el documento.");
    if (pdf.length < 5 || String.fromCharCode(...pdf.subarray(0, 5)) !== "%PDF-") throw new AppError("validacion", "El archivo no es un PDF válido: vuelve a generarlo.");
    if (cedible && ![33, 34, 52].includes(d.tipo)) throw new AppError("validacion", "Ese documento no lleva ejemplar cedible.");
    const name = `${d.tipo}-${d.folio}${cedible ? "-cedible" : ""}.pdf`;
    this.pdfSaved.add(id);
    return wait({ name, path: `${folder?.trim() || this.pdfFolder || "Documentos/NUCLEO ERP Documentos SII"}/${name}`, bytes: pdf.length });
  }
  /** Igual que `sii_exchange.rs`: casilla del cliente y si le falta recibir el documento. */
  private siiExchange(d: SiiDocument): SiiDocument {
    const sale = this.siiInputs.get(d.id)?.sale_uid ?? null;
    const cust = this.siiCustomer(d);
    const oc = (this.siiInputs.get(d.id)?.referencias ?? []).some((r) => r.tipo === "801" && /^\d+-\d+-[a-z]{2}\d{2}$/i.test(r.folio.trim()));
    const to = cust?.dte_email ?? null;
    return { ...d, sale_uid: sale, xml_to: to, xml_needed: d.ambiente === "produccion" && d.tipo !== 52 && ["aceptado", "reparos"].includes(d.estado) && !d.xml_sent_at && !d.claim && !(d.related ?? "").startsWith("ANULADA") && (!!to || oc) };
  }
  private siiCustomer(d: SiiDocument) {
    const sale = this.siiInputs.get(d.id)?.sale_uid;
    const uidOf = sale ? this.sales.find((s) => s.uid === sale)?.customer_uid : null;
    const key = (r: string | null | undefined) => (r ?? "").replace(/[^\dkK]/g, "").toUpperCase();
    return this.customers.find((c) => c.uid === uidOf) ?? this.customers.find((c) => !!c.rut && key(c.rut) === key(d.receptor_rut));
  }
  async siiXmlDraft(id: number): Promise<MailDraft> {
    const d = this.siiDocs.find((x) => x.id === id);
    if (!d) throw new AppError("no_encontrado", "No existe el documento.");
    const oc = (this.siiInputs.get(id)?.referencias ?? []).filter((r) => r.tipo === "801").map((r) => r.folio);
    const b = await this.business();
    return wait({ kind: "otro", to: this.siiCustomer(d)?.dte_email ?? "", subject: `XML ${d.tipo_nombre.toLowerCase()} N° ${d.folio} · ${b.legal_name ?? b.name}`,
      body: `Adjuntamos el XML de ${d.tipo_nombre.toLowerCase()} N° ${d.folio}, a ${d.receptor} (RUT ${d.receptor_rut}) por ${formatCLP(d.total_minor)}.${oc.length ? `\nOrden de compra: ${oc.join(", ")}.` : ""}`,
      customer_uid: this.siiCustomer(d)?.uid ?? null, reference: `XML ${d.tipo_nombre} ${d.folio}`, sii_xmls: [id] });
  }
  async siiSetCasilla(id: number, emails: string): Promise<SiiDocument> {
    this.require("clientes.editar");
    const d = this.siiDocs.find((x) => x.id === id);
    const c = d && this.siiCustomer(d);
    if (!d || !c) throw new AppError("validacion", "Ese documento no tiene un cliente en NÚCLEO: créalo con su RUT para guardar su casilla.");
    const list = emails.toLowerCase().split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const bad = list.find((e) => !/^\S+@\S+\.\S+$/.test(e));
    if (bad) throw new AppError("validacion", `La casilla para el XML no es un correo válido: ${bad}`);
    c.dte_email = list.join(", ") || null;
    return wait(this.siiExchange(d));
  }
  async siiClaims(_ids?: number[]): Promise<SiiDocument[]> { return wait([]); }
  async siiDocuments(): Promise<SiiDocument[]> { return wait([...this.siiDocs].reverse().map((d) => this.siiExchange(d))); }
  private pdfFolder: string | null = null;
  private pdfSaved = new Set<number>();
  async siiPdfFolder(): Promise<string | null> { return wait(this.pdfFolder); }
  async siiSetPdfFolder(folder: string | null): Promise<string | null> { this.pdfFolder = folder?.trim() || null; return wait(this.pdfFolder); }
  async siiPdfPending(): Promise<SiiDocument[]> { return wait(this.siiDocs.filter((d) => d.ambiente === "produccion" && (d.estado === "aceptado" || d.estado === "reparos") && !this.pdfSaved.has(d.id))); }
  async siiAwaitingStatus(): Promise<SiiDocument[]> {
    const seen = new Set<string | null>();
    return wait(this.siiDocs.filter((d) => d.estado === "enviado" && d.track_id && !seen.has(d.track_id) && (seen.add(d.track_id), true)));
  }
  async siiIssue(input: SiiIssueInput): Promise<SiiDocument> {
    this.require("ventas.documentar");
    const st = await this.siiStatus();
    if (st.faltantes.length) throw new AppError("validacion", `Falta ${st.faltantes[0]}.`);
    const f = this.sii.folios.find((x) => x.ambiente === this.sii.setup.ambiente && x.tipo === input.tipo && x.restantes > 0);
    if (!f) throw new AppError("validacion", "No quedan folios de ese documento: carga un CAF nuevo.");
    if (!input.receptor.rut.trim() || !input.receptor.razon_social.trim()) throw new AppError("validacion", "Falta el RUT o la razón social del receptor.");
    if (!input.detalle.length) throw new AppError("validacion", "El documento debe tener al menos una línea.");
    const exento = input.detalle.filter((d) => d.exento).reduce((a, d) => a + d.monto, 0);
    const netoL = input.detalle.filter((d) => !d.exento).reduce((a, d) => a + d.monto, 0);
    const neto = netoL - input.descuentos_globales.filter((g) => !g.exento).reduce((a, g) => a + (g.porcentaje ? Math.round((netoL * g.porcentaje) / 100) : g.monto ?? 0) * (g.recargo ? -1 : 1), 0);
    const total = exento + neto + (input.tipo === 34 ? 0 : Math.round((neto * (this.taxPpm() ?? 0)) / 1_000_000));
    const doc: SiiDocument = { id: this.siiDocs.length + 1, ambiente: this.sii.setup.ambiente, tipo: input.tipo, tipo_nombre: f.tipo_nombre, folio: f.siguiente,
      fecha: input.fecha || this.today, receptor_rut: input.receptor.rut, receptor: input.receptor.razon_social, total_minor: total, estado: "firmado", track_id: null, glosa: null, created_at: new Date().toISOString() };
    f.siguiente += 1; f.restantes -= 1;
    this.siiDocs.push(doc);
    this.siiInputs.set(doc.id, structuredClone(input));
    return wait(doc);
  }
  async siiSaleDraft(saleUid: string): Promise<SiiIssueInput> {
    this.require("ventas.documentar");
    const v = await this.sale(saleUid);
    if (!["efectuada", "cerrada"].includes(v.commercial_state)) throw new AppError("estado", "Solo se emite el documento de una venta efectuada.");
    if ([...this.siiInputs.entries()].some(([id, i]) => i.sale_uid === saleUid && this.siiDocs.some((d) => d.id === id && d.estado !== "rechazado"))) throw new AppError("validacion", "Esta venta ya tiene su documento tributario.");
    const f = this.customers.find((c) => c.uid === v.customer_uid);
    const t0 = v.terms?.receiver;
    const r = { rut: t0?.rut ?? f?.rut ?? null, name: t0?.name ?? f?.name ?? null, activity: t0?.activity ?? f?.business_activity ?? null, address: t0?.address ?? f?.address ?? null,
      commune: t0?.commune ?? f?.commune ?? null, city: t0?.city ?? f?.city ?? null, contact: t0?.contact ?? f?.contact_name ?? null, email: t0?.email ?? f?.invoice_email ?? f?.email ?? null };
    const afecta = v.totals.tax_minor > 0;
    const credito = v.terms?.payment === "credito";
    return wait({
      tipo: afecta ? 33 : 34, fecha: null,
      receptor: { rut: r.rut ?? "", razon_social: r.name ?? v.customer_name, giro: r.activity, direccion: r.address, comuna: r.commune, ciudad: r.city, contacto: r.contact, correo: r.email },
      detalle: v.lines.map((l) => ({ codigo: null, nombre: l.description.slice(0, 80), descripcion: null, cantidad_milli: l.qty_milli, unidad: null, precio: l.unit_price_minor,
        descuento_pct: l.discount_ppm ? l.discount_ppm / 10_000 : null, descuento_monto: l.discount_minor || null, monto: l.net_minor, exento: !afecta || !l.taxable })),
      referencias: (v.terms?.references ?? []).map((x) => ({ tipo: x.kind.slice(0, 3), folio: x.folio, fecha: x.date ?? v.issue_date, codigo: null, razon: x.note ?? null })),
      descuentos_globales: [], forma_pago: credito ? 2 : 1, vencimiento: credito ? v.terms?.due_date ?? v.due_date ?? null : null, ind_traslado: null, tipo_despacho: null, sale_uid: saleUid,
    });
  }
  async siiSend(ids: number[]): Promise<SiiDocument[]> {
    const track = String(Date.now()).slice(-10);
    for (const d of this.siiDocs) if (ids.includes(d.id) && d.estado === "firmado") { d.estado = "enviado"; d.track_id = track; d.glosa = "Demostración: en el escritorio el sobre va al SII."; }
    return this.siiDocuments();
  }
  async siiCheck(id: number): Promise<SiiDocument[]> {
    const d = this.siiDocs.find((x) => x.id === id);
    if (d?.estado === "enviado") { d.estado = "aceptado"; d.glosa = "Demostración: documento aceptado."; }
    return this.siiDocuments();
  }
  async siiIntercambioLeer(path: string): Promise<SiiIntercambioResumen> {
    if (!/\.xml$/i.test(path)) throw new AppError("validacion", "Elige el archivo .xml del envío recibido.");
    const b = await this.business();
    const rut = (b.rut ?? "76.000.000-0").replace(/\./g, "");
    const doc = (folio: number, receptor: string, total: number) => ({ tipo: 33, tipo_nombre: "Factura electrónica", folio, fecha: this.today, rut_emisor: "88888888-8", razon_social: "PROVEEDOR DE DEMOSTRACIÓN",
      rut_receptor: receptor, total, firma: "valida" as const, estado: receptor === rut ? 0 : 3, glosa: receptor === rut ? "DTE Recibido OK" : "DTE No Recibido - Error en RUT Receptor" });
    return wait({ set_id: "SetDoc", rut_emisor: "88888888-8", rut_receptor: rut, firma: "valida", estado_envio: 0, glosa_envio: "Envio Recibido Conforme", documentos: [doc(101, rut, 119_000), doc(102, "99999999-9", 59_500)] });
  }
  async siiIntercambioResponder(path: string, carpeta: string, input: SiiIntercambioInput): Promise<SiiIntercambioGuardado> {
    this.require("ventas.documentar");
    if (!input.recinto.trim()) throw new AppError("validacion", "Indica el recinto donde se recibieron las mercaderías o servicios.");
    if (!this.sii.cert) throw new AppError("validacion", "Carga primero el certificado digital.");
    const resumen = await this.siiIntercambioLeer(path);
    return wait({ resumen, archivos: ["1_RecepcionEnvio", "2_ResultadoDTE", "3_EnvioRecibos"].map((n) => `${carpeta}/${n}_demo.xml`) });
  }
  private siiLibrosList: SiiLibro[] = [];
  async siiLibroCreate(input: SiiLibroInput): Promise<SiiLibro> {
    this.require("ventas.documentar");
    if (!/^\d{4}-\d{2}$/.test(input.periodo)) throw new AppError("validacion", "El período va como AAAA-MM.");
    const n = input.operacion === "compra" ? input.compras.length : this.siiDocs.filter((d) => d.estado !== "firmado" && (input.documentos.length ? input.documentos.includes(d.id) : d.fecha.startsWith(input.periodo))).length;
    if (!n) throw new AppError("validacion", input.operacion === "compra" ? "El libro de compras no tiene documentos." : "No hay documentos enviados al SII en ese período.");
    if (input.compras.some((l) => l.iva_uso_comun) && !input.fct_prop) throw new AppError("validacion", "Falta el factor de proporcionalidad del IVA de uso común.");
    const l: SiiLibro = { id: this.siiLibrosList.length + 1, ambiente: this.sii.setup.ambiente, operacion: input.operacion, periodo: input.periodo, tipo_libro: input.tipo_libro,
      folio_notificacion: input.folio_notificacion, documentos: n, estado: "firmado", track_id: null, glosa: null, created_at: new Date().toISOString() };
    this.siiLibrosList.push(l);
    return wait(l);
  }
  async siiLibros(): Promise<SiiLibro[]> { return wait([...this.siiLibrosList].reverse()); }
  async siiLibroSend(id: number): Promise<SiiLibro> {
    const l = this.siiLibrosList.find((x) => x.id === id);
    if (!l) throw new AppError("no_encontrado", "No existe el libro.");
    if (l.estado !== "firmado") throw new AppError("validacion", "El libro ya fue enviado.");
    l.estado = "enviado"; l.track_id = String(Date.now()).slice(-10);
    return wait(l);
  }
  async siiLibroCheck(id: number): Promise<SiiLibro> {
    const l = this.siiLibrosList.find((x) => x.id === id);
    if (!l) throw new AppError("no_encontrado", "No existe el libro.");
    if (l.estado === "enviado") { l.estado = "aceptado"; l.glosa = "LOK Libro Cuadrado (demostración)"; }
    return wait(l);
  }
  /* ───────────── La cotización como documento (en la demostración el PDF se descarga) ───────────── */

  private quoteDoc: QuoteDocSettings = {
    template: "clasica", folder: null, follow_folder: true, terms: { delivery: "2 días hábiles", warranty: "6 meses", payment: "Contado" },
    contact_note: "Si tiene alguna pregunta acerca de esta cotización, escríbanos o llámenos.", footer: "Gracias por confiar en nosotros",
    bank: { show: true, holder: "Ferretería Los Andes SpA", rut: "76.123.456-0", bank: "Banco de ejemplo", account_type: "Cuenta corriente", account: "00-000-00000", email: "pagos@ejemplo.cl" },
    card: { show: true, url: "https://www.webpay.cl/company/000000", label: "Pagar con tarjeta (Webpay)" },
    colors: { primary: "", secondary: "" }, show_name: false,
  };
  private quoteTermsByUid = new Map<string, QuoteTerms>();
  /** Cotizaciones que ya tienen PDF emitido (para adjuntarlas a un correo). */
  private quoteEmitted = new Set<string>();

  async quoteDocSettings(): Promise<QuoteDocSettings> { return wait(structuredClone(this.quoteDoc)); }
  async saveQuoteDocSettings(v: QuoteDocSettings): Promise<QuoteDocSettings> {
    this.require("config.editar");
    if (!["clasica", "moderna", "compacta", "elegante"].includes(v.template)) throw new AppError("validacion", "Elige una de las plantillas de cotización.");
    const url = v.card.url.trim();
    if (url && (!url.startsWith("https://") || /\s/.test(url))) throw new AppError("validacion", "El enlace de pago con tarjeta debe ser una dirección completa que empiece con https://");
    if (v.card.show && !url) throw new AppError("validacion", "Pega el enlace de pago con tarjeta, o desmarca «Mostrar el botón de pago con tarjeta».");
    const hexColor = (c: string) => { const t = c.trim().toLowerCase(); if (t && !/^#[0-9a-f]{6}$/.test(t)) throw new AppError("validacion", "El color debe escribirse como #rrggbb, por ejemplo #0a51a4."); return t; };
    const colors = { primary: hexColor(v.colors.primary), secondary: hexColor(v.colors.secondary) };
    this.quoteDoc = structuredClone({ ...v, colors, folder: v.folder?.trim() || null, card: { show: v.card.show, url, label: v.card.label.trim() || "Pagar con tarjeta (Webpay)" } });
    this.log("cotizacion.ajustes", "cotizaciones", null);
    return this.quoteDocSettings();
  }
  /** En la demostración no hay carpeta que mirar: la numeración es la del programa. */
  async quoteNumbering(): Promise<QuoteNumbering> {
    const q = (await this.sequences()).find((x) => x.doc_type === "COT");
    const n = q?.next_number ?? 1, width = q?.width ?? 6, prefix = q?.prefix ?? "COT";
    return { prefix, width, next_number: n, next_label: `${prefix}-${String(n).padStart(width, "0")}`, folder_last: null };
  }
  async quoteTerms(u: string): Promise<QuoteTerms> { this.findQuote(u); return wait({ ...(this.quoteTermsByUid.get(u) ?? this.quoteDoc.terms) }); }
  async saveQuoteTerms(u: string, t: QuoteTerms): Promise<QuoteTerms> {
    this.findQuote(u);
    const clean = { delivery: t.delivery.trim(), warranty: t.warranty.trim(), payment: t.payment.trim() };
    this.quoteTermsByUid.set(u, clean);
    return wait({ ...clean });
  }
  async saveQuotePdf(u: string, fileName: string, pdf: Uint8Array): Promise<QuoteEmitted> {
    const q = this.findQuote(u);
    if (typeof document !== "undefined" && typeof URL.createObjectURL === "function") {
      const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
    this.quoteEmitted.add(q.uid);
    this.quotePdfNames.set(q.uid, fileName);
    this.log("cotizacion.emitir", "cotizacion", q.number);
    return wait({ path: fileName, file_name: fileName, folder: this.quoteDoc.folder ?? "Descargas" });
  }

  /* ───────────── Sincronización con el celular (simulada: no hay red en la demostración) ───────────── */

  private syncOn = false;
  private syncPeers: SyncPeer[] = [];
  private syncPairingUntil = 0;
  private syncDevice = uid("dev");

  private syncView(): SyncView {
    return {
      enabled: this.syncOn, listening: this.syncOn, address: this.syncOn ? "192.168.1.20:47615" : null,
      pairing_open: this.syncPairingUntil > Date.now(), device_uid: this.syncDevice, role: "escritorio",
      peers: this.syncPeers.map((p) => ({ ...p })), conflicts: 0,
    };
  }
  async syncStatus(): Promise<SyncView> { return wait(this.syncView()); }
  async syncEnable(on: boolean): Promise<SyncView> {
    this.require("config.editar");
    this.syncOn = on;
    if (!on) this.syncPairingUntil = 0;
    this.log(on ? "sync.activar" : "sync.desactivar", "sincronizacion", "");
    return wait(this.syncView());
  }
  async syncPairStart(): Promise<SyncPairingCode> {
    this.require("config.editar");
    this.syncOn = true;
    const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const rnd = crypto.getRandomValues(new Uint8Array(32));
    const code = Array.from({ length: 8 }, (_, g) => Array.from({ length: 4 }, (_, i) => abc[(rnd[g * 4 + i] ?? 0) % 32]).join("")).join("-");
    const until = Date.now() + 10 * 60_000;
    this.syncPairingUntil = until;
    // En la demostración «llega» un celular a los pocos segundos, para mostrar el recorrido completo.
    setTimeout(() => {
      if (this.syncPairingUntil !== until) return;
      this.syncPairingUntil = 0;
      const n = this.syncPeers.length + 1;
      this.syncPeers = [...this.syncPeers, {
        device_uid: uid("cel"), name: n === 1 ? "Celular de demostración" : `Celular de demostración ${n}`, role: "celular", paired_at: now(), revoked: false,
        sent_hlc: "", received_hlc: "", last_sync_at: null, address: null, has_key: true,
      }];
      this.log("sync.emparejar", "dispositivo", "Celular de demostración");
    }, 6000);
    return wait({ code, qr: `nucleo-sync:${code}`, address: "192.168.1.20:47615", minutes: 10 });
  }
  async syncPairCancel(): Promise<SyncView> { this.syncPairingUntil = 0; return wait(this.syncView()); }
  async syncRevoke(deviceUid: string): Promise<SyncView> {
    this.require("config.editar");
    const p = this.syncPeers.find((x) => x.device_uid === deviceUid && !x.revoked);
    if (!p) throw new AppError("no_encontrado", "No encontramos ese dispositivo.");
    p.revoked = true;
    p.has_key = false;
    this.log("sync.quitar", "dispositivo", p.name);
    return wait(this.syncView());
  }
  async syncJoin(code: string, name: string): Promise<SyncPairedDevice> {
    const clean = code.replace(/^nucleo-sync:/, "").replace(/[^a-z0-9]/gi, "");
    if (clean.length !== 32) throw new AppError("validacion", "El código de emparejamiento no es válido: revisa que esté completo y bien escrito.");
    if (!name.trim()) throw new AppError("validacion", "Ponle un nombre a este celular (por ejemplo «Celular de Ana»).");
    return wait({ device_uid: this.syncDevice, name: "Computador de demostración", business: "Negocio de demostración", address: "192.168.1.20:47615" });
  }
  async syncNow(): Promise<SyncOutcome> {
    const none: SyncNetReport = { changes: { applied: 0, skipped: 0, created: 0, conflicts: 0 }, ops_applied: 0, ops_repeated: 0, ops_failed: [], ops_confirmed: 0 };
    return wait({ peer: "Computador de demostración", sent_changes: 0, sent_ops: 0, received_changes: 0, local: none, remote: none });
  }

  /* ───────────── Accesos a sitios (la clave no se guarda en la demostración) ───────────── */

  private accessList: AccessRow[] = [];

  async accesses(): Promise<AccessRow[]> {
    return wait([...this.accessList].sort((a, b) => a.name.localeCompare(b.name, "es")));
  }
  async saveAccess(u: string | null, input: AccessInput): Promise<AccessRow> {
    this.require("config.editar");
    const name = input.name.trim();
    const url = input.login_url.trim();
    const username = input.username.trim();
    if (!name) throw new AppError("validacion", "Escribe el nombre del sitio (ej. «Mercado Libre»).");
    if (!url.startsWith("https://")) throw new AppError("validacion", "La dirección de ingreso debe empezar con https:// (cópiala de la página donde inicias sesión).");
    const both = `${name} ${url}`.toLowerCase();
    if (both.includes("google.com")) throw new AppError("validacion", "La cuenta de Google no se guarda: inicia sesión tú en el navegador.");
    const eboleta = /^https:\/\/eboleta\.sii\.cl(\/|$)/i.test(url);
    if (!eboleta && (both.includes("sii.cl") || both.includes("clave tributaria"))) throw new AppError("validacion", "Del SII solo se guarda el acceso a e-Boleta (https://eboleta.sii.cl/): al resto se entra con el certificado digital.");
    if (!username) throw new AppError("validacion", "Escribe el usuario o correo con que se inicia sesión.");
    if (!input.no_payments) throw new AppError("validacion", "Confirma que esta cuenta no puede pagar ni transferir: NÚCLEO solo guarda accesos de consulta.");
    const cur = u ? this.accessList.find((a) => a.uid === u) : undefined;
    if (u && !cur) throw new AppError("no_encontrado", "No encontramos ese acceso.");
    if (!cur && !input.password) throw new AppError("validacion", "Escribe la clave de la cuenta.");
    if (this.accessList.some((a) => a.uid !== u && a.name.toLowerCase() === name.toLowerCase())) throw new AppError("validacion", "Ya hay un acceso con ese nombre.");
    const extra_urls = (input.extra_urls ?? []).map((x) => x.trim()).filter((x) => x && x !== url);
    if (extra_urls.length > 2) throw new AppError("validacion", "Un acceso admite hasta 3 direcciones: la de ingreso y dos más.");
    if (extra_urls.some((x) => !x.startsWith("https://"))) throw new AppError("validacion", "Cada dirección adicional debe empezar con https://.");
    if (extra_urls.some((x) => x.toLowerCase().includes("google.com") || (!eboleta && x.toLowerCase().includes("sii.cl")))) throw new AppError("validacion", "Esa dirección adicional no se puede guardar en este acceso.");
    const row: AccessRow = { uid: cur?.uid ?? uid("acc"), name, login_url: url, extra_urls, username, kind: input.kind || "lectura", notes: input.notes?.trim() || null, has_password: true, updated_at: now() };
    this.accessList = [...this.accessList.filter((a) => a.uid !== row.uid), row];
    this.log("acceso.guardar", "acceso", name);
    return wait(row);
  }
  async deleteAccess(u: string): Promise<AccessRow[]> {
    this.require("config.editar");
    if (!this.accessList.some((a) => a.uid === u)) throw new AppError("no_encontrado", "No encontramos ese acceso.");
    this.accessList = this.accessList.filter((a) => a.uid !== u);
    return this.accesses();
  }

  /* ───────────── Navegador de NÚCLEO (simulado: un sitio de ejemplo, sin red) ───────────── */

  private browser = {
    settings: { download_dir: "", shipping_dir: "", sites: ["sii.cl", "web.whatsapp.com"] } as BrowserSettings,
    grants: new Set<string>(),
    open: false,
    url: "",
    inside: false,
    typed: "",
    files: [] as string[],
  };

  private webReaders: WebReader[] = [];
  async browserReaders(): Promise<WebReader[]> { return wait(this.webReaders.map((r) => ({ ...r }))); }
  async browserSaveReader(r: WebReader): Promise<WebReader[]> {
    this.require("config.editar");
    const name = r.name.trim().toLowerCase();
    if (!/^[a-z0-9-]{2,40}$/.test(name)) throw new AppError("validacion", "El nombre del lector va en minúsculas, con letras, números y guiones (ejemplo: ml-venta).");
    if (!r.fields.length) throw new AppError("validacion", "Un lector lleva al menos un campo.");
    for (const f of r.fields) {
      const forms = [!!f.after, f.between.length === 2, !!f.contains, !!f.regex].filter(Boolean).length;
      if (!f.name.trim() || forms !== 1) throw new AppError("validacion", `El campo «${f.name}» necesita un nombre y una sola forma de leerlo: tras, entre (dos rótulos), contiene o regex.`);
    }
    const site = r.site.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? "";
    const saved: WebReader = { ...r, name, site, updated_at: new Date().toISOString(), updated_by: "demo" };
    this.webReaders = [...this.webReaders.filter((x) => x.name !== name), saved].sort((x, y) => x.name.localeCompare(y.name));
    return this.browserReaders();
  }
  async browserDeleteReader(name: string): Promise<WebReader[]> { this.require("config.editar"); this.webReaders = this.webReaders.filter((x) => x.name !== name.trim()); return this.browserReaders(); }
  private browserSites(): string[] {
    const site = (u: string) => { try { return new URL(u).hostname.split(".").slice(-2).join("."); } catch { return ""; } };
    return [...new Set([...this.browser.settings.sites, ...this.accessList.flatMap((a) => [a.login_url, ...(a.extra_urls ?? [])].map(site))].filter(Boolean))].sort();
  }
  private browserHost(url: string): string {
    let u: URL;
    try { u = new URL(url); } catch { throw new AppError("validacion", "El navegador de NÚCLEO solo abre direcciones https://"); }
    if (u.protocol !== "https:") throw new AppError("validacion", "El navegador de NÚCLEO solo abre direcciones https://");
    const h = u.hostname.toLowerCase();
    if (!this.browserSites().some((s) => h === s || h.endsWith(`.${s}`))) {
      throw new AppError("validacion", `${h} no está entre los sitios permitidos del navegador de NÚCLEO. La persona lo agrega en Configuración → Integraciones → Navegador.`);
    }
    return h;
  }
  private browserPageState(): BrowserPageState {
    return { open: this.browser.open, url: this.browser.url, loading: false, blocked: null, downloads: this.browser.files.map((n) => ({ name: n, path: `Descargas de demostración/${n}`, ok: true, note: null })), folder: this.browser.settings.download_dir || "Documentos/NUCLEO ERP Descargas" };
  }
  private browserNeedOpen(): void {
    if (!this.browser.open) throw new AppError("validacion", "El navegador de NÚCLEO está cerrado: ábrelo primero con una dirección o un acceso.");
  }

  async browserInfo(): Promise<BrowserView> {
    return wait({
      settings: { ...this.browser.settings, sites: [...this.browser.settings.sites] },
      accesses: this.accessList.map((a) => ({ uid: a.uid, name: a.name, login_url: a.login_url, username: a.username, has_password: a.has_password, granted_today: this.browser.grants.has(a.uid) })),
      allowed: this.browserSites(),
      today: now().slice(0, 10),
      folder: this.browser.settings.download_dir || "Documentos/NUCLEO ERP Descargas",
      shipping_folder: this.browser.settings.shipping_dir || this.browser.settings.download_dir || "Documentos/NUCLEO ERP Descargas",
      open: this.browser.open,
    });
  }
  async browserSaveSettings(input: BrowserSettings): Promise<BrowserView> {
    this.require("config.editar");
    const sites = [...new Set(input.sites.map((x) => x.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] ?? "").filter(Boolean))].sort();
    const bad = sites.find((x) => !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x));
    if (bad) throw new AppError("validacion", `«${bad}» no es un sitio: escribe el dominio, por ejemplo banco.cl`);
    this.browser.settings = { download_dir: input.download_dir.trim(), shipping_dir: (input.shipping_dir ?? "").trim(), sites };
    this.log("navegador.ajustes", "navegador", "ajustes");
    return this.browserInfo();
  }
  async browserGrant(u: string, on: boolean): Promise<BrowserView> {
    this.require("config.editar");
    if (!this.accessList.some((a) => a.uid === u)) throw new AppError("no_encontrado", "No encontramos ese acceso.");
    if (on) this.browser.grants.add(u); else this.browser.grants.delete(u);
    this.log("navegador.permiso", "acceso", u);
    return this.browserInfo();
  }
  async browserOpen(url: string | null, access: string | null, compat = false): Promise<BrowserPageState> {
    const target = url?.trim() || this.accessList.find((a) => a.name.toLowerCase().includes((access ?? "").trim().toLowerCase()) && !!access?.trim())?.login_url;
    if (!target) throw new AppError("validacion", "Indica una dirección https:// o el nombre de un acceso guardado.");
    this.browserHost(target);
    this.browser = { ...this.browser, open: true, url: target, inside: false, typed: "" };
    this.wsp.web = { search: "", open: null, draft: "", pending: [] };
    if (this.isCourierDemo()) this.courier = { fields: {}, home: false, safe: false, size: "", coupon: false, paid: false };
    this.browserCompat = compat;
    return wait(this.browserPageState());
  }
  async browserState(): Promise<BrowserPageState> { return wait(this.browserPageState()); }
  private browserCompat = false;
  async browserRead(diag = false): Promise<BrowserRead> {
    this.browserNeedOpen();
    if (this.isWhatsAppWeb()) return wait({ state: this.browserPageState(), page: this.wspPage() });
    if (this.isCourierDemo()) return wait({ state: this.browserPageState(), page: this.courierPage() });
    const host = new URL(this.browser.url).hostname;
    const frames = this.browser.inside
      ? [
          { path: "", href: this.browser.url, title: `Portal de ejemplo — ${host}`, type: "text/html", text: "Resumen de tu negocio\nCuenta corriente\nSaldo disponible $ 223.477", controls: [{ n: 1, k: "enlace", l: "Cartola PDF" }, { n: 2, k: "campo", l: "Busca nombre, rut, etc.", v: this.browser.typed }] },
          { path: "0", href: `https://app.${host.split(".").slice(-2).join(".")}/movimientos`, title: "", type: "text/html", text: "26/11/26\tTransferencia enviada a Quimnorte Limitada\t- $ 296.989\t$ 223.477\n24/11/26\tTransferencia recibida de Labsur Investigacion Cientifica\t+ $ 126.200\t$ 577.466", controls: [{ n: 3, k: "botón", l: "Siguiente" }] },
        ]
      : [{ path: "", href: this.browser.url, title: `Ingreso — ${host}`, type: "text/html", text: "Ingresa a tu cuenta", controls: [{ n: 1, k: "campo", l: "RUT", v: "" }, { n: 2, k: "clave", l: "Clave", v: "" }, { n: 3, k: "botón", l: "Ingresar" }] }];
    const page: BrowserRead["page"] = { url: this.browser.url, title: frames[0]?.title ?? "", frames };
    if (this.browserCompat) page.compat = "firefox";
    if (diag) page.diag = { marcos: [{ path: "", href: this.browser.url, ready: "complete", scripts: [`https://${host}/app/app.nocache.js`], inline: 2, errors: [], ua: this.browserCompat ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0" : "Mozilla/5.0 Chrome" }], sin_respuesta: 0 };
    return wait({ state: this.browserPageState(), page });
  }
  async browserAct(op: "clic" | "escribir" | "elegir" | "volver", target: number | null, text: string | null = null, enter = false): Promise<BrowserActResult> {
    this.browserNeedOpen();
    if (this.isWhatsAppWeb() && op !== "volver") return wait({ state: this.browserPageState(), result: this.wspAct(op, target, text, enter) });
    if (this.isCourierDemo() && op !== "volver") return wait({ state: this.browserPageState(), result: this.courierAct(op, target, text) });
    const page = (await this.browserRead()).page;
    const c = page.frames!.flatMap((f) => f.controls).find((x) => x.n === target);
    let result: BrowserActResult["result"];
    if (op === "volver") result = { ok: "volviendo a la página anterior" };
    else if (!c) result = { error: `no conozco «w${target}»: vuelve a leer la página` };
    else if (op === "escribir" && c.k === "clave") result = { error: "las claves no se escriben: las rellena NÚCLEO con el acceso guardado" };
    else if (op === "escribir") { this.browser.typed = text ?? ""; result = { ok: `escrito en «${c.l}»` }; }
    else result = { ok: `clic en «${c.l}»` };
    return wait({ state: this.browserPageState(), result });
  }
  async browserSaveFile(_target: number | null, url: string | null, name: string, folder: string | null = null, download: string | null = null): Promise<BrowserSavedFile> {
    this.browserNeedOpen();
    if (url) this.browserHost(url);
    const clean = name.trim();
    if (folder && folder !== "descargas" && folder !== "envios") throw new AppError("validacion", `No conozco la carpeta «${folder}»: usa «descargas» o «envios».`);
    const where = folder === "envios" ? "Etiquetas de demostración" : "Descargas de demostración";
    if (download) {
      const i = this.browser.files.indexOf(download.trim());
      if (i < 0) throw new AppError("validacion", `No hay una descarga reciente llamada «${download.trim()}»: su nombre sale en «Descargas recientes» al leer la página.`);
      if (this.browser.files.includes(clean)) throw new AppError("validacion", `Ya existe ${clean}: no lo sobrescribo.`);
      this.browser.files[i] = clean;
      return wait({ name: clean, path: `${where}/${clean}`, bytes: 3741, pdf: /\.pdf$/i.test(clean), text: null });
    }
    if (!/^[^\\/:*?"<>|]+\.(pdf|xml|csv|xlsx|xls|txt|json|png|jpg|jpeg)$/i.test(clean) || clean.startsWith(".")) {
      throw new AppError("validacion", "Nombre de archivo: sin rutas y con extensión de documento (por ejemplo 536-DL.pdf).");
    }
    if (this.browser.files.includes(clean)) throw new AppError("validacion", `Ya existe ${clean} en la carpeta de descargas: no lo sobrescribo.`);
    this.browser.files.push(clean);
    return wait({ name: clean, path: `${where}/${clean}`, bytes: 206888, pdf: /\.pdf$/i.test(clean), text: /\.pdf$/i.test(clean) ? "DATA LOGGER CHILE SPA\nFACTURA ELECTRONICA\nNº536\nTOTAL\n$ 104.720" : null });
  }
  async browserLogin(access: string, submit: boolean): Promise<BrowserActResult> {
    const a = this.accessList.find((x) => x.uid === access || x.name.toLowerCase().includes(access.trim().toLowerCase()));
    if (!a) throw new AppError("no_encontrado", `No encontramos un acceso llamado «${access}».`);
    if (!this.browser.grants.has(a.uid)) {
      throw new AppError("validacion", `Falta el permiso de hoy para entrar a ${a.name}: la persona lo da en Configuración → Integraciones → Navegador, «Autorizar por hoy». Vence solo al cambiar el día.`);
    }
    this.browser = { ...this.browser, open: true, url: a.login_url, inside: submit };
    this.log("navegador.ingreso", "acceso", a.uid);
    return wait({ state: this.browserPageState(), result: { usuario: true, clave: true, enviado: submit }, access: a.name });
  }
  async browserClose(): Promise<void> { this.browser.open = false; this.browser.inside = false; }
  async browserCover(on: boolean, whatsapp: boolean): Promise<void> { if (on && !(whatsapp && /^https:\/\/web\.whatsapp\.com/.test(this.browser.url))) await this.browserClose(); }

  /* Courier de ejemplo (envios.ejemplo.cl): un formulario de envío en tres páginas, para mostrar y
     probar los flujos web. Cada página se abre por su dirección y «Siguiente» lleva a la próxima. */
  /** Lo que la demostración «pagó» en el courier de ejemplo (para comprobar que un flujo no paga). */
  courier = { fields: {} as Record<string, string>, home: false, safe: false, size: "", coupon: false, paid: false };
  private isCourierDemo(): boolean { try { return this.browser.open && new URL(this.browser.url).hostname === "envios.ejemplo.cl"; } catch { return false; } }
  private courierStep(): "destino" | "paquete" | "pago" { const p = new URL(this.browser.url).pathname; return p.includes("pago") ? "pago" : p.includes("paquete") ? "paquete" : "destino"; }
  private courierControls(): { n: number; k: string; l: string; v?: string }[] {
    const c = this.courier;
    const f = (n: number, l: string) => ({ n, k: "campo", l, v: c.fields[l] ?? "" });
    const step = this.courierStep();
    if (step === "destino") return [f(1, "Nombre"), f(2, "Apellido"), f(3, "Teléfono móvil"), f(4, "Correo"), { n: 5, k: "botón", l: "Enviar a domicilio" }, ...(c.home ? [f(6, "Comuna"), f(7, "Calle"), f(8, "Número")] : []), { n: 9, k: "botón", l: "Siguiente" }];
    if (step === "paquete") return [{ n: 11, k: "casilla", l: "Mi envío no contiene mercancías peligrosas", v: c.safe ? "marcada" : "sin marcar" }, f(12, "Descripción del contenido"), f(13, "Valor del contenido"), { n: 14, k: "botón", l: "Talla S" }, { n: 15, k: "botón", l: "Talla M" }, { n: 16, k: "botón", l: "Siguiente" }];
    return [f(21, "Código de descuento"), { n: 22, k: "botón", l: "Aplicar" }, { n: 23, k: "casilla", l: "Acepto términos y condiciones", v: "sin marcar" }, { n: 24, k: "botón", l: "Pagar" }];
  }
  private courierPage(): BrowserRead["page"] {
    const c = this.courier;
    const step = this.courierStep();
    const text = step === "destino" ? "Nuevo envío\nPaso 1 de 3: destino"
      : step === "paquete" ? `Nuevo envío\nPaso 2 de 3: paquete${c.size ? `\nTalla elegida: ${c.size}\nValor del envío $4.200` : ""}`
      : c.paid ? "Envío confirmado\nNúmero de seguimiento\n2599000111"
      : `Nuevo envío\nPaso 3 de 3: pago\nDestinatario\n${c.fields.Nombre ?? ""} ${c.fields.Apellido ?? ""}\nDirección\n${c.fields.Calle ?? ""} ${c.fields["Número"] ?? ""}, ${c.fields.Comuna ?? ""}\nTalla ${c.size}\n${c.coupon ? "Cupón de descuento aplicado\n" : ""}Total a pagar\n${c.coupon ? "$2.940" : "$4.200"}`;
    return { url: this.browser.url, title: "Courier de ejemplo", frames: [{ path: "", href: this.browser.url, title: "Courier de ejemplo", type: "text/html", text, controls: c.paid ? [] : this.courierControls() }] };
  }
  private courierAct(op: "clic" | "escribir" | "elegir", target: number | null, text: string | null): BrowserActResult["result"] {
    const c = this.courier;
    const ctl = this.courierControls().find((x) => x.n === target);
    if (!ctl) return { error: "ese control ya no está: vuelve a leer la página" };
    if (op === "escribir") { if (ctl.k !== "campo") return { error: "ese control no es un campo de texto" }; c.fields[ctl.l] = text ?? ""; return { ok: `escrito en «${ctl.l}»` }; }
    if (op !== "clic") return { error: "ese control no es una lista" };
    const go = (path: string) => { this.browser.url = `https://envios.ejemplo.cl/envio/${path}`; return { ok: `clic en «${ctl.l}»`, navego: true }; };
    if (ctl.l === "Enviar a domicilio") c.home = true;
    else if (ctl.l.startsWith("Mi envío")) c.safe = !c.safe;
    else if (ctl.l.startsWith("Talla")) c.size = ctl.l.slice(-1);
    else if (ctl.l === "Aplicar") c.coupon = (c.fields["Código de descuento"] ?? "").trim() !== "";
    else if (ctl.l === "Pagar") c.paid = true;
    else if (ctl.l === "Siguiente") {
      if (this.courierStep() === "destino") { if (!c.fields.Nombre || !c.fields.Calle) return { error: "faltan datos del destinatario" }; return go("paquete"); }
      if (!c.safe || !c.size) return { error: "falta la declaración o la talla" };
      return go("pago");
    }
    return { ok: `clic en «${ctl.l}»` };
  }

  /* Clave de firma del SII (simulada: en la demostración no hay aviso ni página de firma real). */
  private signingKey: SigningKeyStatus = { saved: false, updated_at: null, updated_by: null };
  async signingKeyStatus(): Promise<SigningKeyStatus> { return wait({ ...this.signingKey }); }
  async saveSigningKey(key: string, declared: boolean): Promise<SigningKeyStatus> {
    this.require("config.editar");
    if (!key) throw new AppError("validacion", "Escribe la clave de firma.");
    if (!declared) throw new AppError("validacion", "Confirma que es la clave con que firmas documentos en el SII y que NÚCLEO la usará solo en la página de firma, con tu aprobación por cada documento.");
    this.signingKey = { saved: true, updated_at: now(), updated_by: this.users.find((x) => x.uid === this.current)?.username ?? "demo" };
    this.log("clave_firma.guardar", "clave_firma", "sii");
    return this.signingKeyStatus();
  }
  async deleteSigningKey(): Promise<SigningKeyStatus> {
    this.require("config.editar");
    this.signingKey = { saved: false, updated_at: null, updated_by: null };
    return this.signingKeyStatus();
  }
  async browserUpload(target: number | null, files: string[], folder: string | null, zone: string | null = null): Promise<BrowserActResult> {
    this.browserNeedOpen();
    const custom = !!folder && !["descargas", "envios", "sii", "cotizaciones"].includes(folder);
    if (custom) files.forEach((f) => this.docFind({ folder: folder!, file: f }));
    if (target === null && !zone?.trim()) throw new AppError("validacion", "Indica el campo de archivo (su número) o el texto de la zona donde se sueltan archivos.");
    const names = files.map((f) => f.trim()).filter(Boolean);
    if (!names.length || names.length > 20) throw new AppError("validacion", "Indica entre 1 y 20 archivos por vez.");
    for (const clean of custom ? [] : names) {
      if (!/^[^\\/:*?"<>|]+\.(pdf|xml|csv|xlsx|xls|txt|json|png|jpg|jpeg)$/i.test(clean)) throw new AppError("validacion", "Nombre de archivo: sin rutas y con extensión de documento.");
      if (folder === "cotizaciones" ? ![...this.quotePdfNames.values()].includes(clean) : folder !== "sii" && !this.browser.files.includes(clean)) throw new AppError("validacion", `No encuentro ${clean} en la carpeta.`);
    }
    if (this.isWhatsAppWeb() && target === 22 && this.wsp.web.open) this.wsp.web.pending.push(...names.map((n) => n.replace(/\\/g, "/").split("/").pop()!));
    const what = names.length === 1 ? `archivo «${names[0]}»` : `${names.length} archivos (${names.join(", ")})`;
    return wait({ state: this.browserPageState(), result: { ok: target === null ? `${what} soltado en «${zone?.trim()}»` : `${what} puesto en «w${target}»` } });
  }
  /* ───────── Carpetas de documentos (demostración: archivos de ejemplo, nada se lee del disco) ───────── */
  private docCustom: DocFolder[] = [];
  private static readonly DOC_DEMO: Record<string, string> = {
    "Ficha RC-5.pdf": "Elitech RC-5 · Registrador de temperatura USB · Rango -30 °C a 70 °C · Precisión ±0,5 °C · 32.000 lecturas · Informe PDF automático.",
    "Ficha RC-4H PRO.pdf": "Elitech RC-4H PRO · Registrador de temperatura y humedad · Rango -40 °C a 85 °C y 0 % a 100 % HR · Sonda externa · 16.000 lecturas.",
    "Protocolos/Verificación en frío.pdf": "Protocolo de verificación de puntos refrigerado y congelado. Paso 1: estabilizar el equipo 30 minutos…",
    "Lista de precios 2026.xlsx": "",
  };
  private docFilesOf(folder: string): { name: string; bytes: number }[] {
    const f = folder.trim().toLowerCase();
    if (f === "cotizaciones") return [...this.quotePdfNames.values()].map((name) => ({ name, bytes: 68_000 }));
    if (f === "descargas" || f === "envios" || f === "") return this.browser.files.map((name) => ({ name, bytes: 40_000 }));
    if (f === "sii") return [];
    if (!this.docCustom.some((c) => c.name === f)) throw new AppError("validacion", `No conozco la carpeta «${f}». Carpetas disponibles: ${["descargas", "envios", "sii", "cotizaciones", ...this.docCustom.map((c) => c.name)].join(", ")}. Las agrega la persona en Configuración → Integraciones → Carpetas de documentos.`);
    return Object.keys(DemoBackend.DOC_DEMO).map((name) => ({ name, bytes: 120_000 }));
  }
  private docFind(p: DocPick): { folder: string; file: string; name: string } {
    const file = p.file.trim().replace(/\\/g, "/");
    if (!file || file.split("/").some((x) => x === ".." || x === "." || !x.trim())) throw new AppError("validacion", `«${p.file}» no es un nombre de archivo válido dentro de la carpeta (sin «..», unidades ni rutas completas).`);
    if (!/\.(pdf|xml|csv|xlsx|xls|docx|doc|txt|png|jpg|jpeg|webp)$/i.test(file)) throw new AppError("validacion", `«${file}» no es un documento que NÚCLEO pueda leer o adjuntar.`);
    if (!this.docFilesOf(p.folder).some((x) => x.name === file)) throw new AppError("validacion", `No encuentro «${file}» en la carpeta «${p.folder}»: revisa el nombre con archivos_listar.`);
    return { folder: p.folder.trim().toLowerCase(), file, name: file.split("/").pop()! };
  }
  async docFolders(): Promise<DocFoldersView> {
    const builtin: [string, string, string][] = [["descargas", "C:\\Demo\\Descargas", "Lo que se baja de los sitios y los adjuntos de correo guardados"], ["envios", "C:\\Demo\\Envios", "Etiquetas de envío del courier"], ["sii", "C:\\Demo\\Facturas", "PDF de facturas, guías y notas ya aceptadas por el SII"], ["cotizaciones", "C:\\Demo\\Cotizaciones", "PDF de las cotizaciones emitidas"]];
    return wait({ folders: [...builtin.map(([name, path, about]) => ({ name, path, about, exists: true, builtin: true })), ...this.docCustom.map((c) => ({ ...c, exists: true, builtin: false, about: "Carpeta autorizada por la persona" }))], extensions: ["pdf", "xml", "csv", "xlsx", "xls", "docx", "doc", "txt", "png", "jpg", "jpeg", "webp"], max_bytes: 15 * 1024 * 1024 });
  }
  async docFoldersSave(folders: DocFolder[]): Promise<DocFoldersView> {
    this.require("config.editar");
    const clean: DocFolder[] = [];
    for (const f of folders) {
      if (!f.name.trim() && !f.path.trim()) continue;
      const name = f.name.trim().toLowerCase();
      if (!/^[a-z][a-z0-9_-]{1,23}$/.test(name)) throw new AppError("validacion", `El nombre de carpeta «${f.name.trim()}» no sirve: usa de 2 a 24 letras minúsculas, números o guiones, empezando con una letra (por ejemplo «fichas»).`);
      if (["descargas", "envios", "sii", "cotizaciones"].includes(name)) throw new AppError("validacion", `«${name}» ya es una carpeta de NÚCLEO: elige otro nombre.`);
      if (clean.some((c) => c.name === name)) throw new AppError("validacion", `La carpeta «${name}» está dos veces.`);
      if (!/^([a-zA-Z]:\\|\/)[^\n]{2,}$/.test(f.path.trim())) throw new AppError("validacion", `No encuentro la carpeta de «${name}»: escribe una carpeta que exista, con su ruta completa (por ejemplo D:\\Fichas técnicas).`);
      clean.push({ name, path: f.path.trim() });
    }
    if (clean.length > 12) throw new AppError("validacion", "Hasta 12 carpetas de documentos.");
    this.docCustom = clean;
    return this.docFolders();
  }
  async docList(folder: string, sub: string | null = null, query: string | null = null): Promise<DocList> {
    const prefix = (sub ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    const words = fold(query ?? "").split(/\s+/).filter(Boolean);
    const all = this.docFilesOf(folder);
    const entries: DocList["entries"] = [];
    const dirs = new Set<string>();
    for (const f of all) {
      if (prefix && !f.name.startsWith(`${prefix}/`)) continue;
      const rest = prefix ? f.name.slice(prefix.length + 1) : f.name;
      if (words.length) { if (words.every((w) => fold(f.name).includes(w))) entries.push({ name: f.name, dir: false, bytes: f.bytes, modified: this.today }); continue; }
      if (rest.includes("/")) dirs.add(`${prefix ? `${prefix}/` : ""}${rest.split("/")[0]}`);
      else entries.push({ name: f.name, dir: false, bytes: f.bytes, modified: this.today });
    }
    return wait({ folder: folder.trim().toLowerCase(), sub: prefix, entries: [...[...dirs].map((name) => ({ name, dir: true, bytes: 0, modified: this.today })), ...entries], more: false });
  }
  async docRead(folder: string, file: string): Promise<DocContent> {
    const f = this.docFind({ folder, file });
    const ext = f.name.split(".").pop()!.toLowerCase();
    const demo = DemoBackend.DOC_DEMO[f.file];
    return wait({ folder: f.folder, file: f.file, name: f.name, ext, bytes: 120_000, text: ext === "pdf" || ext === "txt" || ext === "csv" || ext === "xml" ? (demo || `Documento de demostración: ${f.name}.`) : null, truncated: false, pdf_b64: null });
  }
  async browserSign(_sale: string | null, _note: string | null): Promise<BrowserSignOutcome> {
    if (!this.signingKey.saved) throw new AppError("validacion", "Aún no hay clave de firma guardada: la persona la escribe en Configuración → Integraciones → Accesos, «Clave de firma de documentos (SII)».");
    this.browserNeedOpen();
    throw new AppError("validacion", "La página abierta no es la de firma del SII (un campo de clave y el botón «Firmar»): se llega con «Validar y visualizar» y luego «Firmar» en la vista previa.");
  }

  /* ───────────── WooCommerce (simulado) ───────────── */

  private woo = {
    url: "", key: "", connected: false, connectedAt: null as string | null, lastSync: null as string | null, writeBack: true,
    orders: [] as WooOrderRow[], store: new Map<string, { stock: number | null; price: number }>(),
    map: new Map<string, WooComponent[]>(),
  };
  /** Catálogo de la tienda de ejemplo: los productos de NÚCLEO con su SKU y dos que la tienda vende sin código. */
  private wooStoreItems(): { product_id: string; variation_id: string; name: string; sku: string | null; price_minor: number }[] {
    const tax = this.taxPpm() ?? 0;
    const gross = (n: number) => n + Math.round((n * tax) / 1_000_000);
    const goods = this.products.filter((p) => p.kind === "producto");
    return [
      ...goods.slice(0, Math.max(1, goods.length - 2)).map((p, i) => ({ product_id: String(100 + i), variation_id: "", name: p.name, sku: p.sku || null, price_minor: gross(p.price_minor) })),
      { product_id: "902", variation_id: "", name: "Producto solo de la tienda", sku: null, price_minor: 12_990 },
      { product_id: "903", variation_id: "", name: `${goods[0]?.name ?? "Producto"} + ${goods[1]?.name ?? "accesorio"} (combo)`, sku: null, price_minor: 39_990 },
    ];
  }
  private wooParts(sku: string | null, productId: string): { p: Product; qty_milli: number }[] {
    const bySku = sku ? this.products.find((p) => p.sku && p.sku.toLowerCase() === sku.toLowerCase()) : undefined;
    if (bySku) return [{ p: bySku, qty_milli: 1000 }];
    const parts = (this.woo.map.get(`${productId}:`) ?? []).map((c) => ({ p: this.products.find((x) => x.uid === c.product_uid), qty_milli: c.qty_milli }));
    return parts.every((x) => x.p) ? (parts as { p: Product; qty_milli: number }[]) : [];
  }
  async wooCatalog(): Promise<WooCatalogItem[]> {
    if (!this.woo.connected) throw new AppError("validacion", "La tienda WooCommerce no está conectada: Configuración → Integraciones.");
    const tokens = (s: string) => new Set(s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().split(/[^a-z0-9+]+/).filter((t) => t && !["con", "de", "y", "a", "x", "+"].includes(t)));
    return wait(this.wooStoreItems().map((s) => {
      const parts = this.wooParts(s.sku, s.product_id);
      const bySku = !!s.sku && parts.length === 1 && parts[0]!.p.sku.toLowerCase() === s.sku.toLowerCase();
      const view = (x: { p: Product; qty_milli: number }) => ({ product_uid: x.p.uid, sku: x.p.sku, name: x.p.name, qty_milli: x.qty_milli });
      let suggestion: WooCatalogItem["suggestion"] = null;
      if (!parts.length) {
        const want = tokens(s.name);
        let best = 0;
        for (const p of this.products) {
          const have = tokens(p.name);
          const common = [...want].filter((t) => have.has(t)).length;
          const score = common / (want.size + have.size - common || 1);
          if (score >= 0.5 && score > best) { best = score; suggestion = view({ p, qty_milli: 1000 }); }
        }
      }
      return { ...s, matched_by: bySku ? "sku" as const : parts.length ? "equivalencia" as const : "" as const, components: parts.map(view), suggestion };
    }).sort((a, b) => a.name.localeCompare(b.name, "es")), 60);
  }
  async wooSaveEquivalence(input: WooEquivalenceInput): Promise<void> {
    this.require("config.editar");
    if (!/^\d{1,20}$/.test(input.product_id.trim())) throw new AppError("validacion", "Indica el número del producto de la tienda (y el de la variación, si corresponde).");
    const key = `${input.product_id.trim()}:${(input.variation_id ?? "").trim()}`;
    if (!input.items.length) { this.woo.map.delete(key); return wait(undefined); }
    if (input.items.length > 12) throw new AppError("validacion", "Una equivalencia admite hasta 12 productos.");
    const seen = new Set<string>();
    for (const c of input.items) {
      if (!(c.qty_milli > 0)) throw new AppError("validacion", "La cantidad de cada producto debe ser mayor que cero.");
      const p = this.products.find((x) => x.uid === c.product_uid);
      if (!p) throw new AppError("no_encontrado", "No encontramos un producto de la equivalencia.");
      if (seen.has(p.uid)) throw new AppError("validacion", `«${p.name}» está repetido: súmalo en una sola línea.`);
      seen.add(p.uid);
    }
    this.woo.map.set(key, input.items.map((c) => ({ product_uid: c.product_uid, qty_milli: c.qty_milli })));
    this.log("integracion.editar", "integracion", "woocommerce");
    return wait(undefined);
  }

  async wooStatus(): Promise<WooStatus> {
    const w = this.woo;
    return wait({ configured: !!w.url && !!w.key, connected: w.connected, url: w.url || null, key_hint: w.key ? `…${w.key.slice(-4)}` : null,
      store_name: w.connected ? "Tienda de demostración" : null, currency: w.connected ? "CLP" : null, plugin_version: w.connected ? "0.1.0" : null,
      write_back: w.writeBack, connected_at: w.connectedAt, last_sync_at: w.lastSync });
  }
  async wooConnect(input: WooConnectInput): Promise<WooStatus> {
    this.require("config.editar");
    let url = input.url.trim().replace(/\/+$/, "");
    let key = input.consumer_key.trim();
    let secret = input.consumer_secret.trim();
    if (input.code.trim()) {
      if (!input.code.trim().startsWith("nucleo-woo:")) throw new AppError("validacion", "El código de conexión no es válido: cópialo completo desde WooCommerce → NÚCLEO ERP.");
      url = url || "https://tienda-demo.cl"; key = "ck_demo0000"; secret = "cs_demo";
    }
    if (!url.startsWith("https://")) throw new AppError("validacion", "La dirección de la tienda debe empezar con https:// (ej. https://mitienda.cl).");
    if (!key.startsWith("ck_")) throw new AppError("validacion", "La clave del cliente de WooCommerce empieza con ck_.");
    if (!secret.startsWith("cs_")) throw new AppError("validacion", "La clave secreta de WooCommerce empieza con cs_.");
    Object.assign(this.woo, { url, key, connected: true, connectedAt: new Date().toISOString(), writeBack: input.write_back ?? this.woo.writeBack });
    this.log("integracion.conectar", "integracion", "woocommerce");
    return this.wooStatus();
  }
  async wooDisconnect(): Promise<WooStatus> {
    this.require("config.editar");
    Object.assign(this.woo, { url: "", key: "", connected: false, connectedAt: null });
    return this.wooStatus();
  }
  async wooOrders(limit = 200): Promise<WooOrderRow[]> {
    return wait(this.woo.orders.map((o) => {
      const s = o.sale_uid ? this.sales.find((x) => x.uid === o.sale_uid) : undefined;
      return { ...o, sale_number: s?.number ?? null, sale_state: s?.commercial_state ?? null };
    }).sort((a, b) => b.date_created.localeCompare(a.date_created) || b.order_id.localeCompare(a.order_id)).slice(0, limit));
  }
  /** Pedidos de ejemplo: uno con SKU conocido (con despacho) y otro con un producto que NÚCLEO no tiene. */
  async wooSync(): Promise<WooSyncReport> {
    if (!this.woo.connected) throw new AppError("validacion", "La tienda WooCommerce no está conectada: Configuración → Integraciones.");
    this.require("ventas.crear");
    const goods = this.products.filter((p) => p.kind === "producto");
    const tax = this.taxPpm() ?? 0;
    const net = (g: number) => Math.round((g * 1_000_000) / (1_000_000 + tax));
    const incoming = [
      { id: "1301", title: goods[0]?.name ?? "Producto", sku: goods[0]?.sku ?? null, pid: "100", qty: 2, price: 23_990, ship: 3_920, method: "Blue Express a domicilio", buyer: ["Camila", "Rojas"], email: "camila@correo.cl" },
      { id: "1302", title: "Producto solo de la tienda", sku: null as string | null, pid: "902", qty: 1, price: 12_990, ship: 0, method: "Retiro en tienda", buyer: ["Diego", "Muñoz"], email: "diego@correo.cl" },
    ];
    const r: WooSyncReport = { imported: 0, to_review: 0, completed: 0, cancelled: 0, unchanged: 0, waiting_payment: 0, to_invoice: 0, shipments: 0, messages: [] };
    for (const o of incoming) {
      const known = this.woo.orders.find((x) => x.order_id === o.id);
      if (known?.status === "importada") { r.unchanged++; continue; }
      // Por SKU o por la equivalencia guardada (que puede ser un combo: una línea por parte).
      const parts = this.wooParts(o.sku, o.pid);
      const product = parts[0]?.p.uid ?? null;
      const name = o.buyer.join(" ");
      const customers = await this.searchCustomers(name);
      const customer = customers.find((c) => c.name.toLowerCase() === name.toLowerCase()) ?? await this.addCustomer({ name, email: o.email, kind: "persona" } as NewCustomer);
      const weight = parts.reduce((t, x) => t + Math.max(1, x.p.price_minor) * x.qty_milli, 0);
      const lines: LineInput[] = parts.length > 1 || (parts[0] && parts[0].qty_milli !== 1000)
        ? parts.map((x) => ({ product_uid: x.p.uid, description: x.p.name, qty_milli: (o.qty * x.qty_milli), unit_price_minor: Math.round((net(o.price) * Math.max(1, x.p.price_minor)) / weight * 1000),
            discount_ppm: 0, taxable: true, detail: `De «${o.title}» en la tienda` }))
        : [{ product_uid: product, description: o.title, qty_milli: o.qty * 1000, unit_price_minor: net(o.price), discount_ppm: 0, taxable: true }];
      if (o.ship) lines.push({ product_uid: null, description: `Envío ${o.method}`, qty_milli: 1000, unit_price_minor: net(o.ship), discount_ppm: 0, taxable: true });
      const total = o.price * o.qty + o.ship;
      const input: SaleInput = {
        doc_type: "VEN", customer_uid: customer.uid, issue_date: this.today, lines,
        notes: `WooCommerce · pedido #${o.id} · total en la tienda $${total} · pago: Webpay Plus`,
        terms: { ...EMPTY_TERMS, payment: "tarjeta", references: [{ kind: "WEB", folio: o.id, date: this.today, note: null }] },
      };
      const sale = known?.sale_uid ? await this.saveSale(input, known.sale_uid) : await this.saveSale(input);
      let status: WooOrderRow["status"] = "por_revisar";
      let issue: string | null = `NÚCLEO no reconoce «${o.title}» (${o.sku ? `SKU ${o.sku}` : "sin SKU ni equivalencia"}). Enlázalo en «Equivalencias de productos» y vuelve a sincronizar`;
      let shipment: { uid: string; number: string } | null = null;
      if (product) {
        try {
          await this.effectSale(sale.uid, { mode: "contado", method: "Tarjeta de débito", due_date: null });
          status = "importada"; issue = null;
          if (o.ship) {
            const e = await this.saveShipment(null, { sale_uid: sale.uid, carrier: "Bluexpress", first_name: o.buyer[0], last_name: o.buyer[1], email: o.email, phone: "+56 9 5555 0101",
              street: "Av. Providencia 1234", unit: "Depto 56", commune: "Providencia", region: "Metropolitana", delivery_mode: "domicilio", service: o.method,
              content: `${o.qty} × ${o.title}`.slice(0, 200), declared_value_minor: total, status: "no_despachado", notes: `Pedido WooCommerce #${o.id} · envío elegido: ${o.method}` } as ShipmentInput);
            shipment = { uid: e.uid, number: e.number };
            r.shipments++;
          }
        } catch (e) { issue = `No se pudo confirmar: ${(e as Error).message}`; }
      }
      const row: WooOrderRow = { order_id: o.id, number: o.id, sale_uid: sale.uid, sale_number: null, sale_state: null, shipment_uid: shipment?.uid ?? null, shipment_number: shipment?.number ?? null,
        date_created: this.today, buyer: name, email: o.email, woo_status: "processing", status, total_minor: total, shipping_minor: o.ship, payment_method: "Webpay Plus",
        shipping_method: o.method, needs_invoice: false, issue };
      this.woo.orders = [...this.woo.orders.filter((x) => x.order_id !== o.id), row];
      if (status === "importada") { if (known) r.completed++; else r.imported++; }
      else { r.to_review++; r.messages.push(`Pedido #${o.id}: ${issue}`); }
    }
    this.woo.lastSync = new Date().toISOString();
    return r;
  }
  /** La tienda de ejemplo parte con el stock y el precio desfasados en los tres primeros productos. */
  async wooPush(stock: boolean, prices: boolean, apply: boolean): Promise<WooPushReport> {
    this.require("config.editar");
    if (!this.woo.connected) throw new AppError("validacion", "La tienda WooCommerce no está conectada: Configuración → Integraciones.");
    if (!stock && !prices) throw new AppError("validacion", "Elige qué enviar a la tienda: stock, precios o ambos.");
    const tax = this.taxPpm() ?? 0;
    const goods = this.products.filter((p) => p.kind === "producto" && p.sku);
    const inStore = goods.slice(0, Math.max(1, goods.length - 2));
    const changes: WooPushReport["changes"] = [];
    inStore.forEach((p, i) => {
      const units = Math.max(0, Math.floor(p.on_hand_milli / 1000));
      const gross = p.price_minor + Math.round((p.price_minor * tax) / 1_000_000);
      if (!this.woo.store.has(p.uid)) this.woo.store.set(p.uid, i < 3 ? { stock: units + 2, price: Math.round(gross * 0.95) } : { stock: units, price: gross });
      const cur = this.woo.store.get(p.uid)!;
      const stock_to = stock && cur.stock !== units ? units : null;
      const price_to = prices && p.price_minor > 0 && cur.price !== gross ? gross : null;
      if (stock_to !== null || price_to !== null) {
        changes.push({ sku: p.sku, name: p.name, stock_from: cur.stock, stock_to, price_from: cur.price, price_to });
        if (apply) this.woo.store.set(p.uid, { stock: stock_to ?? cur.stock, price: price_to ?? cur.price });
      }
    });
    const applied = apply && changes.length > 0;
    if (applied) this.log("integracion.editar", "integracion", "woocommerce");
    return wait({ changes, applied, matched: inStore.length, not_in_store: goods.length - inStore.length, not_in_nucleo: 1, prices_with_tax: prices ? true : null, messages: [] });
  }
  /** Ventas leídas en el portal: con stock por descontar crean una venta; con factura se enlazan; el resto queda por revisar. */
  async mlRegisterManual(orders: MlManualOrder[]): Promise<MlSyncReport> {
    this.require("ventas.crear");
    const tax = this.taxPpm() ?? 0;
    const net = (g: number) => Math.round((g * 1_000_000) / (1_000_000 + tax));
    const r: MlSyncReport = { imported: 0, to_review: 0, completed: 0, cancelled: 0, unchanged: 0, to_invoice: 0, shipments: 0, changes: [], messages: [] };
    for (const o of orders) {
      const id = o.order_id.trim().replace(/^#/, "");
      try {
        if (!/^\d{1,30}$/.test(id)) throw new AppError("validacion", "El número de venta de Mercado Libre son solo dígitos.");
        if (!o.lines.length || o.lines.some((l) => l.qty <= 0 || !l.sku.trim())) throw new AppError("validacion", "Cada línea necesita el código del producto en NÚCLEO, la cantidad y el precio.");
        const known = this.ml.orders.find((x) => x.order_id === id);
        if (known && known.status !== "por_revisar") {
          if (o.cancelled && known.status === "importada") { known.status = "cancelada"; known.issue = `Cancelada en Mercado Libre: anula la venta ${known.sale_number ?? "enlazada"}`; r.cancelled++; r.messages.push(`Venta ${id}: ${known.issue}`); continue; }
          const did = known.sale_uid && o.shipping ? await this.mlShip(known.sale_uid, o.shipping) : null;
          if (did) { r.shipments++; r.changes.push(`Pedido ${id}: ${did}`); } else r.unchanged++;
          continue;
        }
        if (o.cancelled) continue;
        const total = o.lines.reduce((a, l) => a + l.qty * l.unit_price_minor, 0);
        const company = !!o.business_name?.trim();
        const buyer = o.business_name?.trim() || o.buyer?.trim() || "Comprador de Mercado Libre";
        const folio = o.invoice_folio?.trim().replace(/^FE-/, "") || null;
        let saleUid: string | null = null;
        let status: MlOrderRow["status"] = "por_revisar";
        let issue: string | null = null;
        if (folio) {
          const s = this.sales.find((x) => x.number === `FE-${folio}`);
          if (s) { saleUid = s.uid; status = "importada"; }
          else issue = `La factura N° ${folio} no está en NÚCLEO: impórtala (o corrige el folio) y registra la venta otra vez`;
        } else if (o.move_stock) {
          const lines = o.lines.map((l) => ({ product_uid: this.mlSku(l.sku), description: l.title || l.sku, qty_milli: l.qty * 1000, unit_price_minor: net(l.unit_price_minor), discount_ppm: 0, taxable: true }));
          const customers = await this.searchCustomers(buyer);
          const customer = customers.find((c) => c.name.toLowerCase() === buyer.toLowerCase()) ?? await this.addCustomer({ name: buyer, kind: company ? "empresa" : "persona" } as NewCustomer);
          const sale = await this.saveSale({ doc_type: company ? "FV" : "VEN", customer_uid: customer.uid, issue_date: o.date, lines,
            notes: `Mercado Libre · venta ${id} · total ML $${total} · comisión $${o.sale_fee_minor} · envío vendedor $${o.shipping_cost_minor}`,
            terms: { ...EMPTY_TERMS, payment: "transferencia", references: [{ kind: "ML", folio: id, date: o.date, note: null }] } });
          saleUid = sale.uid;
          if (lines.some((l) => !l.product_uid)) issue = `Falta la equivalencia de «${o.lines.find((l) => !this.mlSku(l.sku))?.title}» (código ${o.lines.find((l) => !this.mlSku(l.sku))?.sku}) con un producto de NÚCLEO`;
          else {
            try { await this.effectSale(sale.uid, { mode: "contado", method: "Transferencia", due_date: null }); status = "importada"; }
            catch (e) { issue = `No se pudo confirmar: ${(e as Error).message}`; }
          }
        } else issue = `Sin venta en NÚCLEO: falta anotar su ${company ? "factura" : "boleta o factura"}`;
        const refund = o.refunded_minor ?? 0;
        const row: MlOrderRow = { order_id: id, pack_id: null, sale_uid: saleUid, sale_number: null, sale_state: null, date_created: o.date, buyer, ml_status: "paid", status,
          total_minor: total - refund, sale_fee_minor: o.sale_fee_minor, shipping_cost_minor: o.shipping_cost_minor, net_minor: total - refund - o.sale_fee_minor - o.shipping_cost_minor,
          needs_invoice: company, billing: null, issue };
        this.ml.orders = [...this.ml.orders.filter((x) => x.order_id !== id), row];
        if (company && !folio) r.to_invoice++;
        if (status === "importada" && saleUid && o.shipping && (await this.mlShip(saleUid, o.shipping))) r.shipments++;
        if (status === "importada") r.imported++;
        else { r.to_review++; if (issue) r.messages.push(`Venta ${id}: ${issue}`); }
      } catch (e) { r.messages.push(`Venta ${id}: ${(e as Error).message}`); }
    }
    return wait(r);
  }
  async siiLibroExportXml(): Promise<boolean> { throw new AppError("validacion", "En la demostración no hay XML firmado."); }
  async siiExportXml(): Promise<boolean> { throw new AppError("validacion", "En la demostración no hay XML firmado."); }
  /** Pedidos de ejemplo: uno con SKU conocido y otro de una publicación sin enlazar que pide factura. */
  async mlSync(): Promise<MlSyncReport> {
    if (!this.ml.connected) throw new AppError("validacion", "Mercado Libre no está conectado: Configuración → Integraciones.");
    this.require("ventas.crear");
    const goods = this.products.filter((p) => p.kind === "producto");
    const tax = this.taxPpm() ?? 0;
    const net = (g: number) => Math.round((g * 1_000_000) / (1_000_000 + tax));
    const incoming = [
      { id: "2000009123", item: "MLC-DEMO-1", title: goods[0]?.name ?? "Producto", sku: goods[0]?.sku ?? null, qty: 1, price: 27_900, fee: 3_906, ship: 3_000, buyer: "Ana Pérez", billing: null as MlBilling | null },
      { id: "2000009124", item: "MLC-DEMO-2", title: "Publicación sin enlazar", sku: null, qty: 2, price: 9_990, fee: 1_399, ship: 0, buyer: "Comercial Sur SpA",
        billing: { doc_type: "RUT", doc_number: "76123456-0", name: null, business_name: "Comercial Sur SpA", activity: "Venta al por menor", address: "Merced 838", commune: "Santiago", city: "Santiago", region: null } },
    ];
    const r: MlSyncReport = { imported: 0, to_review: 0, completed: 0, cancelled: 0, unchanged: 0, to_invoice: 0, shipments: 0, changes: [], messages: [] };
    for (const o of incoming) {
      const known = this.ml.orders.find((x) => x.order_id === o.id);
      if (known?.status === "importada") { r.unchanged++; continue; }
      const product = this.ml.links.get(`${o.item}|`) ?? this.products.find((p) => o.sku && p.sku === o.sku)?.uid ?? null;
      const invoice = !!o.billing?.business_name;
      const customers = await this.searchCustomers(o.buyer);
      const customer = customers.find((c) => c.name.toLowerCase() === o.buyer.toLowerCase()) ?? await this.addCustomer({ name: o.buyer, rut: o.billing?.doc_number ?? undefined, kind: o.billing ? "empresa" : "persona" } as NewCustomer);
      const input: SaleInput = {
        doc_type: invoice ? "FV" : "VEN", customer_uid: customer.uid, issue_date: this.today,
        lines: [{ product_uid: product, description: o.title, qty_milli: o.qty * 1000, unit_price_minor: net(o.price), discount_ppm: 0, taxable: true }],
        notes: `Mercado Libre · pedido ${o.id} · total ML $${o.price * o.qty} · comisión $${o.fee * o.qty} · envío vendedor $${o.ship}`,
        terms: { ...EMPTY_TERMS, payment: "transferencia", references: [{ kind: "ML", folio: o.id, date: this.today, note: null }] },
      };
      const sale = known?.sale_uid ? await this.saveSale(input, known.sale_uid) : await this.saveSale(input);
      let status: MlOrderRow["status"] = "por_revisar";
      let issue: string | null = `Enlaza la publicación «${o.title}» (${o.item}) con un producto de NÚCLEO`;
      if (product) {
        try { await this.effectSale(sale.uid, { mode: "contado", method: "Transferencia", due_date: null }); status = "importada"; issue = null; }
        catch (e) { issue = `No se pudo confirmar: ${(e as Error).message}`; }
      }
      const row: MlOrderRow = { order_id: o.id, pack_id: null, sale_uid: sale.uid, sale_number: null, sale_state: null, date_created: this.today, buyer: o.buyer, ml_status: "paid",
        status, total_minor: o.price * o.qty, sale_fee_minor: o.fee * o.qty, shipping_cost_minor: o.ship, net_minor: o.price * o.qty - o.fee * o.qty - o.ship,
        needs_invoice: invoice, billing: o.billing, issue };
      this.ml.orders = [...this.ml.orders.filter((x) => x.order_id !== o.id), row];
      if (invoice) r.to_invoice++;
      if (status === "importada") { if (known) r.completed++; else r.imported++; }
      else { r.to_review++; r.messages.push(`Pedido ${o.id}: ${issue}`); }
    }
    this.ml.lastSync = new Date().toISOString();
    return r;
  }

  /* ───────────── Envíos ───────────── */

  private shipView(e: (typeof this.ships)[number]): Shipment {
    const sale = e.sale_uid ? this.sales.find((s) => s.uid === e.sale_uid) : undefined;
    // Lo que lleva el paquete, una línea por producto de la venta (igual que en la aplicación).
    const products = sale?.lines.filter((l) => l.product_uid).map((l) => `${l.qty_milli / 1000} x ${l.description}`).join(" · ") || null;
    return { ...e, ...(e.voided_at ? { status: "anulado" as const } : {}), products, sale_number: sale?.number ?? null, customer_name: e.customer_uid ? this.customerName(e.customer_uid) : null };
  }
  // La Mesa de pedidos junta ventas, envíos, series y documentos del SII: en la demostración no hay
  // documentos timbrados, así que se muestra vacía.
  async deskOrders(): Promise<DeskOrder[]> { return wait([]); }
  async deskNotice(): Promise<NoticeDraft> { throw new AppError("validacion", "La Mesa de pedidos no está en la demostración."); }
  async deskMarkNotified(): Promise<DeskOrder> { throw new AppError("validacion", "La Mesa de pedidos no está en la demostración."); }
  async deskPickup(): Promise<DeskOrder> { throw new AppError("validacion", "La Mesa de pedidos no está en la demostración."); }
  async shipments(saleUid?: string | null): Promise<Shipment[]> {
    return wait(this.ships.filter((e) => !saleUid || e.sale_uid === saleUid).slice().reverse().map((e) => {
      const cur = e.sale_uid ? currentShipment(this.ships.filter((x) => x.sale_uid === e.sale_uid && !x.voided_at).slice().reverse()) : undefined;
      return { ...this.shipView(e), ...(cur && cur.uid !== e.uid && !e.voided_at && !e.extra && isOpenShipment(e) ? { spare_of: cur.number } : {}) };
    }));
  }
  async voidShipment(u: string, reason: string): Promise<Shipment> {
    this.require("ventas.crear");
    const e = this.ships.find((x) => x.uid === u);
    if (!e) throw new AppError("no_encontrado", "No encontramos ese envío.");
    if (reason.trim().length < 3) throw new AppError("validacion", "Escribe por qué se anula el envío (queda en su historial).");
    if (e.voided_at) throw new AppError("validacion", `${e.number} ya está anulado.`);
    if (e.status === "entregado") throw new AppError("validacion", `${e.number} ya se entregó: corrige su estado antes de anularlo.`);
    Object.assign(e, { voided_at: now(), void_reason: reason.trim(), updated_at: now() });
    if (e.sale_uid) this.findSale(e.sale_uid).timeline.push({ at: now(), text: `${e.number} anulado: ${reason.trim()}` });
    this.log("envio.anular", "envio", e.number);
    return wait(this.shipView(e));
  }
  /* ───────── Reglas de despacho y datos que exige el courier (demostración) ───────── */
  private shipRulesState: ShipRules = { content: "", sizes: [], required: ["nombre", "apellido", "telefono", "comuna", "calle", "numero"], flow: "", carrier: "", ml_serials: false };
  async shipRules(): Promise<ShipRules> { return wait(structuredClone(this.shipRulesState)); }
  async shipRulesSave(r: ShipRules): Promise<ShipRules> {
    this.require("config.editar");
    if (this.demoAgent) throw new AppError("validacion", "Las reglas de despacho las define la persona en Configuración → Integraciones → Reglas de despacho.");
    const sizes = r.sizes.map((x) => ({ up_to_units: Math.trunc(x.up_to_units), size: x.size.trim().toUpperCase() }));
    if (sizes.some((x) => !["XS", "S", "M", "L"].includes(x.size))) throw new AppError("validacion", "La talla es XS, S, M o L.");
    if (sizes.some((x, i) => x.up_to_units < 1 || (i > 0 && sizes[i - 1]!.up_to_units >= x.up_to_units))) throw new AppError("validacion", "Las tallas van de menos a más unidades, sin repetir.");
    const known = ["nombre", "apellido", "telefono", "correo", "region", "comuna", "calle", "numero", "talla"];
    const bad = r.required.find((f) => !known.includes(f));
    if (bad) throw new AppError("validacion", `«${bad}» no es un dato de despacho. Datos: ${known.join(", ")}.`);
    this.shipRulesState = { content: r.content.trim().slice(0, 60), sizes, required: [...new Set(r.required)], flow: r.flow.trim().toLowerCase(), carrier: r.carrier.trim().slice(0, 40), ml_serials: !!r.ml_serials };
    return this.shipRules();
  }
  async shipCheck(saleUid: string): Promise<ShipCheck> {
    const sale = this.detail(this.findSale(saleUid));
    const rules = this.shipRulesState;
    const ships = this.ships.filter((x) => x.sale_uid === saleUid && !x.voided_at).map((x) => this.shipView(x));
    const e = ships.find((x) => x.status === "no_despachado") ?? ships[ships.length - 1];
    const rc = sale.terms?.receiver ?? null;
    const cust = sale.customer_uid ? this.customers.find((c) => c.uid === sale.customer_uid) ?? null : null;
    const first = (...xs: (string | null | undefined)[]) => (xs.find((x) => (x ?? "").trim()) ?? "").trim();
    const contact = first(rc?.contact, cust?.contact_name);
    const [name, ...rest] = contact.split(/\s+/).filter(Boolean);
    const address = first(e?.address, rc?.address, cust?.address);
    const m = /^(.*?)[\s,]+(?:n[°ºo.]*\s*)?(\d+[A-Za-z]?)\b[\s,]*(.*)$/.exec(address);
    const digits = first(e?.phone, rc?.phone, cust?.phone).replace(/\D/g, "");
    const units = sale.lines.filter((l) => l.product_uid && this.products.find((p) => p.uid === l.product_uid)?.kind !== "servicio").reduce((t, l) => t + (l.qty_milli ?? 0), 0) / 1000
      || sale.lines.reduce((t, l) => t + (l.qty_milli ?? 0), 0) / 1000;
    const byRule = rules.sizes.find((r) => units > 0 && units <= r.up_to_units)?.size ?? "";
    const size = first(e?.size) || byRule;
    const values: Record<string, string> = {
      venta: sale.number, cliente: sale.customer_name,
      nombre: first(e?.first_name, name), apellido: first(e?.last_name, rest.join(" ")),
      telefono: digits.length > 9 ? digits.slice(-9) : digits, correo: first(e?.email, rc?.email, cust?.email),
      region: first(e?.region, rc?.region, cust?.region), comuna: first(e?.commune, rc?.commune, cust?.commune), ciudad: first(e?.city, rc?.city, cust?.city),
      calle: first(e?.street, m?.[1] ?? address), numero: first(e?.street_number, m?.[2]), depto: first(e?.unit), referencia: first(e?.reference, e?.street ? "" : m?.[3]),
      contenido: first(e?.content, rules.content, e?.products), valor: String(Math.round(e?.declared_value_minor ?? sale.totals.total_minor)), talla: size,
      unidades: units ? String(units) : "",
    };
    const labels: Record<string, string> = { nombre: "nombre de quien recibe", apellido: "apellido de quien recibe", telefono: "teléfono", correo: "correo", region: "región", comuna: "comuna", calle: "calle", numero: "número de la dirección", talla: "talla del paquete" };
    const pickup = !!e && isPickupCarrier(e.carrier);
    const dispatched = !!e && (e.status === "entregado" || !!(e.tracking ?? "").trim());
    const missing = pickup || dispatched ? [] : Object.keys(labels).filter((f) => rules.required.includes(f) && (!values[f] || (f === "telefono" && values[f]!.length < 8))).map((f) => ({ field: f, label: labels[f]! }));
    return wait({ sale_uid: sale.uid, sale_number: sale.number, shipment_uid: e?.uid ?? null, values, missing, size_source: first(e?.size) ? "envio" : byRule ? "regla" : "",
      size_warning: e?.size && byRule && e.size !== byRule && !pickup && !dispatched ? `talla ${e.size}, pero la regla del negocio dice ${byRule} para ${units} unidades` : null, pickup, dispatched, rules: structuredClone(rules) });
  }
  async saveShipment(u: string | null, input: ShipmentInput): Promise<Shipment> {
    this.require("ventas.crear");
    // «en_punto» no es un estado guardado: el envío sigue no despachado y queda la fecha en que se dejó.
    const atPoint = input.status === "en_punto";
    const status = (atPoint ? "no_despachado" : input.status || "no_despachado") as Shipment["status"];
    if (!["no_despachado", "en_camino", "entregado", "no_entregado"].includes(status)) throw new AppError("validacion", "Estado del envío no válido.");
    const dropped = input.dropped_on || (atPoint ? this.today : null);
    const sale = input.sale_uid ? this.findSale(input.sale_uid) : null;
    let shipped = input.shipped_on || null;
    let delivered = input.delivered_on || null;
    if (status !== "no_despachado" && !shipped) shipped = this.today;
    if (status === "entregado" && !delivered) delivered = this.today;
    if (status !== "entregado" && status !== "no_entregado") delivered = null;
    if (shipped && delivered && delivered < shipped) throw new AppError("validacion", "La fecha de recepción no puede ser anterior al envío.");
    const t = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
    if (u && this.ships.find((x) => x.uid === u)?.voided_at) throw new AppError("validacion", "Ese envío está anulado: registra otro.");
    // Un retiro no lleva dirección de despacho; un envío sin talla ni medidas lleva la de la regla.
    if (isPickupCarrier(input.carrier)) input = { ...input, tracking: null, address: null, commune: null, city: null, region: null, street: null, street_number: null, unit: null, reference: null, delivery_mode: null, origin_point: null, service: null, size: null, weight_g: null, length_cm: null, width_cm: null, height_cm: null };
    else if (!input.size && !input.weight_g && !input.length_cm && sale && status === "no_despachado") {
      const units = sale.lines.filter((l) => l.product_uid && this.products.find((p) => p.uid === l.product_uid)?.kind !== "servicio").reduce((n, l) => n + l.qty_milli, 0) / 1000;
      const rule = this.shipRulesState.sizes.find((x) => units > 0 && units <= x.up_to_units);
      if (rule) input = { ...input, size: rule.size as ShipmentInput["size"] };
    }
    const data = {
      sale_uid: sale?.uid ?? null, customer_uid: input.customer_uid || sale?.customer_uid || null, carrier: t(input.carrier), tracking: t(input.tracking),
      first_name: t(input.first_name), last_name: t(input.last_name), phone: t(input.phone), address: t(input.address), commune: t(input.commune),
      city: t(input.city), region: t(input.region), shipped_on: shipped, delivered_on: delivered, dropped_on: dropped, status, notes: t(input.notes),
      email: t(input.email), street: t(input.street), street_number: t(input.street_number), unit: t(input.unit), reference: t(input.reference),
      delivery_mode: input.delivery_mode ?? null, origin_point: t(input.origin_point), service: t(input.service), content: t(input.content),
      declared_value_minor: input.declared_value_minor ?? null, size: input.size ?? null, weight_g: input.weight_g ?? null,
      length_cm: input.length_cm ?? null, width_cm: input.width_cm ?? null, height_cm: input.height_cm ?? null,
      no_dangerous: !!input.no_dangerous, cost_minor: input.cost_minor ?? null, extra: input.extra ?? !!this.ships.find((x) => x.uid === u)?.extra, payment_ref: t(input.payment_ref),
    };
    if (!data.address && data.street) data.address = [data.street, data.street_number].filter(Boolean).join(" ") + (data.unit ? `, ${data.unit}` : "");
    const label = (s: ShipmentFacts) => viewLabel(shipmentView(s), s.carrier);
    let e = u ? this.ships.find((x) => x.uid === u) : undefined;
    let text: string;
    if (u) {
      if (!e) throw new AppError("no_encontrado", "No encontramos ese envío.");
      text = label(e) !== label(data) ? `${e.number}: ${label(e)} → ${label(data)}` : `${e.number} actualizado`;
      Object.assign(e, data, { updated_at: now() });
    } else {
      e = { ...data, uid: uid("env"), number: this.next("ENV"), created_at: now(), updated_at: null, voided_at: null, void_reason: null };
      this.ships.push(e);
      text = `${e.number} creado · ${label(data)}`;
    }
    if (sale) sale.timeline.push({ at: now(), text });
    this.log("envio.guardar", "envio", e.number);
    return wait(this.shipView(e));
  }

  /* ───────────── Por despachar ───────────── */

  private committed(product_uid: string): number {
    return this.resv.filter((r) => r.product_uid === product_uid && r.status === "activa").reduce((a, r) => a + r.qty - r.dispatched, 0);
  }
  /** Reparte el stock de cada producto entre sus pedidos pendientes, del más antiguo al más nuevo. */
  private allocate(): PendingDispatch[] {
    const free = new Map<string, number>();
    return this.resv.filter((r) => r.status === "activa").map((r) => {
      const s = this.sales.find((x) => x.uid === r.sale_uid)!;
      const p = this.products.find((x) => x.uid === r.product_uid)!;
      const onHand = this.whQty(p.uid, r.wh);
      if (!free.has(p.uid)) free.set(p.uid, Math.max(0, onHand));
      const pending = r.qty - r.dispatched;
      const reserved = Math.max(0, Math.min(pending, free.get(p.uid)!));
      free.set(p.uid, free.get(p.uid)! - reserved);
      return {
        id: r.id, sale_uid: s.uid, sale_number: s.number, issue_date: s.issue_date, customer: s.customer_uid ? this.customerName(s.customer_uid) : null,
        product_uid: p.uid, product_name: p.name, sku: p.sku, unit: p.unit, ordered_milli: r.qty, dispatched_milli: r.dispatched, pending_milli: pending,
        reserved_milli: reserved, missing_milli: pending - reserved, on_hand_milli: onHand,
      };
    });
  }
  async pendingDispatches(): Promise<PendingDispatch[]> { return wait(this.allocate()); }
  async dispatchItems(id: number, qtyMilli: number, date?: string | null): Promise<PendingDispatch[]> {
    this.require("ventas.efectuar");
    const r = this.resv.find((x) => x.id === id && x.status === "activa");
    if (!r) throw new AppError("no_encontrado", "No encontramos ese pedido por despachar.");
    const pending = r.qty - r.dispatched;
    if (qtyMilli <= 0 || qtyMilli > pending) throw new AppError("validacion", "La cantidad a despachar debe ser mayor que cero y no superar lo pendiente.");
    const p = this.products.find((x) => x.uid === r.product_uid)!;
    if (this.whQty(p.uid, r.wh) < qtyMilli) throw new AppError("sin_stock", `No hay stock suficiente de ${p.name} para despachar: registra la compra o la recepción primero.`);
    const s = this.sales.find((x) => x.uid === r.sale_uid)!;
    p.on_hand_milli -= qtyMilli;
    this.mv(p.uid, -qtyMilli, "salida", s.number, s.doc_type, s.uid, "Despacho", date || this.today, undefined, r.wh);
    r.dispatched += qtyMilli;
    if (r.dispatched >= r.qty) r.status = "consumida";
    const left = r.qty - r.dispatched;
    s.timeline.push({ at: now(), text: left ? `Despachado ${qtyMilli / 1000} ${p.unit} de ${p.name}; quedan ${left / 1000} por despachar` : `Despachado ${qtyMilli / 1000} ${p.unit} de ${p.name} (completo)` });
    this.log("venta.despachar", "venta", s.number);
    return this.pendingDispatches();
  }
  async warehouseStock(warehouseUid: string): Promise<WarehouseStockRow[]> {
    if (!this.whs.some((w) => w.uid === warehouseUid)) throw new AppError("no_encontrado", "No encontramos esa bodega.");
    return wait(this.products.filter((p) => p.kind === "producto").sort((a, b) => a.name.localeCompare(b.name, "es"))
      .map((p) => ({ product: this.prodView(p), on_hand_milli: this.whQty(p.uid, warehouseUid) })));
  }

  /* ───────────── Inventario ───────────── */

  private defWh(): WhRec { return this.whs.find((w) => w.is_default)!; }
  private mv(product_uid: string, qty: number, kind: MoveRec["kind"], document: string, source_type: string, source_uid: string | null, reason: string | null = null, date = this.today, cost_e4?: number, wh?: string): void {
    const p = this.products.find((x) => x.uid === product_uid);
    this.moves.push({ id: this.moves.length + 1, date, product_uid, wh: wh ?? this.defWh().uid, kind, document, source_type, source_uid, qty, cost_e4: cost_e4 ?? p?.cost_e4 ?? 0, reason });
  }
  /** Saldo de un producto en una bodega según el libro de movimientos. */
  private whQty(product_uid: string, wh: string): number {
    return this.moves.reduce((a, m) => a + (m.product_uid === product_uid && m.wh === wh ? m.qty : 0), 0);
  }
  private seedInventory(): void {
    this.whs = [
      { uid: "wh-principal", code: "B1", name: "Bodega principal", is_default: true, archived: false },
      { uid: "wh-sala", code: "B2", name: "Sala de ventas", is_default: false, archived: false },
    ];
    const start = addDays(this.today, -150);
    const history: MoveRec[] = [];
    for (const s of this.sales) {
      if (s.commercial_state !== "efectuada" && s.commercial_state !== "cerrada") continue;
      for (const l of s.lines) {
        if (!l.product_uid) continue;
        const cost = l.unit_cost_e4 ?? this.products.find((p) => p.uid === l.product_uid)?.cost_e4 ?? 0;
        history.push({ id: 0, date: s.issue_date, product_uid: l.product_uid, wh: "wh-principal", kind: "salida", document: s.number, source_type: s.doc_type, source_uid: s.uid, qty: -l.qty_milli, cost_e4: cost, reason: null });
        // Ventas de los meses anteriores (ya resumidas en el gráfico): mismo ritmo, 45 y 90 días antes.
        for (const back of [45, 90]) history.push({ id: 0, date: addDays(s.issue_date, -back), product_uid: l.product_uid, wh: "wh-principal", kind: "salida", document: "Venta (histórico)", source_type: s.doc_type, source_uid: null, qty: -l.qty_milli, cost_e4: cost, reason: null });
      }
    }
    for (const o of this.pos) for (const r of o.receipts) for (const l of o.lines) if (l.product_uid) history.push({ id: 0, date: r.date, product_uid: l.product_uid, wh: "wh-principal", kind: "entrada", document: r.number, source_type: "OC", source_uid: o.uid, qty: l.received_milli, cost_e4: l.unit_cost_minor * 10_000, reason: null });
    const tra = this.next("TRA");
    const traDate = addDays(this.today, -25);
    for (const p of this.products.filter((x) => x.kind === "producto")) {
      const moved = history.filter((m) => m.product_uid === p.uid).reduce((a, m) => a + m.qty, 0);
      history.push({ id: 0, date: start, product_uid: p.uid, wh: "wh-principal", kind: "inicial", document: "Stock inicial", source_type: "AJU", source_uid: null, qty: p.on_hand_milli - moved, cost_e4: p.cost_e4, reason: "Stock inicial" });
      // Parte del stock de herramientas está exhibido en la sala de ventas.
      if (p.unit === "un" && p.on_hand_milli >= 6000) {
        const q = Math.floor(p.on_hand_milli / 3000) * 1000;
        history.push({ id: 0, date: traDate, product_uid: p.uid, wh: "wh-principal", kind: "transferencia_salida", document: tra, source_type: "TRA", source_uid: null, qty: -q, cost_e4: p.cost_e4, reason: "A Sala de ventas" });
        history.push({ id: 0, date: traDate, product_uid: p.uid, wh: "wh-sala", kind: "transferencia_entrada", document: tra, source_type: "TRA", source_uid: null, qty: q, cost_e4: p.cost_e4, reason: "Desde Bodega principal" });
      }
    }
    history.sort((a, b) => a.date.localeCompare(b.date));
    history.forEach((m, i) => (m.id = i + 1));
    this.moves = history;
    this.stockDocs = [{ uid: "tra-seed", number: tra, kind: "transferencia", date: traDate, description: "Bodega principal → Sala de ventas", lines: history.filter((m) => m.document === tra && m.qty > 0).length, created_by: "Dueño" }];
  }
  private whRow(w: WhRec): Warehouse {
    let value = 0, count = 0;
    for (const p of this.products) {
      if (p.kind !== "producto") continue;
      const q = this.whQty(p.uid, w.uid);
      if (q !== 0) count++;
      if (q > 0) value += Math.round((q * p.cost_e4) / 10_000_000);
    }
    return { ...w, stock_value_minor: value, products_with_stock: count };
  }
  private findWh(u: string): WhRec {
    const w = this.whs.find((x) => x.uid === u);
    if (!w) throw new AppError("no_encontrado", "No encontramos esa bodega.");
    return w;
  }
  private analysis(p: Product): StockAnalysis {
    const today = this.today;
    const start = addDays(today, -89);
    const mine = this.moves.filter((m) => m.product_uid === p.uid);
    let balance = mine.filter((m) => m.date < start).reduce((a, m) => a + m.qty, 0);
    let days = 0, sold = 0;
    for (let d = start; d <= today; d = addDays(d, 1)) {
      const opening = balance;
      let soldToday = 0;
      for (const m of mine) if (m.date === d) { balance += m.qty; if (m.kind === "salida" && (m.source_type === "VEN" || m.source_type === "FV")) soldToday -= m.qty; }
      sold += soldToday;
      if (opening > 0 || soldToday > 0) days++;
    }
    sold -= mine.filter((m) => m.kind === "ajuste" && (m.source_type === "VEN" || m.source_type === "FV") && m.qty > 0 && m.date >= start).reduce((a, m) => a + m.qty, 0);
    sold = Math.max(0, sold);
    const s = this.reorder[p.uid] ?? { safety_days: 7, target_coverage_days: 30, excess_coverage_days: 180, lead_time_days: null };
    const lead = s.lead_time_days ?? 7;
    const liveImps = this.imps.filter((h) => !["cotizacion", "recibida", "cerrada", "anulada"].includes(h.stage));
    const inPurchase = this.pos.filter((o) => o.status === "emitida" || o.status === "parcial").reduce((a, o) => a + o.lines.filter((l) => l.product_uid === p.uid).reduce((x, l) => x + l.qty_milli - l.received_milli, 0), 0)
      + liveImps.reduce((a, h) => a + h.items.filter((i) => i.product_uid === p.uid).reduce((x, i) => x + i.qty_milli - i.received_milli, 0), 0);
    const arrivals = [
      ...this.pos.filter((o) => (o.status === "emitida" || o.status === "parcial") && o.expected_date && o.lines.some((l) => l.product_uid === p.uid && l.received_milli < l.qty_milli)).map((o) => o.expected_date!),
      ...liveImps.filter((h) => h.eta && h.items.some((i) => i.product_uid === p.uid && i.received_milli < i.qty_milli)).map((h) => h.eta!),
    ].sort();
    const v = days >= 14 && days > 0 ? sold / 1000 / days : null;
    const onHand = p.on_hand_milli / 1000;
    const position = onHand + inPurchase / 1000;
    const coverage = v && v > 0 ? Math.max(0, onHand) / v : null;
    let advice: StockAnalysis["advice"];
    if (!v) advice = { kind: "sin_datos", quantity_milli: null, explanation: "Faltan datos: se necesitan ventas en al menos 14 días con stock dentro de los últimos 90 días." };
    else {
      const safety = v * s.safety_days, rop = v * lead + safety, cov = position / v;
      const r2 = (x: number) => x.toFixed(2).replace(".", ",");
      if (cov > s.excess_coverage_days) advice = { kind: "exceso", quantity_milli: null, explanation: `Posición ${position} u ÷ velocidad ${r2(v)} u/día = ${cov.toFixed(1).replace(".", ",")} días de cobertura, sobre el umbral de ${s.excess_coverage_days} días.` };
      else if (position > rop) advice = { kind: "no_comprar", quantity_milli: null, explanation: `Posición ${position} u > punto de reorden ${r2(rop)} u (velocidad ${r2(v)} × plazo ${lead} d + seguridad ${r2(safety)}).` };
      else {
        const raw = v * (lead + s.target_coverage_days) + safety - position;
        const qty = Math.ceil(Math.max(0, raw));
        advice = { kind: "comprar", quantity_milli: qty * 1000, explanation: `Velocidad ${r2(v)} u/día × (plazo ${lead} d + cobertura objetivo ${s.target_coverage_days} d) + seguridad ${r2(safety)} − posición ${position} = ${r2(raw)} u → ${qty} u.` };
      }
    }
    const arrivalDays = arrivals[0] ? Math.max(0, daysBetween(today, arrivals[0])) : null;
    const covDays = coverage === null ? null : Math.round(coverage);
    const risk = covDays !== null && covDays < lead + s.safety_days && (arrivalDays === null || arrivalDays > covDays);
    const last = mine.map((m) => m.date).sort().at(-1) ?? null;
    const idle = last ? daysBetween(last, today) : 9999;
    const status: StockAnalysis["status"] = p.on_hand_milli <= 0 ? "sin_stock" : risk ? "riesgo_quiebre" : p.min_milli > 0 && p.on_hand_milli <= p.min_milli ? "bajo_minimo" : advice.kind === "exceso" ? "exceso" : idle >= 90 && sold === 0 ? "sin_movimiento" : "ok";
    return {
      uid: p.uid, sku: p.sku, name: p.name, unit: p.unit, on_hand_milli: p.on_hand_milli, reserved_milli: 0, in_purchase_milli: inPurchase,
      future_milli: p.on_hand_milli + inPurchase, min_milli: p.min_milli, avg_cost_e4: p.cost_e4,
      stock_value_minor: p.on_hand_milli > 0 ? Math.round((p.on_hand_milli * p.cost_e4) / 10_000_000) : 0, sold_milli: sold, days_with_stock: days,
      velocity_milli: v === null ? null : Math.round(v * 1000), coverage_days: covDays, next_arrival: arrivals[0] ?? null, last_movement: last, status, advice,
    };
  }

  async inventorySettings(): Promise<InventorySettings> { return wait({ allow_negative: this.allowNegative }); }
  async updateInventorySettings(x: InventorySettings): Promise<InventorySettings> {
    this.require("config.editar");
    this.allowNegative = x.allow_negative;
    this.log("inventario.config", "negocio", "inventario");
    return wait({ allow_negative: this.allowNegative });
  }
  async warehouses(): Promise<Warehouse[]> { this.require("inventario.ver"); return wait(this.whs.map((w) => this.whRow(w))); }
  async createWarehouse(name: string): Promise<Warehouse[]> {
    this.require("inventario.ajustar");
    if (!name.trim()) throw new AppError("nombre", "El nombre de la bodega es obligatorio.");
    const w: WhRec = { uid: uid("wh"), code: `B${this.whs.length + 1}`, name: name.trim(), is_default: false, archived: false };
    this.whs.push(w);
    this.log("bodega.crear", "bodega", w.uid);
    return this.warehouses();
  }
  async renameWarehouse(u: string, name: string): Promise<Warehouse[]> {
    this.require("inventario.ajustar");
    if (!name.trim()) throw new AppError("nombre", "El nombre de la bodega es obligatorio.");
    this.findWh(u).name = name.trim();
    return this.warehouses();
  }
  async setDefaultWarehouse(u: string): Promise<Warehouse[]> {
    this.require("inventario.ajustar");
    const w = this.findWh(u);
    this.whs.forEach((x) => (x.is_default = false));
    w.is_default = true; w.archived = false;
    return this.warehouses();
  }
  async archiveWarehouse(u: string): Promise<Warehouse[]> {
    this.require("inventario.ajustar");
    const w = this.whRow(this.findWh(u));
    if (w.is_default) throw new AppError("principal", "La bodega principal no se archiva: elige otra como principal primero.");
    if (w.products_with_stock > 0) throw new AppError("con_stock", "La bodega tiene stock: transfiérelo antes de archivarla.");
    this.findWh(u).archived = true;
    return this.warehouses();
  }
  async adjustStock(input: AdjustmentInput): Promise<StockDocDone> {
    this.require("inventario.ajustar");
    const w = this.findWh(input.warehouse_uid);
    if (!input.reason.trim()) throw new AppError("motivo", "Escribe el motivo del ajuste (queda en el kárdex y la auditoría).");
    if (!input.lines.length) throw new AppError("sin_lineas", "Agrega al menos un producto.");
    const number = this.next("AJU");
    let moved = 0;
    for (const l of input.lines) {
      const p = this.products.find((x) => x.uid === l.product_uid);
      if (!p || p.kind !== "producto") continue;
      const delta = input.kind === "conteo" ? l.qty_milli - this.whQty(p.uid, w.uid) : l.qty_milli;
      if (delta === 0) continue;
      p.on_hand_milli += delta;
      this.mv(p.uid, delta, "ajuste", number, "AJU", null, input.reason.trim(), input.date, p.cost_e4, w.uid);
      moved++;
    }
    if (!moved) { this.seq["AJU"]!--; throw new AppError("sin_cambios", input.kind === "conteo" ? "Lo contado coincide con el stock registrado: no hay nada que ajustar." : "Indica al menos una diferencia distinta de cero."); }
    this.stockDocs.unshift({ uid: uid("aju"), number, kind: input.kind, date: input.date, description: `${w.name} · ${input.reason.trim()}`, lines: moved, created_by: this.me().display_name });
    this.log(input.kind === "conteo" ? "inventario.conteo" : "inventario.ajuste", "ajuste", number, input.reason.trim());
    return wait({ number, moved_lines: moved });
  }
  async addStock(input: StockEntryInput): Promise<StockDocDone> {
    this.require("inventario.ajustar");
    const w = this.findWh(input.warehouse_uid);
    if (w.archived) throw new AppError("bodega", "La bodega está archivada.");
    if (!input.lines.length) throw new AppError("sin_lineas", "Agrega al menos un producto.");
    for (const l of input.lines) {
      const p = this.products.find((x) => x.uid === l.product_uid);
      if (!p) throw new AppError("no_encontrado", "No encontramos uno de los productos.");
      if (p.kind !== "producto") throw new AppError("servicio", `${p.name} es un servicio: no lleva stock.`);
      if (l.qty_milli <= 0) throw new AppError("cantidad", `${p.name}: la cantidad que llegó debe ser mayor que cero.`);
      if (l.unit_cost_minor !== null && l.unit_cost_minor < 0) throw new AppError("costo", `Revisa el costo de ${p.name}.`);
    }
    const supplier = input.supplier_uid ? this.suppliers.find((x) => x.uid === input.supplier_uid) : undefined;
    const reason = [supplier?.name, input.reference?.trim(), input.notes?.trim()].filter(Boolean).join(" · ") || null;
    const number = this.next("ING");
    for (const l of input.lines) {
      const p = this.products.find((x) => x.uid === l.product_uid)!;
      const costE4 = l.unit_cost_minor === null ? p.cost_e4 : l.unit_cost_minor * 10_000;
      this.stockInE4(p.uid, l.qty_milli, costE4, number, "ING", null, input.date, w.uid);
      const last = this.moves[this.moves.length - 1];
      if (last) last.reason = reason;
    }
    this.stockDocs.unshift({ uid: uid("ing"), number, kind: "ingreso", date: input.date, description: [w.name, reason].filter(Boolean).join(" · "), lines: input.lines.length, created_by: this.me().display_name });
    this.log("inventario.ingreso", "ingreso", number);
    return wait({ number, moved_lines: input.lines.length });
  }
  async transferStock(input: TransferInput): Promise<StockDocDone> {
    this.require("inventario.ajustar");
    const from = this.findWh(input.from_uid), to = this.findWh(input.to_uid);
    if (from.uid === to.uid) throw new AppError("bodegas", "Elige bodegas de origen y destino distintas.");
    if (!input.lines.length) throw new AppError("sin_lineas", "Agrega al menos un producto.");
    for (const l of input.lines) {
      const p = this.products.find((x) => x.uid === l.product_uid);
      const have = this.whQty(l.product_uid, from.uid);
      if (l.qty_milli <= 0) throw new AppError("cantidad", "Las cantidades a transferir deben ser mayores que cero.");
      if (have < l.qty_milli) throw new AppError("cantidad", `${p?.name ?? "Producto"}: en ${from.name} hay ${have / 1000} y quieres mover ${l.qty_milli / 1000}.`);
    }
    const number = this.next("TRA");
    for (const l of input.lines) {
      this.mv(l.product_uid, -l.qty_milli, "transferencia_salida", number, "TRA", null, `A ${to.name}`, input.date, undefined, from.uid);
      this.mv(l.product_uid, l.qty_milli, "transferencia_entrada", number, "TRA", null, `Desde ${from.name}`, input.date, undefined, to.uid);
    }
    this.stockDocs.unshift({ uid: uid("tra"), number, kind: "transferencia", date: input.date, description: `${from.name} → ${to.name}`, lines: input.lines.length, created_by: this.me().display_name });
    this.log("inventario.transferir", "transferencia", number);
    return wait({ number, moved_lines: input.lines.length });
  }
  async stockDocuments(): Promise<StockDocRow[]> { this.require("inventario.ver"); return wait(this.stockDocs); }
  async inventoryOverview(): Promise<InventoryOverview> {
    this.require("inventario.ver");
    const rows = this.products.filter((p) => p.kind === "producto").map((p) => this.analysis(p)).sort((a, b) => a.name.localeCompare(b.name, "es"));
    const sale = this.products.filter((p) => p.kind === "producto" && p.on_hand_milli > 0).reduce((a, p) => a + Math.round((p.on_hand_milli * p.price_minor) / 1000), 0);
    return wait({ window_days: 90, total_value_minor: rows.reduce((a, r) => a + r.stock_value_minor, 0), total_sale_value_minor: sale, rows }, 120);
  }
  async productInventory(u: string, warehouseUid?: string): Promise<ProductInventory> {
    this.require("inventario.ver");
    const p = this.products.find((x) => x.uid === u);
    if (!p) throw new AppError("no_encontrado", "No encontramos ese producto.");
    const mine = this.moves.filter((m) => m.product_uid === u && (!warehouseUid || m.wh === warehouseUid)).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    let bal = 0;
    const kardex: KardexRow[] = mine.map((m) => {
      bal += m.qty;
      return { id: m.id, date: m.date, warehouse_name: this.whs.find((w) => w.uid === m.wh)?.name ?? "", kind: m.kind, document: m.document, source_type: m.source_type, source_uid: m.source_uid, qty_milli: m.qty, unit_cost_e4: m.cost_e4, avg_cost_after_e4: p.cost_e4, balance_milli: bal, reason: m.reason };
    }).reverse();
    return wait({
      product: p,
      by_warehouse: this.whs.filter((w) => !w.archived).map((w) => ({ warehouse_uid: w.uid, warehouse_name: w.name, on_hand_milli: this.whQty(u, w.uid), avg_cost_e4: p.cost_e4 })),
      kardex, analysis: p.kind === "producto" ? this.analysis(p) : null,
      settings: this.reorder[u] ?? { safety_days: 7, target_coverage_days: 30, excess_coverage_days: 180, lead_time_days: null },
    });
  }
  async updateReorderSettings(u: string, input: ReorderInput): Promise<ProductInventory> {
    this.require("inventario.ajustar");
    const p = this.products.find((x) => x.uid === u);
    if (!p) throw new AppError("no_encontrado", "No encontramos ese producto.");
    if (input.excess_coverage_days <= input.target_coverage_days) throw new AppError("valores", "El umbral de exceso debe ser mayor que la cobertura objetivo.");
    p.min_milli = input.min_milli;
    this.reorder[u] = { safety_days: input.safety_days, target_coverage_days: input.target_coverage_days, excess_coverage_days: input.excess_coverage_days, lead_time_days: input.lead_time_days };
    this.log("producto.reorden", "producto", u);
    return this.productInventory(u);
  }

  /* ───────────── Proveedores y compras ───────────── */

  private buyTotals(lines: { product_uid: string | null; description: string; qty_milli: number; unit_cost_minor: number; taxable: boolean }[]): Totals {
    return computeTotals(lines.map((l) => ({ product_uid: l.product_uid, description: l.description, qty_milli: l.qty_milli, unit_price_minor: l.unit_cost_minor, discount_ppm: 0, taxable: l.taxable })), this.taxPpm());
  }
  private paidOf(p: Payment[]): number { return p.reduce((a, x) => a + x.amount_minor, 0); }
  private supplierName(u: string): string { return this.suppliers.find((x) => x.uid === u)?.name ?? "Proveedor"; }
  private findSupplier(u: string): Supplier {
    const v = this.suppliers.find((x) => x.uid === u);
    if (!v) throw new AppError("no_encontrado", "No encontramos ese proveedor.");
    return v;
  }
  private findPo(u: string): PoRec {
    const o = this.pos.find((x) => x.uid === u);
    if (!o) throw new AppError("no_encontrado", "No encontramos esa orden de compra.");
    return o;
  }
  private findPur(u: string): PurRec {
    const c = this.purchases.find((x) => x.uid === u);
    if (!c) throw new AppError("no_encontrado", "No encontramos ese documento de compra.");
    return c;
  }
  private poSummary(o: PoRec): PurchaseOrderSummary {
    return { uid: o.uid, number: o.number, supplier_name: this.supplierName(o.supplier_uid), issue_date: o.issue_date, expected_date: o.expected_date, status: o.status, total_minor: o.totals.total_minor };
  }
  private poDetail(o: PoRec): PurchaseOrderDetail {
    const docs = this.purchases.filter((c) => c.order_uid === o.uid && c.status === "registrada").map((c) => ({ number: c.number, kind: "COM" as const, uid: c.uid, label: "Documento de compra" }));
    return { ...this.poSummary(o), supplier_uid: o.supplier_uid, lines: o.lines, totals: o.totals, notes: o.notes, void_reason: o.void_reason, receipts: o.receipts, purchases: docs, timeline: o.timeline };
  }
  private purSummary(c: PurRec): PurchaseSummary {
    const paid = this.paidOf(c.payments);
    return {
      uid: c.uid, number: c.number, supplier_name: this.supplierName(c.supplier_uid), doc_kind: c.doc_kind, doc_number: c.doc_number, issue_date: c.issue_date,
      due_date: c.due_date, status: c.status, payment_state: paid <= 0 ? "sin_pago" : paid < c.totals.total_minor ? "abonada" : "pagada", total_minor: c.totals.total_minor, paid_minor: paid,
    };
  }
  private purDetail(c: PurRec): PurchaseDetail {
    const o = c.order_uid ? this.pos.find((x) => x.uid === c.order_uid) : undefined;
    return { ...this.purSummary(c), supplier_uid: c.supplier_uid, lines: c.lines, totals: c.totals, order_uid: c.order_uid, order_number: o?.number ?? null, payments: c.payments, received_stock: c.received_stock, notes: c.notes, void_reason: c.void_reason, timeline: c.timeline };
  }
  private validateBuy(lines: BuyLineInput[]): void {
    if (lines.length === 0) throw new AppError("sin_lineas", "Agrega al menos un producto o servicio.");
    const bad = lines.findIndex((l) => !l.description.trim() || l.qty_milli <= 0 || l.unit_cost_minor < 0);
    if (bad >= 0) throw new AppError("linea_invalida", `Revisa la línea ${bad + 1}: necesita descripción, cantidad mayor que cero y costo.`);
  }
  private stockIn(productUid: string | null, qty: number, costMinor: number, doc = "REC", sourceType = "OC", sourceUid: string | null = null, date = this.today): void {
    this.stockInE4(productUid, qty, costMinor * 10_000, doc, sourceType, sourceUid, date);
  }
  private stockInE4(productUid: string | null, qty: number, costE4: number, doc: string, sourceType: string, sourceUid: string | null, date = this.today, wh?: string): void {
    const p = this.products.find((x) => x.uid === productUid);
    if (!p || p.kind !== "producto") return;
    this.mv(p.uid, qty, "entrada", doc, sourceType, sourceUid, null, date, costE4, wh);
    const base = Math.max(0, p.on_hand_milli);
    p.cost_e4 = base + qty > 0 ? Math.round((p.cost_e4 * base + costE4 * qty) / (base + qty)) : costE4;
    p.on_hand_milli += qty;
  }

  async searchSuppliers(query: string): Promise<Supplier[]> {
    this.require("proveedores.ver");
    const q = norm(query.trim());
    const rows = q ? this.suppliers.filter((v) => norm(`${v.name} ${v.rut ?? ""} ${v.email ?? ""}`).includes(q)) : this.suppliers;
    return wait([...rows].sort((a, b) => a.name.localeCompare(b.name, "es")), 40);
  }
  async supplier(u: string): Promise<SupplierDetail> {
    this.require("proveedores.ver");
    const v = this.findSupplier(u);
    const docs = this.purchases.filter((c) => c.supplier_uid === u && c.status === "registrada");
    return wait({
      ...v, purchases_count: docs.length, purchased_minor: docs.reduce((a, c) => a + c.totals.total_minor, 0),
      payable_minor: docs.reduce((a, c) => a + c.totals.total_minor - this.paidOf(c.payments), 0),
      last_purchase_date: docs.map((c) => c.issue_date).sort().at(-1) ?? null,
      orders: this.pos.filter((o) => o.supplier_uid === u).map((o) => this.poSummary(o)).slice(0, 8),
      purchases: docs.map((c) => this.purSummary(c)).slice(0, 8),
    });
  }
  private supplierFields(input: NewSupplier, selfUid?: string): Omit<Supplier, "id" | "uid" | "created_at"> {
    const c = this.customerFields({ name: input.name, rut: input.rut, email: input.email, phone: input.phone });
    if (c.rut && this.suppliers.some((v) => v.rut === c.rut && v.uid !== selfUid)) throw new AppError("rut_duplicado", "Ya existe un proveedor con ese RUT.");
    const terms = input.payment_terms_days ?? 0;
    if (terms < 0 || terms > 365) throw new AppError("plazo", "El plazo de pago debe estar entre 0 y 365 días.");
    return { ...c, payment_terms_days: terms };
  }
  async addSupplier(input: NewSupplier): Promise<Supplier> {
    this.require("proveedores.editar");
    const v: Supplier = { id: this.suppliers.length + 1, uid: uid("prv"), ...this.supplierFields(input), created_at: now() };
    this.suppliers.push(v);
    this.log("proveedor.crear", "proveedor", v.uid);
    return wait(v);
  }
  async updateSupplier(u: string, input: NewSupplier): Promise<Supplier> {
    this.require("proveedores.editar");
    const v = this.findSupplier(u);
    Object.assign(v, this.supplierFields(input, u));
    this.log("proveedor.editar", "proveedor", v.uid);
    return wait({ ...v });
  }
  async priceHistory(productUid: string): Promise<PriceHistoryRow[]> {
    this.require("compras.ver");
    const rows: PriceHistoryRow[] = [];
    for (const c of this.purchases) if (c.status === "registrada") for (const l of c.lines) if (l.product_uid === productUid) rows.push({ supplier_uid: c.supplier_uid, supplier_name: this.supplierName(c.supplier_uid), date: c.issue_date, document: c.number, unit_price_minor: l.unit_cost_minor, qty_milli: l.qty_milli });
    for (const o of this.pos) if (o.status !== "borrador" && o.status !== "anulada") for (const l of o.lines) if (l.product_uid === productUid) rows.push({ supplier_uid: o.supplier_uid, supplier_name: this.supplierName(o.supplier_uid), date: o.issue_date, document: o.number, unit_price_minor: l.unit_cost_minor, qty_milli: l.qty_milli });
    return wait(rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20));
  }
  async listPurchaseOrders(query = ""): Promise<PurchaseOrderSummary[]> {
    this.require("compras.ver");
    const q = norm(query.trim());
    return wait(this.pos.map((o) => this.poSummary(o)).filter((o) => !q || norm(`${o.number} ${o.supplier_name}`).includes(q)).sort((a, b) => b.issue_date.localeCompare(a.issue_date) || b.number.localeCompare(a.number)));
  }
  async purchaseOrder(u: string): Promise<PurchaseOrderDetail> { this.require("compras.ver"); return wait(this.poDetail(this.findPo(u))); }
  async savePurchaseOrder(input: PurchaseOrderInput, u?: string): Promise<PurchaseOrderDetail> {
    this.require("compras.crear");
    this.findSupplier(input.supplier_uid);
    this.validateBuy(input.lines);
    const lines: PoLine[] = input.lines.map((l, i) => ({ ...l, line_no: i + 1, received_milli: 0, net_minor: Math.round((l.qty_milli * l.unit_cost_minor) / 1000) }));
    if (u) {
      const o = this.findPo(u);
      if (o.status !== "borrador") throw new AppError("bloqueada", "Una orden emitida no se modifica: anúlala con motivo y crea otra.");
      Object.assign(o, { supplier_uid: input.supplier_uid, issue_date: input.issue_date, expected_date: input.expected_date, lines, totals: this.buyTotals(lines), notes: input.notes ?? null });
      o.timeline.push({ at: now(), text: "Borrador modificado" });
      this.log("oc.editar", "orden_compra", o.number);
      return wait(this.poDetail(o));
    }
    const o: PoRec = { uid: uid("oc"), number: this.next("OC"), supplier_uid: input.supplier_uid, issue_date: input.issue_date, expected_date: input.expected_date, status: "borrador", lines, totals: this.buyTotals(lines), notes: input.notes ?? null, void_reason: null, receipts: [], timeline: [] };
    o.timeline.push({ at: now(), text: `Orden ${o.number} creada como borrador` });
    this.pos.push(o);
    this.log("oc.crear", "orden_compra", o.number);
    return wait(this.poDetail(o));
  }
  async issuePurchaseOrder(u: string): Promise<PurchaseOrderDetail> {
    this.require("compras.crear");
    const o = this.findPo(u);
    if (o.status !== "borrador") throw new AppError("estado", "Solo se emite una orden en borrador.");
    o.status = "emitida";
    o.timeline.push({ at: now(), text: "Emitida: pendiente de recepción" });
    this.log("oc.emitir", "orden_compra", o.number);
    return wait(this.poDetail(o));
  }
  async voidPurchaseOrder(u: string, reason: string): Promise<PurchaseOrderDetail> {
    this.require("compras.crear");
    const o = this.findPo(u);
    if (!reason.trim()) throw new AppError("motivo", "Escribe el motivo de la anulación.");
    if (o.status !== "borrador" && o.status !== "emitida") throw new AppError("estado", "Una orden con mercadería recibida no se anula: registra el documento de compra de lo recibido.");
    o.status = "anulada"; o.void_reason = reason.trim();
    o.timeline.push({ at: now(), text: `Anulada: ${reason.trim()}` });
    this.log("oc.anular", "orden_compra", o.number, reason.trim());
    return wait(this.poDetail(o));
  }
  async receivePurchaseOrder(u: string, lines: ReceiveLine[], date: string): Promise<PurchaseOrderDetail> {
    this.require("compras.recibir");
    const o = this.findPo(u);
    if (o.status === "borrador") throw new AppError("estado", "Emite la orden antes de recibir mercadería.");
    if (o.status !== "emitida" && o.status !== "parcial") throw new AppError("estado", "Esta orden ya fue recibida completa o está anulada.");
    const plan = lines.length ? lines.filter((r) => r.qty_milli !== 0) : o.lines.map((l) => ({ line_no: l.line_no, qty_milli: l.qty_milli - l.received_milli })).filter((r) => r.qty_milli > 0);
    if (!plan.length) throw new AppError("cantidades", "Indica qué cantidades llegaron.");
    for (const r of plan) {
      const l = o.lines.find((x) => x.line_no === r.line_no);
      if (!l || r.qty_milli < 0 || r.qty_milli > l.qty_milli - l.received_milli) throw new AppError("cantidades", `Línea ${r.line_no}: puedes recibir hasta lo pendiente de la orden.`);
    }
    const rec = this.next("REC");
    for (const r of plan) {
      const l = o.lines.find((x) => x.line_no === r.line_no)!;
      l.received_milli += r.qty_milli;
      this.stockIn(l.product_uid, r.qty_milli, l.unit_cost_minor, rec, "OC", o.uid, date);
    }
    o.receipts.push({ number: rec, date });
    o.status = o.lines.every((l) => l.received_milli >= l.qty_milli) ? "recibida" : "parcial";
    o.timeline.push({ at: now(), text: `${o.status === "recibida" ? "Recibida completa" : "Recepción parcial"} (${rec}): stock y costo promedio actualizados` });
    this.log("oc.recibir", "orden_compra", o.number);
    return wait(this.poDetail(o));
  }
  async listPurchases(filter: PurchaseFilter): Promise<PurchaseSummary[]> {
    this.require("compras.ver");
    const q = norm(filter.query ?? "");
    let rows = this.purchases.map((c) => this.purSummary(c));
    if (q) rows = rows.filter((c) => norm(`${c.number} ${c.supplier_name} ${c.doc_number ?? ""}`).includes(q));
    rows = filter.view === "anuladas" ? rows.filter((c) => c.status === "anulada") : rows.filter((c) => c.status === "registrada" && (filter.view !== "por_pagar" || c.payment_state !== "pagada"));
    return wait(rows.sort((a, b) => b.issue_date.localeCompare(a.issue_date) || b.number.localeCompare(a.number)));
  }
  async purchase(u: string): Promise<PurchaseDetail> { this.require("compras.ver"); return wait(this.purDetail(this.findPur(u))); }
  async registerPurchase(input: PurchaseInput): Promise<PurchaseDetail> {
    this.require("compras.crear");
    const v = this.findSupplier(input.supplier_uid);
    this.validateBuy(input.lines);
    const o = input.order_uid ? this.findPo(input.order_uid) : undefined;
    if (o && o.supplier_uid !== v.uid) throw new AppError("orden", "La orden de compra es de otro proveedor.");
    if (o && (o.status === "borrador" || o.status === "anulada")) throw new AppError("orden", "La orden de compra no está emitida.");
    if (o && input.receive_stock) throw new AppError("orden", "La mercadería de una orden de compra se recibe desde la orden.");
    const docNum = input.doc_number?.trim() || null;
    const kind = input.doc_kind?.trim() || null;
    if (docNum && this.purchases.some((c) => c.supplier_uid === v.uid && c.doc_kind === kind && c.doc_number === docNum)) throw new AppError("duplicado", "Ya registraste ese documento de este proveedor.");
    const due = input.due_date || addDays(input.issue_date, v.payment_terms_days);
    if (due < input.issue_date) throw new AppError("vencimiento", "El vencimiento no puede ser anterior al documento.");
    const lines: PurchaseLine[] = input.lines.map((l, i) => ({ ...l, line_no: i + 1, net_minor: Math.round((l.qty_milli * l.unit_cost_minor) / 1000) }));
    const c: PurRec = { uid: uid("com"), number: this.next("COM"), supplier_uid: v.uid, doc_kind: kind, doc_number: docNum, issue_date: input.issue_date, due_date: due, status: "registrada", lines, totals: this.buyTotals(lines), order_uid: o?.uid ?? null, payments: [], received_stock: false, notes: input.notes?.trim() || null, void_reason: null, timeline: [] };
    c.timeline.push({ at: now(), text: `Registrado ${[kind, docNum && `Nº ${docNum}`].filter(Boolean).join(" ")}`.trim() });
    if (o) { c.timeline.push({ at: now(), text: `Asociado a la orden ${o.number}` }); o.timeline.push({ at: now(), text: `Documento de compra ${c.number} registrado` }); }
    if (input.receive_stock) {
      const any = lines.some((l) => this.products.find((p) => p.uid === l.product_uid)?.kind === "producto");
      for (const l of lines) this.stockIn(l.product_uid, l.qty_milli, l.unit_cost_minor, c.number, "COM", c.uid, c.issue_date);
      if (any) { c.received_stock = true; c.timeline.push({ at: now(), text: `Mercadería ingresada a bodega (${this.next("REC")}): stock y costo promedio actualizados` }); }
    }
    if (input.paid_method) {
      const acc = this.accountFor(input.paid_account_uid, input.paid_method);
      const pnum = this.next("EGR");
      this.payAcc[pnum] = acc;
      c.payments.push({ number: pnum, date: input.issue_date, amount_minor: c.totals.total_minor, method: input.paid_method });
      c.timeline.push({ at: now(), text: `Pagado al contado (${input.paid_method}) · ${pnum}` });
    } else c.timeline.push({ at: now(), text: `Queda en Dinero que debes (vence ${due})` });
    this.purchases.push(c);
    this.log("compra.registrar", "compra", c.number);
    return wait(this.purDetail(c));
  }
  async payPurchase(u: string, amount: number, method: string, date: string, accountUid?: string): Promise<PurchaseDetail> {
    this.require("dinero.registrar");
    const c = this.findPur(u);
    if (c.status !== "registrada") throw new AppError("estado", "Solo se pagan documentos registrados.");
    const due = c.totals.total_minor - this.paidOf(c.payments);
    if (amount <= 0) throw new AppError("monto", "El monto debe ser mayor que cero.");
    if (amount > due) throw new AppError("monto", "El pago supera el saldo pendiente.");
    const acc = this.accountFor(accountUid, method);
    const pnum = this.next("EGR");
    this.payAcc[pnum] = acc;
    c.payments.push({ number: pnum, date, amount_minor: amount, method });
    c.timeline.push({ at: now(), text: `${amount === due ? "Pago final" : "Abono"} al proveedor (${method}) · ${pnum}` });
    this.log("compra.pagar", "compra", c.number);
    return wait(this.purDetail(c));
  }
  async voidPurchase(u: string, reason: string): Promise<PurchaseDetail> {
    this.require("compras.crear");
    const c = this.findPur(u);
    if (!reason.trim()) throw new AppError("motivo", "Escribe el motivo de la anulación.");
    if (c.status === "anulada") throw new AppError("estado", "El documento ya está anulado.");
    if (c.received_stock) for (const l of c.lines) { const p = this.products.find((x) => x.uid === l.product_uid); if (p && p.kind === "producto") { p.on_hand_milli -= l.qty_milli; this.mv(p.uid, -l.qty_milli, "ajuste", c.number, "COM", c.uid, `Anulación de ${c.number}`); } }
    c.status = "anulada"; c.void_reason = reason.trim();
    if (c.doc_number) c.doc_number = `${c.doc_number} (anulado ${c.number})`;
    c.timeline.push({ at: now(), text: `Anulado: ${reason.trim()}` });
    if (c.payments.length) { c.payments = []; c.timeline.push({ at: now(), text: "Pagos anulados: si pagaste, pide la devolución al proveedor" }); }
    this.log("compra.anular", "compra", c.number, reason.trim());
    return wait(this.purDetail(c));
  }

  /* ───────────── COMEX: carpetas de importación ───────────── */

  private impDecimals(code: string): number { return code === "CLP" ? 0 : 2; }
  private impCostClp(c: ImpCostRec, h: ImpRec): number {
    const rate = c.rate_e6 ?? (c.currency_code === "CLP" ? 1_000_000 : c.currency_code === h.currency_code ? h.rate_e6 : null);
    return rate ? toClp(c.amount_minor, this.impDecimals(c.currency_code), rate) : 0;
  }
  private impCalc(h: ImpRec): LandedResult {
    const calc = landedCost({
      currency_decimals: this.impDecimals(h.currency_code),
      rate_e6: h.rate_e6 ?? (h.currency_code === "CLP" ? 1_000_000 : 0),
      basis: h.allocation_basis, vat_ppm: h.vat_ppm, vat_recoverable: h.vat_recoverable, notional_insurance_ppm: h.notional_insurance_ppm,
      customs_freight_clp: h.transport_freight_minor !== null ? toClp(h.transport_freight_minor, this.impDecimals(h.currency_code), h.rate_e6 ?? (h.currency_code === "CLP" ? 1_000_000 : 0)) : null,
      items: h.items.map((i) => ({ qty_milli: i.qty_milli, unit_price_minor: i.unit_price_minor, weight_g: i.weight_g, volume_cm3: i.volume_cm3, duty_ppm: i.duty_ppm })),
      costs: h.costs.filter((c) => c.status === "vigente").map((c) => ({ kind: c.kind, amount_clp: this.impCostClp(c, h), basis: c.allocation_basis, recoverable: c.recoverable_tax })),
    });
    for (const c of h.costs) if (c.status === "vigente" && c.amount_minor > 0 && this.impCostClp(c, h) === 0) calc.notes.push(`${COST_LABEL[c.kind]} en ${c.currency_code} no tiene tipo de cambio: no se sumó.`);
    return calc;
  }
  private findImp(u: string): ImpRec {
    const h = this.imps.find((x) => x.uid === u);
    if (!h) throw new AppError("no_encontrado", "No encontramos esa importación.");
    return h;
  }
  private impDetail(h: ImpRec): ImportDetail {
    const calc = this.impCalc(h);
    const open = h.stage !== "cerrada" && h.stage !== "anulada";
    const { items, costs, stages, etas, receipts, timeline, ...head } = h;
    return {
      ...head,
      supplier_name: h.supplier_uid ? this.supplierName(h.supplier_uid) : null,
      currency_decimals: this.impDecimals(h.currency_code),
      items,
      costs: costs.map((c) => ({
        ...c, supplier_name: c.supplier_uid ? this.supplierName(c.supplier_uid) : null, amount_clp: this.impCostClp(c, h),
        payable_due: c.payable && c.payable.status !== "anulada" ? c.payable.due : null,
        payable_amount_minor: c.payable && c.payable.status !== "anulada" ? c.payable.amount : null,
        payable_paid_minor: c.payable && c.payable.status !== "anulada" ? this.paidOf(c.payments.filter((p) => p.status === "vigente")) : null,
        payments: c.payments.filter((p) => p.status === "vigente").map(({ status: _s, ...p }) => p),
      })),
      calc,
      has_estimates: costs.some((c) => c.status === "vigente" && c.is_estimate),
      editable: open && h.stage !== "recibida" && !items.some((i) => i.received_milli > 0),
      receivable: open && h.stage !== "cotizacion" && items.some((i) => i.product_uid && i.received_milli < i.qty_milli),
      stage_history: stages, eta_history: etas, receipts,
      incoterm_info: (INCOTERMS as IncotermDef[]).find((x) => x.code === h.incoterm) ?? null,
      timeline,
    };
  }
  private impLog(h: ImpRec, text: string, action = "importacion.editar"): void {
    h.timeline.push({ at: now(), text });
    this.log(action, "importacion", h.number);
  }
  private impStage(h: ImpRec, stage: ImportStage, note: string | null = null): void {
    h.stages.push({ from_stage: h.stage, to_stage: stage, changed_at: now(), changed_by: this.me().display_name, note });
    h.stage = stage;
  }
  private impItems(input: ImportInput): ImpItemRec[] {
    if (!input.items.length) throw new AppError("validacion", "Agrega al menos un producto a la importación.");
    return input.items.map((it, i) => {
      if (!it.description.trim()) throw new AppError("validacion", `Línea ${i + 1}: escribe la descripción del producto.`);
      if (!(it.qty_milli > 0)) throw new AppError("validacion", `Línea ${i + 1}: la cantidad debe ser mayor que cero.`);
      if (it.unit_price_minor < 0) throw new AppError("validacion", `Línea ${i + 1}: el precio no es válido.`);
      if (it.duty_ppm != null && (it.duty_ppm < 0 || it.duty_ppm > 1_000_000)) throw new AppError("validacion", `Línea ${i + 1}: el arancel debe estar entre 0 % y 100 %.`);
      const p = it.product_uid ? this.products.find((x) => x.uid === it.product_uid) : null;
      return { id: ++this.impItemSeq, product_uid: p?.uid ?? null, sku: p?.sku ?? null, description: it.description.trim(), qty_milli: it.qty_milli, received_milli: 0, unit_price_minor: it.unit_price_minor, weight_g: it.weight_g, volume_cm3: it.volume_cm3, duty_ppm: it.duty_ppm, hs_code: it.hs_code?.trim() || null, landed_unit_cost_e4: null, estimated_unit_cost_e4: null };
    });
  }
  private impHeader(input: ImportInput) {
    if (input.incoterm && !(INCOTERMS as IncotermDef[]).some((x) => x.code === input.incoterm)) throw new AppError("validacion", `El Incoterm ${input.incoterm} no está en la guía.`);
    if (input.rate_e6 != null && input.rate_e6 <= 0) throw new AppError("validacion", "El tipo de cambio no es válido.");
    if (input.supplier_uid) this.findSupplier(input.supplier_uid);
    const t = (v: string | null) => v?.trim() || null;
    return {
      supplier_uid: input.supplier_uid || null, incoterm: input.incoterm || null, incoterm_version: input.incoterm ? "2020" : null,
      transport_mode: input.transport_mode || null, origin_country: t(input.origin_country), origin_port: t(input.origin_port),
      destination_port: t(input.destination_port), currency_code: input.currency_code, rate_e6: input.rate_e6,
      purchase_date: input.purchase_date || null, production_eta: input.production_eta || null, shipment_date: input.shipment_date || null,
      arrival_date: input.arrival_date || null, allocation_basis: input.allocation_basis, vat_ppm: input.vat_ppm,
      vat_recoverable: input.vat_recoverable, notional_insurance_ppm: input.notional_insurance_ppm ?? null, transport_freight_minor: input.transport_freight_minor ?? null, notes: t(input.notes),
    };
  }
  private impSetEta(h: ImpRec, eta: string, reason: string | null): boolean {
    if (h.eta === eta) return false;
    h.etas.push({ old_eta: h.eta, new_eta: eta, reason, changed_at: now(), changed_by: this.me().display_name });
    h.eta = eta;
    return true;
  }

  async incoterms(): Promise<IncotermDef[]> { this.require("comex.ver"); return wait(INCOTERMS as IncotermDef[]); }
  async listImports(view: ImportView, query: string): Promise<ImportSummary[]> {
    this.require("comex.ver");
    const q = norm(query.trim());
    const rows = this.imps.filter((h) => {
      const okView = view === "en_curso" ? !["cotizacion", "cerrada", "anulada"].includes(h.stage) : view === "cotizaciones" ? h.stage === "cotizacion" : view === "cerradas" ? h.stage === "cerrada" : view === "anuladas" ? h.stage === "anulada" : true;
      return okView && (!q || norm(`${h.number} ${h.supplier_uid ? this.supplierName(h.supplier_uid) : ""} ${h.notes ?? ""} ${h.items.map((i) => i.description).join(" ")}`).includes(q));
    }).map((h): ImportSummary => {
      const first = h.etas[0];
      const base = first ? first.old_eta ?? first.new_eta : null;
      return {
        uid: h.uid, number: h.number, supplier_name: h.supplier_uid ? this.supplierName(h.supplier_uid) : null, stage: h.stage, incoterm: h.incoterm,
        transport_mode: h.transport_mode, currency_code: h.currency_code, fob_minor: h.fob_minor ?? this.impCalc(h).fob_minor, eta: h.eta,
        eta_changes: h.etas.filter((e) => e.old_eta).length, eta_shift_days: base && h.eta ? daysBetween(base, h.eta) : 0,
        landed_total_clp: h.landed_total_clp, estimated_landed_clp: h.estimated_landed_clp, items: h.items.length, created_at: h.created_at,
      };
    });
    const closed = (s: ImportStage) => (s === "cerrada" || s === "anulada" ? 1 : 0);
    return wait(rows.sort((a, b) => closed(a.stage) - closed(b.stage) || (a.eta ?? "9999").localeCompare(b.eta ?? "9999") || b.number.localeCompare(a.number)));
  }
  async import(u: string): Promise<ImportDetail> { this.require("comex.ver"); return wait(this.impDetail(this.findImp(u))); }
  async saveImport(input: ImportInput, u?: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const head = this.impHeader(input);
    const items = this.impItems(input);
    if (u) {
      const h = this.findImp(u);
      if (!this.impDetail(h).editable) throw new AppError("estado", "Esta importación ya tiene mercadería recibida o está cerrada: solo puedes cambiar costos.");
      for (const it of items) { const prev = h.items.find((o) => o.product_uid && o.product_uid === it.product_uid); if (prev) it.estimated_unit_cost_e4 = prev.estimated_unit_cost_e4; }
      Object.assign(h, head, { items });
      if (input.eta) this.impSetEta(h, input.eta, null);
      this.impLog(h, "Datos de la importación actualizados");
      return wait(this.impDetail(h));
    }
    const h: ImpRec = {
      uid: uid("imp"), number: this.next("IMP"), ...head, stage: "cotizacion", eta: input.eta || null, reception_date: null, fob_minor: null,
      landed_total_clp: null, estimated_landed_clp: null, estimated_at: null, void_reason: null, created_at: now(), items, costs: [], stages: [], etas: [], receipts: [], timeline: [],
    };
    this.imps.push(h);
    this.impLog(h, `${h.number} creada como cotización`, "importacion.crear");
    return wait(this.impDetail(h));
  }
  async setImportStage(u: string, stage: ImportStage, note?: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    if (stage === "recibida") throw new AppError("estado", "Para pasar a Recibida, registra la recepción de la mercadería.");
    if (stage === "cerrada") throw new AppError("estado", "Usa “Cerrar importación” para fijar el costo final.");
    if (stage === "anulada") throw new AppError("estado", "Usa “Anular” e indica el motivo.");
    if (["recibida", "cerrada", "anulada"].includes(h.stage)) throw new AppError("estado", "La importación ya no cambia de etapa.");
    if (h.items.some((i) => i.received_milli > 0)) throw new AppError("estado", "Ya se recibió mercadería: completa la recepción.");
    if (h.stage === stage) return wait(this.impDetail(h));
    const leaving = h.stage === "cotizacion";
    if (leaving && !h.rate_e6 && h.currency_code !== "CLP") throw new AppError("validacion", "Indica el tipo de cambio antes de confirmar la importación.");
    const calc = this.impCalc(h);
    this.impStage(h, stage, note?.trim() || null);
    if (stage === "ordenada") h.purchase_date ??= this.today;
    if (stage === "embarcada" || stage === "en_transito") h.shipment_date ??= this.today;
    if (["arribada", "internacion", "transporte_local"].includes(stage)) h.arrival_date ??= this.today;
    let text = `Etapa: ${STAGE_LABEL[stage]}${note?.trim() ? ` · ${note.trim()}` : ""}`;
    if (leaving && h.estimated_landed_clp === null) {
      h.estimated_landed_clp = calc.landed_clp; h.estimated_at = now();
      h.items.forEach((it, i) => { it.estimated_unit_cost_e4 = calc.items[i]!.unit_cost_e4; });
      text += " · se guardó el costo estimado para compararlo al cerrar";
    }
    this.impLog(h, text, "importacion.etapa");
    return wait(this.impDetail(h));
  }
  async changeImportEta(u: string, eta: string, reason?: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    if (["recibida", "cerrada", "anulada"].includes(h.stage)) throw new AppError("estado", "La mercadería ya llegó: la ETA no cambia.");
    if (h.eta && !reason?.trim()) throw new AppError("validacion", "Indica por qué cambió la fecha de llegada (queda en el historial).");
    const old = h.eta;
    if (this.impSetEta(h, eta, reason?.trim() || null)) this.impLog(h, old ? `ETA cambió de ${old} a ${eta}: ${reason!.trim()}` : `ETA: ${eta}`, "importacion.eta");
    return wait(this.impDetail(h));
  }
  private impCostRec(h: ImpRec, input: ImportCostInput, id: number): ImpCostRec {
    if (!(input.amount_minor > 0)) throw new AppError("monto", "El monto debe ser mayor que cero.");
    if (input.currency_code !== "CLP" && input.currency_code !== h.currency_code && !input.rate_e6) throw new AppError("validacion", `Indica el tipo de cambio de ${input.currency_code} para este costo.`);
    if (input.supplier_uid) this.findSupplier(input.supplier_uid);
    return {
      id, kind: input.kind, description: input.description?.trim() || null, supplier_uid: input.supplier_uid || null, currency_code: input.currency_code,
      currency_decimals: this.impDecimals(input.currency_code), amount_minor: input.amount_minor, rate_e6: input.rate_e6, is_estimate: input.is_estimate,
      recoverable_tax: input.recoverable_tax, allocation_basis: input.allocation_basis, status: "vigente", document_ref: input.document_ref?.trim() || null,
      cost_date: input.cost_date || null, created_at: now(), payable: null, payments: [],
    };
  }
  async addImportCost(u: string, input: ImportCostInput): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    if (h.stage === "cerrada" || h.stage === "anulada") throw new AppError("estado", "La importación está cerrada.");
    const c = this.impCostRec(h, input, ++this.impItemSeq);
    const payment = input.is_estimate ? "no_registrar" : input.payment ?? "no_registrar";
    if (payment !== "no_registrar") this.require("dinero.registrar");
    const clp = this.impCostClp(c, h);
    let text = `${input.is_estimate ? "Costo estimado" : "Costo real"} ${COST_LABEL[c.kind].toLowerCase()}: ${c.description ?? COST_LABEL[c.kind]}`;
    if (payment !== "no_registrar") {
      if (clp <= 0) throw new AppError("validacion", "Falta el tipo de cambio para llevar este costo a Dinero.");
      const date = c.cost_date ?? this.today;
      c.payable = { due: input.due_date || date, amount: clp, status: "abierta" };
      if (payment === "pagado") {
        if (!input.paid_method) throw new AppError("validacion", "Indica el medio de pago.");
        const acc = this.accountFor(input.paid_account_uid, input.paid_method);
        const pnum = this.next("EGR");
        this.payAcc[pnum] = acc;
        c.payments.push({ number: pnum, date, amount_minor: clp, method: input.paid_method, status: "vigente" });
        c.payable.status = "pagada";
        text += ` · pagado (${input.paid_method}) · ${pnum}`;
      } else text += ` · queda en Dinero que debes (vence ${c.payable.due})`;
    }
    h.costs.push(c);
    this.impLog(h, text, "importacion.costo");
    return wait(this.impDetail(h));
  }
  async updateImportCost(u: string, costId: number, input: ImportCostInput): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    const i = h.costs.findIndex((c) => c.id === costId);
    const cur = h.costs[i];
    if (!cur) throw new AppError("no_encontrado", "No encontramos ese costo.");
    if (cur.status !== "vigente" || cur.payable) throw new AppError("estado", "Este costo ya está en Dinero: anúlalo y regístralo de nuevo.");
    h.costs[i] = { ...this.impCostRec(h, input, costId), created_at: cur.created_at };
    this.impLog(h, `${COST_LABEL[input.kind]} actualizado${cur.is_estimate && !input.is_estimate ? ": ahora es el monto real" : ""}`, "importacion.costo");
    return wait(this.impDetail(h));
  }
  async removeImportCost(u: string, costId: number, reason?: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    const cur = h.costs.find((c) => c.id === costId && c.status === "vigente");
    if (!cur) throw new AppError("no_encontrado", "No encontramos ese costo.");
    if (cur.is_estimate) { h.costs = h.costs.filter((c) => c !== cur); this.impLog(h, `Estimado quitado: ${COST_LABEL[cur.kind]}`, "importacion.costo"); }
    else {
      if (!reason?.trim()) throw new AppError("motivo", "Escribe el motivo: los costos reales se anulan, no se borran.");
      cur.status = "anulado";
      const paid = cur.payments.some((p) => p.status === "vigente");
      cur.payments.forEach((p) => { p.status = "anulado"; });
      if (cur.payable) cur.payable.status = "anulada";
      this.impLog(h, `Costo anulado: ${COST_LABEL[cur.kind]} · ${reason.trim()}${paid ? " · sus pagos se anularon y el dinero vuelve a la cuenta" : ""}`, "importacion.costo");
    }
    return wait(this.impDetail(h));
  }
  async payImportCost(u: string, costId: number, amount: number, method: string, date: string, accountUid?: string): Promise<ImportDetail> {
    this.require("dinero.registrar");
    const h = this.findImp(u);
    const c = h.costs.find((x) => x.id === costId && x.status === "vigente");
    if (!c?.payable || c.payable.status !== "abierta") throw new AppError("estado", "Este costo no tiene saldo por pagar.");
    const due = c.payable.amount - this.paidOf(c.payments.filter((p) => p.status === "vigente"));
    if (amount <= 0 || amount > due) throw new AppError("monto", "El monto debe ser mayor que cero y no superar el saldo.");
    const acc = this.accountFor(accountUid, method);
    const pnum = this.next("EGR");
    this.payAcc[pnum] = acc;
    c.payments.push({ number: pnum, date, amount_minor: amount, method, status: "vigente" });
    if (amount === due) c.payable.status = "pagada";
    this.impLog(h, `${amount === due ? "Pago final" : "Abono"} de ${COST_LABEL[c.kind].toLowerCase()} (${method}) · ${pnum}`, "importacion.pagar");
    return wait(this.impDetail(h));
  }
  async receiveImport(u: string, lines: ImportReceiveLine[], date: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    const d = this.impDetail(h);
    if (!d.receivable) throw new AppError("estado", h.stage === "cotizacion" ? "Confirma la importación (pásala a Ordenada) antes de recibir." : "No hay mercadería pendiente de recibir.");
    if (!h.supplier_uid) throw new AppError("validacion", "Indica el proveedor de la importación antes de recibir.");
    const plan: [ImpItemRec, number, number][] = [];
    h.items.forEach((it, i) => {
      if (!it.product_uid) return;
      const pending = it.qty_milli - it.received_milli;
      const l = lines.length ? lines.find((x) => x.item_id === it.id) : { item_id: it.id, qty_milli: pending };
      if (!l) return;
      if (l.qty_milli < 0 || l.qty_milli > pending) throw new AppError("validacion", `${it.description}: puedes recibir hasta lo pendiente.`);
      if (l.qty_milli > 0) plan.push([it, l.qty_milli, d.calc.items[i]!.unit_cost_e4]);
    });
    if (!plan.length) throw new AppError("validacion", "Indica qué cantidades llegaron.");
    const rnum = this.next("REC");
    for (const [it, qty, cost] of plan) { it.received_milli += qty; this.stockInE4(it.product_uid, qty, cost, rnum, "IMP", h.uid, date); }
    h.receipts.push({ number: rnum, date });
    h.fob_minor = d.calc.fob_minor; h.landed_total_clp = d.calc.landed_clp;
    h.items.forEach((it, i) => { it.landed_unit_cost_e4 = d.calc.items[i]!.unit_cost_e4; });
    const complete = h.items.filter((i) => i.product_uid).every((i) => i.received_milli >= i.qty_milli);
    if (complete) { this.impStage(h, "recibida", rnum); h.reception_date = date; }
    this.impLog(h, `${complete ? "Mercadería recibida completa" : "Recepción parcial"} (${rnum}): stock y costo promedio actualizados al costo puesto en bodega${d.has_estimates ? " · incluye costos estimados" : ""}`, "importacion.recibir");
    return wait(this.impDetail(h));
  }
  async closeImport(u: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    const d = this.impDetail(h);
    if (h.stage !== "recibida") throw new AppError("estado", "Solo se cierra una importación recibida completa.");
    if (d.has_estimates) throw new AppError("estado", "Quedan costos estimados: reemplázalos por los montos reales (o quítalos) antes de cerrar.");
    h.landed_total_clp = d.calc.landed_clp;
    h.items.forEach((it, i) => { it.landed_unit_cost_e4 = d.calc.items[i]!.unit_cost_e4; });
    this.impStage(h, "cerrada");
    const diff = h.estimated_landed_clp === null ? null : d.calc.landed_clp - h.estimated_landed_clp;
    const fmt = (n: number) => new Intl.NumberFormat("es-CL").format(n);
    this.impLog(h, `Cerrada: costo final $${fmt(d.calc.landed_clp)}${diff === null ? "" : ` · estimado $${fmt(h.estimated_landed_clp!)} · diferencia ${diff < 0 ? "−" : "+"}$${fmt(Math.abs(diff))}`}`, "importacion.cerrar");
    return wait(this.impDetail(h));
  }
  async voidImport(u: string, reason: string): Promise<ImportDetail> {
    this.require("comex.editar");
    const h = this.findImp(u);
    if (!reason.trim()) throw new AppError("motivo", "Escribe el motivo de la anulación.");
    if (h.stage === "anulada") throw new AppError("estado", "La importación ya está anulada.");
    if (h.items.some((i) => i.received_milli > 0)) throw new AppError("estado", "Ya se recibió mercadería: no se puede anular (corrige con un ajuste de inventario).");
    let paid = false;
    for (const c of h.costs.filter((x) => x.status === "vigente" && !x.is_estimate)) {
      c.status = "anulado"; if (c.payable) c.payable.status = "anulada";
      c.payments.forEach((p) => { if (p.status === "vigente") paid = true; p.status = "anulado"; });
    }
    h.void_reason = reason.trim();
    this.impStage(h, "anulada", reason.trim());
    this.impLog(h, `Anulada: ${reason.trim()}${paid ? " · los pagos de sus costos se anularon" : ""}`, "importacion.anular");
    return wait(this.impDetail(h));
  }

  private seedComex(): void {
    const t = this.today;
    const duty = reglas.values.find((v) => v.code === "ARANCEL_GENERAL_PPM")?.value ?? null;
    const sup: Supplier = { id: this.suppliers.length + 1, uid: "sup-ningbo", rut: null, name: "Ningbo Power Tools Co., Ltd. (ficticio)", email: "sales@ejemplo.cn", phone: null, payment_terms_days: 0, created_at: `${addDays(t, -120)}T12:00:00Z` };
    const fwd: Supplier = { id: this.suppliers.length + 2, uid: "sup-fwd", rut: "77.111.222-3", name: "Transportes y Aduanas Ejemplo Ltda.", email: null, phone: null, payment_terms_days: 30, created_at: `${addDays(t, -120)}T12:00:00Z` };
    this.suppliers.push(sup, fwd);
    const p = (sku: string) => this.products.find((x) => x.sku === sku)!;
    const item = (sku: string, qty: number, priceCents: number, w: number): ImpItemRec => {
      const x = p(sku);
      return { id: ++this.impItemSeq, product_uid: x.uid, sku: x.sku, description: x.name, qty_milli: qty * 1000, received_milli: 0, unit_price_minor: priceCents, weight_g: w, volume_cm3: null, duty_ppm: duty, hs_code: null, landed_unit_cost_e4: null, estimated_unit_cost_e4: null };
    };
    const cost = (kind: CostKind, amount: number, currency: string, estimate: boolean, extra: Partial<ImpCostRec> = {}): ImpCostRec => ({
      id: ++this.impItemSeq, kind, description: null, supplier_uid: null, currency_code: currency, currency_decimals: this.impDecimals(currency), amount_minor: amount,
      rate_e6: null, is_estimate: estimate, recoverable_tax: false, allocation_basis: null, status: "vigente", document_ref: null, cost_date: null,
      created_at: now(), payable: null, payments: [], ...extra,
    });
    const base = (n: string, stage: ImportStage, extra: Partial<ImpRec>): ImpRec => ({
      uid: `imp-${n}`, number: this.next("IMP"), supplier_uid: sup.uid, incoterm: "FOB", incoterm_version: "2020", transport_mode: "maritimo", origin_country: "China",
      origin_port: "Ningbo", destination_port: "San Antonio", currency_code: "USD", rate_e6: 945_000_000, stage, purchase_date: null, production_eta: null,
      shipment_date: null, eta: null, arrival_date: null, reception_date: null, allocation_basis: "valor", vat_ppm: TAX_PPM, vat_recoverable: true, notional_insurance_ppm: null, transport_freight_minor: null, fob_minor: null,
      landed_total_clp: null, estimated_landed_clp: null, estimated_at: null, notes: null, void_reason: null, created_at: now(), items: [], costs: [], stages: [], etas: [],
      receipts: [], timeline: [], ...extra,
    });
    const at = (d: number) => `${addDays(t, d)}T15:00:00Z`;
    const step = (h: ImpRec, to: ImportStage, d: number, note: string | null = null) => { h.stages.push({ from_stage: h.stage, to_stage: to, changed_at: at(d), changed_by: "Dueño", note }); h.stage = to; h.timeline.push({ at: at(d), text: `Etapa: ${STAGE_LABEL[to]}${note ? ` · ${note}` : ""}` }); };

    // 1) Cerrada hace un mes: costos reales, estimado vs. real.
    const c1 = base("c1", "cotizacion", { rate_e6: 938_500_000, purchase_date: addDays(t, -95), shipment_date: addDays(t, -80), arrival_date: addDays(t, -42), reception_date: addDays(t, -38) });
    c1.items = [item("CAB-25", 500, 30, 30), item("AMP-LED", 100, 70, 50)];
    c1.timeline.push({ at: at(-100), text: `${c1.number} creada como cotización` });
    c1.costs = [cost("flete", 16_000, "USD", true), cost("seguro", 4_000, "CLP", true), cost("agente_aduana", 85_000, "CLP", true), cost("transporte_interno", 30_000, "CLP", true)];
    c1.eta = addDays(t, -45);
    let calc = this.impCalc(c1);
    c1.estimated_landed_clp = calc.landed_clp; c1.estimated_at = at(-96);
    c1.items.forEach((it, i) => { it.estimated_unit_cost_e4 = calc.items[i]!.unit_cost_e4; });
    step(c1, "ordenada", -96, "Pedido confirmado · se guardó el costo estimado"); step(c1, "embarcada", -80); step(c1, "arribada", -42);
    c1.etas.push({ old_eta: addDays(t, -45), new_eta: addDays(t, -42), reason: "Congestión en puerto de destino", changed_at: at(-50), changed_by: "Dueño" });
    c1.eta = addDays(t, -42);
    const real = (k: CostKind, amount: number, currency: string, d: number, ref: string | null, supplier: string | null) => {
      const x = cost(k, amount, currency, false, { supplier_uid: supplier, document_ref: ref, cost_date: addDays(t, d) });
      const clp = this.impCostClp(x, c1);
      const pnum = this.next("EGR");
      x.payable = { due: addDays(t, d), amount: clp, status: "pagada" };
      x.payments = [{ number: pnum, date: addDays(t, d + 2), amount_minor: clp, method: "Transferencia", status: "vigente" }];
      this.payAcc[pnum] = "cta-banco";
      return x;
    };
    c1.costs = [
      real("flete", 17_250, "USD", -82, "BL-88213", fwd.uid), real("seguro", 4_100, "CLP", -82, null, fwd.uid),
      real("derechos", 23_480, "CLP", -41, "DIN 51234", null), real("iva_importacion", 78_350, "CLP", -41, "DIN 51234", null),
      real("agente_aduana", 92_000, "CLP", -40, "F-4410", fwd.uid), real("transporte_interno", 28_500, "CLP", -39, null, fwd.uid),
    ];
    c1.costs.find((c) => c.kind === "iva_importacion")!.recoverable_tax = true;
    calc = this.impCalc(c1);
    const rnum = this.next("REC");
    c1.items.forEach((it, i) => {
      it.received_milli = it.qty_milli; it.landed_unit_cost_e4 = calc.items[i]!.unit_cost_e4;
      // El stock recibido ya está en el stock actual de la demostración: se descuenta del inicial.
      const init = this.moves.find((m) => m.product_uid === it.product_uid && m.kind === "inicial");
      if (init) init.qty -= it.qty_milli;
      this.moves.push({ id: this.moves.length + 1, date: addDays(t, -38), product_uid: it.product_uid!, wh: "wh-principal", kind: "entrada", document: rnum, source_type: "IMP", source_uid: c1.uid, qty: it.qty_milli, cost_e4: calc.items[i]!.unit_cost_e4, reason: null });
    });
    this.moves.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    c1.receipts = [{ number: rnum, date: addDays(t, -38) }];
    c1.fob_minor = calc.fob_minor; c1.landed_total_clp = calc.landed_clp;
    step(c1, "recibida", -38, rnum); step(c1, "cerrada", -30);
    const fmt = (n: number) => new Intl.NumberFormat("es-CL").format(n);
    const diff = calc.landed_clp - c1.estimated_landed_clp;
    c1.timeline.push({ at: at(-30), text: `Cerrada: costo final $${fmt(calc.landed_clp)} · estimado $${fmt(c1.estimated_landed_clp)} · diferencia ${diff < 0 ? "−" : "+"}$${fmt(Math.abs(diff))}` });

    // 2) En tránsito: la ETA cambió dos veces; flete real por pagar y el resto estimado.
    const c2 = base("c2", "cotizacion", { rate_e6: 951_200_000, purchase_date: addDays(t, -40), shipment_date: addDays(t, -12), notes: "Reposición de temporada alta" });
    c2.items = [item("TAL-18V", 60, 2_150, 2_300), item("ATO-SET", 150, 310, 650), item("ESC-5", 12, 3_600, 9_500)];
    c2.timeline.push({ at: at(-45), text: `${c2.number} creada como cotización` });
    c2.costs = [cost("flete", 85_000, "USD", true), cost("seguro", 24_000, "CLP", true), cost("agente_aduana", 175_000, "CLP", true), cost("gastos_portuarios", 140_000, "CLP", true), cost("transporte_interno", 110_000, "CLP", true)];
    c2.eta = addDays(t, 9);
    calc = this.impCalc(c2);
    c2.estimated_landed_clp = calc.landed_clp; c2.estimated_at = at(-40);
    c2.items.forEach((it, i) => { it.estimated_unit_cost_e4 = calc.items[i]!.unit_cost_e4; });
    step(c2, "ordenada", -40, "Pedido confirmado · se guardó el costo estimado"); step(c2, "pagada", -38, "Pago 100 % por transferencia"); step(c2, "produccion", -36); step(c2, "embarcada", -12); step(c2, "en_transito", -11);
    c2.etas.push({ old_eta: addDays(t, 9), new_eta: addDays(t, 14), reason: "Naviera omitió escala (blank sailing)", changed_at: at(-20), changed_by: "Dueño" });
    c2.etas.push({ old_eta: addDays(t, 14), new_eta: addDays(t, 18), reason: "Transbordo en Callao", changed_at: at(-6), changed_by: "Dueño" });
    c2.eta = addDays(t, 18);
    c2.timeline.push({ at: at(-20), text: `ETA cambió de ${addDays(t, 9)} a ${addDays(t, 14)}: Naviera omitió escala (blank sailing)` }, { at: at(-6), text: `ETA cambió de ${addDays(t, 14)} a ${addDays(t, 18)}: Transbordo en Callao` });
    const flete = c2.costs[0]!;
    Object.assign(flete, { is_estimate: false, amount_minor: 92_000, supplier_uid: fwd.uid, document_ref: "BL-90551", cost_date: addDays(t, -12) });
    flete.payable = { due: addDays(t, 18), amount: this.impCostClp(flete, c2), status: "abierta" };
    c2.timeline.push({ at: at(-12), text: "Costo real flete internacional · queda en Dinero que debes" });

    // 3) Cotización aérea en evaluación.
    const c3 = base("c3", "cotizacion", { incoterm: "FCA", transport_mode: "aereo", origin_port: "Shenzhen", destination_port: "Santiago (SCL)", rate_e6: 951_200_000, allocation_basis: "peso", notes: "Comparar contra envío marítimo" });
    c3.items = [item("FOC-LED", 80, 1_150, 1_400), item("AMP-LED", 400, 95, 60)];
    c3.costs = [cost("flete", 98_000, "USD", true), cost("agente_aduana", 120_000, "CLP", true), cost("transporte_interno", 45_000, "CLP", true)];
    c3.timeline.push({ at: at(-3), text: `${c3.number} creada como cotización` });
    this.imps.push(c1, c2, c3);
  }

  /* ───────────── Dinero ───────────── */

  private accountFor(accountUid: string | null | undefined, method: string): string {
    if (accountUid) {
      const a = this.accs.find((x) => x.uid === accountUid);
      if (!a || a.archived) throw new AppError("cuenta", "Elige una cuenta activa.");
      return a.uid;
    }
    const active = this.accs.filter((a) => !a.archived);
    const order: AccountKind[] = methodCode(method) === "efectivo" ? ["caja", "banco", "billetera"] : ["banco", "billetera", "caja"];
    for (const k of order) { const a = active.find((x) => x.kind === k); if (a) return a.uid; }
    const caja: AccRec = { uid: uid("cta"), kind: "caja", name: "Caja", bank_name: null, account_label: null, opening_minor: 0, opening_date: null, archived: false };
    this.accs.push(caja);
    return caja.uid;
  }
  private accName(u: string): string { return this.accs.find((a) => a.uid === u)?.name ?? "Cuenta"; }
  /** Libro de dinero: cada cobro, pago y traspaso con su cuenta. */
  private cashMoves(): (LedgerRow & { acc: string; seq: number })[] {
    const out: (LedgerRow & { acc: string; seq: number })[] = [];
    let seq = 0;
    const acc = (number: string, method: string) => this.payAcc[number] ?? this.accountFor(null, method);
    for (const s of this.sales) for (const p of s.payments) out.push({ acc: acc(p.number, p.method), seq: ++seq, date: p.date, kind: "cobro", document: p.number, detail: `Cobro ${s.number} · ${this.customerName(s.customer_uid)}`, amount_minor: p.amount_minor, link: `/ventas/${s.uid}`, status: s.commercial_state === "anulada" ? "anulado" : "vigente" });
    // El dinero de una venta anulada que sí llegó sigue en su cuenta; lo devuelto sale con su egreso.
    for (const b of this.balanceList) {
      const back = b.moves.filter((m) => m.kind === "devuelto");
      const here = b.left_minor + back.reduce((a, m) => a + m.amount_minor, 0);
      if (here > 0) out.push({ acc: b.account_uid, seq: ++seq, date: b.payment_date, kind: "cobro", document: b.payment_number, detail: `${b.intent === "devolver" ? "Por devolver" : "A favor del cliente"} · ${b.sale_number} · ${b.customer_name}`, amount_minor: here, link: `/ventas/${b.sale_uid}`, status: "vigente" });
      for (const m of back) out.push({ acc: acc(m.refund_number!, "Transferencia"), seq: ++seq, date: m.date, kind: "pago", document: m.refund_number!, detail: `Devolución ${b.sale_number} · ${b.customer_name}`, amount_minor: -m.amount_minor, link: `/ventas/${b.sale_uid}`, status: "vigente" });
    }
    for (const c of this.purchases) for (const p of c.payments) out.push({ acc: acc(p.number, p.method), seq: ++seq, date: p.date, kind: "pago", document: p.number, detail: `Pago ${c.doc_kind && c.doc_number ? `${c.doc_kind} ${c.doc_number}` : c.number} · ${this.supplierName(c.supplier_uid)}`, amount_minor: -p.amount_minor, link: `/compras/doc/${c.uid}`, status: "vigente" });
    for (const g of this.gastos) for (const p of g.payments) out.push({ acc: acc(p.number, p.method), seq: ++seq, date: p.date, kind: "pago", document: p.number, detail: `Gasto ${g.number} · ${g.description}`, amount_minor: -p.amount_minor, link: `/dinero/gasto/${g.uid}`, status: g.status === "anulado" ? "anulado" : "vigente" });
    for (const h of this.imps) for (const c of h.costs) for (const p of c.payments) out.push({ acc: acc(p.number, p.method), seq: ++seq, date: p.date, kind: "pago", document: p.number, detail: `Importación ${h.number} · ${c.description ?? COST_LABEL[c.kind]}`, amount_minor: -p.amount_minor, link: `/comex/importacion/${h.uid}`, status: p.status });
    for (const t of this.transfers) {
      const n = t.notes ? ` · ${t.notes}` : "";
      out.push({ acc: t.to, seq: ++seq, date: t.date, kind: "traspaso_entrada", document: "Traspaso", detail: `Desde ${this.accName(t.from)}${n}`, amount_minor: t.amount, link: null, status: "vigente" });
      out.push({ acc: t.from, seq: ++seq, date: t.date, kind: "traspaso_salida", document: "Traspaso", detail: `A ${this.accName(t.to)}${n}`, amount_minor: -t.amount, link: null, status: "vigente" });
    }
    for (const j of this.adjs) out.push({ acc: j.acc, seq: ++seq, date: j.date, kind: "ajuste", document: "Ajuste", detail: `Corrección de saldo · ${j.reason}`, amount_minor: j.amount, link: null, status: "vigente" });
    return out;
  }
  /** La categoría es gasto del negocio (el pago del F29 y el capital de un crédito no lo son). */
  private isCost(categoryId: number): boolean { return (this.cats.find((c) => c.id === categoryId)?.nature ?? "gasto") === "gasto"; }
  private accountRows(): MoneyAccount[] {
    const moves = this.cashMoves();
    return this.accs.map((a) => ({ ...a, balance_minor: a.opening_minor + moves.filter((m) => m.acc === a.uid && m.status === "vigente").reduce((x, m) => x + m.amount_minor, 0) }))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  }
  private seedMoney(): void {
    const t = this.today;
    const start = addDays(t, -150);
    this.accs = [
      { uid: "cta-caja", kind: "caja", name: "Caja del local", bank_name: null, account_label: null, opening_minor: 350_000, opening_date: start, archived: false },
      { uid: "cta-banco", kind: "banco", name: "Cuenta corriente", bank_name: "Banco Ejemplo", account_label: "CC ···· 4821", opening_minor: 2_900_000, opening_date: start, archived: false },
      { uid: "cta-mp", kind: "billetera", name: "Billetera digital", bank_name: null, account_label: null, opening_minor: 0, opening_date: start, archived: false },
    ];
    for (const s of this.sales) for (const p of s.payments) this.payAcc[p.number] = this.accountFor(null, p.method);
    for (const c of this.purchases) for (const p of c.payments) this.payAcc[p.number] = this.accountFor(null, p.method);
    const cat = (n: string) => DEMO_CATEGORIES.find((c) => c.name === n)!.id;
    const monthDay = (offsetMonths: number, day: number) => { const d = new Date(`${t}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() + offsetMonths); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; };
    const begin = monthDay(-1, 1);
    this.recs = [
      { id: 1, direction: "egreso", description: "Arriendo del local", category_id: cat("Arriendo"), category: "Arriendo", amount_minor: 650_000, frequency: "mensual", day_of_period: 5, starts_on: begin, ends_on: null, active: true },
      { id: 2, direction: "egreso", description: "Internet y teléfono", category_id: cat("Internet y telefonía"), category: "Internet y telefonía", amount_minor: 39_990, frequency: "mensual", day_of_period: 12, starts_on: begin, ends_on: null, active: true },
      { id: 3, direction: "egreso", description: "Sueldos", category_id: cat("Remuneraciones"), category: "Remuneraciones", amount_minor: 950_000, frequency: "mensual", day_of_period: 30, starts_on: begin, ends_on: null, active: true },
      { id: 4, direction: "ingreso", description: "Mantención mensual · Constructora (contrato)", category_id: null, category: null, amount_minor: 180_000, frequency: "mensual", day_of_period: 15, starts_on: begin, ends_on: null, active: true },
    ];
    // Gastos de los dos meses anteriores y del actual (los recurrentes ya pagados no se repiten en el calendario).
    const add = (date: string, category: string, description: string, total: number, paid: string | null, due = date, recurring_id: number | null = null, supplier_uid: string | null = null, qty: number | null = null, unit: number | null = null) => {
      if (date > t) return;
      const ppm = this.taxPpm();
      const affected = !["Arriendo", "Remuneraciones", "Impuestos y contribuciones", "Honorarios"].includes(category);
      const net = affected && ppm ? Math.round((total * 1_000_000) / (1_000_000 + ppm)) : total;
      const g: GasRec = { uid: uid("gas"), number: this.next("GAS"), category_id: cat(category), supplier_uid, date, due_date: due, description, net, tax: total - net, total, status: "registrado", payments: [], void_reason: null, notes: null, recurring_id, timeline: [{ at: `${date}T15:00:00Z`, text: `Registrado · ${category} · ${description}` }], qty, unit };
      if (paid) {
        const pnum = this.next("EGR");
        g.payments.push({ number: pnum, date, amount_minor: total, method: paid });
        this.payAcc[pnum] = this.accountFor(null, paid);
        g.timeline.push({ at: `${date}T15:00:00Z`, text: `Pagado (${paid}) · ${pnum}` });
      } else g.timeline.push({ at: `${date}T15:00:00Z`, text: `Queda en Dinero que debes (vence ${due})` });
      this.gastos.push(g);
    };
    for (const m of [-1, 0]) {
      add(monthDay(m, 5), "Arriendo", "Arriendo del local", 650_000, "Transferencia", monthDay(m, 5), 1);
      add(monthDay(m, 12), "Internet y telefonía", "Internet y teléfono", 39_990, "Transferencia", monthDay(m, 12), 2);
      if (m < 0) add(monthDay(m, 28), "Remuneraciones", "Sueldos", 950_000, "Transferencia", monthDay(m, 28), 3);
      add(monthDay(m, 8), "Transporte", "Fletes a clientes", 38_400 + (m + 1) * 2_150, "Efectivo");
      const litros = 38_000 + (m + 1) * 2_500;
      add(monthDay(m, 3), "Combustible", "Bencina 93 camioneta", Math.round((litros * 1_289) / 1000), "Tarjeta de débito", undefined, null, null, litros, 1_289);
      add(monthDay(m, 17), "Combustible", "Bencina 93 camioneta", Math.round((32_000 * 1_295) / 1000), "Tarjeta de débito", undefined, null, null, 32_000, 1_295);
      add(monthDay(m, 14), "Alimentación y comidas", "Almuerzos en terreno", 4 * 7_490, "Efectivo", undefined, null, null, 4_000, 7_490);
      add(monthDay(m, 21), "Publicidad y marketing", "Avisos en redes sociales", 45_000, "Tarjeta de crédito");
      if (m < 0) add(monthDay(m, 25), "Electricidad", "Cuenta de luz", 78_900, "Transferencia");
    }
    add(monthDay(-1, 10), "Viajes y pasajes", "Pasajes a Santiago (feria del rubro)", 2 * 54_900, "Tarjeta de crédito", undefined, null, null, 2_000, 54_900);
    add(monthDay(-1, 11), "Alojamiento", "Hotel feria del rubro", 2 * 48_000, "Tarjeta de crédito", undefined, null, null, 2_000, 48_000);
    add(monthDay(-1, 6), "Estudios y capacitación", "Curso de ventas online", 89_000, "Transferencia");
    add(monthDay(-1, 9), "Peajes y estacionamientos", "Peajes ruta 5", 6 * 3_100, "Efectivo", undefined, null, null, 6_000, 3_100);
    add(addDays(t, -4), "Electricidad", "Cuenta de luz", 84_350, null, addDays(t, 8));
    add(addDays(t, -20), "Contabilidad y asesorías", "Contador (honorarios del mes)", 180_000, null, addDays(t, -3));
    this.transfers = [{ uid: uid("trs"), from: "cta-caja", to: "cta-banco", date: addDays(t, -14), amount: 400_000, notes: "Depósito de efectivo" }];
  }
  private findGasto(u: string): GasRec {
    const g = this.gastos.find((x) => x.uid === u);
    if (!g) throw new AppError("no_encontrado", "No encontramos ese gasto.");
    return g;
  }
  private gastoSummary(g: GasRec): ExpenseSummary {
    const paid = this.paidOf(g.payments);
    return {
      uid: g.uid, number: g.number, date: g.date, due_date: g.due_date, category_id: g.category_id, category: this.cats.find((c) => c.id === g.category_id)?.name ?? "Otros",
      group_name: this.cats.find((c) => c.id === g.category_id)?.group_name ?? "Otros",
      supplier_name: g.supplier_uid ? this.supplierName(g.supplier_uid) : null, description: g.description,
      quantity_milli: g.qty ?? 1000, unit_minor: g.unit ?? g.total, total_minor: g.total, paid_minor: g.status === "anulado" ? 0 : paid,
      status: g.status, payment_state: g.status === "anulado" ? "anulado" : paid >= g.total ? "pagado" : paid > 0 ? "abonado" : "por_pagar",
    };
  }
  private gastoDetail(g: GasRec): ExpenseDetail {
    return { ...this.gastoSummary(g), supplier_uid: g.supplier_uid, net_minor: g.net, tax_minor: g.tax, payments: g.payments, void_reason: g.void_reason, notes: g.notes, timeline: g.timeline };
  }
  private dues(): { rec: DueRow[]; pay: DueRow[] } {
    const rec: DueRow[] = this.sales.filter((s) => s.commercial_state === "efectuada" || s.commercial_state === "cerrada")
      .map((s) => ({ kind: "cobro" as const, due_date: s.due_date ?? s.issue_date, party: this.customerName(s.customer_uid), document: s.number, link: `/ventas/${s.uid}`, amount_minor: s.totals.total_minor, pending_minor: s.totals.total_minor - this.paid(s) }))
      .filter((d) => d.pending_minor > 0);
    const pay: DueRow[] = [
      ...this.purchases.filter((c) => c.status === "registrada").map((c) => ({ kind: "pago" as const, due_date: c.due_date ?? c.issue_date, party: this.supplierName(c.supplier_uid), document: c.doc_kind && c.doc_number ? `${c.doc_kind} ${c.doc_number}` : c.number, link: `/compras/doc/${c.uid}`, amount_minor: c.totals.total_minor, pending_minor: c.totals.total_minor - this.paidOf(c.payments) })),
      ...this.gastos.filter((g) => g.status === "registrado").map((g) => ({ kind: "pago" as const, due_date: g.due_date ?? g.date, party: g.supplier_uid ? this.supplierName(g.supplier_uid) : this.gastoSummary(g).category, document: `${g.number} · ${g.description}`, link: `/dinero/gasto/${g.uid}`, amount_minor: g.total, pending_minor: g.total - this.paidOf(g.payments) })),
      ...this.imps.flatMap((h) => h.costs.filter((c) => c.status === "vigente" && c.payable?.status === "abierta").map((c) => ({
        kind: "pago" as const, due_date: c.payable!.due, party: c.supplier_uid ? this.supplierName(c.supplier_uid) : "Importación",
        document: `${h.number} · ${c.description ?? COST_LABEL[c.kind].toLowerCase()}`, link: `/comex/importacion/${h.uid}`, amount_minor: c.payable!.amount,
        pending_minor: c.payable!.amount - this.paidOf(c.payments.filter((p) => p.status === "vigente")),
      }))),
    ].filter((d) => d.pending_minor > 0);
    const by = (a: DueRow, b: DueRow) => a.due_date.localeCompare(b.due_date);
    return { rec: rec.sort(by), pay: pay.sort(by) };
  }
  private calendarItems(from: string, to: string): CalendarItem[] {
    const t = this.today;
    const { rec, pay } = this.dues();
    const out: CalendarItem[] = [...rec, ...pay].filter((d) => d.due_date <= to)
      .map((d) => ({ date: d.due_date, kind: d.kind, label: d.document, party: d.party, amount_minor: d.pending_minor, link: d.link, overdue: d.due_date < t }));
    for (const r of this.recs.filter((x) => x.active)) {
      for (const d of occurrences(r, from, to)) {
        const half = r.frequency === "semanal" ? 3 : 15;
        if (r.direction === "egreso" && this.gastos.some((g) => g.recurring_id === r.id && g.status === "registrado" && g.date >= addDays(d, -half) && g.date <= addDays(d, half))) continue;
        out.push({ date: d, kind: r.direction === "ingreso" ? "ingreso_recurrente" : "egreso_recurrente", label: r.description, party: r.category ?? "Recurrente", amount_minor: r.amount_minor, link: null, overdue: false });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  async moneyAccounts(): Promise<MoneyAccount[]> { this.require("dinero.ver"); return wait(this.accountRows()); }
  private accountInput(input: AccountInput): Omit<AccRec, "uid" | "archived"> {
    const name = input.name.trim();
    if (!name || name.length > 80) throw new AppError("validacion", "Ponle un nombre a la cuenta (hasta 80 caracteres).");
    if (!["caja", "banco", "billetera"].includes(input.kind)) throw new AppError("validacion", "Elige el tipo de cuenta.");
    const label = input.account_label?.trim() || null;
    if (label && (label.match(/\d/g)?.length ?? 0) > 8) throw new AppError("validacion", "Para la referencia de la cuenta anota solo los últimos 4 dígitos: NÚCLEO no guarda números de cuenta completos.");
    if (!Number.isFinite(input.opening_minor)) throw new AppError("validacion", "Revisa el saldo inicial.");
    const channel = input.channel === "mercadopago" || input.channel === "transbank" ? input.channel : null;
    if (channel && (input.kind === "caja" || input.por_rendir)) throw new AppError("validacion", "Una caja o una cuenta por rendir no recibe cobros de Mercado Pago o Transbank.");
    return { kind: input.kind, name, bank_name: input.bank_name?.trim() || null, account_label: label, opening_minor: Math.round(input.opening_minor), opening_date: input.opening_date || this.today, por_rendir: !!input.por_rendir, channel };
  }
  private rejectChannelTaken(channel: AccRec["channel"], own?: string): void {
    if (channel && this.accs.some((a) => !a.archived && a.channel === channel && a.uid !== own)) throw new AppError("validacion", `Ya hay una cuenta que recibe los cobros de ${channel === "transbank" ? "Transbank (Webpay)" : "Mercado Pago"}.`);
  }
  async createMoneyAccount(input: AccountInput): Promise<MoneyAccount[]> {
    this.require("dinero.registrar");
    const f = this.accountInput(input);
    if (this.accs.some((a) => !a.archived && norm(a.name) === norm(f.name))) throw new AppError("duplicado", "Ya tienes una cuenta con ese nombre.");
    this.rejectChannelTaken(f.channel);
    this.accs.push({ uid: uid("cta"), archived: false, ...f });
    this.log("cuenta.crear", "cuenta", f.name);
    return wait(this.accountRows());
  }
  async updateMoneyAccount(u: string, input: AccountInput): Promise<MoneyAccount[]> {
    this.require("dinero.registrar");
    const a = this.accs.find((x) => x.uid === u);
    if (!a) throw new AppError("no_encontrado", "No encontramos esa cuenta.");
    const f = this.accountInput(input.channel === undefined ? { ...input, channel: a.channel ?? "" } : input);
    this.rejectChannelTaken(f.channel, a.uid);
    Object.assign(a, f);
    this.log("cuenta.editar", "cuenta", a.name);
    return wait(this.accountRows());
  }
  async archiveMoneyAccount(u: string): Promise<MoneyAccount[]> {
    this.require("dinero.registrar");
    const row = this.accountRows().find((x) => x.uid === u);
    if (!row) throw new AppError("no_encontrado", "No encontramos esa cuenta.");
    if (row.balance_minor !== 0) throw new AppError("saldo", "Solo se archivan cuentas con saldo cero: traspasa primero el dinero a otra cuenta.");
    if (this.accs.filter((a) => !a.archived).length <= 1) throw new AppError("ultima", "Necesitas al menos una cuenta activa.");
    this.accs.find((x) => x.uid === u)!.archived = true;
    this.log("cuenta.archivar", "cuenta", row.name);
    return wait(this.accountRows());
  }
  async accountLedger(u: string): Promise<LedgerRow[]> {
    this.require("dinero.ver");
    return wait(this.cashMoves().filter((m) => m.acc === u).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq).slice(0, 500)
      .map(({ acc: _a, seq: _s, ...r }) => r));
  }
  async transferMoney(input: MoneyTransferInput): Promise<MoneyAccount[]> {
    this.require("dinero.registrar");
    if (input.from_uid === input.to_uid) throw new AppError("validacion", "Elige dos cuentas distintas.");
    const rows = this.accountRows();
    const from = rows.find((a) => a.uid === input.from_uid && !a.archived);
    const to = rows.find((a) => a.uid === input.to_uid && !a.archived);
    if (!from || !to) throw new AppError("cuenta", "Elige cuentas activas.");
    if (!(input.amount_minor > 0)) throw new AppError("monto", "El monto debe ser mayor que cero.");
    this.transfers.push({ uid: uid("trs"), from: from.uid, to: to.uid, date: input.date, amount: input.amount_minor, notes: input.notes?.trim() || null });
    this.log("dinero.traspasar", "cuenta", `${from.name} → ${to.name}`);
    return wait(this.accountRows());
  }
  async movePayment(payment: string, accountUid: string, reason: string): Promise<PaymentMoved> {
    this.require("cobros.registrar");
    if (!reason.trim()) throw new AppError("validacion", "Escribe por qué cambia de cuenta (queda en la auditoría).");
    const key = payment.trim().toUpperCase();
    const s = this.sales.find((x) => x.payments.some((p) => p.number.toUpperCase() === key));
    const p = s?.payments.find((x) => x.number.toUpperCase() === key);
    if (!s || !p) throw new AppError("no_encontrado", "No encontramos ese cobro.");
    const to = this.accs.find((a) => a.uid === accountUid && !a.archived);
    if (!to) throw new AppError("cuenta", "Elige una cuenta activa.");
    const fromUid = this.payAcc[p.number] ?? this.accountFor(null, p.method);
    if (fromUid === to.uid) throw new AppError("validacion", `${p.number} ya está en ${to.name}.`);
    this.payAcc[p.number] = to.uid;
    s.timeline.push({ at: now(), text: `${p.number} pasó de ${this.accName(fromUid)} a ${to.name}: ${reason.trim()}` });
    this.log("pago.mover", "venta", s.number);
    return wait({ payment: p.number, amount_minor: p.amount_minor, from: this.accName(fromUid), to: to.name, sale: s.number });
  }
  async voidSalePayment(payment: string, reason: string, saleUid?: string | null): Promise<SaleDetail> {
    this.require("cobros.registrar");
    if (reason.trim().length < 3) throw new AppError("validacion", "Escribe por qué se anula el cobro (queda en la auditoría).");
    const key = payment.trim().toUpperCase();
    const paid = this.sales.filter((x) => x.payments.some((p) => p.number.toUpperCase() === key) && (!saleUid || x.uid === saleUid));
    if (paid.length > 1) throw new AppError("validacion", `${key} paga varias ventas (${paid.map((x) => x.number).join(", ")}): indica de cuál se quita.`);
    const s = paid[0];
    if (!s) throw new AppError("no_encontrado", "No encontramos ese cobro.");
    if (s.commercial_state === "anulada") throw new AppError("estado", `${s.number} está anulada.`);
    const p = s.payments.find((x) => x.number.toUpperCase() === key)!;
    s.payments = s.payments.filter((x) => x !== p);
    const from = p.from_sale ? this.balanceList.find((b) => b.payment_number === p.number) : undefined;
    if (from) {
      from.used_minor -= p.amount_minor; from.left_minor += p.amount_minor;
      from.moves.push({ date: this.today, kind: "repuesto", amount_minor: p.amount_minor, sale_uid: s.uid, sale_number: s.number, refund_number: null, note: reason.trim() });
    }
    if (s.commercial_state === "cerrada") s.commercial_state = "efectuada";
    s.timeline.push({ at: now(), text: `Cobro ${p.number} de ${p.amount_minor} anulado: ${reason.trim()}` });
    this.log("pago.anular", "venta", s.number);
    return wait(this.detail(s));
  }
  async channelReclass(apply: boolean): Promise<ChannelReclass> {
    this.require("dinero.ver");
    return wait({ applied: apply, since: null, moves: [], fees: [], created: [] });
  }
  async adjustAccountBalance(input: BalanceAdjustInput): Promise<BalanceAdjusted> {
    this.require("dinero.registrar");
    const a = this.accountRows().find((x) => x.uid === input.account_uid && !x.archived);
    if (!a) throw new AppError("cuenta", "Elige una cuenta activa.");
    const date = input.date || this.today;
    const before = a.opening_minor + this.cashMoves().filter((m) => m.acc === a.uid && m.status === "vigente" && m.date <= date).reduce((x, m) => x + m.amount_minor, 0);
    const diff = input.real_balance_minor - before;
    if (diff === 0) throw new AppError("validacion", `El saldo de ${a.name} ya es ${before}: no hay nada que ajustar.`);
    let expense: string | null = null;
    if (input.kind === "comision") {
      if (diff > 0) throw new AppError("validacion", "NÚCLEO tiene menos que el saldo real: falta anotar algún cobro o traspaso. Eso no es comisión.");
      const cat = this.cats.find((c) => c.name === (a.channel ? "Comisiones de venta y plataformas" : "Comisiones bancarias")) ?? this.cats.find((c) => c.name === "Otros")!;
      const g = await this.registerExpense({ category_id: cat.id, supplier_uid: null, date, description: `Comisiones de ${a.name} hasta el ${date}`, total_minor: -diff, tax_included: true, due_date: null, paid_method: "Transferencia", paid_account_uid: a.uid, recurring_id: null });
      expense = g.number;
    } else {
      const reason = input.reason?.trim() ?? "";
      if (reason.length < 5) throw new AppError("validacion", "Escribe por qué se corrige el saldo (queda en la cuenta y en la auditoría).");
      this.adjs.push({ uid: uid("ajs"), acc: a.uid, date, amount: diff, reason });
      this.log("cuenta.ajustar", "cuenta", a.name);
    }
    return wait({ account: a.name, date, before_minor: before, real_minor: input.real_balance_minor, difference_minor: diff, kind: input.kind, expense });
  }
  async expenseCategories(): Promise<ExpenseCategory[]> { return wait(this.cats.filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name))); }
  async expenseCategoriesAll(): Promise<ExpenseCategory[]> {
    this.require("dinero.ver");
    return wait([...this.cats].sort((a, b) => Number(a.archived) - Number(b.archived) || a.group_name.localeCompare(b.group_name) || a.name.localeCompare(b.name)));
  }
  async saveExpenseCategory(input: CategoryInput): Promise<ExpenseCategory[]> {
    this.require("dinero.registrar");
    const n = input.name.trim();
    if (!n || n.length > 60) throw new AppError("validacion", "Escribe el nombre de la categoría (hasta 60 caracteres).");
    if (this.cats.some((c) => c.id !== input.id && norm(c.name) === norm(n))) throw new AppError("duplicado", "Esa categoría ya existe.");
    if ((input.monthly_budget_minor ?? 0) < 0) throw new AppError("validacion", "El presupuesto no puede ser negativo.");
    const data = { name: n, behavior: (input.fixed ? "fijo" : "variable") as ExpenseCategory["behavior"], group_name: input.group_name?.trim() || "Otros",
      monthly_budget_minor: input.monthly_budget_minor || null, archived: input.archived };
    if (input.id === null) this.cats.push({ id: Math.max(0, ...this.cats.map((c) => c.id)) + 1, ...data, archived: false, nature: input.nature ?? "gasto" });
    else {
      const c = this.cats.find((x) => x.id === input.id);
      if (!c) throw new AppError("no_encontrado", "No encontramos esa categoría.");
      Object.assign(c, data, input.nature ? { nature: input.nature } : {});
    }
    this.log("gasto.categoria", "categoria", n);
    return this.expenseCategoriesAll();
  }
  async expenseInsights(months: number): Promise<ExpenseInsights> {
    this.require("dinero.ver");
    const cash = this.accountRows().filter((a) => !a.archived && !a.por_rendir).reduce((x, a) => x + a.balance_minor, 0);
    return wait(buildInsights(this.reportFacts(), this.cats, this.recs, cash, this.taxPpm(), months, this.canDo), 90);
  }
  async addExpenseCategory(name: string, fixed: boolean): Promise<ExpenseCategory[]> {
    this.require("dinero.registrar");
    const n = name.trim();
    if (!n || n.length > 60) throw new AppError("validacion", "Escribe el nombre de la categoría (hasta 60 caracteres).");
    if (this.cats.some((c) => norm(c.name) === norm(n))) throw new AppError("duplicado", "Esa categoría ya existe.");
    this.cats.push({ id: Math.max(0, ...this.cats.map((c) => c.id)) + 1, name: n, behavior: fixed ? "fijo" : "variable", group_name: "Otros", monthly_budget_minor: null, archived: false, nature: "gasto" });
    return this.expenseCategories();
  }
  async listExpenses(filter: ExpenseFilter): Promise<ExpenseSummary[]> {
    this.require("dinero.ver");
    const q = norm(filter.query?.trim() ?? "");
    const rows = this.gastos.map((g) => this.gastoSummary(g)).filter((g) =>
      (filter.include_void || g.status !== "anulado") && (!filter.from || g.date >= filter.from) && (!filter.to || g.date <= filter.to)
      && (filter.category_id == null || g.category_id === filter.category_id)
      && (!q || norm(`${g.number} ${g.description} ${g.category} ${g.supplier_name ?? ""}`).includes(q)));
    return wait(rows.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)));
  }
  async expense(u: string): Promise<ExpenseDetail> { this.require("dinero.ver"); return wait(this.gastoDetail(this.findGasto(u))); }
  async registerExpense(input: ExpenseInput): Promise<ExpenseDetail> {
    this.require("dinero.registrar");
    const cat = this.cats.find((c) => c.id === input.category_id);
    if (!cat) throw new AppError("no_encontrado", "Elige una categoría.");
    if (input.supplier_uid) this.findSupplier(input.supplier_uid);
    const description = input.description.trim();
    if (!description || description.length > 200) throw new AppError("validacion", "Describe el gasto (hasta 200 caracteres).");
    const qty = input.quantity_milli ?? 1000;
    if (!(qty > 0)) throw new AppError("validacion", "La cantidad debe ser mayor que cero.");
    if ((input.unit_minor ?? 0) < 0) throw new AppError("validacion", "El valor no puede ser negativo.");
    const totalMinor = input.unit_minor != null ? lineTotal(qty, input.unit_minor) : input.total_minor;
    input = { ...input, total_minor: totalMinor };
    if (!(input.total_minor > 0)) throw new AppError("monto", "El monto debe ser mayor que cero.");
    const unitMinor = input.unit_minor ?? (qty === 1000 ? null : Math.round((totalMinor * 1000) / qty));
    const due = input.due_date || input.date;
    if (due < input.date) throw new AppError("vencimiento", "El vencimiento no puede ser anterior al gasto.");
    const ppm = this.taxPpm();
    const net = input.tax_included && ppm && this.isCost(input.category_id) ? Math.round((input.total_minor * 1_000_000) / (1_000_000 + ppm)) : input.total_minor;
    const g: GasRec = { uid: uid("gas"), number: this.next("GAS"), category_id: cat.id, supplier_uid: input.supplier_uid || null, date: input.date, due_date: due, description, net, tax: input.total_minor - net, total: input.total_minor, status: "registrado", payments: [], void_reason: null, notes: input.notes?.trim() || null, recurring_id: input.recurring_id, timeline: [], qty: qty !== 1000 || unitMinor !== null ? qty : null, unit: unitMinor };
    g.timeline.push({ at: now(), text: `${g.number} registrado · ${cat.name} · ${description}` });
    if (input.paid_method) {
      const acc = this.accountFor(input.paid_account_uid, input.paid_method);
      const pnum = this.next("EGR");
      g.payments.push({ number: pnum, date: input.date, amount_minor: input.total_minor, method: input.paid_method });
      this.payAcc[pnum] = acc;
      g.timeline.push({ at: now(), text: `Pagado (${input.paid_method}) · ${pnum}` });
    } else g.timeline.push({ at: now(), text: `Queda en Dinero que debes (vence ${due})` });
    this.gastos.push(g);
    this.log("gasto.registrar", "gasto", g.number);
    return wait(this.gastoDetail(g));
  }
  async payExpense(u: string, amount: number, method: string, date: string, accountUid?: string): Promise<ExpenseDetail> {
    this.require("dinero.registrar");
    const g = this.findGasto(u);
    if (g.status !== "registrado") throw new AppError("estado", "El gasto está anulado.");
    const due = g.total - this.paidOf(g.payments);
    if (amount <= 0 || amount > due) throw new AppError("monto", "El monto debe ser mayor que cero y no superar el saldo.");
    const acc = this.accountFor(accountUid, method);
    const pnum = this.next("EGR");
    g.payments.push({ number: pnum, date, amount_minor: amount, method });
    this.payAcc[pnum] = acc;
    g.timeline.push({ at: now(), text: `${amount === due ? "Pago final" : "Abono"} (${method}) · ${pnum}` });
    this.log("gasto.pagar", "gasto", g.number);
    return wait(this.gastoDetail(g));
  }
  async voidExpense(u: string, reason: string): Promise<ExpenseDetail> {
    this.require("dinero.registrar");
    const g = this.findGasto(u);
    if (!reason.trim()) throw new AppError("motivo", "Escribe el motivo de la anulación.");
    if (g.status === "anulado") throw new AppError("estado", "El gasto ya está anulado.");
    g.status = "anulado"; g.void_reason = reason.trim();
    g.timeline.push({ at: now(), text: `Anulado: ${reason.trim()}` });
    if (g.payments.length) g.timeline.push({ at: now(), text: "Pagos anulados: el dinero vuelve a la cuenta" });
    this.log("gasto.anular", "gasto", g.number, reason.trim());
    return wait(this.gastoDetail(g));
  }
  async recurring(): Promise<Recurring[]> { this.require("dinero.ver"); return wait(this.recs); }
  async saveRecurring(input: RecurringInput): Promise<Recurring[]> {
    this.require("dinero.registrar");
    const description = input.description.trim();
    if (!description || description.length > 120) throw new AppError("validacion", "Describe el movimiento (hasta 120 caracteres).");
    if (!(input.amount_minor > 0)) throw new AppError("monto", "El monto debe ser mayor que cero.");
    if (input.day_of_period !== null && (input.day_of_period < 1 || input.day_of_period > 31)) throw new AppError("validacion", "El día debe estar entre 1 y 31.");
    if (input.ends_on && input.ends_on < input.starts_on) throw new AppError("validacion", "La fecha de término es anterior al inicio.");
    const category = input.category_id ? this.cats.find((c) => c.id === input.category_id)?.name ?? null : null;
    const row: Recurring = { ...input, description, ends_on: input.ends_on || null, category, id: input.id ?? Math.max(0, ...this.recs.map((r) => r.id)) + 1 };
    const i = this.recs.findIndex((r) => r.id === row.id);
    if (i >= 0) this.recs[i] = row; else this.recs.push(row);
    this.log("recurrente.guardar", "recurrente", description);
    return wait(this.recs);
  }
  async moneyOverview(): Promise<MoneyOverview> {
    this.require("dinero.ver");
    const t = this.today;
    const accounts = this.accountRows();
    const cash = accounts.filter((a) => !a.archived && !a.por_rendir).reduce((x, a) => x + a.balance_minor, 0);
    const porRendir = accounts.filter((a) => !a.archived && a.por_rendir).reduce((x, a) => x + a.balance_minor, 0);
    const { rec, pay } = this.dues();
    const rAging = emptyAging(), pAging = emptyAging();
    const late = (d: string) => daysBetween(d, t);
    for (const r of rec) agingAdd(rAging, late(r.due_date), r.pending_minor);
    for (const p of pay) agingAdd(pAging, late(p.due_date), p.pending_minor);
    const end = addDays(t, PROJECTION_WEEKS * 7 - 1);
    const items = this.calendarItems(t, end).map((c) => ({ d: c.date < t ? t : c.date, v: (c.kind === "cobro" || c.kind === "ingreso_recurrente" ? 1 : -1) * c.amount_minor }));
    const projection: MoneyOverview["projection"] = [];
    let balance = cash, lowest = cash;
    let lowestWeek: string | null = null;
    for (let w = 0; w < PROJECTION_WEEKS; w++) {
      const a = addDays(t, w * 7), b = addDays(t, w * 7 + 6);
      const inW = items.filter((i) => i.d >= a && i.d <= b);
      const inflow = inW.filter((i) => i.v > 0).reduce((x, i) => x + i.v, 0);
      const outflow = -inW.filter((i) => i.v < 0).reduce((x, i) => x + i.v, 0);
      const opening = balance;
      balance += inflow - outflow;
      if (balance < lowest) { lowest = balance; lowestWeek = a; }
      projection.push({ start: a, end: b, opening_minor: opening, inflow_minor: inflow, outflow_minor: outflow, closing_minor: balance });
    }
    const d30 = addDays(t, 29);
    const in30 = items.filter((i) => i.d <= d30 && i.v > 0).reduce((x, i) => x + i.v, 0);
    const out30 = -items.filter((i) => i.d <= d30 && i.v < 0).reduce((x, i) => x + i.v, 0);
    const sum = (rows: DueRow[], overdue = false) => rows.filter((r) => !overdue || r.due_date < t).reduce((x, r) => x + r.pending_minor, 0);
    return wait({
      today: t, accounts, cash_minor: cash,
      receivable_minor: sum(rec), receivable_overdue_minor: sum(rec, true), receivable_aging: rAging,
      payable_minor: sum(pay), payable_overdue_minor: sum(pay, true), payable_aging: pAging,
      next30_in_minor: in30, next30_out_minor: out30, in30_minor: cash + in30 - out30,
      projection, shortfall_week: lowest < 0 ? lowestWeek : null, lowest_minor: lowest, receivables: rec, payables: pay, por_rendir_minor: porRendir,
    }, 120);
  }
  async moneyCalendar(days: number): Promise<CalendarItem[]> {
    this.require("dinero.ver");
    const n = Math.min(366, Math.max(1, days));
    return wait(this.calendarItems(this.today, addDays(this.today, n - 1)));
  }

  /* ───────────────────────────── Impuestos: F29 ───────────────────────────── */

  private taxProf: TaxProfile = { regime: "14d3", ppm_rate_ppm: 2_500, utm_decimals: null, due_day: 20, common_use_ppm: null };
  private taxDocs: (TaxDocLine & { period: string; id: number })[] = [];
  private taxBatches: { id: number; period: string; direction: "venta" | "compra"; file_name: string | null; rows: number; at: string }[] = [];
  private f29s: Record<string, { status: "borrador" | "declarado"; inputs: F29Inputs; declared: F29View["declared"] }> = {
    // El F29 de hace dos meses ya está declarado; el del mes pasado es el que toca preparar.
    [addDays(addDays(todayIso().slice(0, 8) + "01", -1).slice(0, 8) + "01", -1).slice(0, 7)]: { status: "declarado", inputs: {}, declared: { declared_77: 0, declared_91: 412_380, folio: "7451230987", at: `${addDays(todayIso().slice(0, 8) + "01", -12)}T15:00:00Z` } },
  };
  private taxSeq = 0;

  private checkPeriod(p: string): string {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.trim())) throw new AppError("validacion", "El período debe tener el formato AAAA-MM.");
    return p.trim();
  }
  private shiftPeriod(p: string, months: number): string {
    const y = Number(p.slice(0, 4)), m = Number(p.slice(5, 7));
    const idx = y * 12 + (m - 1) + months;
    return `${String(Math.floor(idx / 12)).padStart(4, "0")}-${String((idx % 12 + 12) % 12 + 1).padStart(2, "0")}`;
  }
  private nucleoTaxDocs(period: string, sales: boolean, purchases: boolean, checks: F29Note[]): TaxDocLine[] {
    const out: TaxDocLine[] = [];
    const base = { id: null, tax_non_rec_minor: 0, common_use_tax_minor: 0, not_of_business: false, count: 1, origin: "nucleo" as const };
    const check = (severity: F29Note["severity"], text: string) => checks.push({ code: null, severity, text });
    if (sales) {
      let pending = 0, pendingTotal = 0, voided = 0;
      for (const s of this.sales) {
        const date = s.external_ref?.issue_date ?? s.issue_date;
        if (!date.startsWith(period)) continue;
        if (s.commercial_state === "anulada") { if (s.documentation_state === "documentada") voided++; continue; }
        if (!["efectuada", "cerrada"].includes(s.commercial_state)) continue;
        if (s.documentation_state === "pendiente") { pending++; pendingTotal += s.totals.total_minor; continue; }
        if (s.documentation_state !== "documentada") continue;
        const t = siiTypeFromText(s.external_ref?.doc_kind ?? null, s.totals.tax_minor, s.totals.exempt_minor);
        if (t === null) continue;
        out.push({ ...base, direction: "venta", sii_type: t, folio: s.external_ref?.external_number ?? null, issue_date: date,
          counterpart: s.customer_uid ? this.customers.find((c) => c.uid === s.customer_uid)?.name ?? null : null,
          exempt_minor: s.totals.exempt_minor, net_minor: s.totals.net_minor, tax_minor: s.totals.tax_minor, kind: null, reference: s.number });
      }
      if (pending) check("aviso", `${pending} venta(s) del mes por ${clpText(pendingTotal)} siguen sin documentar: no entran al borrador hasta que anotes su factura o boleta.`);
      if (voided) check("aviso", `${voided} venta(s) documentada(s) se anularon: si emitiste la factura o boleta, regístrala con su nota de crédito.`);
    }
    if (purchases) {
      for (const p of this.purchases.filter((x) => x.status === "registrada" && x.issue_date.startsWith(period))) {
        const t = siiTypeFromText(p.doc_kind, p.totals.tax_minor, p.totals.exempt_minor);
        if (t === null) continue;
        out.push({ ...base, direction: "compra", sii_type: t, folio: p.doc_number, issue_date: p.issue_date, counterpart: this.supplierName(p.supplier_uid),
          exempt_minor: p.totals.exempt_minor, net_minor: p.totals.net_minor, tax_minor: p.totals.tax_minor, kind: "giro", reference: p.number });
      }
      const gastos = this.gastos.filter((g) => g.status === "registrado" && g.tax > 0 && g.date.startsWith(period));
      if (gastos.length) check("aviso", `${gastos.length} gasto(s) con IVA se tomaron como facturas del giro. Si alguno se pagó con boleta, su IVA no da crédito: importa el registro de compras del SII para usar lo que realmente recibiste.`);
      for (const g of gastos) out.push({ ...base, direction: "compra", sii_type: 33, folio: null, issue_date: g.date,
        counterpart: g.supplier_uid ? this.supplierName(g.supplier_uid) : g.description, exempt_minor: 0, net_minor: g.net, tax_minor: g.tax, kind: "giro", reference: g.number });
      let estimated = 0;
      const din = new Map<string, TaxDocLine>();
      for (const h of this.imps.filter((x) => x.stage !== "anulada")) {
        for (const c of h.costs.filter((x) => x.kind === "iva_importacion" && x.status === "vigente" && x.cost_date?.startsWith(period))) {
          if (c.is_estimate) { estimated++; continue; }
          const amount = this.impCostClp(c, h);
          const key = c.document_ref ?? `${h.number}·${c.cost_date}`;
          const d = din.get(key) ?? { ...base, direction: "compra" as const, sii_type: 914, folio: c.document_ref, issue_date: c.cost_date, counterpart: "Servicio Nacional de Aduanas",
            exempt_minor: 0, net_minor: 0, tax_minor: 0, kind: c.recoverable_tax ? "giro" as const : "sin_derecho" as const, reference: h.number };
          if (c.recoverable_tax) d.tax_minor += amount; else d.tax_non_rec_minor += amount;
          din.set(key, d);
        }
      }
      out.push(...din.values());
      if (estimated) check("aviso", `${estimated} IVA de importación del mes todavía es estimado: no entra al borrador hasta que ingreses el monto real de la declaración de ingreso.`);
    }
    return out;
  }
  private buildF29(period: string): F29View {
    this.seedPayroll();
    const rec = this.f29s[period];
    const inputs = rec?.inputs ?? {};
    const checks: F29Note[] = [];
    const sources: F29Source[] = (["venta", "compra"] as const).map((dir) => {
      const b = this.taxBatches.filter((x) => x.period === period && x.direction === dir);
      const last = b[b.length - 1];
      return last ? { direction: dir, source: "rcv" as const, file_name: last.file_name, imported_at: last.at, rows: b.reduce((a, x) => a + x.rows, 0) }
        : { direction: dir, source: "nucleo" as const, file_name: null, imported_at: null, rows: 0 };
    });
    const docs: TaxDocLine[] = this.taxDocs.filter((d) => d.period === period).map(({ period: _p, ...d }) => d);
    const useV = sources[0]!.source === "nucleo", useC = sources[1]!.source === "nucleo";
    docs.push(...this.nucleoTaxDocs(period, useV, useC, checks));
    if (useV || useC) checks.push({ code: null, severity: "info", text: "Parte del borrador usa los datos de NÚCLEO. Para que coincida con sii.cl, importa el Registro de Compras y Ventas del mes." });
    const prev = this.shiftPeriod(period, -1);
    const prevRec = this.f29s[prev];
    const suggested = prevRec?.status === "declarado" ? prevRec.declared?.declared_77 ?? null : null;
    const remnant = inputs.remnant_amount ?? suggested ?? 0;
    const p = this.taxProf;
    const [pFrom, pTo] = periodRange(period);
    const paid = this.slips.filter((x) => x.status === "emitida" && x.pay_date! >= pFrom && x.pay_date! <= pTo);
    const slipTax = paid.reduce((a, x) => a + x.snap!.result.tax, 0);
    const manualIn = inputs.manual ?? {};
    const payroll_tax = paid.length ? { payslips: paid.length, amount: slipTax, applied: !("48" in manualIn) } : null;
    const manual = { ...manualIn };
    if (payroll_tax?.applied) {
      manual["48"] = slipTax;
      checks.push({ code: 48, severity: "info", text: `El código 48 suma el impuesto único de ${paid.length} liquidación(es) pagada(s) este mes (${fmtClp(slipTax)}).` });
    } else if (payroll_tax && manualIn["48"] !== slipTax) {
      checks.push({ code: 48, severity: "aviso", text: `Ingresaste el código 48 a mano, pero las liquidaciones pagadas este mes retienen ${fmtClp(slipTax)}. Revisa cuál corresponde.` });
    }
    const result = computeF29({
      docs: docs.map((d) => ({ direction: d.direction, sii_type: d.sii_type, count: d.count, exempt: d.exempt_minor, net: d.net_minor, tax: d.tax_minor,
        tax_non_recoverable: d.tax_non_rec_minor, common_use_tax: d.common_use_tax_minor, kind: d.kind, not_of_business: d.not_of_business })),
      remnant: remnant > 0 ? { amount: remnant, utm_prev: inputs.utm_prev ?? 0, utm_cur: inputs.utm_cur ?? 0, utm_decimals: p.utm_decimals } : null,
      ppm: p.ppm_rate_ppm !== null ? { rate_ppm: p.ppm_rate_ppm, credit: inputs.ppm_credit ?? 0, loss: !!inputs.ppm_loss, base_override: inputs.ppm_base_override ?? null } : null,
      common_use_ppm: inputs.common_use_ppm ?? p.common_use_ppm, manual,
    });
    const periods = Object.entries(this.f29s).map(([k, v]) => ({ period: k, status: v.status, declared_91: v.declared?.declared_91 ?? null })).sort((a, b) => b.period.localeCompare(a.period));
    return {
      period, status: rec?.status ?? "borrador", profile: { ...p }, inputs: structuredClone(inputs), remnant_suggested: suggested, remnant_from: suggested !== null ? prev : null,
      sources, docs, result, checks, declared: rec?.status === "declarado" ? rec.declared : null,
      ...dueOn(p.due_day ? `${this.shiftPeriod(period, 1)}-${String(p.due_day).padStart(2, "0")}` : null), periods, payroll_tax,
    };
  }
  private requireOpenF29(period: string): void {
    if (this.f29s[period]?.status === "declarado") throw new AppError("estado", "Este F29 está marcado como declarado: reábrelo para cambiarlo.");
  }
  async taxProfile(): Promise<TaxProfile> { this.require("contabilidad.ver"); return wait({ ...this.taxProf }); }
  async saveTaxProfile(profile: TaxProfile): Promise<TaxProfile> {
    this.require("contabilidad.editar");
    if (!["14d3", "14d8", "14a"].includes(profile.regime)) throw new AppError("validacion", "Régimen tributario no válido.");
    if (profile.ppm_rate_ppm !== null && (profile.ppm_rate_ppm < 0 || profile.ppm_rate_ppm > 100_000)) throw new AppError("validacion", "La tasa de PPM debe estar entre 0 % y 10 %.");
    this.taxProf = { ...profile };
    this.log("impuestos.perfil", "impuestos", "perfil");
    return wait({ ...this.taxProf });
  }
  async f29(period: string): Promise<F29View> { this.require("contabilidad.ver"); return wait(this.buildF29(this.checkPeriod(period)), 120); }
  async saveF29Inputs(period: string, inputs: F29Inputs): Promise<F29View> {
    this.require("contabilidad.editar");
    const p = this.checkPeriod(period);
    this.requireOpenF29(p);
    for (const k of Object.keys(inputs.manual ?? {})) if (!MANUAL_CODES.includes(Number(k) as never)) throw new AppError("validacion", `El código ${k} no se ingresa a mano.`);
    this.f29s[p] = { status: "borrador", declared: null, ...this.f29s[p], inputs: structuredClone(inputs) };
    this.log("f29.datos", "f29", p);
    return wait(this.buildF29(p));
  }
  async importRcv(period: string, direction: "venta" | "compra", fileName: string | null, text: string): Promise<RcvImportReport> {
    this.require("contabilidad.editar");
    const p = this.checkPeriod(period);
    this.requireOpenF29(p);
    let parsed;
    try { parsed = parseRcv(text); } catch (e) { throw new AppError("validacion", `${(e as Error).message[0]!.toUpperCase()}${(e as Error).message.slice(1)}.`); }
    if (!parsed.rows.length) throw new AppError("validacion", "El archivo no tiene documentos.");
    this.taxDocs = this.taxDocs.filter((d) => !(d.period === p && d.direction === direction && d.origin === "rcv"));
    this.taxBatches = this.taxBatches.filter((b) => !(b.period === p && b.direction === direction));
    this.taxBatches.push({ id: ++this.taxSeq, period: p, direction, file_name: fileName, rows: parsed.rows.length, at: now() });
    for (const r of parsed.rows) {
      this.taxDocs.push({ period: p, id: ++this.taxSeq, origin: "rcv", direction, sii_type: r.sii_type, folio: r.folio, issue_date: r.issue_date,
        counterpart: r.counterpart_name ?? r.counterpart_rut, count: r.count, exempt_minor: r.exempt, net_minor: r.net, tax_minor: r.tax,
        tax_non_rec_minor: r.tax_non_recoverable, common_use_tax_minor: r.common_use_tax, kind: direction === "compra" ? rcvPurchaseKind(r) : null,
        not_of_business: direction === "venta" && rcvSaleNotOfBusiness(r), reference: null });
    }
    this.log("f29.importar", "f29", p);
    const otherPeriod = parsed.rows.filter((r) => r.issue_date && !r.issue_date.startsWith(p)).length;
    return wait({ rows: parsed.rows.length, skipped: parsed.skipped.map(([n, m]) => `Línea ${n}: ${m}`), other_period: otherPeriod, view: this.buildF29(p) }, 300);
  }
  async clearRcv(period: string, direction: "venta" | "compra"): Promise<F29View> {
    this.require("contabilidad.editar");
    const p = this.checkPeriod(period);
    this.requireOpenF29(p);
    this.taxDocs = this.taxDocs.filter((d) => !(d.period === p && d.direction === direction && d.origin === "rcv"));
    this.taxBatches = this.taxBatches.filter((b) => !(b.period === p && b.direction === direction));
    this.log("f29.quitar_registro", "f29", p);
    return wait(this.buildF29(p));
  }
  async addTaxDocument(period: string, d: TaxDocInput): Promise<F29View> {
    this.require("contabilidad.editar");
    const p = this.checkPeriod(period);
    this.requireOpenF29(p);
    if (!d.sii_type || d.sii_type > 999) throw new AppError("validacion", "Revisa el tipo de documento.");
    this.taxDocs.push({ period: p, id: ++this.taxSeq, origin: "manual", direction: d.direction, sii_type: d.sii_type, folio: d.folio || null, issue_date: d.issue_date || null,
      counterpart: d.counterpart_name || d.counterpart_rut || null, count: d.doc_count ?? 1, exempt_minor: d.exempt_minor, net_minor: d.net_minor, tax_minor: d.tax_minor,
      tax_non_rec_minor: 0, common_use_tax_minor: 0, kind: d.direction === "compra" ? d.purchase_kind ?? "giro" : null, not_of_business: !!d.not_of_business, reference: null });
    this.log("f29.documento", "f29", p);
    return wait(this.buildF29(p));
  }
  async deleteTaxDocument(id: number): Promise<F29View> {
    this.require("contabilidad.editar");
    const d = this.taxDocs.find((x) => x.id === id);
    if (!d) throw new AppError("no_encontrado", "No se encontró el documento.");
    this.requireOpenF29(d.period);
    if (d.origin !== "manual") throw new AppError("validacion", "Solo se quitan documentos ingresados a mano; para el registro del SII, vuelve a importarlo.");
    this.taxDocs = this.taxDocs.filter((x) => x.id !== id);
    this.log("f29.documento_quitar", "f29", d.period);
    return wait(this.buildF29(d.period));
  }
  async setTaxDocumentKind(id: number, kind: string): Promise<F29View> {
    this.require("contabilidad.editar");
    const d = this.taxDocs.find((x) => x.id === id);
    if (!d) throw new AppError("no_encontrado", "No se encontró el documento.");
    this.requireOpenF29(d.period);
    if (d.direction !== "compra") throw new AppError("validacion", "Solo las compras se clasifican.");
    d.kind = kind as PurchaseKind;
    this.log("f29.clasificar", "f29", d.period);
    return wait(this.buildF29(d.period));
  }
  async markF29Declared(period: string, declared77: number, declared91: number, folio: string | null): Promise<F29View> {
    this.require("contabilidad.editar");
    const p = this.checkPeriod(period);
    this.requireOpenF29(p);
    if (declared77 < 0 || declared91 < 0) throw new AppError("validacion", "Revisa los montos declarados.");
    this.f29s[p] = { inputs: this.f29s[p]?.inputs ?? {}, status: "declarado", declared: { declared_77: declared77, declared_91: declared91, folio: folio || null, at: now() } };
    this.log("f29.declarar", "f29", p);
    return wait(this.buildF29(p));
  }
  async reopenF29(period: string, reason: string): Promise<F29View> {
    this.require("contabilidad.editar");
    const p = this.checkPeriod(period);
    if (!reason.trim()) throw new AppError("validacion", "Indica por qué se reabre.");
    const r = this.f29s[p];
    if (r) { r.status = "borrador"; }
    this.log("f29.reabrir", "f29", p, reason.trim());
    return wait(this.buildF29(p));
  }

  /* ───────────────────────────── Remuneraciones ───────────────────────────── */

  private workersList: Worker[] = [
    {
      id: 1, rut: `${15_482_337}-${rutDv(15_482_337)}`, name: "Camila Rojas Soto", is_owner: true, position: "Gerenta general", start_date: "2025-03-01", end_date: null, active: true,
      terms: { contract: "sin_contrato", base_salary: 1_800_000, weekly_hours: null, gratification: "ninguna", gratification_amount: 0, overtime_surcharge_ppm: null,
        afp: "Modelo", health: "fonasa", health_name: null, isapre_plan_uf_e4: null, isapre_plan_clp: null, afc: false, employer_contrib: true, accident: true, items: [], deductions: [], family_loads: 0, invalid_loads: 0, allowance_income: null, apv: null, region: null, comuna: null, jornada: null, disability: 0, pensioner: false, young_subsidy: false, health_lre_code: null, end_cause: null },
    },
    {
      id: 2, rut: `${19_874_210}-${rutDv(19_874_210)}`, name: "Diego Fuentes Lagos", is_owner: false, position: "Vendedor", start_date: "2026-04-06", end_date: null, active: true,
      terms: { contract: "indefinido", base_salary: 650_000, weekly_hours: 42, gratification: "art50", gratification_amount: 0, overtime_surcharge_ppm: null,
        afp: "Uno", health: "fonasa", health_name: null, isapre_plan_uf_e4: null, isapre_plan_clp: null, afc: true, employer_contrib: true, accident: true,
        items: [{ label: "Colación", amount: 40_000, taxable: false, lre: 2301 }, { label: "Movilización", amount: 30_000, taxable: false, lre: 2302 }], deductions: [],
        family_loads: 1, invalid_loads: 0, allowance_income: 640_000, apv: null, region: null, comuna: null, jornada: 101, disability: 0, pensioner: false, young_subsidy: false, health_lre_code: null, end_cause: null },
    },
  ];
  private indicatorsByPeriod: Record<string, { indicators: PayrollIndicators; source: string | null; at: string }> = {
    [indicadoresDemo.period]: { indicators: indicadoresDemo.indicators as unknown as PayrollIndicators, source: indicadoresDemo.source, at: "2026-10-02T13:00:00Z" },
  };
  private slips: { id: number; worker_id: number; period: string; status: "borrador" | "emitida" | "anulada"; month: PayslipMonth;
    pay_date: string | null; emitted_at: string | null; voided_at: string | null; void_reason: string | null;
    snap: { worker: Worker; month: PayslipMonth; input: PayslipInput; result: PayslipResult; source: string | null } | null }[] = [];
  private slipSeq = 0;
  private payrollSeeded = false;

  /** La liquidación de septiembre del dueño ya está emitida (su impuesto pasa al F29). */
  private seedPayroll(): void {
    if (this.payrollSeeded) return;
    this.payrollSeeded = true;
    const w = this.workersList[0]!, period = indicadoresDemo.period;
    const ind = this.indicatorsByPeriod[period]!;
    const input = buildPayslipInput(w, ind.indicators, EMPTY_MONTH, suggestedDays(w, period));
    this.slips.push({ id: ++this.slipSeq, worker_id: w.id, period, status: "emitida", month: { ...EMPTY_MONTH }, pay_date: `${period}-30`,
      emitted_at: "2026-09-30T18:00:00Z", voided_at: null, void_reason: null,
      snap: { worker: structuredClone(w), month: { ...EMPTY_MONTH }, input, result: computeFor(w, ind.indicators, input), source: ind.source } });
  }
  private indicatorsView(period: string): IndicatorsView {
    const own = this.indicatorsByPeriod[period];
    const prevKey = Object.keys(this.indicatorsByPeriod).filter((k) => k < period).sort().pop() ?? null;
    const rec = own ?? (prevKey ? this.indicatorsByPeriod[prevKey] : undefined);
    return {
      period, indicators: structuredClone(rec?.indicators ?? { params: {}, afp: [] }), source: rec?.source ?? null,
      saved: !!own, from_period: own ? null : prevKey, updated_at: own ? own.at : null,
    };
  }
  private worker(id: number): Worker {
    const w = this.workersList.find((x) => x.id === id);
    if (!w) throw new AppError("no_encontrado", "No se encontró esa persona.");
    return w;
  }
  private currentSlip(workerId: number, period: string) {
    return this.slips.find((x) => x.worker_id === workerId && x.period === period && x.status !== "anulada");
  }
  private slipView(w: Worker, period: string, slip: (typeof this.slips)[number] | undefined): PayslipView {
    const defaultPay = periodRange(period)[1];
    if (slip && slip.status !== "borrador" && slip.snap) {
      return structuredClone({ id: slip.id, period, status: slip.status, worker: slip.snap.worker, month: slip.snap.month, days_suggested: slip.snap.input.days ?? 30,
        input: slip.snap.input, result: slip.snap.result, indicators_saved: true, indicators_source: slip.snap.source, pay_date: slip.pay_date,
        default_pay_date: defaultPay, emitted_at: slip.emitted_at, voided_at: slip.voided_at, void_reason: slip.void_reason });
    }
    const ind = this.indicatorsView(period);
    const month = slip ? structuredClone(slip.month) : { ...EMPTY_MONTH };
    const days = suggestedDays(w, period);
    const input = buildPayslipInput(w, ind.indicators, month, month.days ?? days);
    const result = computeFor(w, ind.indicators, input);
    if (!ind.saved) { result.complete = false; result.notes.unshift({ code: null, severity: "falta", text: indicatorsNote(ind.from_period) }); }
    return { id: slip?.id ?? null, period, status: slip ? "borrador" : "nueva", worker: structuredClone(w), month, days_suggested: days, input, result,
      indicators_saved: ind.saved, indicators_source: ind.source, pay_date: null, default_pay_date: defaultPay, emitted_at: null, voided_at: null, void_reason: null };
  }

  async workers(): Promise<Worker[]> { this.require("remuneraciones.ver"); return wait(this.workersList); }
  async saveWorker(id: number | null, input: WorkerInput): Promise<Worker> {
    this.require("remuneraciones.editar");
    if (!input.name.trim()) throw new AppError("validacion", "Ingresa el nombre.");
    const m = input.rut.replace(/[.\s]/g, "").toUpperCase().match(/^(\d{1,8})-?([\dK])$/);
    if (!m || rutDv(Number(m[1])) !== m[2]) throw new AppError("validacion", "RUT: el dígito verificador no corresponde.");
    const rut = `${Number(m[1])}-${m[2]}`;
    const dup = this.workersList.find((x) => x.rut === rut && x.id !== id);
    if (dup) throw new AppError("validacion", `Ya existe una persona con el RUT ${rut} (${dup.name}).`);
    if (input.terms.base_salary <= 0) throw new AppError("validacion", input.is_owner ? "Ingresa el monto del sueldo empresarial." : "Ingresa el sueldo base.");
    if (input.end_date && input.end_date < input.start_date) throw new AppError("validacion", "La fecha de término no puede ser anterior a la de ingreso.");
    if (input.terms.health === "isapre" && !(input.terms.isapre_plan_uf_e4 ?? 0) && !(input.terms.isapre_plan_clp ?? 0)) throw new AppError("validacion", "Ingresa el valor del plan de Isapre (en UF o en pesos).");
    if (input.terms.gratification === "fija" && input.terms.gratification_amount <= 0) throw new AppError("validacion", "Ingresa el monto de la gratificación pactada.");
    const w: Worker = { ...structuredClone(input), rut, name: input.name.trim(), id: id ?? Math.max(0, ...this.workersList.map((x) => x.id)) + 1 };
    if (id === null) this.workersList.push(w); else { const i = this.workersList.findIndex((x) => x.id === id); if (i < 0) throw new AppError("no_encontrado", "No se encontró esa persona."); this.workersList[i] = w; }
    this.log(id === null ? "remuneraciones.persona.crear" : "remuneraciones.persona.editar", "trabajador", String(w.id));
    return wait(w);
  }
  async payrollIndicators(period: string): Promise<IndicatorsView> { this.require("remuneraciones.ver"); return wait(this.indicatorsView(this.checkPeriod(period))); }
  async savePayrollIndicators(period: string, indicators: PayrollIndicators, source: string | null): Promise<IndicatorsView> {
    this.require("remuneraciones.editar");
    const p = this.checkPeriod(period);
    const b = indicators.params.tax_brackets ?? [];
    let prev = 0;
    b.forEach((x, i) => {
      const last = i === b.length - 1;
      if (x.up_to_utm_e4 == null ? !last : x.up_to_utm_e4 <= prev) throw new AppError("validacion", "Los tramos del impuesto único deben ir de menor a mayor (solo el último sin límite).");
      prev = x.up_to_utm_e4 ?? prev;
    });
    if (indicators.afp.some((a) => !a.name.trim())) throw new AppError("validacion", "Cada AFP necesita un nombre.");
    this.indicatorsByPeriod[p] = { indicators: structuredClone(indicators), source: source?.trim() || null, at: now() };
    this.log("remuneraciones.indicadores", "indicadores", p);
    return wait(this.indicatorsView(p));
  }
  async payroll(period: string): Promise<PayrollView> {
    this.require("remuneraciones.ver");
    this.seedPayroll();
    const p = this.checkPeriod(period);
    const ind = this.indicatorsView(p);
    const rows: PayrollRow[] = [];
    for (const w of this.workersList) {
      const slip = this.currentSlip(w.id, p);
      if (!slip && !(w.active && inPeriod(w, p))) continue;
      const v = this.slipView(w, p, slip);
      rows.push({ worker: v.worker, payslip_id: v.id, status: v.status as PayrollRow["status"], pay_date: v.pay_date, total_earnings: v.result.total_earnings,
        tax: v.result.tax, to_pay: v.result.to_pay, employer_cost: v.result.employer_cost, complete: v.result.complete });
    }
    return wait({ period: p, indicators_saved: ind.saved, indicators_from: ind.from_period, rows, voided: this.slips.filter((x) => x.period === p && x.status === "anulada").length,
      total_to_pay: rows.reduce((a, r) => a + r.to_pay, 0), total_tax: rows.reduce((a, r) => a + r.tax, 0), total_employer_cost: rows.reduce((a, r) => a + r.employer_cost, 0) }, 120);
  }
  async payslip(workerId: number, period: string): Promise<PayslipView> {
    this.require("remuneraciones.ver");
    this.seedPayroll();
    const p = this.checkPeriod(period);
    return wait(this.slipView(this.worker(workerId), p, this.currentSlip(workerId, p)));
  }
  async payslipById(id: number): Promise<PayslipView> {
    this.require("remuneraciones.ver");
    const s = this.slips.find((x) => x.id === id);
    if (!s) throw new AppError("no_encontrado", "No se encontró esa liquidación.");
    return wait(this.slipView(this.worker(s.worker_id), s.period, s));
  }
  async savePayslip(workerId: number, period: string, month: PayslipMonth): Promise<PayslipView> {
    this.require("remuneraciones.editar");
    const p = this.checkPeriod(period);
    const w = this.worker(workerId);
    if (month.days !== null && (month.days < 0 || month.days > 30)) throw new AppError("validacion", "Los días trabajados deben estar entre 0 y 30.");
    if (month.overtime_hours_e2 < 0 || month.advance < 0) throw new AppError("validacion", "Las horas extra y el anticipo no pueden ser negativos.");
    if ([...month.items, ...month.deductions].some((x) => !x.label.trim() || x.amount < 0)) throw new AppError("validacion", "Cada haber y descuento necesita un nombre y un monto positivo.");
    const cur = this.currentSlip(workerId, p);
    if (cur?.status === "emitida") throw new AppError("estado", "Esta liquidación ya está emitida: anúlala para prepararla de nuevo.");
    if (cur) cur.month = structuredClone(month);
    else this.slips.push({ id: ++this.slipSeq, worker_id: workerId, period: p, status: "borrador", month: structuredClone(month), pay_date: null, emitted_at: null, voided_at: null, void_reason: null, snap: null });
    this.log("remuneraciones.liquidacion.borrador", "liquidacion", `${w.name} ${p}`);
    return wait(this.slipView(w, p, this.currentSlip(workerId, p)));
  }
  async emitPayslip(workerId: number, period: string, payDate: string): Promise<PayslipView> {
    this.require("remuneraciones.editar");
    const p = this.checkPeriod(period);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payDate)) throw new AppError("validacion", "La fecha de pago no es una fecha válida.");
    if (payDate.slice(0, 7) < p) throw new AppError("validacion", "La fecha de pago no puede ser anterior al mes de la liquidación.");
    const w = this.worker(workerId);
    let cur = this.currentSlip(workerId, p);
    const v = this.slipView(w, p, cur);
    if (v.status === "emitida") throw new AppError("estado", "Esta liquidación ya está emitida.");
    if (!v.result.complete) throw new AppError("validacion", `Para emitir la liquidación falta: ${v.result.notes.filter((n) => n.severity === "falta").map((n) => n.text).join(" ")}`);
    this.requireOpenF29(payDate.slice(0, 7));
    if (!cur) { cur = { id: ++this.slipSeq, worker_id: workerId, period: p, status: "borrador", month: v.month, pay_date: null, emitted_at: null, voided_at: null, void_reason: null, snap: null }; this.slips.push(cur); }
    Object.assign(cur, { status: "emitida", pay_date: payDate, emitted_at: now(), snap: { worker: v.worker, month: v.month, input: v.input, result: v.result, source: v.indicators_source } });
    this.log("remuneraciones.liquidacion.emitir", "liquidacion", String(cur.id));
    return wait(this.slipView(w, p, cur));
  }
  async voidPayslip(id: number, reason: string): Promise<PayslipView> {
    this.require("remuneraciones.editar");
    if (reason.trim().length < 3) throw new AppError("validacion", "Indica el motivo de la anulación.");
    const s = this.slips.find((x) => x.id === id);
    if (!s) throw new AppError("no_encontrado", "No se encontró esa liquidación.");
    if (s.status !== "emitida") throw new AppError("estado", "Solo se anulan liquidaciones emitidas.");
    if (s.pay_date) this.requireOpenF29(s.pay_date.slice(0, 7));
    Object.assign(s, { status: "anulada", voided_at: now(), void_reason: reason.trim() });
    this.log("remuneraciones.liquidacion.anular", "liquidacion", String(id), reason.trim());
    return wait(this.slipView(this.worker(s.worker_id), s.period, s));
  }
  private paySettings: PayrollSettings = { ccaf: 0, mutual: 1, region: 10, comuna: 10105 };
  async payrollSettings(): Promise<PayrollSettings> { this.require("remuneraciones.ver"); return wait(this.paySettings); }
  async savePayrollSettings(settings: PayrollSettings): Promise<PayrollSettings> {
    this.require("remuneraciones.editar");
    if (settings.region != null && (settings.region < 1 || settings.region > 16)) throw new AppError("validacion", "Revisa la caja de compensación, la mutual y la región.");
    this.paySettings = { ...settings };
    this.log("remuneraciones.empleador", "remuneraciones", "empleador");
    return wait(this.paySettings);
  }
  private emittedSnaps(period: string) {
    this.seedPayroll();
    return this.slips.filter((x) => x.period === period && x.status === "emitida" && x.snap).map((x) => x.snap!);
  }
  async previred(period: string): Promise<PreviredView> {
    this.require("remuneraciones.ver");
    const p = this.checkPeriod(period);
    const snaps = this.emittedSnaps(p);
    const rows = previredRows(snaps, this.paySettings);
    const notes: PreviredView["notes"] = [];
    if (this.paySettings.mutual == null && rows.some((r) => r.kind === "mutual")) notes.push({ code: null, severity: "aviso", text: "Indica tu mutual (o ISL) en los datos del empleador." });
    const pending = this.workersList.filter((w) => w.active && inPeriod(w, p) && !this.slips.some((x) => x.worker_id === w.id && x.period === p && x.status === "emitida")).map((w) => w.name);
    if (pending.length) notes.push({ code: null, severity: "aviso", text: `Faltan por emitir: ${pending.join(", ")}. El resumen solo suma las liquidaciones emitidas.` });
    const due = this.indicatorsView(p).indicators.previred_due_day;
    return wait({ period: p, rows, total: rows.reduce((a, r) => a + r.total, 0), due_date: dueOn(due ? `${this.shiftPeriod(p, 1)}-${String(due).padStart(2, "0")}` : null).due_date,
      payslips: snaps.length, pending, notes });
  }
  async lre(period: string): Promise<LreExport> {
    this.require("remuneraciones.ver");
    const p = this.checkPeriod(period);
    if (!this.biz.rut) throw new AppError("validacion", "Para el Libro de Remuneraciones falta el RUT del negocio (Mi negocio).");
    const snaps = this.emittedSnaps(p);
    if (!snaps.length) throw new AppError("validacion", "No hay liquidaciones emitidas en este mes.");
    const { rows, warnings } = lreRows(snaps, this.paySettings, p);
    return wait({ file_name: lreFileName(this.biz.rut, p), content: buildLre(rows), rows: rows.length, format: LRE_FORMAT, warnings });
  }
  async exportLre(period: string): Promise<LreExport | null> {
    const e = await this.lre(period);
    const bytes = new Uint8Array([...e.content].map((c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63)));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bytes], { type: "text/csv" }));
    a.download = e.file_name;
    a.click();
    this.log("remuneraciones.lre", "lre", period);
    return e;
  }
  async severance(workerId: number, form: SeveranceForm): Promise<SeveranceView> {
    this.require("remuneraciones.ver");
    const w = this.worker(workerId);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.end_date)) throw new AppError("validacion", "La fecha de término no es una fecha válida.");
    if (!form.cause) throw new AppError("validacion", "Elige la causal de término.");
    const endP = form.end_date.slice(0, 7), prevP = this.shiftPeriod(endP, -1);
    const prev = this.indicatorsView(prevP), cur = this.indicatorsView(endP);
    const [ind, used, saved] = prev.saved ? [prev.indicators, prevP, true] : [cur.indicators, endP, cur.saved];
    const t = w.terms;
    const suggested = t.base_salary + t.items.filter((i) => i.taxable ?? true).reduce((a, i) => a + i.amount, 0);
    const input = {
      rules: { ...(ind.severance ?? {}), uf_e2: ind.params.uf_e2 ?? 0 }, start_date: w.start_date, end_date: form.end_date, cause: form.cause,
      notice_given: form.notice_given, base_172: form.base_172 ?? suggested, vacation_base: form.vacation_base ?? t.base_salary,
      pending_vacation_days_e2: Math.max(form.pending_vacation_days_e2, 0), vacation_taken_days_e2: Math.max(form.vacation_taken_days_e2, 0),
      afc_offset: Math.max(form.afc_offset, 0), deductions: form.deductions,
    };
    const result = computeSeverance(input);
    if (w.is_owner) result.notes.unshift({ code: null, severity: "aviso", text: "El sueldo empresarial no nace de un contrato de trabajo: normalmente no hay finiquito ni indemnizaciones. Confírmalo con tu contador." });
    if (!saved) { result.complete = false; result.notes.unshift({ code: null, severity: "falta", text: "Faltan los indicadores del mes anterior al término (UF y reglas del finiquito)." }); }
    return wait({ worker: structuredClone(w), form: structuredClone(form), input, result, suggested_base: suggested, indicators_period: used, indicators_saved: saved });
  }
  /* ───────────────────────────── Renta anual: F22 ───────────────────────────── */

  private f22Inputs: Record<number, F22Inputs> = {};
  private buildF22(year: number): F22View {
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const acc = new Map<number, F22Acc>();
    const add = (code: number, v: number, src: string) => {
      const a = acc.get(code) ?? { amount: 0, count: 0, source: [] };
      a.amount += v; a.count += 1; if (!a.source.includes(src)) a.source.push(src);
      acc.set(code, a);
    };
    const part = (paid: number, net: number, total: number) => (total > 0 ? Math.round((paid * net) / total) : 0);
    const inYear = (d: string) => d >= from && d <= to;
    for (const s of this.sales) {
      const paid = s.payments.filter((p) => inYear(p.date)).reduce((a, p) => a + p.amount_minor, 0);
      if (!paid) continue;
      add(s.issue_date < from ? 1817 : 1400, part(paid, s.totals.net_minor + s.totals.exempt_minor, s.totals.total_minor), "cobros de ventas");
    }
    for (const c of this.purchases.filter((x) => x.status === "registrada")) {
      const paid = c.payments.filter((p) => inYear(p.date)).reduce((a, p) => a + p.amount_minor, 0);
      if (paid) add(c.issue_date < from ? 1818 : 1409, part(paid, c.totals.net_minor + c.totals.exempt_minor, c.totals.total_minor), "pagos de compras");
    }
    for (const g of this.gastos.filter((x) => x.status === "registrado")) {
      const paid = g.payments.filter((p) => inYear(p.date)).reduce((a, p) => a + p.amount_minor, 0);
      if (paid) add(expenseCode(this.cats.find((c) => c.id === g.category_id)?.name), g.tax > 0 ? part(paid, g.net, g.total) : paid, "pagos de gastos");
    }
    this.seedPayroll();
    const checks: F22View["checks"] = [];
    const emitted = this.slips.filter((x) => x.status === "emitida" && x.snap);
    for (const e of emitted) {
      const legal = e.snap!.result.legal_deductions.reduce((a, l) => a + l.amount, 0);
      if (inYear(e.pay_date!)) add(1411, e.snap!.result.total_earnings - legal, "liquidaciones pagadas");
      if (e.period >= `${year - 1}-12` && e.period <= `${year}-11`) add(1411, legal + e.snap!.result.employer_total, "cotizaciones e impuesto enterados");
    }
    if (emitted.length) checks.push({ code: null, severity: "info", text: "Remuneraciones (1411): líquidos pagados en el año más cotizaciones e impuesto único enterados en el año (los de diciembre se pagan en enero y cuentan para el año siguiente)." });
    const declared: Record<string, number> = {};
    for (const [period, rec] of Object.entries(this.f29s)) {
      if (rec.status === "declarado" && period.startsWith(String(year))) declared[period] = this.buildF29(period).result.codes["62"] ?? 0;
    }
    return assembleF22(year, this.taxProf.regime, this.today, this.f22Inputs[year] ?? structuredClone(EMPTY_F22_INPUTS), acc, declared, checks);
  }
  async f22(year: number): Promise<F22View> { this.require("contabilidad.ver"); return wait(this.buildF22(year), 120); }
  async saveF22Inputs(year: number, inputs: F22Inputs): Promise<F22View> {
    this.require("contabilidad.editar");
    for (const k of Object.keys(inputs.overrides)) if (r17Kind(Number(k)) == null) throw new AppError("validacion", `El código ${k} no es del recuadro 17.`);
    if (inputs.extra.some((l) => r17Kind(l.code) == null)) throw new AppError("validacion", "Cada partida agregada debe tener un código del recuadro 17.");
    if (Object.values(inputs.ppm_factors).some((f) => f < 500_000 || f > 2_000_000)) throw new AppError("validacion", "Los factores de reajuste de los PPM deben estar entre 0,5 y 2.");
    this.f22Inputs[year] = structuredClone(inputs);
    this.log("impuestos.f22", "f22", String(year));
    return wait(this.buildF22(year));
  }

  async discardPayslip(workerId: number, period: string): Promise<PayslipView> {
    this.require("remuneraciones.editar");
    const p = this.checkPeriod(period);
    this.slips = this.slips.filter((x) => !(x.worker_id === workerId && x.period === p && x.status === "borrador"));
    return wait(this.slipView(this.worker(workerId), p, undefined));
  }

  /* ───────────── Análisis y reportes (Fase 12) ───────────── */

  private canDo = (perm: string) => this.perms(this.me()).has(perm);
  private reportFacts(): Facts {
    const live = this.liveSales();
    const prod = (u: string | null) => (u ? this.products.find((p) => p.uid === u) : undefined);
    const { rec, pay } = this.dues();
    return {
      today: this.today,
      sales: live.map((s) => {
        const c = s.customer_uid ? this.customers.find((x) => x.uid === s.customer_uid) : undefined;
        return {
          uid: s.uid, date: s.issue_date, customer_key: s.customer_uid ?? "ocasional", customer: c?.name ?? "Cliente ocasional", rut: c?.rut ?? null,
          net: s.totals.net_minor + s.totals.exempt_minor, tax: s.totals.tax_minor, total: s.totals.total_minor, cost: s.cost_minor,
          lines: s.lines.map((l) => {
            const p = prod(l.product_uid);
            return { product_uid: l.product_uid, sku: p?.sku ?? "", name: p?.name ?? l.description, category: p ? this.catName(p.category_uid) : null, unit: p?.unit ?? "",
              qty: l.qty_milli, net: l.net_minor, cost: Math.round(((l.unit_cost_e4 ?? p?.cost_e4 ?? 0) * l.qty_milli) / 10_000_000) };
          }),
        };
      }),
      // Solo los gastos del negocio: el pago del F29 y el capital de un crédito no son gasto.
      expenses: this.gastos.filter((g) => g.status === "registrado" && this.isCost(g.category_id)).map((g) => {
        const k = this.cats.find((c) => c.id === g.category_id);
        return { date: g.date, category_id: g.category_id, category: k?.name ?? "Otros", behavior: k?.behavior ?? "variable", net: g.net, tax: g.tax, total: g.total };
      }),
      purchases: this.purchases.filter((c) => c.status === "registrada").map((c) => ({
        date: c.issue_date, supplier_key: c.supplier_uid, supplier: this.supplierName(c.supplier_uid), rut: this.suppliers.find((x) => x.uid === c.supplier_uid)?.rut ?? null,
        net: c.totals.net_minor, exempt: c.totals.exempt_minor, tax: c.totals.tax_minor, total: c.totals.total_minor, pending: c.totals.total_minor - this.paidOf(c.payments),
      })),
      products: this.products.filter((p) => p.kind === "producto").map((p) => ({ uid: p.uid, sku: p.sku, name: p.name, category: this.catName(p.category_uid), stock: p.on_hand_milli, unit: p.unit, cost_e4: p.cost_e4 })),
      receivables: rec.map((d) => ({ ...d, issue_date: this.sales.find((s) => `/ventas/${s.uid}` === d.link)?.issue_date ?? d.due_date })),
      payables: pay,
      cash: this.cashMoves().filter((m) => m.status === "vigente" && (m.kind === "cobro" || m.kind === "pago")).map((m) => ({ date: m.date, amount: m.amount_minor })),
      openingCash: this.accs.reduce((a, x) => a + x.opening_minor, 0),
      payroll: this.slips.filter((x) => x.status === "emitida" && x.snap).map((x) => ({ period: x.period, cost: x.snap!.result.employer_cost })),
      imports: this.imps.filter((h) => h.stage !== "anulada").map((h) => ({
        uid: h.uid, number: h.number, supplier: h.supplier_uid ? this.supplierName(h.supplier_uid) : "—", stage: h.stage, date: h.purchase_date ?? h.created_at.slice(0, 10),
        eta: h.eta, currency: h.currency_code, fob: h.fob_minor, landed: h.landed_total_clp ?? h.estimated_landed_clp, units: h.items.reduce((a, i) => a + i.qty_milli, 0),
      })),
    };
  }
  async reportCatalog(): Promise<ReportDef[]> {
    this.require("reportes.ver");
    return wait(reportCatalog(this.canDo));
  }
  async report(params: ReportParams): Promise<Report> {
    this.require("reportes.ver");
    const def = REPORT_DEFS.find((d) => d.id === params.id);
    if (!def) throw new AppError("no_encontrado", "No encontramos ese reporte.");
    for (const p of def.perms) this.require(p);
    const from = params.from || `${this.today.slice(0, 7)}-01`;
    const to = params.to || this.today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new AppError("validacion", "Revisa las fechas del período.");
    if (from > to) throw new AppError("validacion", "La fecha «desde» es posterior a «hasta».");
    if (def.group === "Contabilidad") {
      const r: Report = { id: def.id, title: def.title, description: def.description, from, to, uses_period: def.uses_period, columns: [], rows: [], totals: null, links: [], kpis: [], notes: [], chart: null };
      accountingReport(def.id, r, this.journalRange(from, to), this.journalRange("1900-01-01", to), this.chart, from, to);
      return wait(r, 90);
    }
    return wait(buildReport(def.id, this.reportFacts(), from, to, params.group ?? null, this.canDo), 90);
  }
  async saveReportFile(reportId: string, fileName: string, bytes: Uint8Array): Promise<boolean> {
    this.require("reportes.exportar");
    const type = fileName.endsWith(".csv") ? "text/csv;charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this.log("reporte.exportar", "reporte", reportId);
    return true;
  }
}

/** SHA-256 real del archivo (si el navegador lo permite), igual que el escritorio. */
async function sha256Hex(f: Blob): Promise<string> {
  try {
    const digest = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

const clpText = (v: number) => `$${Math.round(v).toLocaleString("es-CL")}`;
