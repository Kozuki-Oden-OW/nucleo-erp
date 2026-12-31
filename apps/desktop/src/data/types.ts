// Contratos de datos entre la interfaz y el backend (Rust vía Tauri, o el backend de demostración).
// Montos en unidad mínima (*_minor), cantidades en milésimas (qty_milli), proporciones en ppm.
import type { CostSheet } from "./costing";

export type BusinessProfile = "emprendedor" | "negocio" | "empresa";
export type ViewMode = "simple" | "contador";

export interface CompanyInfo {
  uid: string;
  name: string;
  profile: BusinessProfile;
  created_at: string;
}
export interface CreatedCompany {
  company: CompanyInfo;
  recovery_key: string;
}
export interface AppInfo {
  version: string;
  data_dir: string;
  backups_dir: string;
  companies: CompanyInfo[];
  /** "demo" = datos de demostración en memoria (navegador o prueba de usabilidad). */
  mode: "tauri" | "demo";
}
export interface ChainReport {
  entries: number;
  ok: boolean;
  broken_at: number | null;
}
export interface CurrentUser {
  uid: string;
  username: string;
  display_name: string;
  roles: string[];
  permissions: string[];
}
export interface SessionInfo {
  company: CompanyInfo;
  cipher_version: string;
  customers: number;
  audit: ChainReport;
  /** Hay usuarios con contraseña y falta iniciar sesión. */
  login_required: boolean;
  user: CurrentUser | null;
  /** [usuario, nombre visible] de quienes pueden iniciar sesión. */
  login_users: [string, string][];
  /** Minutos sin actividad antes de bloquear (0 = nunca). */
  lock_minutes: number;
}

/* ───── Usuarios y permisos ───── */

export interface UserRow {
  id: number;
  uid: string;
  username: string;
  display_name: string;
  has_password: boolean;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  roles: string[];
}
export interface RoleRow { code: string; name: string; is_system: boolean; permissions: string[] }
export interface PermissionRow { code: string; description: string }
export interface NewUser { username: string; display_name: string; roles: string[]; password?: string }
export interface UserPatch { display_name: string; is_active: boolean; roles: string[] }
export interface SecuritySettings { lock_minutes: number }

/* ───── Numeración y monedas ───── */

export interface SequenceRow { doc_type: string; name: string; prefix: string; next_number: number; width: number; last_used: number }
export interface CurrencyRow { code: string; name: string; decimals: number; symbol: string; last_rate_e6: number | null; last_rate_date: string | null }
export interface RateRow { currency_code: string; rate_date: string; rate_e6: number; note: string | null; created_at: string }

/* ───── Documentos y auditoría ───── */

export interface AttachmentRow {
  id: number;
  uid: string;
  sha256: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  description: string | null;
  created_by: string | null;
  created_at: string;
  links: string[];
}
export interface EntityRef { entity: "cliente" | "proveedor" | "producto" | "cotizacion" | "venta" | "orden_compra" | "compra" | "gasto" | "importacion" | "envio"; uid: string }
export interface AuditRow {
  id: number;
  ts_utc: string;
  user_name: string;
  action: string;
  entity: string;
  entity_id: string | null;
  before_json: string | null;
  after_json: string | null;
  reason: string | null;
}

/* ───── Negocio ───── */

export interface BusinessSettings {
  name: string;
  profile: BusinessProfile;
  /** Datos tributarios opcionales (solo para imprimir en documentos internos). */
  rut: string | null;
  legal_name: string | null;
  activity: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  /** Si las ventas nacen "pendientes de documentación tributaria". */
  documentation_reminder: boolean;
  /** Si los documentos calculan IVA (informativo). Emprendedor sin iniciación: false. */
  tax_enabled: boolean;
  /** Tasa informativa vigente según el paquete normativo cargado (ppm) y su origen. */
  tax_rate_ppm: number | null;
  tax_rule_source: string | null;
  /** Tasa anotada por el usuario (se usa si no hay paquete normativo). */
  tax_rate_user_ppm: number | null;
  /** Logo del negocio (imagen data: PNG, JPG o WebP) para la interfaz y los documentos. */
  logo: string | null;
  /** Color de la interfaz para este negocio; null = el de NÚCLEO. */
  accent: string | null;
}

/* ───── Maestros ───── */

/** Datos opcionales de la ficha del cliente (los que pide una factura y de contacto). */
export interface CustomerProfile {
  /** "persona" o "empresa". */
  kind: "persona" | "empresa";
  trade_name: string | null;
  /** Giro. */
  business_activity: string | null;
  address: string | null;
  commune: string | null;
  city: string | null;
  region: string | null;
  contact_name: string | null;
  /** Correo para recibir facturas. */
  invoice_email: string | null;
  /** Casilla de intercambio para el XML de sus documentos (una o varias, con coma). Al editar: sin mandarla se conserva; vacía la quita. */
  dte_email?: string | null;
  /** Días de crédito habituales (0 = contado). */
  payment_terms_days: number;
  credit_limit_minor: number | null;
  notes: string | null;
  /** Crédito habilitado para este cliente. */
  credit_enabled: boolean;
  /** Condiciones del crédito (pagaré, garantía, forma de pago…). */
  credit_conditions: string | null;
  /** Cliente preferencial (recibe las promociones para preferenciales). */
  preferred: boolean;
  /** Trabaja con orden de compra: al venderle se pide su número para las referencias. */
  requires_po?: boolean;
}
export interface Customer extends CustomerProfile {
  id: number;
  uid: string;
  rut: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  created_at: string;
}
export interface NewCustomer extends Partial<CustomerProfile> {
  name: string;
  rut?: string;
  email?: string;
  phone?: string;
}

/* ───── Condiciones de la venta ───── */

export type SalePayment = "" | "efectivo" | "tarjeta" | "transferencia" | "credito" | "cheque" | "otro";
export interface SaleReference { kind: string; folio: string; date: string | null; note: string | null }
/** Tipo de referencia: del SII, canal común (Mercado Libre…) o propio del negocio ("C:<nombre>"). */
export interface ReferenceKind { code: string; label: string; custom_id: number | null }
export interface Receiver {
  rut: string | null; name: string | null; trade_name: string | null; activity: string | null; address: string | null;
  commune: string | null; city: string | null; region: string | null; email: string | null; phone: string | null; contact: string | null;
  /** «Tipo de compra» del SII (1 = Del Giro … 7 = No corresponde incluir). */
  purchase_kind?: number | null;
  /** «Rut solicita»: persona que pide la factura. */
  requester_rut?: string | null;
}
/** Documento tributario con que sale la venta ("" = sin definir). */
export type SaleDocument = "" | "boleta" | "factura" | "guia";
/** Bloque «Transporte» del documento, como en el SII. */
export interface Transport { rut: string | null; plate: string | null; driver_rut: string | null; driver_name: string | null }
export interface SaleTerms {
  payment: SalePayment;
  card: "debito" | "credito" | null;
  credit_days: number | null;
  due_date: string | null;
  bank: string | null;
  transfer_date: string | null;
  /** N.º de operación, voucher o cheque. */
  operation: string | null;
  references: SaleReference[];
  receiver: Receiver | null;
  document?: SaleDocument;
  /** Guía de despacho: tipo de traslado del SII (1 a 9). */
  transfer_kind?: number | null;
  transport?: Transport | null;
  /** Total con IVA que ya pagó el comprador en una tienda: la venta suma exactamente eso. */
  agreed_total?: number | null;
}
export interface CustomerDetail extends Customer {
  sales_count: number;
  revenue_minor: number;
  receivable_minor: number;
  last_sale_date: string | null;
  avg_days_between: number | null;
  recent: SaleSummary[];
}

export interface Product {
  uid: string;
  sku: string;
  name: string;
  unit: string;
  kind: "producto" | "servicio";
  price_minor: number;
  cost_e4: number;
  on_hand_milli: number;
  min_milli: number;
  taxable: boolean;
  /** Categoría principal (la de los reportes por categoría). */
  category_uid: string | null;
  category: string | null;
  /** Otras categorías del producto, además de la principal. */
  extra_category_uids: string[];
  extra_categories: string[];
  /** Hoja con que se calculó el costo (costo avanzado), si se usó. */
  cost_sheet: CostSheet | null;
  /** Con movimientos de stock, el costo lo mueven las compras y los ajustes. */
  has_movements: boolean;
  /** Qué hacer cuando no hay stock. */
  stock_policy: StockPolicy;
}
/** general = regla del negocio · bloquear = no vender sin stock · vender = vender igual · reservar = apartar y dejar pendiente. */
export type StockPolicy = "general" | "bloquear" | "vender" | "reservar";
export interface ProductCategory {
  uid: string;
  name: string;
  product_count: number;
}
export interface NewProduct {
  sku?: string;
  name: string;
  unit?: string;
  kind: "producto" | "servicio";
  price_minor: number;
  cost_minor?: number;
  taxable?: boolean;
  /** Stock con que parte (milésimas). Solo productos. */
  initial_stock_milli?: number;
  category_uid?: string | null;
  extra_category_uids?: string[] | null;
  cost_sheet?: CostSheet | null;
  stock_policy?: StockPolicy;
}

export interface ProductPatch {
  name: string;
  sku: string;
  unit: string;
  price_minor: number;
  taxable: boolean;
  min_milli: number;
  category_uid?: string | null;
  /** Otras categorías; sin enviar = no cambian. */
  extra_category_uids?: string[] | null;
  /** Nuevo costo en pesos (solo sin movimientos de stock). */
  cost_minor?: number | null;
  cost_sheet?: CostSheet | null;
  stock_policy?: StockPolicy;
}

/** Una línea vendida que falta despachar. */
export interface PendingDispatch {
  id: number;
  sale_uid: string;
  sale_number: string;
  issue_date: string;
  customer: string | null;
  product_uid: string;
  product_name: string;
  sku: string;
  unit: string;
  ordered_milli: number;
  dispatched_milli: number;
  pending_milli: number;
  /** Lo que hay en bodega para este pedido (por orden de llegada). */
  reserved_milli: number;
  /** Lo que falta conseguir. */
  missing_milli: number;
  on_hand_milli: number;
}
export interface WarehouseStockRow { product: Product; on_hand_milli: number }

/* ───── Ventas ───── */

export type QuoteStatus = "borrador" | "enviada" | "aceptada" | "rechazada" | "vencida" | "convertida" | "anulada";
export type CommercialState = "borrador" | "cotizada" | "aceptada" | "efectuada" | "cerrada" | "anulada";
export type PaymentState = "sin_pago" | "abonada" | "pagada";
export type DocumentationState = "no_aplica" | "pendiente" | "documentada";
export type SaleDocType = "VEN" | "FV";

export interface LineInput {
  product_uid: string | null;
  description: string;
  qty_milli: number;
  unit_price_minor: number;
  discount_ppm: number;
  taxable: boolean;
  /** Descripción extendida de la línea (la casilla «Descrip.» del facturador del SII). */
  detail?: string | null;
}
export interface Line extends LineInput {
  line_no: number;
  net_minor: number;
  discount_minor: number;
  unit_cost_e4: number | null;
}
export interface Totals {
  net_minor: number;
  exempt_minor: number;
  discount_minor: number;
  tax_minor: number;
  total_minor: number;
}

export interface DocLink {
  number: string;
  kind: "COT" | "VEN" | "FV" | "PAG" | "REF" | "COM" | "OC";
  uid: string | null;
  label: string;
}

export interface QuoteSummary {
  uid: string;
  number: string;
  customer_name: string;
  issue_date: string;
  valid_until: string | null;
  status: QuoteStatus;
  total_minor: number;
}
export interface QuoteDetail extends QuoteSummary {
  customer_uid: string | null;
  lines: Line[];
  totals: Totals;
  notes: string | null;
  sale_uid: string | null;
  sale_number: string | null;
}
/* ───── La cotización como documento (PDF con plantilla) ───── */

export type QuoteTemplate = "clasica" | "moderna" | "compacta" | "elegante";
/** Condiciones que acompañan a una cotización. */
export interface QuoteTerms { delivery: string; warranty: string; payment: string }
/** Datos del negocio para que el cliente pague por transferencia. */
export interface QuoteBank { show: boolean; holder: string; rut: string; bank: string; account_type: string; account: string; email: string }
/** Enlace para pagar con tarjeta (el «link de pago» de Webpay, por ejemplo): sale como botón en el PDF. */
export interface QuoteCard { show: boolean; url: string; label: string }
/** Colores del documento como `#rrggbb`; vacío = el color del negocio. */
export interface QuoteColors { primary: string; secondary: string }
/** Cómo va la numeración de cotizaciones, contando los archivos de la carpeta. */
export interface QuoteNumbering { prefix: string; width: number; next_number: number; next_label: string; folder_last: number | null }
export interface QuoteDocSettings {
  template: QuoteTemplate;
  /** Carpeta del computador donde se guardan los PDF emitidos. */
  folder: string | null;
  /** La numeración continúa después del número más alto que haya en los archivos de la carpeta. */
  follow_folder: boolean;
  /** Condiciones habituales: se proponen en cada cotización. */
  terms: QuoteTerms;
  contact_note: string;
  footer: string;
  bank: QuoteBank;
  card: QuoteCard;
  colors: QuoteColors;
  /** Escribir el nombre del negocio bajo el logo (sin logo va siempre). */
  show_name: boolean;
}
export interface QuoteEmitted { path: string; file_name: string; folder: string }

export interface QuoteInput {
  customer_uid: string | null;
  prospect_name?: string;
  issue_date: string;
  valid_until: string | null;
  lines: LineInput[];
  notes?: string;
}

/** Un paso del historial de un documento, con quién lo hizo. */
export interface TimelineEntry {
  at: string;
  text: string;
  /** Nombre del usuario de NÚCLEO; «(Claude)» cuando lo hizo Claude con esa sesión. */
  by?: string | null;
}

export interface SaleSummary {
  uid: string;
  doc_type: SaleDocType;
  number: string;
  customer_name: string;
  issue_date: string;
  due_date: string | null;
  commercial_state: CommercialState;
  payment_state: PaymentState;
  documentation_state: DocumentationState;
  total_minor: number;
  paid_minor: number;
  /** Importada como historial: no movió stock ni dinero en NÚCLEO. */
  historical?: boolean;
  /** Quién la hizo (usuario de NÚCLEO; «(Claude)» si la hizo Claude con esa sesión). */
  created_by?: string | null;
  /** Quién firmó en el SII su último documento tributario. */
  issued_by?: string | null;
  /** Es una guía de despacho: no se cobra, la cobra su factura. */
  guide?: boolean;
  /** Factura que cobra esta guía (o esta venta): no se cobra aparte. */
  billed_by?: string | null;
  /** Folios de sus notas de crédito («27», «27, 31»). */
  credit_notes?: string | null;
  /** Venta Full de Mercado Libre: la despacha y la documenta Mercado Libre. */
  ml_full?: boolean;
}
/* ───────── Dinero de una venta anulada (D-SALDO-01) ───────── */
/** Qué pasa con lo cobrado: nunca llegó, se devuelve, queda a favor del cliente o paga otra venta. */
export type MoneyFate = "anular" | "devolver" | "a_favor" | "otra_venta";
export interface VoidMoney { fate: MoneyFate; /** Para «otra_venta». */ to_sale_uid?: string | null }
export interface CreditMove { date: string; kind: "aplicado" | "devuelto" | "repuesto"; amount_minor: number; sale_uid: string | null; sale_number: string | null; refund_number: string | null; note: string | null }
/** Dinero que un cliente pagó y que hoy no paga ninguna venta. */
export interface CustomerBalance {
  uid: string; payment_number: string; payment_date: string; method: string; account: string; account_uid: string;
  /** La venta de donde viene (la anulada o rebajada). */ sale_uid: string; sale_number: string; customer_uid: string | null; customer_name: string;
  amount_minor: number; used_minor: number; left_minor: number; intent: "devolver" | "a_favor"; reason: string | null; created_at: string; moves: CreditMove[];
}
/** Un cobro que la venta tuvo y ya no la paga, con lo que pasó con él. */
export interface FormerPayment { number: string; date: string; amount_minor: number; method: string; account: string; state: "anulado" | "por_devolver" | "a_favor" | "usado"; text: string; /** Lo que todavía se puede decidir de él. */ open_minor: number }
export interface RefundInput { /** Vacío: todo lo que queda. */ amount_minor?: number | null; date: string; method: string; account_uid?: string | null; reference?: string | null }
/* ───────── Notas de crédito (D-NC-01) ───────── */
/** Estado de una nota en el SII; "registro": está en el Registro de Ventas; vacío: solo se anotó a mano. */
export type NoteSiiStatus = "firmado" | "enviado" | "aceptado" | "reparos" | "rechazado" | "registro";
export interface CreditNoteInput {
  sale_uid?: string | null; invoice_folio?: number | null; folio: number; /** AAAA-MM-DD */ issue_date: string; /** Total con IVA; vacío = el total de la factura (la anula). */ total_minor?: number | null; reason?: string | null;
  /** Obligatorio si anula una venta con cobros. */ money?: VoidMoney | null;
}
export interface CreditNoteView {
  uid: string; folio: number; issue_date: string; sale_uid: string; sale_number: string; customer_name: string; kind: "anula" | "descuenta";
  total_minor: number; /** Lo que rebajó de la deuda. */ applied_minor: number; reason: string | null; source: "nucleo" | "registro_sii" | "manual";
  /** Documento que corrige: 33 factura, 34 exenta, 39/41 boleta, y su folio. */ ref_type: number | null; ref_folio: number | null; sii_status: NoteSiiStatus | null;
}
/** Nota de crédito que ya existe en el SII y todavía no tiene efecto en NÚCLEO. */
export interface CreditNoteCandidate {
  folio: number; issue_date: string; total_minor: number; counterpart: string | null; ref_type: number | null; ref_folio: number | null; source: "nucleo" | "registro_sii";
  sale_uid: string | null; sale_number: string | null; kind: "anula" | "descuenta" | null; effect: string; reason: string | null; sii_status: NoteSiiStatus | null;
  /** El SII ya la aceptó: se puede registrar. */ ready: boolean; /** Lo cobrado de la venta que anula: hay que decir qué pasa con él. */ paid_minor: number;
}
export interface CreditNoteDone { note: CreditNoteView; sale: SaleDetail; changes: string[] }
export interface Payment {
  number: string;
  date: string;
  amount_minor: number;
  method: string;
  /** Cuenta de dinero donde quedó (cobros de venta). */
  account?: string;
  account_uid?: string;
  /** Conciliado con un movimiento del banco: no se mueve ni se anula sin deshacerlo. */
  reconciled?: boolean;
  /** Venía de otra venta (anulada o rebajada): su número. */
  from_sale?: string;
}
export interface ExternalRef {
  doc_kind: string | null;
  external_number: string | null;
  issue_date: string | null;
  observation: string | null;
  marked_at: string;
}
export interface SaleDetail extends SaleSummary {
  customer_uid: string | null;
  lines: Line[];
  totals: Totals;
  cost_minor: number;
  payment_method: string | null;
  notes: string | null;
  quote_uid: string | null;
  quote_number: string | null;
  payments: Payment[];
  /** Cobros que tuvo y ya no la pagan: anulados, por devolver, a favor o pasados a otra venta. */
  former_payments: FormerPayment[];
  external_ref: ExternalRef | null;
  void_reason: string | null;
  chain: DocLink[];
  terms: SaleTerms | null;
  timeline: TimelineEntry[];
  /** Productos que faltan despachar. */
  dispatch: PendingDispatch[];
}
export interface SaleInput {
  doc_type: SaleDocType;
  customer_uid: string | null;
  issue_date: string;
  lines: LineInput[];
  notes?: string;
  /** Forma de pago, referencias (OC, HES…) y datos del receptor. */
  terms?: SaleTerms | null;
}
export interface EffectInput {
  mode: "contado" | "credito";
  method: string;
  due_date: string | null;
  /** Cuenta donde entra el dinero; vacío = según el medio (efectivo → caja, otros → banco). */
  account_uid?: string | null;
}
export interface ExternalRefInput {
  doc_kind?: string;
  external_number?: string;
  issue_date?: string;
  observation?: string;
}

/* ───── Compras ───── */

export interface Supplier {
  id: number;
  uid: string;
  rut: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  /** Días de plazo de pago habituales (0 = contado). */
  payment_terms_days: number;
  created_at: string;
}
export interface NewSupplier { name: string; rut?: string; email?: string; phone?: string; payment_terms_days?: number }
export interface SupplierDetail extends Supplier {
  purchases_count: number;
  purchased_minor: number;
  payable_minor: number;
  last_purchase_date: string | null;
  orders: PurchaseOrderSummary[];
  purchases: PurchaseSummary[];
}

export type PoStatus = "borrador" | "emitida" | "parcial" | "recibida" | "anulada";
export interface BuyLineInput {
  product_uid: string | null;
  description: string;
  qty_milli: number;
  unit_cost_minor: number;
  taxable: boolean;
}
export interface PurchaseOrderSummary {
  uid: string;
  number: string;
  supplier_name: string;
  issue_date: string;
  expected_date: string | null;
  status: PoStatus;
  total_minor: number;
}
export interface PoLine extends BuyLineInput { line_no: number; received_milli: number; net_minor: number }
export interface PurchaseOrderDetail extends PurchaseOrderSummary {
  supplier_uid: string;
  lines: PoLine[];
  totals: Totals;
  notes: string | null;
  void_reason: string | null;
  receipts: { number: string; date: string }[];
  purchases: DocLink[];
  timeline: TimelineEntry[];
}
export interface PurchaseOrderInput {
  supplier_uid: string;
  issue_date: string;
  expected_date: string | null;
  lines: BuyLineInput[];
  notes?: string;
}
export interface ReceiveLine { line_no: number; qty_milli: number }

export interface PurchaseSummary {
  uid: string;
  number: string;
  supplier_name: string;
  doc_kind: string | null;
  doc_number: string | null;
  issue_date: string;
  due_date: string | null;
  status: "registrada" | "anulada";
  payment_state: PaymentState;
  total_minor: number;
  paid_minor: number;
}
export interface PurchaseLine extends BuyLineInput { line_no: number; net_minor: number }
export interface PurchaseDetail extends PurchaseSummary {
  supplier_uid: string;
  lines: PurchaseLine[];
  totals: Totals;
  order_uid: string | null;
  order_number: string | null;
  payments: Payment[];
  received_stock: boolean;
  notes: string | null;
  void_reason: string | null;
  timeline: TimelineEntry[];
}
export interface PurchaseInput {
  supplier_uid: string;
  doc_kind?: string;
  doc_number?: string;
  issue_date: string;
  due_date: string | null;
  order_uid: string | null;
  receive_stock: boolean;
  lines: BuyLineInput[];
  notes?: string;
  paid_method: string | null;
  paid_account_uid?: string | null;
}
export interface PriceHistoryRow { supplier_uid: string; supplier_name: string; date: string; document: string; unit_price_minor: number; qty_milli: number }

/* ───── Inventario ───── */

export interface InventorySettings { allow_negative: boolean }
export interface Warehouse {
  uid: string;
  code: string;
  name: string;
  is_default: boolean;
  archived: boolean;
  stock_value_minor: number;
  products_with_stock: number;
}
export type StockStatus = "sin_stock" | "riesgo_quiebre" | "bajo_minimo" | "exceso" | "sin_movimiento" | "ok";
export interface StockAnalysis {
  uid: string;
  sku: string;
  name: string;
  unit: string;
  on_hand_milli: number;
  reserved_milli: number;
  in_purchase_milli: number;
  future_milli: number;
  min_milli: number;
  avg_cost_e4: number;
  stock_value_minor: number;
  sold_milli: number;
  days_with_stock: number;
  velocity_milli: number | null;
  coverage_days: number | null;
  next_arrival: string | null;
  last_movement: string | null;
  status: StockStatus;
  advice: { kind: "comprar" | "no_comprar" | "exceso" | "sin_datos"; quantity_milli: number | null; explanation: string };
}
export interface InventoryOverview {
  window_days: number;
  /** Total invertido: stock × costo promedio (sin IVA). */
  total_value_minor: number;
  /** Valor a precio de venta: stock × precio neto (sin IVA). */
  total_sale_value_minor: number;
  rows: StockAnalysis[];
}
export interface StockByWarehouse { warehouse_uid: string; warehouse_name: string; on_hand_milli: number; avg_cost_e4: number }
export interface KardexRow {
  id: number;
  date: string;
  warehouse_name: string;
  kind: "entrada" | "salida" | "ajuste" | "transferencia_entrada" | "transferencia_salida" | "inicial";
  document: string;
  source_type: string;
  source_uid: string | null;
  qty_milli: number;
  unit_cost_e4: number;
  avg_cost_after_e4: number;
  balance_milli: number;
  reason: string | null;
}
export interface ReorderSettings { safety_days: number; target_coverage_days: number; excess_coverage_days: number; lead_time_days: number | null }
export interface ProductInventory { product: Product; by_warehouse: StockByWarehouse[]; kardex: KardexRow[]; analysis: StockAnalysis | null; settings: ReorderSettings }
export interface StockLineInput { product_uid: string; qty_milli: number }
export interface AdjustmentInput { warehouse_uid: string; date: string; kind: "ajuste" | "conteo"; reason: string; lines: StockLineInput[] }
export interface TransferInput { from_uid: string; to_uid: string; date: string; notes?: string; lines: StockLineInput[] }
export interface StockDocDone { number: string; moved_lines: number }
/** Agregar stock: lo que llegó, con su costo neto (sin IVA). Sin costo se usa el promedio actual. */
export interface StockEntryLineInput { product_uid: string; qty_milli: number; unit_cost_minor: number | null }
export interface StockEntryInput { warehouse_uid: string; date: string; supplier_uid?: string; reference?: string; notes?: string; lines: StockEntryLineInput[] }
export interface StockDocRow { uid: string; number: string; kind: "ingreso" | "ajuste" | "conteo" | "transferencia"; date: string; description: string; lines: number; created_by: string | null }
export interface ReorderInput extends ReorderSettings { min_milli: number }

/* ───── Dinero ───── */

export type AccountKind = "caja" | "banco" | "billetera";
export interface MoneyAccount {
  uid: string;
  kind: AccountKind;
  name: string;
  bank_name: string | null;
  account_label: string | null;
  opening_minor: number;
  opening_date: string | null;
  archived: boolean;
  balance_minor: number;
  /** Dinero de la empresa que tiene o paga otra persona: no es dinero disponible y su saldo es lo
   * que falta rendir (D-BANCO-05). */
  por_rendir?: boolean;
  /** Canal cuyos cobros recibe (D-BANCO-06). */
  channel?: MoneyChannel | null;
}
/** Canal de cobro: lo pagado por Mercado Pago (tienda y Mercado Libre) o por Webpay. */
export type MoneyChannel = "mercadopago" | "transbank";
export interface AccountInput { kind: AccountKind; name: string; bank_name?: string; account_label?: string; opening_minor: number; opening_date?: string; por_rendir?: boolean; channel?: MoneyChannel | "" }
/** Cobro que pasa (o pasaría) a la cuenta de su canal. */
export interface ChannelMove { payment: string; date: string; amount_minor: number; sale: string; sale_uid: string; customer: string; from_account: string; channel: MoneyChannel; origin: string }
export interface MlFee { sale: string; date: string; fee_minor: number; shipping_minor: number }
export interface ChannelReclass { applied: boolean; since: string | null; moves: ChannelMove[]; fees: MlFee[]; created: string[] }
export interface PaymentMoved { payment: string; amount_minor: number; from: string; to: string; sale: string | null }
export interface BalanceAdjustInput { account_uid: string; real_balance_minor: number; date?: string; kind: "comision" | "correccion"; reason?: string }
export interface BalanceAdjusted { account: string; date: string; before_minor: number; real_minor: number; difference_minor: number; kind: "comision" | "correccion"; expense: string | null }
export interface LedgerRow {
  date: string;
  kind: "cobro" | "pago" | "traspaso_entrada" | "traspaso_salida" | "ajuste";
  document: string;
  detail: string;
  amount_minor: number;
  link: string | null;
  status: "vigente" | "anulado";
}
export interface MoneyTransferInput { from_uid: string; to_uid: string; date: string; amount_minor: number; notes?: string }
export interface ExpenseCategory {
  id: number;
  name: string;
  behavior: "fijo" | "variable";
  /** Grupo para ordenar y resumir (ej. «Vehículo y transporte»). */
  group_name: string;
  /** Presupuesto mensual (como se registran los gastos), si se definió. */
  monthly_budget_minor: number | null;
  archived: boolean;
  /** Qué es: gasto del negocio, pago del F29 o capital de un crédito. Los dos últimos bajan el
   * dinero, no la utilidad (D-BANCO-05). */
  nature?: CategoryNature;
}
export type CategoryNature = "gasto" | "impuestos" | "deuda";
export interface CategoryInput {
  id: number | null;
  name: string;
  fixed: boolean;
  group_name: string | null;
  monthly_budget_minor: number | null;
  archived: boolean;
  nature?: CategoryNature;
}
export interface ExpenseInput {
  category_id: number;
  supplier_uid: string | null;
  date: string;
  description: string;
  total_minor: number;
  tax_included: boolean;
  due_date: string | null;
  paid_method: string | null;
  paid_account_uid: string | null;
  notes?: string;
  recurring_id: number | null;
  /** Cantidad en milésimas (vacío = 1). Con `unit_minor`, el total es cantidad × valor. */
  quantity_milli?: number | null;
  unit_minor?: number | null;
}
export interface ExpenseSummary {
  uid: string;
  number: string;
  date: string;
  due_date: string | null;
  category_id: number;
  category: string;
  group_name: string;
  supplier_name: string | null;
  description: string;
  quantity_milli: number;
  unit_minor: number;
  total_minor: number;
  paid_minor: number;
  status: "registrado" | "anulado";
  payment_state: "pagado" | "abonado" | "por_pagar" | "anulado";
}
export interface ExpenseDetail extends ExpenseSummary {
  supplier_uid: string | null;
  net_minor: number;
  tax_minor: number;
  payments: Payment[];
  void_reason: string | null;
  notes: string | null;
  timeline: TimelineEntry[];
}
export interface ExpenseFilter { query?: string; from?: string; to?: string; include_void?: boolean; category_id?: number | null }
export interface InsightMonth {
  month: string;
  sales_net_minor: number;
  sales_count: number;
  cost_minor: number;
  fixed_minor: number;
  variable_minor: number;
  payroll_minor: number;
  profit_minor: number;
}
export interface CategoryInsight {
  id: number;
  name: string;
  group_name: string;
  behavior: "fijo" | "variable";
  avg_month_minor: number;
  this_month_minor: number;
  budget_minor: number | null;
}
/** Resumen de gastos y punto de equilibrio (promedio de los últimos meses completos). */
export interface ExpenseInsights {
  today: string;
  months: InsightMonth[];
  months_used: number;
  partial: boolean;
  current: InsightMonth;
  avg_sales_minor: number;
  avg_sales_count: number;
  avg_ticket_minor: number | null;
  avg_cost_minor: number;
  /** Margen sobre la venta en ppm. */
  margin_ppm: number | null;
  avg_fixed_minor: number;
  avg_variable_minor: number;
  avg_payroll_minor: number;
  avg_expenses_minor: number;
  break_even_minor: number | null;
  coverage_ppm: number | null;
  avg_profit_minor: number;
  recurring_month_minor: number;
  cash_minor: number;
  payables_30d_minor: number;
  tax_ppm: number | null;
  categories: CategoryInsight[];
  sales_visible: boolean;
  payroll_included: boolean;
  notes: string[];
}
export type Frequency = "semanal" | "mensual" | "bimestral" | "trimestral" | "anual";
export interface Recurring {
  id: number;
  direction: "ingreso" | "egreso";
  description: string;
  category_id: number | null;
  category: string | null;
  amount_minor: number;
  frequency: Frequency;
  day_of_period: number | null;
  starts_on: string;
  ends_on: string | null;
  active: boolean;
}
export interface RecurringInput extends Omit<Recurring, "id" | "category"> { id: number | null }
export interface Aging { current_minor: number; d1_30_minor: number; d31_60_minor: number; d61_90_minor: number; d90_plus_minor: number }
export interface WeekFlow { start: string; end: string; opening_minor: number; inflow_minor: number; outflow_minor: number; closing_minor: number }
export interface DueRow { kind: "cobro" | "pago"; due_date: string; party: string; document: string; link: string; amount_minor: number; pending_minor: number }
export interface CalendarItem {
  date: string;
  kind: "cobro" | "pago" | "ingreso_recurrente" | "egreso_recurrente";
  label: string;
  party: string;
  amount_minor: number;
  link: string | null;
  overdue: boolean;
}
export interface MoneyOverview {
  today: string;
  accounts: MoneyAccount[];
  cash_minor: number;
  receivable_minor: number;
  receivable_overdue_minor: number;
  receivable_aging: Aging;
  payable_minor: number;
  payable_overdue_minor: number;
  payable_aging: Aging;
  next30_in_minor: number;
  next30_out_minor: number;
  in30_minor: number;
  projection: WeekFlow[];
  shortfall_week: string | null;
  lowest_minor: number;
  receivables: DueRow[];
  payables: DueRow[];
  /** Saldo de las cuentas por rendir (no está en `cash_minor`). */
  por_rendir_minor?: number;
}

/* ───── COMEX ───── */

export type ImportStage =
  | "cotizacion" | "ordenada" | "pagada" | "produccion" | "lista_despacho" | "embarcada" | "en_transito"
  | "arribada" | "internacion" | "transporte_local" | "recibida" | "cerrada" | "anulada";
export type TransportMode = "maritimo" | "aereo" | "terrestre" | "courier" | "multimodal";
export interface IncotermDef {
  code: string;
  version: string;
  name: string;
  content: {
    grupo: string; transporte: string; entrega: string; riesgo: string;
    vendedor: string[]; comprador: string[]; agregar: string[]; nota: string;
  };
  source: string;
}
export interface ImportSummary {
  uid: string;
  number: string;
  supplier_name: string | null;
  stage: ImportStage;
  incoterm: string | null;
  transport_mode: TransportMode | null;
  currency_code: string;
  fob_minor: number | null;
  eta: string | null;
  eta_changes: number;
  eta_shift_days: number;
  landed_total_clp: number | null;
  estimated_landed_clp: number | null;
  items: number;
  created_at: string;
}
export interface ImportItemRow {
  id: number;
  product_uid: string | null;
  sku: string | null;
  description: string;
  qty_milli: number;
  received_milli: number;
  unit_price_minor: number;
  weight_g: number | null;
  volume_cm3: number | null;
  duty_ppm: number | null;
  hs_code: string | null;
  landed_unit_cost_e4: number | null;
  estimated_unit_cost_e4: number | null;
}
export interface ImportCost {
  id: number;
  kind: import("./comex").CostKind;
  description: string | null;
  supplier_uid: string | null;
  supplier_name: string | null;
  currency_code: string;
  currency_decimals: number;
  amount_minor: number;
  rate_e6: number | null;
  is_estimate: boolean;
  recoverable_tax: boolean;
  allocation_basis: import("./comex").Basis | null;
  status: "vigente" | "anulado";
  document_ref: string | null;
  cost_date: string | null;
  created_at: string;
  payable_due: string | null;
  payable_amount_minor: number | null;
  payable_paid_minor: number | null;
  amount_clp: number;
  payments: Payment[];
}
export interface StageChange { from_stage: ImportStage | null; to_stage: ImportStage; changed_at: string; changed_by: string | null; note: string | null }
export interface EtaChange { old_eta: string | null; new_eta: string; reason: string | null; changed_at: string; changed_by: string | null }
export interface ImportDetail {
  uid: string;
  number: string;
  supplier_uid: string | null;
  supplier_name: string | null;
  incoterm: string | null;
  incoterm_version: string | null;
  transport_mode: TransportMode | null;
  origin_country: string | null;
  origin_port: string | null;
  destination_port: string | null;
  currency_code: string;
  currency_decimals: number;
  rate_e6: number | null;
  stage: ImportStage;
  purchase_date: string | null;
  production_eta: string | null;
  shipment_date: string | null;
  eta: string | null;
  arrival_date: string | null;
  reception_date: string | null;
  allocation_basis: import("./comex").Basis;
  vat_ppm: number | null;
  vat_recoverable: boolean;
  /** Seguro teórico (ppm de la mercadería) para el valor aduanero, si no se contrató seguro. */
  notional_insurance_ppm: number | null;
  /** Flete según el AWB o BL (moneda de la importación), solo para el valor aduanero. */
  transport_freight_minor: number | null;
  fob_minor: number | null;
  landed_total_clp: number | null;
  estimated_landed_clp: number | null;
  estimated_at: string | null;
  notes: string | null;
  void_reason: string | null;
  created_at: string;
  items: ImportItemRow[];
  costs: ImportCost[];
  calc: import("./comex").LandedResult;
  has_estimates: boolean;
  editable: boolean;
  receivable: boolean;
  stage_history: StageChange[];
  eta_history: EtaChange[];
  receipts: { number: string; date: string }[];
  incoterm_info: IncotermDef | null;
  timeline: TimelineEntry[];
}
export interface ImportItemInput {
  product_uid: string | null;
  description: string;
  qty_milli: number;
  unit_price_minor: number;
  weight_g: number | null;
  volume_cm3: number | null;
  duty_ppm: number | null;
  hs_code: string | null;
}
export interface ImportInput {
  supplier_uid: string | null;
  incoterm: string | null;
  transport_mode: TransportMode | null;
  origin_country: string | null;
  origin_port: string | null;
  destination_port: string | null;
  currency_code: string;
  rate_e6: number | null;
  purchase_date: string | null;
  production_eta: string | null;
  shipment_date: string | null;
  eta: string | null;
  arrival_date: string | null;
  allocation_basis: import("./comex").Basis;
  vat_ppm: number | null;
  vat_recoverable: boolean;
  notional_insurance_ppm?: number | null;
  transport_freight_minor?: number | null;
  notes: string | null;
  items: ImportItemInput[];
}
export interface ImportCostInput {
  kind: import("./comex").CostKind;
  description: string | null;
  supplier_uid: string | null;
  currency_code: string;
  amount_minor: number;
  rate_e6: number | null;
  is_estimate: boolean;
  recoverable_tax: boolean;
  allocation_basis: import("./comex").Basis | null;
  document_ref: string | null;
  cost_date: string | null;
  /** Solo costos reales. */
  payment: "por_pagar" | "pagado" | "no_registrar" | null;
  due_date: string | null;
  paid_method: string | null;
  paid_account_uid: string | null;
}
export interface ImportReceiveLine { item_id: number; qty_milli: number }

/* ───── Dashboard ───── */

export interface Dashboard {
  today_sales_minor: number;
  today_sales_count: number;
  month_sales_minor: number;
  month_prev_sales_minor: number;
  month_expenses_minor: number;
  month_profit_minor: number;
  receivable_minor: number;
  receivable_overdue_minor: number;
  payable_minor: number;
  cash_minor: number;
  tax_estimate_minor: number | null;
  low_stock: { uid: string; name: string; on_hand_milli: number; min_milli: number }[];
  pending_documentation: number;
  upcoming_payments: { label: string; date: string; amount_minor: number; kind: "cobro" | "pago" }[];
  series: { month: string; sales_minor: number; margin_minor: number }[];
  today_profit_minor: number;
  today_customers: number;
  month_net_minor: number;
  month_margin_ppm: number | null;
  month_purchases_minor: number;
  month_prev_same_minor: number;
  /** Este mes: venta neta de mercadería vendida sin costo (la utilidad queda inflada en ese monto) y qué productos son (D-COSTO-01). */
  month_uncosted_net_minor?: number;
  month_uncosted?: string[];
  /** Cuentas por rendir con saldo: dinero de la empresa que tiene otra persona (no está en el
   * dinero disponible). */
  por_rendir?: { uid: string; name: string; balance_minor: number }[];
  alerts: AlertItem[];
}

/* ───── Alertas e inteligencia (Fase 12 B y C) ───── */

export type AlertKind =
  | "caja_negativa" | "cobros_vencidos" | "pagos_vencidos" | "pagos_proximos" | "sin_stock" | "bajo_minimo" | "margen_bajo"
  | "alza_precios" | "detenidos" | "clientes_riesgo" | "importaciones" | "presupuesto" | "documentar" | "notas_credito" | "saldos_clientes" | "calibraciones";
export interface AlertLine { label: string; value: string; href: string | null }
export interface AlertItem {
  kind: AlertKind; severity: "alta" | "media" | "info"; title: string; detail: string; count: number;
  amount_minor: number | null; href: string; action: string; lines: AlertLine[];
}
export interface AlertSettings { disabled: AlertKind[]; idle_days: number; due_soon_days: number; price_rise_pct: number; low_margin_pct: number }
export type ProductQuadrant = "estrella" | "volumen" | "oportunidad" | "revisar" | "sin_ventas" | "sin_datos";
export interface ProductInsight {
  uid: string; sku: string; name: string; category: string | null; unit: string; is_service: boolean;
  qty_milli: number; net_minor: number; cost_minor: number; margin_minor: number; margin_ppm: number | null;
  prev_net_minor: number; growth_ppm: number | null; sales_count: number; last_sale: string | null; days_since_sale: number | null;
  on_hand_milli: number; stock_value_minor: number; abc: "A" | "B" | "C" | ""; quadrant: ProductQuadrant;
  idle: boolean; low_margin: boolean; growing: boolean; falling: boolean; explanation: string;
}
export interface ProductInsights {
  from: string; to: string; window_days: number; costs_visible: boolean; idle_days: number; low_margin_pct: number;
  total_net_minor: number; total_margin_minor: number; idle_value_minor: number; rows: ProductInsight[];
}
export interface TrendPoint { month: string; qty_milli: number; net_minor: number; cost_minor: number }
export type CustomerState = "nuevo" | "activo" | "en_riesgo" | "perdido" | "ocasional" | "sin_compras";
export interface CustomerInsight {
  uid: string; name: string; rut: string | null; purchases: number; first_purchase: string | null; last_purchase: string | null;
  days_since: number | null; avg_interval_days: number | null; net_12m_minor: number; margin_12m_minor: number; purchases_12m: number;
  avg_ticket_minor: number; pending_minor: number; overdue_minor: number; abc: "A" | "B" | "C" | ""; state: CustomerState; explanation: string;
}
export interface CustomerInsights { costs_visible: boolean; total_net_12m_minor: number; top_share_ppm: number; rows: CustomerInsight[] }

/* ───── Conciliación bancaria ───── */

export interface StatementLineInput {
  date: string; description: string; reference: string | null; amount_minor: number; balance_minor: number | null;
  /** Quién transfirió o a quién se le pagó, y el comentario de la transferencia, si el banco los entrega. */
  counterparty_rut?: string | null; counterparty_name?: string | null; comment?: string | null;
}
/** Un movimiento del banco que NÚCLEO concilió solo; `new`: llegó en esta importación. */
export interface AutoMatch { line_uid: string; date: string; description: string; amount_minor: number; action: "vincular" | "vincular_traspaso"; target_uid: string; label: string; new: boolean }
export interface ImportStatementResult { statement_uid: string; added: number; duplicates: number; auto_matched: number; matches: AutoMatch[] }
export type ReconcileKind = "vincular" | "vincular_traspaso" | "cobrar" | "cobrar_varias" | "pagar_compra" | "pagar_gasto" | "gasto" | "traspaso" | "ignorar" | "deshacer";
export interface BankSuggestion {
  action: ReconcileKind; target_uid: string | null; label: string; detail: string; score: number; category_id: number | null; category: string | null;
  /** Regla de conciliación que la propone o la refuerza. */
  rule?: string | null; tax_included?: boolean | null; note?: string | null;
  /** Abono de Transbank: la comisión que descontó, según los cobros por Webpay que cubre. */ fee_minor?: number;
}
/** Quién es la contraparte de un movimiento según las fichas de NÚCLEO. */
export interface KnownParty { kind: "cliente" | "proveedor"; uid: string; name: string; by_rut: boolean }
export interface StatementLineView {
  uid: string; date: string; description: string; reference: string | null; amount_minor: number; balance_minor: number | null;
  status: "pendiente" | "conciliado" | "ignorado"; matched: { kind: "pago" | "traspaso"; label: string; link: string | null } | null; note: string | null; suggestions: BankSuggestion[];
  counterparty_rut?: string | null; counterparty_name?: string | null; comment?: string | null;
  party?: KnownParty; /** Lo que conviene saber y ninguna sugerencia dice. */ hints?: string[];
}
export type BankRuleAction = "cliente" | "proveedor" | "gasto" | "traspaso" | "ignorar";
export type BankRuleDirection = "abono" | "cargo" | "ambos";
/** «Cuando la glosa diga X (o el RUT sea Y), es tal cliente, proveedor, gasto, traspaso o se ignora». */
export interface BankRule {
  uid: string; name: string; pattern: string; rut: string | null; direction: BankRuleDirection; action: BankRuleAction;
  customer_uid: string | null; supplier_uid: string | null; category_id: number | null; account_uid: string | null;
  /** A qué lleva, en palabras. */
  target: string; tax_included: boolean | null; note: string | null; origin: "manual" | "aprendida"; hits: number; last_hit_at: string | null; active: boolean;
  /** Por qué NÚCLEO no la aplica: propone un traspaso con un cliente o proveedor. */ conflict?: string;
}
export interface BankRuleInput {
  name?: string; pattern: string; rut?: string | null; direction: BankRuleDirection; action: BankRuleAction;
  customer_uid?: string | null; supplier_uid?: string | null; category_id?: number | null; account_uid?: string | null;
  tax_included?: boolean | null; note?: string | null; active?: boolean | null;
  /** Es un traspaso aunque ese RUT o nombre sea un cliente o proveedor. */ explicit?: boolean;
}
export interface ReconciliationView {
  account: MoneyAccount;
  statements: { uid: string; file_name: string | null; period_from: string | null; period_to: string | null; lines: number; imported_at: string }[];
  lines: StatementLineView[]; statement_balance_minor: number | null; statement_date: string | null; nucleo_balance_minor: number | null;
  pending: number; reconciled: number; ignored: number; unmatched: { date: string; document: string; detail: string; amount_minor: number; link: string | null }[];
}
/** Una parte de un abono que paga varias ventas. */
export interface ReconcilePart { sale_uid: string; amount_minor: number }
export interface ReconcileAction { kind: ReconcileKind; /** Solo «cobrar_varias»: cada venta con su monto; la suma es el abono. */ parts?: ReconcilePart[]; target_uid?: string | null; category_id?: number | null; description?: string | null; tax_included?: boolean | null; supplier_uid?: string | null; note?: string | null; /** «traspaso»: lo es aunque la contraparte sea cliente o proveedor. */ explicit?: boolean; /** «traspaso» desde Transbank: la comisión que descontó. */ fee_minor?: number | null }

/* ───── Contabilidad (Fase 10) ───── */

export type AccountNature = "activo" | "pasivo" | "patrimonio" | "ingreso" | "gasto";
export interface LedgerAccount { code: string; name: string; simple_name: string | null; nature: AccountNature; postable: boolean; parent_code: string | null; archived: boolean; level: number }
export interface LedgerAccountInput { code?: string; parent_code?: string; name: string; simple_name?: string }
export interface AccountingMap { concepts: Record<string, string>; groups: Record<string, string> }
export interface EntryLine { account_code: string; account_name: string; debit_minor: number; credit_minor: number; memo: string | null }
export interface JournalEntry {
  key: string; date: string; reference: string; description: string; origin: "automatico" | "manual" | "apertura" | "cierre";
  source_type: string | null; link: string | null; status: "calculado" | "contabilizado" | "reversado"; lines: EntryLine[];
}
export interface ManualEntryInput { date: string; description: string; lines: { account_code: string; debit_minor: number; credit_minor: number; memo?: string | null }[] }
export interface PeriodRow {
  period: string; status: "abierto" | "cerrado"; entries: number; debit_minor: number; changed: boolean; current_debit_minor: number;
  closed_at: string | null; closed_by: string | null;
}

/* ───── Búsqueda global ───── */

export interface SearchHit {
  kind: "cliente" | "proveedor" | "producto" | "venta" | "cotizacion" | "orden_compra" | "documento";
  uid: string;
  title: string;
  subtitle: string;
}

/* ───── Respaldos ───── */

export interface BackupDone {
  path: string;
  file_name: string;
  size_bytes: number;
  verified: boolean;
  manifest: { created_at: string; counts: Record<string, number>; schema_version: number };
}

/* ───────────────────────────── Impuestos: F29 ───────────────────────────── */

export type TaxRegime = "14d3" | "14d8" | "14a";
export interface TaxProfile {
  regime: TaxRegime;
  /** Tasa de PPM de la empresa en ppm de los ingresos (0,25 % = 2.500). */
  ppm_rate_ppm: number | null;
  utm_decimals: number | null;
  due_day: number | null;
  common_use_ppm: number | null;
}
export interface F29Inputs {
  remnant_amount?: number | null;
  utm_prev?: number | null;
  utm_cur?: number | null;
  ppm_loss?: boolean;
  ppm_credit?: number;
  ppm_base_override?: number | null;
  common_use_ppm?: number | null;
  manual?: Record<string, number>;
}
export interface TaxDocLine {
  origin: "rcv" | "manual" | "nucleo";
  id: number | null;
  direction: "venta" | "compra";
  sii_type: number;
  folio: string | null;
  issue_date: string | null;
  counterpart: string | null;
  count: number;
  exempt_minor: number;
  net_minor: number;
  tax_minor: number;
  tax_non_rec_minor: number;
  common_use_tax_minor: number;
  kind: import("./f29").PurchaseKind | null;
  not_of_business: boolean;
  reference: string | null;
}
export interface F29Source { direction: "venta" | "compra"; source: "rcv" | "nucleo"; file_name: string | null; imported_at: string | null; rows: number }
export interface F29View {
  period: string;
  status: "borrador" | "declarado";
  profile: TaxProfile;
  inputs: F29Inputs;
  remnant_suggested: number | null;
  remnant_from: string | null;
  sources: F29Source[];
  docs: TaxDocLine[];
  result: import("./f29").F29Result;
  checks: import("./f29").F29Note[];
  declared: { declared_77: number; declared_91: number; folio: string | null; at: string | null } | null;
  due_date: string | null;
  /** El día configurado caía en sábado, domingo o feriado: `due_date` ya viene corrido y aquí queda el original. */
  due_moved_from?: string | null;
  periods: { period: string; status: string; declared_91: number | null }[];
  /** Impuesto único de las liquidaciones emitidas pagadas en el mes (código 48). */
  payroll_tax: { payslips: number; amount: number; applied: boolean } | null;
}
export interface TaxDocInput {
  direction: "venta" | "compra";
  sii_type: number;
  folio: string | null;
  issue_date: string | null;
  counterpart_rut: string | null;
  counterpart_name: string | null;
  doc_count?: number | null;
  exempt_minor: number;
  net_minor: number;
  tax_minor: number;
  purchase_kind?: import("./f29").PurchaseKind | null;
  not_of_business?: boolean;
  note?: string | null;
}
export interface RcvImportReport { rows: number; skipped: string[]; other_period: number; view: F29View }

/* ───────────────────────────── Remuneraciones (Fase 10, hito B) ───────────────────────────── */

export interface AfpRate { name: string; rate_ppm: number }
/** Indicadores del mes (Previred y SII): parámetros de la liquidación y tasas de las AFP. */
export interface PayrollIndicators {
  params: import("./payroll").PayrollParams;
  afp: AfpRate[];
  previred_due_day?: number | null;
  severance?: import("./severance").SeveranceRules;
}
export interface IndicatorsView {
  period: string;
  indicators: PayrollIndicators;
  source: string | null;
  saved: boolean;
  from_period: string | null;
  updated_at: string | null;
}
export type ContractType = "indefinido" | "plazo_fijo" | "sin_contrato";
export interface PayTerms {
  contract: ContractType;
  base_salary: number;
  weekly_hours: number | null;
  gratification: "ninguna" | "art50" | "fija";
  gratification_amount: number;
  overtime_surcharge_ppm: number | null;
  afp: string | null;
  health: "fonasa" | "isapre" | "ninguna";
  health_name: string | null;
  isapre_plan_uf_e4: number | null;
  isapre_plan_clp: number | null;
  afc: boolean;
  employer_contrib: boolean;
  accident: boolean;
  items: import("./payroll").EarningItem[];
  deductions: import("./payroll").DeductionItem[];
  family_loads: number;
  invalid_loads: number;
  allowance_income: number | null;
  apv: import("./payroll").Apv | null;
  region: number | null;
  comuna: number | null;
  jornada: number | null;
  disability: number;
  pensioner: boolean;
  young_subsidy: boolean;
  health_lre_code: number | null;
  end_cause: import("./severance").Cause | null;
}
export interface Worker {
  id: number;
  rut: string;
  name: string;
  is_owner: boolean;
  position: string | null;
  start_date: string;
  end_date: string | null;
  active: boolean;
  terms: PayTerms;
}
export type WorkerInput = Omit<Worker, "id">;
export interface PayslipMonth {
  days: number | null;
  overtime_hours_e2: number;
  items: import("./payroll").EarningItem[];
  deductions: import("./payroll").DeductionItem[];
  advance: number;
}
export type PayslipStatus = "nueva" | "borrador" | "emitida" | "anulada";
export interface PayslipView {
  id: number | null;
  period: string;
  status: PayslipStatus;
  worker: Worker;
  month: PayslipMonth;
  days_suggested: number;
  input: import("./payroll").PayslipInput;
  result: import("./payroll").PayslipResult;
  indicators_saved: boolean;
  indicators_source: string | null;
  pay_date: string | null;
  default_pay_date: string;
  emitted_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
}
export interface PayrollRow {
  worker: Worker;
  payslip_id: number | null;
  status: Exclude<PayslipStatus, "anulada">;
  pay_date: string | null;
  total_earnings: number;
  tax: number;
  to_pay: number;
  employer_cost: number;
  complete: boolean;
}
export interface PayrollView {
  period: string;
  indicators_saved: boolean;
  indicators_from: string | null;
  rows: PayrollRow[];
  voided: number;
  total_to_pay: number;
  total_tax: number;
  total_employer_cost: number;
}

export interface PayrollSettings { ccaf: number; mutual: number | null; region: number | null; comuna: number | null }
export interface PreviredRow { institution: string; kind: "afp" | "apv" | "salud" | "afc" | "seguro_social" | "mutual" | "asignacion" | "otro"; worker: number; employer: number; total: number }
export interface PreviredView {
  period: string; rows: PreviredRow[]; total: number; due_date: string | null; payslips: number; pending: string[];
  notes: import("./f29").F29Note[];
}
export interface LreExport { file_name: string; content: string; rows: number; format: string; warnings: string[] }
export interface SeveranceForm {
  end_date: string; cause: import("./severance").Cause | null; notice_given: boolean; base_172: number | null; vacation_base: number | null;
  pending_vacation_days_e2: number; vacation_taken_days_e2: number; afc_offset: number; deductions: import("./payroll").DeductionItem[];
}
export interface SeveranceView {
  worker: Worker; form: SeveranceForm; input: import("./severance").SeveranceInput; result: import("./severance").SeveranceResult;
  suggested_base: number; indicators_period: string; indicators_saved: boolean;
}

/* ───────────────────────────── Renta anual: F22 (Fase 10, hito C) ───────────────────────────── */

export interface F22Inputs {
  params: import("./f22").F22Params;
  incentive: boolean;
  art21: number;
  rebates: number;
  registers: import("./f22").Registers;
  overrides: Record<string, number>;
  extra: import("./f22").F22Line[];
  ppm_factors: Record<string, number>;
  ppm_overrides: Record<string, number>;
}
export interface F22DerivedLine { code: number; label: string; amount: number; count: number; source: string; used: number; overridden: boolean }
export interface F22PpmRow { period: string; amount: number | null; source: "declarado" | "manual" | "sin_dato"; factor_e6: number | null }
export interface F22View {
  year: number; tax_year: number; regime: string; in_progress: boolean; inputs: F22Inputs; derived: F22DerivedLine[]; ppm: F22PpmRow[];
  input: import("./f22").F22Input; result: import("./f22").F22Result; without_incentive: import("./f22").F22Result | null;
  checks: import("./f29").F29Note[]; status: string;
}

/* ───── Análisis y reportes (Fase 12) ───── */

/** text · money · qty (milésimas) · pct (ppm) · int · date · month · ratio (centésimas) · days · rut · fx (centavos de otra moneda) */
export type ReportColumnKind = "text" | "money" | "qty" | "pct" | "int" | "date" | "month" | "ratio" | "days" | "rut" | "fx";
export type ReportCell = number | string | null;
export interface ReportColumn { key: string; label: string; kind: ReportColumnKind }
export interface ReportKpi { label: string; value: number; kind: ReportColumnKind; tone: "success" | "warning" | "danger" | null }
export interface Report {
  id: string;
  title: string;
  description: string;
  from: string;
  to: string;
  uses_period: boolean;
  columns: ReportColumn[];
  rows: ReportCell[][];
  totals: ReportCell[] | null;
  links: (string | null)[];
  kpis: ReportKpi[];
  notes: string[];
  chart: { label: number; series: number[] } | null;
}
export interface ReportDef {
  id: string;
  group: string;
  title: string;
  description: string;
  uses_period: boolean;
  groupings: [string, string][];
  available: boolean;
}
export interface ReportParams { id: string; from?: string | null; to?: string | null; group?: string | null }

/* ───── Descuentos y promociones ───── */

export type PromoKind = "pack" | "cantidad" | "lleva_paga" | "cliente" | "preferencial";
export interface PromoItem { product_uid: string; qty_milli: number }
export interface PromoTier { min_milli: number; pct_ppm: number }
export interface PromoRule {
  items: PromoItem[];
  category_uid: string | null;
  all_products: boolean;
  /** Pack: precio total neto. */
  pack_price_minor: number | null;
  pct_ppm: number | null;
  tiers: PromoTier[];
  /** Por cantidad: suma las unidades de todos los productos del alcance. */
  mixed: boolean;
  buy: number;
  pay: number;
  customer_uids: string[];
}
export interface PromoProduct { uid: string; sku: string; name: string; unit: string; price_minor: number; cost_e4: number; qty_milli: number }
export type PromoStatus = "activa" | "programada" | "vencida" | "pausada";
export interface Promotion {
  uid: string;
  name: string;
  kind: PromoKind;
  rule: PromoRule;
  starts_on: string | null;
  ends_on: string | null;
  active: boolean;
  status: PromoStatus;
  notes: string | null;
  created_at: string;
  products: PromoProduct[];
  category: string | null;
  category_product_uids: string[];
  customers: { uid: string; name: string }[];
}
export interface PromotionInput {
  name: string;
  kind: PromoKind;
  rule: PromoRule;
  starts_on?: string | null;
  ends_on?: string | null;
  active?: boolean;
  notes?: string | null;
}

/* ───── Envíos ───── */

export type ShipmentStatus = "no_despachado" | "en_camino" | "entregado" | "no_entregado" | "anulado";
export interface Shipment {
  uid: string;
  /** Cuándo y por qué se anuló, si se registró de más. */
  voided_at: string | null;
  void_reason: string | null;
  /** Sigue abierto, pero la venta ya tiene otro que cuenta: el número de ese. */
  spare_of?: string;
  /** Es otro paquete de la misma venta: cuenta aparte. */
  extra?: boolean;
  /** Lo que va en el paquete, breve: «10 x RC-51H · 2 x RC-5+ Con sonda» (de la venta o del contenido declarado). */
  products?: string | null;
  number: string;
  sale_uid: string | null;
  sale_number: string | null;
  customer_uid: string | null;
  customer_name: string | null;
  carrier: string | null;
  tracking: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  address: string | null;
  commune: string | null;
  city: string | null;
  region: string | null;
  shipped_on: string | null;
  delivered_on: string | null;
  /** Cuándo se dejó en el punto del courier (un Punto Blue Express, por ejemplo). */
  dropped_on: string | null;
  status: ShipmentStatus;
  notes: string | null;
  email: string | null;
  street: string | null;
  street_number: string | null;
  unit: string | null;
  reference: string | null;
  /** "domicilio" o "punto" (retiro en un punto del courier). */
  delivery_mode: "domicilio" | "punto" | null;
  origin_point: string | null;
  service: string | null;
  content: string | null;
  declared_value_minor: number | null;
  size: ShipmentSize | null;
  weight_g: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  /** Se declaró que no contiene mercancías peligrosas. */
  no_dangerous: boolean;
  /** Lo que cobró el courier y el n.º de transacción. */
  cost_minor: number | null;
  payment_ref: string | null;
  created_at: string;
  updated_at: string | null;
}
export type ShipmentSize = "XS" | "S" | "M" | "L";
export interface ShipmentInput {
  /** Es otro paquete de la misma venta (no reemplaza al que ya tiene). */
  extra?: boolean;
  sale_uid?: string | null;
  customer_uid?: string | null;
  carrier?: string | null;
  tracking?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  address?: string | null;
  commune?: string | null;
  city?: string | null;
  region?: string | null;
  shipped_on?: string | null;
  delivered_on?: string | null;
  dropped_on?: string | null;
  /** Uno de los cuatro estados, o "en_punto": «ya lo dejé en el punto del courier» (queda la fecha; sin fecha, hoy). */
  status: ShipmentStatus | "en_punto";
  notes?: string | null;
  email?: string | null;
  street?: string | null;
  street_number?: string | null;
  unit?: string | null;
  reference?: string | null;
  /** "domicilio" o "punto" (retiro en un punto del courier). */
  delivery_mode?: "domicilio" | "punto" | null;
  origin_point?: string | null;
  service?: string | null;
  content?: string | null;
  declared_value_minor?: number | null;
  size?: ShipmentSize | null;
  weight_g?: number | null;
  length_cm?: number | null;
  width_cm?: number | null;
  height_cm?: number | null;
  /** Se declaró que no contiene mercancías peligrosas. */
  no_dangerous?: boolean;
  /** Lo que cobró el courier y el n.º de transacción. */
  cost_minor?: number | null;
  payment_ref?: string | null;
}

/* ───── Crédito a clientes ───── */

export type CreditDocStatus = "pendiente" | "recibido" | "verificado" | "no_aplica";
export interface CreditDoc {
  kind: string;
  label: string;
  /** Dónde se obtiene o quién lo entrega. */
  source: string;
  /** Cómo verificarlo. */
  verify: string;
  /** Qué mirar. */
  look_for: string;
  company_only: boolean;
  fresh_days: number;
  status: CreditDocStatus;
  attachment_uid: string | null;
  file_name: string | null;
  issued_on: string | null;
  verified_on: string | null;
  note: string | null;
  /** La fecha del documento supera la vigencia sugerida. */
  stale: boolean;
}
export interface CustomerCredit {
  enabled: boolean;
  days: number;
  limit_minor: number | null;
  conditions: string | null;
  debt_minor: number;
  overdue_minor: number;
  available_minor: number | null;
  docs: CreditDoc[];
  docs_ready: number;
  docs_applicable: number;
  advice: string[];
}
export interface CreditDocInput {
  status: CreditDocStatus;
  attachment_uid?: string | null;
  issued_on?: string | null;
  verified_on?: string | null;
  note?: string | null;
}

/* ───── Ventas históricas (documentos ya emitidos fuera de NÚCLEO) ───── */

export interface HistoricalCustomer { name: string; rut?: string | null; business_activity?: string | null; address?: string | null; commune?: string | null; city?: string | null; email?: string | null }
export interface HistoricalLine { product_sku?: string | null; description: string; qty_milli: number; unit_price_minor: number; net_minor: number; taxable?: boolean }
export interface HistoricalSale {
  doc_kind: string; number: string; issue_date: string; customer?: HistoricalCustomer | null; lines: HistoricalLine[];
  net_minor: number; exempt_minor?: number; tax_minor: number; total_minor: number; payment_terms?: string | null;
  references?: string | null; void_reason?: string | null; documented?: boolean; notes?: string | null;
  /** Factura a crédito aún no pagada: queda por cobrar con este vencimiento. */
  due_date?: string | null;
  /** Condiciones del documento (forma de pago, orden de compra…). */
  terms?: SaleTerms | null;
}
export interface HistoricalResult { number: string; status: "importada" | "actualizada" | "ya_existia" | "error"; sale_uid: string | null; sale_number: string | null; message: string | null }
export interface HistoricalReport { imported: number; updated?: number; skipped: number; errors: number; customers_created: number; results: HistoricalResult[] }

/* ───────────── Integraciones: Mercado Libre ───────────── */

export interface MlStatus {
  configured: boolean;
  connected: boolean;
  client_id: string | null;
  redirect_uri: string;
  has_secret: boolean;
  user_id: string | null;
  nickname: string | null;
  connected_at: string | null;
  last_sync_at: string | null;
}

export interface MlBilling {
  doc_type: string | null;
  doc_number: string | null;
  name: string | null;
  business_name: string | null;
  activity: string | null;
  address: string | null;
  commune: string | null;
  city: string | null;
  region: string | null;
}

export interface MlOrderRow {
  order_id: string;
  pack_id: string | null;
  sale_uid: string | null;
  sale_number: string | null;
  sale_state: string | null;
  date_created: string;
  buyer: string | null;
  ml_status: string;
  /** «importada», «por_revisar» o «cancelada». */
  status: "importada" | "por_revisar" | "cancelada";
  total_minor: number;
  sale_fee_minor: number;
  shipping_cost_minor: number;
  net_minor: number;
  needs_invoice: boolean;
  billing: MlBilling | null;
  issue: string | null;
}

export interface MlSyncReport {
  imported: number;
  to_review: number;
  completed: number;
  cancelled: number;
  unchanged: number;
  to_invoice: number;
  /** Envíos creados o actualizados con lo que dice Mercado Libre. */
  shipments: number;
  /** Qué cambió en Mercado Libre en pedidos ya registrados. */
  changes: string[];
  messages: string[];
}
/** Equivalencia guardada: publicación (MLC…) o código del vendedor (SKU:…) con su producto. */
export interface MlLink { item_id: string; variation_id: string; title: string | null; product_uid: string; product_sku: string | null; product_name: string }
/** Cómo va el despacho de una venta en Mercado Libre. */
export interface MlShipping { status: "no_despachado" | "en_camino" | "entregado" | "no_entregado"; tracking?: string | null; /** Lo despacha Mercado Libre desde su bodega (Full). */ full?: boolean; receiver?: string | null; address?: string | null; commune?: string | null; city?: string | null; region?: string | null }

/* ───────── Accesos a sitios (gestor de contraseñas) ───────── */

/* ───────────── Sincronización con el celular (docs/SINCRONIZACION.md, fase S1) ───────────── */

/** Dispositivo emparejado. Su llave nunca llega a la interfaz: solo si tiene una. */
export interface SyncPeer {
  device_uid: string;
  name: string;
  role: "escritorio" | "celular" | "computador";
  paired_at: string;
  revoked: boolean;
  sent_hlc: string;
  received_hlc: string;
  last_sync_at: string | null;
  /** En el celular: dónde está el computador en la red local. */
  address: string | null;
  has_key: boolean;
}

export interface SyncView {
  /** El negocio tiene activada la sincronización con celulares. */
  enabled: boolean;
  /** El computador está escuchando en la red local. */
  listening: boolean;
  address: string | null;
  pairing_open: boolean;
  device_uid: string;
  role: "escritorio" | "celular";
  peers: SyncPeer[];
  conflicts: number;
}

/** Código de un solo uso para emparejar: 8 grupos de 4 letras, o el mismo dato como QR. */
export interface SyncPairingCode {
  code: string;
  qr: string;
  address: string;
  minutes: number;
}

export interface SyncPairedDevice {
  device_uid: string;
  name: string;
  business: string;
  address: string;
}

export interface SyncNetReport {
  changes: { applied: number; skipped: number; created: number; conflicts: number };
  ops_applied: number;
  ops_repeated: number;
  ops_failed: [string, string][];
  ops_confirmed: number;
}

export interface SyncOutcome {
  peer: string;
  sent_changes: number;
  sent_ops: number;
  received_changes: number;
  local: SyncNetReport;
  remote: SyncNetReport;
}

/** Acceso guardado a un sitio web. La clave nunca viene: solo si hay una guardada. */
export interface AccessRow {
  uid: string;
  name: string;
  login_url: string;
  /** Otras direcciones por las que pasa el mismo ingreso (hasta dos). */
  extra_urls: string[];
  username: string;
  kind: "lectura" | "operador";
  notes: string | null;
  has_password: boolean;
  updated_at: string;
}

/** Al cambiar un acceso, la clave vacía conserva la guardada. */
export interface AccessInput {
  name: string;
  login_url: string;
  /** Hasta dos direcciones más donde NÚCLEO también rellena este ingreso. */
  extra_urls?: string[];
  username: string;
  password: string;
  kind: "lectura" | "operador";
  notes?: string | null;
  /** La persona declara que la cuenta no puede pagar ni transferir. */
  no_payments: boolean;
}

/* ───────── WooCommerce (tienda propia) ───────── */

export interface WooStatus {
  configured: boolean;
  connected: boolean;
  url: string | null;
  /** Últimos caracteres de la llave guardada, para reconocerla. */
  key_hint: string | null;
  store_name: string | null;
  currency: string | null;
  /** Versión del plugin «NÚCLEO ERP» si está instalado en la tienda. */
  plugin_version: string | null;
  /** Anota en el pedido de la tienda el número de la venta de NÚCLEO. */
  write_back: boolean;
  connected_at: string | null;
  last_sync_at: string | null;
}

/** Lo que escribe la persona: el código del plugin, o la dirección y las dos llaves. Las llaves vacías conservan las guardadas. */
export interface WooConnectInput {
  url: string;
  consumer_key: string;
  consumer_secret: string;
  code: string;
  write_back?: boolean | null;
}

export interface WooOrderRow {
  order_id: string;
  number: string;
  sale_uid: string | null;
  sale_number: string | null;
  sale_state: string | null;
  shipment_uid: string | null;
  shipment_number: string | null;
  date_created: string;
  buyer: string | null;
  email: string | null;
  woo_status: string;
  status: "importada" | "por_revisar" | "cancelada";
  total_minor: number;
  shipping_minor: number;
  payment_method: string | null;
  shipping_method: string | null;
  needs_invoice: boolean;
  issue: string | null;
}

export interface WooSyncReport {
  imported: number;
  to_review: number;
  completed: number;
  cancelled: number;
  unchanged: number;
  /** Pedidos aún sin pagar (no se registran). */
  waiting_payment: number;
  to_invoice: number;
  /** Envíos anotados para la orden de transporte. */
  shipments: number;
  messages: string[];
}

/** Producto de NÚCLEO dentro de un producto de la tienda, con su cantidad por unidad vendida. */
export interface WooComponent { product_uid: string; qty_milli: number }
export interface WooComponentView extends WooComponent { sku: string; name: string }
/** Un producto (o variación) de la tienda y lo que NÚCLEO le reconoce. */
export interface WooCatalogItem {
  product_id: string; variation_id: string; name: string; sku: string | null; price_minor: number | null;
  matched_by: "" | "sku" | "equivalencia"; components: WooComponentView[]; suggestion: WooComponentView | null;
}
/** Sin productos, la equivalencia se quita. */
export interface WooEquivalenceInput { product_id: string; variation_id?: string; name?: string; items: WooComponent[] }
export interface WooPushChange {
  sku: string;
  name: string;
  stock_from: number | null;
  stock_to: number | null;
  price_from: number | null;
  price_to: number | null;
}

export interface WooPushReport {
  changes: WooPushChange[];
  /** `true` si los cambios ya se enviaron a la tienda. */
  applied: boolean;
  matched: number;
  not_in_store: number;
  not_in_nucleo: number;
  /** Los precios de la tienda llevan el IVA incluido. */
  prices_with_tax: boolean | null;
  messages: string[];
}

/** Venta de Mercado Libre leída en el portal de vendedores, para registrarla sin la conexión por API. */
export interface MlManualOrder {
  order_id: string;
  /** AAAA-MM-DD */
  date: string;
  cancelled?: boolean;
  buyer?: string | null;
  buyer_rut?: string | null;
  business_name?: string | null;
  activity?: string | null;
  address?: string | null;
  commune?: string | null;
  /** `sku` es el código del producto en NÚCLEO; el precio es unitario con IVA. */
  lines: { sku: string; title: string; qty: number; unit_price_minor: number }[];
  sale_fee_minor: number;
  shipping_cost_minor: number;
  refunded_minor?: number;
  payment_id?: string | null;
  /** Folio de la factura electrónica ya emitida por esta venta. */
  invoice_folio?: string | null;
  /** Lo despachado aún no está descontado del stock de NÚCLEO. */
  move_stock: boolean;
  /** Con él, el envío queda creado y unido a la venta. */
  shipping?: MlShipping | null;
}

/* ───────── WhatsApp por WhatsApp Web en el Navegador de NÚCLEO ───────── */

export interface WspStatus { /** El dueño permite que Claude envíe los mensajes que él aprueba. */ agent_send: boolean; /** Teléfonos (dígitos) con los que las herramientas de WhatsApp no tratan. */ ignore: string[] }
export interface WspSetup { agent_send: boolean; ignore: string[] }
/** Mensaje por enviar: al chat (nombre o teléfono con que aparece en WhatsApp) o a un teléfono. */
export interface WspDraft { chat: string; telefono: string; texto: string; quote_uids: string[]; /** Archivos de las carpetas de documentos. */ files?: DocPick[] }
/** Mensaje revisado por NÚCLEO, listo para escribirse en WhatsApp Web. */
export interface WspPlan { /** Cómo buscar el chat: nombre del contacto o teléfono. */ destino: string; /** Teléfono en dígitos, si se conoce. */ telefono: string; texto: string; /** Nombres de los archivos por adjuntar. */ archivos: string[]; /** Carpeta y nombre de cada uno, en el mismo orden. */ adjuntos?: DocPick[]; referencia: string }

/* ───────── Correo de la empresa (SMTP) ───────── */

export interface MailStatus {
  configured: boolean;
  host: string;
  port: number;
  security: "tls" | "starttls" | "ninguna" | string;
  username: string;
  has_password: boolean;
  from_name: string;
  from_email: string;
  reply_to: string;
  bcc_self: boolean;
  /** El dueño permite que Claude envíe los correos que le pida. */
  agent_send: boolean;
  /** Servidor de lectura (IMAP) en uso: el indicado o el que corresponde al de salida. */
  imap_host: string;
  imap_port: number;
  /** El dueño permite que el asistente lea la bandeja de entrada (nunca marca, mueve ni borra). */
  inbox_read: boolean;
  /** Otras casillas del negocio que NÚCLEO solo lee. */
  extra_inboxes: ExtraInboxView[];
  last_test_at: string | null;
}
export interface ExtraInboxView { email: string; host: string; port: number; username: string; has_password: boolean; /** Nombre con que firma como remitente; vacío = el de la principal. */ from_name: string }
/** Casilla adicional de lectura; la clave la escribe la persona (vacía = conserva la guardada). */
export interface ExtraInbox { email: string; host: string; port: number; username: string; password: string; from_name?: string }

export interface MailSetup {
  host: string;
  port: number | null;
  security: string;
  username: string;
  /** Vacía = conserva la guardada. */
  password: string;
  from_name: string;
  from_email: string;
  reply_to: string;
  bcc_self: boolean;
  agent_send: boolean;
  /** Vacío = el que corresponde al servidor de salida. */
  imap_host?: string;
  imap_port?: number | null;
  inbox_read?: boolean;
}

/* ───────── Bandeja de entrada (solo lectura) ───────── */

/** Qué leer: un correo (`uid`), lo nuevo desde la última revisión (`fresh`) o los últimos `days` días. */
export interface InboxAsk { days?: number | null; uid?: number | null; fresh?: boolean; limit?: number | null; /** Dirección de la casilla; sin esto, la principal. */ account?: string | null; /** Identificador permanente: lo encuentra aunque lo hayan movido. */ message_id?: string | null; /** Búsqueda: remitente, asunto, palabras y fechas (AAAA-MM-DD). */ from?: string | null; subject?: string | null; words?: string | null; since?: string | null; until?: string | null; /** La carpeta de enviados, no la bandeja: lo que el negocio respondió. */ sent?: boolean; /** Búsqueda: a quién se le envió. */ to?: string | null }
export interface InboxAttachment { name: string; mime: string; bytes: number }
export interface InboxMail {
  uid: number; date: string; from_name: string; from_email: string; to: string[]; cc: string[]; subject: string;
  text: string; html: string; seen: boolean; attachments: InboxAttachment[];
  /** Envío masivo o automático. */
  auto: boolean; is_reply: boolean; truncated: boolean;
  /** Identificador del mensaje y, si pide respuesta a otra dirección, cuál. */
  message_id?: string; reply_to?: string;
  /** Carpeta donde está ahora; vacía = la bandeja de entrada. */
  folder?: string;
  /** Mensajes de la misma conversación a los que responde. */
  replies_to?: string[];
}
export interface InboxFetch { account: string; mails: InboxMail[]; exists: number; more: boolean; previous_check: string | null }
export interface SavedAttachment { name: string; path: string; bytes: number; mime: string; pdf_b64: string | null; /** Una imagen (JPG o PNG), para leerla con OCR. */ image_b64?: string | null; /** Texto directo de una planilla, un CSV o un XML. */ text?: string | null }

/* ───────── Carpetas de documentos (D-DOC-01): lo que el asistente puede listar, leer y adjuntar ───────── */

/** Una carpeta autorizada por la persona: su etiqueta («fichas») y su ruta en este computador. */
export interface DocFolder { name: string; path: string }
export interface DocFolderView extends DocFolder { exists: boolean; /** Es una de las carpetas que NÚCLEO ya usa. */ builtin: boolean; about: string }
export interface DocFoldersView { folders: DocFolderView[]; extensions: string[]; max_bytes: number }
export interface DocEntry { /** Nombre o ruta dentro de la carpeta. */ name: string; dir: boolean; bytes: number; modified: string }
export interface DocList { folder: string; sub: string; entries: DocEntry[]; /** Hay más de lo que se muestra. */ more: boolean }
/** Un archivo indicado por carpeta y nombre. */
export interface DocPick { folder: string; file: string }
export interface DocContent { folder: string; file: string; name: string; ext: string; bytes: number; /** Texto de un .txt, .csv, .xml o una planilla. */ text: string | null; truncated: boolean; /** El PDF en base64, para leer su texto. */ pdf_b64: string | null; /** Una imagen (JPG o PNG), para leerla con OCR. */ image_b64?: string | null }

/* ───────── Biblioteca del agente: flujos web y respuestas (D-AHORRO-01) ───────── */

export type LibraryKind = "flujo_web" | "respuesta";
export interface LibraryItem<B = Record<string, unknown>> { kind: LibraryKind; name: string; about: string; body: B; updated_at: string; updated_by: string }

export interface MailPreset { name: string; host: string; port: number; security: string; note: string }
export interface MailTemplate { subject: string; body: string }
export interface MailTemplates { envio: MailTemplate; cobro: MailTemplate; promocion: MailTemplate; retiro: MailTemplate }
export type MailKind = "prueba" | "envio" | "cobro" | "promocion" | "otro" | "informe";

export interface MailDraft {
  kind: MailKind;
  to: string;
  subject: string;
  body: string;
  customer_uid: string | null;
  reference: string | null;
  /** Cotizaciones cuyo PDF emitido se adjunta. */
  quote_uids?: string[];
  /** Documentos tributarios timbrados que se adjuntan (la factura del pedido), con su PDF en base64. */
  sii_pdfs?: { sii_doc_id: number; pdf_base64: string }[];
  /** Documentos tributarios cuyo XML va para la casilla de intercambio del cliente. */
  sii_xmls?: number[];
  /** Archivos de las carpetas de documentos (una ficha, un certificado). */
  files?: DocPick[];
  /** Casilla del negocio desde la que sale; sin esto, la principal. */
  from?: string | null;
  /** Identificador del correo que se responde (queda en la misma conversación). */
  in_reply_to?: string | null;
}

export interface MailLogRow {
  /** Casilla desde la que salió. */
  from_addr?: string | null;
  id: number;
  kind: MailKind;
  to_addr: string;
  subject: string;
  customer_name: string | null;
  reference: string | null;
  status: "enviado" | "fallido";
  error: string | null;
  user_name: string;
  sent_at: string;
}

/* ───────── Facturación electrónica propia (SII) ───────── */

export type SiiAmbiente = "certificacion" | "produccion";

export interface SiiEmisor {
  giro: string;
  actecos: number[];
  direccion: string;
  comuna: string;
  ciudad: string;
  sucursal: number | null;
  rut_envia: string;
  /** Unidad del SII de la casa matriz («SANTIAGO ORIENTE»); va en el documento impreso. */
  unidad_sii: string;
}

export interface SiiSetup {
  ambiente: SiiAmbiente;
  emisor: SiiEmisor;
  resolucion_fecha: string | null;
  resolucion_numero: number | null;
}

export interface SiiFolios {
  id: number;
  ambiente: SiiAmbiente;
  tipo: number;
  tipo_nombre: string;
  desde: number;
  hasta: number;
  /** Próximo folio que se usará (el menor reutilizable, o el siguiente sin usar). */
  siguiente: number;
  /** Disponibles: sin usar más reutilizables. */
  restantes: number;
  /** Folios de documentos que el SII rechazó y que se vuelven a usar. */
  reutilizables: number;
  autorizado: string;
}

export interface SiiStatus {
  ambiente: SiiAmbiente;
  rut: string | null;
  razon_social: string | null;
  emisor: SiiEmisor;
  resolucion_fecha: string | null;
  resolucion_numero: number | null;
  certificado: { nombre: string | null; rut: string | null; vence: string | null } | null;
  folios: SiiFolios[];
  faltantes: string[];
}

export interface SiiReceptor {
  rut: string;
  razon_social: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  contacto: string | null;
  correo: string | null;
}

export interface SiiDetalle {
  codigo: string | null;
  nombre: string;
  descripcion: string | null;
  /** Cantidad en milésimas (1 un = 1000). */
  cantidad_milli: number | null;
  unidad: string | null;
  /** Precio unitario neto en pesos. */
  precio: number | null;
  descuento_pct: number | null;
  descuento_monto: number | null;
  /** Neto de la línea (cantidad × precio − descuento). */
  monto: number;
  exento: boolean;
}

export interface SiiReferencia {
  /** 33, 52, 801 (orden de compra), «SET» (set de pruebas)… */
  tipo: string;
  folio: string;
  fecha: string;
  /** 1 anula, 2 corrige texto, 3 corrige montos (notas). */
  codigo: number | null;
  razon: string | null;
}

export interface SiiDescuentoGlobal {
  recargo: boolean;
  glosa: string | null;
  porcentaje: number | null;
  monto: number | null;
  /** Aplica a las líneas exentas en vez de las afectas. */
  exento: boolean;
}

export interface SiiIssueInput {
  tipo: number;
  fecha: string | null;
  receptor: SiiReceptor;
  detalle: SiiDetalle[];
  referencias: SiiReferencia[];
  descuentos_globales: SiiDescuentoGlobal[];
  forma_pago: number | null;
  vencimiento: string | null;
  ind_traslado: number | null;
  tipo_despacho: number | null;
  sale_uid: string | null;
}

export interface SiiPrintParte {
  rut: string;
  razon_social: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  telefono: string | null;
  correo: string | null;
  contacto: string | null;
}

/** Datos de un documento emitido para imprimirlo (leídos del XML firmado). */
export interface SiiPrintDoc {
  id: number;
  ambiente: SiiAmbiente;
  tipo: number;
  tipo_nombre: string;
  folio: number;
  fecha: string;
  vencimiento: string | null;
  forma_pago: number | null;
  ind_traslado: number | null;
  emisor: SiiPrintParte;
  receptor: SiiPrintParte;
  lineas: { codigo: string | null; nombre: string; descripcion: string | null; cantidad: number | null; unidad: string | null; precio: number | null;
    descuento_pct: number | null; descuento_monto: number | null; monto: number; exento: boolean }[];
  globales: { recargo: boolean; glosa: string | null; tipo_valor: string; valor: number; exento: boolean }[];
  referencias: { tipo: string; tipo_nombre: string; folio: string; fecha: string; codigo: number | null; razon: string | null }[];
  totales: { neto: number | null; exento: number | null; tasa_iva: number | null; iva: number | null; total: number };
  unidad_sii: string;
  resolucion_numero: number;
  resolucion_anio: string;
  /** Timbre electrónico como código PDF417 (SVG). */
  timbre_svg: string;
  cedible: boolean;
}

/** PDF de un documento tributario guardado en el computador. */
export interface SiiSavedPdf { name: string; path: string; bytes: number }

export type SiiFirmaEstado = "valida" | "invalida" | "sin_verificar";

/** Sobre de documentos recibido de otro contribuyente y cómo se responde. */
export interface SiiIntercambioResumen {
  set_id: string;
  rut_emisor: string;
  rut_receptor: string;
  firma: SiiFirmaEstado;
  /** 0 conforme; 3 dirigido a otro RUT. */
  estado_envio: number;
  glosa_envio: string;
  documentos: { tipo: number; tipo_nombre: string; folio: number; fecha: string; rut_emisor: string; razon_social: string; rut_receptor: string; total: number;
    firma: SiiFirmaEstado; estado: number; glosa: string }[];
}

export interface SiiIntercambioInput {
  contacto: string | null;
  fono: string | null;
  mail: string | null;
  recinto: string;
}

export interface SiiIntercambioGuardado {
  resumen: SiiIntercambioResumen;
  archivos: string[];
}

export interface SiiLineaLibro {
  tipo: number;
  folio: number;
  anulado?: boolean;
  tasa_iva: number | null;
  fecha: string;
  rut: string;
  razon_social: string;
  tipo_ref?: number | null;
  folio_ref?: number | null;
  exento: number;
  neto: number;
  iva: number;
  /** [código SII 1–9, monto] */
  iva_no_recuperable?: [number, number] | null;
  iva_uso_comun?: number | null;
  iva_retenido_total?: number | null;
  total: number;
}

/** Dato de una guía para el libro de guías: si se anuló o con qué factura se facturó en el período. */
export interface SiiGuiaLibro {
  documento: number;
  anulada?: boolean;
  folio_factura?: number | null;
  /** AAAA-MM-DD */
  fecha_factura?: string | null;
}

export interface SiiLibroInput {
  operacion: "venta" | "compra" | "guia";
  /** AAAA-MM */
  periodo: string;
  tipo_libro: "MENSUAL" | "ESPECIAL" | "RECTIFICA";
  folio_notificacion: number | null;
  fct_prop: number | null;
  documentos: number[];
  compras: SiiLineaLibro[];
  /** Solo libro de guías. */
  guias?: SiiGuiaLibro[];
}

export interface SiiLibro {
  id: number;
  ambiente: SiiAmbiente;
  operacion: "venta" | "compra" | "guia";
  periodo: string;
  tipo_libro: string;
  folio_notificacion: number | null;
  documentos: number;
  estado: SiiDocument["estado"];
  track_id: string | null;
  glosa: string | null;
  created_at: string;
}

export interface SiiDocument {
  id: number;
  ambiente: SiiAmbiente;
  tipo: number;
  tipo_nombre: string;
  folio: number;
  fecha: string;
  receptor_rut: string;
  receptor: string;
  total_minor: number;
  estado: "firmado" | "enviado" | "aceptado" | "reparos" | "rechazado";
  track_id: string | null;
  glosa: string | null;
  created_at: string;
  /** La nota de crédito que lo anula o rebaja, o la factura que esta nota corrige, en palabras. */
  related?: string;
  /** Venta de la que salió. */
  sale_uid?: string | null;
  /** Cuándo se le envió el XML al cliente y a qué casilla. */
  xml_sent_at?: string | null;
  xml_sent_to?: string | null;
  /** Lo que el cliente registró en el SII, con la glosa y la fecha. */
  claim?: "reclamada" | "aceptada" | null;
  claim_text?: string | null;
  claim_at?: string | null;
  /** Casilla del cliente para el XML. */
  xml_to?: string | null;
  /** Al cliente le falta recibirlo (tiene casilla o compra con orden de Mercado Público). */
  xml_needed?: boolean;
}

/* ───────── Lo que NÚCLEO hace solo: cobranza, informe y cobros recurrentes ───────── */

export interface CollectSettings {
  /** Ronda programada. */
  enabled: boolean;
  /** «avisar»: queda lista y NÚCLEO avisa. «enviar»: los recordatorios salen solos. */
  mode: "avisar" | "enviar";
  /** 1 = lunes … 7 = domingo. */
  weekdays: number[];
  hour: number;
  /** Días de atraso desde los que se cobra. */
  min_days: number;
  /** Avisar también estos días antes del vencimiento (0 = solo lo vencido). */
  before_days: number;
  /** Días de espera antes de volver a escribirle al mismo cliente. */
  repeat_days: number;
  max_per_run: number;
  /** Clientes a los que no se les envía recordatorio. */
  excluded: string[];
}
export interface CollectState { last_run_date: string | null; last_run_at: string | null; last_sent: number; last_failed: number; last_kind: string }
export interface CollectDoc { number: string; sale_uid: string; due_date: string; pending_minor: number; days_late: number }
export interface CollectItem {
  customer_uid: string; customer_name: string; email: string | null; docs: CollectDoc[]; total_minor: number; overdue_minor: number;
  max_days_late: number; last_reminder_at: string | null; state: "listo" | "sin_correo" | "reciente" | "excluido";
}
export interface CollectRound {
  today: string; mail_ready: boolean; agent_send: boolean; settings: CollectSettings; last: CollectState; items: CollectItem[];
  ready: number; total_minor: number; overdue_minor: number; due_now: boolean;
}
export interface CollectResult { sent: number; failed: number; errors: string[] }

export interface DigestSettings { enabled: boolean; weekdays: number[]; hour: number; to: string; /** Meta de ventas del mes (total con impuesto). 0 = sin meta. */ goal_minor: number }
export interface GoalProgress { goal_minor: number; sold_minor: number; remaining_minor: number; progress_ppm: number; workdays_left: number; per_workday_minor: number }
export interface DigestPreview {
  settings: DigestSettings; last: { last_run_date: string | null; last_run_at: string | null; last_ok: boolean; last_error: string | null };
  mail_ready: boolean; to: string; subject: string; body: string; goal: GoalProgress | null;
}

export type RecurringFrequency = "mensual" | "bimestral" | "trimestral" | "semestral" | "anual";
export interface RecurringSaleInput {
  name: string; customer_uid: string; lines: LineInput[]; notes: string | null; frequency: RecurringFrequency;
  next_date: string; end_date: string | null; credit_days: number;
  /** true: la venta queda por cobrar. false: queda en borrador. */
  confirm: boolean; send_mail: boolean; active: boolean;
}
export interface RecurringSale extends RecurringSaleInput {
  uid: string; customer_name: string; customer_email: string | null; last_run_date: string | null;
  last_sale_uid: string | null; last_sale_number: string | null; runs: number; total_minor: number | null; due_now: boolean;
}
export interface RecurringNow { sales: string[]; mails_sent: number; notes: string[] }

/** Aviso de una tarea programada que acaba de terminar. */
export interface AutoDone { kind: string; tone: "success" | "info" | "warning"; title: string; detail: string; href: string; sent: number; failed: number }

/* ───────── Números de serie y certificados de calibración ───────── */

export type SerialStatus = "en_stock" | "vendido" | "baja";
export interface Serial {
  uid: string; serial: string; product_uid: string; product_name: string; product_sku: string; status: SerialStatus;
  sale_uid: string | null; sale_number: string | null; customer_uid: string | null; customer_name: string | null; sold_at: string | null;
  certificate_number: string | null; certificate_date: string | null;
  /** Próxima calibración. */
  certificate_due: string | null; certificate_lab: string | null;
  /** Ruta del PDF del certificado en el computador. */
  certificate_file: string | null; notes: string | null;
  /** Días que faltan para la próxima calibración (negativo: vencida). */
  due_in_days: number | null;
}
export interface SerialInput {
  product_uid: string; serial: string; certificate_number?: string | null; certificate_date?: string | null; certificate_due?: string | null;
  certificate_lab?: string | null; certificate_file?: string | null; notes?: string | null; status?: "en_stock" | "baja" | null;
}
export interface SerialFilter { query?: string | null; product_uid?: string | null; customer_uid?: string | null; sale_uid?: string | null; status?: SerialStatus | null; due_within_days?: number | null; limit?: number | null }
export interface SerialBulkReport { added: number; duplicates: string[] }

/* ───────── Inicio con los registros del SII ───────── */

export interface StartFile { name: string; text: string }
export interface StartFileReport { name: string; direction: "venta" | "compra" | null; period: string | null; documents: number; total_minor: number; status: "ok" | "error"; message: string | null }
export interface StartReport {
  files: StartFileReport[]; periods: string[]; sales_docs: number; sales_total_minor: number; purchases_docs: number; purchases_total_minor: number;
  sales_imported: number; sales_existing: number; sales_errors: number; customers_created: number; suppliers_created: number;
  credit_notes: number; credit_notes_minor: number; notes: string[];
}

/* ───────────── Navegador de NÚCLEO ───────────── */

export interface BrowserSettings {
  /** Carpeta de descargas; vacía = «Documentos\NUCLEO ERP Descargas». */
  download_dir: string;
  /** Carpeta de las etiquetas de envío; vacía = la misma de descargas. */
  shipping_dir: string;
  /** Sitios permitidos además de los de los accesos guardados (dominios). */
  sites: string[];
}

export interface BrowserAccess {
  uid: string;
  name: string;
  login_url: string;
  username: string;
  has_password: boolean;
  /** La persona autorizó hoy que NÚCLEO inicie sesión con este acceso. */
  granted_today: boolean;
}

export interface BrowserView {
  settings: BrowserSettings;
  accesses: BrowserAccess[];
  /** Todos los sitios que el navegador abre (ajustes + accesos). */
  allowed: string[];
  today: string;
  /** Carpeta de descargas ya resuelta. */
  folder: string;
  /** Carpeta de las etiquetas de envío ya resuelta. */
  shipping_folder: string;
  open: boolean;
}

export interface BrowserDownload { name: string; path: string; ok: boolean; note: string | null }

export interface BrowserPageState {
  open: boolean;
  url: string;
  loading: boolean;
  /** Sitio al que la página quiso ir y no está permitido. */
  blocked: string | null;
  downloads: BrowserDownload[];
  folder: string;
  /** Compilación instalada (commit abreviado). */
  build?: string;
}

/** Un control de la página: `n` es su número (w12), `k` el tipo, `l` la etiqueta, `v` el valor. */
export interface BrowserControl { n: number; k: string; l: string; v?: string; o?: string[]; d?: number; /** Seña del control que no cambia con sus textos («name=telefono»): la usan los flujos. */ a?: string; /** Oculto en la página (un campo de archivo tras un botón propio). */ h?: number }
export interface BrowserFrame { path: string; href: string; title: string; type: string; text: string; controls: BrowserControl[] }
export interface BrowserPage {
  url?: string; title?: string; frames?: BrowserFrame[]; navego?: boolean; error?: string;
  /** Avisos (alert) que mostró la página desde la lectura anterior. */
  alerts?: string[];
  /** Errores de guion o de carga anotados en la página y sus marcos. */
  errors?: number;
  /** Modo de compatibilidad activo en este sitio («firefox»). */
  compat?: string;
  /** Diagnóstico pedido: estado, guiones y errores de cada marco. */
  diag?: { marcos: BrowserDiagFrame[]; sin_respuesta: number };
}
export interface BrowserDiagFrame { path: string; href: string; ready: string; scripts: string[]; inline: number; /** Elementos del documento, campos y cuántos de esos campos están ocultos. */ nodes?: number; fields?: number; hidden?: number; /** Bloques de código a los que se les cambió el nombre `ipc`. */ renamed?: number; /** Campos de archivo del documento, visibles u ocultos. */ fileInputs?: number; errors: string[]; ua?: string }
export interface BrowserRead { state: BrowserPageState; page: BrowserPage }
/** Un dato que el lector saca de la página: una sola forma por campo (after, between, contains o regex). */
export interface WebReaderField { name: string; after: string; between: string[]; contains: string; regex: string; max: number }
/** Lector de una página que se visita siempre igual: NÚCLEO entrega solo estos campos en vez de la página entera. */
export interface WebReader { name: string; site: string; path: string; about: string; fields: WebReaderField[]; controls: string[]; updated_at: string; updated_by: string }
export interface BrowserActResult {
  state: BrowserPageState;
  result: { ok?: string; error?: string; navego?: boolean; usuario?: boolean; clave?: boolean; enviado?: boolean };
  access?: string;
}
/** Una llamada del agente a una herramienta, como la anota la compuerta del backend. */
export interface AgentCall {
  id: number; at: string; origin: "claude" | "asistente"; username: string; tool: string;
  /** R0 consulta … R5 irreversible; vacío si la herramienta no existe. */
  risk: string; level: string; args_json: string;
  outcome: "en_curso" | "ok" | "error" | "denegada"; detail: string | null; ms: number | null;
  /** Herramienta con que el agente leyó contenido externo poco antes (solo en llamadas R3 o más). */
  after_external: string | null;
}
/** Un permiso del negocio visto desde la delegación al agente. */
export interface DelegationPermission { code: string; description: string; /** false = no se delega nunca. */ delegable: boolean; delegated: boolean }
/** Lo que el negocio le presta al agente (Claude y el asistente): permisos, topes por operación y vencimiento. */
export interface AgentDelegation {
  /** true = todo lo que puede el usuario de la sesión (menos lo que nunca se delega). */
  all_permissions: boolean; permissions: DelegationPermission[];
  /** Topes en pesos por operación; null = sin tope, 0 = el agente no lo hace. */
  max_sale_minor: number | null; max_collect_minor: number | null; max_spend_minor: number | null;
  /** Último día en que vale (AAAA-MM-DD); null = sin vencimiento. */
  expires_on: string | null; expired: boolean; updated_by: string | null; updated_at: string | null;
}
export interface AgentDelegationInput {
  /** null = todos los del usuario. */
  permissions: string[] | null; max_sale_minor: number | null; max_collect_minor: number | null; max_spend_minor: number | null; expires_on: string | null;
}
/** Clave de firma de documentos del SII: solo si está guardada, nunca la clave. */
export interface SigningKeyStatus { saved: boolean; updated_at: string | null; updated_by: string | null }
/** Resultado de pedir la firma: la persona aprueba cada documento en un aviso de NÚCLEO. */
export interface BrowserSignOutcome { status: "firmado" | "rechazado" | "esperando"; detail: string; state: BrowserPageState }
export interface BrowserSavedFile { name: string; path: string; bytes: number; pdf: boolean; /** Texto leído del PDF, si se pudo. */ text: string | null }

/* ───────── Asistente de NÚCLEO (la IA dentro del programa) ───────── */

/** Precio de un modelo en milésimas de dólar por millón de tokens (USD/MTok × 1000). */
export interface AssistantPrice {
  model: string; input: number; output: number; cache_write: number; cache_read: number;
  /** Precio por tramo: sobre esta cantidad de tokens de entrada toda la llamada va con los precios «_above» (0 = sin tramo). */
  tier_tokens?: number; input_above?: number; output_above?: number; cache_write_above?: number; cache_read_above?: number;
}
/** Cara (opción 0 a 4 por característica) y personalidad (0 a 100 por rasgo) del asistente. */
export interface AssistantPersona {
  name: string;
  skin: number; brows: number; eyes: number; hair_color: number; hair_style: number; lips: number; nose: number; beard: number;
  sincerity: number; enthusiasm: number; humor: number; directness: number;
  /** Cómo se ve: "core" o "sentinel" (3D) o "clasico" (la cara dibujada con los rasgos de arriba). */
  model: string;
  /** Color de acento de los modelos 3D: 0 cian, 1 violeta, 2 azul, 3 blanco. */
  accent: number;
}
/** Un proveedor del modelo del asistente (la dirección es fija por proveedor y vive en el programa). */
export interface AssistantProvider {
  id: string; name: string; /** Sitio donde se crea la llave y se carga saldo. */ console: string; key_example: string;
  model_fast: string; model_smart: string; prices: AssistantPrice[];
  /** El modelo puede pensar antes de responder y NÚCLEO lo puede apagar. */ can_think: boolean;
  /** A dónde viaja lo que el asistente lee. */ data_note: string; price_note: string;
}
export interface AssistantStatus {
  configured: boolean; /** Últimos cuatro caracteres de la llave guardada. */ key_hint: string;
  /** Proveedor en uso. */ provider: string; provider_name: string; thinking: boolean;
  /** Cuánto se esfuerza el modelo antes de responder: low, medium, high, xhigh, max (Anthropic). */ effort_fast: string; effort_smart: string;
  providers: AssistantProvider[]; /** Proveedores que ya tienen llave guardada. */ with_key: string[];
  model_fast: string; model_smart: string; api_version: string;
  /** Tope de gasto del mes en centavos de dólar (0 = sin tope). */ budget_cents: number;
  usd_clp: number; prices: AssistantPrice[]; auto_brief: boolean;
  persona: AssistantPersona; /** Instrucciones de tono que salen de la personalidad. */ tone: string;
  month: string; /** Gasto del mes en nanodólares. */ month_cost_nano: number; month_calls: number;
  /** Cuándo pide permiso antes de actuar (D-ASIST-09). */ confirm: ConfirmLevel;
  /** Lo que el asistente sabe del negocio: acompaña cada conversación (D-ASIST-08). */ notes: string;
  /** Notas propuestas por un agente que esperan a la persona. */ notes_pending: number;
}
/** Una nota del negocio propuesta por un agente; no rige hasta que la persona la aprueba. */
export interface PendingNote { id: number; text: string; /** Parte de la memoria donde quedará. */ section?: string; /** Quién la propuso, como en la auditoría. */ by: string; at: string }
/** Resultado de anotar en la memoria: quedó en ella, o quedó como propuesta para la persona. */
export interface NoteWritten { text: string; section: string; pending: boolean }
export interface BusinessNotes { text: string; pending: PendingNote[]; max_chars: number; max_note_chars: number; updated_at: string | null; updated_by: string | null }
/* ───────── Lo que el asistente recuerda de un día para otro (D-ASIST-11 a D-ASIST-13) ───────── */
export interface AssistantTurnAction { name: string; status: string }
export type TurnEnd = "listo" | "detenido" | "pasos" | "error";
export interface AssistantTurnInput { /** Vacío = empieza una conversación. */ chat_uid: string | null; ask: string; answer: string; actions: AssistantTurnAction[]; cost_nano: number; ended: TurnEnd; /** La conversación con el modelo, para retomarla. */ messages: AssistantMessage[] }
export interface AssistantTurn { id: number; at: string; ask: string; answer: string; actions: AssistantTurnAction[]; cost_nano: number; ended: TurnEnd }
export interface AssistantChatHead { uid: string; title: string; started_at: string; last_at: string; turns: number; /** Con qué terminó, breve. */ preview: string }
export interface AssistantChat extends AssistantChatHead { list: AssistantTurn[]; messages: AssistantMessage[] }
/** El paso a paso que la persona explicó. Con el nombre de una receta de NÚCLEO, manda el del negocio. */
export interface AssistantProcedure { name: string; title: string; text: string; updated_at: string; updated_by: string }
export type PassStepState = "pendiente" | "haciendo" | "listo" | "omitido" | "error";
export interface AssistantPassStep { id: string; label: string; state: PassStepState; /** Lo que encontró, o por qué no se pudo. */ result: string }
export type PassProposalKind = "respuesta" | "dinero" | "envio" | "venta" | "ayuda" | "otro";
/** Algo que la pasada propone y espera el «sí» de la persona. */
export interface AssistantPassProposal { id: number; kind: PassProposalKind; title: string; detail: string; tool: string | null; args: Record<string, unknown>; state: "propuesta" | "hecha" | "descartada" | "fallo"; outcome: string; /** Parte de la pasada que la dejó («correos», «banco»…). */ part?: string; /** La persona corrigió el texto o los datos. */ edited?: boolean; /** Lo que NÚCLEO encontró dudoso al revisarla. */ warn?: string }
export interface AssistantPassSave { status: "en_curso" | "lista" | "detenida"; /** Lo que la persona pidió además para esta pasada. */ extra: string; steps: AssistantPassStep[]; proposals: AssistantPassProposal[]; report: string; cost_nano: number }
export interface AssistantPass extends AssistantPassSave { /** Especialista que la hizo en su turno; vacío = la pasada completa. */ agent: string; uid: string; day: string; started_at: string; updated_at: string }
/** IA de NÚCLEO (servidor propio): apagada, de prueba (responde NÚCLEO, sin red) o contra el servidor. */
export type IaMode = "apagado" | "simulado" | "local";
export interface IaCheck { ok: boolean; mode: IaMode; message: string; version: string; models: string[]; ms: number }
export interface IaStatus {
  mode: IaMode; url: string; has_key: boolean; /** Últimos cuatro caracteres de la llave guardada. */ key_hint: string;
  consent_at: string | null; consent_by: string | null; /** Falta aceptar el aviso para la dirección guardada. */ needs_consent: boolean;
  checked_at: string | null; check: IaCheck | null; contract: number;
}
export interface IaSetup { mode: IaMode; url: string; /** Vacía = conserva la guardada. */ key: string; /** La persona leyó el aviso de privacidad. */ consent: boolean }
export type IaKind = "clasificar" | "extraer" | "borrador" | "sugerir_conciliacion" | "ficha_empresa";
/** Un pedido a la IA de NÚCLEO (los campos son los del contrato, docs/ia/contrato_api.md). */
export type IaAsk =
  | { que: "clasificar"; canal: string; asunto?: string; texto: string; es_cliente?: boolean | null; contexto?: unknown }
  | { que: "extraer"; tipo: string; texto: string; contexto?: unknown }
  | { que: "borrador"; canal: string; mensaje: string; hilo?: { de: string; texto: string }[]; intencion?: string; hechos?: string[]; aprobadas?: { pregunta: string; respuesta: string }[]; tono?: string; contexto?: unknown }
  | { que: "sugerir_conciliacion"; movimiento: { fecha: string; monto: number; glosa: string; tipo: string }; candidatos: { id: string; tipo: string; nombre: string; monto: number; fecha?: string; referencia?: string }[] }
  | { que: "ficha_empresa"; fuentes: { tipo: string; titulo?: string; texto: string }[]; ficha_actual?: unknown };
/** De dónde sale lo pedido: una propuesta nueva con el mismo `source_ref` reemplaza a la pendiente. */
export interface IaOrigin { source: "correo" | "whatsapp" | "web" | "banco" | "prueba" | "sistema"; source_ref?: string; title?: string; process?: number | null }
export type IaProposalStatus = "pendiente" | "aprobada" | "editada" | "rechazada" | "descartada";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type IaValue = Record<string, any>;
export interface IaProposal {
  uid: string; created_at: string; kind: IaKind; origin: "ia" | "reglas"; mode: string; source: string; source_ref: string; title: string;
  /** Lo que se envió (recortado, con secretos tapados) y lo que se propuso (ya validado). */
  request: IaValue; proposed: IaValue; /** Lo que NÚCLEO descartó o corrigió. */ notes: string[];
  /** Borrador con cifras o enlaces que NÚCLEO no entregó. */ blocked: boolean; /** 0 = sin modelo. */ level: number;
  status: IaProposalStatus; final: IaValue | null; reason: string | null; reason_note: string | null; resolved_at: string | null; resolved_by: string | null;
}
export interface IaFail { kind: string; message: string }
/** Cómo terminó un pedido: IA apagada, propuesta en la bandeja o falla (la tarea sigue sin IA). */
export interface IaOutcome { off: boolean; proposal: IaProposal | null; fail: IaFail | null }
/** Lo que respondió la IA de NÚCLEO a un pedido que se usa al momento (respuestas automáticas). */
export interface IaRun { off: boolean; fail: IaFail | null; result: IaValue | null; notes: string[] }
export interface IaDecision { action: "aprobar" | "editar" | "rechazar"; value?: IaValue; confirm_flagged?: boolean; reason?: string; note?: string }
export interface IaSummaryRow { endpoint: string; calls: number; failed: number; no_model: number; tokens_in: number; tokens_out: number; p50_ms: number; p95_ms: number; pending: number; approved: number; edited: number; rejected: number }
export interface IaSummary { days: number; rows: IaSummaryRow[]; total: IaSummaryRow }
/** Cuándo el asistente pide permiso: solo lo que no se deshace; también lo que envía a terceros; o todo lo que sale o cambia algo. */
export type ConfirmLevel = "minimo" | "envios" | "todo";
export interface AssistantSetup { /** Vacío = como estaba. */ confirm?: ConfirmLevel | ""; /** Vacía = conserva la guardada. */ key: string; /** Vacío = el que ya estaba. */ provider: string; /** null = como estaba. */ thinking: boolean | null; /** Vacío = como estaba. */ effort_fast?: string; effort_smart?: string; model_fast: string; model_smart: string; api_version: string; budget_cents: number; usd_clp: number; prices: AssistantPrice[]; auto_brief: boolean }
export type AssistantBlock =
  | { type: "text"; text: string; citations?: unknown }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean }
  /** Lo que el modelo pensó antes de responder: no se muestra, pero vuelve tal cual en la llamada siguiente. */
  | { type: "thinking"; thinking?: string; signature?: string }
  | { type: "redacted_thinking"; data?: string }
  /** Búsqueda en internet que hizo el proveedor: lo que buscó y lo que encontró (vuelve tal cual). */
  | { type: "server_tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "web_search_tool_result"; tool_use_id: string; content: unknown };
export interface AssistantMessage { role: "user" | "assistant"; content: string | AssistantBlock[] }
export interface AssistantTool { name: string; description: string; input_schema: unknown }
/** `role`: "rapido" usa el modelo rutinario; "criterio", el de análisis. */
export interface AssistantRequest { task: string; run_id: string; role: "rapido" | "criterio"; system: string; messages: AssistantMessage[]; tools: AssistantTool[]; max_tokens: number;
  /** Hasta cuántas búsquedas en internet puede hacer el modelo (solo Anthropic). */ web_search?: number; /** Especialista al que se le carga el gasto. */ agent?: string }
export interface AssistantReply {
  content: AssistantBlock[]; stop_reason: string; model: string;
  input_tokens: number; output_tokens: number; cache_write_tokens: number; cache_read_tokens: number;
  cost_nano: number; month_cost_nano: number; usd_clp: number;
}
export interface AssistantUsageGroup { key: string; calls: number; input_tokens: number; output_tokens: number; cache_write_tokens: number; cache_read_tokens: number; cost_nano: number }
export interface AssistantUsageRun { run_id: string; task: string; at: string; calls: number; models: string; cost_nano: number }
export interface AssistantUsage { month: string; usd_clp: number; budget_cents: number; total: AssistantUsageGroup; by_day: AssistantUsageGroup[]; by_model: AssistantUsageGroup[]; by_task: AssistantUsageGroup[]; runs: AssistantUsageRun[] }
export interface AssistantBrief { day: string; text: string; model: string; cost_nano: number; created_at: string }

/** Conexión de este computador con el NÚCLEO del computador central de la oficina. */
export interface OfficeView {
  linked: boolean;
  business: string | null;
  central: string | null;
  address: string | null;
  username: string | null;
  display_name: string | null;
  /** Nombre de este computador, para proponerlo al conectarse. */
  computer: string;
}

/** Modo oficina: ¿el computador central tiene otra versión de NÚCLEO? (D-OFICINA-03) */
export interface OfficeUpdate {
  /** El programa del central es distinto del de este computador y se puede copiar. */
  available: boolean;
  central_version: string;
  my_version: string;
  /** Por qué no se puede copiar, cuando no se puede. */
  note: string | null;
}

/** Guía de despacho: su folio en el SII y la factura que la cobra. */
export interface GuideStatus {
  /** La venta es una guía de despacho (la de NÚCLEO, una venta anotada con una guía o una guía importada). */
  is_guide: boolean;
  transfer_kind: number | null;
  /** La guía sacó la mercadería del stock. */
  moves_stock: boolean;
  folio: number | null;
  folio_date: string | null;
  invoice_uid: string | null;
  invoice_number: string | null;
  /** El tipo de traslado se factura (1, 2, 3, 6 y 9). */
  invoiceable: boolean;
  /** La factura descontará el stock: la guía fue un traslado que no lo movió. */
  invoice_moves_stock: boolean;
}

/** Facturar una guía: OC opcional y forma de pago. */
export interface GuideInvoiceInput {
  issue_date?: string | null;
  po_folio?: string | null;
  po_date?: string | null;
  mode: "contado" | "credito";
  method: string;
  due_date?: string | null;
  account_uid?: string | null;
}

/* ───── Mesa de pedidos ───── */

export type DeskStepState = "hecho" | "pendiente" | "no_aplica";
export interface DeskStep { state: DeskStepState; label: string }
export type DeskNext = "confirmar" | "cobrar" | "enviar" | "series" | "emitir" | "avisar" | "listo";
/** Una venta reciente con el paso en que va: confirmada → pagada → enviada → series → facturada → avisada. */
/** Hasta cuántas unidades va cada talla del courier. */
export interface SizeRule { up_to_units: number; size: string }
/** Cómo despacha el negocio: lo que no hay que preguntar en cada envío (D-ENVIO-01). */
export interface ShipRules { /** Lo que se declara como contenido. */ content: string; sizes: SizeRule[]; /** Datos sin los cuales no se despacha. */ required: string[]; /** Flujo web del courier. */ flow: string; carrier: string; /** Las ventas de Mercado Libre también llevan número de serie: la Mesa los pide. */ ml_serials?: boolean }
export interface ShipGap { field: string; label: string }
/** Lo que NÚCLEO sabe de un despacho antes de hacerlo: los datos listos y los que faltan. */
export interface ShipCheck { sale_uid: string; sale_number: string; shipment_uid: string | null; values: Record<string, string>; missing: ShipGap[]; /** "envio", "medidas", "regla" o "". */ size_source: string; /** La talla anotada contradice la regla del negocio. */ size_warning: string | null; pickup: boolean; dispatched: boolean; rules: ShipRules }
export interface DeskOrder extends SaleSummary {
  /** Datos que el courier exige y faltan: el pedido queda detenido en «enviar». */
  ship_missing?: string[];
  /** «pedido web N° 1272», «OC 129-1226». */
  reference: string | null;
  email: string | null;
  phone: string | null;
  /** «10 x RC-51H · 2 x RC-5+ Con sonda». */
  products: string | null;
  confirm: DeskStep;
  payment: DeskStep;
  shipping: DeskStep;
  serials: DeskStep;
  invoice: DeskStep;
  notice: DeskStep;
  shipment_uid: string | null;
  /** Número del envío que cuenta. */
  shipment_number?: string | null;
  /** Otros envíos abiertos de la venta: sobran y se anulan. */
  spare_shipments?: string[];
  size_warning?: string | null;
  carrier: string | null;
  tracking: string | null;
  tracking_url: string | null;
  pickup: boolean;
  sii_doc_id: number | null;
  invoice_label: string | null;
  next: DeskNext;
  next_label: string;
}
/** Aviso al cliente listo para revisar: correo (con la factura) y texto de WhatsApp. */
export interface NoticeDraft {
  mail: MailDraft;
  whatsapp: string;
  phone: string | null;
  sii_doc_id: number | null;
  attachment: string | null;
}

/** Correo ya revisado que sale solo a la hora indicada desde la casilla de la empresa. */
export interface ScheduledMail {
  uid: string;
  kind: MailKind;
  to_addr: string;
  subject: string;
  customer_name: string | null;
  reference: string | null;
  /** Hora de envío (UTC, RFC 3339). */
  send_at: string;
  status: "programado" | "enviado" | "fallido" | "cancelado" | "vencido";
  error: string | null;
  created_by: string;
  created_at: string;
  sent_at: string | null;
  attachments: string[];
}

/** Firma de correo de una persona del negocio: texto para `{firma}` y, opcional, HTML con logo. */
export interface UserSignature { username: string; display_name: string; text: string; html: string }

/* ───────────── NÚCLEO Agéntico: política, bandeja, misiones, Director, memoria ───────────── */

/** Tipos de cosas que salen del negocio y por las que NÚCLEO puede preguntar. */
export type OutKind = "correo" | "whatsapp" | "cobranza" | "compra";
/** Horario en que los agentes envían correos y mensajes (lo de la persona no se toca). */
export interface OutHours { enabled: boolean; from: string; to: string; weekdays_only: boolean }
export interface AgentPolicy {
  /** Pausa general: ningún agente actúa y ninguna misión avanza. */
  paused: boolean;
  /** "prudente", "equilibrado", "autonomo" o "personalizado". */
  profile: string;
  ask: Record<string, boolean>;
  /** La dejó la actualización con lo que regía antes (nadie la ha tocado todavía). */
  inherited: boolean;
  hours: OutHours;
  updated_by: string | null;
  updated_at: string | null;
}
export interface AgentPolicyInput { profile: string; ask?: Record<string, boolean>; hours?: OutHours | null }

/** Una solicitud de la bandeja de aprobaciones. */
export interface ApprovalRequest {
  id: number; at: string; kind: string; title: string; detail: string;
  /** "claude", "asistente" o "mision". */
  origin: string;
  agent: string | null; mission_id: number | null; step_id: number | null; requested_by: string;
  /** "pendiente", "aprobada", "rechazada", "vencida" o "anulada". */
  status: string;
  decided_by: string | null; decided_at: string | null; note: string | null; expires_at: string;
}

export interface MissionStep {
  id: number; seq: number; kind: string; title: string;
  /** "interno", "operacion", "externo" o "aprobacion". */
  effect: string;
  /** "pendiente", "en_curso", "hecho", "fallido", "omitido", "espera_aprobacion" o "desconocido". */
  status: string;
  result: Record<string, unknown> | null; detail: string | null; attempts: number;
  started_at: string | null; finished_at: string | null;
}
export interface Mission {
  id: number; uid: string; created_at: string; updated_at: string; template: string; agent: string; title: string;
  /** "persona", "claude", "asistente", "evento" o "programada". */
  origin: string;
  created_by: string;
  /** En sombra: anota lo que haría y no hace nada. */
  shadow: boolean;
  /** "en_curso", "espera_aprobacion", "pausada", "terminada", "fallida" o "cancelada". */
  status: string;
  status_note: string | null; params: Record<string, unknown>; summary: string | null;
  event_id: number | null; goal_id: number | null; budget_nano: number | null; spent_nano: number; finished_at: string | null;
  steps: MissionStep[];
}
/** Un envío de una misión: lo que salió, lo que falló y lo que no se sabe. */
export interface MissionEffect {
  id: number; idem_key: string; kind: string; subject: string; mission_id: number | null; step_id: number | null;
  /** "en_curso", "hecho", "fallido" o "desconocido". */
  status: string;
  detail: string | null; started_at: string; finished_at: string | null; resolved_by: string | null;
}

/** Un especialista con su ficha y cómo lo tiene configurado el negocio. */
export interface AgentProfile {
  id: string; name: string; purpose: string; flows: string[]; tools: string[]; recipe: string;
  /** Tiene su evaluación aprobada: puede llegar a trabajar solo. */
  evaluated: boolean;
  /** "operativo" o "en_preparacion". */
  stage: string;
  enabled: boolean;
  /** "propone" (sombra), "aprobacion" o "solo". */
  autonomy: string;
  budget_cents: number; configured: boolean; missions_done: number; approved: number; rejected: number; streak: number;
  /** Partes de la pasada que revisa en sus turnos. */ parts: string[];
  /** Horas de sus turnos («08:45,13:00»); vacío = sin turnos. */ hours: string;
  /** Puede elegirse «solo»: evaluación aprobada o confianza ganada en este negocio. */ can_go_alone: boolean;
  suggestion: string | null;
}
export interface AgentProfileInput { agent: string; enabled: boolean; autonomy: string; budget_cents: number; /** Sin dato = como estaban. */ hours?: string | null }

/* ───────── El equipo: respuestas anteriores, crecer, recados y turnos (D-AG-21 a D-AG-24) ───────── */

/** Una respuesta que ya dio el negocio, con lo que había preguntado el cliente. */
export interface ReplyExample { channel: "correo" | "whatsapp"; reference: string; contact: string; subject: string; question: string; answer: string; at: string }
export interface GrowthSettings { /** A quién buscar: rubros, tamaño, zona. */ target: string; /** Primeros contactos por día. */ daily_max: number; repeat_days: number; /** Cómo pedir que no le escriban más. */ optout: string }
export interface Opportunity { kind: "cotizacion" | "dejo_de_comprar" | "aniversario"; customer_uid: string | null; customer: string; email: string | null; phone: string | null; reference: string; why: string; amount_minor: number; days: number; products: string[]; public_buying: boolean; last_contact: string | null }
export type ProspectStatus = "nuevo" | "contactado" | "respondio" | "cotizado" | "cliente" | "descartado" | "no_contactar";
export interface Prospect { uid: string; name: string; rut: string | null; activity: string; place: string; contact_name: string; email: string; phone: string; website: string; source: string; why: string; status: ProspectStatus; customer: string | null; contacts: number; last_contact_at: string | null; next_on: string | null; notes: string; created_by: string; created_at: string }
export interface ProspectSaved { prospect: Prospect | null; /** Ya estaba anotado. */ existed: boolean; /** Ya es cliente. */ customer: string | null }
export interface ProspectBoard { settings: GrowthSettings; counts: [string, number][]; rows: Prospect[]; left_today: number }
export interface TeamNote { uid: string; from: string; /** Vacío = para todos. */ to: string; text: string; about: string; created_at: string; done_at: string | null; done_by: string | null; mine: boolean; read: boolean }
export interface TeamBoard { people: { username: string; name: string; me: boolean }[]; notes: TeamNote[]; unread: number }
export interface ShiftSettings { /** Horas de la pasada completa; vacío = solo cuando se pide. */ full_hours: string }
export interface ShiftDue { /** Vacío = la pasada completa. */ agent: string; name: string; parts: string[]; autonomy: string; hour: string; /** Turno de hoy a medias. */ resume: string | null }
export interface SquareSum { count: number; amount_minor: number }
/** Por qué el saldo de NÚCLEO no es el del banco, causa por causa. */
export interface BankSquare { account: string; date: string; first_date: string; bank_minor: number; books_minor: number; diff_minor: number; opening_minor: number; in_pending: SquareSum; out_pending: SquareSum; ignored: SquareSum; in_missing: SquareSum; out_missing: SquareSum; crossed_minor: number }

export interface AgentEvent {
  id: number; at: string; kind: string; title: string; payload: Record<string, unknown>;
  /** "nuevo", "tomado" o "descartado". */
  status: string;
  mission_id: number | null; template: string; agent: string; agent_enabled: boolean;
}
export interface MetricSpec { id: string; name: string; unit: string; direction: string; template: string }
export interface AgentGoal {
  uid: string; title: string; metric: string; metric_name: string; unit: string; direction: string;
  baseline: number; target: number; current: number; progress: number; due_on: string | null;
  /** "activo", "logrado" o "archivado". */
  status: string;
  created_by: string; created_at: string;
}
export interface AgentGoalInput { uid?: string; title: string; metric: string; target: number; due_on?: string | null }

export interface MemoryItem {
  uid: string;
  /** "regla", "hecho", "preferencia" o "aprendizaje". */
  kind: string;
  topic: string; text: string;
  /** "persona", "correccion", "documento" o "agente". */
  source: string;
  source_ref: string | null; author: string;
  /** "vigente", "propuesta" o "retirada". */
  status: string;
  valid_from: string; valid_until: string | null; expired: boolean; created_at: string; updated_at: string;
}
export interface MemoryInput { kind: string; topic: string; text: string; source_ref?: string | null; valid_until?: string | null; from_document?: boolean }

export interface AgentSpend { agent: string; budget_nano: number; spent_nano: number; held_nano: number; calls: number }
export interface BudgetView { month: string; budget_nano: number; spent_nano: number; held_nano: number; usd_clp: number; by_agent: AgentSpend[]; not_measured: string }

export interface AgentsOverview {
  policy: AgentPolicy;
  /** Si ahora está fuera del horario de envío, cuándo abre. */
  hours_wait: string | null;
  pending: ApprovalRequest[]; missions: Mission[]; agents: AgentProfile[]; events: AgentEvent[]; goals: AgentGoal[];
  unknown_effects: MissionEffect[]; memory_proposed: number; metrics: MetricSpec[]; budget: BudgetView | null;
}
export interface TickReport { paused: boolean; events: AgentEvent[]; missions: Mission[]; skipped: string[]; goals_reached: string[] }

/* ───────── Respuestas automáticas de correo y WhatsApp (D-AG-26) ───────── */

export type AutoReplyState = "trabajando" | "enviando" | "enviada" | "espera" | "omitida" | "fallo" | "descartada";
export interface AutoReplySettings {
  mail: boolean; whatsapp: boolean;
  /** Lo que se contesta solo: consulta, cotizacion, documento y estado. */
  topics: string[];
  /** Una cotización de más que esto la aprueba la persona (0 = sin tope). */
  quote_max_minor: number; quote_max_units: number;
  per_contact_day: number; per_day: number;
  skip_public: boolean; /** Usuario al que se le deja un recado por las compras públicas. */ public_to: string;
  /** Correos de gente del negocio que no son casillas de NÚCLEO. */
  team: string[];
  /** Carpeta de documentos que se pueden mandar a cualquiera. */
  share_folder: string;
  engine: "auto" | "local" | "asistente";
  every_min: number;
  /** Seguir contestando con la pantalla bloqueada por inactividad. */
  while_locked: boolean;
  mail_since: string; whatsapp_since: string;
  /** Reactivar un tema detenido: {tema: "ahora"}. */
  resumed: Record<string, string>;
}
export interface AutoReply {
  uid: string; channel: "correo" | "whatsapp"; reference: string; account: string; contact: string; contact_name: string; customer_uid: string | null;
  subject: string; question: string; topic: string; state: AutoReplyState; /** Por qué espera, se omitió o falló. */ why: string;
  answer: string; /** Con qué herramienta y datos sale (JSON). */ call: string; facts: string; files: string; engine: string; cost_nano: number;
  received_at: string; created_at: string; decided_at: string | null; /** Vacío = salió sola. */ decided_by: string;
  verdict: "" | "bien" | "mal"; fixed: string;
}
export interface AutoReplyTopic { id: string; label: string; enabled: boolean; /** Se detuvo por sus equivocaciones. */ paused: boolean; sent: number; good: number; bad: number }
export interface AutoReplyBoard { settings: AutoReplySettings; problems: string[]; local_ready: boolean; assistant_ready: boolean; waiting: number; sent_today: number; topics: AutoReplyTopic[]; rows: AutoReply[] }
export interface AutoReplyDue { mail: boolean; whatsapp: boolean; waits: string }
