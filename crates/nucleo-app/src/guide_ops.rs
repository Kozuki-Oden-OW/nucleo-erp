//! Guías de despacho y su factura (D-GUIA-01).
//!
//! La guía es una venta con documento «guia»: al confirmarla mueve el stock según el tipo de
//! traslado (ver [`crate::sale_terms::guide_moves_stock`]) y no genera cobro. Cuando el cliente
//! recibe, se factura la guía: la factura copia cliente, receptor, líneas y referencias de la guía,
//! agrega la referencia a la guía (52, con su folio) y la orden de compra si la hay, y se confirma
//! sin volver a descontar stock. Las series anotadas en la guía salen en la factura.

use crate::sale_terms::{SaleReference, SaleTerms};
use crate::sales_ops::{EffectInput, LineInput, SaleDetail, SaleInput};
use crate::{AppError, AppResult, CompanySession};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

/// Cómo está una guía: su folio en el SII y la factura que la cobra, si ya existe.
#[derive(Debug, Clone, Serialize)]
pub struct GuideStatus {
    /// La venta es una guía de despacho.
    pub is_guide: bool,
    pub transfer_kind: Option<u8>,
    /// El tipo de traslado mueve stock.
    pub moves_stock: bool,
    /// Folio y fecha de la guía emitida en el SII (ambiente actual), si ya se emitió.
    pub folio: Option<i64>,
    pub folio_date: Option<String>,
    /// Factura de esta guía (no anulada).
    pub invoice_uid: Option<String>,
    pub invoice_number: Option<String>,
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
    fn guide_folio(&self, sale_id: i64) -> AppResult<Option<(i64, String)>> {
        let amb = match self.sii_row() {
            Ok(c) => c.ambiente.as_str().to_string(),
            Err(_) => return Ok(None),
        };
        Ok(self
            .db
            .conn()
            .query_row(
                "SELECT folio, fecha FROM sii_documents
                  WHERE sale_id = ?1 AND tipo = 52 AND ambiente = ?2 AND estado <> 'rechazado'
                  ORDER BY id DESC LIMIT 1",
                params![sale_id, amb],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?)
    }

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
        let is_guide = terms.document == "guia";
        let id = self.sale_row(sale_uid)?.id;
        let folio = if is_guide {
            self.guide_folio(id)?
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
            moves_stock: is_guide && crate::sale_terms::guide_moves_stock(terms.transfer_kind),
            folio: folio.as_ref().map(|f| f.0),
            folio_date: folio.map(|f| f.1),
            invoice_uid: invoice.as_ref().map(|i| i.0.clone()),
            invoice_number: invoice.map(|i| i.1),
        })
    }

    /// Factura una guía de despacho ya emitida: crea la factura con los datos de la guía, la
    /// referencia a la guía y la orden de compra, y la confirma sin volver a descontar stock.
    /// Queda lista para «Emitir en el SII».
    pub fn invoice_from_guide(
        &mut self,
        guide_uid: &str,
        input: &GuideInvoiceInput,
    ) -> AppResult<SaleDetail> {
        self.require("ventas.crear")?;
        let g = self.sale(guide_uid)?;
        let gt = g.terms.clone().unwrap_or_default();
        if gt.document != "guia" {
            return Err(AppError::Validation(
                "esta venta no es una guía de despacho".into(),
            ));
        }
        if !matches!(g.summary.commercial_state.as_str(), "efectuada" | "cerrada") {
            return Err(AppError::Validation(
                "primero confirma la guía de despacho".into(),
            ));
        }
        if !matches!(gt.transfer_kind.unwrap_or(1), 1 | 2 | 9) {
            return Err(AppError::Validation(
                "este tipo de traslado no es una venta: no se factura (solo «Operación constituye venta», «Ventas por efectuar» y «Venta para exportación»)".into(),
            ));
        }
        if let Some((_, number)) = self.guide_invoice(guide_uid)? {
            return Err(AppError::Validation(format!(
                "esta guía ya tiene su factura: {number}"
            )));
        }
        let gid = self.sale_row(guide_uid)?.id;
        let (folio, fecha) = self.guide_folio(gid)?.ok_or_else(|| {
            AppError::Validation(
                "primero emite la guía en el SII: la factura la cita con su folio".into(),
            )
        })?;
        let mut references = vec![SaleReference {
            kind: "52".into(),
            folio: folio.to_string(),
            date: Some(fecha),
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
                notes: Some(format!(
                    "Factura de la guía de despacho N° {folio} ({}). El stock salió con la guía.",
                    g.summary.number
                )),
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
        let conn = self.db.conn();
        let inv_id = self.sale_row(&uid)?.id;
        nucleo_db::sales::insert_link(
            conn,
            ("VEN", inv_id),
            ("VEN", gid),
            "factura",
            &nucleo_db::now_utc(),
        )?;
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
