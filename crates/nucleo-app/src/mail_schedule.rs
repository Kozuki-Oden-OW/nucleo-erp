//! Correos programados: la persona revisa el correo (por ejemplo, el aviso de despacho con su
//! factura) y elige la hora; NÚCLEO lo guarda tal cual —texto y adjuntos— y lo envía solo desde la
//! casilla de la empresa cuando llega la hora.
//!
//! El envío lo hace la vuelta de tareas automáticas mientras NÚCLEO está abierto con el negocio,
//! aunque la pantalla esté bloqueada: el correo ya lo aprobó quien lo programó, y queda en el registro
//! a su nombre («usuario (programado)»). Si NÚCLEO estuvo cerrado a esa hora, sale al abrirlo; si
//! pasaron más de [`MAX_LATE_HOURS`] horas, no sale y queda «vencido» para que la persona decida.

use crate::company::CompanySession;
use crate::mail_ops::{MailAttachment, MailDraft, OutgoingMail};
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

/// Horas de atraso después de las cuales un correo programado ya no sale solo.
pub const MAX_LATE_HOURS: i64 = 24;
/// Hasta cuántos días adelante se puede programar.
pub const MAX_AHEAD_DAYS: i64 = 60;

#[derive(Debug, Clone, Serialize)]
pub struct ScheduledMail {
    pub uid: String,
    pub kind: String,
    pub to_addr: String,
    pub subject: String,
    pub customer_name: Option<String>,
    pub reference: Option<String>,
    /// Hora de envío (UTC, RFC 3339).
    pub send_at: String,
    /// "programado", "enviado", "fallido", "cancelado" o "vencido".
    pub status: String,
    pub error: Option<String>,
    pub created_by: String,
    pub created_at: String,
    pub sent_at: Option<String>,
    pub attachments: Vec<String>,
}

/// Un correo programado que ya toca: el mensaje listo y su identificador para registrar el resultado.
#[derive(Debug, Clone)]
pub struct DueMail {
    pub id: i64,
    pub created_by: String,
    pub mail: OutgoingMail,
}

fn parse_when(s: &str) -> AppResult<OffsetDateTime> {
    OffsetDateTime::parse(s.trim(), &Rfc3339).map_err(|_| {
        AppError::Validation(
            "la hora de envío no se entiende: usa fecha y hora con zona (ej. 2026-12-09T08:37:00-03:00)"
                .into(),
        )
    })
}

fn utc_text(t: OffsetDateTime) -> String {
    t.to_offset(time::UtcOffset::UTC)
        .replace_nanosecond(0)
        .unwrap_or(t)
        .format(&Rfc3339)
        .unwrap_or_default()
}

impl CompanySession {
    /// Programa un correo ya revisado: se valida y se arma igual que al enviarlo ahora (destinatario,
    /// permisos de Claude, adjuntos) y se guarda para que salga a la hora `send_at` (RFC 3339 con
    /// zona horaria).
    pub fn mail_schedule(&mut self, d: &MailDraft, send_at: &str) -> AppResult<ScheduledMail> {
        let user = self.actor_name()?;
        let when = parse_when(send_at)?;
        let now = OffsetDateTime::now_utc();
        if when < now - time::Duration::minutes(1) {
            return Err(AppError::Validation(
                "esa hora ya pasó: elige una hora futura (o envíalo ahora)".into(),
            ));
        }
        if when > now + time::Duration::days(MAX_AHEAD_DAYS) {
            return Err(AppError::Validation(format!(
                "se puede programar hasta {MAX_AHEAD_DAYS} días adelante"
            )));
        }
        // Lo que programa el agente tiene que caer dentro del horario de envío del negocio.
        self.agent_hours_at(&utc_text(when))?;
        let m = self.mail_plan(d)?;
        // Programarlo gasta la aprobación igual que enviarlo ahora.
        self.out_used("correo", &crate::agent_policy::mail_out_hash(d))?;
        let uid = uuid::Uuid::now_v7().to_string();
        let ts = now_utc();
        let conn = self.db.conn();
        conn.execute(
            "INSERT INTO scheduled_mails (uid, kind, to_addr, subject, body, customer_id, ref, send_at, created_by, created_at,
                from_addr, in_reply_to, sii_xmls)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
            params![uid, m.draft.kind, m.draft.to, m.draft.subject, m.draft.body, m.customer_id, m.draft.reference, utc_text(when), user, ts, m.draft.from, m.draft.in_reply_to,
                Some(&m.draft.sii_xmls).filter(|v| !v.is_empty()).and_then(|v| serde_json::to_string(v).ok())],
        )?;
        let id = conn.last_insert_rowid();
        for a in &m.attachments {
            conn.execute(
                "INSERT INTO scheduled_mail_files (mail_id, name, data) VALUES (?1, ?2, ?3)",
                params![id, a.name, a.data],
            )?;
        }
        log(
            conn,
            &user,
            "create",
            "correo_programado",
            &uid,
            &format!(
                "Programó el correo «{}» a {} para {}",
                m.draft.subject,
                m.draft.to,
                utc_text(when)
            ),
            None,
        )?;
        self.scheduled_by_uid(&uid)
    }

    fn scheduled_where(
        &self,
        filter: &str,
        p: impl rusqlite::Params,
    ) -> AppResult<Vec<ScheduledMail>> {
        let conn = self.db.conn();
        let mut st = conn.prepare(&format!(
            "SELECT m.id, m.uid, m.kind, m.to_addr, m.subject, c.name, m.ref, m.send_at, m.status, m.error,
                    m.created_by, m.created_at, m.sent_at
             FROM scheduled_mails m LEFT JOIN customers c ON c.id = m.customer_id {filter}"
        ))?;
        let rows = st
            .query_map(p, |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    ScheduledMail {
                        uid: r.get(1)?,
                        kind: r.get(2)?,
                        to_addr: r.get(3)?,
                        subject: r.get(4)?,
                        customer_name: r.get(5)?,
                        reference: r.get(6)?,
                        send_at: r.get(7)?,
                        status: r.get(8)?,
                        error: r.get(9)?,
                        created_by: r.get(10)?,
                        created_at: r.get(11)?,
                        sent_at: r.get(12)?,
                        attachments: Vec::new(),
                    },
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut files =
            conn.prepare("SELECT name FROM scheduled_mail_files WHERE mail_id = ?1 ORDER BY id")?;
        let mut out = Vec::new();
        for (id, mut m) in rows {
            m.attachments = files
                .query_map([id], |r| r.get(0))?
                .collect::<Result<Vec<String>, _>>()?;
            out.push(m);
        }
        Ok(out)
    }

    fn scheduled_by_uid(&self, uid: &str) -> AppResult<ScheduledMail> {
        self.scheduled_where("WHERE m.uid = ?1", [uid])?
            .pop()
            .ok_or_else(|| AppError::NotFound("el correo programado".into()))
    }

    /// Correos programados: los pendientes primero (por hora) y, con `all`, también los ya resueltos
    /// de los últimos 30 días.
    pub fn mail_scheduled(&self, all: bool) -> AppResult<Vec<ScheduledMail>> {
        self.require("ventas.ver")?;
        let mut out =
            self.scheduled_where("WHERE m.status = 'programado' ORDER BY m.send_at, m.id", [])?;
        if all {
            out.extend(self.scheduled_where(
                "WHERE m.status <> 'programado' AND m.created_at >= datetime('now', '-30 day')
                 ORDER BY m.id DESC LIMIT 200",
                [],
            )?);
        }
        Ok(out)
    }

    /// Cancela un correo programado que aún no sale.
    pub fn mail_cancel_scheduled(&mut self, uid: &str) -> AppResult<ScheduledMail> {
        self.require("ventas.ver")?;
        let user = self.actor_name()?;
        let m = self.scheduled_by_uid(uid)?;
        if m.status != "programado" {
            return Err(AppError::Validation(format!(
                "ese correo ya no está programado (está {})",
                m.status
            )));
        }
        let conn = self.db.conn();
        conn.execute(
            "UPDATE scheduled_mails SET status = 'cancelado' WHERE uid = ?1 AND status = 'programado'",
            [uid],
        )?;
        log(
            conn,
            &user,
            "update",
            "correo_programado",
            uid,
            &format!(
                "Canceló el correo programado «{}» a {}",
                m.subject, m.to_addr
            ),
            None,
        )?;
        self.scheduled_by_uid(uid)
    }

    /// Los correos programados que ya tocan, listos para enviar. No exige una sesión iniciada: los
    /// aprobó quien los programó. Los atrasados más de [`MAX_LATE_HOURS`] horas quedan «vencidos».
    /// Sin casilla configurada no sale nada (quedan programados).
    pub fn mail_due(&mut self) -> AppResult<Vec<DueMail>> {
        let cfg = self.mail_config()?;
        if !cfg.configured() {
            return Ok(Vec::new());
        }
        let conn = self.db.conn();
        let now = OffsetDateTime::now_utc();
        let late = utc_text(now - time::Duration::hours(MAX_LATE_HOURS));
        conn.execute(
            "UPDATE scheduled_mails SET status = 'vencido',
                error = 'NÚCLEO estuvo cerrado a la hora programada'
             WHERE status = 'programado' AND send_at < ?1",
            [&late],
        )?;
        let mut st = conn.prepare(
            "SELECT m.id, m.kind, m.to_addr, m.subject, m.body, m.customer_id, m.ref, m.created_by, c.uid,
                    m.from_addr, m.in_reply_to, m.sii_xmls
             FROM scheduled_mails m LEFT JOIN customers c ON c.id = m.customer_id
             WHERE m.status = 'programado' AND m.send_at <= ?1 ORDER BY m.send_at, m.id LIMIT 20",
        )?;
        let rows = st
            .query_map([utc_text(now)], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    MailDraft {
                        kind: r.get(1)?,
                        to: r.get(2)?,
                        subject: r.get(3)?,
                        body: r.get(4)?,
                        customer_uid: r.get(8)?,
                        reference: r.get(6)?,
                        // La casilla de salida y el hilo con que se programó (D-CORREO-ENTRADA-03).
                        from: r.get(9)?,
                        in_reply_to: r.get(10)?,
                        sii_xmls: r
                            .get::<_, Option<String>>(11)?
                            .and_then(|j| serde_json::from_str(&j).ok())
                            .unwrap_or_default(),
                        ..Default::default()
                    },
                    r.get::<_, Option<i64>>(5)?,
                    r.get::<_, String>(7)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let mut files = conn.prepare(
            "SELECT name, data FROM scheduled_mail_files WHERE mail_id = ?1 ORDER BY id",
        )?;
        let mut out = Vec::new();
        for (id, draft, customer_id, created_by) in rows {
            let signature = self.signature_of(&created_by)?;
            let attachments = files
                .query_map([id], |r| {
                    Ok(MailAttachment {
                        name: r.get(0)?,
                        data: r.get(1)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            out.push(DueMail {
                id,
                created_by,
                mail: OutgoingMail {
                    // Si la casilla ya no existe, sale de la principal: mejor eso que no enviarlo.
                    cfg: cfg
                        .clone()
                        .sending_from(draft.from.as_deref())
                        .unwrap_or_else(|_| cfg.clone()),
                    draft,
                    customer_id,
                    attachments,
                    signature,
                },
            });
        }
        Ok(out)
    }

    /// Registra el resultado de un correo programado: en el registro de correos (a nombre de quien
    /// lo programó) y en el propio correo programado.
    pub fn mail_due_done(&mut self, due: &DueMail, result: &Result<(), String>) -> AppResult<()> {
        let user = format!("{} (programado)", due.created_by);
        self.mail_record_as(&due.mail, result, &user)?;
        let (status, error) = match result {
            Ok(()) => ("enviado", None),
            Err(e) => ("fallido", Some(e.clone())),
        };
        self.db.conn().execute(
            "UPDATE scheduled_mails SET status = ?2, error = ?3, sent_at = ?4 WHERE id = ?1",
            params![due.id, status, error, now_utc()],
        )?;
        Ok(())
    }

    /// Cuántos correos programados hay pendientes (para avisar al cerrar NÚCLEO).
    pub fn mail_scheduled_pending(&self) -> AppResult<i64> {
        Ok(self
            .db
            .conn()
            .query_row(
                "SELECT count(*) FROM scheduled_mails WHERE status = 'programado'",
                [],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0))
    }
}
