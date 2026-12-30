// Backend del escritorio: comandos Rust (apps/desktop/src-tauri/src/commands.rs).
// Lo que aún no tiene comando responde con un error claro y la interfaz lo marca "próximamente".
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { AppError, type Backend, type Feature, type FileSource, type ImportView, type PurchaseFilter, type SaleFilter } from "./backend";
import type { AutoReply, AutoReplyBoard, AutoReplyDue, AutoReplySettings, BankSquare, GrowthSettings, Opportunity, Prospect, ProspectBoard, ProspectSaved, ReplyExample, ShiftDue, ShiftSettings, TeamBoard, TeamNote, DocContent, DocFolder, DocFoldersView, DocList, AgentCall, AgentDelegation, AgentDelegationInput,
  WebReader, ExtraInbox, InboxAsk, InboxFetch, SavedAttachment, LibraryItem, BusinessNotes, PendingNote, NoteWritten, ShipRules, ShipCheck, LibraryKind, AssistantBrief, AssistantTurnInput, AssistantChat, AssistantChatHead, AssistantProcedure, AssistantPass, AssistantPassSave, AssistantPassStep, AssistantPersona, AssistantReply, AssistantRequest, AssistantSetup, AssistantStatus, IaSetup, IaStatus, IaAsk, IaDecision, IaOrigin, IaOutcome, IaRun, IaProposal, IaSummary, IaValue, AssistantUsage, MailTemplate, AgentsOverview, AgentPolicy, AgentPolicyInput, AgentProfile, AgentProfileInput, ApprovalRequest, Mission, MissionEffect, TickReport, AgentEvent, AgentGoal, AgentGoalInput, MemoryItem, MemoryInput, BudgetView, 
  AlertItem, AlertSettings, CustomerInsights, ProductInsights, TrendPoint, HistoricalReport, HistoricalSale,
  AccountingMap, JournalEntry, LedgerAccount, LedgerAccountInput, ManualEntryInput, PeriodRow,
  ImportStatementResult, ReconcileAction, ReconciliationView, StatementLineInput,
  CreditDocInput, CustomerCredit, PendingDispatch, Promotion, PromotionInput, MlManualOrder, MlOrderRow, MlStatus, MlSyncReport, CreditNoteCandidate, CreditNoteDone, CreditNoteInput, CreditNoteView, CustomerBalance, RefundInput, VoidMoney, MlLink, AccessInput, AccessRow, BrowserActResult, BrowserPageState, BrowserRead, BrowserSavedFile, BrowserSettings, BrowserSignOutcome, BrowserView, SigningKeyStatus, QuoteDocSettings, QuoteEmitted, QuoteNumbering, QuoteTerms, WspDraft, WspPlan, WspSetup, WspStatus, SyncOutcome, SyncPairedDevice, SyncPairingCode, SyncView, WooCatalogItem, WooConnectInput, WooEquivalenceInput, WooOrderRow, WooPushReport, WooStatus, WooSyncReport, Shipment, ShipmentInput, WarehouseStockRow,
  Report, ReportDef, ReportParams,
  F22Inputs, F22View,
  IndicatorsView, LreExport, PayrollIndicators, PayrollSettings, PayrollView, PayslipMonth, PayslipView, PreviredView,
  SeveranceForm, SeveranceView, Worker, WorkerInput,
  F29Inputs, F29View, RcvImportReport, TaxDocInput, TaxProfile,
  ImportCostInput, ImportDetail, ImportInput, ImportReceiveLine, ImportStage, ImportSummary, IncotermDef,
  AccountInput, CalendarItem, CategoryInput, ReferenceKind, ExpenseCategory, ExpenseInsights, ExpenseDetail, ExpenseFilter, ExpenseInput, ExpenseSummary, LedgerRow, MoneyAccount,
  MoneyOverview, MoneyTransferInput, Recurring, RecurringInput, ChannelReclass, PaymentMoved, BalanceAdjustInput, BalanceAdjusted,
  AdjustmentInput, InventoryOverview, InventorySettings, ProductInventory, ReorderInput, StockDocDone, StockDocRow, StockEntryInput, TransferInput, Warehouse,
  AppInfo, AttachmentRow, AuditRow, BackupDone, BusinessProfile, BusinessSettings, ChainReport, CreatedCompany, CurrencyRow,
  Customer, CustomerDetail, Dashboard, EffectInput, EntityRef, ExternalRefInput, NewCustomer, NewProduct, NewUser, PermissionRow,
  PriceHistoryRow, Product, ProductCategory, ProductPatch, PurchaseDetail, PurchaseInput, PurchaseOrderDetail, PurchaseOrderInput, PurchaseOrderSummary,
  PurchaseSummary, ReceiveLine, NewSupplier, Supplier, SupplierDetail, QuoteDetail, QuoteInput, QuoteSummary, RateRow, RoleRow, SaleDetail, SaleInput,
  SaleSummary, SearchHit,
  SecuritySettings, SequenceRow, SessionInfo, UserPatch, UserRow,
  SiiDocument, SiiIssueInput, SiiIntercambioGuardado, SiiIntercambioInput, SiiIntercambioResumen, SiiLibro, SiiLibroInput, SiiPrintDoc, SiiSavedPdf, SiiSetup, SiiStatus, MailDraft, MailLogRow, MailPreset, MailSetup, MailStatus, MailTemplates,
  AutoDone, BankRule, BankRuleInput, CollectResult, CollectRound, CollectSettings, DigestPreview, DigestSettings, GoalProgress, RecurringNow, RecurringSale, RecurringSaleInput,
  Serial, SerialBulkReport, SerialFilter, SerialInput, StartFile, StartReport, OfficeView, OfficeUpdate, GuideStatus, GuideInvoiceInput,
  DeskOrder, NoticeDraft, ScheduledMail, UserSignature,
} from "./types";

interface CommandError { code: string; message: string }

/** Modo oficina: este computador trabaja conectado al NÚCLEO del computador central (docs/OFICINA.md). */
let officeMode = false;
export function setOfficeMode(on: boolean) { officeMode = on; }
export function isOfficeMode() { return officeMode; }
/** Lo que es de este computador aunque trabaje conectado: su ventana, su conexión y el acceso de Claude. */
function isLocal(cmd: string) {
  return cmd.startsWith("office_") || cmd.startsWith("agent_") || ["app_info", "set_window_title", "window_attention", "launch_company", "open_new_window"].includes(cmd);
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    // En modo oficina cada operación la atiende el central, con el usuario que entró desde aquí.
    if (officeMode && !isLocal(cmd)) return await invoke<T>("office_call", { cmd, args: args ?? {} });
    return await invoke<T>(cmd, args);
  } catch (e) {
    const err = e as Partial<CommandError>;
    throw new AppError(err.code ?? "interno", err.message ?? String(e));
  }
}

/** Texto vacío para los campos que se borran (contrato de `BusinessPatch` en Rust). */
function businessPatch(p: Partial<BusinessSettings>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (k === "tax_rate_ppm" || k === "tax_rule_source" || k === "logo") continue;
    if (k === "tax_rate_user_ppm") { out[k] = v ?? 0; continue; }
    out[k] = v === null ? "" : v;
  }
  return out;
}

/** Estado de la conexión de este computador con el NÚCLEO de la oficina (comandos locales). */
/** Aprobación de la persona para lo irreversible que pide el agente (approval.rs). Desde otro
 *  computador de la oficina siempre es una persona quien lo pide: no hay aviso que mostrar. */
async function approve(kind: "sii_enviar" | "sii_libro", ids: number[]): Promise<void> {
  if (!officeMode) await call<string>("approval_request", { kind, ids });
}

/** Aprobación de la persona para algo que sale del negocio y pide el agente: un correo, un WhatsApp
 *  o una tanda de cobranza (approval.rs, `approval_out`). Solo pregunta si la política del negocio lo
 *  pide; si quien envía es la persona, no aparece nada. */
async function approveOut(kind: "correo" | "whatsapp" | "cobranza", payload: unknown, scheduled = false): Promise<void> {
  if (!officeMode) await call<string>("approval_out", { kind, payload, scheduled });
}

export const office = {
  status: () => call<OfficeView>("office_status"),
  join: (code: string, name: string) => call<OfficeView>("office_join", { code, name }),
  login: (username: string, password: string) => call<OfficeView>("office_login", { username, password }),
  logout: () => call<OfficeView>("office_logout"),
  forget: () => call<OfficeView>("office_forget"),
  /** ¿El computador central tiene otra versión de NÚCLEO? */
  updateCheck: () => call<OfficeUpdate>("office_update_check"),
  /** Trae el programa del central y lo deja en lugar del de este computador. Después hay que reabrir. */
  updateApply: () => call<OfficeUpdate>("office_update_apply"),
  /** Reabre NÚCLEO con el programa recién traído. */
  updateRestart: () => call<void>("office_update_restart"),
};

export class TauriBackend implements Backend {
  readonly kind = "tauri" as const;
  readonly features: ReadonlySet<Feature> = new Set<Feature>([
    "clientes", "respaldos", "negocio", "busqueda", "usuarios", "documentos", "numeracion", "monedas", "auditoria",
    "productos", "ventas", "compras", "inventario", "dinero", "dashboard", "comex", "impuestos", "remuneraciones", "reportes", "promociones", "envios", "gastos",
  ]);

  async appInfo(): Promise<AppInfo> {
    return { ...(await call<Omit<AppInfo, "mode">>("app_info")), mode: "tauri" };
  }
  createCompany(name: string, profile: BusinessProfile) { return call<CreatedCompany>("create_company", { name, profile }); }
  openCompany(uid: string) { return call<SessionInfo>("open_company", { uid }); }
  launchCompany() { return call<string | null>("launch_company"); }
  openNewWindow(uid: string) { return call<void>("open_new_window", { uid }); }
  windowAttention() { return call<void>("window_attention"); }
  setWindowTitle(title: string) { return call<void>("set_window_title", { title }); }
  sessionInfo() { return call<SessionInfo>("session_info"); }
  login(username: string, password: string) { return call<SessionInfo>("login", { username, password }); }
  async logout(): Promise<SessionInfo> {
    if (officeMode) {
      // Salir del NÚCLEO de la oficina: vuelve a la pantalla de entrada de este computador.
      await call<OfficeView>("office_logout").catch(() => null);
      setOfficeMode(false);
      window.location.reload();
      return new Promise<SessionInfo>(() => {});
    }
    return call<SessionInfo>("logout");
  }
  recoverKey(uid: string, recovery: string) { return call<void>("recover_key", { uid, recovery }); }
  verifyAudit() { return call<ChainReport>("verify_audit"); }
  auditLog(query: string, beforeId?: number) { return call<AuditRow[]>("audit_log", { query, beforeId: beforeId ?? null }); }
  createBackup(password: string) { return call<BackupDone>("create_backup", { password }); }
  restoreBackup(path: string, password: string) { return call<{ name: string }>("restore_backup", { path, password }); }
  searchCustomers(query: string) { return call<Customer[]>("search_customers", { query }); }
  addCustomer(input: NewCustomer) { return call<Customer>("add_customer", { input }); }
  business() { return call<BusinessSettings>("business"); }
  updateBusiness(patch: Partial<BusinessSettings>) { return call<BusinessSettings>("update_business", { patch: businessPatch(patch) }); }
  setBusinessLogo(logo: string | null) { return call<BusinessSettings>("set_business_logo", { logo }); }
  security() { return call<SecuritySettings>("security"); }
  updateSecurity(settings: SecuritySettings) { return call<SecuritySettings>("update_security", { settings }); }
  globalSearch(query: string) { return call<SearchHit[]>("global_search", { query }); }

  listUsers() { return call<UserRow[]>("list_users"); }
  roles() { return call<{ roles: RoleRow[]; permissions: PermissionRow[] }>("roles"); }
  createUser(input: NewUser) { return call<UserRow>("create_user", { input: { ...input, password: input.password || null } }); }
  updateUser(uid: string, patch: UserPatch) { return call<UserRow>("update_user", { uid, patch }); }
  setPassword(uid: string, password: string | null) { return call<void>("set_password", { uid, password }); }
  updateRolePermissions(role: string, permissions: string[]) { return call<RoleRow>("update_role_permissions", { role, permissions }); }

  sequences() { return call<SequenceRow[]>("sequences"); }
  updateSequence(docType: string, prefix: string, nextNumber: number, width: number) {
    return call<SequenceRow>("update_sequence", { docType, prefix, nextNumber, width });
  }
  currencies() { return call<CurrencyRow[]>("currencies"); }
  rates(currency: string) { return call<RateRow[]>("rates", { currency }); }
  setRate(currency: string, date: string, rateE6: number, note?: string) { return call<void>("set_rate", { currency, date, rateE6, note: note ?? null }); }

  async addAttachment(source: FileSource, description: string | null, link: EntityRef | null): Promise<AttachmentRow> {
    if (!("path" in source)) throw new AppError("archivo", "Elige el archivo con el botón “Adjuntar”.");
    return call<AttachmentRow>("add_attachment", { path: source.path, description, link });
  }
  listAttachments(query: string, link: EntityRef | null) { return call<AttachmentRow[]>("list_attachments", { query, link }); }
  async exportAttachment(row: AttachmentRow): Promise<boolean> {
    const path = await save({ defaultPath: row.file_name, title: "Guardar una copia del documento" });
    if (!path) return false;
    await call<void>("export_attachment", { uid: row.uid, path });
    return true;
  }
  attachmentPreview(uid: string) { return call<string | null>("attachment_preview", { uid }); }
  archiveAttachment(uid: string, reason: string) { return call<void>("archive_attachment", { uid, reason }); }

  async ruleValue(): Promise<{ value: number; source: string } | null> { return null; }
  dashboard() { return call<Dashboard>("dashboard"); }
  alerts() { return call<AlertItem[]>("alerts"); }
  alertSettings() { return call<AlertSettings>("alert_settings"); }
  updateAlertSettings(settings: AlertSettings) { return call<AlertSettings>("update_alert_settings", { settings }); }
  productInsights(windowDays: number) { return call<ProductInsights>("product_insights", { windowDays }); }
  productTrend(uid: string) { return call<TrendPoint[]>("product_trend", { uid }); }
  customerInsights() { return call<CustomerInsights>("customer_insights"); }
  importBankStatement(accountUid: string, fileName: string | null, lines: StatementLineInput[]) { return call<ImportStatementResult>("import_bank_statement", { input: { account_uid: accountUid, file_name: fileName, lines } }); }
  bankReconciliation(accountUid: string) { return call<ReconciliationView>("bank_reconciliation", { accountUid }); }
  reconcileBankLine(lineUid: string, action: ReconcileAction) {
    return call<ReconciliationView>("reconcile_bank_line", { lineUid, action: { kind: action.kind, target_uid: action.target_uid ?? null, category_id: action.category_id ?? null, description: action.description ?? null, tax_included: action.tax_included ?? null, supplier_uid: action.supplier_uid ?? null, note: action.note ?? null } });
  }
  autoReconcileBank(accountUid: string) { return call<ReconciliationView>("auto_reconcile_bank", { accountUid }); }
  deleteBankStatement(statementUid: string) { return call<void>("delete_bank_statement", { statementUid }); }
  ledgerAccounts() { return call<LedgerAccount[]>("ledger_accounts"); }
  saveLedgerAccount(input: LedgerAccountInput) { return call<LedgerAccount[]>("save_ledger_account", { input: { code: input.code ?? null, parent_code: input.parent_code ?? null, name: input.name, simple_name: input.simple_name ?? null } }); }
  accountingMap() { return call<AccountingMap>("accounting_map"); }
  updateAccountingMap(map: AccountingMap) { return call<AccountingMap>("update_accounting_map", { map }); }
  journal(from: string, to: string) { return call<JournalEntry[]>("journal", { from, to }); }
  accountingPeriods() { return call<PeriodRow[]>("accounting_periods"); }
  closePeriod(period: string) { return call<PeriodRow[]>("close_period", { period }); }
  reopenPeriod(period: string, reason: string) { return call<PeriodRow[]>("reopen_period", { period, reason }); }
  addManualEntry(input: ManualEntryInput) { return call<JournalEntry>("add_manual_entry", { input: { ...input, lines: input.lines.map((l) => ({ ...l, memo: l.memo ?? null })) } }); }
  reverseManualEntry(uid: string, reason: string) { return call<JournalEntry>("reverse_manual_entry", { uid, reason }); }
  customer(uid: string) { return call<CustomerDetail>("customer", { uid }); }
  searchProducts(query: string) { return call<Product[]>("search_products", { query }); }
  addProduct(input: NewProduct) { return call<Product>("add_product", { input }); }
  updateProduct(uid: string, patch: ProductPatch) { return call<Product>("update_product", { uid, patch }); }
  updateCustomer(uid: string, input: NewCustomer) { return call<Customer>("update_customer", { uid, input }); }
  promotions() { return call<Promotion[]>("promotions"); }
  savePromotion(uid: string | null, input: PromotionInput) { return call<Promotion[]>("save_promotion", { uid, input }); }
  setPromotionActive(uid: string, active: boolean) { return call<Promotion[]>("set_promotion_active", { uid, active }); }
  deletePromotion(uid: string) { return call<Promotion[]>("delete_promotion", { uid }); }
  shipments(saleUid?: string | null) { return call<Shipment[]>("shipments", { saleUid: saleUid ?? null }); }
  shipRules() { return call<ShipRules>("ship_rules"); }
  shipRulesSave(rules: ShipRules) { return call<ShipRules>("save_ship_rules", { rules }); }
  shipCheck(saleUid: string) { return call<ShipCheck>("ship_check", { saleUid }); }
  deskOrders(days?: number | null) { return call<DeskOrder[]>("desk_orders", { days: days ?? null }); }
  deskNotice(saleUid: string) { return call<NoticeDraft>("desk_notice", { saleUid }); }
  deskMarkNotified(saleUid: string, via: "whatsapp" | "telefono" | "otro") { return call<DeskOrder>("desk_mark_notified", { saleUid, via }); }
  deskPickup(saleUid: string) { return call<DeskOrder>("desk_pickup", { saleUid }); }
  voidShipment(uid: string, reason: string) { return call<Shipment>("void_shipment", { uid, reason }); }
  saveShipment(uid: string | null, input: ShipmentInput) { return call<Shipment>("save_shipment", { uid, input }); }
  mlStatus() { return call<MlStatus>("ml_status"); }
  mlSaveApp(clientId: string, clientSecret: string, redirectUri?: string | null) { return call<MlStatus>("ml_save_app", { clientId, clientSecret, redirectUri: redirectUri ?? null }); }
  mlConnect() { return call<string>("ml_connect"); }
  mlWait() { return call<MlStatus>("ml_wait"); }
  mlFinish(input: string) { return call<MlStatus>("ml_finish", { input }); }
  mlDisconnect() { return call<MlStatus>("ml_disconnect"); }
  mlSync(from?: string | null) { return call<MlSyncReport>("ml_sync", { from: from ?? null }); }
  mlOrders(limit?: number) { return call<MlOrderRow[]>("ml_orders", { limit: limit ?? null }); }
  mlRegisterManual(orders: MlManualOrder[]) { return call<MlSyncReport>("ml_register_manual", { orders }); }
  mlLinks() { return call<MlLink[]>("ml_links"); }
  async mlLinkSku(sku: string, productUid: string) { await call<null>("ml_link_sku", { sku, productUid }); }
  async mlLinkItem(itemId: string, variationId: string | null, productUid: string, title?: string | null) { await call<null>("ml_link_item", { itemId, variationId, productUid, title: title ?? null }); }
  quoteDocSettings() { return call<QuoteDocSettings>("quote_doc_settings"); }
  saveQuoteDocSettings(settings: QuoteDocSettings) { return call<QuoteDocSettings>("save_quote_doc_settings", { settings }); }
  quoteNumbering() { return call<QuoteNumbering>("quote_numbering"); }
  quoteTerms(uid: string) { return call<QuoteTerms>("quote_terms", { uid }); }
  saveQuoteTerms(uid: string, terms: QuoteTerms) { return call<QuoteTerms>("save_quote_terms", { uid, terms }); }
  saveQuotePdf(uid: string, _fileName: string, pdf: Uint8Array) {
    // Los bytes viajan en base64; el nombre del archivo lo decide el escritorio (número y cliente).
    let bin = "";
    for (let i = 0; i < pdf.length; i += 0x8000) bin += String.fromCharCode(...pdf.subarray(i, i + 0x8000));
    return call<QuoteEmitted>("save_quote_pdf", { uid, data: btoa(bin) });
  }
  syncStatus() { return call<SyncView>("sync_status"); }
  syncEnable(on: boolean) { return call<SyncView>("sync_enable", { on }); }
  syncPairStart() { return call<SyncPairingCode>("sync_pair_start"); }
  syncPairCancel() { return call<SyncView>("sync_pair_cancel"); }
  syncRevoke(deviceUid: string) { return call<SyncView>("sync_revoke", { deviceUid }); }
  syncJoin(code: string, name: string) { return call<SyncPairedDevice>("sync_join", { code, name }); }
  syncNow() { return call<SyncOutcome>("sync_now"); }
  accesses() { return call<AccessRow[]>("accesses"); }
  saveAccess(uid: string | null, input: AccessInput) { return call<AccessRow>("save_access", { uid, input }); }
  deleteAccess(uid: string) { return call<AccessRow[]>("delete_access", { uid }); }
  browserInfo() { return call<BrowserView>("browser_info"); }
  browserSaveSettings(input: BrowserSettings) { return call<BrowserView>("browser_save_settings", { input }); }
  browserGrant(uid: string, on: boolean) { return call<BrowserView>("browser_grant", { uid, on }); }
  browserOpen(url: string | null, access: string | null, compat = false) { return call<BrowserPageState>("browser_open", { url, access, compat }); }
  browserState() { return call<BrowserPageState>("browser_state"); }
  browserRead(diag = false) { return call<BrowserRead>("browser_read", { diag }); }
  browserReaders() { return call<WebReader[]>("browser_readers"); }
  browserSaveReader(reader: WebReader) { return call<WebReader[]>("browser_save_reader", { reader }); }
  browserDeleteReader(name: string) { return call<WebReader[]>("browser_delete_reader", { name }); }
  browserAct(op: "clic" | "escribir" | "elegir" | "volver", target: number | null, text: string | null = null, enter = false, option: string | null = null) {
    return call<BrowserActResult>("browser_act", { action: { op, target, text, enter, option } });
  }
  browserSaveFile(target: number | null, url: string | null, name: string, folder: string | null = null, download: string | null = null) { return call<BrowserSavedFile>("browser_save_file", { target, url, name, folder, download }); }
  browserLogin(access: string, submit: boolean) { return call<BrowserActResult>("browser_login", { access, submit }); }
  browserUpload(target: number | null, files: string[], folder: string | null, zone: string | null = null) { return call<BrowserActResult>("browser_upload", { target, zone, file: files.join("|"), folder }); }
  docFolders() { return call<DocFoldersView>("doc_folders"); }
  docFoldersSave(folders: DocFolder[]) { return call<DocFoldersView>("doc_folders_save", { folders }); }
  docList(folder: string, sub: string | null = null, query: string | null = null) { return call<DocList>("doc_list", { folder, sub, query }); }
  docRead(folder: string, file: string) { return call<DocContent>("doc_read", { folder, file }); }
  browserSign(sale: string | null, note: string | null) { return call<BrowserSignOutcome>("browser_sign", { sale, note }); }
  signingKeyStatus() { return call<SigningKeyStatus>("signing_key_status"); }
  saveSigningKey(key: string, declared: boolean) { return call<SigningKeyStatus>("save_signing_key", { key, declared }); }
  deleteSigningKey() { return call<SigningKeyStatus>("delete_signing_key"); }
  browserClose() { return call<void>("browser_close"); }
  browserCover(on: boolean, whatsapp: boolean) { return call<void>("browser_cover", { on, whatsapp }); }
  wooStatus() { return call<WooStatus>("woo_status"); }
  wooConnect(input: WooConnectInput) { return call<WooStatus>("woo_connect", { input }); }
  wooDisconnect() { return call<WooStatus>("woo_disconnect"); }
  wooSync(from?: string | null) { return call<WooSyncReport>("woo_sync", { from: from ?? null }); }
  wooOrders(limit?: number) { return call<WooOrderRow[]>("woo_orders", { limit: limit ?? null }); }
  wooPush(stock: boolean, prices: boolean, apply: boolean) { return call<WooPushReport>("woo_push", { stock, prices, apply }); }
  wooCatalog() { return call<WooCatalogItem[]>("woo_catalog"); }
  wooSaveEquivalence(input: WooEquivalenceInput) { return call<void>("woo_save_equivalence", { input }); }
  assistantStatus() { return call<AssistantStatus>("assistant_status"); }
  assistantSave(setup: AssistantSetup) { return call<AssistantStatus>("assistant_save", { setup }); }
  assistantSavePersona(persona: AssistantPersona) { return call<AssistantStatus>("assistant_save_persona", { persona }); }
  assistantDisconnect() { return call<AssistantStatus>("assistant_disconnect"); }
  assistantTest() { return call<string[]>("assistant_test"); }
  iaStatus() { return call<IaStatus>("ia_status"); }
  iaSave(setup: IaSetup) { return call<IaStatus>("ia_save", { setup }); }
  iaDisconnect() { return call<IaStatus>("ia_disconnect"); }
  iaTest() { return call<IaStatus>("ia_test"); }
  iaRun(ask: IaAsk) { return call<IaRun>("ia_run", { ask }); }
  iaAsk(ask: IaAsk, origin: IaOrigin, ficha: boolean) { return call<IaOutcome>("ia_ask", { ask, origin, ficha }); }
  iaProposals(status: "pendiente" | "resueltas" | "todas", limit: number) { return call<IaProposal[]>("ia_proposals", { status, limit }); }
  iaResolve(uid: string, decision: IaDecision) { return call<IaProposal>("ia_resolve", { uid, decision }); }
  iaSummary(days: number) { return call<IaSummary>("ia_summary", { days }); }
  iaFicha() { return call<IaValue | null>("ia_ficha"); }
  async iaExport(): Promise<number | null> {
    const path = await save({ defaultPath: "propuestas-ia.jsonl", title: "Guardar las propuestas resueltas", filters: [{ name: "JSON por líneas", extensions: ["jsonl"] }] });
    if (!path) return null;
    return call<number>("ia_export_file", { path });
  }
  assistantMessage(request: AssistantRequest) { return call<AssistantReply>("assistant_message", { request }); }
  assistantUsage(month: string) { return call<AssistantUsage>("assistant_usage", { month }); }
  assistantFacts() { return call<string>("assistant_facts"); }
  assistantNotes() { return call<BusinessNotes>("assistant_notes"); }
  assistantNotesSave(text: string) { return call<BusinessNotes>("assistant_notes_save", { text }); }
  assistantNotePropose(text: string) { return call<PendingNote>("assistant_note_propose", { text }); }
  assistantNoteWrite(text: string, section: string, direct: boolean) { return call<NoteWritten>("assistant_note_write", { text, section, direct }); }
  assistantNoteForget(text: string, section = "") { return call<string>("assistant_note_forget", { text, section }); }
  assistantNoteResolve(id: number, accept: boolean) { return call<BusinessNotes>("assistant_note_resolve", { id, accept }); }
  assistantChatSave(turn: AssistantTurnInput) { return call<string>("assistant_chat_save", { turn }); }
  assistantChats(query: string, limit: number) { return call<AssistantChatHead[]>("assistant_chats", { query, limit }); }
  assistantChat(uid: string) { return call<AssistantChat>("assistant_chat", { uid }); }
  assistantChatDelete(uid: string) { return call<void>("assistant_chat_delete", { uid }); }
  assistantRecall(current: string) { return call<string>("assistant_recall", { current }); }
  assistantHistory(query: string, day: string, id: number) { return call<string>("assistant_history", { query, day, id }); }
  assistantProcedures() { return call<AssistantProcedure[]>("assistant_procedures"); }
  assistantProcedureSave(name: string, title: string, text: string) { return call<AssistantProcedure>("assistant_procedure_save", { name, title, text }); }
  assistantProcedureDelete(name: string) { return call<void>("assistant_procedure_delete", { name }); }
  assistantPassStart(extra: string, steps: AssistantPassStep[], agent = "") { return call<AssistantPass>("assistant_pass_start", { extra, steps, agent }); }
  replyExamplesAdd(examples: ReplyExample[]) { return call<number>("reply_examples_add", { examples }); }
  replyExamplesFind(text: string, contact: string, channel: "correo" | "whatsapp", limit: number) { return call<ReplyExample[]>("reply_examples_find", { text, contact, channel, limit }); }
  replyExamplesCount() { return call<[number, number]>("reply_examples_count"); }
  replyExamplesList(limit: number) { return call<ReplyExample[]>("reply_examples_list", { limit }); }
  replyExamplesClear() { return call<number>("reply_examples_clear"); }
  growthSettings() { return call<GrowthSettings>("growth_settings"); }
  growthSettingsSave(settings: GrowthSettings) { return call<GrowthSettings>("growth_settings_save", { settings }); }
  opportunities(all: boolean) { return call<Opportunity[]>("opportunities", { all }); }
  prospects(status: string, query: string, limit: number) { return call<ProspectBoard>("prospects", { status, query, limit }); }
  prospectSave(prospect: Partial<Prospect> & { name: string; source: string }) { return call<ProspectSaved>("prospect_save", { prospect }); }
  prospectMove(uid: string, status: string, note: string, next_on: string | null) { return call<Prospect>("prospect_move", { uid, status, note, nextOn: next_on }); }
  teamBoard(onlyOpen: boolean, limit: number) { return call<TeamBoard>("team_board", { onlyOpen, limit }); }
  teamNoteSend(to: string, text: string, about: string) { return call<TeamNote>("team_note_send", { to, text, about }); }
  teamNotesRead(uids: string[]) { return call<void>("team_notes_read", { uids }); }
  teamNoteDone(uid: string, done: boolean) { return call<void>("team_note_done", { uid, done }); }
  shiftSettings() { return call<ShiftSettings>("shift_settings"); }
  shiftSettingsSave(settings: ShiftSettings) { return call<ShiftSettings>("shift_settings_save", { settings }); }
  shiftDue() { return call<ShiftDue | null>("shift_due"); }
  autoReplyBoard(view: string, limit: number) { return call<AutoReplyBoard>("auto_reply_board", { view, limit }); }
  autoReplySettings() { return call<AutoReplySettings>("auto_reply_settings"); }
  autoReplySettingsSave(settings: AutoReplySettings) { return call<AutoReplySettings>("auto_reply_settings_save", { settings }); }
  autoReplyDue() { return call<AutoReplyDue>("auto_reply_due"); }
  autoReplyKnown(channel: string, refs: string[]) { return call<string[]>("auto_reply_known", { channel, refs }); }
  autoReplyOpen(message: AutoReply) { return call<AutoReply | null>("auto_reply_open", { message }); }
  autoReplySave(message: AutoReply) { return call<AutoReply>("auto_reply_save", { message }); }
  autoReplySend(uid: string) { return call<AutoReply>("auto_reply_send", { uid }); }
  autoReplyResolve(uid: string, sent: boolean, text: string) { return call<AutoReply>("auto_reply_resolve", { uid, sent, text }); }
  autoReplyJudge(uid: string, good: boolean, fixed: string) { return call<AutoReply>("auto_reply_judge", { uid, good, fixed }); }
  async trainingExport(): Promise<[number, number] | null> {
    const dir = await open({ directory: true, title: "Dónde guardar el material de entrenamiento" });
    if (typeof dir !== "string") return null;
    return call<[number, number]>("training_export", { dir });
  }
  bankSquare(accountUid: string) { return call<BankSquare | null>("bank_square", { accountUid }); }
  assistantPassSave(uid: string, pass: AssistantPassSave) { return call<AssistantPass>("assistant_pass_save", { uid, pass }); }
  assistantPasses(limit: number) { return call<AssistantPass[]>("assistant_passes", { limit }); }
  assistantBriefToday() { return call<AssistantBrief | null>("assistant_brief_today"); }
  assistantBrief() { return call<AssistantBrief>("assistant_brief"); }
  agentCallBegin(tool: string, args: Record<string, unknown>) { return call<number | null>("agent_call_begin", { tool, args }); }
  agentCallEnd(id: number | null, ok: boolean, detail?: string) { return call<void>("agent_call_end", { id, ok, detail: detail ?? null }); }
  agentCalls(limit?: number) { return call<AgentCall[]>("agent_calls", { limit: limit ?? null }); }
  agentDelegation() { return call<AgentDelegation>("agent_delegation"); }
  agentDelegationSet(input: AgentDelegationInput) { return call<AgentDelegation>("agent_delegation_set", { delegation: input }); }
  wspStatus() { return call<WspStatus>("wsp_status"); }
  wspSave(setup: WspSetup) { return call<WspStatus>("wsp_save", { setup }); }
  async wspPlan(draft: WspDraft) { await approveOut("whatsapp", draft); return call<WspPlan>("wsp_plan", { draft }); }
  wspRecord(plan: WspPlan, sent: boolean, detail?: string) { return call<void>("wsp_record", { plan, sent, detail: detail ?? null }); }
  mailStatus() { return call<MailStatus>("mail_status"); }
  mailPresets() { return call<MailPreset[]>("mail_presets"); }
  mailSave(setup: MailSetup) { return call<MailStatus>("mail_save", { setup }); }
  mailDisconnect() { return call<MailStatus>("mail_disconnect"); }
  mailTemplates() { return call<MailTemplates>("mail_templates"); }
  mailSaveTemplates(templates: MailTemplates) { return call<MailTemplates>("mail_save_templates", { templates }); }
  mailDraft(kind: "envio" | "cobro" | "promocion", reference: string) { return call<MailDraft>("mail_draft", { kind, reference }); }
  async mailSend(draft: MailDraft) { await approveOut("correo", draft); return call<MailLogRow>("mail_send", { draft }); }
  async mailSchedule(draft: MailDraft, sendAt: string) { await approveOut("correo", draft, true); return call<ScheduledMail>("mail_schedule", { draft, sendAt }); }
  mailScheduled(all = false) { return call<ScheduledMail[]>("mail_scheduled", { all }); }
  mailCancelScheduled(uid: string) { return call<ScheduledMail>("mail_cancel_scheduled", { uid }); }
  mailSignatures() { return call<UserSignature[]>("mail_signatures"); }
  mailSaveSignature(username: string, text: string, html: string) { return call<UserSignature[]>("mail_save_signature", { username, text, html }); }
  autoRun() { return call<AutoDone[]>("auto_run"); }
  collectRound() { return call<CollectRound>("collect_round"); }
  collectSaveSettings(settings: CollectSettings) { return call<CollectSettings>("collect_save_settings", { settings }); }
  async collectSend(customerUids?: string[] | null) { await approveOut("cobranza", { customer_uids: customerUids ?? null }); return call<CollectResult>("collect_send", { customerUids: customerUids ?? null }); }
  agentsOverview() { return call<AgentsOverview>("agents_overview"); }
  agentsPolicySet(input: AgentPolicyInput) { return call<AgentPolicy>("agents_policy_set", { input: { profile: input.profile, ask: input.ask ?? {}, hours: input.hours ?? null } }); }
  agentsPause(paused: boolean) { return call<AgentPolicy>("agents_pause", { paused }); }
  agentsProfileSet(input: AgentProfileInput) { return call<AgentProfile>("agents_profile_set", { input }); }
  agentsOutWait() { return call<string | null>("agents_out_wait"); }
  agentsApprovals(onlyPending = true) { return call<ApprovalRequest[]>("agents_approvals", { onlyPending }); }
  agentsApprovalDecide(id: number, approve: boolean, note?: string) { return call<ApprovalRequest>("agents_approval_decide", { id, approve, note: note ?? null }); }
  missionCreate(template: string, params?: Record<string, unknown>, shadow = false) { return call<Mission>("mission_create", { template, params: params ?? {}, shadow }); }
  missionGet(id: number) { return call<Mission>("mission_get", { id }); }
  missionsList(onlyActive = false) { return call<Mission[]>("missions_list", { onlyActive }); }
  missionRun(id: number) { return call<Mission>("mission_run", { id }); }
  missionCancel(id: number, note?: string) { return call<Mission>("mission_cancel", { id, note: note ?? null }); }
  missionPause(id: number, paused: boolean) { return call<Mission>("mission_pause", { id, paused }); }
  missionEffects(id: number) { return call<MissionEffect[]>("mission_effects", { id }); }
  missionEffectResolve(effectId: number, happened: boolean) { return call<MissionEffect>("mission_effect_resolve", { effectId, happened }); }
  agentsTick() { return call<TickReport>("agents_tick"); }
  agentsEvents(onlyNew = true) { return call<AgentEvent[]>("agents_events", { onlyNew }); }
  agentsEventTake(id: number) { return call<Mission>("agents_event_take", { id }); }
  agentsEventDismiss(id: number) { return call<void>("agents_event_dismiss", { id }); }
  goalsList(archived = false) { return call<AgentGoal[]>("goals_list", { archived }); }
  goalSave(goal: AgentGoalInput) { return call<AgentGoal>("goal_save", { goal: { uid: goal.uid ?? "", title: goal.title, metric: goal.metric, target: goal.target, due_on: goal.due_on ?? null } }); }
  goalArchive(uid: string) { return call<void>("goal_archive", { uid }); }
  memoryList(status = "", topic = "") { return call<MemoryItem[]>("memory_list", { status, topic }); }
  memorySearch(query: string, limit = 8) { return call<MemoryItem[]>("memory_search", { query, limit }); }
  memoryAdd(item: MemoryInput) { return call<MemoryItem>("memory_add", { item }); }
  memoryCorrect(uid: string, item: MemoryInput) { return call<MemoryItem>("memory_correct", { uid, item }); }
  memoryResolve(uid: string, accept: boolean) { return call<MemoryItem>("memory_resolve", { uid, accept }); }
  memoryRetire(uid: string) { return call<void>("memory_retire", { uid }); }
  followupTemplate() { return call<MailTemplate>("followup_template"); }
  followupTemplateSave(template: MailTemplate) { return call<MailTemplate>("followup_template_save", { template }); }
  assistantBudget() { return call<BudgetView>("assistant_budget"); }
  digestPreview() { return call<DigestPreview>("digest_preview"); }
  digestSaveSettings(settings: DigestSettings) { return call<DigestPreview>("digest_save_settings", { settings }); }
  digestSend() { return call<string>("digest_send"); }
  salesGoal() { return call<GoalProgress | null>("sales_goal"); }
  recurringSales() { return call<RecurringSale[]>("recurring_sales"); }
  saveRecurringSale(input: RecurringSaleInput, uid?: string | null) { return call<RecurringSale>("save_recurring_sale", { input, uid: uid ?? null }); }
  deleteRecurringSale(uid: string) { return call<void>("delete_recurring_sale", { uid }); }
  recurringRunNow(uid: string) { return call<RecurringNow>("recurring_run_now", { uid }); }
  bankRules() { return call<BankRule[]>("bank_rules"); }
  saveBankRule(input: BankRuleInput, uid?: string | null) { return call<BankRule[]>("save_bank_rule", { input, uid: uid ?? null }); }
  deleteBankRule(uid: string) { return call<BankRule[]>("delete_bank_rule", { uid }); }
  serials(filter?: SerialFilter) { return call<Serial[]>("serials", { filter: filter ?? {} }); }
  saveSerial(input: SerialInput, uid?: string | null) { return call<Serial>("save_serial", { input, uid: uid ?? null }); }
  addSerials(productUid: string, serials: string[]) { return call<SerialBulkReport>("add_serials", { productUid, serials }); }
  assignSerials(saleUid: string, serialUids: string[]) { return call<Serial[]>("assign_serials", { saleUid, serialUids }); }
  releaseSerial(uid: string) { return call<Serial>("release_serial", { uid }); }
  deleteSerial(uid: string) { return call<void>("delete_serial", { uid }); }
  siiStartImport(files: StartFile[]) { return call<StartReport>("sii_start_import", { files }); }
  mailTest(to?: string | null) { return call<MailLogRow>("mail_test", { to: to ?? null }); }
  mailLog(customerUid?: string | null, limit?: number) { return call<MailLogRow[]>("mail_log", { customerUid: customerUid ?? null, limit: limit ?? null }); }
  mailInbox(ask: InboxAsk) { return call<InboxFetch>("mail_inbox", { ask }); }
  mailInboxAttachment(uid: number, index: number, account?: string | null, messageId?: string | null) { return call<SavedAttachment>("mail_inbox_attachment", { uid, index, account: account ?? null, messageId: messageId ?? null }); }
  mailInboxAccountSave(account: ExtraInbox) { return call<MailStatus>("mail_inbox_account_save", { account }); }
  mailInboxAccountDelete(email: string) { return call<MailStatus>("mail_inbox_account_delete", { email }); }
  libraryList(kind: LibraryKind) { return call<LibraryItem[]>("library_list", { kind }); }
  librarySave(item: LibraryItem) { return call<LibraryItem[]>("library_save", { item }); }
  libraryApproveReply(name: string, approved: boolean) { return call<LibraryItem[]>("library_approve_reply", { name, approved }); }
  libraryApprove(name: string, approved: boolean) { return call<LibraryItem[]>("library_approve", { name, approved }); }
  libraryDelete(kind: LibraryKind, name: string) { return call<LibraryItem[]>("library_delete", { kind, name }); }
  siiStatus() { return call<SiiStatus>("sii_status"); }
  siiSaveSetup(setup: SiiSetup) { return call<SiiStatus>("sii_save_setup", { setup }); }
  siiLoadCertificate(path: string, password: string) { return call<SiiStatus>("sii_load_certificate", { path, password }); }
  siiLoadCaf(path: string) { return call<SiiStatus>("sii_load_caf", { path }); }
  siiTestConnection() { return call<string>("sii_test_connection"); }
  siiDocuments(limit?: number) { return call<SiiDocument[]>("sii_documents", { limit: limit ?? null }); }
  siiIssue(input: SiiIssueInput) { return call<SiiDocument>("sii_issue", { input }); }
  siiSaleDraft(saleUid: string) { return call<SiiIssueInput>("sii_sale_draft", { saleUid }); }
  /** Enviar al SII no se deshace: si lo pide el agente, NÚCLEO muestra antes a la persona un aviso propio del sistema (approval.rs). */
  async siiSend(ids: number[]) { await approve("sii_enviar", ids); return call<SiiDocument[]>("sii_send", { ids }); }
  siiCheck(id: number) { return call<SiiDocument[]>("sii_check", { id }); }
  siiXmlDraft(id: number) { return call<MailDraft>("sii_xml_draft", { id }); }
  siiSetCasilla(id: number, emails: string) { return call<SiiDocument>("sii_set_casilla", { id, emails }); }
  siiClaims(ids?: number[]) { return call<SiiDocument[]>("sii_claims", { ids: ids ?? null }); }
  async siiExportXml(doc: SiiDocument): Promise<boolean> {
    const path = await save({ defaultPath: `DTE-${doc.tipo}-${doc.folio}.xml`, title: "Guardar el XML firmado", filters: [{ name: "XML", extensions: ["xml"] }] });
    if (!path) return false;
    await call<void>("sii_export_xml", { id: doc.id, path });
    return true;
  }
  siiPrintData(id: number) { return call<SiiPrintDoc>("sii_document_print", { id }); }
  siiPdfFolder() { return call<string | null>("sii_pdf_folder"); }
  siiSetPdfFolder(folder: string | null) { return call<string | null>("sii_set_pdf_folder", { folder }); }
  siiPdfPending() { return call<SiiDocument[]>("sii_pdf_pending"); }
  siiAwaitingStatus() { return call<SiiDocument[]>("sii_awaiting_status"); }
  siiSavePdf(id: number, folder: string | null, pdf: Uint8Array, cedible = false) {
    let bin = "";
    for (let i = 0; i < pdf.length; i += 0x8000) bin += String.fromCharCode(...pdf.subarray(i, i + 0x8000));
    return call<SiiSavedPdf>("sii_save_pdf", { id, folder, data: btoa(bin), cedible });
  }
  siiIntercambioLeer(path: string) { return call<SiiIntercambioResumen>("sii_intercambio_leer", { path }); }
  siiIntercambioResponder(path: string, carpeta: string, input: SiiIntercambioInput) { return call<SiiIntercambioGuardado>("sii_intercambio_responder", { path, carpeta, input }); }
  siiLibroCreate(input: SiiLibroInput) { return call<SiiLibro>("sii_libro_create", { input }); }
  siiLibros() { return call<SiiLibro[]>("sii_libros"); }
  async siiLibroSend(id: number) { await approve("sii_libro", [id]); return call<SiiLibro>("sii_libro_send", { id }); }
  siiLibroCheck(id: number) { return call<SiiLibro>("sii_libro_check", { id }); }
  async siiLibroExportXml(l: SiiLibro): Promise<boolean> {
    const path = await save({ defaultPath: `Libro-${l.operacion}-${l.periodo}.xml`, title: "Guardar el libro firmado", filters: [{ name: "XML", extensions: ["xml"] }] });
    if (!path) return false;
    await call<void>("sii_libro_export_xml", { id: l.id, path });
    return true;
  }
  pendingDispatches() { return call<PendingDispatch[]>("pending_dispatches"); }
  dispatchItems(id: number, qtyMilli: number, date?: string | null) { return call<PendingDispatch[]>("dispatch_items", { id, qtyMilli, date: date ?? null }); }
  warehouseStock(warehouseUid: string) { return call<WarehouseStockRow[]>("warehouse_stock", { warehouseUid }); }
  customerCredit(uid: string) { return call<CustomerCredit>("customer_credit", { uid }); }
  saveCreditDoc(uid: string, kind: string, input: CreditDocInput) { return call<CustomerCredit>("save_credit_doc", { uid, kind, input }); }
  async exportCustomerFolder(uid: string): Promise<{ folder: string; files: number } | null> {
    const dir = await open({ directory: true, title: "Elige dónde crear la carpeta del cliente" });
    if (!dir || Array.isArray(dir)) return null;
    return call<{ folder: string; files: number }>("export_customer_folder", { uid, path: dir });
  }
  productCategories() { return call<ProductCategory[]>("product_categories"); }
  saveCategory(uid: string | null, name: string) { return call<ProductCategory[]>("save_category", { uid, name }); }
  deleteCategory(uid: string) { return call<ProductCategory[]>("delete_category", { uid }); }
  assignCategory(productUids: string[], categoryUid: string | null) { return call<ProductCategory[]>("assign_category", { productUids, categoryUid }); }
  referenceKinds() { return call<ReferenceKind[]>("reference_kinds"); }
  addReferenceKind(label: string) { return call<ReferenceKind[]>("add_reference_kind", { label }); }
  archiveReferenceKind(id: number) { return call<ReferenceKind[]>("archive_reference_kind", { id }); }
  removeProductCategory(productUid: string, categoryUid: string) { return call<ProductCategory[]>("remove_product_category", { productUid, categoryUid }); }
  listQuotes(query?: string) { return call<QuoteSummary[]>("list_quotes", { query: query ?? null }); }
  quote(uid: string) { return call<QuoteDetail>("quote", { uid }); }
  saveQuote(input: QuoteInput, uid?: string) { return call<QuoteDetail>("save_quote", { input, uid: uid ?? null }); }
  setQuoteStatus(uid: string, status: "enviada" | "aceptada" | "rechazada" | "anulada") { return call<QuoteDetail>("set_quote_status", { uid, status }); }
  convertQuote(uid: string) { return call<SaleDetail>("convert_quote", { uid }); }
  listSales(filter: SaleFilter) { return call<SaleSummary[]>("list_sales", { filter: { query: filter.query ?? null, view: filter.view ?? null } }); }
  sale(uid: string) { return call<SaleDetail>("sale", { uid }); }
  saleByRef(reference: string) { return call<SaleDetail | null>("find_sale", { reference }); }
  saveSale(input: SaleInput, uid?: string) { return call<SaleDetail>("save_sale", { input, uid: uid ?? null }); }
  effectSale(uid: string, input: EffectInput) { return call<SaleDetail>("effect_sale", { uid, input }); }
  guideStatus(uid: string) { return call<GuideStatus>("sale_guide_status", { uid }); }
  invoiceFromGuide(uid: string, input: GuideInvoiceInput) { return call<SaleDetail>("sale_invoice_from_guide", { uid, input }); }
  registerPayment(uid: string, amount_minor: number, method: string, date: string, accountUid?: string) {
    return call<SaleDetail>("register_payment", { uid, amountMinor: amount_minor, method, date, accountUid: accountUid ?? null });
  }
  markDocumented(uid: string, ref: ExternalRefInput) { return call<SaleDetail>("mark_documented", { uid, reference: ref }); }
  importHistoricalSales(items: HistoricalSale[]) { return call<HistoricalReport>("import_historical_sales", { items }); }
  setDocumentationNotApplicable(uid: string) { return call<SaleDetail>("set_documentation_not_applicable", { uid }); }
  creditNotes(saleUid?: string | null) { return call<CreditNoteView[]>("credit_notes", { saleUid: saleUid ?? null }); }
  creditNotesPending() { return call<CreditNoteCandidate[]>("credit_notes_pending"); }
  registerCreditNote(input: CreditNoteInput) { return call<CreditNoteDone>("register_credit_note", { input }); }
  voidSale(uid: string, reason: string, money?: VoidMoney | null) { return call<SaleDetail>("void_sale", { uid, reason, money: money ?? null }); }
  settleVoidMoney(saleUid: string, money: VoidMoney) { return call<SaleDetail>("settle_void_money", { saleUid, money }); }
  customerBalances(customerUid?: string | null, all?: boolean) { return call<CustomerBalance[]>("customer_balances", { customerUid: customerUid ?? null, all: !!all }); }
  applyCustomerBalance(creditUid: string, saleUid: string, amountMinor?: number | null) { return call<SaleDetail>("apply_customer_balance", { creditUid, saleUid, amountMinor: amountMinor ?? null }); }
  refundCustomerBalance(creditUid: string, input: RefundInput) { return call<SaleDetail>("refund_customer_balance", { creditUid, input }); }
  reopenSale(uid: string, reason: string) { return call<SaleDetail>("reopen_sale", { uid, reason }); }
  searchSuppliers(query: string) { return call<Supplier[]>("search_suppliers", { query }); }
  supplier(uid: string) { return call<SupplierDetail>("supplier", { uid }); }
  addSupplier(input: NewSupplier) { return call<Supplier>("add_supplier", { input }); }
  updateSupplier(uid: string, input: NewSupplier) { return call<Supplier>("update_supplier", { uid, input }); }
  priceHistory(productUid: string) { return call<PriceHistoryRow[]>("price_history", { productUid }); }
  listPurchaseOrders(query?: string) { return call<PurchaseOrderSummary[]>("list_purchase_orders", { query: query ?? null }); }
  purchaseOrder(uid: string) { return call<PurchaseOrderDetail>("purchase_order", { uid }); }
  savePurchaseOrder(input: PurchaseOrderInput, uid?: string) { return call<PurchaseOrderDetail>("save_purchase_order", { input, uid: uid ?? null }); }
  issuePurchaseOrder(uid: string) { return call<PurchaseOrderDetail>("issue_purchase_order", { uid }); }
  voidPurchaseOrder(uid: string, reason: string) { return call<PurchaseOrderDetail>("void_purchase_order", { uid, reason }); }
  receivePurchaseOrder(uid: string, lines: ReceiveLine[], date: string) { return call<PurchaseOrderDetail>("receive_purchase_order", { uid, lines, date }); }
  listPurchases(filter: PurchaseFilter) { return call<PurchaseSummary[]>("list_purchases", { filter: { query: filter.query ?? null, view: filter.view ?? null } }); }
  purchase(uid: string) { return call<PurchaseDetail>("purchase", { uid }); }
  registerPurchase(input: PurchaseInput) { return call<PurchaseDetail>("register_purchase", { input }); }
  payPurchase(uid: string, amount_minor: number, method: string, date: string, accountUid?: string) {
    return call<PurchaseDetail>("pay_purchase", { uid, amountMinor: amount_minor, method, date, accountUid: accountUid ?? null });
  }
  voidPurchase(uid: string, reason: string) { return call<PurchaseDetail>("void_purchase", { uid, reason }); }
  inventorySettings() { return call<InventorySettings>("inventory_settings"); }
  updateInventorySettings(settings: InventorySettings) { return call<InventorySettings>("update_inventory_settings", { settings }); }
  warehouses() { return call<Warehouse[]>("warehouses"); }
  createWarehouse(name: string) { return call<Warehouse[]>("create_warehouse", { name }); }
  renameWarehouse(uid: string, name: string) { return call<Warehouse[]>("rename_warehouse", { uid, name }); }
  setDefaultWarehouse(uid: string) { return call<Warehouse[]>("set_default_warehouse", { uid }); }
  archiveWarehouse(uid: string) { return call<Warehouse[]>("archive_warehouse", { uid }); }
  adjustStock(input: AdjustmentInput) { return call<StockDocDone>("adjust_stock", { input }); }
  addStock(input: StockEntryInput) { return call<StockDocDone>("add_stock", { input: { ...input, supplier_uid: input.supplier_uid ?? null, reference: input.reference ?? null, notes: input.notes ?? null } }); }
  transferStock(input: TransferInput) { return call<StockDocDone>("transfer_stock", { input: { ...input, notes: input.notes ?? null } }); }
  stockDocuments() { return call<StockDocRow[]>("stock_documents"); }
  inventoryOverview() { return call<InventoryOverview>("inventory_overview"); }
  productInventory(uid: string, warehouseUid?: string) { return call<ProductInventory>("product_inventory", { uid, warehouseUid: warehouseUid ?? null }); }
  updateReorderSettings(uid: string, input: ReorderInput) { return call<ProductInventory>("update_reorder_settings", { uid, input }); }
  moneyAccounts() { return call<MoneyAccount[]>("money_accounts"); }
  createMoneyAccount(input: AccountInput) { return call<MoneyAccount[]>("create_money_account", { input }); }
  updateMoneyAccount(uid: string, input: AccountInput) { return call<MoneyAccount[]>("update_money_account", { uid, input }); }
  archiveMoneyAccount(uid: string) { return call<MoneyAccount[]>("archive_money_account", { uid }); }
  accountLedger(uid: string) { return call<LedgerRow[]>("account_ledger", { uid }); }
  transferMoney(input: MoneyTransferInput) { return call<MoneyAccount[]>("transfer_money", { input: { ...input, notes: input.notes ?? null } }); }
  movePayment(payment: string, accountUid: string, reason: string) { return call<PaymentMoved>("move_payment", { payment, accountUid, reason }); }
  voidSalePayment(payment: string, reason: string, saleUid?: string | null) { return call<SaleDetail>("void_sale_payment", { payment, reason, saleUid: saleUid ?? null }); }
  channelReclass(apply: boolean) { return call<ChannelReclass>("channel_reclass", { apply }); }
  adjustAccountBalance(input: BalanceAdjustInput) { return call<BalanceAdjusted>("adjust_account_balance", { input: { ...input, date: input.date ?? null, reason: input.reason ?? null } }); }
  expenseCategories() { return call<ExpenseCategory[]>("expense_categories"); }
  addExpenseCategory(name: string, fixed: boolean) { return call<ExpenseCategory[]>("add_expense_category", { name, fixed }); }
  expenseCategoriesAll() { return call<ExpenseCategory[]>("expense_categories_all"); }
  saveExpenseCategory(input: CategoryInput) { return call<ExpenseCategory[]>("save_expense_category", { input }); }
  expenseInsights(months: number) { return call<ExpenseInsights>("expense_insights", { months }); }
  listExpenses(filter: ExpenseFilter) { return call<ExpenseSummary[]>("list_expenses", { filter }); }
  expense(uid: string) { return call<ExpenseDetail>("expense", { uid }); }
  registerExpense(input: ExpenseInput) { return call<ExpenseDetail>("register_expense", { input }); }
  payExpense(uid: string, amount_minor: number, method: string, date: string, accountUid?: string) {
    return call<ExpenseDetail>("pay_expense", { uid, amountMinor: amount_minor, method, date, accountUid: accountUid ?? null });
  }
  voidExpense(uid: string, reason: string) { return call<ExpenseDetail>("void_expense", { uid, reason }); }
  recurring() { return call<Recurring[]>("recurring"); }
  saveRecurring(input: RecurringInput) { return call<Recurring[]>("save_recurring", { input }); }
  moneyOverview() { return call<MoneyOverview>("money_overview"); }
  moneyCalendar(days: number) { return call<CalendarItem[]>("money_calendar", { days }); }

  incoterms() { return call<IncotermDef[]>("incoterms"); }
  listImports(view: ImportView, query: string) { return call<ImportSummary[]>("list_imports", { view, query }); }
  import(uid: string) { return call<ImportDetail>("import", { uid }); }
  saveImport(input: ImportInput, uid?: string) { return call<ImportDetail>("save_import", { input, uid: uid ?? null }); }
  setImportStage(uid: string, stage: ImportStage, note?: string) { return call<ImportDetail>("set_import_stage", { uid, stage, note: note ?? null }); }
  changeImportEta(uid: string, eta: string, reason?: string) { return call<ImportDetail>("change_import_eta", { uid, eta, reason: reason ?? null }); }
  addImportCost(uid: string, input: ImportCostInput) { return call<ImportDetail>("add_import_cost", { uid, input }); }
  updateImportCost(uid: string, costId: number, input: ImportCostInput) { return call<ImportDetail>("update_import_cost", { uid, costId, input }); }
  removeImportCost(uid: string, costId: number, reason?: string) { return call<ImportDetail>("remove_import_cost", { uid, costId, reason: reason ?? null }); }
  payImportCost(uid: string, costId: number, amount_minor: number, method: string, date: string, accountUid?: string) {
    return call<ImportDetail>("pay_import_cost", { uid, costId, amountMinor: amount_minor, method, date, accountUid: accountUid ?? null });
  }
  receiveImport(uid: string, lines: ImportReceiveLine[], date: string) { return call<ImportDetail>("receive_import", { uid, lines, date }); }
  closeImport(uid: string) { return call<ImportDetail>("close_import", { uid }); }
  voidImport(uid: string, reason: string) { return call<ImportDetail>("void_import", { uid, reason }); }

  taxProfile() { return call<TaxProfile>("tax_profile"); }
  saveTaxProfile(profile: TaxProfile) { return call<TaxProfile>("save_tax_profile", { profile }); }
  f29(period: string) { return call<F29View>("f29", { period }); }
  saveF29Inputs(period: string, inputs: F29Inputs) { return call<F29View>("save_f29_inputs", { period, inputs }); }
  importRcv(period: string, direction: "venta" | "compra", fileName: string | null, text: string) {
    return call<RcvImportReport>("import_rcv", { period, direction, fileName, text });
  }
  clearRcv(period: string, direction: "venta" | "compra") { return call<F29View>("clear_rcv", { period, direction }); }
  addTaxDocument(period: string, input: TaxDocInput) { return call<F29View>("add_tax_document", { period, input }); }
  deleteTaxDocument(id: number) { return call<F29View>("delete_tax_document", { id }); }
  setTaxDocumentKind(id: number, kind: string) { return call<F29View>("set_tax_document_kind", { id, kind }); }
  markF29Declared(period: string, declared77: number, declared91: number, folio: string | null) {
    return call<F29View>("mark_f29_declared", { period, declared77, declared91, folio });
  }
  reopenF29(period: string, reason: string) { return call<F29View>("reopen_f29", { period, reason }); }

  workers() { return call<Worker[]>("workers"); }
  saveWorker(id: number | null, input: WorkerInput) { return call<Worker>("save_worker", { id, input }); }
  payrollIndicators(period: string) { return call<IndicatorsView>("payroll_indicators", { period }); }
  savePayrollIndicators(period: string, indicators: PayrollIndicators, source: string | null) {
    return call<IndicatorsView>("save_payroll_indicators", { period, indicators, source });
  }
  payroll(period: string) { return call<PayrollView>("payroll", { period }); }
  payslip(workerId: number, period: string) { return call<PayslipView>("payslip", { workerId, period }); }
  payslipById(id: number) { return call<PayslipView>("payslip_by_id", { id }); }
  savePayslip(workerId: number, period: string, month: PayslipMonth) { return call<PayslipView>("save_payslip", { workerId, period, month }); }
  emitPayslip(workerId: number, period: string, payDate: string) { return call<PayslipView>("emit_payslip", { workerId, period, payDate }); }
  voidPayslip(id: number, reason: string) { return call<PayslipView>("void_payslip", { id, reason }); }
  discardPayslip(workerId: number, period: string) { return call<PayslipView>("discard_payslip", { workerId, period }); }
  payrollSettings() { return call<PayrollSettings>("payroll_settings"); }
  savePayrollSettings(settings: PayrollSettings) { return call<PayrollSettings>("save_payroll_settings", { settings }); }
  previred(period: string) { return call<PreviredView>("previred", { period }); }
  lre(period: string) { return call<LreExport>("lre", { period }); }
  async exportLre(period: string): Promise<LreExport | null> {
    const preview = await call<LreExport>("lre", { period });
    const path = await save({ defaultPath: preview.file_name, title: "Guardar el Libro de Remuneraciones", filters: [{ name: "CSV", extensions: ["csv"] }] });
    if (!path) return null;
    return call<LreExport>("export_lre", { period, path });
  }
  severance(workerId: number, form: SeveranceForm) { return call<SeveranceView>("severance", { workerId, form }); }
  f22(year: number) { return call<F22View>("f22", { year }); }
  saveF22Inputs(year: number, inputs: F22Inputs) { return call<F22View>("save_f22_inputs", { year, inputs }); }

  reportCatalog() { return call<ReportDef[]>("report_catalog"); }
  report(params: ReportParams) { return call<Report>("report", { params }); }
  async saveReportFile(reportId: string, fileName: string, bytes: Uint8Array): Promise<boolean> {
    const ext = fileName.toLowerCase().endsWith(".csv") ? "csv" : "xlsx";
    const path = await save({ defaultPath: fileName, title: "Guardar el reporte", filters: [ext === "csv" ? { name: "CSV", extensions: ["csv"] } : { name: "Excel", extensions: ["xlsx"] }] });
    if (!path) return false;
    await call<void>("save_report_file", { reportId, path, bytes: Array.from(bytes) });
    return true;
  }
}

/** Selector de archivo del escritorio para adjuntar documentos. */
export async function pickFileForAttachment(): Promise<FileSource | null> {
  const f = await open({ multiple: false, directory: false, title: "Elegir un documento para adjuntar" });
  return typeof f === "string" ? { path: f } : null;
}
