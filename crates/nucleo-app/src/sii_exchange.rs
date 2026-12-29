//! La factura llega al cliente: el XML a su casilla de intercambio y lo que él registra en el SII
//! (D-SII-13).
//!
//! Enviar un documento al SII no se lo entrega al cliente. El receptor electrónico lo recibe por
//! correo, en un sobre (`EnvioDTE`) dirigido a su RUT, en la casilla que tiene para eso. Muchos
//! organismos del Estado reclaman solos en el SII la factura cuyo XML no les llega a tiempo, y una
//! factura reclamada no se paga: se anula con nota de crédito y se emite otra.
//!
//! - Con la casilla anotada en la ficha del cliente, NÚCLEO envía el XML solo apenas el SII acepta
//!   el documento (dentro del horario de envío del negocio, cualquier día: la casilla es de una
//!   máquina).
//! - Sin casilla, y si la venta cita una orden de compra de Mercado Público, avisa que falta.
//! - Consulta en el SII si el cliente aceptó o reclamó cada factura.

use crate::company::CompanySession;
use crate::desk_ops::doc_short_name;
use crate::mail_ops::{MailDraft, OutgoingMail, split_addrs, valid_email};
use crate::sales_ops::log;
use crate::sii_ops::{SiiCredentials, SiiDocument, SiiHttp, get_token, signed_from_xml};
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use nucleo_dte::envio::{Caratula, envio_dte};
use nucleo_dte::sii::{self, Ambiente, EventoReceptor};
use rusqlite::{Connection, OptionalExtension, params};

/// Documentos que se le entregan al cliente: facturas y las notas que las corrigen.
const TIPOS: &str = "33, 34, 56, 61";
/// Desde su última novedad, cuántos días sigue «por enviar» un documento sin entregar.
const DIAS_POR_ENVIAR: i64 = 10;
/// Cuántos días después de aceptado lo envía NÚCLEO solo. Más tarde decide la persona: puede que el
/// cliente ya lo haya reclamado.
const DIAS_SOLO: i64 = 3;
/// Días en que se le pregunta al SII por lo que registró el cliente, y cada cuántas horas.
const DIAS_RECLAMO: i64 = 20;
const HORAS_RECLAMO: i64 = 6;

/// Un documento por el que se le pregunta al SII.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaimAsk {
    pub id: i64,
    pub tipo: u16,
    pub folio: u64,
}

/// Lo que respondió el SII por un documento.
pub type ClaimAnswer = (ClaimAsk, Result<Vec<EventoReceptor>, String>);

/// Pregunta al SII, con un solo ingreso, qué registró el receptor de cada documento. Solo consulta.
pub fn check_claims(
    http: &dyn SiiHttp,
    cred: &SiiCredentials,
    docs: &[ClaimAsk],
) -> AppResult<Vec<ClaimAnswer>> {
    if docs.is_empty() {
        return Ok(Vec::new());
    }
    let cert = cred.certificate()?;
    let token = get_token(http, cred.ambiente, &cert)?;
    let cookie = format!("TOKEN={token}");
    let url = cred.ambiente.claims_url();
    let mut out = Vec::new();
    for d in docs {
        let body = sii::claims_request(&cred.rut_emisor, d.tipo, d.folio)?;
        let answer = http
            .post(
                &url,
                "text/xml; charset=utf-8",
                &[("SOAPAction", "\"\""), ("Cookie", &cookie)],
                body.as_bytes(),
            )
            .and_then(|r| sii::parse_claims(&r).map_err(|e| e.to_string()));
        out.push((d.clone(), answer));
    }
    // Si no respondió por ninguno, el problema es la conexión y no los documentos.
    if out.iter().all(|(_, r)| r.is_err())
        && let Some((_, Err(e))) = out.first()
    {
        return Err(AppError::Validation(format!(
            "no se pudo consultar si los clientes aceptaron o reclamaron: {e}"
        )));
    }
    Ok(out)
}

/// Orden de compra de Mercado Público («1000001-12-AG26»): la compra un organismo del Estado.
pub(crate) fn is_public_order(folio: &str) -> bool {
    let p: Vec<&str> = folio.trim().split('-').collect();
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    let kind = |s: &str| {
        s.len() == 4
            && s.bytes().take(2).all(|b| b.is_ascii_alphabetic())
            && s.bytes().skip(2).all(|b| b.is_ascii_digit())
    };
    matches!(p.as_slice(), [a, b, c] if digits(a) && digits(b) && kind(c))
}

fn rut_sql(col: &str) -> String {
    format!("upper(replace(replace(replace({col}, '.', ''), '-', ''), ' ', ''))")
}

/// Casilla para el XML del cliente de un documento: la de su venta o la de la ficha con su RUT.
fn casilla(conn: &Connection, id: i64) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(
            &format!(
                "SELECT c.dte_email FROM sii_documents d JOIN customers c
                    ON c.id = (SELECT customer_id FROM sales s WHERE s.id = d.sale_id)
                    OR {} = {}
                  WHERE d.id = ?1 AND coalesce(c.dte_email, '') <> ''
                  ORDER BY c.id = (SELECT customer_id FROM sales s WHERE s.id = d.sale_id) DESC, c.id DESC
                  LIMIT 1",
                rut_sql("c.rut"),
                rut_sql("d.receptor_rut")
            ),
            [id],
            |r| r.get(0),
        )
        .optional()?
        .flatten())
}

/// Órdenes de compra que cita la venta de un documento.
fn orders(conn: &Connection, id: i64) -> AppResult<Vec<String>> {
    let mut st = conn.prepare_cached(
        "SELECT trim(json_extract(r.value, '$.folio')) FROM sii_documents d
           JOIN sales s ON s.id = d.sale_id, json_each(s.terms_json, '$.references') r
          WHERE d.id = ?1 AND s.terms_json IS NOT NULL AND json_extract(r.value, '$.kind') = '801'",
    )?;
    let rows = st.query_map([id], |r| r.get::<_, Option<String>>(0))?;
    Ok(rows
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .flatten()
        .filter(|f| !f.is_empty())
        .collect())
}

/// Completa cada documento con su casilla y si le falta entregarse al cliente. Necesita que ya se
/// sepa qué nota de crédito lo anula (`credit_note_ops::relate`).
pub(crate) fn exchange_info(conn: &Connection, docs: &mut [SiiDocument]) -> AppResult<()> {
    for d in docs.iter_mut() {
        if d.ambiente != Ambiente::Produccion || !matches!(d.tipo, 33 | 34 | 52 | 56 | 61) {
            continue;
        }
        d.xml_to = casilla(conn, d.id)?;
        let voided = d
            .related
            .as_deref()
            .is_some_and(|r| r.starts_with("ANULADA"));
        d.xml_needed = d.tipo != 52
            && matches!(d.estado.as_str(), "aceptado" | "reparos")
            && d.xml_sent_at.is_none()
            && d.claim.is_none()
            && !voided
            && (d.xml_to.is_some() || orders(conn, d.id)?.iter().any(|o| is_public_order(o)));
    }
    Ok(())
}

fn doc_words(d: &SiiDocument) -> String {
    format!("{} {}", doc_short_name(d.tipo.into()), d.folio)
}

/// Cómo queda en el registro de correos la entrega de un documento.
fn reference(d: &SiiDocument) -> String {
    format!("XML {}", doc_words(d))
}

fn dmy(iso: &str) -> String {
    match iso.get(..10) {
        Some(d) => format!("{}-{}-{}", &d[8..10], &d[5..7], &d[..4]),
        None => iso.to_string(),
    }
}

impl CompanySession {
    fn exchange_docs(
        &self,
        filter: &str,
        p: impl rusqlite::Params,
        limit: i64,
    ) -> AppResult<Vec<SiiDocument>> {
        let mut docs = self.sii_documents_where(filter, p, limit)?;
        crate::credit_note_ops::relate(self.db.conn(), &mut docs)?;
        exchange_info(self.db.conn(), &mut docs)?;
        Ok(docs)
    }

    pub(crate) fn exchange_doc(&self, id: i64) -> AppResult<SiiDocument> {
        self.exchange_docs("WHERE id = ?1", params![id], 1)?
            .pop()
            .ok_or_else(|| AppError::NotFound("el documento tributario".into()))
    }

    /// Sobre `EnvioDTE` de un documento, dirigido al RUT del cliente y firmado: lo que espera su
    /// casilla de intercambio. Devuelve el nombre del archivo y su contenido.
    pub fn sii_client_envelope(&self, id: i64) -> AppResult<(String, Vec<u8>)> {
        self.require("ventas.ver")?;
        let d = self
            .sii_documents_where("WHERE id = ?1", params![id], 1)?
            .pop()
            .ok_or_else(|| AppError::NotFound("el documento tributario".into()))?;
        let name = doc_words(&d);
        if d.ambiente != Ambiente::Produccion {
            return Err(AppError::Validation(format!(
                "{name} es un documento de prueba (certificación): no se le envía al cliente"
            )));
        }
        if !matches!(d.estado.as_str(), "aceptado" | "reparos") {
            return Err(AppError::Validation(format!(
                "{name} todavía no está aceptada por el SII: el XML se le envía al cliente después"
            )));
        }
        if matches!(d.tipo, 39 | 41) {
            return Err(AppError::Validation(
                "las boletas no se envían a una casilla de intercambio".into(),
            ));
        }
        let c = self.sii_row()?;
        let cred = self.sii_credentials(&c)?;
        let fecha = c
            .resolucion_fecha
            .clone()
            .ok_or_else(|| AppError::Validation("anota la fecha de resolución del SII".into()))?;
        let car = Caratula {
            rut_emisor: cred.rut_emisor.clone(),
            rut_envia: cred.rut_envia.clone(),
            rut_receptor: d.receptor_rut.clone(),
            fecha_resolucion: fecha,
            numero_resolucion: c.resolucion_numero.unwrap_or(0),
        };
        let doc = signed_from_xml(&self.sii_document_xml(id)?)?;
        let xml = envio_dte(&car, &[doc], &cred.certificate()?, &self.sii_now()?)?;
        Ok((format!("EnvioDTE-{}-{}.xml", d.tipo, d.folio), xml))
    }

    /// Correo con el XML de un documento para la casilla del cliente, listo para revisar.
    pub fn sii_xml_draft(&self, id: i64) -> AppResult<MailDraft> {
        self.require("ventas.ver")?;
        let d = self.exchange_doc(id)?;
        let (empresa, firma) = self.mail_firma()?;
        let rut = self.business()?.rut.unwrap_or_default();
        let mut body = format!(
            "Adjuntamos el XML de {} N° {}, emitida el {} a {} (RUT {}) por {}.",
            d.tipo_nombre.to_lowercase(),
            d.folio,
            dmy(&d.fecha),
            d.receptor,
            d.receptor_rut,
            crate::mail_ops::clp(d.total_minor)
        );
        let oc = orders(self.db.conn(), id)?;
        if !oc.is_empty() {
            body.push_str(&format!("\nOrden de compra: {}.", oc.join(", ")));
        }
        body.push_str(&format!("\n\n{firma}"));
        // Solo se enlaza la ficha si la venta es de ese mismo RUT (el correo queda en su historial).
        let customer_uid: Option<String> = self
            .db
            .conn()
            .query_row(
                "SELECT c.uid FROM sii_documents d JOIN sales s ON s.id = d.sale_id
                   JOIN customers c ON c.id = s.customer_id WHERE d.id = ?1",
                [id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(MailDraft {
            kind: "otro".into(),
            to: d.xml_to.clone().unwrap_or_default(),
            subject: format!(
                "XML {} N° {} · {empresa}{}",
                d.tipo_nombre.to_lowercase(),
                d.folio,
                if rut.is_empty() {
                    String::new()
                } else {
                    format!(" · RUT {rut}")
                }
            ),
            body,
            customer_uid,
            reference: Some(reference(&d)),
            sii_xmls: vec![id],
            ..Default::default()
        })
    }

    /// Anota en la ficha del cliente de un documento la casilla para el XML (vacía = sin casilla).
    pub fn sii_set_casilla(&mut self, id: i64, emails: &str) -> AppResult<SiiDocument> {
        self.require("clientes.editar")?;
        let list = split_addrs(&emails.to_lowercase());
        if let Some(bad) = list.iter().find(|e| !valid_email(e)) {
            return Err(AppError::Validation(format!(
                "la casilla para el XML no es un correo válido: {bad}"
            )));
        }
        for e in &list {
            self.reject_own_email(Some(e), None)?;
        }
        let user = self.actor_name()?;
        let conn = self.db.conn();
        let found: Option<(i64, String, String)> = conn
            .query_row(
                &format!(
                    "SELECT c.id, c.uid, c.name FROM sii_documents d JOIN customers c
                        ON c.id = (SELECT customer_id FROM sales s WHERE s.id = d.sale_id)
                        OR {} = {}
                      WHERE d.id = ?1
                      ORDER BY c.id = (SELECT customer_id FROM sales s WHERE s.id = d.sale_id) DESC, c.id DESC
                      LIMIT 1",
                    rut_sql("c.rut"),
                    rut_sql("d.receptor_rut")
                ),
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let (cid, uid, name) = found.ok_or_else(|| {
            AppError::Validation(
                "ese documento no tiene un cliente en NÚCLEO: créalo con su RUT para guardar su casilla"
                    .into(),
            )
        })?;
        let value = Some(list.join(", ")).filter(|v| !v.is_empty());
        conn.execute(
            "UPDATE customers SET dte_email = ?2 WHERE id = ?1",
            params![cid, value],
        )?;
        log(
            conn,
            &user,
            "cliente.editar",
            "cliente",
            &uid,
            &format!(
                "Casilla para el XML de {name}: {}",
                value.as_deref().unwrap_or("sin casilla")
            ),
            None,
        )?;
        self.exchange_doc(id)
    }

    /// Documentos aceptados que al cliente todavía no le llegan: los que tienen casilla anotada y
    /// los de una orden de compra de Mercado Público.
    pub fn sii_xml_waiting(&self) -> AppResult<Vec<SiiDocument>> {
        self.require("ventas.ver")?;
        Ok(self
            .exchange_docs(
                &format!(
                    "WHERE ambiente = 'produccion' AND estado IN ('aceptado', 'reparos')
                       AND tipo IN ({TIPOS}) AND xml_sent_at IS NULL
                       AND julianday(updated_at) >= julianday('now') - {DIAS_POR_ENVIAR}"
                ),
                [],
                200,
            )?
            .into_iter()
            .filter(|d| d.xml_needed)
            .collect())
    }

    /// Facturas que el cliente reclamó en el SII y siguen vigentes: hay que anularlas con nota de
    /// crédito y emitir otra.
    pub fn sii_claimed(&self) -> AppResult<Vec<SiiDocument>> {
        self.require("ventas.ver")?;
        Ok(self
            .exchange_docs(
                "WHERE ambiente = 'produccion' AND claim_code IN ('RCD', 'RFP', 'RFT')",
                [],
                200,
            )?
            .into_iter()
            .filter(|d| {
                !d.related
                    .as_deref()
                    .is_some_and(|r| r.starts_with("ANULADA"))
            })
            .collect())
    }

    /// Los XML que NÚCLEO envía solo ahora: recién aceptados y con casilla anotada, dentro del
    /// horario de envío. Si uno falló, se reintenta media hora después.
    pub(crate) fn sii_xml_due(&self) -> AppResult<Vec<OutgoingMail>> {
        if !self.can("ventas.ver") || !self.mail_config_public()?.0 {
            return Ok(Vec::new());
        }
        let conn = self.db.conn();
        // La casilla es de una máquina: importa la hora, no si es día hábil.
        let hhmm: String =
            conn.query_row("SELECT strftime('%H:%M', 'now', 'localtime')", [], |r| {
                r.get(0)
            })?;
        let mut hours = self.agent_policy()?.hours;
        hours.weekdays_only = false;
        if !hours.open_at(&hhmm, 1) {
            return Ok(Vec::new());
        }
        let docs = self.exchange_docs(
            &format!(
                "WHERE ambiente = 'produccion' AND estado IN ('aceptado', 'reparos')
                   AND tipo IN ({TIPOS}) AND xml_sent_at IS NULL
                   AND julianday(updated_at) >= julianday('now') - {DIAS_SOLO}"
            ),
            [],
            100,
        )?;
        let mut out = Vec::new();
        for d in docs.iter().filter(|d| d.xml_needed && d.xml_to.is_some()) {
            let failed: i64 = conn.query_row(
                "SELECT count(*) FROM email_log WHERE ref = ?1 AND status = 'fallido'
                    AND julianday(sent_at) >= julianday('now') - 0.5 / 24",
                [reference(d)],
                |r| r.get(0),
            )?;
            // Uno ya programado sale a su hora: no se envía dos veces.
            let queued: i64 = conn.query_row(
                "SELECT count(*) FROM scheduled_mails m, json_each(m.sii_xmls) j
                  WHERE m.status = 'programado' AND m.sii_xmls IS NOT NULL AND j.value = ?1",
                [d.id],
                |r| r.get(0),
            )?;
            if failed > 0 || queued > 0 {
                continue;
            }
            // Si no se puede armar (falta el certificado, por ejemplo), sigue en «por enviar».
            if let Ok(m) = self
                .sii_xml_draft(d.id)
                .and_then(|m| self.mail_plan_ungated(&m))
            {
                out.push(m);
            }
            if out.len() == 10 {
                break;
            }
        }
        Ok(out)
    }

    /// El correo salió: cada documento cuyo XML llevaba queda entregado, con fecha y casilla.
    pub(crate) fn sii_xml_sent(&self, ids: &[i64], to: &str) -> AppResult<()> {
        for id in ids {
            self.db.conn().execute(
                "UPDATE sii_documents SET xml_sent_at = ?2, xml_sent_to = ?3 WHERE id = ?1",
                params![id, now_utc(), to],
            )?;
        }
        Ok(())
    }

    /// Por qué documentos preguntarle al SII: los indicados o, sin indicar, las facturas recientes
    /// que nadie ha reclamado y que no se consultan hace unas horas.
    pub fn sii_claims_plan(
        &self,
        ids: Option<&[i64]>,
    ) -> AppResult<(SiiCredentials, Vec<ClaimAsk>)> {
        self.require("ventas.ver")?;
        let c = self.sii_row()?;
        let mut cred = self.sii_credentials(&c)?;
        cred.ambiente = Ambiente::Produccion;
        let conn = self.db.conn();
        let row = |r: &rusqlite::Row<'_>| {
            Ok(ClaimAsk {
                id: r.get(0)?,
                tipo: r.get(1)?,
                folio: r.get::<_, i64>(2)? as u64,
            })
        };
        let base = "SELECT id, tipo, folio FROM sii_documents
             WHERE ambiente = 'produccion' AND tipo IN (33, 34) AND estado IN ('aceptado', 'reparos')";
        let docs = match ids {
            Some(ids) => {
                let mut out = Vec::new();
                for id in ids {
                    out.push(
                        conn.query_row(&format!("{base} AND id = ?1"), [id], row)
                            .optional()?
                            .ok_or_else(|| {
                                AppError::Validation(
                                    "solo se consulta por facturas que el SII ya aceptó".into(),
                                )
                            })?,
                    );
                }
                out
            }
            None => {
                let mut st = conn.prepare(&format!(
                    "{base} AND coalesce(claim_code, '') NOT IN ('RCD', 'RFP', 'RFT')
                       AND julianday(updated_at) >= julianday('now') - {DIAS_RECLAMO}
                       AND (claim_checked_at IS NULL
                            OR julianday(claim_checked_at) < julianday('now') - {HORAS_RECLAMO} / 24.0)
                     ORDER BY claim_checked_at IS NOT NULL, claim_checked_at, id DESC LIMIT 25"
                ))?;
                st.query_map([], row)?.collect::<Result<Vec<_>, _>>()?
            }
        };
        Ok((cred, docs))
    }

    /// Anota lo que respondió el SII. Devuelve las facturas que aparecen reclamadas por primera vez.
    pub fn sii_claims_apply(&mut self, answers: &[ClaimAnswer]) -> AppResult<Vec<SiiDocument>> {
        self.require("ventas.ver")?;
        let user = self.actor_name()?;
        let now = now_utc();
        let mut fresh = Vec::new();
        for (d, r) in answers {
            let conn = self.db.conn();
            let Ok(events) = r else {
                continue;
            };
            // Manda el reclamo; si no hay, el último acuse.
            let event = events
                .iter()
                .find(|e| e.es_reclamo())
                .or_else(|| events.iter().rev().find(|e| e.codigo == "ERM"))
                .or_else(|| events.iter().rev().find(|e| e.codigo == "ACD"));
            let before: Option<String> = conn.query_row(
                "SELECT claim_code FROM sii_documents WHERE id = ?1",
                [d.id],
                |r| r.get(0),
            )?;
            conn.execute(
                "UPDATE sii_documents SET claim_checked_at = ?2, claim_code = ?3, claim_text = ?4,
                        claim_at = ?5 WHERE id = ?1",
                params![
                    d.id,
                    now,
                    event.map(|e| e.codigo.clone()),
                    event.map(|e| e.glosa.clone()),
                    event.map(|e| e.fecha.clone())
                ],
            )?;
            if let Some(e) = event.filter(|e| e.es_reclamo())
                && before.as_deref() != Some(e.codigo.as_str())
            {
                log(
                    conn,
                    &user,
                    "update",
                    "sii",
                    &format!("{}-{}", d.tipo, d.folio),
                    &format!("El cliente reclamó en el SII: {} ({})", e.glosa, e.fecha),
                    None,
                )?;
                fresh.push(d.id);
            }
        }
        fresh.into_iter().map(|id| self.exchange_doc(id)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::is_public_order;

    #[test]
    fn reconoce_una_orden_de_mercado_publico() {
        for ok in ["1000001-12-AG26", "45-514-CM20", " 2001-34-SE26 "] {
            assert!(is_public_order(ok), "{ok}");
        }
        for no in ["ABC-0001", "4500012345", "12-34-5678", "1-2-A", "", "50001"] {
            assert!(!is_public_order(no), "{no}");
        }
    }
}
