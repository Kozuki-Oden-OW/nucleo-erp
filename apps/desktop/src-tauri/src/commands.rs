//! Comandos IPC: capa delgada sobre `nucleo-app`. Aquí no hay reglas de negocio ni permisos:
//! cada caso de uso de `nucleo-app` verifica el permiso de quien opera y audita.

use nucleo_app::accounting_ops::{
    AccountingMap, JournalEntry, LedgerAccount, LedgerAccountInput, ManualEntryInput, PeriodRow,
};
use nucleo_app::bank_ops::{
    ImportStatementInput, ImportStatementResult, ReconcileAction, ReconciliationView,
};
use nucleo_app::channel_ops::{BalanceAdjustInput, BalanceAdjusted, ChannelReclass, PaymentMoved};
use nucleo_app::comex_ops::{ImportCostInput, ImportDetail, ImportInput, ImportReceiveLine};
use nucleo_app::company::BackupDone;
use nucleo_app::core_ops::{
    BusinessPatch, BusinessSettings, CurrentUser, EntityRef, NewUser, SecuritySettings, UserPatch,
};
use nucleo_app::credit_note_ops::{
    CreditNoteCandidate, CreditNoteDone, CreditNoteInput, CreditNoteView,
};
use nucleo_app::credit_ops::{CreditDocInput, CustomerCredit};
use nucleo_app::customer_balance::{CustomerBalance, RefundInput, VoidMoney};
use nucleo_app::dispatch_ops::{PendingDispatch, WarehouseStockRow};
use nucleo_app::f22_ops::{F22Inputs, F22View};
use nucleo_app::f29_ops::{F29Inputs, F29View, RcvImportReport, TaxDocInput, TaxProfile};
use nucleo_app::finance_ops::{
    AccountInput, CalendarItem, CategoryInput, DashboardData, ExpenseDetail, ExpenseFilter,
    ExpenseInput, ExpenseSummary, MoneyOverview, MoneyTransferInput, RecurringInput,
};
use nucleo_app::gastos_ops::ExpenseInsights;
use nucleo_app::insight_ops::{
    AlertItem, AlertSettings, CustomerInsights, ProductInsights, TrendPoint,
};
use nucleo_app::inventory_ops::{
    AdjustmentInput, InventoryOverview, InventorySettings, ProductInventory, ReorderInput,
    StockDocDone, StockEntryInput, TransferInput,
};
use nucleo_app::nucleo_db::audit::{AuditRow, ChainReport};
use nucleo_app::nucleo_db::categories::CategoryRow as ProductCategoryRow;
use nucleo_app::nucleo_db::comex::{ImportSummary, IncotermRow};
use nucleo_app::nucleo_db::core::{AttachmentRow, CurrencyRow, RateRow, SearchHit, SequenceRow};
use nucleo_app::nucleo_db::customers::CustomerRow;
use nucleo_app::nucleo_db::finance::{AccountRow, CategoryRow, LedgerRow, RecurringRow};
use nucleo_app::nucleo_db::inventory::{StockDocRow, WarehouseRow};
use nucleo_app::nucleo_db::products::ProductRow;
use nucleo_app::nucleo_db::purchases::PriceHistoryRow;
use nucleo_app::nucleo_db::shipments::ShipmentRow;
use nucleo_app::nucleo_db::suppliers::SupplierRow;
use nucleo_app::nucleo_db::users::{PermissionRow, RoleRow, UserRow};
use nucleo_app::payroll_ops::{
    Indicators, IndicatorsView, LreExport, PayrollSettings, PayrollView, PayslipMonth, PayslipView,
    PreviredView, SeveranceForm, SeveranceView, Worker, WorkerInput,
};
use nucleo_app::promo_ops::{Promotion, PromotionInput};
use nucleo_app::purchase_ops::{
    NewSupplier, PoDetail, PoInput, PoSummary, PurchaseDetail, PurchaseFilter, PurchaseInput,
    PurchaseSummary, ReceiveLine, SupplierDetail,
};
use nucleo_app::report_ops::{Report, ReportDef, ReportParams};
use nucleo_app::sales_ops::{
    CustomerDetail, EffectInput, ExternalRefInput, NewProduct, ProductPatch, QuoteDetail,
    QuoteInput, QuoteSummary, SaleDetail, SaleFilter, SaleInput, SaleSummary,
};
use nucleo_app::ship_ops::ShipmentInput;
use nucleo_app::{
    AppError, AppService, BusinessProfile, CompanyInfo, CompanySession, CreatedCompany, NewCustomer,
};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    pub service: Mutex<AppService>,
    /// Compartida con el servidor de sincronización, que atiende a los celulares emparejados.
    pub session: std::sync::Arc<Mutex<Option<CompanySession>>>,
    pub backups_dir: PathBuf,
    /// Servidor de sincronización en la red local; existe solo si el negocio abierto la activó.
    pub sync: Mutex<Option<nucleo_app::sync_net::SyncServer>>,
}

#[derive(Debug, Serialize)]
pub struct CommandError {
    code: &'static str,
    message: String,
}

impl From<AppError> for CommandError {
    fn from(e: AppError) -> Self {
        let message = e.to_string();
        // Primera letra en mayúscula para mostrarlo tal cual.
        let mut c = message.chars();
        let message = match c.next() {
            Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
            None => message,
        };
        Self {
            code: e.code(),
            message,
        }
    }
}

impl CommandError {
    /// Error de validación con un mensaje para la persona.
    pub fn validation(message: impl Into<String>) -> Self {
        AppError::Validation(message.into()).into()
    }

    /// Error con el código y el mensaje que llegaron del computador central (modo oficina).
    pub fn remote(code: String, message: String) -> Self {
        const CODES: [&str; 20] = [
            "validacion",
            "no_encontrado",
            "clave_incorrecta",
            "duplicado",
            "ruta_de_red",
            "version_mas_nueva",
            "base_de_datos",
            "respaldo_clave_incorrecta",
            "respaldo_clave_debil",
            "respaldo",
            "almacen_claves",
            "archivo",
            "sin_permiso",
            "inicio_sesion",
            "credenciales",
            "bloqueado",
            "documento",
            "interno",
            "oficina",
            "central",
        ];
        let code = CODES
            .iter()
            .find(|c| **c == code)
            .copied()
            .unwrap_or("oficina");
        Self { code, message }
    }

    pub fn code(&self) -> &str {
        self.code
    }

    /// El mensaje para la persona (para pasarlo como texto dentro de otra operación).
    pub fn text(&self) -> &str {
        &self.message
    }
}

fn internal(msg: &str) -> CommandError {
    CommandError {
        code: "interno",
        message: msg.to_string(),
    }
}

type CmdResult<T> = Result<T, CommandError>;

#[derive(Serialize)]
pub struct AppInfo {
    version: &'static str,
    data_dir: String,
    backups_dir: String,
    companies: Vec<CompanyInfo>,
}

#[derive(Serialize)]
pub struct SessionInfo {
    company: CompanyInfo,
    cipher_version: String,
    customers: i64,
    audit: ChainReport,
    /// `true` = hay usuarios con contraseña y falta iniciar sesión.
    login_required: bool,
    user: Option<CurrentUser>,
    /// Usuarios que pueden iniciar sesión: (usuario, nombre visible).
    login_users: Vec<(String, String)>,
    lock_minutes: u32,
}

fn session_info_of(s: &CompanySession, created_at: String) -> CmdResult<SessionInfo> {
    let logged = !s.login_required();
    Ok(SessionInfo {
        company: CompanyInfo {
            uid: s.uid().into(),
            name: s.name().into(),
            profile: s.profile(),
            created_at,
        },
        cipher_version: s.cipher_version()?,
        customers: if s.can("clientes.ver") {
            s.count_customers()?
        } else {
            0
        },
        audit: s.verify_audit()?,
        login_required: !logged,
        user: s.current_user(),
        login_users: s.login_candidates()?,
        lock_minutes: if logged {
            s.security()?.lock_minutes
        } else {
            0
        },
    })
}

fn svc<'a>(state: &'a State<'_, AppState>) -> CmdResult<std::sync::MutexGuard<'a, AppService>> {
    state
        .service
        .lock()
        .map_err(|_| internal("servicio bloqueado"))
}

fn with_session<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut CompanySession) -> CmdResult<T>,
) -> CmdResult<T> {
    let mut guard = state
        .session
        .lock()
        .map_err(|_| internal("sesión bloqueada"))?;
    let s = guard
        .as_mut()
        .ok_or_else(|| internal("no hay un negocio abierto"))?;
    f(s)
}

/* ───────────────────────────── Empresas y sesión ───────────────────────────── */

/// Empresa con que se abrió esta ventana (`--empresa <uid>`), si se abrió desde «Abrir en otra ventana».
#[tauri::command]
pub fn launch_company() -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    args.iter()
        .position(|a| a == "--empresa")
        .and_then(|i| args.get(i + 1).cloned())
}

/// Abre otra ventana de NÚCLEO (otro proceso, con su propia sesión) con la empresa indicada.
/// Cada empresa es su propia base de datos; si la misma está abierta en dos ventanas, SQLite
/// ordena las escrituras (modo WAL con espera).
#[tauri::command]
pub fn open_new_window(state: State<'_, AppState>, uid: String) -> CmdResult<()> {
    let known = svc(&state)?.list_companies()?.iter().any(|c| c.uid == uid);
    if !known {
        return Err(internal("no encontramos esa empresa"));
    }
    let exe = std::env::current_exe().map_err(|e| internal(&e.to_string()))?;
    std::process::Command::new(exe)
        .arg("--empresa")
        .arg(&uid)
        .spawn()
        .map_err(|e| internal(&format!("no se pudo abrir otra ventana: {e}")))?;
    Ok(())
}

/// Título de la ventana con el nombre de la empresa (para distinguir ventanas en la barra de tareas).
#[tauri::command]
pub fn set_window_title<R: tauri::Runtime>(
    window: tauri::Window<R>,
    title: String,
) -> CmdResult<()> {
    let t: String = title.chars().take(120).collect();
    window.set_title(&t).map_err(|e| internal(&e.to_string()))
}

/// Llama la atención en la barra de tareas (parpadeo en Windows) si la ventana no está a la vista: algo
/// espera a la persona. Sin permisos ni componentes nuevos; al enfocar la ventana se apaga solo.
#[tauri::command]
pub fn window_attention<R: tauri::Runtime>(window: tauri::Window<R>) -> CmdResult<()> {
    if window.is_focused().unwrap_or(false) {
        return Ok(());
    }
    window
        .request_user_attention(Some(tauri::UserAttentionType::Informational))
        .map_err(|e| internal(&e.to_string()))
}

#[tauri::command]
pub fn app_info(state: State<'_, AppState>) -> CmdResult<AppInfo> {
    let svc = svc(&state)?;
    Ok(AppInfo {
        version: nucleo_app::APP_VERSION,
        data_dir: svc.data_dir().to_string_lossy().into(),
        backups_dir: state.backups_dir.to_string_lossy().into(),
        companies: svc.list_companies()?,
    })
}

#[tauri::command]
pub fn create_company(
    state: State<'_, AppState>,
    name: String,
    profile: BusinessProfile,
) -> CmdResult<CreatedCompany> {
    Ok(svc(&state)?.create_company(&name, profile)?)
}

#[tauri::command]
pub fn open_company<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: State<'_, AppState>,
    uid: String,
) -> CmdResult<SessionInfo> {
    let svc = svc(&state)?;
    let created_at = svc
        .list_companies()?
        .into_iter()
        .find(|c| c.uid == uid)
        .map(|c| c.created_at)
        .unwrap_or_default();
    let mut session = svc.open_company(&uid)?;
    // Las carpetas que dependen de este computador (descargas y documentos del SII por defecto).
    session.set_doc_roots(crate::browser::doc_roots(&app));
    // Lo que una misión dejó a medias cuando NÚCLEO se cerró: lo que no se sabe si salió queda
    // marcado para que una persona lo diga; nada se reenvía solo.
    let _ = session.missions_recover(true);
    let info = session_info_of(&session, created_at)?;
    *state
        .session
        .lock()
        .map_err(|_| internal("sesión bloqueada"))? = Some(session);
    crate::sync::reconcile(&state);
    Ok(info)
}

#[tauri::command]
pub fn session_info(state: State<'_, AppState>) -> CmdResult<SessionInfo> {
    with_session(&state, |s| session_info_of(s, String::new()))
}

#[tauri::command]
pub fn login(
    state: State<'_, AppState>,
    username: String,
    password: String,
) -> CmdResult<SessionInfo> {
    with_session(&state, |s| {
        s.login(&username, &password)?;
        session_info_of(s, String::new())
    })
}

#[tauri::command]
pub fn logout<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: State<'_, AppState>,
) -> CmdResult<SessionInfo> {
    // Al salir de la sesión se cierra el navegador de NÚCLEO (puede tener sitios con sesión abierta).
    crate::browser::close(&app);
    with_session(&state, |s| {
        s.logout()?;
        session_info_of(s, String::new())
    })
}

#[tauri::command]
pub fn recover_key(state: State<'_, AppState>, uid: String, recovery: String) -> CmdResult<()> {
    Ok(svc(&state)?.recover_key(&uid, &recovery)?)
}

/* ───────────────────────────── Negocio ───────────────────────────── */

#[tauri::command]
pub fn business(state: State<'_, AppState>) -> CmdResult<BusinessSettings> {
    with_session(&state, |s| Ok(s.business()?))
}

#[tauri::command]
pub fn update_business(
    state: State<'_, AppState>,
    patch: BusinessPatch,
) -> CmdResult<BusinessSettings> {
    let b = with_session(&state, |s| Ok(s.update_business(&patch)?))?;
    let uid = with_session(&state, |s| Ok(s.uid().to_string()))?;
    svc(&state)?.update_company(&uid, &b.name, b.profile)?;
    Ok(b)
}

#[tauri::command]
pub fn set_business_logo(
    state: State<'_, AppState>,
    logo: Option<String>,
) -> CmdResult<BusinessSettings> {
    with_session(&state, |s| Ok(s.set_business_logo(logo.as_deref())?))
}

#[tauri::command]
pub fn security(state: State<'_, AppState>) -> CmdResult<SecuritySettings> {
    with_session(&state, |s| Ok(s.security()?))
}

#[tauri::command]
pub fn update_security(
    state: State<'_, AppState>,
    settings: SecuritySettings,
) -> CmdResult<SecuritySettings> {
    with_session(&state, |s| Ok(s.update_security(&settings)?))
}

/* ───────────────────────────── Usuarios y roles ───────────────────────────── */

#[derive(Serialize)]
pub struct RolesInfo {
    roles: Vec<RoleRow>,
    permissions: Vec<PermissionRow>,
}

#[tauri::command]
pub fn list_users(state: State<'_, AppState>) -> CmdResult<Vec<UserRow>> {
    with_session(&state, |s| Ok(s.list_users()?))
}

#[tauri::command]
pub fn roles(state: State<'_, AppState>) -> CmdResult<RolesInfo> {
    with_session(&state, |s| {
        let (roles, permissions) = s.roles()?;
        Ok(RolesInfo { roles, permissions })
    })
}

#[tauri::command]
pub fn create_user(state: State<'_, AppState>, input: NewUser) -> CmdResult<UserRow> {
    with_session(&state, |s| Ok(s.create_user(&input)?))
}

#[tauri::command]
pub fn update_user(
    state: State<'_, AppState>,
    uid: String,
    patch: UserPatch,
) -> CmdResult<UserRow> {
    with_session(&state, |s| Ok(s.update_user(&uid, &patch)?))
}

#[tauri::command]
pub fn set_password(
    state: State<'_, AppState>,
    uid: String,
    password: Option<String>,
) -> CmdResult<()> {
    with_session(&state, |s| Ok(s.set_password(&uid, password.as_deref())?))
}

#[tauri::command]
pub fn update_role_permissions(
    state: State<'_, AppState>,
    role: String,
    permissions: Vec<String>,
) -> CmdResult<RoleRow> {
    with_session(&state, |s| {
        Ok(s.update_role_permissions(&role, &permissions)?)
    })
}

/* ───────────────────────────── Numeración y monedas ───────────────────────────── */

#[tauri::command]
pub fn sequences(state: State<'_, AppState>) -> CmdResult<Vec<SequenceRow>> {
    with_session(&state, |s| Ok(s.sequences()?))
}

#[tauri::command]
pub fn update_sequence(
    state: State<'_, AppState>,
    doc_type: String,
    prefix: String,
    next_number: i64,
    width: i64,
) -> CmdResult<SequenceRow> {
    with_session(&state, |s| {
        Ok(s.update_sequence(&doc_type, &prefix, next_number, width)?)
    })
}

#[tauri::command]
pub fn currencies(state: State<'_, AppState>) -> CmdResult<Vec<CurrencyRow>> {
    with_session(&state, |s| Ok(s.currencies()?))
}

#[tauri::command]
pub fn rates(state: State<'_, AppState>, currency: String) -> CmdResult<Vec<RateRow>> {
    with_session(&state, |s| Ok(s.rates(&currency)?))
}

#[tauri::command]
pub fn set_rate(
    state: State<'_, AppState>,
    currency: String,
    date: String,
    rate_e6: i64,
    note: Option<String>,
) -> CmdResult<()> {
    with_session(&state, |s| {
        Ok(s.set_rate(&currency, &date, rate_e6, note.as_deref())?)
    })
}

/* ───────────────────────────── Documentos ───────────────────────────── */

#[tauri::command]
pub fn add_attachment(
    state: State<'_, AppState>,
    path: String,
    description: Option<String>,
    link: Option<EntityRef>,
) -> CmdResult<AttachmentRow> {
    with_session(&state, |s| {
        Ok(s.add_attachment(path.as_ref(), description.as_deref(), link.as_ref())?)
    })
}

#[tauri::command]
pub fn list_attachments(
    state: State<'_, AppState>,
    query: String,
    link: Option<EntityRef>,
) -> CmdResult<Vec<AttachmentRow>> {
    with_session(&state, |s| Ok(s.list_attachments(&query, link.as_ref())?))
}

#[tauri::command]
pub fn export_attachment(state: State<'_, AppState>, uid: String, path: String) -> CmdResult<()> {
    with_session(&state, |s| Ok(s.export_attachment(&uid, path.as_ref())?))
}

/// Vista previa de imágenes: contenido descifrado en base64 (solo tipos de imagen, hasta 15 MB).
#[tauri::command]
pub fn attachment_preview(state: State<'_, AppState>, uid: String) -> CmdResult<Option<String>> {
    with_session(&state, |s| {
        let (row, bytes) = s.attachment_bytes(&uid)?;
        if !row.mime_type.starts_with("image/") || bytes.len() > 15 * 1024 * 1024 {
            return Ok(None);
        }
        Ok(Some(format!(
            "data:{};base64,{}",
            row.mime_type,
            data_encoding::BASE64.encode(&bytes)
        )))
    })
}

#[tauri::command]
pub fn archive_attachment(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<()> {
    with_session(&state, |s| Ok(s.archive_attachment(&uid, &reason)?))
}

/* ───────────────────────────── Clientes, búsqueda y auditoría ───────────────────────────── */

#[tauri::command]
pub fn add_customer(state: State<'_, AppState>, input: NewCustomer) -> CmdResult<CustomerRow> {
    with_session(&state, |s| Ok(s.add_customer(&input)?))
}

#[tauri::command]
pub fn search_customers(state: State<'_, AppState>, query: String) -> CmdResult<Vec<CustomerRow>> {
    with_session(&state, |s| Ok(s.search_customers(&query, 200)?))
}

#[tauri::command]
pub fn global_search(state: State<'_, AppState>, query: String) -> CmdResult<Vec<SearchHit>> {
    with_session(&state, |s| Ok(s.global_search(&query)?))
}

#[tauri::command]
pub fn audit_log(
    state: State<'_, AppState>,
    query: String,
    before_id: Option<i64>,
) -> CmdResult<Vec<AuditRow>> {
    with_session(&state, |s| Ok(s.audit_log(&query, before_id)?))
}

#[tauri::command]
pub fn verify_audit(state: State<'_, AppState>) -> CmdResult<ChainReport> {
    with_session(&state, |s| Ok(s.verify_audit()?))
}

/* ───────────────────────────── Respaldos ───────────────────────────── */

#[tauri::command]
pub fn create_backup(state: State<'_, AppState>, password: String) -> CmdResult<BackupDone> {
    let dir = state.backups_dir.clone();
    with_session(&state, |s| Ok(s.create_backup(&dir, &password)?))
}

#[tauri::command]
pub fn restore_backup(
    state: State<'_, AppState>,
    path: String,
    password: String,
) -> CmdResult<CompanyInfo> {
    // Restaurar crea un negocio nuevo; se exige el permiso en el negocio abierto.
    let user = with_session(&state, |s| {
        if !s.can("respaldos.restaurar") {
            return Err(AppError::Forbidden("restaurar respaldos".into()).into());
        }
        Ok(s.actor_name()?)
    })?;
    Ok(svc(&state)?.restore_backup(path.as_ref(), &password, &user)?)
}

/* ───────────────────────────── Ventas (Fase 5) ───────────────────────────── */

#[tauri::command]
pub fn search_products(state: State<'_, AppState>, query: String) -> CmdResult<Vec<ProductRow>> {
    with_session(&state, |s| Ok(s.search_products(&query, 300)?))
}

#[tauri::command]
pub fn add_product(state: State<'_, AppState>, input: NewProduct) -> CmdResult<ProductRow> {
    with_session(&state, |s| Ok(s.add_product(&input)?))
}

#[tauri::command]
pub fn customer(state: State<'_, AppState>, uid: String) -> CmdResult<CustomerDetail> {
    with_session(&state, |s| Ok(s.customer_detail(&uid)?))
}

#[tauri::command]
pub fn list_quotes(
    state: State<'_, AppState>,
    query: Option<String>,
) -> CmdResult<Vec<QuoteSummary>> {
    with_session(&state, |s| {
        Ok(s.list_quotes(query.as_deref().unwrap_or(""))?)
    })
}

#[tauri::command]
pub fn quote(state: State<'_, AppState>, uid: String) -> CmdResult<QuoteDetail> {
    with_session(&state, |s| Ok(s.quote(&uid)?))
}

#[tauri::command]
pub fn save_quote(
    state: State<'_, AppState>,
    input: QuoteInput,
    uid: Option<String>,
) -> CmdResult<QuoteDetail> {
    with_session(&state, |s| Ok(s.save_quote(&input, uid.as_deref())?))
}

#[tauri::command]
pub fn set_quote_status(
    state: State<'_, AppState>,
    uid: String,
    status: String,
) -> CmdResult<QuoteDetail> {
    with_session(&state, |s| Ok(s.set_quote_status(&uid, &status)?))
}

#[tauri::command]
pub fn convert_quote(state: State<'_, AppState>, uid: String) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.convert_quote(&uid)?))
}

#[tauri::command]
pub fn list_sales(state: State<'_, AppState>, filter: SaleFilter) -> CmdResult<Vec<SaleSummary>> {
    with_session(&state, |s| Ok(s.list_sales(&filter)?))
}

#[tauri::command]
pub fn sale(state: State<'_, AppState>, uid: String) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.sale(&uid)?))
}

#[tauri::command]
pub fn save_sale(
    state: State<'_, AppState>,
    input: SaleInput,
    uid: Option<String>,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.save_sale(&input, uid.as_deref())?))
}

#[tauri::command]
pub fn effect_sale(
    state: State<'_, AppState>,
    uid: String,
    input: EffectInput,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.effect_sale(&uid, &input)?))
}

/// Guía de despacho: su folio en el SII y la factura que la cobra, si ya existe.
#[tauri::command]
pub fn sale_guide_status(
    state: State<'_, AppState>,
    uid: String,
) -> CmdResult<nucleo_app::guide_ops::GuideStatus> {
    with_session(&state, |s| Ok(s.guide_status(&uid)?))
}

/// Factura una guía de despacho emitida (sin volver a descontar stock).
#[tauri::command]
pub fn sale_invoice_from_guide(
    state: State<'_, AppState>,
    uid: String,
    input: nucleo_app::guide_ops::GuideInvoiceInput,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.invoice_from_guide(&uid, &input)?))
}

#[tauri::command]
pub fn register_payment(
    state: State<'_, AppState>,
    uid: String,
    amount_minor: i64,
    method: String,
    date: String,
    account_uid: Option<String>,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| {
        Ok(s.register_payment(&uid, amount_minor, &method, &date, account_uid.as_deref())?)
    })
}

#[tauri::command]
pub fn mark_documented(
    state: State<'_, AppState>,
    uid: String,
    reference: ExternalRefInput,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.mark_documented(&uid, &reference)?))
}

#[tauri::command]
pub fn import_historical_sales(
    state: State<'_, AppState>,
    items: Vec<nucleo_app::history_ops::HistoricalSale>,
) -> CmdResult<nucleo_app::history_ops::HistoricalReport> {
    with_session(&state, |s| Ok(s.import_historical_sales(&items)?))
}

#[tauri::command]
pub fn set_documentation_not_applicable(
    state: State<'_, AppState>,
    uid: String,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.set_documentation_not_applicable(&uid)?))
}

/// Anula una venta. Si tiene cobros, `money` dice qué pasa con ese dinero (D-SALDO-01).
#[tauri::command]
pub fn void_sale(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
    money: Option<VoidMoney>,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| {
        Ok(s.void_sale_with(&uid, &reason, money.as_ref())?)
    })
}

/// La venta que alguien nombra (número, folio de su factura o de su nota de crédito), también anulada.
#[tauri::command]
pub fn find_sale(state: State<'_, AppState>, reference: String) -> CmdResult<Option<SaleDetail>> {
    with_session(&state, |s| Ok(s.find_sale(&reference)?))
}

/// Saldos de clientes: dinero por devolver o a favor.
#[tauri::command]
pub fn customer_balances(
    state: State<'_, AppState>,
    customer_uid: Option<String>,
    all: Option<bool>,
) -> CmdResult<Vec<CustomerBalance>> {
    with_session(&state, |s| {
        Ok(s.customer_balances(customer_uid.as_deref(), all.unwrap_or(false))?)
    })
}

/// Decide qué pasa con el dinero de una venta que ya está anulada.
#[tauri::command]
pub fn settle_void_money(
    state: State<'_, AppState>,
    sale_uid: String,
    money: VoidMoney,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.settle_void_money(&sale_uid, &money)?))
}

/// Paga una venta con el saldo de un cliente.
#[tauri::command]
pub fn apply_customer_balance(
    state: State<'_, AppState>,
    credit_uid: String,
    sale_uid: String,
    amount_minor: Option<i64>,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| {
        Ok(s.apply_customer_balance(&credit_uid, &sale_uid, amount_minor)?)
    })
}

/// Anota que se devolvió el saldo de un cliente.
#[tauri::command]
pub fn refund_customer_balance(
    state: State<'_, AppState>,
    credit_uid: String,
    input: RefundInput,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| {
        Ok(s.refund_customer_balance(&credit_uid, &input)?)
    })
}

/// Notas de crédito registradas: todas, o las de una venta.
#[tauri::command]
pub fn credit_notes(
    state: State<'_, AppState>,
    sale_uid: Option<String>,
) -> CmdResult<Vec<CreditNoteView>> {
    with_session(&state, |s| Ok(s.credit_notes(sale_uid.as_deref())?))
}

/// Notas de crédito que ya existen en el SII y todavía no tienen efecto en NÚCLEO.
#[tauri::command]
pub fn credit_notes_pending(state: State<'_, AppState>) -> CmdResult<Vec<CreditNoteCandidate>> {
    with_session(&state, |s| Ok(s.credit_notes_pending()?))
}

#[tauri::command]
pub fn register_credit_note(
    state: State<'_, AppState>,
    input: CreditNoteInput,
) -> CmdResult<CreditNoteDone> {
    with_session(&state, |s| Ok(s.register_credit_note(&input)?))
}

#[tauri::command]
pub fn reopen_sale(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| Ok(s.reopen_sale(&uid, &reason)?))
}

#[tauri::command]
pub fn update_product(
    state: State<'_, AppState>,
    uid: String,
    patch: ProductPatch,
) -> CmdResult<ProductRow> {
    with_session(&state, |s| Ok(s.update_product(&uid, &patch)?))
}

#[tauri::command]
pub fn product_categories(state: State<'_, AppState>) -> CmdResult<Vec<ProductCategoryRow>> {
    with_session(&state, |s| Ok(s.product_categories()?))
}

#[tauri::command]
pub fn save_category(
    state: State<'_, AppState>,
    uid: Option<String>,
    name: String,
) -> CmdResult<Vec<ProductCategoryRow>> {
    with_session(&state, |s| Ok(s.save_category(uid.as_deref(), &name)?))
}

#[tauri::command]
pub fn delete_category(
    state: State<'_, AppState>,
    uid: String,
) -> CmdResult<Vec<ProductCategoryRow>> {
    with_session(&state, |s| Ok(s.delete_category(&uid)?))
}

#[tauri::command]
pub fn reference_kinds(
    state: State<'_, AppState>,
) -> CmdResult<Vec<nucleo_app::sale_terms::ReferenceKind>> {
    with_session(&state, |s| Ok(s.reference_kinds()?))
}

#[tauri::command]
pub fn add_reference_kind(
    state: State<'_, AppState>,
    label: String,
) -> CmdResult<Vec<nucleo_app::sale_terms::ReferenceKind>> {
    with_session(&state, |s| Ok(s.add_reference_kind(&label)?))
}

#[tauri::command]
pub fn archive_reference_kind(
    state: State<'_, AppState>,
    id: i64,
) -> CmdResult<Vec<nucleo_app::sale_terms::ReferenceKind>> {
    with_session(&state, |s| Ok(s.archive_reference_kind(id)?))
}

#[tauri::command]
pub fn remove_product_category(
    state: State<'_, AppState>,
    product_uid: String,
    category_uid: String,
) -> CmdResult<Vec<ProductCategoryRow>> {
    with_session(&state, |s| {
        Ok(s.remove_product_category(&product_uid, &category_uid)?)
    })
}

#[tauri::command]
pub fn assign_category(
    state: State<'_, AppState>,
    product_uids: Vec<String>,
    category_uid: Option<String>,
) -> CmdResult<Vec<ProductCategoryRow>> {
    with_session(&state, |s| {
        Ok(s.assign_category(&product_uids, category_uid.as_deref())?)
    })
}

#[tauri::command]
pub fn update_customer(
    state: State<'_, AppState>,
    uid: String,
    input: NewCustomer,
) -> CmdResult<CustomerRow> {
    with_session(&state, |s| Ok(s.update_customer(&uid, &input)?))
}

/* ───────────────────────────── Compras (Fase 6) ───────────────────────────── */

#[tauri::command]
pub fn search_suppliers(state: State<'_, AppState>, query: String) -> CmdResult<Vec<SupplierRow>> {
    with_session(&state, |s| Ok(s.search_suppliers(&query, 300)?))
}

#[tauri::command]
pub fn supplier(state: State<'_, AppState>, uid: String) -> CmdResult<SupplierDetail> {
    with_session(&state, |s| Ok(s.supplier_detail(&uid)?))
}

#[tauri::command]
pub fn add_supplier(state: State<'_, AppState>, input: NewSupplier) -> CmdResult<SupplierRow> {
    with_session(&state, |s| Ok(s.add_supplier(&input)?))
}

#[tauri::command]
pub fn update_supplier(
    state: State<'_, AppState>,
    uid: String,
    input: NewSupplier,
) -> CmdResult<SupplierRow> {
    with_session(&state, |s| Ok(s.update_supplier(&uid, &input)?))
}

#[tauri::command]
pub fn price_history(
    state: State<'_, AppState>,
    product_uid: String,
) -> CmdResult<Vec<PriceHistoryRow>> {
    with_session(&state, |s| Ok(s.price_history(&product_uid)?))
}

#[tauri::command]
pub fn list_purchase_orders(
    state: State<'_, AppState>,
    query: Option<String>,
) -> CmdResult<Vec<PoSummary>> {
    with_session(&state, |s| {
        Ok(s.list_purchase_orders(query.as_deref().unwrap_or(""))?)
    })
}

#[tauri::command]
pub fn purchase_order(state: State<'_, AppState>, uid: String) -> CmdResult<PoDetail> {
    with_session(&state, |s| Ok(s.purchase_order(&uid)?))
}

#[tauri::command]
pub fn save_purchase_order(
    state: State<'_, AppState>,
    input: PoInput,
    uid: Option<String>,
) -> CmdResult<PoDetail> {
    with_session(&state, |s| {
        Ok(s.save_purchase_order(&input, uid.as_deref())?)
    })
}

#[tauri::command]
pub fn issue_purchase_order(state: State<'_, AppState>, uid: String) -> CmdResult<PoDetail> {
    with_session(&state, |s| Ok(s.issue_purchase_order(&uid)?))
}

#[tauri::command]
pub fn void_purchase_order(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<PoDetail> {
    with_session(&state, |s| Ok(s.void_purchase_order(&uid, &reason)?))
}

#[tauri::command]
pub fn receive_purchase_order(
    state: State<'_, AppState>,
    uid: String,
    lines: Vec<ReceiveLine>,
    date: String,
) -> CmdResult<PoDetail> {
    with_session(&state, |s| {
        Ok(s.receive_purchase_order(&uid, &lines, &date)?)
    })
}

#[tauri::command]
pub fn list_purchases(
    state: State<'_, AppState>,
    filter: PurchaseFilter,
) -> CmdResult<Vec<PurchaseSummary>> {
    with_session(&state, |s| Ok(s.list_purchases(&filter)?))
}

#[tauri::command]
pub fn purchase(state: State<'_, AppState>, uid: String) -> CmdResult<PurchaseDetail> {
    with_session(&state, |s| Ok(s.purchase(&uid)?))
}

#[tauri::command]
pub fn register_purchase(
    state: State<'_, AppState>,
    input: PurchaseInput,
) -> CmdResult<PurchaseDetail> {
    with_session(&state, |s| Ok(s.register_purchase(&input)?))
}

#[tauri::command]
pub fn pay_purchase(
    state: State<'_, AppState>,
    uid: String,
    amount_minor: i64,
    method: String,
    date: String,
    account_uid: Option<String>,
) -> CmdResult<PurchaseDetail> {
    with_session(&state, |s| {
        Ok(s.pay_purchase(&uid, amount_minor, &method, &date, account_uid.as_deref())?)
    })
}

#[tauri::command]
pub fn void_purchase(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<PurchaseDetail> {
    with_session(&state, |s| Ok(s.void_purchase(&uid, &reason)?))
}

/* ───────────────────────────── Inventario (Fase 7) ───────────────────────────── */

#[tauri::command]
pub fn inventory_settings(state: State<'_, AppState>) -> CmdResult<InventorySettings> {
    with_session(&state, |s| Ok(s.inventory_settings()?))
}

#[tauri::command]
pub fn update_inventory_settings(
    state: State<'_, AppState>,
    settings: InventorySettings,
) -> CmdResult<InventorySettings> {
    with_session(&state, |s| Ok(s.update_inventory_settings(&settings)?))
}

#[tauri::command]
pub fn warehouses(state: State<'_, AppState>) -> CmdResult<Vec<WarehouseRow>> {
    with_session(&state, |s| Ok(s.warehouses()?))
}

#[tauri::command]
pub fn create_warehouse(state: State<'_, AppState>, name: String) -> CmdResult<Vec<WarehouseRow>> {
    with_session(&state, |s| Ok(s.create_warehouse(&name)?))
}

#[tauri::command]
pub fn rename_warehouse(
    state: State<'_, AppState>,
    uid: String,
    name: String,
) -> CmdResult<Vec<WarehouseRow>> {
    with_session(&state, |s| Ok(s.rename_warehouse(&uid, &name)?))
}

#[tauri::command]
pub fn set_default_warehouse(
    state: State<'_, AppState>,
    uid: String,
) -> CmdResult<Vec<WarehouseRow>> {
    with_session(&state, |s| Ok(s.set_default_warehouse(&uid)?))
}

#[tauri::command]
pub fn archive_warehouse(state: State<'_, AppState>, uid: String) -> CmdResult<Vec<WarehouseRow>> {
    with_session(&state, |s| Ok(s.archive_warehouse(&uid)?))
}

#[tauri::command]
pub fn adjust_stock(state: State<'_, AppState>, input: AdjustmentInput) -> CmdResult<StockDocDone> {
    with_session(&state, |s| Ok(s.adjust_stock(&input)?))
}

#[tauri::command]
pub fn add_stock(state: State<'_, AppState>, input: StockEntryInput) -> CmdResult<StockDocDone> {
    with_session(&state, |s| Ok(s.add_stock(&input)?))
}

#[tauri::command]
pub fn transfer_stock(state: State<'_, AppState>, input: TransferInput) -> CmdResult<StockDocDone> {
    with_session(&state, |s| Ok(s.transfer_stock(&input)?))
}

#[tauri::command]
pub fn stock_documents(state: State<'_, AppState>) -> CmdResult<Vec<StockDocRow>> {
    with_session(&state, |s| Ok(s.stock_documents()?))
}

#[tauri::command]
pub fn inventory_overview(state: State<'_, AppState>) -> CmdResult<InventoryOverview> {
    with_session(&state, |s| Ok(s.inventory_overview()?))
}

#[tauri::command]
pub fn product_inventory(
    state: State<'_, AppState>,
    uid: String,
    warehouse_uid: Option<String>,
) -> CmdResult<ProductInventory> {
    with_session(&state, |s| {
        Ok(s.product_inventory(&uid, warehouse_uid.as_deref())?)
    })
}

#[tauri::command]
pub fn update_reorder_settings(
    state: State<'_, AppState>,
    uid: String,
    input: ReorderInput,
) -> CmdResult<ProductInventory> {
    with_session(&state, |s| Ok(s.update_reorder_settings(&uid, &input)?))
}

/* ───────────────────────────── Finanzas (Fase 8) ───────────────────────────── */

#[tauri::command]
pub fn money_accounts(state: State<'_, AppState>) -> CmdResult<Vec<AccountRow>> {
    with_session(&state, |s| Ok(s.money_accounts()?))
}

#[tauri::command]
pub fn create_money_account(
    state: State<'_, AppState>,
    input: AccountInput,
) -> CmdResult<Vec<AccountRow>> {
    with_session(&state, |s| Ok(s.create_money_account(&input)?))
}

#[tauri::command]
pub fn update_money_account(
    state: State<'_, AppState>,
    uid: String,
    input: AccountInput,
) -> CmdResult<Vec<AccountRow>> {
    with_session(&state, |s| Ok(s.update_money_account(&uid, &input)?))
}

#[tauri::command]
pub fn archive_money_account(
    state: State<'_, AppState>,
    uid: String,
) -> CmdResult<Vec<AccountRow>> {
    with_session(&state, |s| Ok(s.archive_money_account(&uid)?))
}

#[tauri::command]
pub fn account_ledger(state: State<'_, AppState>, uid: String) -> CmdResult<Vec<LedgerRow>> {
    with_session(&state, |s| Ok(s.account_ledger(&uid)?))
}

#[tauri::command]
pub fn transfer_money(
    state: State<'_, AppState>,
    input: MoneyTransferInput,
) -> CmdResult<Vec<AccountRow>> {
    with_session(&state, |s| Ok(s.transfer_money(&input)?))
}

#[tauri::command]
pub fn move_payment(
    state: State<'_, AppState>,
    payment: String,
    account_uid: String,
    reason: String,
) -> CmdResult<PaymentMoved> {
    with_session(&state, |s| {
        Ok(s.move_payment(&payment, &account_uid, &reason)?)
    })
}

#[tauri::command]
pub fn void_sale_payment(
    state: State<'_, AppState>,
    payment: String,
    reason: String,
    sale_uid: Option<String>,
) -> CmdResult<SaleDetail> {
    with_session(&state, |s| {
        Ok(s.void_payment_of_sale(&payment, &reason, sale_uid.as_deref())?)
    })
}

#[tauri::command]
pub fn channel_reclass(state: State<'_, AppState>, apply: bool) -> CmdResult<ChannelReclass> {
    with_session(&state, |s| Ok(s.channel_reclass(apply)?))
}

#[tauri::command]
pub fn adjust_account_balance(
    state: State<'_, AppState>,
    input: BalanceAdjustInput,
) -> CmdResult<BalanceAdjusted> {
    with_session(&state, |s| Ok(s.adjust_account_balance(&input)?))
}

#[tauri::command]
pub fn expense_categories(state: State<'_, AppState>) -> CmdResult<Vec<CategoryRow>> {
    with_session(&state, |s| Ok(s.expense_categories()?))
}

#[tauri::command]
pub fn add_expense_category(
    state: State<'_, AppState>,
    name: String,
    fixed: bool,
) -> CmdResult<Vec<CategoryRow>> {
    with_session(&state, |s| Ok(s.add_expense_category(&name, fixed)?))
}

#[tauri::command]
pub fn expense_categories_all(state: State<'_, AppState>) -> CmdResult<Vec<CategoryRow>> {
    with_session(&state, |s| Ok(s.expense_categories_all()?))
}

#[tauri::command]
pub fn save_expense_category(
    state: State<'_, AppState>,
    input: CategoryInput,
) -> CmdResult<Vec<CategoryRow>> {
    with_session(&state, |s| Ok(s.save_expense_category(&input)?))
}

#[tauri::command]
pub fn expense_insights(state: State<'_, AppState>, months: i64) -> CmdResult<ExpenseInsights> {
    with_session(&state, |s| Ok(s.expense_insights(months)?))
}

#[tauri::command]
pub fn list_expenses(
    state: State<'_, AppState>,
    filter: ExpenseFilter,
) -> CmdResult<Vec<ExpenseSummary>> {
    with_session(&state, |s| Ok(s.list_expenses(&filter)?))
}

#[tauri::command]
pub fn expense(state: State<'_, AppState>, uid: String) -> CmdResult<ExpenseDetail> {
    with_session(&state, |s| Ok(s.expense(&uid)?))
}

#[tauri::command]
pub fn register_expense(
    state: State<'_, AppState>,
    input: ExpenseInput,
) -> CmdResult<ExpenseDetail> {
    with_session(&state, |s| Ok(s.register_expense(&input)?))
}

#[tauri::command]
pub fn pay_expense(
    state: State<'_, AppState>,
    uid: String,
    amount_minor: i64,
    method: String,
    date: String,
    account_uid: Option<String>,
) -> CmdResult<ExpenseDetail> {
    with_session(&state, |s| {
        Ok(s.pay_expense(&uid, amount_minor, &method, &date, account_uid.as_deref())?)
    })
}

#[tauri::command]
pub fn void_expense(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<ExpenseDetail> {
    with_session(&state, |s| Ok(s.void_expense(&uid, &reason)?))
}

#[tauri::command]
pub fn recurring(state: State<'_, AppState>) -> CmdResult<Vec<RecurringRow>> {
    with_session(&state, |s| Ok(s.recurring()?))
}

#[tauri::command]
pub fn save_recurring(
    state: State<'_, AppState>,
    input: RecurringInput,
) -> CmdResult<Vec<RecurringRow>> {
    with_session(&state, |s| Ok(s.save_recurring(&input)?))
}

#[tauri::command]
pub fn money_overview(state: State<'_, AppState>) -> CmdResult<MoneyOverview> {
    with_session(&state, |s| Ok(s.money_overview()?))
}

#[tauri::command]
pub fn money_calendar(state: State<'_, AppState>, days: i64) -> CmdResult<Vec<CalendarItem>> {
    with_session(&state, |s| Ok(s.money_calendar(days)?))
}

#[tauri::command]
pub fn dashboard(state: State<'_, AppState>) -> CmdResult<DashboardData> {
    with_session(&state, |s| Ok(s.dashboard()?))
}

#[tauri::command]
pub fn ledger_accounts(state: State<'_, AppState>) -> CmdResult<Vec<LedgerAccount>> {
    with_session(&state, |s| Ok(s.ledger_accounts()?))
}

#[tauri::command]
pub fn save_ledger_account(
    state: State<'_, AppState>,
    input: LedgerAccountInput,
) -> CmdResult<Vec<LedgerAccount>> {
    with_session(&state, |s| Ok(s.save_ledger_account(&input)?))
}

#[tauri::command]
pub fn accounting_map(state: State<'_, AppState>) -> CmdResult<AccountingMap> {
    with_session(&state, |s| Ok(s.accounting_map()?))
}

#[tauri::command]
pub fn update_accounting_map(
    state: State<'_, AppState>,
    map: AccountingMap,
) -> CmdResult<AccountingMap> {
    with_session(&state, |s| Ok(s.update_accounting_map(&map)?))
}

#[tauri::command]
pub fn journal(
    state: State<'_, AppState>,
    from: String,
    to: String,
) -> CmdResult<Vec<JournalEntry>> {
    with_session(&state, |s| Ok(s.journal(&from, &to)?))
}

#[tauri::command]
pub fn accounting_periods(state: State<'_, AppState>) -> CmdResult<Vec<PeriodRow>> {
    with_session(&state, |s| Ok(s.accounting_periods()?))
}

#[tauri::command]
pub fn close_period(state: State<'_, AppState>, period: String) -> CmdResult<Vec<PeriodRow>> {
    with_session(&state, |s| Ok(s.close_period(&period)?))
}

#[tauri::command]
pub fn reopen_period(
    state: State<'_, AppState>,
    period: String,
    reason: String,
) -> CmdResult<Vec<PeriodRow>> {
    with_session(&state, |s| Ok(s.reopen_period(&period, &reason)?))
}

#[tauri::command]
pub fn add_manual_entry(
    state: State<'_, AppState>,
    input: ManualEntryInput,
) -> CmdResult<JournalEntry> {
    with_session(&state, |s| Ok(s.add_manual_entry(&input)?))
}

#[tauri::command]
pub fn reverse_manual_entry(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<JournalEntry> {
    with_session(&state, |s| Ok(s.reverse_manual_entry(&uid, &reason)?))
}

#[tauri::command]
pub fn import_bank_statement(
    state: State<'_, AppState>,
    input: ImportStatementInput,
) -> CmdResult<ImportStatementResult> {
    with_session(&state, |s| Ok(s.import_bank_statement(&input)?))
}

#[tauri::command]
pub fn bank_reconciliation(
    state: State<'_, AppState>,
    account_uid: String,
) -> CmdResult<ReconciliationView> {
    with_session(&state, |s| Ok(s.bank_reconciliation(&account_uid)?))
}

#[tauri::command]
pub fn reconcile_bank_line(
    state: State<'_, AppState>,
    line_uid: String,
    action: ReconcileAction,
) -> CmdResult<ReconciliationView> {
    with_session(&state, |s| Ok(s.reconcile_bank_line(&line_uid, &action)?))
}

#[tauri::command]
pub fn auto_reconcile_bank(
    state: State<'_, AppState>,
    account_uid: String,
) -> CmdResult<ReconciliationView> {
    with_session(&state, |s| Ok(s.auto_reconcile_bank(&account_uid)?))
}

#[tauri::command]
pub fn delete_bank_statement(state: State<'_, AppState>, statement_uid: String) -> CmdResult<()> {
    with_session(&state, |s| Ok(s.delete_bank_statement(&statement_uid)?))
}

#[tauri::command]
pub fn alerts(state: State<'_, AppState>) -> CmdResult<Vec<AlertItem>> {
    with_session(&state, |s| Ok(s.alerts()?))
}

#[tauri::command]
pub fn alert_settings(state: State<'_, AppState>) -> CmdResult<AlertSettings> {
    with_session(&state, |s| Ok(s.alert_settings()?))
}

#[tauri::command]
pub fn update_alert_settings(
    state: State<'_, AppState>,
    settings: AlertSettings,
) -> CmdResult<AlertSettings> {
    with_session(&state, |s| Ok(s.update_alert_settings(&settings)?))
}

#[tauri::command]
pub fn product_insights(
    state: State<'_, AppState>,
    window_days: i64,
) -> CmdResult<ProductInsights> {
    with_session(&state, |s| Ok(s.product_insights(window_days)?))
}

#[tauri::command]
pub fn product_trend(state: State<'_, AppState>, uid: String) -> CmdResult<Vec<TrendPoint>> {
    with_session(&state, |s| Ok(s.product_trend(&uid)?))
}

#[tauri::command]
pub fn customer_insights(state: State<'_, AppState>) -> CmdResult<CustomerInsights> {
    with_session(&state, |s| Ok(s.customer_insights()?))
}

/* ───────────────────────────── Fase 9: COMEX ───────────────────────────── */

#[tauri::command]
pub fn incoterms(state: State<'_, AppState>) -> CmdResult<Vec<IncotermRow>> {
    with_session(&state, |s| Ok(s.incoterms()?))
}

#[tauri::command]
pub fn list_imports(
    state: State<'_, AppState>,
    view: String,
    query: String,
) -> CmdResult<Vec<ImportSummary>> {
    with_session(&state, |s| Ok(s.list_imports(&view, &query)?))
}

#[tauri::command]
pub fn import(state: State<'_, AppState>, uid: String) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.import(&uid)?))
}

#[tauri::command]
pub fn save_import(
    state: State<'_, AppState>,
    input: ImportInput,
    uid: Option<String>,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.save_import(&input, uid.as_deref())?))
}

#[tauri::command]
pub fn set_import_stage(
    state: State<'_, AppState>,
    uid: String,
    stage: String,
    note: Option<String>,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| {
        Ok(s.set_import_stage(&uid, &stage, note.as_deref())?)
    })
}

#[tauri::command]
pub fn change_import_eta(
    state: State<'_, AppState>,
    uid: String,
    eta: String,
    reason: Option<String>,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| {
        Ok(s.change_import_eta(&uid, &eta, reason.as_deref())?)
    })
}

#[tauri::command]
pub fn add_import_cost(
    state: State<'_, AppState>,
    uid: String,
    input: ImportCostInput,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.add_import_cost(&uid, &input)?))
}

#[tauri::command]
pub fn update_import_cost(
    state: State<'_, AppState>,
    uid: String,
    cost_id: i64,
    input: ImportCostInput,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.update_import_cost(&uid, cost_id, &input)?))
}

#[tauri::command]
pub fn remove_import_cost(
    state: State<'_, AppState>,
    uid: String,
    cost_id: i64,
    reason: Option<String>,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| {
        Ok(s.remove_import_cost(&uid, cost_id, reason.as_deref())?)
    })
}

#[tauri::command]
pub fn pay_import_cost(
    state: State<'_, AppState>,
    uid: String,
    cost_id: i64,
    amount_minor: i64,
    method: String,
    date: String,
    account_uid: Option<String>,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| {
        Ok(s.pay_import_cost(
            &uid,
            cost_id,
            amount_minor,
            &method,
            &date,
            account_uid.as_deref(),
        )?)
    })
}

#[tauri::command]
pub fn receive_import(
    state: State<'_, AppState>,
    uid: String,
    lines: Vec<ImportReceiveLine>,
    date: String,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.receive_import(&uid, &lines, &date)?))
}

#[tauri::command]
pub fn close_import(state: State<'_, AppState>, uid: String) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.close_import(&uid)?))
}

#[tauri::command]
pub fn void_import(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<ImportDetail> {
    with_session(&state, |s| Ok(s.void_import(&uid, &reason)?))
}

/* ───────────────────────────── Impuestos: F29 ───────────────────────────── */

#[tauri::command]
pub fn tax_profile(state: State<'_, AppState>) -> CmdResult<TaxProfile> {
    with_session(&state, |s| Ok(s.tax_profile()?))
}

#[tauri::command]
pub fn save_tax_profile(state: State<'_, AppState>, profile: TaxProfile) -> CmdResult<TaxProfile> {
    with_session(&state, |s| Ok(s.save_tax_profile(&profile)?))
}

#[tauri::command]
pub fn f29(state: State<'_, AppState>, period: String) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.f29(&period)?))
}

#[tauri::command]
pub fn save_f29_inputs(
    state: State<'_, AppState>,
    period: String,
    inputs: F29Inputs,
) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.save_f29_inputs(&period, &inputs)?))
}

#[tauri::command]
pub fn import_rcv(
    state: State<'_, AppState>,
    period: String,
    direction: String,
    file_name: Option<String>,
    text: String,
) -> CmdResult<RcvImportReport> {
    with_session(&state, |s| {
        Ok(s.import_rcv(&period, &direction, file_name.as_deref(), &text)?)
    })
}

#[tauri::command]
pub fn clear_rcv(
    state: State<'_, AppState>,
    period: String,
    direction: String,
) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.clear_rcv(&period, &direction)?))
}

#[tauri::command]
pub fn add_tax_document(
    state: State<'_, AppState>,
    period: String,
    input: TaxDocInput,
) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.add_tax_document(&period, &input)?))
}

#[tauri::command]
pub fn delete_tax_document(state: State<'_, AppState>, id: i64) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.delete_tax_document(id)?))
}

#[tauri::command]
pub fn set_tax_document_kind(
    state: State<'_, AppState>,
    id: i64,
    kind: String,
) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.set_tax_document_kind(id, &kind)?))
}

#[tauri::command]
pub fn mark_f29_declared(
    state: State<'_, AppState>,
    period: String,
    declared77: i64,
    declared91: i64,
    folio: Option<String>,
) -> CmdResult<F29View> {
    with_session(&state, |s| {
        Ok(s.mark_f29_declared(&period, declared77, declared91, folio)?)
    })
}

#[tauri::command]
pub fn reopen_f29(
    state: State<'_, AppState>,
    period: String,
    reason: String,
) -> CmdResult<F29View> {
    with_session(&state, |s| Ok(s.reopen_f29(&period, &reason)?))
}

/* ───────────── Remuneraciones (Fase 10, hito B) ───────────── */

#[tauri::command]
pub fn workers(state: State<'_, AppState>) -> CmdResult<Vec<Worker>> {
    with_session(&state, |s| Ok(s.workers()?))
}

#[tauri::command]
pub fn save_worker(
    state: State<'_, AppState>,
    id: Option<i64>,
    input: WorkerInput,
) -> CmdResult<Worker> {
    with_session(&state, |s| Ok(s.save_worker(id, &input)?))
}

#[tauri::command]
pub fn payroll_indicators(state: State<'_, AppState>, period: String) -> CmdResult<IndicatorsView> {
    with_session(&state, |s| Ok(s.payroll_indicators(&period)?))
}

#[tauri::command]
pub fn save_payroll_indicators(
    state: State<'_, AppState>,
    period: String,
    indicators: Indicators,
    source: Option<String>,
) -> CmdResult<IndicatorsView> {
    with_session(&state, |s| {
        Ok(s.save_payroll_indicators(&period, &indicators, source)?)
    })
}

#[tauri::command]
pub fn payroll(state: State<'_, AppState>, period: String) -> CmdResult<PayrollView> {
    with_session(&state, |s| Ok(s.payroll(&period)?))
}

#[tauri::command]
pub fn payslip(
    state: State<'_, AppState>,
    worker_id: i64,
    period: String,
) -> CmdResult<PayslipView> {
    with_session(&state, |s| Ok(s.payslip(worker_id, &period)?))
}

#[tauri::command]
pub fn payslip_by_id(state: State<'_, AppState>, id: i64) -> CmdResult<PayslipView> {
    with_session(&state, |s| Ok(s.payslip_by_id(id)?))
}

#[tauri::command]
pub fn save_payslip(
    state: State<'_, AppState>,
    worker_id: i64,
    period: String,
    month: PayslipMonth,
) -> CmdResult<PayslipView> {
    with_session(&state, |s| Ok(s.save_payslip(worker_id, &period, &month)?))
}

#[tauri::command]
pub fn emit_payslip(
    state: State<'_, AppState>,
    worker_id: i64,
    period: String,
    pay_date: String,
) -> CmdResult<PayslipView> {
    with_session(&state, |s| {
        Ok(s.emit_payslip(worker_id, &period, &pay_date)?)
    })
}

#[tauri::command]
pub fn void_payslip(state: State<'_, AppState>, id: i64, reason: String) -> CmdResult<PayslipView> {
    with_session(&state, |s| Ok(s.void_payslip(id, &reason)?))
}

#[tauri::command]
pub fn discard_payslip(
    state: State<'_, AppState>,
    worker_id: i64,
    period: String,
) -> CmdResult<PayslipView> {
    with_session(&state, |s| Ok(s.discard_payslip(worker_id, &period)?))
}

#[tauri::command]
pub fn payroll_settings(state: State<'_, AppState>) -> CmdResult<PayrollSettings> {
    with_session(&state, |s| Ok(s.payroll_settings()?))
}

#[tauri::command]
pub fn save_payroll_settings(
    state: State<'_, AppState>,
    settings: PayrollSettings,
) -> CmdResult<PayrollSettings> {
    with_session(&state, |s| Ok(s.save_payroll_settings(&settings)?))
}

#[tauri::command]
pub fn previred(state: State<'_, AppState>, period: String) -> CmdResult<PreviredView> {
    with_session(&state, |s| Ok(s.previred(&period)?))
}

#[tauri::command]
pub fn lre(state: State<'_, AppState>, period: String) -> CmdResult<LreExport> {
    with_session(&state, |s| Ok(s.lre(&period)?))
}

#[tauri::command]
pub fn export_lre(
    state: State<'_, AppState>,
    period: String,
    path: String,
) -> CmdResult<LreExport> {
    with_session(&state, |s| {
        Ok(s.export_lre(&period, std::path::Path::new(&path))?)
    })
}

#[tauri::command]
pub fn severance(
    state: State<'_, AppState>,
    worker_id: i64,
    form: SeveranceForm,
) -> CmdResult<SeveranceView> {
    with_session(&state, |s| Ok(s.severance(worker_id, &form)?))
}

/* ───────────── Renta anual: F22 (Fase 10, hito C) ───────────── */

#[tauri::command]
pub fn f22(state: State<'_, AppState>, year: i32) -> CmdResult<F22View> {
    with_session(&state, |s| Ok(s.f22(year)?))
}

#[tauri::command]
pub fn save_f22_inputs(
    state: State<'_, AppState>,
    year: i32,
    inputs: F22Inputs,
) -> CmdResult<F22View> {
    with_session(&state, |s| Ok(s.save_f22_inputs(year, &inputs)?))
}

/* ───────────────────────────── Análisis y reportes (Fase 12) ───────────────────────────── */

#[tauri::command]
pub fn report_catalog(state: State<'_, AppState>) -> CmdResult<Vec<ReportDef>> {
    with_session(&state, |s| Ok(s.report_catalog()?))
}

#[tauri::command]
pub fn report(state: State<'_, AppState>, params: ReportParams) -> CmdResult<Report> {
    with_session(&state, |s| Ok(s.report(&params)?))
}

#[tauri::command]
pub fn save_report_file(
    state: State<'_, AppState>,
    report_id: String,
    path: String,
    bytes: Vec<u8>,
) -> CmdResult<()> {
    with_session(&state, |s| {
        Ok(s.save_report_file(&report_id, std::path::Path::new(&path), &bytes)?)
    })
}

/* ───────────────────────────── Crédito a clientes ───────────────────────────── */

#[tauri::command]
pub fn promotions(state: State<'_, AppState>) -> CmdResult<Vec<Promotion>> {
    with_session(&state, |s| Ok(s.promotions()?))
}

#[tauri::command]
pub fn save_promotion(
    state: State<'_, AppState>,
    uid: Option<String>,
    input: PromotionInput,
) -> CmdResult<Vec<Promotion>> {
    with_session(&state, |s| Ok(s.save_promotion(uid.as_deref(), &input)?))
}

#[tauri::command]
pub fn set_promotion_active(
    state: State<'_, AppState>,
    uid: String,
    active: bool,
) -> CmdResult<Vec<Promotion>> {
    with_session(&state, |s| Ok(s.set_promotion_active(&uid, active)?))
}

#[tauri::command]
pub fn delete_promotion(state: State<'_, AppState>, uid: String) -> CmdResult<Vec<Promotion>> {
    with_session(&state, |s| Ok(s.delete_promotion(&uid)?))
}

#[tauri::command]
pub fn shipments(
    state: State<'_, AppState>,
    sale_uid: Option<String>,
) -> CmdResult<Vec<ShipmentRow>> {
    with_session(&state, |s| Ok(s.shipments(sale_uid.as_deref())?))
}

#[tauri::command]
pub fn save_shipment(
    state: State<'_, AppState>,
    uid: Option<String>,
    input: ShipmentInput,
) -> CmdResult<ShipmentRow> {
    with_session(&state, |s| Ok(s.save_shipment(uid.as_deref(), &input)?))
}

/// Anula un envío registrado de más, con su motivo (D-ENVIO-04).
#[tauri::command]
pub fn void_shipment(
    state: State<'_, AppState>,
    uid: String,
    reason: String,
) -> CmdResult<ShipmentRow> {
    with_session(&state, |s| Ok(s.void_shipment(&uid, &reason)?))
}

/// Reglas de despacho del negocio y lo que falta para despachar una venta (D-ENVIO-01).
#[tauri::command]
pub fn ship_rules(state: State<'_, AppState>) -> CmdResult<nucleo_app::ship_ops::ShipRules> {
    with_session(&state, |s| Ok(s.ship_rules()?))
}

#[tauri::command]
pub fn save_ship_rules(
    state: State<'_, AppState>,
    rules: nucleo_app::ship_ops::ShipRules,
) -> CmdResult<nucleo_app::ship_ops::ShipRules> {
    with_session(&state, |s| Ok(s.save_ship_rules(&rules)?))
}

#[tauri::command]
pub fn ship_check(
    state: State<'_, AppState>,
    sale_uid: String,
) -> CmdResult<nucleo_app::ship_ops::ShipCheck> {
    with_session(&state, |s| Ok(s.ship_check(&sale_uid)?))
}

/// Mesa de pedidos: ventas recientes con el paso en que va cada una.
#[tauri::command]
pub fn desk_orders(
    state: State<'_, AppState>,
    days: Option<i64>,
) -> CmdResult<Vec<nucleo_app::desk_ops::DeskOrder>> {
    with_session(&state, |s| Ok(s.order_desk(days)?))
}

/// Aviso al cliente (correo con N° de OT y factura, y texto de WhatsApp) para revisar; no envía.
#[tauri::command]
pub fn desk_notice(
    state: State<'_, AppState>,
    sale_uid: String,
) -> CmdResult<nucleo_app::desk_ops::NoticeDraft> {
    with_session(&state, |s| Ok(s.desk_notice(&sale_uid)?))
}

#[tauri::command]
pub fn desk_mark_notified(
    state: State<'_, AppState>,
    sale_uid: String,
    via: String,
) -> CmdResult<nucleo_app::desk_ops::DeskOrder> {
    with_session(&state, |s| Ok(s.desk_mark_notified(&sale_uid, &via)?))
}

#[tauri::command]
pub fn desk_pickup(
    state: State<'_, AppState>,
    sale_uid: String,
) -> CmdResult<nucleo_app::desk_ops::DeskOrder> {
    with_session(&state, |s| Ok(s.desk_pickup(&sale_uid)?))
}

#[tauri::command]
pub fn pending_dispatches(state: State<'_, AppState>) -> CmdResult<Vec<PendingDispatch>> {
    with_session(&state, |s| Ok(s.pending_dispatches()?))
}

#[tauri::command]
pub fn dispatch_items(
    state: State<'_, AppState>,
    id: i64,
    qty_milli: i64,
    date: Option<String>,
) -> CmdResult<Vec<PendingDispatch>> {
    with_session(&state, |s| {
        Ok(s.dispatch_items(id, qty_milli, date.as_deref())?)
    })
}

#[tauri::command]
pub fn warehouse_stock(
    state: State<'_, AppState>,
    warehouse_uid: String,
) -> CmdResult<Vec<WarehouseStockRow>> {
    with_session(&state, |s| Ok(s.warehouse_stock(&warehouse_uid)?))
}

#[tauri::command]
pub fn customer_credit(state: State<'_, AppState>, uid: String) -> CmdResult<CustomerCredit> {
    with_session(&state, |s| Ok(s.customer_credit(&uid)?))
}

#[tauri::command]
pub fn save_credit_doc(
    state: State<'_, AppState>,
    uid: String,
    kind: String,
    input: CreditDocInput,
) -> CmdResult<CustomerCredit> {
    with_session(&state, |s| Ok(s.save_credit_doc(&uid, &kind, &input)?))
}

#[derive(serde::Serialize)]
pub struct FolderExport {
    folder: String,
    files: usize,
}

#[tauri::command]
pub fn export_customer_folder(
    state: State<'_, AppState>,
    uid: String,
    path: String,
) -> CmdResult<FolderExport> {
    with_session(&state, |s| {
        let (folder, files) = s.export_customer_folder(&uid, std::path::Path::new(&path))?;
        Ok(FolderExport { folder, files })
    })
}
