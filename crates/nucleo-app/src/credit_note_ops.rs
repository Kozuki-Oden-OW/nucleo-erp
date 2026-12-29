//! Notas de crédito electrónicas (61) enlazadas a la factura que anulan o rebajan (D-NC-01).
//!
//! La nota se emite en el SII (con NÚCLEO o en el portal); aquí se registra su efecto en el negocio:
//! - si es por el total de la factura, la **anula**: la venta queda anulada con su motivo, no se
//!   cobra y devuelve el stock que sacó;
//! - si es por menos, la **rebaja**: la venta sigue vigente, se cobra menos y se vende menos.
//!
//! Nada se borra y nada se aplica solo: NÚCLEO encuentra las notas (en el Registro de Ventas
//! importado del SII o entre las emitidas con NÚCLEO y aceptadas), propone qué factura corrigen y
//! qué cambia, y la persona las registra.

use crate::sales_ops::{
    SaleDetail, local_today, log, opt_text, parse_date, payment_str, void_sale_in,
};
use crate::{AppError, AppResult, CompanySession};
use nucleo_db::now_utc;
use nucleo_db::sales::{self as db, SaleRow};
use nucleo_domain::sales_state;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

const NC: u32 = 61;

/// Lo que se registra. La factura se indica por su venta o por su folio.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct CreditNoteInput {
    pub sale_uid: Option<String>,
    pub invoice_folio: Option<i64>,
    pub folio: i64,
    /// AAAA-MM-DD, la fecha de la nota de crédito.
    pub issue_date: String,
    /// Total con IVA de la nota. Vacío: el total de la factura (la anula).
    pub total_minor: Option<i64>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CreditNoteView {
    pub uid: String,
    pub folio: i64,
    pub issue_date: String,
    pub sale_uid: String,
    pub sale_number: String,
    pub customer_name: String,
    /// "anula" o "descuenta".
    pub kind: String,
    pub total_minor: i64,
    /// Lo que rebajó de la deuda.
    pub applied_minor: i64,
    pub reason: Option<String>,
    /// "nucleo", "registro_sii" o "manual".
    pub source: String,
}

/// Nota de crédito que existe en el SII y todavía no tiene efecto en NÚCLEO.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CreditNoteCandidate {
    pub folio: i64,
    pub issue_date: String,
    pub total_minor: i64,
    pub counterpart: Option<String>,
    /// Documento que corrige, si se sabe: tipo y folio.
    pub ref_type: Option<u32>,
    pub ref_folio: Option<i64>,
    pub source: String,
    pub sale_uid: Option<String>,
    pub sale_number: Option<String>,
    pub kind: Option<String>,
    /// Qué cambia al registrarla, o por qué no se puede proponer sola.
    pub effect: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreditNoteDone {
    pub note: CreditNoteView,
    pub sale: SaleDetail,
    /// Lo que cambió, en frases.
    pub changes: Vec<String>,
}

fn pesos(n: i64) -> String {
    crate::insight_ops::money(n)
}

/// La venta de NÚCLEO de una factura o boleta por su folio: la emitida con NÚCLEO, la que se anotó
/// como su documento o la importada como historial (`FE-folio`). Con varias, prefiere la vigente.
pub(crate) fn sale_of_document(
    conn: &Connection,
    tipo: Option<u32>,
    folio: i64,
) -> AppResult<Option<SaleRow>> {
    let boleta = matches!(tipo, Some(39 | 41));
    let kinds = if boleta { "(39, 41)" } else { "(33, 34)" };
    let word = if boleta { "boleta%" } else { "factura%" };
    let id: Option<i64> = conn
        .query_row(
            &format!(
                "SELECT s.id FROM sales s
                  WHERE EXISTS (SELECT 1 FROM sii_documents d WHERE d.sale_id = s.id AND d.folio = ?1
                                  AND d.tipo IN {kinds} AND d.ambiente = 'produccion' AND d.estado <> 'rechazado')
                     OR EXISTS (SELECT 1 FROM external_doc_refs x WHERE x.sale_id = s.id
                                  AND trim(x.external_number) = CAST(?1 AS TEXT) AND lower(x.doc_kind) LIKE ?2)
                     OR (s.number = 'FE-' || ?1 AND ?3 = 0)
                  ORDER BY (s.commercial_state = 'anulada'), s.id DESC LIMIT 1"
            ),
            params![folio, word, boleta],
            |r| r.get(0),
        )
        .optional()?;
    Ok(match id {
        Some(id) => db::sale_by_id(conn, id)?,
        None => None,
    })
}

/// Lo rebajado antes por otras notas de la misma venta.
fn credited_before(conn: &Connection, sale_id: i64) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT coalesce(sum(total_minor), 0) FROM credit_notes WHERE sale_id = ?1 AND kind = 'descuenta'",
        [sale_id],
        |r| r.get(0),
    )?)
}

fn is_live(s: &SaleRow) -> bool {
    matches!(s.commercial_state.as_str(), "efectuada" | "cerrada")
}

/// Parte neta, exenta e IVA de una rebaja, en la proporción de la factura (sin suponer una tasa).
fn split_like(s: &SaleRow, total: i64) -> (i64, i64, i64) {
    let t = &s.totals;
    if t.total_minor <= 0 {
        return (0, total, 0);
    }
    let part = |x: i64| {
        ((total as i128 * x as i128 * 2 + t.total_minor as i128) / (2 * t.total_minor as i128))
            as i64
    };
    let tax = part(t.tax_minor);
    let exempt = part(t.exempt_minor).min(total - tax);
    (total - tax - exempt, exempt, tax)
}

impl CompanySession {
    fn credit_note_rows(
        &self,
        filter: &str,
        p: impl rusqlite::Params,
    ) -> AppResult<Vec<CreditNoteView>> {
        let conn = self.db.conn();
        let mut st = conn.prepare(&format!(
            "SELECT n.uid, n.folio, n.issue_date, s.uid, s.number, coalesce(c.name, 'Cliente ocasional'),
                    n.kind, n.total_minor, n.applied_minor, n.reason, n.source
               FROM credit_notes n JOIN sales s ON s.id = n.sale_id
               LEFT JOIN customers c ON c.id = s.customer_id
              {filter} ORDER BY n.issue_date DESC, n.folio DESC LIMIT 500"
        ))?;
        let rows = st.query_map(p, |r| {
            Ok(CreditNoteView {
                uid: r.get(0)?,
                folio: r.get(1)?,
                issue_date: r.get(2)?,
                sale_uid: r.get(3)?,
                sale_number: r.get(4)?,
                customer_name: r.get(5)?,
                kind: r.get(6)?,
                total_minor: r.get(7)?,
                applied_minor: r.get(8)?,
                reason: r.get(9)?,
                source: r.get(10)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Notas de crédito registradas: todas o las de una venta.
    pub fn credit_notes(&self, sale_uid: Option<&str>) -> AppResult<Vec<CreditNoteView>> {
        self.require("ventas.ver")?;
        match sale_uid {
            Some(u) => self.credit_note_rows("WHERE s.uid = ?1", [u]),
            None => self.credit_note_rows("", []),
        }
    }

    /// Notas de crédito que el SII ya tiene y que en NÚCLEO todavía no tienen efecto: las del
    /// Registro de Ventas importado y las emitidas con NÚCLEO y aceptadas.
    pub fn credit_notes_pending(&self) -> AppResult<Vec<CreditNoteCandidate>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let mut seen: BTreeSet<i64> = BTreeSet::new();
        let mut out = Vec::new();
        // Emitidas con NÚCLEO: la referencia está en el documento.
        {
            let mut st = conn.prepare(
                "SELECT d.folio, d.fecha, d.total_minor, d.receptor, d.xml FROM sii_documents d
                  WHERE d.tipo = 61 AND d.ambiente = 'produccion' AND d.estado IN ('aceptado', 'reparos')
                    AND NOT EXISTS (SELECT 1 FROM credit_notes n WHERE n.folio = d.folio)
                  ORDER BY d.folio",
            )?;
            let rows = st
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, Vec<u8>>(4)?,
                    ))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            for (folio, date, total, name, xml) in rows {
                let doc_ref = crate::sii_print::print_doc(&xml).ok().and_then(|d| {
                    d.referencias.into_iter().find_map(|r| {
                        let t: u32 = r.tipo.trim().parse().ok()?;
                        let f: i64 = r.folio.trim().parse().ok()?;
                        matches!(t, 33 | 34 | 39 | 41).then_some((t, f))
                    })
                });
                seen.insert(folio);
                out.extend(self.candidate(folio, date, total, Some(name), doc_ref, "nucleo")?);
            }
        }
        // Del Registro de Ventas del SII.
        {
            let mut st = conn.prepare(
                "SELECT folio, issue_date, total_minor, counterpart_name, ref_type, ref_folio FROM tax_documents
                  WHERE direction = 'venta' AND sii_type = 61 AND folio IS NOT NULL AND issue_date IS NOT NULL
                  ORDER BY issue_date, id",
            )?;
            type Row = (
                String,
                String,
                i64,
                Option<String>,
                Option<u32>,
                Option<String>,
            );
            let rows: Vec<Row> = st
                .query_map([], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                    ))
                })?
                .collect::<Result<_, _>>()?;
            for (folio, date, total, name, rt, rf) in rows {
                let Ok(folio) = folio.trim().parse::<i64>() else {
                    continue;
                };
                let done: i64 = conn.query_row(
                    "SELECT count(*) FROM credit_notes WHERE folio = ?1",
                    [folio],
                    |r| r.get(0),
                )?;
                if done > 0 || !seen.insert(folio) {
                    continue;
                }
                let doc_ref = rt.zip(rf.and_then(|f| f.trim().parse::<i64>().ok()));
                out.extend(self.candidate(folio, date, total, name, doc_ref, "registro_sii")?);
            }
        }
        Ok(out)
    }

    /// Propone el efecto de una nota. `None`: su factura ya está anulada en NÚCLEO (nada que hacer).
    fn candidate(
        &self,
        folio: i64,
        issue_date: String,
        total: i64,
        counterpart: Option<String>,
        doc_ref: Option<(u32, i64)>,
        source: &str,
    ) -> AppResult<Option<CreditNoteCandidate>> {
        let conn = self.db.conn();
        let sale = match doc_ref {
            Some((t, f)) => sale_of_document(conn, Some(t), f)?,
            None => None,
        };
        if sale
            .as_ref()
            .is_some_and(|s| s.commercial_state == "anulada")
        {
            return Ok(None);
        }
        let (kind, effect) = match (&sale, doc_ref) {
            (Some(s), Some((_, f))) if is_live(s) => {
                let left = s.totals.total_minor - credited_before(conn, s.id)?;
                let due = (s.totals.total_minor - s.paid_minor).max(0);
                if total >= s.totals.total_minor {
                    (
                        Some("anula"),
                        format!(
                            "anula la factura {f} ({}): la venta queda anulada{}{}",
                            s.number,
                            if due > 0 {
                                format!(" y deja de deberse {}", pesos(due))
                            } else {
                                String::new()
                            },
                            if s.paid_minor > 0 {
                                format!(
                                    ". Tiene cobros anotados por {}, que también se anulan: si ese dinero llegó, primero pasa el cobro a la venta que corresponda",
                                    pesos(s.paid_minor)
                                )
                            } else {
                                String::new()
                            }
                        ),
                    )
                } else if total > left {
                    (
                        None,
                        format!(
                            "rebaja más de lo que queda de la factura {f} ({}): revisa el monto",
                            s.number
                        ),
                    )
                } else {
                    (
                        Some("descuenta"),
                        format!(
                            "rebaja {} de la factura {f} ({}): quedaría debiendo {}",
                            pesos(total),
                            s.number,
                            pesos((due - total).max(0))
                        ),
                    )
                }
            }
            (Some(s), _) => (None, format!("su venta {} no está confirmada", s.number)),
            (None, Some((t, f))) => (
                None,
                format!(
                    "corrige {} {f}, que no está en NÚCLEO",
                    if matches!(t, 39 | 41) {
                        "la boleta"
                    } else {
                        "la factura"
                    }
                ),
            ),
            (None, None) => (
                None,
                "el registro no dice qué factura corrige: indícala al registrarla".into(),
            ),
        };
        Ok(Some(CreditNoteCandidate {
            folio,
            issue_date,
            total_minor: total,
            counterpart,
            ref_type: doc_ref.map(|r| r.0),
            ref_folio: doc_ref.map(|r| r.1),
            source: source.into(),
            sale_uid: sale.as_ref().map(|s| s.uid.clone()),
            sale_number: sale.as_ref().map(|s| s.number.clone()),
            kind: kind.map(String::from),
            effect,
        }))
    }

    /// Registra una nota de crédito y su efecto en la venta. Una sola vez por folio.
    pub fn register_credit_note(&mut self, input: &CreditNoteInput) -> AppResult<CreditNoteDone> {
        self.require("ventas.anular")?;
        if input.folio <= 0 {
            return Err(AppError::Validation(
                "falta el folio de la nota de crédito".into(),
            ));
        }
        let date = parse_date("la fecha de la nota de crédito", &input.issue_date)?;
        if date > local_today(self.db.conn())? {
            return Err(AppError::Validation(
                "la fecha de la nota de crédito no puede ser futura".into(),
            ));
        }
        let reason = opt_text(&input.reason, 300, "el motivo")?;
        if let Some(prev) = self
            .credit_note_rows("WHERE n.folio = ?1", [input.folio])?
            .pop()
        {
            return Err(AppError::Validation(format!(
                "la nota de crédito {} ya está registrada en {}",
                prev.folio, prev.sale_number
            )));
        }
        let s = match (
            input.sale_uid.as_deref().filter(|u| !u.is_empty()),
            input.invoice_folio,
        ) {
            (Some(u), _) => self.sale_row(u)?,
            (None, Some(f)) => sale_of_document(self.db.conn(), Some(33), f)?
                .ok_or_else(|| AppError::NotFound(format!("la venta de la factura {f}")))?,
            (None, None) => {
                return Err(AppError::Validation(
                    "indica qué factura corrige: su folio o su venta".into(),
                ));
            }
        };
        if s.commercial_state != "anulada" && !is_live(&s) {
            return Err(AppError::Validation(format!(
                "{} no está confirmada: una nota de crédito corrige una factura emitida",
                s.number
            )));
        }
        let conn = self.db.conn();
        if crate::guide_ops::is_guide_sale(conn, s.id)? {
            return Err(AppError::Validation(format!(
                "{} es una guía de despacho: la nota de crédito corrige su factura",
                s.number
            )));
        }
        let full = s.totals.total_minor;
        let total = input.total_minor.unwrap_or(full);
        let before = credited_before(conn, s.id)?;
        if total <= 0 || total > full {
            return Err(AppError::Validation(format!(
                "el total de la nota debe estar entre $1 y el de la factura ({})",
                pesos(full)
            )));
        }
        let voids = total == full;
        if !voids && s.commercial_state == "anulada" {
            return Err(AppError::Validation(format!(
                "{} ya está anulada: solo se le enlaza la nota de crédito que la anuló, por su total",
                s.number
            )));
        }
        if !voids && total > full - before {
            return Err(AppError::Validation(format!(
                "con las notas anteriores ya se rebajaron {}: quedan {}",
                pesos(before),
                pesos(full - before)
            )));
        }
        let emitted: i64 = conn.query_row(
            "SELECT count(*) FROM sii_documents WHERE tipo = ?1 AND folio = ?2 AND ambiente = 'produccion'",
            params![NC, input.folio],
            |r| r.get(0),
        )?;
        let listed: i64 = conn.query_row(
            "SELECT count(*) FROM tax_documents WHERE direction = 'venta' AND sii_type = ?1 AND trim(folio) = CAST(?2 AS TEXT)",
            params![NC, input.folio],
            |r| r.get(0),
        )?;
        let source = if emitted > 0 {
            "nucleo"
        } else if listed > 0 {
            "registro_sii"
        } else {
            "manual"
        };
        let now = now_utc();
        let user_id = self.user_id();
        let user = self.actor_name()?;
        let label = format!(
            "Nota de crédito N° {} del {}{}",
            input.folio,
            crate::digest_ops::dmy(&date),
            reason
                .as_deref()
                .map(|r| format!(": {r}"))
                .unwrap_or_default()
        );
        let tx = self.db.conn_mut().transaction()?;
        let mut changes = Vec::new();
        let mut applied = 0;
        let (net, exempt, tax);
        if voids {
            (net, exempt, tax) = (
                s.totals.net_minor,
                s.totals.exempt_minor,
                s.totals.tax_minor,
            );
            if s.commercial_state == "anulada" {
                changes.push(format!(
                    "{} ya estaba anulada: quedó enlazada con la nota",
                    s.number
                ));
            } else {
                applied = (full - s.paid_minor).max(0);
                let texts = void_sale_in(&tx, &s, &label, true, user_id, &user, &now)?;
                changes.push(format!("{} quedó anulada por la nota de crédito", s.number));
                if applied > 0 {
                    changes.push(format!("deja de deberse {}", pesos(applied)));
                }
                changes.extend(texts.into_iter().skip(1));
            }
        } else {
            (net, exempt, tax) = split_like(&s, total);
            // Rebaja lo que falta por cobrar, del vencimiento más antiguo al más nuevo.
            let open: Vec<(i64, i64)> = {
                let mut st = tx.prepare(
                    "SELECT id, amount_minor - paid_minor FROM receivables
                      WHERE sale_id = ?1 AND status = 'abierta' AND amount_minor > paid_minor ORDER BY due_date, id",
                )?;
                st.query_map([s.id], |r| Ok((r.get(0)?, r.get(1)?)))?
                    .collect::<Result<_, _>>()?
            };
            for (id, due) in open {
                let take = due.min(total - applied);
                if take <= 0 {
                    break;
                }
                tx.execute(
                    "UPDATE receivables SET paid_minor = paid_minor + ?2,
                        status = CASE WHEN paid_minor + ?2 >= amount_minor THEN 'pagada' ELSE status END
                      WHERE id = ?1",
                    params![id, take],
                )?;
                applied += take;
            }
            let covered = (s.paid_minor + applied).min(full);
            if applied > 0 {
                db::set_payment(
                    &tx,
                    s.id,
                    covered,
                    payment_str(sales_state::payment_state(full, covered)),
                    &now,
                )?;
            }
            changes.push(format!(
                "{} baja {}: ahora deben {}",
                s.number,
                pesos(total),
                pesos(full - covered)
            ));
            if applied < total {
                changes.push(format!(
                    "ya estaba pagada: {} quedan a favor del cliente (devuélvelos o descuéntalos de otra venta)",
                    pesos(total - applied)
                ));
            }
        }
        let uid = uuid::Uuid::now_v7().to_string();
        tx.execute(
            "INSERT INTO credit_notes (uid, folio, issue_date, sale_id, kind, net_minor, exempt_minor, tax_minor,
                total_minor, applied_minor, reason, source, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                uid,
                input.folio,
                date,
                s.id,
                if voids { "anula" } else { "descuenta" },
                net,
                exempt,
                tax,
                total,
                applied,
                reason,
                source,
                user_id,
                now
            ],
        )?;
        log(
            &tx,
            &user,
            "venta.nota_credito",
            "venta",
            &s.uid,
            &format!("{label} por {}: {}", pesos(total), changes.join("; ")),
            reason.as_deref(),
        )?;
        tx.commit()?;
        let note = self
            .credit_note_rows("WHERE n.uid = ?1", [&uid])?
            .pop()
            .ok_or_else(|| AppError::NotFound("la nota de crédito".into()))?;
        Ok(CreditNoteDone {
            note,
            sale: self.sale(&s.uid)?,
            changes,
        })
    }
}
