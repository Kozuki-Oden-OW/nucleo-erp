// Puerto único de datos de la interfaz. Lo implementan:
//  - TauriBackend: comandos Rust del escritorio (datos reales, cifrados, en el computador).
//  - DemoBackend: datos de demostración en memoria (navegador, prototipos y pruebas de usabilidad).
// Las pantallas solo conocen esta interfaz; así un prototipo de la Fase 3 se convierte en pantalla
// real cuando el comando Rust correspondiente existe.
import type { AutoReply, AutoReplyBoard, AutoReplyDue, AutoReplySettings, BankSquare, GrowthSettings, Opportunity, Prospect, ProspectBoard, ProspectSaved, ReplyExample, ShiftDue, ShiftSettings, TeamBoard, TeamNote, DocContent, DocFolder, DocFoldersView, DocList, AgentCall, AgentDelegation, AgentDelegationInput,
  AlertItem, AlertSettings, CustomerInsights, ProductInsights, TrendPoint, HistoricalReport, HistoricalSale,
  AccountingMap, JournalEntry, LedgerAccount, LedgerAccountInput, ManualEntryInput, PeriodRow,
  ImportStatementResult, ReconcileAction, ReconciliationView, StatementLineInput,
  WebReader, ExtraInbox, InboxAsk, InboxFetch, SavedAttachment, LibraryItem, BusinessNotes, PendingNote, NoteWritten, ShipRules, ShipCheck, LibraryKind, AssistantBrief, AssistantTurnInput, AssistantChat, AssistantChatHead, AssistantProcedure, AssistantPass, AssistantPassSave, AssistantPassStep, AssistantPersona, AssistantReply, AssistantRequest, AssistantSetup, AssistantStatus, IaSetup, IaStatus, IaAsk, IaDecision, IaOrigin, IaOutcome, IaRun, IaProposal, IaSummary, IaValue, AssistantUsage, MailTemplate, AgentsOverview, AgentPolicy, AgentPolicyInput, AgentProfile, AgentProfileInput, ApprovalRequest, Mission, MissionEffect, TickReport, AgentEvent, AgentGoal, AgentGoalInput, MemoryItem, MemoryInput, BudgetView, 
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
  Customer, CustomerDetail, Dashboard, EffectInput, EntityRef, ExternalRefInput, NewCustomer, NewProduct, NewUser,
  PermissionRow, PriceHistoryRow, Product, ProductCategory, ProductPatch, PurchaseDetail, PurchaseInput, PurchaseOrderDetail, PurchaseOrderInput,
  PurchaseOrderSummary, PurchaseSummary, ReceiveLine, NewSupplier, Supplier, SupplierDetail, QuoteDetail, QuoteInput, QuoteSummary, RateRow, RoleRow,
  SaleDetail, SaleInput, SaleSummary, SearchHit, SecuritySettings, SequenceRow, SessionInfo, UserPatch, UserRow,
  SiiDocument, SiiIssueInput, SiiIntercambioGuardado, SiiIntercambioInput, SiiIntercambioResumen, SiiLibro, SiiLibroInput, SiiPrintDoc, SiiSavedPdf, SiiSetup, SiiStatus, MailDraft, MailLogRow, MailPreset, MailSetup, MailStatus, MailTemplates, DeskOrder, NoticeDraft, ScheduledMail, UserSignature,
  AutoDone, BankRule, BankRuleInput, CollectResult, CollectRound, CollectSettings, DigestPreview, DigestSettings, GoalProgress, RecurringNow, RecurringSale, RecurringSaleInput,
  Serial, SerialBulkReport, SerialFilter, SerialInput, StartFile, StartReport, GuideStatus, GuideInvoiceInput,
} from "./types";

/** Archivo elegido para adjuntar: ruta en el escritorio o archivo del navegador en la demostración. */
export type FileSource = { path: string } | { file: File };

export interface PurchaseFilter {
  query?: string;
  view?: "todas" | "por_pagar" | "anuladas";
}

export interface SaleFilter {
  query?: string;
  view?: "todas" | "por_cobrar" | "pendientes_doc" | "borradores" | "anuladas";
}

/** Módulos que el backend ya implementa. La interfaz oculta o marca "próximamente" lo que falte. */
export type Feature =
  | "dashboard" | "clientes" | "productos" | "ventas" | "compras" | "comex" | "negocio" | "respaldos" | "busqueda"
  | "usuarios" | "documentos" | "numeracion" | "monedas" | "auditoria" | "inventario" | "dinero" | "impuestos" | "remuneraciones"
  | "reportes" | "promociones" | "envios" | "gastos";

export interface Backend {
  readonly kind: "tauri" | "demo";
  readonly features: ReadonlySet<Feature>;

  // Núcleo
  appInfo(): Promise<AppInfo>;
  createCompany(name: string, profile: BusinessProfile): Promise<CreatedCompany>;
  openCompany(uid: string): Promise<SessionInfo>;
  /** Empresa con que se abrió esta ventana (otra ventana abierta desde el selector). */
  launchCompany(): Promise<string | null>;
  /** Abre otra ventana con la empresa indicada. */
  openNewWindow(uid: string): Promise<void>;
  /** Parpadea en la barra de tareas si la ventana no está a la vista. */
  windowAttention(): Promise<void>;
  setWindowTitle(title: string): Promise<void>;
  recoverKey(uid: string, recovery: string): Promise<void>;
  sessionInfo(): Promise<SessionInfo>;
  login(username: string, password: string): Promise<SessionInfo>;
  logout(): Promise<SessionInfo>;
  business(): Promise<BusinessSettings>;
  /** Campos de texto: cadena vacía = borrar el dato. */
  updateBusiness(patch: Partial<BusinessSettings>): Promise<BusinessSettings>;
  /** Guarda o quita (null) el logo del negocio. */
  setBusinessLogo(logo: string | null): Promise<BusinessSettings>;
  globalSearch(query: string): Promise<SearchHit[]>;
  /** Valor normativo vigente (paquete cargado), o null si no hay uno con fuente. */
  ruleValue(code: string): Promise<{ value: number; source: string } | null>;
  verifyAudit(): Promise<ChainReport>;
  auditLog(query: string, beforeId?: number): Promise<AuditRow[]>;
  security(): Promise<SecuritySettings>;
  updateSecurity(s: SecuritySettings): Promise<SecuritySettings>;

  // Usuarios y roles
  listUsers(): Promise<UserRow[]>;
  roles(): Promise<{ roles: RoleRow[]; permissions: PermissionRow[] }>;
  createUser(input: NewUser): Promise<UserRow>;
  updateUser(uid: string, patch: UserPatch): Promise<UserRow>;
  setPassword(uid: string, password: string | null): Promise<void>;
  updateRolePermissions(role: string, permissions: string[]): Promise<RoleRow>;

  // Numeración y monedas
  sequences(): Promise<SequenceRow[]>;
  updateSequence(docType: string, prefix: string, nextNumber: number, width: number): Promise<SequenceRow>;
  currencies(): Promise<CurrencyRow[]>;
  rates(currency: string): Promise<RateRow[]>;
  setRate(currency: string, date: string, rateE6: number, note?: string): Promise<void>;

  // Documentos adjuntos (cifrados en el computador)
  addAttachment(source: FileSource, description: string | null, link: EntityRef | null): Promise<AttachmentRow>;
  listAttachments(query: string, link: EntityRef | null): Promise<AttachmentRow[]>;
  /** Guarda una copia descifrada donde la persona elija. Devuelve false si canceló. */
  exportAttachment(row: AttachmentRow): Promise<boolean>;
  attachmentPreview(uid: string): Promise<string | null>;
  archiveAttachment(uid: string, reason: string): Promise<void>;
  createBackup(password: string): Promise<BackupDone>;
  restoreBackup(path: string, password: string): Promise<{ name: string }>;

  // Inicio
  dashboard(): Promise<Dashboard>;
  alerts(): Promise<AlertItem[]>;
  alertSettings(): Promise<AlertSettings>;
  updateAlertSettings(settings: AlertSettings): Promise<AlertSettings>;
  productInsights(windowDays: number): Promise<ProductInsights>;
  productTrend(uid: string): Promise<TrendPoint[]>;
  customerInsights(): Promise<CustomerInsights>;
  importBankStatement(accountUid: string, fileName: string | null, lines: StatementLineInput[]): Promise<ImportStatementResult>;
  bankReconciliation(accountUid: string): Promise<ReconciliationView>;
  reconcileBankLine(lineUid: string, action: ReconcileAction): Promise<ReconciliationView>;
  autoReconcileBank(accountUid: string): Promise<ReconciliationView>;
  deleteBankStatement(statementUid: string): Promise<void>;
  ledgerAccounts(): Promise<LedgerAccount[]>;
  saveLedgerAccount(input: LedgerAccountInput): Promise<LedgerAccount[]>;
  accountingMap(): Promise<AccountingMap>;
  updateAccountingMap(map: AccountingMap): Promise<AccountingMap>;
  journal(from: string, to: string): Promise<JournalEntry[]>;
  accountingPeriods(): Promise<PeriodRow[]>;
  closePeriod(period: string): Promise<PeriodRow[]>;
  reopenPeriod(period: string, reason: string): Promise<PeriodRow[]>;
  addManualEntry(input: ManualEntryInput): Promise<JournalEntry>;
  reverseManualEntry(uid: string, reason: string): Promise<JournalEntry>;

  // Clientes y productos
  searchCustomers(query: string): Promise<Customer[]>;
  customer(uid: string): Promise<CustomerDetail>;
  addCustomer(input: NewCustomer): Promise<Customer>;
  searchProducts(query: string): Promise<Product[]>;
  addProduct(input: NewProduct): Promise<Product>;
  updateProduct(uid: string, patch: ProductPatch): Promise<Product>;
  updateCustomer(uid: string, input: NewCustomer): Promise<Customer>;
  /** Ficha de crédito: cupo, deuda, documentos de respaldo y consejos. */
  promotions(): Promise<Promotion[]>;
  savePromotion(uid: string | null, input: PromotionInput): Promise<Promotion[]>;
  setPromotionActive(uid: string, active: boolean): Promise<Promotion[]>;
  deletePromotion(uid: string): Promise<Promotion[]>;
  shipments(saleUid?: string | null): Promise<Shipment[]>;
  /** Mesa de pedidos: ventas de los últimos `days` días con el paso en que va cada una. */
  deskOrders(days?: number | null): Promise<DeskOrder[]>;
  /** Aviso al cliente de una venta (correo con N° de OT y factura, texto de WhatsApp); no envía. */
  deskNotice(saleUid: string): Promise<NoticeDraft>;
  /** Anota que el cliente ya fue avisado fuera del correo de NÚCLEO. */
  deskMarkNotified(saleUid: string, via: "whatsapp" | "telefono" | "otro"): Promise<DeskOrder>;
  /** El cliente retira en bodega: queda un envío «Retiro en bodega». */
  deskPickup(saleUid: string): Promise<DeskOrder>;
  saveShipment(uid: string | null, input: ShipmentInput): Promise<Shipment>;
  /** Anula un envío registrado de más: no borra ni cambia stock o montos. */
  voidShipment(uid: string, reason: string): Promise<Shipment>;
  /** Reglas de despacho del negocio (talla por unidades, contenido, datos exigidos, flujo del courier). */
  shipRules(): Promise<ShipRules>;
  shipRulesSave(rules: ShipRules): Promise<ShipRules>;
  /** Lo que ya está y lo que falta para despachar una venta. */
  shipCheck(saleUid: string): Promise<ShipCheck>;
  // Mercado Libre (Configuración → Integraciones)
  mlStatus(): Promise<MlStatus>;
  mlSaveApp(clientId: string, clientSecret: string, redirectUri?: string | null): Promise<MlStatus>;
  /** Abre Mercado Libre en el navegador y devuelve la dirección (para copiarla si no se abrió). */
  mlConnect(): Promise<string>;
  /** Espera a que el navegador vuelva con el código (hasta 5 minutos). */
  mlWait(): Promise<MlStatus>;
  /** Termina la conexión con el código o la dirección que pegó la persona. */
  mlFinish(input: string): Promise<MlStatus>;
  mlDisconnect(): Promise<MlStatus>;
  mlSync(from?: string | null): Promise<MlSyncReport>;
  mlOrders(limit?: number): Promise<MlOrderRow[]>;
  /** Registra ventas leídas en el portal de vendedores (sin la conexión por API). No duplica. */
  mlRegisterManual(orders: MlManualOrder[]): Promise<MlSyncReport>;
  mlLinkItem(itemId: string, variationId: string | null, productUid: string, title?: string | null): Promise<void>;
  /** Equivalencias de publicaciones y códigos de Mercado Libre con productos de NÚCLEO. */
  mlLinks(): Promise<MlLink[]>;
  mlLinkSku(sku: string, productUid: string): Promise<void>;
  // La cotización como documento: plantilla, carpeta y condiciones (Configuración → Cotizaciones)
  quoteDocSettings(): Promise<QuoteDocSettings>;
  saveQuoteDocSettings(settings: QuoteDocSettings): Promise<QuoteDocSettings>;
  /** Qué número tomará la próxima cotización (mira también los archivos de la carpeta). */
  quoteNumbering(): Promise<QuoteNumbering>;
  quoteTerms(uid: string): Promise<QuoteTerms>;
  saveQuoteTerms(uid: string, terms: QuoteTerms): Promise<QuoteTerms>;
  /** Guarda el PDF emitido en la carpeta de cotizaciones (escritorio) o lo descarga (demostración). */
  saveQuotePdf(uid: string, fileName: string, pdf: Uint8Array): Promise<QuoteEmitted>;
  // Sincronización con el celular por la red local (Configuración → Celular)
  syncStatus(): Promise<SyncView>;
  syncEnable(on: boolean): Promise<SyncView>;
  /** Abre un emparejamiento de un solo uso y entrega el código que se muestra en pantalla. */
  syncPairStart(): Promise<SyncPairingCode>;
  syncPairCancel(): Promise<SyncView>;
  syncRevoke(deviceUid: string): Promise<SyncView>;
  /** En el celular: unirse al computador con el código escaneado o escrito. */
  syncJoin(code: string, name: string): Promise<SyncPairedDevice>;
  /** En el celular: sincronizar ahora con el computador emparejado. */
  syncNow(): Promise<SyncOutcome>;
  // Accesos de solo lectura a sitios web (gestor de contraseñas). La clave nunca vuelve a la interfaz.
  accesses(): Promise<AccessRow[]>;
  saveAccess(uid: string | null, input: AccessInput): Promise<AccessRow>;
  deleteAccess(uid: string): Promise<AccessRow[]>;

  /* Navegador de NÚCLEO: ventana propia para el SII, el banco y otros sitios permitidos. */
  browserInfo(): Promise<BrowserView>;
  /** Carpeta de descargas y sitios permitidos. Solo la persona. */
  browserSaveSettings(input: BrowserSettings): Promise<BrowserView>;
  /** «Autorizar por hoy» el ingreso con un acceso guardado (o quitar el permiso). Solo la persona. */
  browserGrant(uid: string, on: boolean): Promise<BrowserView>;
  /** `compat`: abre el sitio presentándose como Firefox (aplicaciones antiguas que no cargan en Chromium). */
  browserOpen(url: string | null, access: string | null, compat?: boolean): Promise<BrowserPageState>;
  browserState(): Promise<BrowserPageState>;
  /** `diag`: agrega el diagnóstico de la página (guiones, marcos y errores). */
  browserRead(diag?: boolean): Promise<BrowserRead>;
  /** Lectores de página: qué datos sacar de las páginas que se visitan siempre igual. */
  browserReaders(): Promise<WebReader[]>;
  browserSaveReader(reader: WebReader): Promise<WebReader[]>;
  browserDeleteReader(name: string): Promise<WebReader[]>;
  browserAct(op: "clic" | "escribir" | "elegir" | "volver", target: number | null, text?: string | null, enter?: boolean, option?: string | null): Promise<BrowserActResult>;
  /** `folder`: "envios" guarda en la carpeta de etiquetas de envío. `download`: en vez de traer el
   *  archivo, mueve ahí una descarga reciente de la página (por su nombre). */
  browserSaveFile(target: number | null, url: string | null, name: string, folder?: string | null, download?: string | null): Promise<BrowserSavedFile>;
  /** NÚCLEO rellena el ingreso; la clave no pasa por la interfaz. Exige el permiso de hoy. */
  browserLogin(access: string, submit: boolean): Promise<BrowserActResult>;
  /** Pone en un campo de archivo de la página un documento de las carpetas de NÚCLEO (descargas, envios o sii). */
  /** Entrega archivos de las carpetas de NÚCLEO a la página: a un control (`target`) o soltándolos en la zona que tenga el texto `zone`. */
  browserUpload(target: number | null, files: string[], folder: string | null, zone?: string | null): Promise<BrowserActResult>;
  /** Carpetas de documentos: las de NÚCLEO y las que autorizó la persona. */
  docFolders(): Promise<DocFoldersView>;
  /** Guarda las carpetas autorizadas (solo la persona). */
  docFoldersSave(folders: DocFolder[]): Promise<DocFoldersView>;
  docList(folder: string, sub?: string | null, query?: string | null): Promise<DocList>;
  docRead(folder: string, file: string): Promise<DocContent>;
  /** Firma en la página de firma del SII con la clave guardada, si la persona aprueba el aviso. */
  browserSign(sale: string | null, note: string | null): Promise<BrowserSignOutcome>;
  signingKeyStatus(): Promise<SigningKeyStatus>;
  /** Solo la persona: el asistente recibe un rechazo. */
  saveSigningKey(key: string, declared: boolean): Promise<SigningKeyStatus>;
  deleteSigningKey(): Promise<SigningKeyStatus>;
  browserClose(): Promise<void>;
  /** Pantalla bloqueada sin cerrar la sesión: WhatsApp Web sigue sin verse, lo demás se cierra. */
  browserCover(on: boolean, whatsapp: boolean): Promise<void>;
  // WooCommerce (Configuración → Integraciones)
  wooStatus(): Promise<WooStatus>;
  /** Prueba las llaves contra la tienda y, si responde bien, guarda la conexión. */
  wooConnect(input: WooConnectInput): Promise<WooStatus>;
  wooDisconnect(): Promise<WooStatus>;
  /** Pedidos pagados → clientes, ventas (descuentan stock) y envíos. */
  wooSync(from?: string | null): Promise<WooSyncReport>;
  wooOrders(limit?: number): Promise<WooOrderRow[]>;
  /** Compara stock y precios con la tienda; con `apply` envía los cambios. */
  wooPush(stock: boolean, prices: boolean, apply: boolean): Promise<WooPushReport>;
  /** Productos de la tienda con su calce en NÚCLEO (SKU o equivalencia) y una sugerencia por nombre. */
  wooCatalog(): Promise<WooCatalogItem[]>;
  wooSaveEquivalence(input: WooEquivalenceInput): Promise<void>;
  /** Correo de la empresa (SMTP): la clave la escribe la persona y nunca vuelve a la interfaz. */
  /* WhatsApp por WhatsApp Web en el Navegador de NÚCLEO */
  // Asistente de NÚCLEO: la IA dentro del programa. La llave la pega la persona y no vuelve a la interfaz.
  assistantStatus(): Promise<AssistantStatus>;
  assistantSave(setup: AssistantSetup): Promise<AssistantStatus>;
  /** Cara y personalidad del asistente (las elige la persona). */
  assistantSavePersona(persona: AssistantPersona): Promise<AssistantStatus>;
  assistantDisconnect(): Promise<AssistantStatus>;
  /** Llamada mínima a cada modelo para comprobar llave y nombres. */
  assistantTest(): Promise<string[]>;
  /** IA de NÚCLEO: modo, dirección y llave (solo la persona). La llave no vuelve a la interfaz. */
  iaStatus(): Promise<IaStatus>;
  iaSave(setup: IaSetup): Promise<IaStatus>;
  iaDisconnect(): Promise<IaStatus>;
  /** Prueba la conexión con datos inventados y deja el resultado en el estado. */
  iaTest(): Promise<IaStatus>;
  /** Pide algo a la IA: la respuesta, ya validada, queda como propuesta en la bandeja. `ficha` agrega la ficha compacta del negocio. */
  iaAsk(ask: IaAsk, origin: IaOrigin, ficha: boolean): Promise<IaOutcome>;
  /** Lo mismo, para usar la respuesta al momento: no deja propuesta en la bandeja. */
  iaRun(ask: IaAsk): Promise<IaRun>;
  /** Bandeja: "pendiente", "resueltas" o "todas". */
  iaProposals(status: "pendiente" | "resueltas" | "todas", limit: number): Promise<IaProposal[]>;
  /** Aprobar, corregir o rechazar (solo la persona). */
  iaResolve(uid: string, decision: IaDecision): Promise<IaProposal>;
  iaSummary(days: number): Promise<IaSummary>;
  /** Ficha del negocio vigente (la última aprobada), o null. */
  iaFicha(): Promise<IaValue | null>;
  /** Guarda las propuestas resueltas en un archivo .jsonl; devuelve cuántas, o null si se canceló. */
  iaExport(): Promise<number | null>;
  /** Una vuelta de conversación con el modelo; el gasto queda anotado. */
  assistantMessage(request: AssistantRequest): Promise<AssistantReply>;
  assistantUsage(month: string): Promise<AssistantUsage>;
  /** Lo que NÚCLEO calcula hoy del negocio (vencimientos, plata, IVA, stock): no gasta tokens. */
  assistantFacts(): Promise<string>;
  /** Lo que el asistente sabe del negocio: la persona lo escribe y aprueba; un agente solo propone. */
  assistantNotes(): Promise<BusinessNotes>;
  assistantNotesSave(text: string): Promise<BusinessNotes>;
  assistantNotePropose(text: string): Promise<PendingNote>;
  assistantNoteResolve(id: number, accept: boolean): Promise<BusinessNotes>;
  /** El asistente anota en su memoria. `direct`: la persona lo pidió en la conversación; si no, queda como propuesta. */
  assistantNoteWrite(text: string, section: string, direct: boolean): Promise<NoteWritten>;
  /** Borra de la memoria la línea que calza con ese texto y la devuelve. */
  assistantNoteForget(text: string, section?: string): Promise<string>;
  /* Lo que recuerda de un día para otro: conversaciones de cada persona, procedimientos y pasadas. */
  /** Guarda un pedido y su respuesta; devuelve la conversación donde quedó. */
  assistantChatSave(turn: AssistantTurnInput): Promise<string>;
  assistantChats(query: string, limit: number): Promise<AssistantChatHead[]>;
  assistantChat(uid: string): Promise<AssistantChat>;
  assistantChatDelete(uid: string): Promise<void>;
  /** Lo último que se hizo, para acompañar una conversación nueva (sin la que está en curso). */
  assistantRecall(current: string): Promise<string>;
  /** Busca en lo conversado: por palabras, por día o un pedido completo por su número. */
  assistantHistory(query: string, day: string, id: number): Promise<string>;
  assistantProcedures(): Promise<AssistantProcedure[]>;
  assistantProcedureSave(name: string, title: string, text: string): Promise<AssistantProcedure>;
  assistantProcedureDelete(name: string): Promise<void>;
  /** `agent`: el especialista, si es un turno; sin él, la pasada completa. */
  assistantPassStart(extra: string, steps: AssistantPassStep[], agent?: string): Promise<AssistantPass>;
  /* El equipo de NÚCLEO. */
  replyExamplesAdd(examples: ReplyExample[]): Promise<number>;
  replyExamplesFind(text: string, contact: string, channel: "correo" | "whatsapp", limit: number): Promise<ReplyExample[]>;
  replyExamplesCount(): Promise<[number, number]>;
  /** Las más nuevas primero. */
  replyExamplesList(limit: number): Promise<ReplyExample[]>;
  replyExamplesClear(): Promise<number>;
  growthSettings(): Promise<GrowthSettings>;
  growthSettingsSave(settings: GrowthSettings): Promise<GrowthSettings>;
  /** A quién conviene escribirle entre los conocidos; `all` incluye a los ya contactados y a los públicos. */
  opportunities(all: boolean): Promise<Opportunity[]>;
  prospects(status: string, query: string, limit: number): Promise<ProspectBoard>;
  prospectSave(prospect: Partial<Prospect> & { name: string; source: string }): Promise<ProspectSaved>;
  prospectMove(uid: string, status: string, note: string, next_on: string | null): Promise<Prospect>;
  teamBoard(onlyOpen: boolean, limit: number): Promise<TeamBoard>;
  teamNoteSend(to: string, text: string, about: string): Promise<TeamNote>;
  teamNotesRead(uids: string[]): Promise<void>;
  teamNoteDone(uid: string, done: boolean): Promise<void>;
  shiftSettings(): Promise<ShiftSettings>;
  shiftSettingsSave(settings: ShiftSettings): Promise<ShiftSettings>;
  /** A quién le toca trabajar ahora (computador central). */
  shiftDue(): Promise<ShiftDue | null>;
  bankSquare(accountUid: string): Promise<BankSquare | null>;
  /** Respuestas automáticas (D-AG-26). `view`: "espera", "enviadas", "omitidas" o "todas". */
  autoReplyBoard(view: string, limit: number): Promise<AutoReplyBoard>;
  autoReplySettings(): Promise<AutoReplySettings>;
  /** Qué se contesta solo: lo decide la persona. */
  autoReplySettingsSave(settings: AutoReplySettings): Promise<AutoReplySettings>;
  autoReplyDue(): Promise<AutoReplyDue>;
  /** De estos mensajes, los que ya se trabajaron. */
  autoReplyKnown(channel: string, refs: string[]): Promise<string[]>;
  /** Toma un mensaje. Null = ya estaba tomado. */
  autoReplyOpen(message: AutoReply): Promise<AutoReply | null>;
  autoReplySave(message: AutoReply): Promise<AutoReply>;
  /** El permiso para que salga: horario, topes y temas los revisa el programa. */
  autoReplySend(uid: string): Promise<AutoReply>;
  /** La persona contestó (con el texto que quedó) o descartó uno que esperaba. */
  autoReplyResolve(uid: string, sent: boolean, text: string): Promise<AutoReply>;
  autoReplyJudge(uid: string, good: boolean, fixed: string): Promise<AutoReply>;
  /** Escribe el material de entrenamiento en la carpeta que elija la persona: (entrenar, examinar). Null = canceló. */
  trainingExport(): Promise<[number, number] | null>;
  assistantPassSave(uid: string, pass: AssistantPassSave): Promise<AssistantPass>;
  assistantPasses(limit: number): Promise<AssistantPass[]>;
  assistantBriefToday(): Promise<AssistantBrief | null>;
  assistantBrief(): Promise<AssistantBrief>;
  /** Marca lo que se ejecuta a continuación como hecho por la IA (mismas reglas que Claude). */
  /** El asistente pide permiso para ejecutar una herramienta: pasa por la compuerta del backend
   *  (nivel y registro) y queda anotada. Devuelve el pase, o falla con el motivo. */
  agentCallBegin(tool: string, args: Record<string, unknown>): Promise<number | null>;
  agentCallEnd(id: number | null, ok: boolean, detail?: string): Promise<void>;
  /** Las últimas llamadas del agente (Claude y el asistente). */
  agentCalls(limit?: number): Promise<AgentCall[]>;
  /** Lo que el negocio le presta al agente: permisos, topes por operación y vencimiento. */
  agentDelegation(): Promise<AgentDelegation>;
  /** Cambia la delegación (solo una persona con permiso de gestionar usuarios). */
  agentDelegationSet(input: AgentDelegationInput): Promise<AgentDelegation>;
  /** Permiso de envío y números excluidos de WhatsApp (los chats se ven en WhatsApp Web, en el Navegador de NÚCLEO). */
  wspStatus(): Promise<WspStatus>;
  wspSave(setup: WspSetup): Promise<WspStatus>;
  /** Revisa un mensaje antes de escribirlo en WhatsApp Web: permiso de Claude, destinatario, largo y PDF de las cotizaciones. */
  wspPlan(draft: WspDraft): Promise<WspPlan>;
  /** Deja en la auditoría lo que salió por WhatsApp Web, o que no se pudo enviar. */
  wspRecord(plan: WspPlan, sent: boolean, detail?: string): Promise<void>;
  mailStatus(): Promise<MailStatus>;
  mailPresets(): Promise<MailPreset[]>;
  mailSave(setup: MailSetup): Promise<MailStatus>;
  mailDisconnect(): Promise<MailStatus>;
  mailTemplates(): Promise<MailTemplates>;
  mailSaveTemplates(t: MailTemplates): Promise<MailTemplates>;
  /** Borrador con plantilla y datos: envío (`reference` = uid del envío), cobro o promoción (uid del cliente). */
  mailDraft(kind: "envio" | "cobro" | "promocion", reference: string): Promise<MailDraft>;
  /** Envía el correo revisado por la persona. */
  mailSend(draft: MailDraft): Promise<MailLogRow>;
  /** Programa el correo ya revisado para que salga solo a la hora `sendAt` (ISO con zona). */
  mailSchedule(draft: MailDraft, sendAt: string): Promise<ScheduledMail>;
  /** Correos programados pendientes (con `all`, también los ya resueltos de los últimos 30 días). */
  mailScheduled(all?: boolean): Promise<ScheduledMail[]>;
  mailCancelScheduled(uid: string): Promise<ScheduledMail>;
  /** Firmas de correo de cada persona del negocio. */
  mailSignatures(): Promise<UserSignature[]>;
  mailSaveSignature(username: string, text: string, html: string): Promise<UserSignature[]>;
  mailTest(to?: string | null): Promise<MailLogRow>;
  mailLog(customerUid?: string | null, limit?: number): Promise<MailLogRow[]>;
  /** Lee la bandeja de entrada sin marcar ni mover nada. */
  mailInbox(ask: InboxAsk): Promise<InboxFetch>;
  /** Guarda en la carpeta de descargas el adjunto `index` del correo `uid`. */
  mailInboxAttachment(uid: number, index: number, account?: string | null, messageId?: string | null): Promise<SavedAttachment>;
  /** Agrega o cambia una casilla adicional de solo lectura (la clave la escribe la persona). */
  mailInboxAccountSave(account: ExtraInbox): Promise<MailStatus>;
  mailInboxAccountDelete(email: string): Promise<MailStatus>;
  libraryList(kind: LibraryKind): Promise<LibraryItem[]>;
  librarySave(item: LibraryItem): Promise<LibraryItem[]>;
  /** La persona aprueba (o deja de aprobar) un flujo web. */
  libraryApprove(name: string, approved: boolean): Promise<LibraryItem[]>;
  /** La persona aprueba una respuesta que guardó el agente: desde ahí puede salir sola. */
  libraryApproveReply(name: string, approved: boolean): Promise<LibraryItem[]>;
  libraryDelete(kind: LibraryKind, name: string): Promise<LibraryItem[]>;

  /** Tareas programadas: «¿toca algo?» (ronda de cobranza, informe, cobros recurrentes). */
  autoRun(): Promise<AutoDone[]>;
  /* NÚCLEO Agéntico: centro de control, bandeja de aprobaciones, misiones, Director y memoria. */
  agentsOverview(): Promise<AgentsOverview>;
  /** Cuándo el agente pide permiso y en qué horario envía (solo la persona). */
  agentsPolicySet(input: AgentPolicyInput): Promise<AgentPolicy>;
  /** Pausa general de los agentes (pausar siempre se puede; reanudar es de la persona). */
  agentsPause(paused: boolean): Promise<AgentPolicy>;
  agentsProfileSet(input: AgentProfileInput): Promise<AgentProfile>;
  /** Si el agente quisiera enviar ahora, desde cuándo puede (`null` = ahora). */
  agentsOutWait(): Promise<string | null>;
  agentsApprovals(onlyPending?: boolean): Promise<ApprovalRequest[]>;
  agentsApprovalDecide(id: number, approve: boolean, note?: string): Promise<ApprovalRequest>;
  /** Empieza una misión («cobranza», «seguimiento», «reposicion») y la avanza hasta donde pueda sin la persona. */
  missionCreate(template: string, params?: Record<string, unknown>, shadow?: boolean): Promise<Mission>;
  missionGet(id: number): Promise<Mission>;
  missionsList(onlyActive?: boolean): Promise<Mission[]>;
  missionRun(id: number): Promise<Mission>;
  missionCancel(id: number, note?: string): Promise<Mission>;
  missionPause(id: number, paused: boolean): Promise<Mission>;
  missionEffects(id: number): Promise<MissionEffect[]>;
  /** La persona dice si un envío del que no se sabe salió o no. */
  missionEffectResolve(effectId: number, happened: boolean): Promise<MissionEffect>;
  /** Una vuelta del Director ahora: revisa el negocio y pone a trabajar a los especialistas encendidos. */
  agentsTick(): Promise<TickReport>;
  agentsEvents(onlyNew?: boolean): Promise<AgentEvent[]>;
  agentsEventTake(id: number): Promise<Mission>;
  agentsEventDismiss(id: number): Promise<void>;
  goalsList(archived?: boolean): Promise<AgentGoal[]>;
  goalSave(goal: AgentGoalInput): Promise<AgentGoal>;
  goalArchive(uid: string): Promise<void>;
  memoryList(status?: string, topic?: string): Promise<MemoryItem[]>;
  memorySearch(query: string, limit?: number): Promise<MemoryItem[]>;
  /** La persona anota y rige; el agente propone y queda esperando. */
  memoryAdd(item: MemoryInput): Promise<MemoryItem>;
  memoryCorrect(uid: string, item: MemoryInput): Promise<MemoryItem>;
  memoryResolve(uid: string, accept: boolean): Promise<MemoryItem>;
  memoryRetire(uid: string): Promise<void>;
  followupTemplate(): Promise<MailTemplate>;
  followupTemplateSave(template: MailTemplate): Promise<MailTemplate>;
  /** Gasto de IA del mes: lo gastado, lo reservado por tareas en curso y el detalle por especialista. */
  assistantBudget(): Promise<BudgetView>;
  collectRound(): Promise<CollectRound>;
  /** Solo la persona programa la ronda o excluye clientes. */
  collectSaveSettings(settings: CollectSettings): Promise<CollectSettings>;
  /** Envía la ronda (todos los listos) o solo a los clientes indicados. */
  collectSend(customerUids?: string[] | null): Promise<CollectResult>;
  digestPreview(): Promise<DigestPreview>;
  digestSaveSettings(settings: DigestSettings): Promise<DigestPreview>;
  /** Envía el informe ahora; devuelve a quién llegó. */
  digestSend(): Promise<string>;
  salesGoal(): Promise<GoalProgress | null>;
  recurringSales(): Promise<RecurringSale[]>;
  saveRecurringSale(input: RecurringSaleInput, uid?: string | null): Promise<RecurringSale>;
  deleteRecurringSale(uid: string): Promise<void>;
  recurringRunNow(uid: string): Promise<RecurringNow>;
  bankRules(): Promise<BankRule[]>;
  saveBankRule(input: BankRuleInput, uid?: string | null): Promise<BankRule[]>;
  deleteBankRule(uid: string): Promise<BankRule[]>;
  serials(filter?: SerialFilter): Promise<Serial[]>;
  saveSerial(input: SerialInput, uid?: string | null): Promise<Serial>;
  addSerials(productUid: string, serials: string[]): Promise<SerialBulkReport>;
  assignSerials(saleUid: string, serialUids: string[]): Promise<Serial[]>;
  releaseSerial(uid: string): Promise<Serial>;
  deleteSerial(uid: string): Promise<void>;
  /** Carga de una vez los registros de compras y ventas descargados del SII. */
  siiStartImport(files: StartFile[]): Promise<StartReport>;
  /** Facturación electrónica propia con el SII: estado, datos del emisor, certificado y folios. */
  siiStatus(): Promise<SiiStatus>;
  siiSaveSetup(setup: SiiSetup): Promise<SiiStatus>;
  /** `path`: archivo .pfx/.p12 elegido por la persona; la clave la escribe ella. */
  siiLoadCertificate(path: string, password: string): Promise<SiiStatus>;
  siiLoadCaf(path: string): Promise<SiiStatus>;
  /** Pide semilla y token al SII con el certificado (no emite nada). */
  siiTestConnection(): Promise<string>;
  siiDocuments(limit?: number): Promise<SiiDocument[]>;
  /** Timbra y firma un documento con el siguiente folio (no lo envía al SII). */
  siiIssue(input: SiiIssueInput): Promise<SiiDocument>;
  /** Borrador de la factura de una venta efectuada (receptor, líneas, forma de pago y referencias). */
  siiSaleDraft(saleUid: string): Promise<SiiIssueInput>;
  /** Envía al SII los documentos firmados (irreversible). */
  siiSend(ids: number[]): Promise<SiiDocument[]>;
  /** Consulta en el SII el estado del envío de ese documento. */
  siiCheck(id: number): Promise<SiiDocument[]>;
  /** Correo con el XML de un documento para la casilla del cliente, por revisar (se envía con `mailSend`). */
  siiXmlDraft(id: number): Promise<MailDraft>;
  /** Anota en la ficha del cliente de un documento su casilla para el XML. */
  siiSetCasilla(id: number, emails: string): Promise<SiiDocument>;
  /** Pregunta al SII qué registró el cliente: de las facturas indicadas o de las recientes. Devuelve las recién reclamadas. */
  siiClaims(ids?: number[]): Promise<SiiDocument[]>;
  /** Guarda el XML firmado donde la persona elija; false si cancela. */
  siiExportXml(doc: SiiDocument): Promise<boolean>;
  /** Datos para imprimir el documento (ejemplar tributario y cedible, con el timbre PDF417). */
  siiPrintData(id: number): Promise<SiiPrintDoc>;
  /** Guarda el PDF del documento como `<tipo>-<folio>.pdf`; sin carpeta va a «Documentos\\NUCLEO ERP Documentos SII». */
  /** Guarda un ejemplar: «tipo-folio.pdf» o, con `cedible`, «tipo-folio-cedible.pdf». */
  siiSavePdf(id: number, folder: string | null, pdf: Uint8Array, cedible?: boolean): Promise<SiiSavedPdf>;
  /** Carpeta donde se guardan solos los PDF de lo que el SII acepta (null = la de siempre). */
  siiPdfFolder(): Promise<string | null>;
  siiSetPdfFolder(folder: string | null): Promise<string | null>;
  /** Documentos de producción aceptados por el SII cuyo PDF aún no se guarda. */
  siiPdfPending(): Promise<SiiDocument[]>;
  /** Un documento por envío al SII sin respuesta todavía (para consultar su estado solo). */
  siiAwaitingStatus(): Promise<SiiDocument[]>;
  /** Lee un sobre recibido (ruta del XML) y dice qué trae; no firma nada. */
  siiIntercambioLeer(path: string): Promise<SiiIntercambioResumen>;
  /** Firma las respuestas (acuse, resultado y recibos) y las guarda en la carpeta. */
  siiIntercambioResponder(path: string, carpeta: string, input: SiiIntercambioInput): Promise<SiiIntercambioGuardado>;
  /** Arma y firma un libro de compras o ventas (IECV), sin enviarlo. */
  siiLibroCreate(input: SiiLibroInput): Promise<SiiLibro>;
  siiLibros(): Promise<SiiLibro[]>;
  /** Sube el libro al SII (irreversible). */
  siiLibroSend(id: number): Promise<SiiLibro>;
  siiLibroCheck(id: number): Promise<SiiLibro>;
  siiLibroExportXml(libro: SiiLibro): Promise<boolean>;
  pendingDispatches(): Promise<PendingDispatch[]>;
  dispatchItems(id: number, qtyMilli: number, date?: string | null): Promise<PendingDispatch[]>;
  warehouseStock(warehouseUid: string): Promise<WarehouseStockRow[]>;
  customerCredit(uid: string): Promise<CustomerCredit>;
  saveCreditDoc(uid: string, kind: string, input: CreditDocInput): Promise<CustomerCredit>;
  /** Copia los documentos del cliente en una carpeta elegida (escritorio). null si se canceló. */
  exportCustomerFolder(uid: string): Promise<{ folder: string; files: number } | null>;
  productCategories(): Promise<ProductCategory[]>;
  /** Crea (sin uid) o renombra una categoría. */
  saveCategory(uid: string | null, name: string): Promise<ProductCategory[]>;
  /** Elimina la categoría; sus productos quedan sin categoría. */
  deleteCategory(uid: string): Promise<ProductCategory[]>;
  /** Pone (o quita, con null) la categoría de varios productos. */
  assignCategory(productUids: string[], categoryUid: string | null): Promise<ProductCategory[]>;
  /** Tipos de referencia para ventas: del SII, canales comunes y los propios del negocio. */
  referenceKinds(): Promise<ReferenceKind[]>;
  addReferenceKind(label: string): Promise<ReferenceKind[]>;
  archiveReferenceKind(id: number): Promise<ReferenceKind[]>;
  /** Quita una categoría a un producto (si era la principal, otra pasa a principal). */
  removeProductCategory(productUid: string, categoryUid: string): Promise<ProductCategory[]>;

  // Ventas
  listQuotes(query?: string): Promise<QuoteSummary[]>;
  quote(uid: string): Promise<QuoteDetail>;
  saveQuote(input: QuoteInput, uid?: string): Promise<QuoteDetail>;
  setQuoteStatus(uid: string, status: "enviada" | "aceptada" | "rechazada" | "anulada"): Promise<QuoteDetail>;
  convertQuote(uid: string): Promise<SaleDetail>;
  listSales(filter: SaleFilter): Promise<SaleSummary[]>;
  sale(uid: string): Promise<SaleDetail>;
  /** La venta que alguien nombra: número, folio de su factura («603», «boleta 12») o de su nota («NC 27»). También anulada. */
  saleByRef(reference: string): Promise<SaleDetail | null>;
  saveSale(input: SaleInput, uid?: string): Promise<SaleDetail>;
  effectSale(uid: string, input: EffectInput): Promise<SaleDetail>;
  /** Guía de despacho: folio en el SII y factura que la cobra. */
  guideStatus(uid: string): Promise<GuideStatus>;
  /** Factura una guía emitida (cita la guía y la OC; no vuelve a descontar stock). */
  invoiceFromGuide(uid: string, input: GuideInvoiceInput): Promise<SaleDetail>;
  registerPayment(uid: string, amount_minor: number, method: string, date: string, accountUid?: string): Promise<SaleDetail>;
  markDocumented(uid: string, ref: ExternalRefInput): Promise<SaleDetail>;
  /** Importa documentos ya emitidos (facturas, guías) como historial: sin stock, dinero ni asientos. */
  importHistoricalSales(items: HistoricalSale[]): Promise<HistoricalReport>;
  setDocumentationNotApplicable(uid: string): Promise<SaleDetail>;
  /** Con cobros, `money` dice qué pasa con ese dinero: sin decirlo no se anula. */
  voidSale(uid: string, reason: string, money?: VoidMoney | null): Promise<SaleDetail>;
  /** Decide qué pasa con el dinero de una venta que ya está anulada. */
  settleVoidMoney(saleUid: string, money: VoidMoney): Promise<SaleDetail>;
  /** Dinero de clientes por devolver o a favor (`all`: también lo ya usado). */
  customerBalances(customerUid?: string | null, all?: boolean): Promise<CustomerBalance[]>;
  applyCustomerBalance(creditUid: string, saleUid: string, amountMinor?: number | null): Promise<SaleDetail>;
  /** Anota que se devolvió: NÚCLEO no transfiere dinero. */
  refundCustomerBalance(creditUid: string, input: RefundInput): Promise<SaleDetail>;
  /** Notas de crédito registradas: todas, o las de una venta. */
  creditNotes(saleUid?: string | null): Promise<CreditNoteView[]>;
  /** Las que ya existen en el SII y todavía no tienen efecto en NÚCLEO. */
  creditNotesPending(): Promise<CreditNoteCandidate[]>;
  /** Registra una nota: por el total anula la factura; por menos, la rebaja. */
  registerCreditNote(input: CreditNoteInput): Promise<CreditNoteDone>;
  /** Corregir: vuelve a borrador una venta confirmada que aún no se envía al SII (devuelve stock, anula su cobro). */
  reopenSale(uid: string, reason: string): Promise<SaleDetail>;

  // Proveedores y compras
  searchSuppliers(query: string): Promise<Supplier[]>;
  supplier(uid: string): Promise<SupplierDetail>;
  addSupplier(input: NewSupplier): Promise<Supplier>;
  updateSupplier(uid: string, input: NewSupplier): Promise<Supplier>;
  priceHistory(productUid: string): Promise<PriceHistoryRow[]>;
  listPurchaseOrders(query?: string): Promise<PurchaseOrderSummary[]>;
  purchaseOrder(uid: string): Promise<PurchaseOrderDetail>;
  savePurchaseOrder(input: PurchaseOrderInput, uid?: string): Promise<PurchaseOrderDetail>;
  issuePurchaseOrder(uid: string): Promise<PurchaseOrderDetail>;
  voidPurchaseOrder(uid: string, reason: string): Promise<PurchaseOrderDetail>;
  /** `lines` vacío = recibir todo lo pendiente. */
  receivePurchaseOrder(uid: string, lines: ReceiveLine[], date: string): Promise<PurchaseOrderDetail>;
  listPurchases(filter: PurchaseFilter): Promise<PurchaseSummary[]>;
  purchase(uid: string): Promise<PurchaseDetail>;
  registerPurchase(input: PurchaseInput): Promise<PurchaseDetail>;
  payPurchase(uid: string, amount_minor: number, method: string, date: string, accountUid?: string): Promise<PurchaseDetail>;
  voidPurchase(uid: string, reason: string): Promise<PurchaseDetail>;

  // Inventario
  inventorySettings(): Promise<InventorySettings>;
  updateInventorySettings(s: InventorySettings): Promise<InventorySettings>;
  warehouses(): Promise<Warehouse[]>;
  createWarehouse(name: string): Promise<Warehouse[]>;
  renameWarehouse(uid: string, name: string): Promise<Warehouse[]>;
  setDefaultWarehouse(uid: string): Promise<Warehouse[]>;
  archiveWarehouse(uid: string): Promise<Warehouse[]>;
  adjustStock(input: AdjustmentInput): Promise<StockDocDone>;
  /** Agregar stock (ING): mercadería que llegó, con cantidad, costo, fecha y bodega. */
  addStock(input: StockEntryInput): Promise<StockDocDone>;
  transferStock(input: TransferInput): Promise<StockDocDone>;
  stockDocuments(): Promise<StockDocRow[]>;
  inventoryOverview(): Promise<InventoryOverview>;
  productInventory(uid: string, warehouseUid?: string): Promise<ProductInventory>;
  updateReorderSettings(uid: string, input: ReorderInput): Promise<ProductInventory>;

  // Dinero
  moneyAccounts(): Promise<MoneyAccount[]>;
  createMoneyAccount(input: AccountInput): Promise<MoneyAccount[]>;
  updateMoneyAccount(uid: string, input: AccountInput): Promise<MoneyAccount[]>;
  archiveMoneyAccount(uid: string): Promise<MoneyAccount[]>;
  accountLedger(uid: string): Promise<LedgerRow[]>;
  transferMoney(input: MoneyTransferInput): Promise<MoneyAccount[]>;
  /** Pasa un cobro a otra cuenta (D-BANCO-06). `payment`: número (PAG-000087) o identificador. */
  movePayment(payment: string, accountUid: string, reason: string): Promise<PaymentMoved>;
  /** Anula un cobro de una venta sin anular la venta: vuelve a «Te deben». */
  voidSalePayment(payment: string, reason: string, saleUid?: string | null): Promise<SaleDetail>;
  /** Cobros de la tienda y de Mercado Libre anotados en el banco o la caja → cuenta de su canal. */
  channelReclass(apply: boolean): Promise<ChannelReclass>;
  /** Ajusta el saldo al real: la diferencia es comisión (gasto) o corrección. */
  adjustAccountBalance(input: BalanceAdjustInput): Promise<BalanceAdjusted>;
  expenseCategories(): Promise<ExpenseCategory[]>;
  addExpenseCategory(name: string, fixed: boolean): Promise<ExpenseCategory[]>;
  /** Todas las categorías de gasto, también las archivadas. */
  expenseCategoriesAll(): Promise<ExpenseCategory[]>;
  /** Crea (sin id) o modifica una categoría: tipo, grupo, presupuesto y archivo. */
  saveExpenseCategory(input: CategoryInput): Promise<ExpenseCategory[]>;
  /** Resumen de gastos y punto de equilibrio con el promedio de los últimos `months` meses. */
  expenseInsights(months: number): Promise<ExpenseInsights>;
  listExpenses(filter: ExpenseFilter): Promise<ExpenseSummary[]>;
  expense(uid: string): Promise<ExpenseDetail>;
  registerExpense(input: ExpenseInput): Promise<ExpenseDetail>;
  payExpense(uid: string, amount_minor: number, method: string, date: string, accountUid?: string): Promise<ExpenseDetail>;
  voidExpense(uid: string, reason: string): Promise<ExpenseDetail>;
  recurring(): Promise<Recurring[]>;
  saveRecurring(input: RecurringInput): Promise<Recurring[]>;
  moneyOverview(): Promise<MoneyOverview>;
  moneyCalendar(days: number): Promise<CalendarItem[]>;

  // COMEX: carpetas de importación
  incoterms(): Promise<IncotermDef[]>;
  listImports(view: ImportView, query: string): Promise<ImportSummary[]>;
  import(uid: string): Promise<ImportDetail>;
  saveImport(input: ImportInput, uid?: string): Promise<ImportDetail>;
  setImportStage(uid: string, stage: ImportStage, note?: string): Promise<ImportDetail>;
  changeImportEta(uid: string, eta: string, reason?: string): Promise<ImportDetail>;
  addImportCost(uid: string, input: ImportCostInput): Promise<ImportDetail>;
  updateImportCost(uid: string, costId: number, input: ImportCostInput): Promise<ImportDetail>;
  removeImportCost(uid: string, costId: number, reason?: string): Promise<ImportDetail>;
  payImportCost(uid: string, costId: number, amount_minor: number, method: string, date: string, accountUid?: string): Promise<ImportDetail>;
  /** `lines` vacío = recibir todo lo pendiente. */
  receiveImport(uid: string, lines: ImportReceiveLine[], date: string): Promise<ImportDetail>;
  closeImport(uid: string): Promise<ImportDetail>;
  voidImport(uid: string, reason: string): Promise<ImportDetail>;

  // Impuestos: borrador del F29 (Fase 10). NÚCLEO no declara: prepara y explica.
  taxProfile(): Promise<TaxProfile>;
  saveTaxProfile(profile: TaxProfile): Promise<TaxProfile>;
  f29(period: string): Promise<F29View>;
  saveF29Inputs(period: string, inputs: F29Inputs): Promise<F29View>;
  /** Registro de Compras o Ventas descargado de sii.cl (CSV). Reemplaza el importado antes. */
  importRcv(period: string, direction: "venta" | "compra", fileName: string | null, text: string): Promise<RcvImportReport>;
  clearRcv(period: string, direction: "venta" | "compra"): Promise<F29View>;
  addTaxDocument(period: string, input: TaxDocInput): Promise<F29View>;
  deleteTaxDocument(id: number): Promise<F29View>;
  setTaxDocumentKind(id: number, kind: string): Promise<F29View>;
  markF29Declared(period: string, declared77: number, declared91: number, folio: string | null): Promise<F29View>;
  reopenF29(period: string, reason: string): Promise<F29View>;

  // Remuneraciones (Fase 10, hito B): sueldo empresarial y liquidaciones. NÚCLEO prepara y explica.
  workers(): Promise<Worker[]>;
  saveWorker(id: number | null, input: WorkerInput): Promise<Worker>;
  payrollIndicators(period: string): Promise<IndicatorsView>;
  savePayrollIndicators(period: string, indicators: PayrollIndicators, source: string | null): Promise<IndicatorsView>;
  payroll(period: string): Promise<PayrollView>;
  payslip(workerId: number, period: string): Promise<PayslipView>;
  payslipById(id: number): Promise<PayslipView>;
  savePayslip(workerId: number, period: string, month: PayslipMonth): Promise<PayslipView>;
  emitPayslip(workerId: number, period: string, payDate: string): Promise<PayslipView>;
  voidPayslip(id: number, reason: string): Promise<PayslipView>;
  discardPayslip(workerId: number, period: string): Promise<PayslipView>;
  payrollSettings(): Promise<PayrollSettings>;
  savePayrollSettings(settings: PayrollSettings): Promise<PayrollSettings>;
  /** Lo que se paga en Previred por las liquidaciones emitidas del mes, por institución. */
  previred(period: string): Promise<PreviredView>;
  /** Vista previa del archivo del Libro de Remuneraciones Electrónico. */
  lre(period: string): Promise<LreExport>;
  /** Guarda el archivo del LRE (en el escritorio pregunta dónde). `null` si se canceló. */
  exportLre(period: string): Promise<LreExport | null>;
  severance(workerId: number, form: SeveranceForm): Promise<SeveranceView>;

  // Renta anual: borrador del F22 Pro Pyme general (Fase 10, hito C).
  f22(year: number): Promise<F22View>;
  saveF22Inputs(year: number, inputs: F22Inputs): Promise<F22View>;

  // Análisis y reportes (Fase 12): de solo lectura.
  reportCatalog(): Promise<ReportDef[]>;
  report(params: ReportParams): Promise<Report>;
  /** Guarda un reporte exportado (Excel o CSV). En el escritorio pregunta dónde; false si se canceló. */
  saveReportFile(reportId: string, fileName: string, bytes: Uint8Array): Promise<boolean>;
}

export type ImportView = "en_curso" | "cotizaciones" | "cerradas" | "anuladas" | "todas";

/** Error con mensaje en lenguaje claro, listo para mostrar. */
export class AppError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof AppError) return e.message;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}
