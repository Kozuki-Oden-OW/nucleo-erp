//! Guías de despacho y su factura (D-GUIA-01, D-GUIA-02).
//!
//! La guía es una venta con documento «guia»: al confirmarla mueve el stock según el tipo de
//! traslado (ver [`crate::sale_terms::guide_moves_stock`]) y no genera cobro. Cuando el cliente
//! recibe, se factura la guía: la factura copia cliente, receptor, líneas y referencias de la guía,
//! agrega la referencia a la guía (52, con su folio) y la orden de compra si la hay. Las series
//! anotadas en la guía salen en la factura.
//!
//! **La guía no es una venta: la venta es su factura** (D-GUIA-02). La guía no entra en ningún
//! total de ventas ([`nucleo_db::sales::REVENUE`]) y la mercadería sale del stock una sola vez: con
//! la guía, o con la factura si la guía fue un traslado que no mueve stock. Una factura que cita
//! una guía de NÚCLEO en sus referencias (52 o 50, mismo cliente) queda unida a ella al
//! confirmarse, aunque no se haya creado con «Emitir factura de la guía».

use crate::sale_terms::{SaleReference, SaleTerms};
use crate::sales_ops::{EffectInput, LineInput, SaleDetail, SaleInput};
use crate::{AppError, AppResult, CompanySession};
use nucleo_db::sales::IS_GUIDE;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

/// Tipos de traslado de una guía que se pueden facturar: venta (1), venta por efectuar (2),
/// consignación (3), otros traslados no venta (6, cuando después se vende) y venta para
/// exportación (9). No se facturan la entrega gratuita (4), el traslado interno (5), la guía de
/// devolución (7) ni el traslado para exportación (8).
pub fn guide_invoiceable(kind: Option<u8>) -> bool {
    matches!(kind.unwrap_or(1), 1 | 2 | 3 | 6 | 9)
}

/// Una guía de despacho que cobra una factura.
#[derive(Debug, Clone)]
pub(crate) struct GuideRef {
    pub id: i64,
    pub uid: String,
    pub number: String,
    pub doc_type: String,
}

/// La venta es una guía de despacho (ver [`IS_GUIDE`]).
pub(crate) fn is_guide_sale(conn: &Connection, sale_id: i64) -> AppResult<bool> {
    Ok(conn.query_row(
        &format!("SELECT count(*) FROM sales s WHERE s.id = ?1 AND {IS_GUIDE}"),
        [sale_id],
        |r| r.get::<_, i64>(0),
    )? > 0)
}

/// Folios de guía que cita una venta en sus referencias (52 electrónica, 50 en papel).
fn cited_folios(terms: &SaleTerms) -> Vec<String> {
    terms
        .references
        .iter()
        .filter(|r| r.kind == "52" || r.kind == "50")
        .map(|r| r.folio.trim().to_string())
        .filter(|f| !f.is_empty())
        .collect()
}

/// RUT en forma comparable: sin puntos ni espacios y con la K mayúscula.
fn rut_key(rut: Option<&str>) -> String {
    rut.unwrap_or("")
        .chars()
        .filter(|c| !matches!(c, '.' | ' '))
        .collect::<String>()
        .to_uppercase()
}

/// La guía de NÚCLEO que cita una venta en sus referencias: del mismo cliente (o del mismo RUT, en
/// la ficha o en el receptor del documento), confirmada y sin otra factura. Se reconoce por el
/// folio de la guía emitida con NÚCLEO, por el documento anotado en la guía o por el número de la
/// guía importada como historial (`GD-folio`).
pub(crate) fn cited_guide(
    conn: &Connection,
    sale_id: i64,
    customer_id: Option<i64>,
    terms: &SaleTerms,
) -> AppResult<Option<GuideRef>> {
    if terms.document == "guia" {
        return Ok(None);
    }
    let customer_rut: Option<String> = match customer_id {
        Some(id) => conn
            .query_row("SELECT rut FROM customers WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .optional()?
            .flatten(),
        None => None,
    };
    let rut_a = rut_key(terms.receiver.as_ref().and_then(|r| r.rut.as_deref()));
    let rut_b = rut_key(customer_rut.as_deref());
    if customer_id.is_none() && rut_a.is_empty() && rut_b.is_empty() {
        return Ok(None);
    }
    for folio in cited_folios(terms) {
        let numeric = folio.parse::<i64>().ok();
        let found = conn
            .query_row(
                &format!(
                    "SELECT s.id, s.uid, s.number, s.doc_type FROM sales s
                      WHERE s.id <> ?3
                        AND (s.customer_id = ?1
                             OR upper(replace(replace((SELECT g.rut FROM customers g WHERE g.id = s.customer_id), '.', ''), ' ', '')) IN (?5, ?6)
                             OR upper(replace(replace(json_extract(s.terms_json, '$.receiver.rut'), '.', ''), ' ', '')) IN (?5, ?6))
                        AND s.commercial_state IN ('efectuada', 'cerrada') AND {IS_GUIDE}
                        AND (EXISTS (SELECT 1 FROM sii_documents d WHERE d.sale_id = s.id AND d.tipo = 52
                                     AND d.folio = ?4 AND d.estado <> 'rechazado')
                             OR EXISTS (SELECT 1 FROM external_doc_refs x WHERE x.sale_id = s.id
                                        AND trim(x.external_number) = ?2)
                             OR s.number = 'GD-' || ?2)
                        AND NOT EXISTS (SELECT 1 FROM sales f WHERE f.id <> ?3 AND f.commercial_state <> 'anulada'
                                        AND json_extract(f.terms_json, '$.from_guide') = s.uid)
                      ORDER BY s.id DESC LIMIT 1"
                ),
                params![
                    customer_id,
                    folio,
                    sale_id,
                    numeric,
                    Some(rut_a.as_str()).filter(|r| !r.is_empty()),
                    Some(rut_b.as_str()).filter(|r| !r.is_empty())
                ],
                |r| {
                    Ok(GuideRef {
                        id: r.get(0)?,
                        uid: r.get(1)?,
                        number: r.get(2)?,
                        doc_type: r.get(3)?,
                    })
                },
            )
            .optional()?;
        if found.is_some() {
            return Ok(found);
        }
    }
    Ok(None)
}

/// La guía ya sacó la mercadería del stock de NÚCLEO: una guía de NÚCLEO según su tipo de
/// traslado; una venta anotada con una guía, porque se confirmó como venta; una guía importada
/// como historial, porque el stock que se cargó en NÚCLEO ya no la tenía.
pub(crate) fn guide_moved_stock(conn: &Connection, guide_id: i64) -> AppResult<bool> {
    let (historical, terms): (bool, Option<String>) = conn.query_row(
        "SELECT historical, terms_json FROM sales WHERE id = ?1",
        [guide_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    if historical {
        return Ok(true);
    }
    let terms: SaleTerms = terms
        .and_then(|j| serde_json::from_str(&j).ok())
        .unwrap_or_default();
    Ok(terms.document != "guia" || crate::sale_terms::guide_moves_stock(terms.transfer_kind))
}

/// Deja la guía sin cobro propio: lo cobra su factura. Si la guía no tiene pagos, su vencimiento
/// abierto se anula y queda sin deuda; si ya tiene pagos no se tocan (se avisa para revisarlos).
/// Devuelve `false` cuando hay pagos que revisar.
pub(crate) fn settle_guide(conn: &Connection, guide_id: i64, now: &str) -> AppResult<bool> {
    let (paid, historical, state): (i64, bool, String) = conn.query_row(
        "SELECT paid_minor, historical, payment_state FROM sales WHERE id = ?1",
        [guide_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let allocated: i64 = conn.query_row(
        "SELECT coalesce(sum(r.paid_minor), 0) FROM receivables r WHERE r.sale_id = ?1 AND r.status <> 'anulada'",
        [guide_id],
        |r| r.get(0),
    )?;
    if allocated > 0 || (paid > 0 && !historical) {
        return Ok(false);
    }
    nucleo_db::sales::void_receivables(conn, guide_id)?;
    if state != "pagada" {
        nucleo_db::sales::set_payment(conn, guide_id, paid, "pagada", now)?;
    }
    Ok(true)
}

/// Folio y fecha con que se conoce la guía: el de la guía emitida con NÚCLEO o, si se emitió en
/// otro sistema, el que se anotó como su documento (o el de la guía importada `GD-folio`).
fn guide_doc_folio(conn: &Connection, sale_id: i64) -> AppResult<Option<(String, Option<String>)>> {
    let sii: Option<(i64, String)> = conn
        .query_row(
            "SELECT folio, fecha FROM sii_documents
              WHERE sale_id = ?1 AND tipo = 52 AND estado <> 'rechazado'
              ORDER BY (ambiente = 'produccion') DESC, id DESC LIMIT 1",
            [sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((f, d)) = sii {
        return Ok(Some((f.to_string(), Some(d))));
    }
    let ext: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT external_number, issue_date FROM external_doc_refs WHERE sale_id = ?1",
            [sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((Some(n), d)) =
        ext.filter(|(n, _)| n.as_deref().is_some_and(|n| !n.trim().is_empty()))
    {
        return Ok(Some((n.trim().to_string(), d)));
    }
    let number: String =
        conn.query_row("SELECT number FROM sales WHERE id = ?1", [sale_id], |r| {
            r.get(0)
        })?;
    Ok(number.strip_prefix("GD-").map(|f| (f.to_string(), None)))
}

/// Cómo está una guía: su folio en el SII y la factura que la cobra, si ya existe.
#[derive(Debug, Clone, Serialize)]
pub struct GuideStatus {
    /// La venta es una guía de despacho.
    pub is_guide: bool,
    pub transfer_kind: Option<u8>,
    /// El tipo de traslado mueve stock.
    pub moves_stock: bool,
    /// Folio y fecha de la guía: la emitida con NÚCLEO o la anotada como su documento.
    pub folio: Option<i64>,
    pub folio_date: Option<String>,
    /// Factura de esta guía (no anulada).
    pub invoice_uid: Option<String>,
    pub invoice_number: Option<String>,
    /// Este tipo de traslado se puede facturar (ver [`guide_invoiceable`]).
    pub invoiceable: bool,
    /// La factura descontará el stock: la guía fue un traslado que no lo movió.
    pub invoice_moves_stock: bool,
}

/// Lo que se pide al facturar una guía.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct GuideInvoiceInput {
    /// Fecha de la factura (vacía = hoy).
    pub issue_date: Option<String>,
    /// Orden de compra del cliente (opcional): folio y fecha.
    pub po_folio: Option<String>,
    pub po_date: Option<String>,
    /// "contado" o "credito".
    pub mode: String,
    /// Al contado: con qué paga ("Transferencia", "Efectivo"…).
    pub method: String,
    /// A crédito: vencimiento.
    pub due_date: Option<String>,
    pub account_uid: Option<String>,
}

impl CompanySession {
    fn guide_invoice(&self, guide_uid: &str) -> AppResult<Option<(String, String)>> {
        let pattern = format!("%\"from_guide\":\"{guide_uid}\"%");
        Ok(self
            .db
            .conn()
            .query_row(
                "SELECT uid, number FROM sales
                  WHERE terms_json LIKE ?1 AND commercial_state <> 'anulada'
                  ORDER BY id DESC LIMIT 1",
                [pattern],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

    /// Estado de una guía de despacho (para la pantalla de la venta).
    pub fn guide_status(&self, sale_uid: &str) -> AppResult<GuideStatus> {
        self.require("ventas.ver")?;
        let s = self.sale(sale_uid)?;
        let terms = s.terms.clone().unwrap_or_default();
        let id = self.sale_row(sale_uid)?.id;
        let conn = self.db.conn();
        let is_guide = is_guide_sale(conn, id)?;
        let native = terms.document == "guia";
        let folio = if is_guide {
            guide_doc_folio(conn, id)?
        } else {
            None
        };
        let invoice = if is_guide {
            self.guide_invoice(sale_uid)?
        } else {
            None
        };
        Ok(GuideStatus {
            is_guide,
            transfer_kind: terms.transfer_kind,
            moves_stock: is_guide && guide_moved_stock(conn, id)?,
            folio: folio.as_ref().and_then(|f| f.0.parse().ok()),
            folio_date: folio.and_then(|f| f.1),
            invoice_uid: invoice.as_ref().map(|i| i.0.clone()),
            invoice_number: invoice.map(|i| i.1),
            invoiceable: is_guide && (!native || guide_invoiceable(terms.transfer_kind)),
            invoice_moves_stock: is_guide && !guide_moved_stock(conn, id)?,
        })
    }

    /// Factura una guía de despacho: crea la factura con los datos de la guía, la referencia a la
    /// guía y la orden de compra, y la confirma. La mercadería sale del stock una sola vez: si la
    /// guía ya la sacó, la factura no la vuelve a descontar. Queda lista para «Emitir en el SII».
    pub fn invoice_from_guide(
        &mut self,
        guide_uid: &str,
        input: &GuideInvoiceInput,
    ) -> AppResult<SaleDetail> {
        self.require("ventas.crear")?;
        let g = self.sale(guide_uid)?;
        let gt = g.terms.clone().unwrap_or_default();
        let gid = self.sale_row(guide_uid)?.id;
        if !is_guide_sale(self.db.conn(), gid)? {
            return Err(AppError::Validation(
                "esta venta no es una guía de despacho".into(),
            ));
        }
        if !matches!(g.summary.commercial_state.as_str(), "efectuada" | "cerrada") {
            return Err(AppError::Validation(
                "primero confirma la guía de despacho".into(),
            ));
        }
        if gt.document == "guia" && !guide_invoiceable(gt.transfer_kind) {
            return Err(AppError::Validation(
                "este tipo de traslado no se factura (entrega gratuita, traslado interno, guía de devolución o traslado para exportación)".into(),
            ));
        }
        if let Some((_, number)) = self.guide_invoice(guide_uid)? {
            return Err(AppError::Validation(format!(
                "esta guía ya tiene su factura: {number}"
            )));
        }
        let (folio, fecha) = guide_doc_folio(self.db.conn(), gid)?.ok_or_else(|| {
            AppError::Validation(
                "primero emite la guía en el SII: la factura la cita con su folio".into(),
            )
        })?;
        let stock_left = guide_moved_stock(self.db.conn(), gid)?;
        let mut references = vec![SaleReference {
            kind: "52".into(),
            folio: folio.clone(),
            date: fecha,
            note: None,
        }];
        if let Some(po) = input
            .po_folio
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            references.push(SaleReference {
                kind: "801".into(),
                folio: po.into(),
                date: input
                    .po_date
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(String::from),
                note: None,
            });
        }
        // Las demás referencias de la guía (una orden de compra ya anotada, una HES…) se conservan.
        for r in &gt.references {
            if !references
                .iter()
                .any(|x| x.kind == r.kind && x.folio == r.folio)
            {
                references.push(r.clone());
            }
        }
        let credit = input.mode == "credito";
        let issue_date = match input.issue_date.clone().filter(|d| !d.trim().is_empty()) {
            Some(d) => d,
            None => crate::sales_ops::local_today(self.db.conn())?,
        };
        let terms = SaleTerms {
            document: "factura".into(),
            payment: if credit {
                "credito".into()
            } else {
                payment_code(&input.method).into()
            },
            due_date: if credit { input.due_date.clone() } else { None },
            references,
            receiver: gt.receiver.clone(),
            from_guide: Some(guide_uid.to_string()),
            ..Default::default()
        };
        let lines = g
            .lines
            .iter()
            .map(|l| LineInput {
                product_uid: l.product_uid.clone(),
                description: l.description.clone(),
                qty_milli: l.qty_milli,
                unit_price_minor: l.unit_price_minor,
                discount_ppm: l.discount_ppm,
                taxable: l.taxable,
                detail: l.detail.clone(),
            })
            .collect();
        let draft = self.save_sale(
            &SaleInput {
                doc_type: "VEN".into(),
                customer_uid: g.customer_uid.clone(),
                issue_date,
                lines,
                notes: Some(if stock_left {
                    format!(
                        "Factura de la guía de despacho N° {folio} ({}). El stock salió con la guía.",
                        g.summary.number
                    )
                } else {
                    format!(
                        "Factura de la guía de despacho N° {folio} ({}). La guía fue un traslado que no movió stock: sale con esta factura.",
                        g.summary.number
                    )
                }),
                terms: Some(terms),
            },
            None,
        )?;
        let uid = draft.summary.uid.clone();
        let invoice = self.effect_sale(
            &uid,
            &EffectInput {
                mode: if credit { "credito" } else { "contado" }.into(),
                method: input.method.clone(),
                due_date: input.due_date.clone(),
                account_uid: input.account_uid.clone(),
            },
        )?;
        // La unión con la guía (referencia, cobro de la guía) la hace la confirmación.
        Ok(invoice)
    }
}

fn payment_code(method: &str) -> &'static str {
    let m = method.to_lowercase();
    if m.contains("efectivo") {
        "efectivo"
    } else if m.contains("tarjeta") {
        "tarjeta"
    } else if m.contains("cheque") {
        "cheque"
    } else {
        "transferencia"
    }
}

/// Una factura que quedó unida a su guía al reparar los datos (ver
/// [`CompanySession::link_guide_invoices`]).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct GuideLinked {
    pub invoice: String,
    pub guide: String,
    /// Volvió a bodega lo que la factura había descontado otra vez.
    pub stock_returned: bool,
    /// La guía tenía pagos registrados: hay que revisar que queden en la factura.
    pub review_payments: bool,
}

/// Quién figura en la auditoría de una reparación automática.
const REPAIR_USER: &str = "NÚCLEO (reparación)";

impl CompanySession {
    /// Une con su guía cada factura confirmada que cita una guía de NÚCLEO en sus referencias y
    /// todavía no está unida a ella: las que se hicieron como una venta nueva en vez de «Emitir
    /// factura de la guía». Por cada una: la factura queda unida a la guía (la guía ya no se
    /// factura otra vez ni se cuenta como venta), vuelve a bodega lo que la factura descontó si la
    /// guía ya lo había sacado y la guía queda sin cobro propio. No toca el SII ni los documentos
    /// emitidos. Se puede correr las veces que sea: lo ya unido no se vuelve a tocar. Corre sola al
    /// abrir la empresa.
    pub fn link_guide_invoices(&mut self) -> AppResult<Vec<GuideLinked>> {
        let candidates: Vec<i64> = {
            let conn = self.db.conn();
            let mut st = conn.prepare(&format!(
                "SELECT s.id FROM sales s
                  WHERE s.commercial_state IN ('efectuada', 'cerrada') AND NOT {IS_GUIDE}
                    AND json_extract(s.terms_json, '$.from_guide') IS NULL
                    AND EXISTS (SELECT 1 FROM json_each(s.terms_json, '$.references') r
                                WHERE json_extract(r.value, '$.kind') IN ('52', '50'))
                  ORDER BY s.id"
            ))?;
            st.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?
        };
        let mut out = Vec::new();
        for id in candidates {
            let conn = self.db.conn();
            let Some(f) = nucleo_db::sales::sale_by_id(conn, id)? else {
                continue;
            };
            let terms: SaleTerms = nucleo_db::sales::sale_terms(conn, id)?
                .and_then(|j| serde_json::from_str(&j).ok())
                .unwrap_or_default();
            let Some(g) = cited_guide(conn, id, f.customer_id, &terms)? else {
                continue;
            };
            let stock_left = guide_moved_stock(conn, g.id)?;
            let lines = nucleo_db::sales::sale_lines(conn, id)?;
            let now = nucleo_db::now_utc();
            let tx = self.db.conn_mut().transaction()?;
            let today = crate::sales_ops::local_today(&tx)?;
            tx.execute(
                "UPDATE sales SET terms_json = json_set(coalesce(terms_json, '{}'), '$.from_guide', ?2)
                  WHERE id = ?1",
                params![f.id, g.uid],
            )?;
            nucleo_db::sales::insert_link(
                &tx,
                (f.doc_type.as_str(), f.id),
                (g.doc_type.as_str(), g.id),
                "referencia",
                &now,
            )?;
            let mut returned = false;
            if stock_left {
                // La mercadería salió con la guía: lo que la factura descontó (o dejó por
                // despachar) vuelve a bodega.
                let released =
                    !nucleo_db::dispatch::release_sale(&tx, &f.doc_type, f.id, &now)?.is_empty();
                returned = crate::sales_ops::return_moved_stock(
                    &tx,
                    &f.doc_type,
                    f.id,
                    &lines,
                    &format!(
                        "{} es la factura de la guía {}: el stock ya salió con la guía",
                        f.number, g.number
                    ),
                    None,
                    &now,
                    &today,
                )? || released;
            }
            let settled = settle_guide(&tx, g.id, &now)?;
            let mut text = format!(
                "Unida a su guía {}: la guía no se cuenta como venta ni se factura otra vez",
                g.number
            );
            if returned {
                text.push_str(
                    "; volvió a bodega el stock que esta factura había descontado otra vez",
                );
            }
            crate::sales_ops::log(
                &tx,
                REPAIR_USER,
                "venta.factura_guia",
                "venta",
                &f.uid,
                &text,
                None,
            )?;
            crate::sales_ops::log(
                &tx,
                REPAIR_USER,
                "venta.factura_guia",
                "venta",
                &g.uid,
                &format!("Facturada con {}", f.number),
                None,
            )?;
            if !settled {
                crate::sales_ops::log(
                    &tx,
                    REPAIR_USER,
                    "venta.factura_guia",
                    "venta",
                    &g.uid,
                    &format!(
                        "La guía tiene pagos registrados: revisa que queden en {}",
                        f.number
                    ),
                    None,
                )?;
            }
            tx.commit()?;
            out.push(GuideLinked {
                invoice: f.number,
                guide: g.number,
                stock_returned: returned,
                review_payments: !settled,
            });
        }
        Ok(out)
    }
}
