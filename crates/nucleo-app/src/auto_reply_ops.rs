//! Respuestas automáticas de correo y WhatsApp (D-AG-26).
//!
//! La persona las enciende por canal y elige qué se contesta solo. La interfaz del central lee los
//! mensajes nuevos, junta los datos y le pide el texto a la IA (`auto.ts`); aquí está lo que no
//! depende de ella: que esté encendido, que sea hora, los topes por persona y por día, que un mensaje
//! no se conteste dos veces y que un tema en que se equivocó deje de salir solo. Lo que no se puede
//! contestar con certeza queda esperando a la persona, con el borrador escrito.

use crate::company::CompanySession;
use crate::ia_ops::IaMode;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeMap;

const KEY: &str = "respuestas_solas";
/// Lo que se puede contestar solo. Lo demás siempre lo ve la persona.
pub const TOPICS: [(&str, &str); 4] = [
    ("consulta", "Consultas de productos y del negocio"),
    ("cotizacion", "Cotizaciones"),
    ("documento", "Documentos que pide el cliente"),
    ("estado", "Dónde va su pedido"),
];
/// Otros temas en que se clasifica un mensaje (para la vista y para enseñarle a la IA).
pub const OTHER_TOPICS: [&str; 9] = [
    "pedido",
    "pago",
    "soporte",
    "reclamo",
    "proveedor",
    "publico",
    "cierre",
    "spam",
    "otro",
];
/// Con dos equivocaciones entre las últimas diez revisadas, un tema deja de salir solo.
const BREAK_BAD: usize = 2;
const BREAK_WINDOW: i64 = 10;
/// Un mensaje que quedó a medias hace más de esto es porque NÚCLEO se cerró.
const STALE_MIN: i64 = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoReplySettings {
    pub mail: bool,
    pub whatsapp: bool,
    pub topics: Vec<String>,
    /// Una cotización de más que esto (total con IVA) la aprueba la persona. 0 = sin tope.
    pub quote_max_minor: i64,
    pub quote_max_units: i64,
    pub per_contact_day: i64,
    pub per_day: i64,
    /// Las compras de Mercado Público no se contestan solas.
    pub skip_public: bool,
    /// A quién se le deja un recado por ellas (usuario); vacío = a nadie.
    pub public_to: String,
    /// Correos de gente del negocio que no son casillas de NÚCLEO: no son clientes, y lo que ellos
    /// contestan cuenta como contestado.
    pub team: Vec<String>,
    /// Carpeta de documentos que se le pueden mandar a cualquiera (fichas, manuales, certificado de ejemplo).
    pub share_folder: String,
    /// «auto» (la IA de NÚCLEO si está conectada; si no, el asistente), «local» o «asistente».
    pub engine: String,
    pub every_min: i64,
    /// Seguir contestando con la pantalla bloqueada por inactividad: para usar NÚCLEO se pide la clave
    /// igual, pero la sesión no se cierra.
    pub while_locked: bool,
    /// Desde cuándo: los mensajes anteriores a encenderlo no se tocan.
    pub mail_since: String,
    pub whatsapp_since: String,
    /// Desde cuándo se cuentan las equivocaciones de cada tema (al reactivarlo parte de cero).
    pub resumed: BTreeMap<String, String>,
}

impl Default for AutoReplySettings {
    fn default() -> Self {
        Self {
            mail: false,
            whatsapp: false,
            topics: TOPICS.iter().map(|t| t.0.to_string()).collect(),
            quote_max_minor: 1_000_000,
            quote_max_units: 50,
            per_contact_day: 4,
            per_day: 80,
            skip_public: true,
            public_to: String::new(),
            team: Vec::new(),
            share_folder: String::new(),
            engine: "auto".into(),
            every_min: 5,
            while_locked: true,
            mail_since: String::new(),
            whatsapp_since: String::new(),
            resumed: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoReply {
    pub uid: String,
    pub channel: String,
    pub reference: String,
    pub account: String,
    pub contact: String,
    pub contact_name: String,
    pub customer_uid: Option<String>,
    pub subject: String,
    pub question: String,
    pub topic: String,
    pub state: String,
    pub why: String,
    pub answer: String,
    pub call: String,
    pub facts: String,
    pub files: String,
    pub engine: String,
    pub cost_nano: i64,
    pub received_at: String,
    pub created_at: String,
    pub decided_at: Option<String>,
    pub decided_by: String,
    pub verdict: String,
    pub fixed: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TopicView {
    pub id: String,
    pub label: String,
    pub enabled: bool,
    /// Dejó de salir solo por sus equivocaciones.
    pub paused: bool,
    pub sent: i64,
    pub good: i64,
    pub bad: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AutoReplyBoard {
    pub settings: AutoReplySettings,
    /// Lo que falta para que funcione, en palabras de la persona.
    pub problems: Vec<String>,
    /// La IA de NÚCLEO está conectada (modo servidor).
    pub local_ready: bool,
    pub assistant_ready: bool,
    pub waiting: i64,
    pub sent_today: i64,
    pub topics: Vec<TopicView>,
    pub rows: Vec<AutoReply>,
}

/// Qué toca revisar ahora.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct AutoReplyDue {
    pub mail: bool,
    pub whatsapp: bool,
    /// Por qué no, si está encendido y ahora no se puede.
    pub waits: String,
}

fn bad(m: impl Into<String>) -> AppError {
    AppError::Validation(m.into())
}
fn keep(s: &str, max: usize) -> String {
    s.trim().chars().take(max).collect()
}
fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<AutoReply> {
    Ok(AutoReply {
        uid: r.get(0)?,
        channel: r.get(1)?,
        reference: r.get(2)?,
        account: r.get(3)?,
        contact: r.get(4)?,
        contact_name: r.get(5)?,
        customer_uid: r.get(6)?,
        subject: r.get(7)?,
        question: r.get(8)?,
        topic: r.get(9)?,
        state: r.get(10)?,
        why: r.get(11)?,
        answer: r.get(12)?,
        call: r.get(13)?,
        facts: r.get(14)?,
        files: r.get(15)?,
        engine: r.get(16)?,
        cost_nano: r.get(17)?,
        received_at: r.get(18)?,
        created_at: r.get(19)?,
        decided_at: r.get(20)?,
        decided_by: r.get(21)?,
        verdict: r.get(22)?,
        fixed: r.get(23)?,
    })
}
const FIELDS: &str = "uid, channel, ref, account, contact, contact_name, customer_uid, subject, question, topic, state, why, answer, call, facts, files, engine, cost_nano, received_at, created_at, decided_at, decided_by, verdict, fixed";

impl CompanySession {
    pub fn auto_reply_settings(&self) -> AppResult<AutoReplySettings> {
        self.actor()?;
        Ok(nucleo_db::core::get_setting(self.db.conn(), KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    /// Qué falta para contestar solo por los canales encendidos en `s`.
    fn auto_reply_problems(&self, s: &AutoReplySettings) -> AppResult<Vec<String>> {
        let mut out = Vec::new();
        let policy = self.agent_policy()?;
        let local = self.ia_mode()? == IaMode::Local;
        let assistant = self.assistant_status()?.configured;
        match s.engine.as_str() {
            "local" if !local => out.push(
                "La IA de NÚCLEO no está conectada: elige «Servidor» en Configuración → Asistente → IA de NÚCLEO."
                    .into(),
            ),
            "asistente" if !assistant => out.push(
                "El asistente no tiene su llave: se pone en Configuración → Asistente.".into(),
            ),
            _ if !local && !assistant => out.push(
                "Falta una IA que redacte: conecta la IA de NÚCLEO o el asistente en Configuración → Asistente."
                    .into(),
            ),
            _ => {}
        }
        if s.mail {
            let st = self.mail_status()?;
            if !st.configured {
                out.push("El correo del negocio no está conectado (Configuración → Integraciones → Correo).".into());
            } else {
                if !st.agent_send {
                    out.push("Falta permitir que el asistente envíe correos (Configuración → Integraciones → Correo).".into());
                }
                if !st.inbox_read {
                    out.push("Falta permitir que el asistente lea la bandeja de entrada (Configuración → Integraciones → Correo).".into());
                }
            }
            if policy.asks("correo") {
                out.push("NÚCLEO pregunta antes de cada correo: quítalo en Agentes → Permisos y horario para que pueda contestar solo.".into());
            }
        }
        if s.whatsapp {
            if !self.wsp_status()?.agent_send {
                out.push("Falta permitir que el asistente envíe WhatsApp (Configuración → Integraciones → WhatsApp).".into());
            }
            if policy.asks("whatsapp") {
                out.push("NÚCLEO pregunta antes de cada WhatsApp: quítalo en Agentes → Permisos y horario para que pueda contestar solo.".into());
            }
        }
        if policy.paused {
            out.push("Los agentes están en pausa (Agentes → Reanudar).".into());
        }
        Ok(out)
    }

    /// Solo la persona decide que algo salga sin que ella lo lea.
    pub fn auto_reply_settings_save(
        &mut self,
        s: &AutoReplySettings,
    ) -> AppResult<AutoReplySettings> {
        let user = self.require("config.editar")?.username.clone();
        self.person_only("decidir qué se contesta solo")?;
        let was = self.auto_reply_settings()?;
        if !["auto", "local", "asistente"].contains(&s.engine.as_str()) {
            return Err(bad(
                "elige quién redacta: automático, la IA de NÚCLEO o el asistente",
            ));
        }
        if !(1..=20).contains(&s.per_contact_day) || !(1..=500).contains(&s.per_day) {
            return Err(bad(
                "los topes van de 1 a 20 respuestas al día por persona y de 1 a 500 en total",
            ));
        }
        if !(2..=60).contains(&s.every_min) {
            return Err(bad("se revisa cada 2 a 60 minutos"));
        }
        if s.quote_max_minor < 0 || s.quote_max_units < 0 {
            return Err(bad("los topes de una cotización no pueden ser negativos"));
        }
        let mut team: Vec<String> = Vec::new();
        for t in &s.team {
            let t = t.trim().to_lowercase();
            if t.is_empty() {
                continue;
            }
            if !t.contains('@') || t.contains([' ', ',']) || t.len() > 120 {
                return Err(bad(format!("«{t}» no es una dirección de correo")));
            }
            if !team.contains(&t) {
                team.push(t);
            }
        }
        let folder = s.share_folder.trim().to_string();
        if !folder.is_empty() {
            let view = self.doc_folders()?;
            match view.folders.iter().find(|f| f.name == folder) {
                None => {
                    return Err(bad(format!(
                        "la carpeta «{folder}» no está autorizada en Configuración → Integraciones → Carpetas de documentos"
                    )));
                }
                Some(f) if f.builtin => {
                    return Err(bad(format!(
                        "«{folder}» tiene documentos de otros clientes: elige una carpeta solo con fichas y documentos públicos"
                    )));
                }
                Some(_) => {}
            }
        }
        let topics: Vec<String> = TOPICS
            .iter()
            .filter(|t| s.topics.iter().any(|x| x == t.0))
            .map(|t| t.0.to_string())
            .collect();
        let now = nucleo_db::now_utc();
        // Reactivar un tema que se había detenido («ahora»): sus cuentas parten de cero.
        let mut resumed = was.resumed.clone();
        for (t, at) in &s.resumed {
            if at == "ahora" && TOPICS.iter().any(|x| x.0 == t) {
                resumed.insert(t.clone(), now.clone());
            }
        }
        let next = AutoReplySettings {
            topics,
            team,
            share_folder: folder,
            mail_since: if s.mail && !was.mail {
                now.clone()
            } else {
                was.mail_since.clone()
            },
            whatsapp_since: if s.whatsapp && !was.whatsapp {
                now.clone()
            } else {
                was.whatsapp_since.clone()
            },
            resumed,
            public_to: s.public_to.trim().to_string(),
            ..s.clone()
        };
        if (next.mail && !was.mail) || (next.whatsapp && !was.whatsapp) {
            if let Some(p) = self.auto_reply_problems(&next)?.into_iter().next() {
                return Err(bad(p));
            }
            if next.topics.is_empty() {
                return Err(bad("elige al menos un tema para contestar solo"));
            }
        }
        nucleo_db::core::set_setting(
            self.db.conn(),
            KEY,
            &serde_json::to_value(&next).unwrap_or_default(),
        )?;
        let on: Vec<&str> = [(next.mail, "correo"), (next.whatsapp, "WhatsApp")]
            .iter()
            .filter(|x| x.0)
            .map(|x| x.1)
            .collect();
        log(
            self.db.conn(),
            &user,
            "update",
            "configuracion",
            KEY,
            &if on.is_empty() {
                "Apagó las respuestas automáticas".to_string()
            } else {
                format!(
                    "Respuestas automáticas por {}: {}",
                    on.join(" y "),
                    next.topics.join(", ")
                )
            },
            None,
        )?;
        Ok(next)
    }

    /// Temas que dejaron de salir solos por sus equivocaciones.
    fn auto_reply_paused(&self, s: &AutoReplySettings) -> AppResult<Vec<String>> {
        let mut st = self.db.conn().prepare(
            "SELECT verdict FROM auto_replies WHERE topic = ?1 AND verdict <> '' AND judged_at > ?2 ORDER BY judged_at DESC LIMIT ?3",
        )?;
        let mut out = Vec::new();
        for (t, _) in TOPICS {
            let since = s.resumed.get(t).cloned().unwrap_or_default();
            let bad = st
                .query_map(params![t, since, BREAK_WINDOW], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?
                .iter()
                .filter(|v| *v == "mal")
                .count();
            if bad >= BREAK_BAD {
                out.push(t.to_string());
            }
        }
        Ok(out)
    }

    /// ¿Se revisan mensajes ahora? Con el horario de envío de los agentes: de noche no sale nada, y lo
    /// que llegó se contesta al abrir.
    pub fn auto_reply_due(&self) -> AppResult<AutoReplyDue> {
        let s = self.auto_reply_settings()?;
        if !s.mail && !s.whatsapp {
            return Ok(AutoReplyDue::default());
        }
        if let Some(opens) = self.out_hours_wait()? {
            return Ok(AutoReplyDue {
                waits: format!("Fuera de horario: sigue el {opens}."),
                ..Default::default()
            });
        }
        if let Some(p) = self.auto_reply_problems(&s)?.into_iter().next() {
            return Ok(AutoReplyDue {
                waits: p,
                ..Default::default()
            });
        }
        Ok(AutoReplyDue {
            mail: s.mail,
            whatsapp: s.whatsapp,
            waits: String::new(),
        })
    }

    /// De estos mensajes, cuáles ya se trabajaron.
    pub fn auto_reply_known(&self, channel: &str, refs: &[String]) -> AppResult<Vec<String>> {
        self.actor()?;
        let mut st = self
            .db
            .conn()
            .prepare("SELECT 1 FROM auto_replies WHERE channel = ?1 AND ref = ?2")?;
        let mut out = Vec::new();
        for r in refs.iter().take(500) {
            if st.exists(params![channel, r])? {
                out.push(r.clone());
            }
        }
        Ok(out)
    }

    /// Toma un mensaje para trabajarlo. `None` = otro ya lo tomó.
    pub fn auto_reply_open(&mut self, m: &AutoReply) -> AppResult<Option<AutoReply>> {
        self.require("ventas.ver")?;
        if !matches!(m.channel.as_str(), "correo" | "whatsapp")
            || m.reference.trim().is_empty()
            || m.contact.trim().is_empty()
        {
            return Err(bad(
                "al mensaje le falta su canal, su identificador o quién lo escribió",
            ));
        }
        let uid = uuid::Uuid::now_v7().to_string();
        let clean = |t: &str, n: usize| keep(&crate::ia_ops::redact(t).0, n);
        let n = self.db.conn().execute(
            "INSERT OR IGNORE INTO auto_replies (uid, channel, ref, account, contact, contact_name, subject, question, received_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                uid,
                m.channel,
                m.reference.trim(),
                keep(&m.account, 200),
                keep(&m.contact, 200).to_lowercase(),
                keep(&m.contact_name, 200),
                keep(&m.subject, 300),
                clean(&m.question, 6_000),
                keep(&m.received_at, 40),
                nucleo_db::now_utc()
            ],
        )?;
        if n == 0 {
            return Ok(None);
        }
        Ok(Some(self.auto_reply(&uid)?))
    }

    pub fn auto_reply(&self, uid: &str) -> AppResult<AutoReply> {
        self.require("ventas.ver")?;
        self.db
            .conn()
            .query_row(
                &format!("SELECT {FIELDS} FROM auto_replies WHERE uid = ?1"),
                [uid],
                row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("el mensaje".into()))
    }

    /// Guarda lo que se averiguó o lo que pasó con un mensaje que se está trabajando.
    pub fn auto_reply_save(&mut self, m: &AutoReply) -> AppResult<AutoReply> {
        self.require("ventas.ver")?;
        let was = self.auto_reply(&m.uid)?;
        if !["trabajando", "enviando"].contains(&was.state.as_str()) {
            return Err(bad("ese mensaje ya se resolvió"));
        }
        if !["trabajando", "enviada", "espera", "omitida", "fallo"].contains(&m.state.as_str()) {
            return Err(bad(format!("«{}» no es un estado", m.state)));
        }
        if m.state == "enviada" && was.state != "enviando" {
            return Err(bad(
                "antes de enviar hay que pedir permiso (auto_reply_send)",
            ));
        }
        let known = |t: &str| TOPICS.iter().any(|x| x.0 == t) || OTHER_TOPICS.contains(&t);
        let topic = if known(&m.topic) {
            m.topic.as_str()
        } else {
            "otro"
        };
        self.db.conn().execute(
            "UPDATE auto_replies SET topic = ?2, state = ?3, why = ?4, answer = ?5, call = ?6, facts = ?7, files = ?8, engine = ?9,
                    cost_nano = ?10, customer_uid = ?11, decided_at = CASE WHEN ?3 = 'trabajando' THEN decided_at ELSE ?12 END
             WHERE uid = ?1",
            params![
                m.uid,
                topic,
                m.state,
                keep(&m.why, 600),
                keep(&m.answer, 6_000),
                keep(&m.call, 12_000),
                keep(&crate::ia_ops::redact(&m.facts).0, 12_000),
                keep(&m.files, 600),
                keep(&m.engine, 40),
                m.cost_nano.max(0),
                m.customer_uid,
                nucleo_db::now_utc()
            ],
        )?;
        self.auto_reply(&m.uid)
    }

    /// El permiso para que salga sola: lo da el programa, no la IA. Con esto queda «enviando».
    pub fn auto_reply_send(&mut self, uid: &str) -> AppResult<AutoReply> {
        self.require("ventas.ver")?;
        let m = self.auto_reply(uid)?;
        if m.state != "trabajando" {
            return Err(bad("ese mensaje ya se resolvió"));
        }
        let s = self.auto_reply_settings()?;
        let on = if m.channel == "correo" {
            s.mail
        } else {
            s.whatsapp
        };
        if !on {
            return Err(bad(
                "las respuestas automáticas de este canal están apagadas",
            ));
        }
        let Some(topic) = TOPICS.iter().find(|t| t.0 == m.topic) else {
            return Err(bad("ese tema lo contestas tú"));
        };
        if !s.topics.contains(&m.topic) {
            return Err(bad(format!(
                "«{}» no está entre lo que se contesta solo",
                topic.1
            )));
        }
        if self.auto_reply_paused(&s)?.contains(&m.topic) {
            return Err(bad(format!(
                "«{}» dejó de salir solo porque marcaste respuestas equivocadas",
                topic.1
            )));
        }
        if let Some(p) = self.auto_reply_problems(&s)?.into_iter().next() {
            return Err(bad(p));
        }
        if self.out_hours_wait()?.is_some() {
            return Err(bad("está fuera del horario de envío"));
        }
        let today = "date(decided_at, 'localtime') = date('now', 'localtime') AND state IN ('enviada', 'enviando') AND decided_by = ''";
        let (all, mine): (i64, i64) = self.db.conn().query_row(
            &format!("SELECT count(*), coalesce(sum(channel = ?1 AND contact = ?2), 0) FROM auto_replies WHERE {today}"),
            params![m.channel, m.contact],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        if mine >= s.per_contact_day {
            return Err(bad(format!(
                "ya se le contestó {mine} veces hoy: sigue tú la conversación"
            )));
        }
        if all >= s.per_day {
            return Err(bad(format!(
                "se llegó al tope de {} respuestas del día",
                s.per_day
            )));
        }
        self.db.conn().execute(
            "UPDATE auto_replies SET state = 'enviando', decided_at = ?2 WHERE uid = ?1",
            params![uid, nucleo_db::now_utc()],
        )?;
        self.auto_reply(uid)
    }

    /// La persona contestó (con el texto que quedó) o descartó uno que esperaba.
    pub fn auto_reply_resolve(
        &mut self,
        uid: &str,
        sent: bool,
        text: &str,
    ) -> AppResult<AutoReply> {
        let user = self.require("ventas.ver")?.username.clone();
        self.person_only("resolver una respuesta que espera")?;
        let m = self.auto_reply(uid)?;
        if !["espera", "fallo"].contains(&m.state.as_str()) {
            return Err(bad("ese mensaje ya se resolvió"));
        }
        let text = keep(text, 6_000);
        let changed = sent && !m.answer.trim().is_empty() && text != m.answer.trim();
        self.db.conn().execute(
            "UPDATE auto_replies SET state = ?2, decided_at = ?3, decided_by = ?4, verdict = ?5, judged_at = ?3, fixed = ?6,
                    answer = CASE WHEN answer = '' THEN ?7 ELSE answer END WHERE uid = ?1",
            params![
                uid,
                if sent { "enviada" } else { "descartada" },
                nucleo_db::now_utc(),
                user,
                if sent && !m.answer.is_empty() { "bien" } else { "" },
                if changed { text.as_str() } else { "" },
                text
            ],
        )?;
        if sent {
            self.auto_reply_teach(&m, &text)?;
        }
        self.auto_reply(uid)
    }

    /// Cómo estuvo una respuesta que salió sola. Con «mal» se puede decir cómo debió ser: desde ahí es
    /// el ejemplo que se sigue, y lo equivocado deja de serlo.
    pub fn auto_reply_judge(&mut self, uid: &str, good: bool, fixed: &str) -> AppResult<AutoReply> {
        let user = self.require("ventas.ver")?.username.clone();
        self.person_only("calificar una respuesta")?;
        let m = self.auto_reply(uid)?;
        if m.state != "enviada" {
            return Err(bad("solo se califica lo que ya salió"));
        }
        let fixed = if good {
            String::new()
        } else {
            keep(fixed, 6_000)
        };
        self.db.conn().execute(
            "UPDATE auto_replies SET verdict = ?2, judged_at = ?3, fixed = ?4 WHERE uid = ?1",
            params![
                uid,
                if good { "bien" } else { "mal" },
                nucleo_db::now_utc(),
                fixed
            ],
        )?;
        if good {
            self.auto_reply_teach(&m, &m.answer.clone())?;
        } else {
            self.db.conn().execute(
                "DELETE FROM reply_examples WHERE ref = ?1 OR (contact = ?2 AND substr(answer, 1, 200) = substr(?3, 1, 200))",
                params![format!("auto:{uid}"), m.contact, m.answer],
            )?;
            if !fixed.is_empty() {
                self.auto_reply_teach(&m, &fixed)?;
            }
            log(
                self.db.conn(),
                &user,
                "update",
                "respuesta_automatica",
                uid,
                &format!(
                    "Marcó como equivocada una respuesta automática a {}",
                    m.contact
                ),
                None,
            )?;
        }
        self.auto_reply(uid)
    }

    fn auto_reply_teach(&mut self, m: &AutoReply, answer: &str) -> AppResult<()> {
        let reference = format!("auto:{}", m.uid);
        self.db
            .conn()
            .execute("DELETE FROM reply_examples WHERE ref = ?1", [&reference])?;
        self.reply_examples_add(&[crate::style_ops::ReplyExample {
            channel: m.channel.clone(),
            reference,
            contact: m.contact.clone(),
            subject: m.subject.clone(),
            question: m.question.clone(),
            answer: answer.to_string(),
            at: nucleo_db::now_utc(),
        }])?;
        Ok(())
    }

    /// Lo que se ve en pantalla. `view`: "espera", "enviadas", "omitidas" o "todas".
    pub fn auto_reply_board(&mut self, view: &str, limit: i64) -> AppResult<AutoReplyBoard> {
        self.require("ventas.ver")?;
        // Uno que quedó a medias no se sabe si salió: lo mira la persona.
        self.db.conn().execute(
            "UPDATE auto_replies SET state = 'fallo', why = CASE state WHEN 'enviando' THEN 'NÚCLEO se cerró justo cuando salía: revisa en tus enviados si alcanzó a salir.' ELSE 'NÚCLEO se cerró antes de contestarlo.' END
             WHERE state IN ('trabajando', 'enviando') AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1)",
            [format!("-{STALE_MIN} minutes")],
        )?;
        let filter = match view {
            "espera" => "state IN ('espera', 'fallo')",
            "enviadas" => "state = 'enviada'",
            "omitidas" => "state IN ('omitida', 'descartada')",
            _ => "1 = 1",
        };
        let settings = self.auto_reply_settings()?;
        let paused = self.auto_reply_paused(&settings)?;
        let conn = self.db.conn();
        let rows = conn
            .prepare(&format!(
                "SELECT {FIELDS} FROM auto_replies WHERE {filter} ORDER BY id DESC LIMIT ?1"
            ))?
            .query_map([limit.clamp(1, 300)], row)?
            .collect::<Result<Vec<_>, _>>()?;
        let (waiting, sent_today): (i64, i64) = conn.query_row(
            "SELECT coalesce(sum(state IN ('espera', 'fallo')), 0),
                    coalesce(sum(state = 'enviada' AND decided_by = '' AND date(decided_at, 'localtime') = date('now', 'localtime')), 0) FROM auto_replies",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let mut topics = Vec::new();
        for (id, label) in TOPICS {
            let (sent, good, bad): (i64, i64, i64) = conn.query_row(
                "SELECT count(*), coalesce(sum(verdict = 'bien'), 0), coalesce(sum(verdict = 'mal'), 0) FROM auto_replies
                 WHERE topic = ?1 AND state = 'enviada' AND decided_by = ''",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
            topics.push(TopicView {
                id: id.into(),
                label: label.into(),
                enabled: settings.topics.iter().any(|t| t == id),
                paused: paused.iter().any(|t| t == id),
                sent,
                good,
                bad,
            });
        }
        Ok(AutoReplyBoard {
            problems: self.auto_reply_problems(&settings)?,
            local_ready: self.ia_mode()? == IaMode::Local,
            assistant_ready: self.assistant_status()?.configured,
            settings,
            waiting,
            sent_today,
            topics,
            rows,
        })
    }

    /* ───────────── Material para enseñarle a la IA de NÚCLEO ───────────── */

    /// Preguntas reales con la respuesta que dio (o corrigió) la persona, en el formato de conversación
    /// con que se entrena un modelo. Sin nombres, correos, teléfonos ni RUT. Devuelve (para entrenar,
    /// para examinar): una de cada diez se aparta y no se usa al entrenar.
    pub fn training_text(&self) -> AppResult<(Vec<String>, Vec<String>)> {
        self.require("config.editar")?;
        let conn = self.db.conn();
        let (mut train, mut exam) = (Vec::new(), Vec::new());
        let mut put = |key: &str, line: serde_json::Value| {
            let h = key
                .bytes()
                .fold(5381u32, |a, b| a.wrapping_mul(33) ^ u32::from(b));
            if h % 10 == 0 { &mut exam } else { &mut train }.push(line.to_string());
        };
        let talk = |task: &str, system: &str, user: String, answer: String| {
            json!({ "tarea": task, "messages": [
                { "role": "system", "content": system }, { "role": "user", "content": user }, { "role": "assistant", "content": answer },
            ]})
        };
        const WRITE: &str = "Escribes la respuesta de un negocio chileno a un cliente. Afirmas solo lo que está en los datos entregados.";
        let mut seen = std::collections::HashSet::new();
        // Primero lo revisado por la persona, con los datos que tenía a la vista.
        let mut st = conn.prepare(&format!(
            "SELECT {FIELDS} FROM auto_replies WHERE state = 'enviada' AND (verdict = 'bien' OR fixed <> '') ORDER BY id"
        ))?;
        for m in st.query_map([], row)?.collect::<Result<Vec<_>, _>>()? {
            let names = [m.contact_name.as_str(), m.contact.as_str()];
            let good = if m.fixed.is_empty() {
                &m.answer
            } else {
                &m.fixed
            };
            let q = anonymous(&m.question, &names);
            seen.insert(q.clone());
            put(
                &m.uid,
                talk(
                    "borrador",
                    WRITE,
                    format!(
                        "CANAL: {}\nDATOS:\n{}\n\nMENSAJE DEL CLIENTE:\n{q}",
                        m.channel,
                        anonymous(&m.facts, &names)
                    ),
                    anonymous(good, &names),
                ),
            );
            put(
                &format!("t{}", m.uid),
                talk(
                    "clasificar",
                    "Dices de qué trata un mensaje de un cliente con una sola palabra.",
                    q,
                    m.topic.clone(),
                ),
            );
        }
        // Después lo que el negocio ya respondía por su cuenta.
        let mut st = conn.prepare(
            "SELECT channel, ref, contact, question, answer FROM reply_examples WHERE ref NOT LIKE 'auto:%' ORDER BY at",
        )?;
        let rows = st
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (channel, reference, contact, question, answer) in rows {
            let names = [contact.as_str()];
            let q = anonymous(&question, &names);
            if !seen.insert(q.clone()) {
                continue;
            }
            put(
                &reference,
                talk(
                    "borrador",
                    WRITE,
                    format!("CANAL: {channel}\n\nMENSAJE DEL CLIENTE:\n{q}"),
                    anonymous(&answer, &names),
                ),
            );
        }
        Ok((train, exam))
    }

    /// Guarda el material en una carpeta que eligió la persona. No sale del computador por su cuenta.
    pub fn training_export(&mut self, dir: &std::path::Path) -> AppResult<(usize, usize)> {
        self.person_only("exportar el material de entrenamiento")?;
        let user = self.actor_name()?;
        let (train, exam) = self.training_text()?;
        if train.len() + exam.len() < 20 {
            return Err(bad(format!(
                "hay {} ejemplos: junta más con «Aprender de lo que ya respondí» antes de exportar",
                train.len() + exam.len()
            )));
        }
        for (name, lines) in [("entrenar.jsonl", &train), ("examen.jsonl", &exam)] {
            std::fs::write(dir.join(name), lines.join("\n") + "\n")
                .map_err(|e| bad(format!("no se pudo guardar {name}: {e}")))?;
        }
        log(
            self.db.conn(),
            &user,
            "export",
            "respuesta_automatica",
            "entrenamiento",
            &format!(
                "Exportó {} ejemplos para entrenar y {} para examinar",
                train.len(),
                exam.len()
            ),
            None,
        )?;
        Ok((train.len(), exam.len()))
    }
}

/// Un texto sin los datos que identifican a alguien: correos, teléfonos, RUT, enlaces y los nombres
/// que se conocen.
pub fn anonymous(text: &str, names: &[&str]) -> String {
    let mut out: Vec<String> = Vec::new();
    let known: Vec<String> = names
        .iter()
        .flat_map(|n| n.split([' ', '@', '.', '<', '>', ',']))
        .map(str::to_lowercase)
        .filter(|w| {
            w.chars().count() > 3
                && w.chars().all(char::is_alphabetic)
                && ![
                    "gmail", "hotmail", "outlook", "ventas", "contacto", "correo",
                ]
                .contains(&w.as_str())
        })
        .collect();
    for line in text.lines() {
        let mut words: Vec<String> = Vec::new();
        for w in line.split(' ') {
            let core = w.trim_matches(|c: char| !c.is_alphanumeric());
            let digits = core.chars().filter(char::is_ascii_digit).count();
            let rut = core.len() >= 9
                && core.rsplit_once('-').is_some_and(|(a, b)| {
                    b.len() == 1
                        && a.chars().all(|c| c.is_ascii_digit() || c == '.')
                        && a.chars().filter(char::is_ascii_digit).count() >= 7
                });
            let next = if core.contains('@') {
                w.replace(core, "correo@ejemplo.cl")
            } else if core.starts_with("http") || core.starts_with("www.") {
                w.replace(core, "https://ejemplo.cl")
            } else if rut {
                w.replace(core, "11.111.111-1")
            } else if digits >= 8 && core.chars().all(|c| c.is_ascii_digit()) {
                w.replace(core, "900000000")
            } else if known.contains(&core.to_lowercase()) {
                w.replace(core, "Cliente")
            } else {
                w.to_string()
            };
            words.push(next);
        }
        out.push(spaced_phones(&words.join(" ")));
    }
    out.join("\n")
}

/// «+56 9 1234 5678»: un teléfono escrito por partes.
fn spaced_phones(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        let starts =
            (c == '+' || c.is_ascii_digit()) && (i == 0 || !chars[i - 1].is_alphanumeric());
        if starts {
            let mut j = i;
            let mut digits = 0;
            while j < chars.len()
                && (chars[j].is_ascii_digit()
                    || (matches!(chars[j], ' ' | '-' | '(' | ')' | '+') && j + 1 < chars.len()))
            {
                digits += usize::from(chars[j].is_ascii_digit());
                j += 1;
            }
            while j > i && !chars[j - 1].is_ascii_digit() {
                j -= 1;
            }
            let run: String = chars[i..j].iter().collect();
            if (c == '+' && digits >= 8) || (digits == 9 && run.starts_with('9')) {
                out.push_str("+56 9 0000 0000");
                i = j;
                continue;
            }
        }
        out.push(c);
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_material_no_lleva_datos_de_nadie() {
        let t = anonymous(
            "Hola, soy Marcela Ficticia (marcela@empresa-x.cl), fono +56 9 1234 5678 o 987654321.\nRUT 76.543.210-3. Necesito 12 RC-5+ a $23.900, ver https://x.cl/p",
            &["Marcela Ficticia"],
        );
        for gone in [
            "Marcela",
            "Ficticia",
            "empresa-x",
            "1234",
            "987654321",
            "76.543",
            "x.cl/p",
        ] {
            assert!(!t.contains(gone), "quedó {gone}: {t}");
        }
        assert!(t.contains("12 RC-5+ a $23.900"), "{t}");
    }
}
