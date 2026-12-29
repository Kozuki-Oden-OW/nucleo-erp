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

use crate::customer_balance::{By, VoidMoney};
use crate::sales_ops::{
    SaleDetail, local_today, log, opt_text, parse_date, payment_str, void_sale_in,
};
use crate::{AppError, AppResult, CompanySession};
use nucleo_db::now_utc;
use nucleo_db::sales::{self as db, SaleRow};
use nucleo_domain::sales_state;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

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
    /// Qué pasa con lo que el cliente ya pagó. Obligatorio si la nota anula una venta con cobros; si
    /// la rebaja estando pagada, sin decirlo queda a favor del cliente (D-SALDO-01).
    pub money: Option<VoidMoney>,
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
    /// Documento que corrige: tipo (33 factura, 34 exenta, 39/41 boleta) y folio.
    pub ref_type: Option<u32>,
    pub ref_folio: Option<i64>,
    /// Estado en el SII: "firmado", "enviado", "aceptado", "reparos" o "rechazado" si se emitió con
    /// NÚCLEO; "registro" si está en el Registro de Ventas; vacío si solo se anotó a mano.
    pub sii_status: Option<String>,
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
    /// Igual que en `CreditNoteView`.
    pub sii_status: Option<String>,
    /// Razón que lleva la nota («anula factura por…»).
    pub reason: Option<String>,
    /// El SII ya la aceptó (o está en su registro): se puede registrar. Antes de eso no tiene efecto.
    pub ready: bool,
    /// Lo cobrado de la venta que la nota anula: al registrarla hay que decir qué pasa con él.
    pub paid_minor: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreditNoteDone {
    pub note: CreditNoteView,
    pub sale: SaleDetail,
    /// Lo que cambió, en frases.
    pub changes: Vec<String>,
}

/// Diferencia que se explica por redondeo al calcular el IVA (en pesos): la nota corrige el total.
const ROUNDING: i64 = 5;
fn whole(total: i64, full: i64) -> bool {
    (total - full).abs() <= ROUNDING.min(full / 100)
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

/// Lo que dice una nota de crédito emitida con NÚCLEO: qué documento corrige y por qué.
fn note_reference(xml: &[u8]) -> (Option<(u32, i64)>, Option<String>) {
    let Ok(d) = crate::sii_print::print_doc(xml) else {
        return (None, None);
    };
    let mut why = None;
    for r in d.referencias {
        let (Ok(t), Ok(f)) = (r.tipo.trim().parse::<u32>(), r.folio.trim().parse::<i64>()) else {
            continue;
        };
        if matches!(t, 33 | 34 | 39 | 41) {
            why = r.razon.filter(|x| !x.trim().is_empty());
            return (Some((t, f)), why);
        }
    }
    (None, why)
}

/// Documento tributario de una venta: tipo y folio con que lo conoce el SII.
fn document_of_sale(conn: &Connection, sale_id: i64) -> AppResult<Option<(u32, i64)>> {
    let own: Option<(u32, i64)> = conn
        .query_row(
            "SELECT tipo, folio FROM sii_documents WHERE sale_id = ?1 AND tipo IN (33, 34, 39, 41)
                AND ambiente = 'produccion' AND estado <> 'rechazado' ORDER BY id DESC LIMIT 1",
            [sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if own.is_some() {
        return Ok(own);
    }
    let ext: Option<(Option<String>, Option<String>)> = conn
        .query_row(
            "SELECT doc_kind, external_number FROM external_doc_refs WHERE sale_id = ?1",
            [sale_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((kind, Some(n))) = ext
        && let Ok(f) = n.trim().parse::<i64>()
    {
        let k = kind.unwrap_or_default().to_lowercase();
        let t = match (k.starts_with("boleta"), k.contains("exenta")) {
            (true, true) => 41,
            (true, false) => 39,
            (false, true) => 34,
            (false, false) => 33,
        };
        return Ok(k
            .starts_with("boleta")
            .then_some((t, f))
            .or_else(|| k.starts_with("factura").then_some((t, f))));
    }
    let number: String =
        conn.query_row("SELECT number FROM sales WHERE id = ?1", [sale_id], |r| {
            r.get(0)
        })?;
    Ok(number
        .strip_prefix("FE-")
        .and_then(|f| f.parse().ok())
        .map(|f| (33, f)))
}

/// Estado en el SII de una nota de crédito por su folio y el documento que corrige.
type NoteSii = (Option<String>, Option<(u32, i64)>, Option<String>);
fn note_in_sii(conn: &Connection, folio: i64) -> AppResult<NoteSii> {
    let own: Option<(String, Vec<u8>)> = conn
        .query_row(
            "SELECT estado, xml FROM sii_documents WHERE tipo = ?1 AND folio = ?2 AND ambiente = 'produccion'",
            params![NC, folio],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((estado, xml)) = own {
        let (doc, why) = note_reference(&xml);
        return Ok((Some(estado), doc, why));
    }
    let listed: Option<(Option<u32>, Option<String>)> = conn
        .query_row(
            "SELECT ref_type, ref_folio FROM tax_documents
              WHERE direction = 'venta' AND sii_type = ?1 AND trim(folio) = CAST(?2 AS TEXT) LIMIT 1",
            params![NC, folio],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    Ok(match listed {
        Some((t, f)) => (
            Some("registro".into()),
            t.zip(f.and_then(|f| f.trim().parse().ok())),
            None,
        ),
        None => (None, None, None),
    })
}

/// «la factura 603», «la boleta 12».
fn doc_words(t: u32, folio: i64) -> String {
    match t {
        34 => format!("la factura exenta {folio}"),
        39 | 41 => format!("la boleta {folio}"),
        _ => format!("la factura {folio}"),
    }
}

/// Anota en cada documento su relación: la nota de crédito que lo anula o rebaja y, en una nota, el
/// documento que corrige y su venta. Así una factura anulada no se ve como vigente.
pub(crate) fn relate(conn: &Connection, docs: &mut [crate::sii_ops::SiiDocument]) -> AppResult<()> {
    /// Documento corregido → (folio de la nota, total, estado, ambiente).
    type Notes = BTreeMap<(String, u32, i64), Vec<(i64, i64, String)>>;
    let mut notes: Notes = BTreeMap::new();
    {
        let mut st = conn.prepare(
            "SELECT folio, total_minor, estado, ambiente, xml FROM sii_documents
              WHERE tipo = 61 AND estado <> 'rechazado' ORDER BY folio",
        )?;
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, Vec<u8>>(4)?,
            ))
        })?;
        for row in rows {
            let (folio, total, estado, ambiente, xml) = row?;
            if let (Some((t, f)), _) = note_reference(&xml) {
                notes
                    .entry((ambiente, t, f))
                    .or_default()
                    .push((folio, total, estado));
            }
        }
    }
    let status = |e: &str| match e {
        "firmado" => ", sin enviar al SII",
        "enviado" => ", esperando al SII",
        _ => "",
    };
    for d in docs.iter_mut() {
        let amb = d.ambiente.as_str().to_string();
        let folio = d.folio as i64;
        if d.tipo as u32 == NC {
            let Some(((_, t, f), _)) = notes
                .iter()
                .find(|((a, _, _), v)| *a == amb && v.iter().any(|n| n.0 == folio))
            else {
                continue;
            };
            let sale = if amb == "produccion" {
                sale_of_document(conn, Some(*t), *f)?
            } else {
                None
            };
            d.related = Some(format!(
                "corrige {}{}",
                doc_words(*t, *f),
                sale.map(|s| format!(
                    " ({}{})",
                    s.number,
                    if s.commercial_state == "anulada" {
                        ", anulada"
                    } else {
                        ""
                    }
                ))
                .unwrap_or_default()
            ));
            continue;
        }
        if !matches!(d.tipo, 33 | 34 | 39 | 41) {
            continue;
        }
        let mut found: Vec<(i64, i64, String)> = notes
            .get(&(amb.clone(), d.tipo as u32, folio))
            .cloned()
            .unwrap_or_default();
        // Las emitidas en el portal del SII, registradas en NÚCLEO.
        if amb == "produccion" {
            let mut st = conn.prepare_cached(
                "SELECT n.folio, n.total_minor FROM credit_notes n JOIN sii_documents x ON x.sale_id = n.sale_id
                  WHERE x.id = ?1",
            )?;
            for row in st.query_map([d.id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
                let (n, total) = row?;
                if !found.iter().any(|x| x.0 == n) {
                    found.push((n, total, "aceptado".into()));
                }
            }
        }
        if found.is_empty() {
            continue;
        }
        d.related = Some(
            found
                .iter()
                .map(|(n, total, e)| {
                    if *total >= d.total_minor {
                        format!("ANULADA por la nota de crédito N° {n}{}", status(e))
                    } else {
                        format!(
                            "rebajada en {} por la nota de crédito N° {n}{}",
                            pesos(*total),
                            status(e)
                        )
                    }
                })
                .collect::<Vec<_>>()
                .join("; "),
        );
    }
    Ok(())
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
                    n.kind, n.total_minor, n.applied_minor, n.reason, n.source, n.sale_id
               FROM credit_notes n JOIN sales s ON s.id = n.sale_id
               LEFT JOIN customers c ON c.id = s.customer_id
              {filter} ORDER BY n.issue_date DESC, n.folio DESC LIMIT 500"
        ))?;
        let rows = st.query_map(p, |r| {
            Ok((
                r.get::<_, i64>(11)?,
                CreditNoteView {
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
                    ref_type: None,
                    ref_folio: None,
                    sii_status: None,
                },
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (sale_id, mut n) = row?;
            let (status, doc, why) = note_in_sii(conn, n.folio)?;
            let doc = match doc {
                Some(d) => Some(d),
                None => document_of_sale(conn, sale_id)?,
            };
            n.sii_status = status;
            n.ref_type = doc.map(|d| d.0);
            n.ref_folio = doc.map(|d| d.1);
            n.reason = n.reason.or(why);
            out.push(n);
        }
        Ok(out)
    }

    /// Notas de crédito registradas: todas o las de una venta.
    pub fn credit_notes(&self, sale_uid: Option<&str>) -> AppResult<Vec<CreditNoteView>> {
        self.require("ventas.ver")?;
        match sale_uid {
            Some(u) => self.credit_note_rows("WHERE s.uid = ?1", [u]),
            None => self.credit_note_rows("", []),
        }
    }

    /// Notas de crédito que todavía no tienen efecto en NÚCLEO: las emitidas con NÚCLEO, en el
    /// estado del SII en que estén (sin importar nada), y las del Registro de Ventas importado.
    /// Solo una aceptada se registra (`ready`).
    pub fn credit_notes_pending(&self) -> AppResult<Vec<CreditNoteCandidate>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let mut seen: BTreeSet<i64> = BTreeSet::new();
        let mut out = Vec::new();
        // Emitidas con NÚCLEO: la referencia está en el documento.
        {
            let mut st = conn.prepare(
                "SELECT d.folio, d.fecha, d.total_minor, d.receptor, d.xml, d.estado FROM sii_documents d
                  WHERE d.tipo = 61 AND d.ambiente = 'produccion'
                    AND coalesce(d.glosa, '') <> ?1
                    AND NOT EXISTS (SELECT 1 FROM credit_notes n WHERE n.folio = d.folio)
                  ORDER BY d.folio",
            )?;
            let rows = st
                .query_map([crate::sale_correct::GLOSA_DESCARTADO], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, Vec<u8>>(4)?,
                        r.get::<_, String>(5)?,
                    ))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            for (folio, date, total, name, xml, estado) in rows {
                let (doc_ref, why) = note_reference(&xml);
                seen.insert(folio);
                let mut c = self.candidate(folio, date, total, Some(name), doc_ref, "nucleo")?;
                c.ready = c.ready && matches!(estado.as_str(), "aceptado" | "reparos");
                c.reason = why;
                if !matches!(estado.as_str(), "aceptado" | "reparos") {
                    c.effect = match estado.as_str() {
                        "rechazado" => {
                            "el SII la rechazó: no tiene efecto. Hay que emitirla de nuevo".into()
                        }
                        "firmado" => format!(
                            "está timbrada y falta enviarla al SII; cuando la acepte, {}",
                            c.effect
                        ),
                        _ => format!(
                            "está enviada y el SII todavía no responde; cuando la acepte, {}",
                            c.effect
                        ),
                    };
                }
                c.sii_status = Some(estado);
                out.push(c);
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
                let mut c = self.candidate(folio, date, total, name, doc_ref, "registro_sii")?;
                c.sii_status = Some("registro".into());
                out.push(c);
            }
        }
        Ok(out)
    }

    /// Propone el efecto de una nota.
    fn candidate(
        &self,
        folio: i64,
        issue_date: String,
        total: i64,
        counterpart: Option<String>,
        doc_ref: Option<(u32, i64)>,
        source: &str,
    ) -> AppResult<CreditNoteCandidate> {
        let conn = self.db.conn();
        let sale = match doc_ref {
            Some((t, f)) => sale_of_document(conn, Some(t), f)?,
            None => None,
        };
        let (kind, effect) = match (&sale, doc_ref) {
            (Some(s), Some((t, f))) if s.commercial_state == "anulada" => (
                whole(total, s.totals.total_minor).then_some("anula"),
                format!(
                    "anula {}: su venta {} ya está anulada en NÚCLEO, solo falta enlazarla",
                    doc_words(t, f),
                    s.number
                ),
            ),
            (Some(s), Some((_, f))) if is_live(s) => {
                let left = s.totals.total_minor - credited_before(conn, s.id)?;
                let due = (s.totals.total_minor - s.paid_minor).max(0);
                if total >= s.totals.total_minor || whole(total, s.totals.total_minor) {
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
                                    ". Tiene {} cobrados: hay que decir qué pasa con ese dinero",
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
                format!("corrige {}, que no está en NÚCLEO", doc_words(t, f)),
            ),
            (None, None) => (
                None,
                "el registro no dice qué factura corrige: indícala al registrarla".into(),
            ),
        };
        Ok(CreditNoteCandidate {
            folio,
            issue_date,
            total_minor: total,
            counterpart,
            ref_type: doc_ref.map(|r| r.0),
            ref_folio: doc_ref.map(|r| r.1),
            source: source.into(),
            sale_uid: sale.as_ref().map(|s| s.uid.clone()),
            sale_number: sale.as_ref().map(|s| s.number.clone()),
            paid_minor: match (&sale, kind) {
                (Some(s), Some("anula")) if is_live(s) => s.paid_minor,
                _ => 0,
            },
            kind: kind.map(String::from),
            effect,
            sii_status: None,
            reason: None,
            // Una rebaja de una venta que ya está anulada no cambia nada: no se propone.
            ready: kind.is_some()
                || sale
                    .as_ref()
                    .is_none_or(|s| s.commercial_state != "anulada"),
        })
    }

    /// Enlaza con su venta las notas de crédito aceptadas cuya venta ya estaba anulada en NÚCLEO: no
    /// cambia montos, stock ni cobros, solo deja la relación factura ↔ nota ↔ venta a la vista. Se
    /// hace solo al abrir la empresa y al recibir el estado del SII.
    pub fn link_voided_credit_notes(&mut self) -> AppResult<usize> {
        // (folio, fecha, total, documento que corrige, motivo, origen)
        type Note = (i64, String, i64, (u32, i64), Option<String>, &'static str);
        let mut notes: Vec<Note> = Vec::new();
        {
            let conn = self.db.conn();
            let mut st = conn.prepare(
                "SELECT folio, fecha, total_minor, xml FROM sii_documents d
                  WHERE tipo = 61 AND ambiente = 'produccion' AND estado IN ('aceptado', 'reparos')
                    AND NOT EXISTS (SELECT 1 FROM credit_notes n WHERE n.folio = d.folio)
                  ORDER BY folio",
            )?;
            for row in st.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, Vec<u8>>(3)?,
                ))
            })? {
                let (folio, date, total, xml) = row?;
                if let (Some(doc), why) = note_reference(&xml) {
                    notes.push((folio, date, total, doc, why, "nucleo"));
                }
            }
            let mut st = conn.prepare(
                "SELECT CAST(trim(folio) AS INTEGER), issue_date, total_minor, ref_type, CAST(trim(ref_folio) AS INTEGER)
                   FROM tax_documents t
                  WHERE direction = 'venta' AND sii_type = 61 AND issue_date IS NOT NULL
                    AND ref_type IS NOT NULL AND ref_folio IS NOT NULL
                    AND NOT EXISTS (SELECT 1 FROM credit_notes n WHERE n.folio = CAST(trim(t.folio) AS INTEGER))
                    AND NOT EXISTS (SELECT 1 FROM sii_documents d WHERE d.tipo = 61 AND d.ambiente = 'produccion'
                                       AND d.folio = CAST(trim(t.folio) AS INTEGER))
                  ORDER BY 1",
            )?;
            for row in st.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, u32>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            })? {
                let (folio, date, total, t, f) = row?;
                if folio > 0 && f > 0 {
                    notes.push((folio, date, total, (t, f), None, "registro_sii"));
                }
            }
        }
        let now = now_utc();
        let mut n = 0;
        for (folio, date, total, (t, f), why, source) in notes {
            let Some(s) = sale_of_document(self.db.conn(), Some(t), f)? else {
                continue;
            };
            if s.commercial_state != "anulada" || !whole(total, s.totals.total_minor) {
                continue;
            }
            let tx = self.db.conn_mut().transaction()?;
            tx.execute(
                "INSERT INTO credit_notes (uid, folio, issue_date, sale_id, kind, net_minor, exempt_minor, tax_minor,
                    total_minor, applied_minor, reason, source, created_by, created_at)
                 VALUES (?1, ?2, ?3, ?4, 'anula', ?5, ?6, ?7, ?8, 0, ?9, ?11, NULL, ?10)",
                params![
                    uuid::Uuid::now_v7().to_string(),
                    folio,
                    date,
                    s.id,
                    s.totals.net_minor,
                    s.totals.exempt_minor,
                    total - s.totals.net_minor - s.totals.exempt_minor,
                    total,
                    why,
                    now,
                    source
                ],
            )?;
            log(
                &tx,
                "NÚCLEO",
                "venta.nota_credito",
                "venta",
                &s.uid,
                &format!(
                    "Enlazada con la nota de crédito N° {folio}, que anula {}",
                    doc_words(t, f)
                ),
                None,
            )?;
            tx.commit()?;
            n += 1;
        }
        Ok(n)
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
        // Unos pesos de diferencia son redondeo: la nota es por el total.
        let total = match input.total_minor {
            Some(t) if !whole(t, full) => t,
            _ => full,
        };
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
        let (sii_status, _, why) = note_in_sii(conn, input.folio)?;
        let source = match sii_status.as_deref() {
            Some("firmado") => {
                return Err(AppError::Validation(format!(
                    "la nota de crédito {} está timbrada y falta enviarla al SII: se registra cuando la acepte",
                    input.folio
                )));
            }
            Some("enviado") => {
                return Err(AppError::Validation(format!(
                    "el SII todavía no responde por la nota de crédito {}: consulta su estado y regístrala cuando la acepte",
                    input.folio
                )));
            }
            Some("rechazado") => {
                return Err(AppError::Validation(format!(
                    "el SII rechazó la nota de crédito {}: no corrige nada",
                    input.folio
                )));
            }
            Some("registro") => "registro_sii",
            Some(_) => "nucleo",
            None => "manual",
        };
        let reason = reason.or(why);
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
                let texts = void_sale_in(
                    &tx,
                    &s,
                    &label,
                    true,
                    input.money.as_ref(),
                    user_id,
                    &user,
                    &now,
                )?;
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
            // Si ya estaba pagada, lo que sobra sale de sus cobros y queda como saldo del cliente.
            let mut credit = 0;
            if applied < total {
                let money = input.money.clone().unwrap_or(VoidMoney {
                    fate: "a_favor".into(),
                    to_sale_uid: None,
                });
                if !matches!(money.fate.as_str(), "devolver" | "a_favor") {
                    return Err(AppError::Validation(
                        "lo que el cliente pagó de más se devuelve o queda a su favor".into(),
                    ));
                }
                let today = local_today(&tx)?;
                let by = By {
                    user_id,
                    user: &user,
                    today: &today,
                    now: &now,
                };
                credit = crate::customer_balance::release_from_sale(
                    &tx,
                    &s,
                    total - applied,
                    &money.fate,
                    &label,
                    &by,
                )?;
                // La nota cubre en la venta lo que esos cobros dejaron de pagar.
                let mut cover = credit;
                let open: Vec<(i64, i64)> = {
                    let mut st = tx.prepare(
                        "SELECT id, amount_minor - paid_minor FROM receivables
                          WHERE sale_id = ?1 AND status = 'abierta' AND amount_minor > paid_minor ORDER BY due_date, id",
                    )?;
                    st.query_map([s.id], |r| Ok((r.get(0)?, r.get(1)?)))?
                        .collect::<Result<_, _>>()?
                };
                for (id, due) in open {
                    let take = due.min(cover);
                    if take <= 0 {
                        break;
                    }
                    tx.execute(
                        "UPDATE receivables SET paid_minor = paid_minor + ?2,
                            status = CASE WHEN paid_minor + ?2 >= amount_minor THEN 'pagada' ELSE status END
                          WHERE id = ?1",
                        params![id, take],
                    )?;
                    cover -= take;
                }
                changes.push(if money.fate == "devolver" {
                    format!("ya estaba pagada: {} por devolver al cliente", pesos(total - applied))
                } else {
                    format!(
                        "ya estaba pagada: {} quedan a favor del cliente (devuélvelos o descuéntalos de otra venta)",
                        pesos(total - applied)
                    )
                });
                if credit < total - applied {
                    changes.push(format!(
                        "{} sin saldo que usar: su cobro no está anotado en NÚCLEO",
                        pesos(total - applied - credit)
                    ));
                }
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
            changes.insert(
                0,
                format!(
                    "{} baja {}: ahora deben {}",
                    s.number,
                    pesos(total),
                    pesos(full - covered)
                ),
            );
            applied += credit;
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
