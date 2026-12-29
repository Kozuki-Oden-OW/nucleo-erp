//! Casos de uso de Ventas (Fase 5): productos base, cotizaciones, ventas y facturas internas,
//! efectuar (stock y costo), cobros, documentación externa y anulación.
//!
//! Recordatorio permanente (ADR-003): NÚCLEO **no emite documentos tributarios**. La venta y la
//! factura interna son documentos internos; la documentación tributaria se hace fuera de NÚCLEO y
//! aquí solo se anota su referencia.

use crate::company::CompanySession;
use crate::customer_balance::{By, VoidMoney};
use crate::{AppError, AppResult};
use nucleo_db::audit::{self, AuditEntry};
use nucleo_db::customers::{self, CustomerRow};
use nucleo_db::products::{self, Movement, NewProductRow, ProductRow};
use nucleo_db::sales::{
    self as db, ExternalRefRow, LineRow, NewLine, PaymentWrite, QuoteRow, QuoteWrite, SaleRow,
    SaleView, SaleWrite, Totals,
};
use nucleo_db::{core as dbcore, now_utc};
use nucleo_domain::RoundingMode;
use nucleo_domain::pricing::{self, TaxParams, TaxRoundingScope};
use nucleo_domain::sales_state::{self, CommercialState, DocumentationState, PaymentState};
use rusqlite::{Connection, OptionalExtension, params};
use rust_decimal::Decimal;
use rust_decimal::prelude::ToPrimitive;
use serde::{Deserialize, Serialize};

pub(crate) const MAX_LINES: usize = 500;
/// Largo de la descripción extendida de una línea (el del detalle de un DTE).
pub(crate) const MAX_DETAIL: usize = 1000;
pub(crate) const MAX_QTY_MILLI: i64 = 1_000_000_000_000;
pub(crate) const MAX_PRICE_MINOR: i64 = 10_000_000_000_000;

/* ───────────────────────────── Tipos de la interfaz ───────────────────────────── */

#[derive(Debug, Clone, Deserialize)]
pub struct NewProduct {
    pub sku: Option<String>,
    pub name: String,
    pub unit: Option<String>,
    /// "producto" o "servicio".
    pub kind: String,
    pub price_minor: i64,
    pub cost_minor: Option<i64>,
    pub taxable: Option<bool>,
    /// Stock con que parte el producto (milésimas). Solo productos, no servicios.
    pub initial_stock_milli: Option<i64>,
    /// Categoría (uid), opcional.
    #[serde(default)]
    pub category_uid: Option<String>,
    /// Otras categorías del producto (uids), además de la principal.
    #[serde(default)]
    pub extra_category_uids: Option<Vec<String>>,
    /// Hoja de costo avanzado: si trae datos, el costo sale de ella.
    #[serde(default)]
    pub cost_sheet: Option<nucleo_domain::costing::CostSheet>,
    /// Qué hacer sin stock: "general" (por defecto), "bloquear", "vender" o "reservar".
    #[serde(default)]
    pub stock_policy: Option<String>,
}

/// Cambios a la ficha de un producto (el stock y el costo no se editan aquí).
#[derive(Debug, Clone, Deserialize)]
pub struct ProductPatch {
    pub name: String,
    pub sku: String,
    pub unit: String,
    pub price_minor: i64,
    pub taxable: bool,
    pub min_milli: i64,
    /// Categoría principal (uid); `None` = sin categoría.
    #[serde(default)]
    pub category_uid: Option<String>,
    /// Otras categorías (uids); `None` = no cambian.
    #[serde(default)]
    pub extra_category_uids: Option<Vec<String>>,
    /// Nuevo costo (pesos). Solo se acepta si el producto no tiene movimientos de stock.
    #[serde(default)]
    pub cost_minor: Option<i64>,
    /// Hoja de costo avanzado. Sin movimientos de stock fija el costo; con movimientos se guarda
    /// solo como referencia.
    #[serde(default)]
    pub cost_sheet: Option<nucleo_domain::costing::CostSheet>,
    /// Qué hacer sin stock; `None` = no cambia.
    #[serde(default)]
    pub stock_policy: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LineInput {
    pub product_uid: Option<String>,
    pub description: String,
    pub qty_milli: i64,
    pub unit_price_minor: i64,
    pub discount_ppm: i64,
    pub taxable: bool,
    /// Descripción extendida de la línea (la casilla «Descrip.» del facturador del SII).
    #[serde(default)]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Line {
    pub line_no: i64,
    pub product_uid: Option<String>,
    pub description: String,
    pub qty_milli: i64,
    pub unit_price_minor: i64,
    pub discount_ppm: i64,
    pub taxable: bool,
    pub net_minor: i64,
    pub discount_minor: i64,
    pub unit_cost_e4: Option<i64>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuoteSummary {
    pub uid: String,
    pub number: String,
    pub customer_name: String,
    pub issue_date: String,
    pub valid_until: Option<String>,
    pub status: String,
    pub total_minor: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuoteDetail {
    #[serde(flatten)]
    pub summary: QuoteSummary,
    pub customer_uid: Option<String>,
    pub lines: Vec<Line>,
    pub totals: Totals,
    pub notes: Option<String>,
    pub sale_uid: Option<String>,
    pub sale_number: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct QuoteInput {
    pub customer_uid: Option<String>,
    pub prospect_name: Option<String>,
    pub issue_date: String,
    pub valid_until: Option<String>,
    pub lines: Vec<LineInput>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaleSummary {
    pub uid: String,
    pub doc_type: String,
    pub number: String,
    pub customer_name: String,
    pub issue_date: String,
    pub due_date: Option<String>,
    pub commercial_state: String,
    pub payment_state: String,
    pub documentation_state: String,
    pub total_minor: i64,
    pub paid_minor: i64,
    /// Importada como historial: no movió stock ni dinero en NÚCLEO.
    pub historical: bool,
    /// Quién la hizo (usuario de NÚCLEO; «(Claude)» si la hizo Claude con esa sesión).
    pub created_by: Option<String>,
    /// Quién firmó en el SII su último documento tributario.
    pub issued_by: Option<String>,
    /// Es una guía de despacho: no se cobra, la cobra su factura.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub guide: bool,
    /// Factura que cobra esta guía (o esta venta). Con ella, no se cobra aparte.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub billed_by: Option<String>,
    /// Folios de las notas de crédito que la anulan o rebajan («27», «27, 31»).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credit_notes: Option<String>,
    /// Venta Full de Mercado Libre: la boleta o factura la emite Mercado Libre.
    pub ml_full: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Payment {
    pub number: String,
    pub date: String,
    pub amount_minor: i64,
    pub method: String,
    /// Cuenta de dinero donde quedó (cobros de venta).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_uid: Option<String>,
    /// Quedó conciliado con un movimiento del banco: no se mueve ni se anula sin deshacerlo.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub reconciled: bool,
    /// Venía de otra venta (anulada o rebajada): su número.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_sale: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocLink {
    pub number: String,
    pub kind: String,
    pub uid: Option<String>,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TimelineItem {
    pub at: String,
    pub text: String,
    /// Quién lo hizo, con su nombre de usuario de NÚCLEO.
    pub by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaleDetail {
    #[serde(flatten)]
    pub summary: SaleSummary,
    pub customer_uid: Option<String>,
    pub lines: Vec<Line>,
    pub totals: Totals,
    pub cost_minor: i64,
    pub payment_method: Option<String>,
    pub notes: Option<String>,
    pub quote_uid: Option<String>,
    pub quote_number: Option<String>,
    pub payments: Vec<Payment>,
    /// Cobros que tuvo y que ya no la pagan: anulados, por devolver, a favor o pasados a otra venta.
    pub former_payments: Vec<crate::customer_balance::FormerPayment>,
    pub external_ref: Option<ExternalRefRow>,
    pub void_reason: Option<String>,
    pub chain: Vec<DocLink>,
    pub timeline: Vec<TimelineItem>,
    /// Condiciones guardadas en el documento (forma de pago, referencias, receptor).
    pub terms: Option<crate::sale_terms::SaleTerms>,
    /// Productos que faltan despachar (ventas de productos con reservas).
    pub dispatch: Vec<crate::dispatch_ops::PendingDispatch>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SaleInput {
    pub doc_type: String,
    pub customer_uid: Option<String>,
    pub issue_date: String,
    pub lines: Vec<LineInput>,
    pub notes: Option<String>,
    /// Forma de pago, referencias (OC, HES…) y datos del receptor.
    #[serde(default)]
    pub terms: Option<crate::sale_terms::SaleTerms>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct EffectInput {
    /// "contado" o "credito".
    pub mode: String,
    pub method: String,
    pub due_date: Option<String>,
    /// Cuenta donde entra el dinero (si no se indica, se sugiere según el medio de pago).
    #[serde(default)]
    pub account_uid: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ExternalRefInput {
    pub doc_kind: Option<String>,
    pub external_number: Option<String>,
    pub issue_date: Option<String>,
    pub observation: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct SaleFilter {
    pub query: Option<String>,
    pub view: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CustomerDetail {
    #[serde(flatten)]
    pub customer: CustomerRow,
    pub sales_count: i64,
    pub revenue_minor: i64,
    pub receivable_minor: i64,
    pub last_sale_date: Option<String>,
    pub avg_days_between: Option<i64>,
    pub recent: Vec<SaleSummary>,
}

/* ───────────────────────────── Funciones puras ───────────────────────────── */

/// Medios de pago: etiqueta de la interfaz ↔ código guardado.
pub fn method_code(label: &str) -> &'static str {
    let l = label.trim().to_lowercase();
    if l.starts_with("efectivo") {
        "efectivo"
    } else if l.starts_with("transferencia") {
        "transferencia"
    } else if l.contains("débito") || l.contains("debito") {
        "debito"
    } else if l.contains("crédito") || l.contains("credito") {
        "credito"
    } else if l.starts_with("cheque") {
        "cheque"
    } else {
        "otro"
    }
}

pub fn method_label(code: &str) -> &'static str {
    match code {
        "efectivo" => "Efectivo",
        "transferencia" => "Transferencia",
        "debito" => "Tarjeta de débito",
        "credito" => "Tarjeta de crédito",
        "cheque" => "Cheque",
        _ => "Otro",
    }
}

/// Calcula líneas y totales con la misma regla que la vista previa de la interfaz: redondeo
/// comercial e impuesto sobre el neto del documento. Sin tasa (`None`) todo queda exento.
pub fn compute(
    lines: &[(i64, i64, i64, bool)],
    tax_ppm: Option<i64>,
) -> AppResult<(Vec<(i64, i64)>, Totals)> {
    let tax = TaxParams {
        rate: tax_ppm.map(|p| Decimal::new(p, 6)).unwrap_or(Decimal::ZERO),
        rounding: RoundingMode::HalfAwayFromZero,
        scope: TaxRoundingScope::PerDocument,
    };
    let inputs: Vec<pricing::LineInput> = lines
        .iter()
        .map(|&(qty, price, ppm, taxable)| pricing::LineInput {
            quantity: Decimal::new(qty, 3),
            unit_price_minor: price,
            discount_pct: Decimal::new(ppm, 4),
            discount_minor: 0,
            taxable: taxable && tax_ppm.is_some(),
        })
        .collect();
    let per_line = inputs
        .iter()
        .map(|l| pricing::line_totals(l, &tax).map(|t| (t.net_minor, t.discount_minor)))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| AppError::Validation(e.to_string()))?;
    let d =
        pricing::document_totals(&inputs, &tax).map_err(|e| AppError::Validation(e.to_string()))?;
    Ok((
        per_line,
        Totals {
            net_minor: d.net_taxable_minor,
            exempt_minor: d.exempt_minor,
            discount_minor: d.discount_minor,
            tax_minor: d.tax_minor,
            total_minor: d.total_minor,
        },
    ))
}

/// Ajusta líneas y totales al total con IVA que se cobró (`agreed`). El precio neto por unidad se
/// guarda en pesos enteros: en 10 unidades de $35.900 el redondeo de cada una deja la venta en
/// $358.999. Aquí el neto se despeja del total cobrado y la diferencia, de unos pesos, queda en la
/// línea mayor. Si ningún neto entero da ese total con su IVA (pasa en uno de cada seis), el peso
/// que falta queda en el IVA: es como suma una boleta, que lleva los precios con IVA incluido.
///
/// Solo corrige redondeo: si la diferencia es mayor de lo que el redondeo explica, no toca nada.
pub fn agree_total(lines: &mut [NewLine], t: &mut Totals, agreed: i64, tax_ppm: Option<i64>) {
    let Some(rate) = tax_ppm.filter(|r| *r > 0) else {
        return;
    };
    let units: i64 = lines.iter().map(|l| l.qty_milli / 1000 + 1).sum();
    let gross = agreed - t.exempt_minor;
    if agreed == t.total_minor
        || t.net_minor <= 0
        || gross <= 0
        || (agreed - t.total_minor).abs() > units + 1
    {
        return;
    }
    let (g, d) = (gross as i128 * 1_000_000, 1_000_000 + rate as i128);
    let net = ((2 * g + d) / (2 * d)) as i64;
    let Some(big) = lines
        .iter_mut()
        .filter(|l| l.taxable)
        .max_by_key(|l| l.net_minor)
    else {
        return;
    };
    big.net_minor += net - t.net_minor;
    t.net_minor = net;
    t.tax_minor = gross - net;
    t.total_minor = agreed;
}

/// Costo de una línea: costo unitario (diezmilésimas) × cantidad (milésimas), redondeado.
pub fn line_cost_minor(unit_cost_e4: i64, qty_milli: i64) -> i64 {
    let v = Decimal::from(unit_cost_e4) * Decimal::from(qty_milli) / Decimal::from(10_000_000);
    v.round_dp_with_strategy(0, rust_decimal::RoundingStrategy::MidpointAwayFromZero)
        .to_i64()
        .unwrap_or(i64::MAX)
}

pub(crate) fn parse_date(label: &str, s: &str) -> AppResult<String> {
    let fmt = time::macros::format_description!("[year]-[month]-[day]");
    time::Date::parse(s.trim(), &fmt)
        .map(|_| s.trim().to_string())
        .map_err(|_| AppError::Validation(format!("{label} no es una fecha válida")))
}

pub(crate) fn opt_text(v: &Option<String>, max: usize, label: &str) -> AppResult<Option<String>> {
    match v.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) if s.chars().count() > max => Err(AppError::Validation(format!(
            "{label} admite hasta {max} caracteres"
        ))),
        Some(s) => Ok(Some(s.to_string())),
    }
}

pub(crate) fn local_today(conn: &Connection) -> AppResult<String> {
    Ok(conn.query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))?)
}

fn commercial(s: &str) -> CommercialState {
    match s {
        "cotizada" => CommercialState::Cotizada,
        "aceptada" => CommercialState::Aceptada,
        "efectuada" => CommercialState::Efectuada,
        "cerrada" => CommercialState::Cerrada,
        "anulada" => CommercialState::Anulada,
        _ => CommercialState::Borrador,
    }
}

pub(crate) fn payment_str(p: PaymentState) -> &'static str {
    match p {
        PaymentState::SinPago => "sin_pago",
        PaymentState::Abonada => "abonada",
        PaymentState::Pagada => "pagada",
    }
}

fn documentation(s: &str) -> DocumentationState {
    match s {
        "pendiente" => DocumentationState::Pendiente,
        "documentada" => DocumentationState::Documentada,
        _ => DocumentationState::NoAplica,
    }
}

fn payment_of(s: &str) -> PaymentState {
    match s {
        "abonada" => PaymentState::Abonada,
        "pagada" => PaymentState::Pagada,
        _ => PaymentState::SinPago,
    }
}

fn is_draft(state: &str) -> bool {
    matches!(state, "borrador" | "cotizada" | "aceptada")
}

fn doc_label(doc_type: &str) -> &'static str {
    match doc_type {
        "FV" => "Factura interna",
        _ => "Venta",
    }
}

/* ───────────────────────────── Casos de uso ───────────────────────────── */

struct Prepared {
    lines: Vec<NewLine>,
    totals: Totals,
}

impl CompanySession {
    pub(crate) fn user_id(&self) -> Option<i64> {
        self.acting().map(|a| a.user_id)
    }

    /// Tasa de impuesto aplicable (ppm) o `None` si el negocio no calcula impuesto.
    pub(crate) fn tax_ppm(&self) -> AppResult<Option<i64>> {
        let b = self.business()?;
        Ok(if b.tax_enabled { b.tax_rate_ppm } else { None })
    }

    fn customer_id(&self, uid: &Option<String>) -> AppResult<Option<i64>> {
        match uid.as_deref().filter(|u| !u.is_empty()) {
            None => Ok(None),
            Some(u) => Ok(Some(
                customers::by_uid(self.db.conn(), u)?
                    .ok_or_else(|| AppError::NotFound("el cliente".into()))?
                    .id,
            )),
        }
    }

    /// Totales que tendrían estas líneas (valida productos, cantidades y precios).
    pub(crate) fn lines_totals(&self, input: &[LineInput]) -> AppResult<Totals> {
        Ok(self.prepare_lines(input)?.totals)
    }

    fn prepare_lines(&self, input: &[LineInput]) -> AppResult<Prepared> {
        if input.is_empty() {
            return Err(AppError::Validation(
                "agrega al menos un producto o servicio".into(),
            ));
        }
        if input.len() > MAX_LINES {
            return Err(AppError::Validation(format!(
                "un documento admite hasta {MAX_LINES} líneas"
            )));
        }
        let mut lines = Vec::with_capacity(input.len());
        let mut raw = Vec::with_capacity(input.len());
        for (i, l) in input.iter().enumerate() {
            let n = i + 1;
            let desc = l.description.trim();
            if desc.is_empty() || desc.chars().count() > 300 {
                return Err(AppError::Validation(format!(
                    "revisa la línea {n}: la descripción es obligatoria (hasta 300 caracteres)"
                )));
            }
            let detail = l.detail.as_deref().map(str::trim).filter(|d| !d.is_empty());
            if detail.is_some_and(|d| d.chars().count() > MAX_DETAIL) {
                return Err(AppError::Validation(format!(
                    "revisa la línea {n}: la descripción extendida admite hasta {MAX_DETAIL} caracteres"
                )));
            }
            if l.qty_milli <= 0 || l.qty_milli > MAX_QTY_MILLI {
                return Err(AppError::Validation(format!(
                    "revisa la línea {n}: la cantidad debe ser mayor que cero"
                )));
            }
            if l.unit_price_minor < 0 || l.unit_price_minor > MAX_PRICE_MINOR {
                return Err(AppError::Validation(format!(
                    "revisa la línea {n}: el precio no es válido"
                )));
            }
            if !(0..=1_000_000).contains(&l.discount_ppm) {
                return Err(AppError::Validation(format!(
                    "revisa la línea {n}: el descuento debe estar entre 0 % y 100 %"
                )));
            }
            let product =
                match l.product_uid.as_deref().filter(|u| !u.is_empty()) {
                    Some(u) => Some(products::by_uid(self.db.conn(), u)?.ok_or_else(|| {
                        AppError::NotFound(format!("el producto de la línea {n}"))
                    })?),
                    // Una línea escrita a mano que nombra exactamente un producto del catálogo es
                    // ese producto: descuenta stock y fija costo (D-COSTO-01).
                    None => match crate::cost_ops::product_named(self.db.conn(), desc)? {
                        Some(id) => products::by_id(self.db.conn(), id)?,
                        None => None,
                    },
                };
            raw.push((l.qty_milli, l.unit_price_minor, l.discount_ppm, l.taxable));
            lines.push(NewLine {
                product_id: product.as_ref().map(|p| p.id),
                description: desc.to_string(),
                detail: detail.map(String::from),
                qty_milli: l.qty_milli,
                list_price_minor: product
                    .as_ref()
                    .map(|p| p.price_minor)
                    .unwrap_or(l.unit_price_minor),
                unit_price_minor: l.unit_price_minor,
                discount_ppm: l.discount_ppm,
                discount_minor: 0,
                taxable: l.taxable,
                net_minor: 0,
            });
        }
        let (per_line, totals) = compute(&raw, self.tax_ppm()?)?;
        for (l, (net, disc)) in lines.iter_mut().zip(per_line) {
            l.net_minor = net;
            l.discount_minor = disc;
        }
        Ok(Prepared { lines, totals })
    }

    fn to_lines(&self, rows: Vec<LineRow>) -> Vec<Line> {
        let costs = self.can("costos.ver");
        rows.into_iter()
            .map(|r| Line {
                line_no: r.line_no,
                product_uid: r.product_uid,
                description: r.description,
                qty_milli: r.qty_milli,
                unit_price_minor: r.unit_price_minor,
                discount_ppm: r.discount_ppm,
                taxable: r.taxable,
                net_minor: r.net_minor,
                discount_minor: r.discount_minor,
                unit_cost_e4: if costs { r.unit_cost_e4 } else { None },
                detail: r.detail,
            })
            .collect()
    }

    /* ───────────── Productos ───────────── */

    /// Ids de las otras categorías (hasta 20, sin repetir).
    fn extra_category_ids(&self, uids: Option<&[String]>) -> AppResult<Option<Vec<i64>>> {
        let Some(uids) = uids else { return Ok(None) };
        if uids.len() > 20 {
            return Err(AppError::Validation(
                "un producto puede tener hasta 20 categorías".into(),
            ));
        }
        let mut ids = Vec::with_capacity(uids.len());
        for u in uids.iter().filter(|u| !u.is_empty()) {
            if let Some(id) = self.category_id(Some(u))?
                && !ids.contains(&id)
            {
                ids.push(id);
            }
        }
        Ok(Some(ids))
    }

    fn public_product(&self, mut p: ProductRow) -> ProductRow {
        if !self.can("costos.ver") {
            p.cost_e4 = 0;
        }
        p
    }

    pub fn search_products(&self, query: &str, limit: u32) -> AppResult<Vec<ProductRow>> {
        self.require("productos.ver")?;
        Ok(
            products::search(self.db.conn(), query, limit.clamp(1, 500))?
                .into_iter()
                .map(|p| self.public_product(p))
                .collect(),
        )
    }

    pub fn add_product(&mut self, input: &NewProduct) -> AppResult<ProductRow> {
        self.require("productos.editar")?;
        let name = input.name.trim();
        if name.is_empty() || name.chars().count() > 200 {
            return Err(AppError::Validation(
                "el nombre del producto es obligatorio (hasta 200 caracteres)".into(),
            ));
        }
        let kind = match input.kind.as_str() {
            "servicio" => "servicio",
            "producto" => "bien",
            _ => return Err(AppError::Validation("tipo de producto no válido".into())),
        };
        let sku = opt_text(&input.sku, 40, "el código")?;
        let unit = input
            .unit
            .as_deref()
            .map(|u| u.trim().to_uppercase())
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| {
                if kind == "servicio" {
                    "SV".into()
                } else {
                    "UN".into()
                }
            });
        if input.price_minor < 0 || input.price_minor > MAX_PRICE_MINOR {
            return Err(AppError::Validation("el precio no es válido".into()));
        }
        let cost = input.cost_minor.unwrap_or(0);
        if !(0..=MAX_PRICE_MINOR).contains(&cost) {
            return Err(AppError::Validation("el costo no es válido".into()));
        }
        let sheet = self.prepare_cost_sheet(input.cost_sheet.as_ref())?;
        let cost_e4 = sheet.as_ref().map(|(e4, _)| *e4).unwrap_or(cost * 10_000);
        let category_id = self.category_id(input.category_uid.as_deref())?;
        let extra_ids = self.extra_category_ids(input.extra_category_uids.as_deref())?;
        let policy = crate::dispatch_ops::check_policy(input.stock_policy.as_deref())?;
        let stock = input.initial_stock_milli.unwrap_or(0);
        if !(0..=MAX_QTY_MILLI).contains(&stock) || (stock > 0 && kind == "servicio") {
            return Err(AppError::Validation(
                "el stock inicial no es válido (los servicios no llevan stock)".into(),
            ));
        }
        let uid = uuid::Uuid::now_v7().to_string();
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let row = products::insert(
            &tx,
            &NewProductRow {
                uid: &uid,
                sku: sku.as_deref(),
                name,
                unit_code: &unit,
                kind,
                price_minor: input.price_minor,
                cost_e4,
                taxable: input.taxable.unwrap_or(true),
                category_id,
                cost_sheet_json: sheet.as_ref().map(|(_, j)| j.as_str()),
                created_at: &now,
            },
        )?;
        let row = match policy {
            Some(pol) if pol != "general" && kind != "servicio" => {
                products::set_stock_policy(&tx, row.id, pol)?;
                products::by_id(&tx, row.id)?
                    .ok_or_else(|| AppError::NotFound("el producto".into()))?
            }
            _ => row,
        };
        let row = match &extra_ids {
            Some(ids) if !ids.is_empty() => {
                products::set_extra_categories(&tx, row.id, ids)?;
                products::by_id(&tx, row.id)?
                    .ok_or_else(|| AppError::NotFound("el producto".into()))?
            }
            _ => row,
        };
        if stock > 0 {
            let wh = products::default_warehouse(&tx, &now)?;
            let today = local_today(&tx)?;
            products::insert_movement(
                &tx,
                &Movement {
                    product_id: row.id,
                    warehouse_id: wh,
                    date: &today,
                    kind: "inicial",
                    qty_milli: stock,
                    unit_cost_e4: cost_e4,
                    avg_cost_after_e4: cost_e4,
                    source_type: "AJU",
                    source_id: row.id,
                    source_line_id: None,
                    reason: Some("Stock inicial"),
                    created_by: user_id,
                    created_at: &now,
                },
            )?;
        }
        audit::append(
            &tx,
            &AuditEntry {
                user_name: &user,
                action: "producto.crear",
                entity: "producto",
                entity_id: Some(&uid),
                after_json: serde_json::to_string(&row).ok(),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        // Un producto nuevo con costo: lo vendido antes que lo nombraba lo toma (D-COSTO-01).
        if input.cost_minor.is_some_and(|c| c > 0) {
            let _ = self.complete_sale_costs();
        }
        let row = products::by_uid(self.db.conn(), &uid)?
            .ok_or_else(|| AppError::NotFound("el producto".into()))?;
        Ok(self.public_product(row))
    }

    pub fn update_product(&mut self, uid: &str, patch: &ProductPatch) -> AppResult<ProductRow> {
        self.require("productos.editar")?;
        let before = products::by_uid(self.db.conn(), uid)?
            .ok_or_else(|| AppError::NotFound("el producto".into()))?;
        let name = patch.name.trim();
        if name.is_empty() || name.chars().count() > 200 {
            return Err(AppError::Validation(
                "el nombre del producto es obligatorio (hasta 200 caracteres)".into(),
            ));
        }
        let sku = patch.sku.trim();
        if sku.is_empty() || sku.chars().count() > 40 {
            return Err(AppError::Validation(
                "el código es obligatorio (hasta 40 caracteres)".into(),
            ));
        }
        if !(0..=MAX_PRICE_MINOR).contains(&patch.price_minor) {
            return Err(AppError::Validation("el precio no es válido".into()));
        }
        if !(0..=MAX_QTY_MILLI).contains(&patch.min_milli) {
            return Err(AppError::Validation("el stock mínimo no es válido".into()));
        }
        let unit = patch.unit.trim().to_uppercase();
        let category_id = self.category_id(patch.category_uid.as_deref())?;
        let extra_ids = self.extra_category_ids(patch.extra_category_uids.as_deref())?;
        let policy = crate::dispatch_ops::check_policy(patch.stock_policy.as_deref())?;
        let sheet = self.prepare_cost_sheet(patch.cost_sheet.as_ref())?;
        if let Some(c) = patch.cost_minor
            && !(0..=MAX_PRICE_MINOR).contains(&c)
        {
            return Err(AppError::Validation("el costo no es válido".into()));
        }
        let can_cost = self.can("costos.ver");
        let now = now_utc();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        if can_cost {
            match (&sheet, patch.cost_minor) {
                (Some((e4, json)), _) if !before.has_movements => {
                    products::set_cost(&tx, before.id, *e4, Some(json), &now)?
                }
                (Some((_, json)), _) => products::set_cost_sheet(&tx, before.id, Some(json))?,
                // Un producto que ya se movió sin haber tenido nunca costo: se completa (D-COSTO-01).
                (None, Some(c)) if before.has_movements && before.cost_e4 == 0 && c > 0 => {
                    products::set_missing_cost(&tx, before.id, c * 10_000, &now)?;
                }
                (None, Some(c)) if c * 10_000 != before.cost_e4 => {
                    products::set_cost(&tx, before.id, c * 10_000, None, &now)?
                }
                (None, _) if patch.cost_sheet.is_some() => {
                    products::set_cost_sheet(&tx, before.id, None)?
                }
                _ => {}
            }
        }
        products::update(
            &tx,
            before.id,
            &products::ProductUpdate {
                name,
                sku,
                unit_code: &unit,
                price_minor: patch.price_minor,
                taxable: patch.taxable,
                min_stock_milli: (patch.min_milli > 0).then_some(patch.min_milli),
                category_id,
                updated_at: &now,
            },
        )?;
        if let Some(pol) = policy
            && before.kind != "servicio"
        {
            products::set_stock_policy(&tx, before.id, pol)?;
        }
        match &extra_ids {
            Some(ids) => products::set_extra_categories(&tx, before.id, ids)?,
            None => products::drop_main_from_extra(&tx, before.id)?,
        }
        let after = products::by_id(&tx, before.id)?
            .ok_or_else(|| AppError::NotFound("el producto".into()))?;
        audit::append(
            &tx,
            &AuditEntry {
                user_name: &user,
                action: "producto.editar",
                entity: "producto",
                entity_id: Some(uid),
                before_json: serde_json::to_string(&before).ok(),
                after_json: serde_json::to_string(&after).ok(),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        // Con un costo nuevo, lo vendido de este producto que había quedado sin costo lo toma
        // (D-COSTO-01). Una falla aquí no deshace el cambio del producto.
        if patch.cost_minor.is_some() {
            let _ = self.complete_sale_costs();
        }
        Ok(self.public_product(after))
    }

    /* ───────────── Clientes ───────────── */

    pub fn update_customer(
        &mut self,
        uid: &str,
        input: &crate::NewCustomer,
    ) -> AppResult<CustomerRow> {
        self.require("clientes.editar")?;
        let before = customers::by_uid(self.db.conn(), uid)?
            .ok_or_else(|| AppError::NotFound("el cliente".into()))?;
        let (name, rut, email, phone) = crate::company::validate_customer(input)?;
        let mut profile = crate::company::validate_profile(&input.profile)?;
        // Quien edita la ficha sin mandar la casilla no la borra (vacía sí: la quita).
        if input.profile.dte_email.is_none() {
            profile.dte_email = before.profile.dte_email.clone();
        }
        self.reject_own_email(email.as_deref(), before.email.as_deref())?;
        self.reject_own_email(
            profile.invoice_email.as_deref(),
            before.profile.invoice_email.as_deref(),
        )?;
        self.reject_own_email(
            profile.dte_email.as_deref(),
            before.profile.dte_email.as_deref(),
        )?;
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        customers::update(
            &tx,
            before.id,
            &name,
            rut.as_deref(),
            email.as_deref(),
            phone.as_deref(),
        )?;
        customers::set_profile(&tx, before.id, &profile)?;
        let after =
            customers::by_uid(&tx, uid)?.ok_or_else(|| AppError::NotFound("el cliente".into()))?;
        audit::append(
            &tx,
            &AuditEntry {
                user_name: &user,
                action: "cliente.editar",
                entity: "cliente",
                entity_id: Some(uid),
                before_json: serde_json::to_string(&before).ok(),
                after_json: serde_json::to_string(&after).ok(),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        Ok(after)
    }

    pub fn customer_detail(&self, uid: &str) -> AppResult<CustomerDetail> {
        self.require("clientes.ver")?;
        let c = customers::by_uid(self.db.conn(), uid)?
            .ok_or_else(|| AppError::NotFound("el cliente".into()))?;
        let (stats, recent) = if self.can("ventas.ver") {
            (
                db::customer_stats(self.db.conn(), c.id)?,
                db::customer_recent_sales(self.db.conn(), c.id, 8)?
                    .into_iter()
                    .map(|s| sale_summary(&s))
                    .collect(),
            )
        } else {
            (Default::default(), Vec::new())
        };
        let avg = nucleo_domain::customers::average_interval_days(&stats.purchase_days)
            .and_then(|d| d.round().to_i64());
        Ok(CustomerDetail {
            customer: c,
            sales_count: stats.sales_count,
            revenue_minor: stats.revenue_minor,
            receivable_minor: stats.receivable_minor,
            last_sale_date: stats.last_sale_date,
            avg_days_between: avg,
            recent,
        })
    }

    /* ───────────── Cotizaciones ───────────── */

    fn quote_row(&self, uid: &str) -> AppResult<QuoteRow> {
        db::quote_by_uid(self.db.conn(), uid)?
            .ok_or_else(|| AppError::NotFound("esa cotización".into()))
    }

    fn quote_summary(&self, q: &QuoteRow, today: &str) -> QuoteSummary {
        let expired = matches!(q.status.as_str(), "borrador" | "enviada")
            && q.valid_until.as_deref().is_some_and(|v| v < today);
        QuoteSummary {
            uid: q.uid.clone(),
            number: q.number.clone(),
            customer_name: q.customer_name.clone(),
            issue_date: q.issue_date.clone(),
            valid_until: q.valid_until.clone(),
            status: if expired {
                "vencida".into()
            } else {
                q.status.clone()
            },
            total_minor: q.totals.total_minor,
        }
    }

    fn quote_detail(&self, q: QuoteRow) -> AppResult<QuoteDetail> {
        let today = local_today(self.db.conn())?;
        let lines = self.to_lines(db::quote_lines(self.db.conn(), q.id)?);
        let sale = db::sale_of_quote(self.db.conn(), q.id)?;
        Ok(QuoteDetail {
            summary: self.quote_summary(&q, &today),
            customer_uid: q.customer_uid.clone(),
            lines,
            totals: q.totals,
            notes: q.notes.clone(),
            sale_uid: sale.as_ref().map(|s| s.0.clone()),
            sale_number: sale.map(|s| s.1),
        })
    }

    pub fn list_quotes(&self, query: &str) -> AppResult<Vec<QuoteSummary>> {
        self.require("ventas.ver")?;
        let today = local_today(self.db.conn())?;
        Ok(db::list_quotes(self.db.conn(), query, 1000)?
            .iter()
            .map(|q| self.quote_summary(q, &today))
            .collect())
    }

    pub fn quote(&self, uid: &str) -> AppResult<QuoteDetail> {
        self.require("ventas.ver")?;
        let q = self.quote_row(uid)?;
        self.quote_detail(q)
    }

    pub fn save_quote(&mut self, input: &QuoteInput, uid: Option<&str>) -> AppResult<QuoteDetail> {
        self.require("ventas.crear")?;
        let customer_id = self.customer_id(&input.customer_uid)?;
        let prospect = opt_text(&input.prospect_name, 200, "el nombre del interesado")?;
        if customer_id.is_none() && prospect.is_none() {
            return Err(AppError::Validation(
                "elige un cliente o escribe el nombre del interesado".into(),
            ));
        }
        let issue = parse_date("la fecha", &input.issue_date)?;
        let valid = match input.valid_until.as_deref().filter(|v| !v.is_empty()) {
            Some(v) => Some(parse_date("la validez", v)?),
            None => None,
        };
        if valid.as_deref().is_some_and(|v| v < issue.as_str()) {
            return Err(AppError::Validation(
                "la validez no puede ser anterior a la fecha de la cotización".into(),
            ));
        }
        let notes = opt_text(&input.notes, 2000, "las notas")?;
        let p = self.prepare_lines(&input.lines)?;
        let existing = match uid {
            Some(u) => {
                let q = self.quote_row(u)?;
                if matches!(q.status.as_str(), "convertida" | "anulada") {
                    return Err(AppError::Validation(
                        "esta cotización ya no se puede modificar".into(),
                    ));
                }
                Some(q)
            }
            None => None,
        };
        let w = QuoteWrite {
            customer_id,
            prospect_name: if customer_id.is_some() {
                None
            } else {
                prospect.as_deref()
            },
            issue_date: &issue,
            valid_until: valid.as_deref(),
            totals: p.totals,
            notes: notes.as_deref(),
        };
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let (id, quid) = match &existing {
            Some(q) => {
                db::update_quote(&tx, q.id, &w, &now)?;
                (q.id, q.uid.clone())
            }
            None => {
                let quid = uuid::Uuid::now_v7().to_string();
                crate::quote_doc_ops::follow_folder_numbering(&tx, &user)?;
                let number = dbcore::take_number(&tx, "COT")?;
                (
                    db::insert_quote(&tx, &quid, &number, &w, user_id, &now)?,
                    quid,
                )
            }
        };
        db::replace_quote_items(&tx, id, &p.lines)?;
        let number: String =
            tx.query_row("SELECT number FROM quotes WHERE id = ?1", [id], |r| {
                r.get(0)
            })?;
        let (action, text) = match existing {
            Some(_) => ("cotizacion.editar", "Cotización modificada".to_string()),
            None => ("cotizacion.crear", format!("Cotización {number} creada")),
        };
        log(&tx, &user, action, "cotizacion", &quid, &text, None)?;
        tx.commit()?;
        self.quote(&quid)
    }

    pub fn set_quote_status(&mut self, uid: &str, status: &str) -> AppResult<QuoteDetail> {
        self.require("ventas.crear")?;
        if !matches!(status, "enviada" | "aceptada" | "rechazada" | "anulada") {
            return Err(AppError::Validation(
                "estado de cotización no válido".into(),
            ));
        }
        let q = self.quote_row(uid)?;
        if matches!(q.status.as_str(), "convertida" | "anulada") {
            return Err(AppError::Validation(
                "esta cotización ya no cambia de estado".into(),
            ));
        }
        let now = now_utc();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        db::set_quote_status(&tx, q.id, status, &now)?;
        log(
            &tx,
            &user,
            "cotizacion.estado",
            "cotizacion",
            &q.uid,
            &format!("Marcada como {status}"),
            None,
        )?;
        tx.commit()?;
        self.quote(uid)
    }

    /// Convierte la cotización en venta (aceptada) sin volver a digitar.
    pub fn convert_quote(&mut self, uid: &str) -> AppResult<SaleDetail> {
        self.require("ventas.crear")?;
        let q = self.quote_row(uid)?;
        match q.status.as_str() {
            "convertida" => {
                return Err(AppError::Validation(
                    "esta cotización ya se convirtió en venta".into(),
                ));
            }
            "anulada" | "rechazada" => {
                return Err(AppError::Validation(
                    "una cotización anulada o rechazada no se puede convertir".into(),
                ));
            }
            _ => {}
        }
        let input: Vec<LineInput> = db::quote_lines(self.db.conn(), q.id)?
            .into_iter()
            .map(|l| LineInput {
                product_uid: l.product_uid,
                description: l.description,
                qty_milli: l.qty_milli,
                unit_price_minor: l.unit_price_minor,
                discount_ppm: l.discount_ppm,
                taxable: l.taxable,
                detail: l.detail,
            })
            .collect();
        let p = self.prepare_lines(&input)?;
        let today = local_today(self.db.conn())?;
        let notes = match (&q.customer_id, &q.prospect_name) {
            (None, Some(name)) => Some(format!("Cliente: {name}")),
            _ => q.notes.clone(),
        };
        let now = now_utc();
        let user_id = self.user_id();
        let suid = uuid::Uuid::now_v7().to_string();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let number = dbcore::take_number(&tx, "VEN")?;
        let sid = db::insert_sale(
            &tx,
            &suid,
            "VEN",
            &number,
            "aceptada",
            &SaleWrite {
                customer_id: q.customer_id,
                issue_date: &today,
                totals: p.totals,
                notes: notes.as_deref(),
            },
            user_id,
            &now,
        )?;
        db::replace_sale_items(&tx, sid, &p.lines)?;
        db::insert_link(&tx, ("COT", q.id), ("VEN", sid), "convertido", &now)?;
        db::set_quote_status(&tx, q.id, "convertida", &now)?;
        log(
            &tx,
            &user,
            "cotizacion.convertir",
            "cotizacion",
            &q.uid,
            &format!("Convertida en {number}"),
            None,
        )?;
        log(
            &tx,
            &user,
            "venta.crear",
            "venta",
            &suid,
            &format!("Creada desde {} sin volver a digitar", q.number),
            None,
        )?;
        tx.commit()?;
        self.sale(&suid)
    }

    /* ───────────── Ventas ───────────── */

    pub(crate) fn sale_row(&self, uid: &str) -> AppResult<SaleRow> {
        db::sale_by_uid(self.db.conn(), uid)?.ok_or_else(|| AppError::NotFound("esa venta".into()))
    }

    pub fn list_sales(&self, filter: &SaleFilter) -> AppResult<Vec<SaleSummary>> {
        self.require("ventas.ver")?;
        let view = match filter.view.as_deref() {
            Some("por_cobrar") => SaleView::PorCobrar,
            Some("pendientes_doc") => SaleView::PendientesDoc,
            Some("borradores") => SaleView::Borradores,
            Some("anuladas") => SaleView::Anuladas,
            _ => SaleView::Todas,
        };
        Ok(db::list_sales(
            self.db.conn(),
            filter.query.as_deref().unwrap_or(""),
            view,
            2000,
        )?
        .iter()
        .map(sale_summary)
        .collect())
    }

    /// La venta que alguien nombra: por su identificador, su número (FV-000051), el folio de su
    /// factura o boleta («603», «factura 603», «boleta 12»), el de su nota de crédito («NC 27») o su
    /// orden de compra («OC 2274-304»).
    /// También las anuladas y las de cualquier fecha. `None` si no hay una con esa referencia.
    pub fn find_sale(&self, reference: &str) -> AppResult<Option<SaleDetail>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let q = reference.trim();
        if q.is_empty() {
            return Ok(None);
        }
        let exact: Option<String> = conn
            .query_row(
                "SELECT uid FROM sales WHERE uid = ?1 OR upper(number) = upper(?1) ORDER BY uid = ?1 DESC LIMIT 1",
                [q],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(u) = exact {
            return self.sale(&u).map(Some);
        }
        // Por su orden de compra, escrita como sea («OC 2274-304», «orden de compra 2274/304»).
        if crate::orders_watch::has_oc_marker(q) {
            return match self.sales_with_oc(q, true)?.first() {
                Some(id) => {
                    let uid: String =
                        conn.query_row("SELECT uid FROM sales WHERE id = ?1", [id], |r| r.get(0))?;
                    self.sale(&uid).map(Some)
                }
                None => Ok(None),
            };
        }
        let low = q.to_lowercase();
        let digits: String = low.chars().filter(char::is_ascii_digit).collect();
        let words: String = low
            .chars()
            .map(|c| if c.is_alphabetic() { c } else { ' ' })
            .collect();
        let words: Vec<&str> = words
            .split_whitespace()
            .filter(|w| {
                !matches!(
                    *w,
                    "n" | "nº"
                        | "no"
                        | "nro"
                        | "folio"
                        | "numero"
                        | "número"
                        | "de"
                        | "la"
                        | "electrónica"
                        | "electronica"
                        | "exenta"
                )
            })
            .collect();
        let Ok(folio) = digits.parse::<i64>() else {
            return Ok(None);
        };
        let row = match words.as_slice() {
            [] | ["factura"] | ["fe"] | ["fac"] => {
                crate::credit_note_ops::sale_of_document(conn, Some(33), folio)?
            }
            ["boleta"] | ["be"] | ["bol"] => {
                crate::credit_note_ops::sale_of_document(conn, Some(39), folio)?
            }
            ["nc"] | ["nota", "crédito"] | ["nota", "credito"] => conn
                .query_row(
                    "SELECT sale_id FROM credit_notes WHERE folio = ?1",
                    [folio],
                    |r| r.get::<_, i64>(0),
                )
                .optional()?
                .map(|id| db::sale_by_id(conn, id))
                .transpose()?
                .flatten(),
            _ => None,
        };
        match row {
            Some(s) => self.sale(&s.uid).map(Some),
            None => Ok(None),
        }
    }

    pub fn sale(&self, uid: &str) -> AppResult<SaleDetail> {
        self.require("ventas.ver")?;
        let s = self.sale_row(uid)?;
        let conn = self.db.conn();
        let lines = self.to_lines(db::sale_lines(conn, s.id)?);
        let quote = db::quote_of_sale(conn, s.id)?;
        let payments: Vec<Payment> = db::sale_payments(conn, s.id)?
            .into_iter()
            .filter(|p| p.status == "vigente")
            .map(|p| {
                Ok(Payment {
                    from_sale: crate::customer_balance::came_from(conn, p.id, s.id)?,
                    number: p.number,
                    date: p.date,
                    amount_minor: p.amount_minor,
                    method: method_label(&p.method).into(),
                    account: Some(p.account),
                    account_uid: Some(p.account_uid),
                    reconciled: p.reconciled,
                })
            })
            .collect::<AppResult<_>>()?;
        let ext = db::external_ref(conn, s.id)?;
        let mut chain = Vec::new();
        if let Some((quid, qnum)) = &quote {
            chain.push(DocLink {
                number: qnum.clone(),
                kind: "COT".into(),
                uid: Some(quid.clone()),
                label: "Cotización".into(),
            });
        }
        chain.push(DocLink {
            number: s.number.clone(),
            kind: s.doc_type.clone(),
            uid: Some(s.uid.clone()),
            label: doc_label(&s.doc_type).into(),
        });
        for p in &payments {
            chain.push(DocLink {
                number: p.number.clone(),
                kind: "PAG".into(),
                uid: None,
                label: format!("Pago · {}", p.method),
            });
        }
        if let Some(r) = &ext {
            let mut parts = Vec::new();
            if let Some(k) = &r.doc_kind {
                parts.push(k.clone());
            }
            if let Some(n) = &r.external_number {
                parts.push(format!("Nº {n}"));
            }
            chain.push(DocLink {
                number: if parts.is_empty() {
                    "Documentada".into()
                } else {
                    parts.join(" ")
                },
                kind: "REF".into(),
                uid: None,
                label: "Referencia externa".into(),
            });
        }
        let mut stmt = conn.prepare(&format!(
            "SELECT a.ts_utc, json_extract(a.after_json, '$.texto'), {AUDIT_WHO} {AUDIT_FROM}
             WHERE a.entity = 'venta' AND a.entity_id = ?1 ORDER BY a.id"
        ))?;
        let timeline = stmt
            .query_map([&s.uid], |r| {
                let at: String = r.get(0)?;
                let text: Option<String> = r.get(1)?;
                Ok(TimelineItem {
                    at,
                    text: text.unwrap_or_else(|| "Modificada".into()),
                    by: r.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let costs = self.can("costos.ver");
        Ok(SaleDetail {
            summary: sale_summary(&s),
            customer_uid: s.customer_uid.clone(),
            lines,
            totals: s.totals,
            cost_minor: if costs { s.cost_minor } else { 0 },
            payment_method: s.payment_method.clone(),
            notes: s.notes.clone(),
            quote_uid: quote.as_ref().map(|q| q.0.clone()),
            quote_number: quote.map(|q| q.1),
            payments,
            former_payments: crate::customer_balance::former_payments(conn, s.id)?,
            external_ref: ext,
            void_reason: s.void_reason.clone(),
            chain,
            timeline,
            terms: db::sale_terms(conn, s.id)?.and_then(|j| serde_json::from_str(&j).ok()),
            dispatch: self.sale_dispatch(s.id)?,
        })
    }

    pub fn save_sale(&mut self, input: &SaleInput, uid: Option<&str>) -> AppResult<SaleDetail> {
        self.require("ventas.crear")?;
        if !matches!(input.doc_type.as_str(), "VEN" | "FV") {
            return Err(AppError::Validation(
                "tipo de documento de venta no válido".into(),
            ));
        }
        let customer_id = self.customer_id(&input.customer_uid)?;
        let issue = parse_date("la fecha", &input.issue_date)?;
        let notes = opt_text(&input.notes, 2000, "las notas")?;
        let terms = match &input.terms {
            Some(t) => Some(t.validated(&issue)?).filter(|t| !t.is_empty()),
            None => None,
        };
        let terms_json = match &terms {
            Some(t) => {
                Some(serde_json::to_string(t).map_err(|e| AppError::Validation(e.to_string()))?)
            }
            None => None,
        };
        let mut p = self.prepare_lines(&input.lines)?;
        if let Some(agreed) = terms.as_ref().and_then(|t| t.agreed_total) {
            let rate = self.tax_ppm()?;
            agree_total(&mut p.lines, &mut p.totals, agreed, rate);
        }
        let existing = match uid {
            Some(u) => {
                let s = self.sale_row(u)?;
                if !is_draft(&s.commercial_state) {
                    return Err(AppError::Validation(
                        "una venta efectuada no se modifica: anúlala con motivo y crea una nueva"
                            .into(),
                    ));
                }
                Some(s)
            }
            None => None,
        };
        let w = SaleWrite {
            customer_id,
            issue_date: &issue,
            totals: p.totals,
            notes: notes.as_deref(),
        };
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let (id, suid) = match &existing {
            Some(s) => {
                db::update_sale_draft(&tx, s.id, &w, &now)?;
                (s.id, s.uid.clone())
            }
            None => {
                let suid = uuid::Uuid::now_v7().to_string();
                let number = dbcore::take_number(&tx, &input.doc_type)?;
                (
                    db::insert_sale(
                        &tx,
                        &suid,
                        &input.doc_type,
                        &number,
                        "borrador",
                        &w,
                        user_id,
                        &now,
                    )?,
                    suid,
                )
            }
        };
        db::replace_sale_items(&tx, id, &p.lines)?;
        db::set_sale_terms(&tx, id, terms_json.as_deref())?;
        // El cliente que compra con orden de compra queda recordado: la próxima vez se le pide.
        if let (Some(cid), Some(t)) = (customer_id, &terms)
            && t.references.iter().any(|r| r.kind == "801")
        {
            tx.execute(
                "UPDATE customers SET requires_po = 1 WHERE id = ?1 AND requires_po = 0",
                [cid],
            )?;
        }
        let (action, text) = match existing {
            Some(_) => ("venta.editar", "Borrador modificado"),
            None => ("venta.crear", "Creada como borrador"),
        };
        log(&tx, &user, action, "venta", &suid, text, None)?;
        tx.commit()?;
        self.sale(&suid)
    }

    /// Efectúa la venta: descuenta stock al costo promedio, fija costo y margen, crea la cuenta
    /// por cobrar y, si es al contado, registra el pago. Todo en una transacción.
    pub fn effect_sale(&mut self, uid: &str, input: &EffectInput) -> AppResult<SaleDetail> {
        self.require("ventas.efectuar")?;
        let s = self.sale_row(uid)?;
        self.agent_limit(crate::delegation::Cap::Sale, s.totals.total_minor)?;
        if !is_draft(&s.commercial_state) {
            return Err(AppError::Validation(
                "esta venta ya fue efectuada o anulada".into(),
            ));
        }
        let credit = match input.mode.as_str() {
            "contado" => false,
            "credito" => true,
            _ => return Err(AppError::Validation("forma de pago no válida".into())),
        };
        let due = if credit {
            if s.customer_id.is_none() {
                return Err(AppError::Validation(
                    "para vender a crédito elige un cliente: necesitamos saber quién te debe"
                        .into(),
                ));
            }
            let d = input
                .due_date
                .as_deref()
                .filter(|d| !d.is_empty())
                .ok_or_else(|| AppError::Validation("indica la fecha en que te pagarán".into()))?;
            let d = parse_date("la fecha de pago", d)?;
            if d < s.issue_date {
                return Err(AppError::Validation(
                    "la fecha de pago no puede ser anterior a la venta".into(),
                ));
            }
            Some(d)
        } else {
            None
        };
        let method = if credit {
            "Crédito".to_string()
        } else {
            method_label(method_code(&input.method)).to_string()
        };
        let terms: crate::sale_terms::SaleTerms = db::sale_terms(self.db.conn(), s.id)?
            .and_then(|j| serde_json::from_str(&j).ok())
            .unwrap_or_default();
        // Guía de despacho: mueve stock según el tipo de traslado y no genera cobro (se cobra con
        // su factura). Factura de una guía (la elegida con «Emitir factura de la guía» o la que
        // cita en sus referencias): cobra, y descuenta stock solo si la guía no lo sacó (D-GUIA-02).
        let is_guide = terms.document == "guia";
        // Una guía se factura una sola vez: si otra factura vigente ya la cobra, esta sería el IVA
        // dos veces (D-GUIA-03).
        if let Some((folio, number)) =
            crate::guide_ops::guide_already_invoiced(self.db.conn(), s.id, s.customer_id, &terms)?
        {
            return Err(AppError::Validation(format!(
                "la guía {folio} ya está facturada en {number}: no se factura dos veces (si esa factura tenía un error, anúlala con nota de crédito y vuelve a confirmar esta)"
            )));
        }
        let guide = if is_guide {
            None
        } else {
            match terms.from_guide.as_deref() {
                Some(g) => db::sale_by_uid(self.db.conn(), g)?
                    .filter(|g| g.id != s.id)
                    .map(|g| crate::guide_ops::GuideRef {
                        id: g.id,
                        uid: g.uid,
                        number: g.number,
                        doc_type: g.doc_type,
                    }),
                None => crate::guide_ops::cited_guide(self.db.conn(), s.id, s.customer_id, &terms)?,
            }
        };
        let moves_stock = if is_guide {
            crate::sale_terms::guide_moves_stock(terms.transfer_kind)
        } else if let Some(g) = &guide {
            !crate::guide_ops::guide_moved_stock(self.db.conn(), g.id)?
        } else {
            true
        };
        if moves_stock {
            self.check_stock_for_sale(s.id)?;
        }
        let method = if is_guide {
            "Guía de despacho".to_string()
        } else {
            method
        };
        let pay_reference = terms.payment_reference();
        let reminder = self.business()?.documentation_reminder;
        let doc_state = if reminder { "pendiente" } else { "no_aplica" };
        let lines = db::sale_lines(self.db.conn(), s.id)?;
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let today = local_today(&tx)?;
        let wh = products::default_warehouse(&tx, &now)?;
        let mut cost_total: i64 = 0;
        let mut reserved_lines = 0;
        for l in &lines {
            let Some(pid) = l.product_id else { continue };
            let Some(p) = products::by_id(&tx, pid)? else {
                continue;
            };
            if !p.track_stock {
                continue;
            }
            let (_, avg) = products::balance(&tx, pid, wh)?;
            let cost = line_cost_minor(avg, l.qty_milli);
            db::set_line_cost(&tx, l.id, avg, cost)?;
            cost_total += cost;
            if !moves_stock {
                continue;
            }
            if p.stock_policy == "reservar" {
                // Se aparta lo que hay y lo que falta queda pendiente; se descuenta al despachar.
                nucleo_db::dispatch::insert(
                    &tx,
                    pid,
                    wh,
                    l.qty_milli,
                    &s.doc_type,
                    s.id,
                    l.id,
                    &now,
                )?;
                reserved_lines += 1;
                continue;
            }
            products::insert_movement(
                &tx,
                &Movement {
                    product_id: pid,
                    warehouse_id: wh,
                    date: &s.issue_date,
                    kind: "salida",
                    qty_milli: -l.qty_milli,
                    unit_cost_e4: avg,
                    avg_cost_after_e4: avg,
                    source_type: &s.doc_type,
                    source_id: s.id,
                    source_line_id: Some(l.id),
                    reason: None,
                    created_by: user_id,
                    created_at: &now,
                },
            )?;
        }
        db::mark_effected(
            &tx,
            s.id,
            wh,
            due.as_deref(),
            &method,
            doc_state,
            cost_total,
            &now,
        )?;
        let total = s.totals.total_minor;
        let mut texts = vec![match (is_guide, moves_stock, &guide) {
            (true, true, _) => {
                "Guía de despacho confirmada: salió el stock; se cobra con su factura".to_string()
            }
            (true, false, _) => {
                "Guía de despacho confirmada: este traslado no mueve stock; se cobra con su factura"
                    .to_string()
            }
            (false, false, Some(g)) => format!(
                "Factura de la guía {}: el stock ya salió con la guía",
                g.number
            ),
            (false, true, Some(g)) => format!(
                "Factura de la guía {}: la guía no movió stock, sale con esta factura",
                g.number
            ),
            (false, _, None) => {
                "Venta efectuada: se descontó stock y se fijaron costo y margen".to_string()
            }
        }];
        if let Some(g) = &guide {
            // La factura queda unida a su guía: la guía ya no se factura otra vez, no se cuenta
            // como venta y su cobro (si lo tenía) pasa a ser el de la factura.
            if terms.from_guide.as_deref() != Some(g.uid.as_str()) {
                tx.execute(
                    "UPDATE sales SET terms_json = json_set(coalesce(terms_json, '{}'), '$.from_guide', ?2)
                      WHERE id = ?1",
                    params![s.id, g.uid],
                )?;
            }
            db::insert_link(
                &tx,
                (s.doc_type.as_str(), s.id),
                (g.doc_type.as_str(), g.id),
                "referencia",
                &now,
            )?;
            if !crate::guide_ops::settle_guide(&tx, g.id, &now)? {
                texts.push(format!(
                    "La guía {} tiene pagos registrados: revisa que el pago quede en esta factura",
                    g.number
                ));
            }
            log(
                &tx,
                &user,
                "venta.factura_guia",
                "venta",
                &g.uid,
                &format!("Facturada con {}", s.number),
                None,
            )?;
        }
        if reserved_lines > 0 {
            texts.push(format!(
                "{reserved_lines} {} por despachar: se descuenta del stock al despachar (Inventario → Por despachar)",
                if reserved_lines == 1 { "producto queda" } else { "productos quedan" }
            ));
        }
        if is_guide {
            // La guía no se cobra: queda sin deuda y la factura que la acompaña registra el cobro.
            db::set_payment(&tx, s.id, 0, "pagada", &now)?;
        } else if total > 0 {
            let rec = db::insert_receivable(
                &tx,
                s.id,
                s.customer_id,
                due.as_deref().unwrap_or(&s.issue_date),
                total,
            )?;
            if !credit {
                let acc = crate::finance_ops::account_for(
                    &tx,
                    input.account_uid.as_deref(),
                    method_code(&input.method),
                    &now,
                )?;
                let pnum = dbcore::take_number(&tx, "PAG")?;
                let puid = uuid::Uuid::now_v7().to_string();
                let pid = db::insert_payment(
                    &tx,
                    &PaymentWrite {
                        uid: &puid,
                        number: &pnum,
                        customer_id: s.customer_id,
                        money_account_id: acc,
                        date: match (&terms.transfer_date, method_code(&input.method)) {
                            (Some(d), "transferencia") => d,
                            _ => &today,
                        },
                        method: method_code(&input.method),
                        amount_minor: total,
                        reference: pay_reference.as_deref(),
                        created_by: user_id,
                        created_at: &now,
                    },
                    rec,
                )?;
                db::insert_link(&tx, ("PAG", pid), (s.doc_type.as_str(), s.id), "paga", &now)?;
                db::set_payment(&tx, s.id, total, "pagada", &now)?;
                texts.push(format!("Pago registrado ({method})"));
            } else {
                texts.push("Queda en Dinero que te deben".into());
            }
        } else {
            db::set_payment(&tx, s.id, 0, "pagada", &now)?;
        }
        if reminder {
            texts.push("Pendiente de documentación tributaria".into());
        }
        for t in &texts {
            log(&tx, &user, "venta.efectuar", "venta", &s.uid, t, None)?;
        }
        auto_close(&tx, &user, s.id, &s.uid, &now)?;
        tx.commit()?;
        self.sale(uid)
    }

    pub fn register_payment(
        &mut self,
        uid: &str,
        amount_minor: i64,
        method: &str,
        date: &str,
        account_uid: Option<&str>,
    ) -> AppResult<SaleDetail> {
        self.require("cobros.registrar")?;
        self.agent_limit(crate::delegation::Cap::Collect, amount_minor)?;
        let s = self.sale_row(uid)?;
        if s.commercial_state != "efectuada" {
            return Err(AppError::Validation(
                "solo se registran pagos de ventas efectuadas con saldo pendiente".into(),
            ));
        }
        let due = s.totals.total_minor - s.paid_minor;
        if amount_minor <= 0 {
            return Err(AppError::Validation(
                "el monto debe ser mayor que cero".into(),
            ));
        }
        if amount_minor > due {
            return Err(AppError::Validation(
                "el pago supera el saldo pendiente".into(),
            ));
        }
        let date = parse_date("la fecha del pago", date)?;
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let rec = db::open_receivable(&tx, s.id)?
            .ok_or_else(|| AppError::Validation("la venta no tiene saldo por cobrar".into()))?;
        let code = method_code(method);
        let acc = crate::finance_ops::account_for(&tx, account_uid, code, &now)?;
        let pnum = dbcore::take_number(&tx, "PAG")?;
        let puid = uuid::Uuid::now_v7().to_string();
        let pid = db::insert_payment(
            &tx,
            &PaymentWrite {
                uid: &puid,
                number: &pnum,
                customer_id: s.customer_id,
                money_account_id: acc,
                date: &date,
                method: code,
                amount_minor,
                reference: None,
                created_by: user_id,
                created_at: &now,
            },
            rec,
        )?;
        db::insert_link(&tx, ("PAG", pid), (s.doc_type.as_str(), s.id), "paga", &now)?;
        let paid = s.paid_minor + amount_minor;
        let state = sales_state::payment_state(s.totals.total_minor, paid);
        db::set_payment(&tx, s.id, paid, payment_str(state), &now)?;
        let label = method_label(code);
        let text = if amount_minor == due {
            format!("Pago final registrado ({label}) · {pnum}")
        } else {
            format!("Abono registrado ({label}) · {pnum}")
        };
        log(&tx, &user, "pago.registrar", "venta", &s.uid, &text, None)?;
        auto_close(&tx, &user, s.id, &s.uid, &now)?;
        tx.commit()?;
        self.sale(uid)
    }

    /// Anota la referencia del documento tributario hecho FUERA de NÚCLEO (todo opcional).
    pub fn mark_documented(&mut self, uid: &str, r: &ExternalRefInput) -> AppResult<SaleDetail> {
        self.require("ventas.documentar")?;
        let s = self.sale_row(uid)?;
        if !matches!(s.commercial_state.as_str(), "efectuada" | "cerrada") {
            return Err(AppError::Validation(
                "solo se documentan ventas efectuadas".into(),
            ));
        }
        let row = ExternalRefRow {
            doc_kind: opt_text(&r.doc_kind, 60, "el tipo de documento")?,
            external_number: opt_text(&r.external_number, 40, "el número")?,
            issue_date: match r.issue_date.as_deref().filter(|d| !d.is_empty()) {
                Some(d) => Some(parse_date("la fecha del documento", d)?),
                None => None,
            },
            observation: opt_text(&r.observation, 500, "la observación")?,
            marked_at: now_utc(),
        };
        let mut text = "Marcada como documentada".to_string();
        if let Some(k) = &row.doc_kind {
            text.push_str(&format!(" · {k}"));
        }
        if let Some(n) = &row.external_number {
            text.push_str(&format!(" Nº {n}"));
        }
        let now = row.marked_at.clone();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        db::upsert_external_ref(&tx, s.id, &row, user_id)?;
        db::set_documentation_state(&tx, s.id, "documentada", &now)?;
        log(&tx, &user, "venta.documentar", "venta", &s.uid, &text, None)?;
        auto_close(&tx, &user, s.id, &s.uid, &now)?;
        tx.commit()?;
        self.sale(uid)
    }

    pub fn set_documentation_not_applicable(&mut self, uid: &str) -> AppResult<SaleDetail> {
        self.require("ventas.documentar")?;
        let s = self.sale_row(uid)?;
        if !matches!(s.commercial_state.as_str(), "efectuada" | "cerrada") {
            return Err(AppError::Validation(
                "solo aplica a ventas efectuadas".into(),
            ));
        }
        let now = now_utc();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        db::set_documentation_state(&tx, s.id, "no_aplica", &now)?;
        log(
            &tx,
            &user,
            "venta.no_aplica",
            "venta",
            &s.uid,
            "Documentación tributaria: no aplica",
            None,
        )?;
        auto_close(&tx, &user, s.id, &s.uid, &now)?;
        tx.commit()?;
        self.sale(uid)
    }

    /// Anula con motivo una venta cuyos cobros, si los tiene, no correspondían. Nada se borra.
    pub fn void_sale(&mut self, uid: &str, reason: &str) -> AppResult<SaleDetail> {
        self.void_sale_with(uid, reason, Some(&VoidMoney::void()))
    }

    /// Anula con motivo. Si estaba efectuada devuelve el stock; si tiene cobros, hay que decir qué
    /// pasa con ese dinero (D-SALDO-01): sin decirlo no se anula.
    pub fn void_sale_with(
        &mut self,
        uid: &str,
        reason: &str,
        money: Option<&VoidMoney>,
    ) -> AppResult<SaleDetail> {
        self.require("ventas.anular")?;
        let reason = reason.trim();
        if reason.is_empty() || reason.chars().count() > 500 {
            return Err(AppError::Validation(
                "escribe el motivo de la anulación (queda en la auditoría)".into(),
            ));
        }
        let s = self.sale_row(uid)?;
        if s.commercial_state == "anulada" {
            return Err(AppError::Validation("la venta ya está anulada".into()));
        }
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        void_sale_in(&tx, &s, reason, false, money, user_id, &user, &now)?;
        tx.commit()?;
        // Si su nota de crédito ya existe en el SII, quedan enlazadas (D-NC-01).
        self.link_voided_credit_notes()?;
        self.sale(uid)
    }
}

/// Anula una venta dentro de una transacción: devuelve el stock que sacó, anula sus cobros y su
/// deuda, y deja la guía o la venta que esta factura cobraba con su saldo. `credited`: la anula una
/// nota de crédito (no hay que recordar que falta el documento tributario). `money`: qué pasa con lo
/// cobrado; obligatorio si la venta tiene cobros. Devuelve qué pasó.
#[allow(clippy::too_many_arguments)]
pub(crate) fn void_sale_in(
    tx: &Connection,
    s: &nucleo_db::sales::SaleRow,
    reason: &str,
    credited: bool,
    money: Option<&VoidMoney>,
    user_id: Option<i64>,
    user: &str,
    now: &str,
) -> AppResult<Vec<String>> {
    let effected = matches!(s.commercial_state.as_str(), "efectuada" | "cerrada");
    let lines = db::sale_lines(tx, s.id)?;
    let mut texts = vec![format!("Anulada: {reason}")];
    if effected {
        let today = local_today(tx)?;
        let note = format!("Anulación de {}", s.number);
        // Lo que no se alcanzó a despachar no salió de bodega: solo se libera la reserva.
        if !nucleo_db::dispatch::release_sale(tx, &s.doc_type, s.id, now)?.is_empty() {
            texts.push("Reservas por despachar liberadas".into());
        }
        // Vuelve a bodega exactamente lo que salió por cada línea: una venta histórica nunca
        // sacó stock y la factura de una guía que ya lo sacó tampoco (D-GUIA-02).
        if return_moved_stock(tx, &s.doc_type, s.id, &lines, &note, user_id, now, &today)? {
            texts.push("Stock devuelto a bodega".into());
        }
        let by = By {
            user_id,
            user,
            today: &today,
            now,
        };
        match money {
            Some(m) => texts.extend(crate::customer_balance::settle_payments_of(
                tx, s, m, reason, &by,
            )?),
            None => {
                if let Some(what) = crate::customer_balance::paid_with(tx, s.id)? {
                    return Err(AppError::Validation(format!(
                        "{} tiene cobros por {what}: di qué pasa con ese dinero. Se anulan (nunca llegó), se devuelven, quedan a favor del cliente o pagan otra venta",
                        s.number
                    )));
                }
            }
        }
        db::void_receivables(tx, s.id)?;
        if s.documentation_state == "documentada" && !credited {
            texts.push(
                "Estaba documentada: anula o corrige también el documento tributario externo"
                    .into(),
            );
        }
    }
    // Sus envíos sin despachar dejan de estar pendientes; uno ya despachado se avisa.
    for e in nucleo_db::shipments::live(tx, s.id)? {
        if crate::desk_ops::is_open(&e) {
            crate::ship_ops::void_shipment_in(
                tx,
                user,
                &e,
                &format!("Venta anulada: {reason}"),
                now,
            )?;
        } else if e.status != "entregado" {
            texts.push(format!(
                "El envío {} ya tiene despacho: si no va, anúlalo también",
                e.number
            ));
        }
    }
    db::void_sale(tx, s.id, reason, now)?;
    // La factura de una «guía» que en realidad es una venta: la venta vuelve a cobrar.
    let from_guide = db::sale_terms(tx, s.id)?
        .and_then(|j| serde_json::from_str::<crate::sale_terms::SaleTerms>(&j).ok())
        .and_then(|t| t.from_guide);
    if let Some(g) = from_guide.and_then(|u| db::sale_by_uid(tx, &u).ok().flatten())
        && crate::guide_ops::unsettle_guide(tx, g.id, now)?
    {
        texts.push(format!(
            "{} vuelve a «Te deben» con su saldo: era la venta que esta factura cobraba",
            g.number
        ));
        log(
            tx,
            user,
            "venta.factura_guia",
            "venta",
            &g.uid,
            &format!(
                "La factura {} se anuló: vuelve a «Te deben» con su saldo",
                s.number
            ),
            None,
        )?;
    }
    log(
        tx,
        user,
        "venta.anular",
        "venta",
        &s.uid,
        &texts[0],
        Some(reason),
    )?;
    for t in &texts[1..] {
        log(tx, user, "venta.anular", "venta", &s.uid, t, None)?;
    }
    Ok(texts)
}

/// Devuelve a bodega exactamente lo que salió del stock por cada línea de una venta (sus salidas
/// menos lo que ya volvió), al costo con que salió. Lo usan la anulación, la corrección y la unión
/// de una factura con su guía. Devuelve si algo volvió.
#[allow(clippy::too_many_arguments)]
pub(crate) fn return_moved_stock(
    tx: &Connection,
    doc_type: &str,
    sale_id: i64,
    lines: &[nucleo_db::sales::LineRow],
    note: &str,
    user_id: Option<i64>,
    now: &str,
    today: &str,
) -> AppResult<bool> {
    let mut moved = false;
    for l in lines {
        let Some(pid) = l.product_id else { continue };
        let outs: Vec<(i64, i64, Option<i64>)> = {
            let mut st = tx.prepare(
                "SELECT warehouse_id, -sum(qty_milli), max(unit_cost_e4) FROM stock_movements
                 WHERE source_type = ?1 AND source_id = ?2 AND source_line_id = ?3 AND product_id = ?4
                 GROUP BY warehouse_id",
            )?;
            st.query_map(params![doc_type, sale_id, l.id, pid], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<Result<_, _>>()?
        };
        for (wh, back, mcost) in outs {
            if back <= 0 {
                continue;
            }
            let (on_hand, avg) = products::balance(tx, pid, wh)?;
            let cost = l.unit_cost_e4.or(mcost).unwrap_or(avg);
            let new_avg = nucleo_domain::inventory::weighted_average_cost(
                Decimal::from(on_hand),
                Decimal::from(avg),
                Decimal::from(back),
                Decimal::from(cost),
            )
            .round()
            .to_i64()
            .unwrap_or(avg);
            products::insert_movement(
                tx,
                &Movement {
                    product_id: pid,
                    warehouse_id: wh,
                    date: today,
                    kind: "ajuste",
                    qty_milli: back,
                    unit_cost_e4: cost,
                    avg_cost_after_e4: new_avg,
                    source_type: doc_type,
                    source_id: sale_id,
                    source_line_id: Some(l.id),
                    reason: Some(note),
                    created_by: user_id,
                    created_at: now,
                },
            )?;
            moved = true;
        }
    }
    Ok(moved)
}

/// Nombre visible de quien aparece en la auditoría: el nombre del usuario de NÚCLEO, con «(Claude)»
/// cuando la acción la pidió Claude con su sesión. Va con [`AUDIT_FROM`] (alias `a` y `u`).
pub(crate) const AUDIT_WHO: &str = "CASE WHEN u.display_name IS NULL THEN a.user_name
    ELSE u.display_name || CASE WHEN a.user_name LIKE '% (Claude)' THEN ' (Claude)' ELSE '' END END";
pub(crate) const AUDIT_FROM: &str =
    "FROM audit_log a LEFT JOIN users u ON u.username = replace(a.user_name, ' (Claude)', '')";

pub(crate) fn log(
    conn: &Connection,
    user: &str,
    action: &str,
    entity: &str,
    id: &str,
    text: &str,
    reason: Option<&str>,
) -> AppResult<()> {
    audit::append(
        conn,
        &AuditEntry {
            user_name: user,
            action,
            entity,
            entity_id: Some(id),
            after_json: Some(serde_json::json!({ "texto": text }).to_string()),
            reason,
            ..Default::default()
        },
    )?;
    Ok(())
}

pub(crate) fn auto_close(
    conn: &Connection,
    user: &str,
    id: i64,
    uid: &str,
    now: &str,
) -> AppResult<()> {
    let s = db::sale_by_id(conn, id)?.ok_or_else(|| AppError::NotFound("esa venta".into()))?;
    if sales_state::should_auto_close(
        commercial(&s.commercial_state),
        payment_of(&s.payment_state),
        documentation(&s.documentation_state),
    ) {
        db::set_commercial_state(conn, id, "cerrada", now)?;
        log(
            conn,
            user,
            "venta.cerrar",
            "venta",
            uid,
            "Cerrada automáticamente: pagada y sin documentación pendiente",
            None,
        )?;
    }
    Ok(())
}

pub(crate) fn sale_summary(s: &SaleRow) -> SaleSummary {
    SaleSummary {
        uid: s.uid.clone(),
        doc_type: s.doc_type.clone(),
        number: s.number.clone(),
        customer_name: s.customer_name.clone(),
        issue_date: s.issue_date.clone(),
        due_date: s.due_date.clone(),
        commercial_state: s.commercial_state.clone(),
        payment_state: s.payment_state.clone(),
        documentation_state: s.documentation_state.clone(),
        total_minor: s.totals.total_minor,
        paid_minor: s.paid_minor,
        historical: s.historical,
        ml_full: s.ml_full,
        created_by: s.created_by_name.clone(),
        issued_by: s.issued_by_name.clone(),
        guide: s.guide,
        billed_by: s.billed_by.clone(),
        credit_notes: s.credit_notes.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn totales_igual_que_la_vista_previa() {
        // Tasa de EJEMPLO (no normativa): 10 %.
        let (lines, t) = compute(
            &[(3_000, 10_000, 100_000, true), (2_000, 5_000, 0, false)],
            Some(100_000),
        )
        .unwrap();
        assert_eq!(lines[0], (27_000, 3_000));
        assert_eq!(t.net_minor, 27_000);
        assert_eq!(t.exempt_minor, 10_000);
        assert_eq!(t.tax_minor, 2_700);
        assert_eq!(t.total_minor, 39_700);
    }

    #[test]
    fn el_total_cobrado_manda_sobre_el_redondeo() {
        // Tasa de EJEMPLO del caso que se vio (10 × $35.900 quedaba en $358.999).
        let rate = Some(190_000);
        let sale = |unit: i64, qty: i64, agreed: i64| {
            let (per, mut t) = compute(&[(qty * 1000, unit, 0, true)], rate).unwrap();
            let mut l = vec![NewLine {
                product_id: None,
                description: "x".into(),
                detail: None,
                qty_milli: qty * 1000,
                list_price_minor: unit,
                unit_price_minor: unit,
                discount_ppm: 0,
                discount_minor: 0,
                taxable: true,
                net_minor: per[0].0,
            }];
            agree_total(&mut l, &mut t, agreed, rate);
            (l[0].net_minor, t)
        };
        let (net, t) = sale(30_168, 10, 359_000);
        assert_eq!(
            (net, t.net_minor, t.tax_minor, t.total_minor),
            (301_681, 301_681, 57_319, 359_000)
        );
        // $299.000 no sale de ningún neto entero: el peso queda en el IVA.
        let (net, t) = sale(25_126, 10, 299_000);
        assert_eq!(net + t.tax_minor, 299_000);
        assert_eq!(t.total_minor, 299_000);
        // Una diferencia que no es redondeo no se toca.
        let (_, t) = sale(25_126, 10, 280_000);
        assert_eq!(t.total_minor, 298_999);
    }

    #[test]
    fn sin_tasa_todo_exento() {
        let (_, t) = compute(&[(1_500, 999, 0, true)], None).unwrap();
        assert_eq!(t.net_minor, 0);
        assert_eq!(t.exempt_minor, 1_499); // 1,5 × 999 = 1498,5 → 1499
        assert_eq!(t.tax_minor, 0);
    }

    #[test]
    fn costo_de_linea_y_medios_de_pago() {
        assert_eq!(line_cost_minor(65_000_000, 2_500), 16_250); // 6.500 × 2,5
        assert_eq!(method_code("Tarjeta de débito"), "debito");
        assert_eq!(method_label(method_code("Transferencia")), "Transferencia");
        assert_eq!(method_code("vale vista"), "otro");
    }
}
