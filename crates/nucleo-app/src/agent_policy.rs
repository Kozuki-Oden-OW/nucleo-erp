//! Política del agente y bandeja de aprobaciones (Fase 1, tarea 1.3b, y Fase 5).
//!
//! Tres piezas que deciden **cuándo el agente necesita el «sí» de la persona**:
//!
//! - **Política del negocio** (`agente.politica`): por cada tipo de salida hacia terceros (correo,
//!   WhatsApp, cobranza, compra) dice si NÚCLEO le pregunta a la persona cuando lo pide el agente.
//!   Hay tres perfiles de fábrica («prudente», «equilibrado», «autónomo») y uno a medida. Incluye la
//!   **pausa general**: con ella puesta ningún agente actúa y ninguna misión avanza.
//! - **Compuerta de salida** ([`CompanySession::out_gate`]): la comprueba la operación misma antes
//!   de armar lo que sale. Si el agente la pide y la política pregunta, exige una aprobación
//!   vigente para **esos mismos datos** (huella), de un solo uso.
//! - **Bandeja** (`agent_approval_requests`): lo que una misión deja esperando. La persona decide en
//!   una zona de la pantalla que el agente no puede pulsar; el backend además rechaza la decisión
//!   si llega durante una llamada del agente.
//!
//! Enviar al SII no depende de esta política: siempre pide el aviso del sistema (`agentic.rs`).

use crate::agentic::{ApprovalAsk, approval_hash};
use crate::collect_ops::CollectItem;
use crate::company::CompanySession;
use crate::insight_ops::money;
use crate::mail_ops::MailDraft;
use crate::wsp_ops::WspDraft;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;

/// Lo que sale del negocio hacia un tercero y puede pedir el «sí» de la persona.
pub const OUT_KINDS: [&str; 4] = ["correo", "whatsapp", "cobranza", "compra"];
/// Perfiles de autonomía. Los tres primeros son de fábrica; «personalizado» es lo que arma la persona.
pub const PROFILES: [&str; 4] = ["prudente", "equilibrado", "autonomo", "personalizado"];
const POLICY_KEY: &str = "agente.politica";
/// Días que una solicitud espera en la bandeja antes de vencer.
pub const REQUEST_DAYS: i64 = 7;
/// Minutos que vale una aprobación dada en la bandeja para que la misión la use.
pub const INBOX_GRANT_MINUTES: i64 = 60;
const MAX_DETAIL: usize = 4000;

/// Qué pregunta cada perfil de fábrica. «Prudente» pregunta todo; «equilibrado» deja salir sola la
/// cobranza (un recordatorio con plantilla fija y tope por ronda); «autónomo» no pregunta nada de
/// esto (lo irreversible, como enviar al SII, se sigue aprobando siempre).
fn preset(profile: &str) -> Option<BTreeMap<String, bool>> {
    let ask = |correo, whatsapp, cobranza, compra| {
        BTreeMap::from([
            ("correo".to_string(), correo),
            ("whatsapp".to_string(), whatsapp),
            ("cobranza".to_string(), cobranza),
            ("compra".to_string(), compra),
        ])
    };
    match profile {
        "prudente" => Some(ask(true, true, true, true)),
        "equilibrado" => Some(ask(true, true, false, true)),
        "autonomo" => Some(ask(false, false, false, false)),
        _ => None,
    }
}

/// Horario en que los agentes envían correos y mensajes. Fuera de él, un correo queda programado
/// para la próxima apertura y un WhatsApp espera: nadie recibe algo del negocio a las 3 de la
/// mañana porque un agente estaba trabajando. Lo que envía la persona con su mano no se toca.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct OutHours {
    pub enabled: bool,
    /// «HH:MM», hora del computador.
    pub from: String,
    pub to: String,
    /// Solo de lunes a viernes.
    pub weekdays_only: bool,
}

impl Default for OutHours {
    fn default() -> Self {
        Self {
            enabled: true,
            from: "08:30".into(),
            to: "18:00".into(),
            weekdays_only: false,
        }
    }
}

fn hhmm_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[2] == b':'
        && s[..2].parse::<u8>().is_ok_and(|h| h < 24)
        && s[3..].parse::<u8>().is_ok_and(|m| m < 60)
}

impl OutHours {
    pub fn valid(&self) -> bool {
        hhmm_ok(&self.from) && hhmm_ok(&self.to) && self.from < self.to
    }

    /// ¿Se puede enviar a esta hora? `weekday`: 0 = domingo … 6 = sábado (como SQLite).
    pub fn open_at(&self, hhmm: &str, weekday: u8) -> bool {
        if !self.enabled || !self.valid() {
            return true;
        }
        let day_ok = !self.weekdays_only || (1..=5).contains(&weekday);
        day_ok && hhmm >= self.from.as_str() && hhmm < self.to.as_str()
    }

    /// Cuántos días faltan para la próxima apertura (0 = hoy más tarde) si ahora está cerrado.
    pub fn days_to_open(&self, hhmm: &str, weekday: u8) -> Option<u8> {
        if self.open_at(hhmm, weekday) {
            return None;
        }
        let day_ok = |w: u8| !self.weekdays_only || (1..=5).contains(&w);
        if day_ok(weekday) && hhmm < self.from.as_str() {
            return Some(0);
        }
        (1..=7).find(|d| day_ok((weekday + d) % 7))
    }
}

/// La política del negocio para el agente.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AgentPolicy {
    /// Pausa general: ningún agente actúa y ninguna misión avanza.
    pub paused: bool,
    /// «prudente», «equilibrado», «autonomo» o «personalizado».
    pub profile: String,
    /// Por tipo de salida: `true` = NÚCLEO le pregunta a la persona cuando lo pide el agente.
    pub ask: BTreeMap<String, bool>,
    /// La dejó la actualización con lo que regía antes (nadie la ha tocado todavía).
    pub inherited: bool,
    /// Horario en que los agentes envían.
    pub hours: OutHours,
    pub updated_by: Option<String>,
    pub updated_at: Option<String>,
}

impl Default for AgentPolicy {
    fn default() -> Self {
        Self {
            paused: false,
            profile: "prudente".into(),
            ask: preset("prudente").unwrap_or_default(),
            inherited: false,
            hours: OutHours::default(),
            updated_by: None,
            updated_at: None,
        }
    }
}

impl AgentPolicy {
    /// ¿Se le pregunta a la persona por este tipo de salida? Un tipo desconocido se pregunta.
    pub fn asks(&self, kind: &str) -> bool {
        self.ask.get(kind).copied().unwrap_or(true)
    }

    fn normalized(mut self) -> Self {
        if !PROFILES.contains(&self.profile.as_str()) {
            self.profile = "personalizado".into();
        }
        self.ask.retain(|k, _| OUT_KINDS.contains(&k.as_str()));
        for k in OUT_KINDS {
            self.ask.entry(k.to_string()).or_insert(true);
        }
        self
    }
}

/// Lo que la persona puede cambiar de la política.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct AgentPolicyInput {
    pub profile: String,
    /// Solo con el perfil «personalizado».
    pub ask: BTreeMap<String, bool>,
    /// Horario de envío de los agentes; sin él, queda como está.
    pub hours: Option<OutHours>,
}

/// Una solicitud de la bandeja, como la ve la persona.
#[derive(Debug, Clone, Serialize)]
pub struct ApprovalRequest {
    pub id: i64,
    pub at: String,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub origin: String,
    pub agent: Option<String>,
    pub mission_id: Option<i64>,
    pub step_id: Option<i64>,
    pub requested_by: String,
    /// "pendiente", "aprobada", "rechazada", "vencida" o "anulada".
    pub status: String,
    pub decided_by: Option<String>,
    pub decided_at: Option<String>,
    pub note: Option<String>,
    pub expires_at: String,
}

/// Datos de una solicitud nueva (la arma el backend, no el agente).
pub(crate) struct NewRequest<'a> {
    pub kind: &'a str,
    pub title: &'a str,
    pub detail: &'a str,
    pub hash: &'a str,
    pub origin: &'a str,
    pub agent: Option<&'a str>,
    pub mission_id: Option<i64>,
    pub step_id: Option<i64>,
}

/// Permiso que debe tener quien aprueba: aprobar es hacerlo.
pub fn kind_permission(kind: &str) -> &'static str {
    match kind {
        "correo" | "cobranza" => "ventas.ver",
        "whatsapp" => "ventas.crear",
        "compra" => "compras.crear",
        _ => "config.editar",
    }
}

fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
    }
}

fn after(minutes: i64) -> String {
    (time::OffsetDateTime::now_utc() + time::Duration::minutes(minutes))
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_default()
}

/* ───────────────────────── Huellas de lo que sale ───────────────────────── */

/// Huella de un correo: otro destinatario, otro texto u otro adjunto es otra huella.
pub fn mail_out_hash(d: &MailDraft) -> String {
    let files: Vec<(String, String)> = d
        .files
        .iter()
        .map(|f| (f.folder.clone(), f.file.clone()))
        .collect();
    // El PDF de un documento tributario lo arma la interfaz: la huella lleva también su contenido,
    // para que lo aprobado sea ese archivo y no otro con el mismo número.
    let sii: Vec<(i64, String)> = d
        .sii_pdfs
        .iter()
        .map(|p| (p.sii_doc_id, approval_hash("pdf", &json!(p.pdf_base64))))
        .collect();
    approval_hash(
        "correo",
        &json!({
            "kind": d.kind,
            "to": d.to.trim().to_lowercase(),
            "subject": d.subject,
            "body": d.body,
            "from": d.from.as_deref().map(|f| f.trim().to_lowercase()),
            "reply": d.in_reply_to,
            "quotes": d.quote_uids,
            "files": files,
            "sii": sii,
            "xml": d.sii_xmls,
        }),
    )
}

/// Huella de un mensaje de WhatsApp.
pub fn wsp_out_hash(d: &WspDraft) -> String {
    let files: Vec<(String, String)> = d
        .files
        .iter()
        .map(|f| (f.folder.clone(), f.file.clone()))
        .collect();
    let phone: String = d.telefono.chars().filter(char::is_ascii_digit).collect();
    approval_hash(
        "whatsapp",
        &json!({
            "chat": d.chat.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase(),
            "phone": phone,
            "text": d.texto,
            "quotes": d.quote_uids,
            "files": files,
        }),
    )
}

/// Huella de una tanda de cobranza: a quiénes y por cuánto.
pub(crate) fn collect_out_hash(items: &[&CollectItem]) -> String {
    let mut rows: Vec<(String, i64)> = items
        .iter()
        .map(|i| (i.customer_uid.clone(), i.total_minor))
        .collect();
    rows.sort();
    approval_hash("cobranza", &rows)
}

/// Texto del aviso para una tanda de cobranza.
pub(crate) fn collect_ask(items: &[&CollectItem]) -> ApprovalAsk {
    let total: i64 = items.iter().map(|i| i.total_minor).sum();
    let lines: Vec<String> = items
        .iter()
        .take(25)
        .map(|i| {
            let late = if i.max_days_late > 0 {
                format!(" · {} día(s) de atraso", i.max_days_late)
            } else {
                String::new()
            };
            format!(
                "· {} ({}) · {}{late}",
                i.customer_name,
                i.email.as_deref().unwrap_or("sin correo"),
                money(i.total_minor)
            )
        })
        .collect();
    let more = if items.len() > 25 {
        format!("\n· … y {} más", items.len() - 25)
    } else {
        String::new()
    };
    let subject = format!(
        "{} recordatorio(s) de cobranza por {}",
        items.len(),
        money(total)
    );
    ApprovalAsk {
        title: "Enviar cobranza".into(),
        text: format!(
            "El agente pide ENVIAR {subject}:\n\n{}{more}\n\nCada cliente recibe un correo con sus documentos pendientes.",
            lines.join("\n")
        ),
        subject,
    }
}

impl CompanySession {
    /* ───────────────────────── Política ───────────────────────── */

    /// La política vigente. Un negocio que nadie configuró pregunta todo («prudente»).
    pub fn agent_policy(&self) -> AppResult<AgentPolicy> {
        let stored = nucleo_db::core::get_setting(self.db.conn(), POLICY_KEY)?;
        // Un ajuste ilegible no abre la puerta: vale como la política más cuidadosa.
        Ok(stored
            .and_then(|v| serde_json::from_value::<AgentPolicy>(v).ok())
            .unwrap_or_default()
            .normalized())
    }

    fn store_policy(&mut self, next: &AgentPolicy, by: &str, what: &str) -> AppResult<()> {
        let before = self.agent_policy()?;
        let tx = self.db.conn_mut().transaction()?;
        nucleo_db::core::set_setting(&tx, POLICY_KEY, &json!(next))?;
        nucleo_db::audit::append(
            &tx,
            &nucleo_db::audit::AuditEntry {
                user_name: by,
                action: "agente.politica",
                entity: "agente",
                entity_id: Some("politica"),
                before_json: Some(
                    json!({ "paused": before.paused, "profile": before.profile, "ask": before.ask })
                        .to_string(),
                ),
                after_json: Some(
                    json!({ "paused": next.paused, "profile": next.profile, "ask": next.ask, "nota": what })
                        .to_string(),
                ),
                ..Default::default()
            },
        )?;
        tx.commit()?;
        Ok(())
    }

    /// La persona elige el perfil de autonomía (o arma el suyo). El agente no puede cambiarlo.
    pub fn set_agent_policy(&mut self, input: &AgentPolicyInput) -> AppResult<AgentPolicy> {
        let actor = self.actor()?;
        actor.require("config.editar")?;
        self.person_only("cambiar cuándo el agente pide permiso")?;
        if !PROFILES.contains(&input.profile.as_str()) {
            return Err(AppError::Validation(format!(
                "perfil desconocido: {}",
                input.profile
            )));
        }
        let ask = match preset(&input.profile) {
            Some(p) => p,
            None => {
                if let Some(bad) = input.ask.keys().find(|k| !OUT_KINDS.contains(&k.as_str())) {
                    return Err(AppError::Validation(format!(
                        "tipo de salida desconocido: {bad}"
                    )));
                }
                input.ask.clone()
            }
        };
        let current = self.agent_policy()?;
        let hours = match &input.hours {
            Some(h) => {
                if !h.valid() {
                    return Err(AppError::Validation(
                        "el horario de envío va como HH:MM y la apertura es antes del cierre (por ejemplo, de 08:30 a 18:00)".into(),
                    ));
                }
                h.clone()
            }
            None => current.hours.clone(),
        };
        let next = AgentPolicy {
            paused: current.paused,
            profile: input.profile.clone(),
            ask,
            inherited: false,
            hours,
            updated_by: Some(actor.username.clone()),
            updated_at: Some(now_utc()),
        }
        .normalized();
        self.store_policy(&next, &actor.username, "perfil")?;
        Ok(next)
    }

    /// Pausa general. Ponerla se acepta siempre (también mientras el agente trabaja, igual que
    /// «Detener»); quitarla es decisión de la persona.
    pub fn agent_pause(&mut self, paused: bool) -> AppResult<AgentPolicy> {
        // El permiso es el del usuario, sin pasar por la delegación: pausar tiene que funcionar
        // siempre.
        let actor = self.actor()?;
        actor.require("config.editar")?;
        if !paused {
            self.person_only("reanudar a los agentes")?;
        }
        let mut next = self.agent_policy()?;
        if next.paused == paused {
            return Ok(next);
        }
        next.paused = paused;
        next.updated_by = Some(actor.username.clone());
        next.updated_at = Some(now_utc());
        let by = self.audit_name(&actor.username);
        self.store_policy(&next, &by, if paused { "pausa" } else { "reanuda" })?;
        Ok(next)
    }

    /// ¿Están los agentes en pausa?
    pub fn agents_paused(&self) -> AppResult<bool> {
        Ok(self.agent_policy()?.paused)
    }

    /// Si ahora está fuera del horario de envío de los agentes, cuándo abre («AAAA-MM-DD HH:MM»,
    /// hora del computador). `None` = se puede enviar ahora.
    pub fn out_hours_wait(&self) -> AppResult<Option<String>> {
        let h = self.agent_policy()?.hours;
        let (hhmm, weekday): (String, String) = self.db.conn().query_row(
            "SELECT strftime('%H:%M', 'now', 'localtime'), strftime('%w', 'now', 'localtime')",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let Some(days) = h.days_to_open(&hhmm, weekday.parse().unwrap_or(0)) else {
            return Ok(None);
        };
        let day: String = self.db.conn().query_row(
            "SELECT date('now', 'localtime', ?1)",
            [format!("+{days} days")],
            |r| r.get(0),
        )?;
        Ok(Some(format!("{day} {}", h.from)))
    }

    /// Corta lo que el agente quiere enviar **ahora** fuera del horario del negocio, con el
    /// mensaje que le dice qué hacer en vez de reintentar.
    pub fn agent_hours_guard(&self, kind: &str) -> AppResult<()> {
        let Some(opens) = self.agent_out_wait()? else {
            return Ok(());
        };
        let h = self.agent_policy()?.hours;
        Err(AppError::Validation(if kind == "correo" {
            format!(
                "fuera del horario en que los agentes envían en este negocio ({} a {}): el correo no salió. Déjalo programado para el {opens} o espera a esa hora; no lo reintentes antes",
                h.from, h.to
            )
        } else {
            format!(
                "fuera del horario en que los agentes envían en este negocio ({} a {}): no salió nada. Se puede desde el {opens}; no lo reintentes antes",
                h.from, h.to
            )
        }))
    }

    /// Lo que el agente deja programado tiene que salir dentro del horario. `when`: UTC, RFC 3339.
    pub(crate) fn agent_hours_at(&self, when: &str) -> AppResult<()> {
        if !self.agent_active() {
            return Ok(());
        }
        let h = self.agent_policy()?.hours;
        let (hhmm, weekday): (Option<String>, Option<String>) = self.db.conn().query_row(
            "SELECT strftime('%H:%M', ?1, 'localtime'), strftime('%w', ?1, 'localtime')",
            [when],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let (Some(hhmm), Some(weekday)) = (hhmm, weekday) else {
            return Ok(());
        };
        if h.open_at(&hhmm, weekday.parse().unwrap_or(0)) {
            return Ok(());
        }
        Err(AppError::Validation(format!(
            "esa hora ({hhmm}) queda fuera del horario en que los agentes envían en este negocio ({} a {}{}): elige una hora dentro del horario",
            h.from,
            h.to,
            if h.weekdays_only {
                ", de lunes a viernes"
            } else {
                ""
            }
        )))
    }

    /// ¿Se le pregunta a la persona por este tipo de salida cuando la pide el agente? (Sin mirar
    /// si ya hay una aprobación: sirve para no molestar cuando quien envía es la persona.)
    pub fn out_asks(&self, kind: &str) -> AppResult<bool> {
        self.actor()?;
        Ok(self.agent_active() && self.agent_policy()?.asks(kind))
    }

    /// Lo mismo, pero solo cuando quien envía es el agente: a la persona no se le aplica horario.
    pub fn agent_out_wait(&self) -> AppResult<Option<String>> {
        if !self.agent_active() {
            return Ok(None);
        }
        self.out_hours_wait()
    }

    /* ───────────────────────── Compuerta de salida ───────────────────────── */

    /// ¿Hay que preguntarle a la persona antes de que esto salga? Solo si lo pide el agente, la
    /// política pregunta por ese tipo de salida y no hay ya una aprobación vigente para esos datos.
    pub fn out_needs_approval(&self, kind: &str, hash: &str) -> AppResult<bool> {
        self.actor()?;
        Ok(self.agent_active()
            && self.agent_policy()?.asks(kind)
            && self.approval_open(kind, hash)?.is_none())
    }

    /// La comprueba la operación antes de armar lo que sale: sin la aprobación de la persona para
    /// estos mismos datos, lo que pide el agente no sale.
    pub(crate) fn out_gate(&self, kind: &str, hash: &str) -> AppResult<()> {
        if !self.out_needs_approval(kind, hash)? {
            return Ok(());
        }
        if crate::auth::acting_agent() == Some(true) {
            return Err(AppError::Validation(
                "esto sale del negocio y lo está pidiendo el agente desde un computador conectado a la oficina: lo envía la persona en NÚCLEO (no lo reintentes ni busques otro camino)".into(),
            ));
        }
        Err(AppError::Validation(
            "esto sale del negocio y lo está pidiendo el agente: hace falta la aprobación de la persona en el aviso de NÚCLEO (vale para este mismo texto y destinatario, una vez y por pocos minutos)".into(),
        ))
    }

    /// Marca usada la aprobación de esa salida (si la había).
    pub(crate) fn out_used(&self, kind: &str, hash: &str) -> AppResult<()> {
        self.approval_use(kind, hash)
    }

    /// Lo que se le muestra a la persona antes de enviar un correo que pide el agente, y su huella.
    pub fn out_describe_mail(&self, d: &MailDraft) -> AppResult<(ApprovalAsk, String)> {
        self.actor()?;
        let from = match d.from.as_deref().map(str::trim).filter(|f| !f.is_empty()) {
            Some(f) => f.to_lowercase(),
            None => self.mail_status()?.from_email,
        };
        let mut attach: Vec<String> = Vec::new();
        if !d.quote_uids.is_empty() {
            attach.push(format!("{} cotización(es)", d.quote_uids.len()));
        }
        if !d.sii_pdfs.is_empty() {
            attach.push(format!("{} documento(s) tributario(s)", d.sii_pdfs.len()));
        }
        if !d.sii_xmls.is_empty() {
            attach.push(format!(
                "el XML de {} documento(s) tributario(s)",
                d.sii_xmls.len()
            ));
        }
        attach.extend(d.files.iter().map(|f| f.file.clone()));
        let attach = if attach.is_empty() {
            "ninguno".to_string()
        } else {
            attach.join(", ")
        };
        let subject = format!("Correo «{}» a {}", clip(&d.subject, 80), clip(&d.to, 120));
        let text = format!(
            "El agente pide ENVIAR este correo:\n\nDe: {from}\nPara: {}\nAsunto: {}\nAdjuntos: {attach}\n\n{}",
            clip(&d.to, 300),
            clip(&d.subject, 200),
            clip(d.body.trim(), 900)
        );
        Ok((
            ApprovalAsk {
                title: "Enviar correo".into(),
                text,
                subject,
            },
            mail_out_hash(d),
        ))
    }

    /// Lo que se le muestra a la persona antes de un WhatsApp que pide el agente, y su huella.
    pub fn out_describe_wsp(&self, d: &WspDraft) -> AppResult<(ApprovalAsk, String)> {
        self.actor()?;
        let to = if d.chat.trim().is_empty() {
            d.telefono.trim().to_string()
        } else {
            d.chat.trim().to_string()
        };
        let mut attach: Vec<String> = Vec::new();
        if !d.quote_uids.is_empty() {
            attach.push(format!("{} cotización(es)", d.quote_uids.len()));
        }
        attach.extend(d.files.iter().map(|f| f.file.clone()));
        let attach = if attach.is_empty() {
            String::new()
        } else {
            format!("\nAdjuntos: {}", attach.join(", "))
        };
        Ok((
            ApprovalAsk {
                title: "Enviar WhatsApp".into(),
                text: format!(
                    "El agente pide ENVIAR este WhatsApp:\n\nPara: {}{attach}\n\n{}",
                    clip(&to, 120),
                    clip(d.texto.trim(), 900)
                ),
                subject: format!("WhatsApp a {}", clip(&to, 120)),
            },
            wsp_out_hash(d),
        ))
    }

    /// Lo que se le muestra a la persona antes de una tanda de cobranza que pide el agente.
    pub fn out_describe_collect(
        &self,
        customer_uids: Option<&[String]>,
    ) -> AppResult<(ApprovalAsk, String)> {
        let round = self.collect_round()?;
        let chosen = crate::collect_ops::collect_pick(&round, customer_uids)?;
        if chosen.is_empty() {
            return Err(AppError::Validation(
                "no hay clientes listos para cobrar en la ronda de hoy".into(),
            ));
        }
        Ok((collect_ask(&chosen), collect_out_hash(&chosen)))
    }

    /* ───────────────────────── Bandeja ───────────────────────── */

    /// Deja una solicitud esperando a la persona. Si ya hay una pendiente para esos mismos datos,
    /// devuelve esa (no se duplica).
    pub(crate) fn approval_request_new(&mut self, r: &NewRequest<'_>) -> AppResult<i64> {
        let user = self.actor()?.username.clone();
        let conn = self.db.conn();
        let open: Option<i64> = conn
            .query_row(
                "SELECT id FROM agent_approval_requests
                 WHERE kind = ?1 AND hash = ?2 AND status = 'pendiente'
                   AND julianday(expires_at) > julianday('now')
                 ORDER BY id DESC LIMIT 1",
                params![r.kind, r.hash],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(id) = open {
            return Ok(id);
        }
        conn.execute(
            "INSERT INTO agent_approval_requests
                (at, kind, title, detail, hash, origin, agent, mission_id, step_id, requested_by, status, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pendiente', ?11)",
            params![
                now_utc(),
                r.kind,
                clip(r.title, 200),
                clip(r.detail, MAX_DETAIL),
                r.hash,
                r.origin,
                r.agent,
                r.mission_id,
                r.step_id,
                user,
                after(REQUEST_DAYS * 24 * 60)
            ],
        )?;
        Ok(conn.last_insert_rowid())
    }

    pub(crate) fn approvals_expire(&self) -> AppResult<()> {
        let conn = self.db.conn();
        let n = conn.execute(
            "UPDATE agent_approval_requests SET status = 'vencida'
             WHERE status = 'pendiente' AND julianday(expires_at) <= julianday('now')",
            [],
        )?;
        if n == 0 {
            return Ok(());
        }
        // Una misión cuya solicitud venció sin respuesta no se queda esperando para siempre: se
        // cancela diciendo por qué (lo que encontró queda a la vista en sus pasos).
        let now = now_utc();
        conn.execute(
            "UPDATE agent_mission_steps SET status = 'omitido', finished_at = ?1
             WHERE status IN ('pendiente', 'en_curso', 'espera_aprobacion')
               AND mission_id IN (
                 SELECT m.id FROM agent_missions m
                 WHERE m.status = 'espera_aprobacion'
                   AND NOT EXISTS (SELECT 1 FROM agent_approval_requests r
                                   WHERE r.mission_id = m.id AND r.status = 'pendiente')
                   AND EXISTS (SELECT 1 FROM agent_approval_requests r
                               WHERE r.mission_id = m.id AND r.status = 'vencida'))",
            [&now],
        )?;
        conn.execute(
            "UPDATE agent_missions SET status = 'cancelada', finished_at = ?1, updated_at = ?1,
                status_note = 'Su solicitud de aprobación venció sin respuesta: no se hizo nada.'
             WHERE status = 'espera_aprobacion'
               AND NOT EXISTS (SELECT 1 FROM agent_approval_requests r
                               WHERE r.mission_id = agent_missions.id AND r.status = 'pendiente')
               AND EXISTS (SELECT 1 FROM agent_approval_requests r
                           WHERE r.mission_id = agent_missions.id AND r.status = 'vencida')",
            [&now],
        )?;
        Ok(())
    }

    pub(crate) fn approval_request_get(&self, id: i64) -> AppResult<ApprovalRequest> {
        self.db
            .conn()
            .query_row(
                "SELECT id, at, kind, title, detail, origin, agent, mission_id, step_id, requested_by,
                        status, decided_by, decided_at, note, expires_at
                 FROM agent_approval_requests WHERE id = ?1",
                [id],
                request_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("esa solicitud".into()))
    }

    /// Las solicitudes de la bandeja, de la más nueva a la más antigua. Cada persona ve las que
    /// podría aprobar.
    pub fn approval_requests(
        &self,
        only_pending: bool,
        limit: u32,
    ) -> AppResult<Vec<ApprovalRequest>> {
        let actor = self.actor()?;
        self.approvals_expire()?;
        let mut st = self.db.conn().prepare(
            "SELECT id, at, kind, title, detail, origin, agent, mission_id, step_id, requested_by,
                    status, decided_by, decided_at, note, expires_at
             FROM agent_approval_requests
             WHERE (?1 = 0 OR status = 'pendiente')
             ORDER BY (status = 'pendiente') DESC, id DESC LIMIT ?2",
        )?;
        let rows = st
            .query_map(params![only_pending, limit.clamp(1, 500)], request_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows
            .into_iter()
            .filter(|r| actor.can(kind_permission(&r.kind)))
            .collect())
    }

    /// Cuántas solicitudes esperan a la persona.
    pub fn approval_pending_count(&self) -> AppResult<i64> {
        Ok(self.approval_requests(true, 500)?.len() as i64)
    }

    /// La persona aprueba o rechaza una solicitud. El agente no puede: ni por una herramienta ni
    /// con un clic (la zona de la pantalla está marcada como solo de la persona y aquí se rechaza
    /// si llega durante una llamada suya).
    pub fn approval_decide(
        &mut self,
        id: i64,
        approve: bool,
        note: &str,
    ) -> AppResult<ApprovalRequest> {
        let actor = self.actor()?;
        self.person_only("aprobar o rechazar lo que pide el agente")?;
        self.approvals_expire()?;
        let req = self.approval_request_get(id)?;
        let hash: String = self.db.conn().query_row(
            "SELECT hash FROM agent_approval_requests WHERE id = ?1",
            [id],
            |r| r.get(0),
        )?;
        actor.require(kind_permission(&req.kind))?;
        match req.status.as_str() {
            "pendiente" => {}
            "vencida" => {
                return Err(AppError::Validation(
                    "esa solicitud venció: el agente tiene que pedirla de nuevo".into(),
                ));
            }
            _ => {
                return Err(AppError::Validation(format!(
                    "esa solicitud ya está {}",
                    req.status
                )));
            }
        }
        let user = actor.username.clone();
        let now = now_utc();
        let note = note.trim();
        let tx = self.db.conn_mut().transaction()?;
        tx.execute(
            "UPDATE agent_approval_requests
             SET status = ?2, decided_by = ?3, decided_at = ?4, note = ?5
             WHERE id = ?1 AND status = 'pendiente'",
            params![
                id,
                if approve { "aprobada" } else { "rechazada" },
                user,
                now,
                (!note.is_empty()).then(|| clip(note, 500))
            ],
        )?;
        if approve {
            tx.execute(
                "INSERT INTO agent_approvals (at, kind, subject, hash, granted_by, expires_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    now,
                    req.kind,
                    clip(&req.title, 1000),
                    hash,
                    user,
                    after(INBOX_GRANT_MINUTES)
                ],
            )?;
        }
        crate::sales_ops::log(
            &tx,
            &user,
            if approve { "create" } else { "delete" },
            "aprobacion",
            &req.kind,
            &format!(
                "{} lo que pidió el agente: {}",
                if approve { "Aprobó" } else { "Rechazó" },
                clip(&req.title, 300)
            ),
            (!note.is_empty()).then_some(note),
        )?;
        tx.commit()?;
        // Si la solicitud es de una misión, la misión sigue o se detiene según la decisión.
        if let Some(mission) = req.mission_id {
            self.mission_on_decision(mission, req.step_id, approve, note)?;
        }
        self.approval_request_get(id)
    }

    /// Anula las solicitudes pendientes de una misión (se canceló o cambió lo que pedía).
    pub(crate) fn approval_requests_void(&mut self, mission_id: i64) -> AppResult<()> {
        self.db.conn().execute(
            "UPDATE agent_approval_requests SET status = 'anulada', decided_at = ?2
             WHERE mission_id = ?1 AND status = 'pendiente'",
            params![mission_id, now_utc()],
        )?;
        Ok(())
    }
}

fn request_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ApprovalRequest> {
    Ok(ApprovalRequest {
        id: r.get(0)?,
        at: r.get(1)?,
        kind: r.get(2)?,
        title: r.get(3)?,
        detail: r.get(4)?,
        origin: r.get(5)?,
        agent: r.get(6)?,
        mission_id: r.get(7)?,
        step_id: r.get(8)?,
        requested_by: r.get(9)?,
        status: r.get(10)?,
        decided_by: r.get(11)?,
        decided_at: r.get(12)?,
        note: r.get(13)?,
        expires_at: r.get(14)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn los_perfiles_de_fabrica_preguntan_lo_que_dicen() {
        let p = preset("prudente").unwrap();
        assert!(OUT_KINDS.iter().all(|k| p[*k]));
        let e = preset("equilibrado").unwrap();
        assert!(e["correo"] && e["whatsapp"] && e["compra"] && !e["cobranza"]);
        let a = preset("autonomo").unwrap();
        assert!(OUT_KINDS.iter().all(|k| !a[*k]));
        assert!(preset("personalizado").is_none());
    }

    #[test]
    fn el_horario_de_envio_abre_y_cierra_donde_dice() {
        let h = OutHours::default();
        assert!(h.valid());
        // (hora, día 0=domingo, abierto, días hasta abrir)
        for (t, w, open, wait) in [
            ("08:29", 2, false, Some(0)),
            ("08:30", 2, true, None),
            ("12:00", 2, true, None),
            ("17:59", 2, true, None),
            ("18:00", 2, false, Some(1)),
            ("03:00", 6, false, Some(0)),
            ("23:10", 6, false, Some(1)),
            ("11:00", 0, true, None),
        ] {
            assert_eq!(h.open_at(t, w), open, "{t} día {w}");
            assert_eq!(h.days_to_open(t, w), wait, "{t} día {w}");
        }
        // Solo de lunes a viernes: el viernes en la tarde espera al lunes; el sábado, dos días.
        let wk = OutHours {
            weekdays_only: true,
            ..OutHours::default()
        };
        assert_eq!(wk.days_to_open("19:00", 5), Some(3));
        assert_eq!(wk.days_to_open("11:00", 6), Some(2));
        assert_eq!(wk.days_to_open("11:00", 0), Some(1));
        assert_eq!(wk.days_to_open("07:00", 1), Some(0));
        assert!(wk.open_at("11:00", 3));
        // Apagado o mal escrito no retiene nada.
        let off = OutHours {
            enabled: false,
            ..OutHours::default()
        };
        assert!(off.open_at("03:00", 0));
        let odd = OutHours {
            from: "25:00".into(),
            ..OutHours::default()
        };
        assert!(!odd.valid() && odd.open_at("03:00", 0));
        let upside = OutHours {
            from: "18:00".into(),
            to: "08:30".into(),
            ..OutHours::default()
        };
        assert!(!upside.valid());
    }

    #[test]
    fn un_tipo_desconocido_o_una_politica_a_medias_pregunta() {
        let p: AgentPolicy = serde_json::from_value(json!({ "ask": { "correo": false } })).unwrap();
        let p = p.normalized();
        assert!(!p.asks("correo"));
        assert!(p.asks("whatsapp"), "lo que no se dijo, se pregunta");
        assert!(p.asks("algo_nuevo"));
        let odd: AgentPolicy =
            serde_json::from_value(json!({ "profile": "temerario", "ask": { "otro": false } }))
                .unwrap();
        let odd = odd.normalized();
        assert_eq!(odd.profile, "personalizado");
        assert!(!odd.ask.contains_key("otro"));
    }

    #[test]
    fn otra_letra_en_el_correo_es_otra_huella() {
        let d = MailDraft {
            kind: "otro".into(),
            to: "Cliente@Ejemplo.cl ".into(),
            subject: "Factura 596".into(),
            body: "Adjunto la factura.".into(),
            ..Default::default()
        };
        let same = MailDraft {
            to: "cliente@ejemplo.cl".into(),
            ..d.clone()
        };
        assert_eq!(mail_out_hash(&d), mail_out_hash(&same));
        let other = MailDraft {
            body: "Adjunto la factura!".into(),
            ..d.clone()
        };
        assert_ne!(mail_out_hash(&d), mail_out_hash(&other));
        let to = MailDraft {
            to: "otro@ejemplo.cl".into(),
            ..d.clone()
        };
        assert_ne!(mail_out_hash(&d), mail_out_hash(&to));
    }
}
