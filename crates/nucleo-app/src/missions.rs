//! Misiones persistentes y recuperación (Fase 2).
//!
//! Una **misión** es un trabajo con un fin que queda guardado paso a paso. Si NÚCLEO se cierra a
//! mitad de camino, al volver se retoma donde quedó, sin repetir lo hecho.
//!
//! Cada paso es de una de cuatro clases (`effect`):
//! - `interno`: consulta y calcula; no cambia nada.
//! - `operacion`: cambia datos del negocio (deja órdenes en borrador, anota una ronda).
//! - `externo`: sale algo hacia un tercero (un correo). La capa de escritorio lo transporta.
//! - `aprobacion`: espera el «sí» de la persona en la bandeja (o sigue sola si el especialista
//!   trabaja «solo» y la política del negocio no pregunta por ese tipo de salida).
//!
//! Reglas que las pruebas exigen:
//! - **Nada sale dos veces.** Cada efecto externo se anota antes de salir con una llave propia
//!   (`agent_effects`); con la misma llave no se envía de nuevo.
//! - **Resultado externo desconocido.** Si NÚCLEO se cae entre el envío y el registro, el efecto
//!   queda «desconocido» y la misión en pausa hasta que una persona diga si salió.
//! - **Lo aprobado es lo que se hace.** Antes del primer paso con efecto se vuelve a calcular la
//!   huella de los datos: si cambió o la aprobación venció, la misión vuelve a pedirla.
//! - **Una misión por plantilla a la vez**, para que dos motores no hagan el mismo trabajo.
//! - **Modo sombra**: la misión anota lo que haría y no ejecuta nada con efecto.

use crate::agent_policy::NewRequest;
use crate::company::CompanySession;
use crate::flows::{self, ExternalPlan, StepOutcome};
use crate::mail_ops::{MailTransport, OutgoingMail};
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use serde_json::{Value, json};

/// Estados en que una misión sigue viva.
pub const ACTIVE: [&str; 3] = ["en_curso", "espera_aprobacion", "pausada"];
pub const ORIGINS: [&str; 5] = ["persona", "claude", "asistente", "evento", "programada"];
/// Minutos tras los cuales un paso o un efecto «en curso» se da por cortado (fuera del arranque).
const STALE_MINUTES: i64 = 10;
/// Veces que una misión puede volver a pedir aprobación porque cambió lo aprobado.
const MAX_REPLANS: i64 = 2;
const MAX_STEPS: usize = 40;

#[derive(Debug, Clone, Serialize)]
pub struct MissionStep {
    pub id: i64,
    pub mission_id: i64,
    pub seq: i64,
    pub kind: String,
    pub title: String,
    /// "interno", "operacion", "externo" o "aprobacion".
    pub effect: String,
    /// "pendiente", "en_curso", "hecho", "fallido", "omitido", "espera_aprobacion" o "desconocido".
    pub status: String,
    pub input: Value,
    pub result: Option<Value>,
    pub detail: Option<String>,
    pub attempts: i64,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Mission {
    pub id: i64,
    pub uid: String,
    pub created_at: String,
    pub updated_at: String,
    pub template: String,
    pub agent: String,
    pub title: String,
    pub origin: String,
    pub created_by: String,
    /// Modo sombra: anota lo que haría, sin hacerlo.
    pub shadow: bool,
    /// "en_curso", "espera_aprobacion", "pausada", "terminada", "fallida" o "cancelada".
    pub status: String,
    pub status_note: Option<String>,
    pub params: Value,
    pub summary: Option<String>,
    pub event_id: Option<i64>,
    pub goal_id: Option<i64>,
    pub budget_nano: Option<i64>,
    pub spent_nano: i64,
    pub finished_at: Option<String>,
    pub steps: Vec<MissionStep>,
}

impl Mission {
    pub fn is_active(&self) -> bool {
        ACTIVE.contains(&self.status.as_str())
    }

    pub(crate) fn step(&self, kind: &str) -> Option<&MissionStep> {
        self.steps.iter().find(|s| s.kind == kind)
    }

    /// Resultado de un paso ya hecho.
    pub(crate) fn result_of(&self, kind: &str) -> AppResult<&Value> {
        self.step(kind)
            .and_then(|s| s.result.as_ref())
            .ok_or_else(|| AppError::Validation(format!("falta el resultado del paso «{kind}»")))
    }
}

/// Un paso de una plantilla.
#[derive(Debug, Clone)]
pub struct StepPlan {
    pub kind: &'static str,
    pub title: String,
    pub effect: &'static str,
    pub input: Value,
}

/// Datos de una misión nueva.
#[derive(Debug, Clone)]
pub struct NewMission {
    pub template: String,
    pub agent: String,
    pub title: String,
    pub origin: String,
    pub shadow: bool,
    pub params: Value,
    pub steps: Vec<StepPlan>,
    pub event_id: Option<i64>,
    pub goal_id: Option<i64>,
    pub budget_nano: Option<i64>,
}

/// Qué toca ahora en una misión.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MissionNext {
    /// Hay algo que sale del negocio: la capa de escritorio lo transporta (paso indicado).
    External(i64),
    /// Espera a la persona (solicitud indicada).
    Waiting(i64),
    /// No hay más que hacer: terminó, falló o se canceló.
    Done,
    /// No puede seguir por ahora (pausa general, misión en pausa, resultado desconocido).
    Blocked(String),
}

/// Algo que sale hacia un tercero, con la llave que impide enviarlo dos veces.
#[derive(Debug, Clone)]
pub struct OutWork {
    pub idem_key: String,
    /// A quién y qué, para mostrarlo.
    pub subject: String,
    pub mail: OutgoingMail,
}

/// Un efecto externo anotado.
#[derive(Debug, Clone, Serialize)]
pub struct Effect {
    pub id: i64,
    pub idem_key: String,
    pub kind: String,
    pub subject: String,
    pub mission_id: Option<i64>,
    pub step_id: Option<i64>,
    /// "en_curso", "hecho", "fallido" o "desconocido".
    pub status: String,
    pub detail: Option<String>,
    pub started_at: String,
    pub finished_at: Option<String>,
}

/// Lo que encontró la recuperación al abrir el negocio.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Recovery {
    /// Efectos externos que no se sabe si salieron.
    pub unknown_effects: i64,
    /// Pasos internos que quedaron a medias y se retomarán.
    pub resumed_steps: i64,
    /// Misiones que quedaron en pausa esperando a la persona.
    pub paused_missions: i64,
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

fn step_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<MissionStep> {
    let input: String = r.get(7)?;
    let result: Option<String> = r.get(8)?;
    Ok(MissionStep {
        id: r.get(0)?,
        mission_id: r.get(1)?,
        seq: r.get(2)?,
        kind: r.get(3)?,
        title: r.get(4)?,
        effect: r.get(5)?,
        status: r.get(6)?,
        input: serde_json::from_str(&input).unwrap_or(Value::Null),
        result: result.and_then(|s| serde_json::from_str(&s).ok()),
        detail: r.get(9)?,
        attempts: r.get(10)?,
        started_at: r.get(11)?,
        finished_at: r.get(12)?,
    })
}

const STEP_COLS: &str = "id, mission_id, seq, kind, title, effect, status, input_json, result_json, detail, attempts, started_at, finished_at";
const MISSION_COLS: &str = "id, uid, created_at, updated_at, template, agent, title, origin, created_by, shadow, status, status_note, params_json, summary, event_id, goal_id, budget_nano, spent_nano, finished_at";

fn mission_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Mission> {
    let params: String = r.get(12)?;
    Ok(Mission {
        id: r.get(0)?,
        uid: r.get(1)?,
        created_at: r.get(2)?,
        updated_at: r.get(3)?,
        template: r.get(4)?,
        agent: r.get(5)?,
        title: r.get(6)?,
        origin: r.get(7)?,
        created_by: r.get(8)?,
        shadow: r.get(9)?,
        status: r.get(10)?,
        status_note: r.get(11)?,
        params: serde_json::from_str(&params).unwrap_or(Value::Null),
        summary: r.get(13)?,
        event_id: r.get(14)?,
        goal_id: r.get(15)?,
        budget_nano: r.get(16)?,
        spent_nano: r.get(17)?,
        finished_at: r.get(18)?,
        steps: Vec::new(),
    })
}

fn effect_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Effect> {
    Ok(Effect {
        id: r.get(0)?,
        idem_key: r.get(1)?,
        kind: r.get(2)?,
        subject: r.get(3)?,
        mission_id: r.get(4)?,
        step_id: r.get(5)?,
        status: r.get(6)?,
        detail: r.get(7)?,
        started_at: r.get(8)?,
        finished_at: r.get(9)?,
    })
}

const EFFECT_COLS: &str =
    "id, idem_key, kind, subject, mission_id, step_id, status, detail, started_at, finished_at";

impl CompanySession {
    /* ───────────────────────── Crear y consultar ───────────────────────── */

    /// Guarda una misión nueva con sus pasos. No ejecuta nada: eso lo hace [`Self::mission_advance`].
    pub(crate) fn mission_insert(&mut self, n: &NewMission) -> AppResult<Mission> {
        let user = self.actor_name()?;
        self.require("ventas.ver")?;
        if !ORIGINS.contains(&n.origin.as_str()) {
            return Err(AppError::Validation(
                "origen de la misión desconocido".into(),
            ));
        }
        if n.steps.is_empty() || n.steps.len() > MAX_STEPS {
            return Err(AppError::Validation(
                "una misión lleva entre 1 y 40 pasos".into(),
            ));
        }
        let active: Option<(i64, String)> = self
            .db
            .conn()
            .query_row(
                "SELECT id, title FROM agent_missions
                 WHERE template = ?1 AND shadow = ?2 AND status IN ('en_curso', 'espera_aprobacion', 'pausada')
                 ORDER BY id DESC LIMIT 1",
                params![n.template, n.shadow],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((id, title)) = active {
            return Err(AppError::Validation(format!(
                "ya hay una misión igual en curso (N.º {id}: {title}): termínala o cancélala antes de empezar otra"
            )));
        }
        let uid = uuid::Uuid::now_v7().to_string();
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        tx.execute(
            "INSERT INTO agent_missions (uid, created_at, updated_at, template, agent, title, origin, created_by,
                shadow, status, params_json, event_id, goal_id, budget_nano)
             VALUES (?1, ?2, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'en_curso', ?9, ?10, ?11, ?12)",
            params![
                uid,
                now,
                n.template,
                n.agent,
                clip(&n.title, 200),
                n.origin,
                user,
                n.shadow,
                n.params.to_string(),
                n.event_id,
                n.goal_id,
                n.budget_nano
            ],
        )?;
        let id = tx.last_insert_rowid();
        for (i, st) in n.steps.iter().enumerate() {
            tx.execute(
                "INSERT INTO agent_mission_steps (mission_id, seq, kind, title, effect, status, input_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'pendiente', ?6)",
                params![id, i as i64 + 1, st.kind, clip(&st.title, 200), st.effect, st.input.to_string()],
            )?;
        }
        log(
            &tx,
            &user,
            "create",
            "mision",
            &id.to_string(),
            &format!(
                "Creó la misión N.º {id} «{}»{}",
                clip(&n.title, 160),
                if n.shadow { " (modo sombra)" } else { "" }
            ),
            None,
        )?;
        tx.commit()?;
        self.mission_get(id)
    }

    /// Una misión con sus pasos.
    pub fn mission_get(&self, id: i64) -> AppResult<Mission> {
        self.require("ventas.ver")?;
        self.mission_load(id)
    }

    pub(crate) fn mission_load(&self, id: i64) -> AppResult<Mission> {
        let conn = self.db.conn();
        let mut m = conn
            .query_row(
                &format!("SELECT {MISSION_COLS} FROM agent_missions WHERE id = ?1"),
                [id],
                mission_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("esa misión".into()))?;
        let mut st = conn.prepare(&format!(
            "SELECT {STEP_COLS} FROM agent_mission_steps WHERE mission_id = ?1 ORDER BY seq"
        ))?;
        m.steps = st
            .query_map([id], step_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(m)
    }

    /// Las misiones, de la más nueva a la más antigua (sin los pasos).
    pub fn missions(&self, only_active: bool, limit: u32) -> AppResult<Vec<Mission>> {
        self.require("ventas.ver")?;
        let mut st = self.db.conn().prepare(&format!(
            "SELECT {MISSION_COLS} FROM agent_missions
             WHERE (?1 = 0 OR status IN ('en_curso', 'espera_aprobacion', 'pausada'))
             ORDER BY (status IN ('en_curso', 'espera_aprobacion', 'pausada')) DESC, id DESC LIMIT ?2"
        ))?;
        let rows = st
            .query_map(params![only_active, limit.clamp(1, 500)], mission_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /* ───────────────────────── Cambios de estado ───────────────────────── */

    fn step_set(
        &self,
        step_id: i64,
        status: &str,
        result: Option<&Value>,
        detail: Option<&str>,
    ) -> AppResult<()> {
        let done = matches!(status, "hecho" | "fallido" | "omitido");
        self.db.conn().execute(
            "UPDATE agent_mission_steps
             SET status = ?2,
                 result_json = COALESCE(?3, result_json),
                 detail = COALESCE(?4, detail),
                 finished_at = CASE WHEN ?5 THEN ?6 ELSE finished_at END
             WHERE id = ?1",
            params![
                step_id,
                status,
                result.map(Value::to_string),
                detail.map(|d| clip(d, 600)),
                done,
                now_utc()
            ],
        )?;
        Ok(())
    }

    fn step_start(&self, step_id: i64) -> AppResult<()> {
        self.db.conn().execute(
            "UPDATE agent_mission_steps
             SET status = 'en_curso', attempts = attempts + 1, started_at = ?2, finished_at = NULL
             WHERE id = ?1",
            params![step_id, now_utc()],
        )?;
        Ok(())
    }

    /// Guarda el avance de un paso que se hace por partes (para retomarlo sin repetir).
    pub(crate) fn mission_step_progress(&self, step_id: i64, progress: &Value) -> AppResult<()> {
        self.db.conn().execute(
            "UPDATE agent_mission_steps SET result_json = ?2 WHERE id = ?1",
            params![step_id, progress.to_string()],
        )?;
        Ok(())
    }

    fn mission_set(&self, id: i64, status: &str, note: Option<&str>) -> AppResult<()> {
        let done = !ACTIVE.contains(&status);
        self.db.conn().execute(
            "UPDATE agent_missions
             SET status = ?2, status_note = ?3, updated_at = ?4,
                 finished_at = CASE WHEN ?5 THEN ?4 ELSE NULL END
             WHERE id = ?1",
            params![id, status, note.map(|n| clip(n, 600)), now_utc(), done],
        )?;
        Ok(())
    }

    fn mission_finish(&mut self, m: &Mission, status: &str, summary: &str) -> AppResult<()> {
        let user = self.actor_name()?;
        let conn = self.db.conn();
        conn.execute(
            "UPDATE agent_mission_steps SET status = 'omitido', finished_at = ?2
             WHERE mission_id = ?1 AND status IN ('pendiente', 'en_curso', 'espera_aprobacion')",
            params![m.id, now_utc()],
        )?;
        conn.execute(
            "UPDATE agent_missions SET status = ?2, summary = ?3, status_note = NULL, updated_at = ?4, finished_at = ?4
             WHERE id = ?1",
            params![m.id, status, clip(summary, 1500), now_utc()],
        )?;
        log(
            conn,
            &user,
            "update",
            "mision",
            &m.id.to_string(),
            &format!(
                "Misión N.º {} «{}»: {} — {}",
                m.id,
                clip(&m.title, 120),
                status,
                clip(summary, 300)
            ),
            None,
        )?;
        self.approval_requests_void(m.id)?;
        Ok(())
    }

    /// Cancela una misión viva. Lo ya hecho queda hecho; lo que faltaba no se hace.
    pub fn mission_cancel(&mut self, id: i64, note: &str) -> AppResult<Mission> {
        self.require("ventas.ver")?;
        let m = self.mission_load(id)?;
        if !m.is_active() {
            return Err(AppError::Validation(format!(
                "esa misión ya está {}",
                m.status
            )));
        }
        let note = note.trim();
        let why = if note.is_empty() {
            "Cancelada.".to_string()
        } else {
            format!("Cancelada: {note}")
        };
        self.mission_finish(&m, "cancelada", &why)?;
        self.mission_load(id)
    }

    /// Pone en pausa una misión o la reanuda. Reanudar es decisión de la persona.
    pub fn mission_pause(&mut self, id: i64, paused: bool) -> AppResult<Mission> {
        self.require("ventas.ver")?;
        let m = self.mission_load(id)?;
        if !m.is_active() {
            return Err(AppError::Validation(format!(
                "esa misión ya está {}",
                m.status
            )));
        }
        if paused {
            if m.status != "pausada" {
                self.mission_set(id, "pausada", Some("La persona la dejó en pausa."))?;
            }
        } else {
            self.person_only("reanudar una misión")?;
            if self.effects_unknown_of(id)? > 0 {
                return Err(AppError::Validation(
                    "esta misión tiene un envío que no se sabe si salió: primero indica si salió o no".into(),
                ));
            }
            let waiting = m.steps.iter().any(|s| s.status == "espera_aprobacion");
            self.mission_set(
                id,
                if waiting {
                    "espera_aprobacion"
                } else {
                    "en_curso"
                },
                None,
            )?;
        }
        self.mission_load(id)
    }

    /// La persona decidió una solicitud de esta misión.
    pub(crate) fn mission_on_decision(
        &mut self,
        mission_id: i64,
        step_id: Option<i64>,
        approve: bool,
        note: &str,
    ) -> AppResult<()> {
        let m = self.mission_load(mission_id)?;
        if !m.is_active() {
            return Ok(());
        }
        let Some(step) = step_id.and_then(|id| m.steps.iter().find(|s| s.id == id)) else {
            return Ok(());
        };
        if step.status != "espera_aprobacion" {
            return Ok(());
        }
        if approve {
            let mut result = step.result.clone().unwrap_or_else(|| json!({}));
            result["aprobacion"] = json!("persona");
            self.step_set(
                step.id,
                "hecho",
                Some(&result),
                Some("Aprobado por la persona."),
            )?;
            // Si la misión estaba en pausa por otra razón, sigue en pausa.
            if m.status == "espera_aprobacion" {
                self.mission_set(mission_id, "en_curso", None)?;
            }
        } else {
            self.step_set(step.id, "omitido", None, Some("La persona no lo aprobó."))?;
            let why = if note.trim().is_empty() {
                "La persona no aprobó lo que proponía: no se hizo nada.".to_string()
            } else {
                format!(
                    "La persona no aprobó lo que proponía ({}): no se hizo nada.",
                    note.trim()
                )
            };
            self.mission_finish(&m, "cancelada", &why)?;
        }
        Ok(())
    }

    /* ───────────────────────── Avanzar ───────────────────────── */

    /// La aprobación que respalda a un paso con efecto: el paso de aprobación anterior más cercano.
    fn approval_before<'a>(m: &'a Mission, step: &MissionStep) -> Option<&'a MissionStep> {
        m.steps
            .iter()
            .filter(|s| s.seq < step.seq && s.effect == "aprobacion")
            .max_by_key(|s| s.seq)
    }

    /// Vuelve a pedir la aprobación: lo aprobado cambió o venció.
    fn mission_replan(
        &mut self,
        m: &Mission,
        approval: &MissionStep,
        why: &str,
    ) -> AppResult<bool> {
        if approval.attempts > MAX_REPLANS {
            self.step_set(approval.id, "fallido", None, Some(why))?;
            self.mission_finish(
                m,
                "fallida",
                &format!(
                    "Lo que había que hacer cambió varias veces antes de poder hacerlo: {why}"
                ),
            )?;
            return Ok(false);
        }
        self.db.conn().execute(
            "UPDATE agent_mission_steps
             SET status = 'pendiente', result_json = NULL, detail = ?3, finished_at = NULL
             WHERE mission_id = ?1 AND seq >= ?2 AND status NOT IN ('hecho', 'omitido') OR id = ?4",
            params![m.id, approval.seq, clip(why, 600), approval.id],
        )?;
        self.approval_requests_void(m.id)?;
        self.mission_set(m.id, "en_curso", None)?;
        Ok(true)
    }

    /// Comprueba que lo aprobado sigue siendo lo que se va a hacer. `Ok(None)`: no hacía falta o
    /// está vigente (con la huella a gastar). `Ok(Some(motivo))`: hay que volver a pedirla.
    fn approval_still_good(
        &self,
        m: &Mission,
        approval: &MissionStep,
    ) -> AppResult<Result<Option<(String, String)>, String>> {
        let result = approval.result.clone().unwrap_or_default();
        if result["usada"] == json!(true) {
            return Ok(Ok(None));
        }
        let kind = result["tipo"].as_str().unwrap_or_default().to_string();
        let hash = result["huella"].as_str().unwrap_or_default().to_string();
        if kind.is_empty() || hash.is_empty() {
            return Ok(Err("no quedó anotado qué se aprobó".into()));
        }
        let now = flows::approval_prepare(self, m, approval)?;
        if now.hash != hash {
            return Ok(Err(
                "lo que había que hacer cambió después de aprobarse (otros clientes, montos o textos)".into(),
            ));
        }
        if self.approval_open(&kind, &hash)?.is_none() {
            return Ok(Err("la aprobación venció antes de usarse".into()));
        }
        Ok(Ok(Some((kind, hash))))
    }

    fn approval_spend(&self, approval: &MissionStep, kind: &str, hash: &str) -> AppResult<()> {
        self.approval_use(kind, hash)?;
        let mut result = approval.result.clone().unwrap_or_else(|| json!({}));
        result["usada"] = json!(true);
        self.mission_step_progress(approval.id, &result)
    }

    /// Paso de aprobación: deja la solicitud en la bandeja, o sigue si el negocio dejó esta salida
    /// en manos del especialista.
    fn step_approval(&mut self, m: &Mission, step: &MissionStep) -> AppResult<Option<i64>> {
        let prep = flows::approval_prepare(self, m, step)?;
        if let Some(msg) = &prep.nothing {
            self.step_set(step.id, "omitido", None, Some(msg))?;
            self.mission_finish(m, "terminada", msg)?;
            return Ok(None);
        }
        self.db.conn().execute(
            "UPDATE agent_mission_steps SET attempts = attempts + 1, started_at = ?2 WHERE id = ?1",
            params![step.id, now_utc()],
        )?;
        let autonomy = self.agent_profile(&m.agent)?.autonomy;
        let asks = self.agent_policy()?.asks(&prep.kind);
        let base = json!({ "tipo": prep.kind, "huella": prep.hash, "titulo": prep.title });
        if autonomy == "solo" && !asks {
            let user = self.actor_name()?;
            let conn = self.db.conn();
            let expires = (time::OffsetDateTime::now_utc()
                + time::Duration::minutes(crate::agent_policy::INBOX_GRANT_MINUTES))
            .format(&time::format_description::well_known::Rfc3339)
            .unwrap_or_default();
            conn.execute(
                "INSERT INTO agent_approvals (at, kind, subject, hash, granted_by, expires_at)
                 VALUES (?1, ?2, ?3, ?4, 'política del negocio', ?5)",
                params![
                    now_utc(),
                    prep.kind,
                    clip(&prep.title, 1000),
                    prep.hash,
                    expires
                ],
            )?;
            log(
                conn,
                &user,
                "create",
                "aprobacion",
                &prep.kind,
                &format!(
                    "Sin preguntar (el especialista trabaja solo y la política no pregunta por «{}»): {}",
                    prep.kind,
                    clip(&prep.title, 300)
                ),
                None,
            )?;
            let mut result = base;
            result["aprobacion"] = json!("politica");
            self.step_set(
                step.id,
                "hecho",
                Some(&result),
                Some("No hizo falta preguntar: el negocio dejó esta salida en manos del especialista."),
            )?;
            return Ok(None);
        }
        let req = self.approval_request_new(&NewRequest {
            kind: &prep.kind,
            title: &prep.title,
            detail: &prep.detail,
            hash: &prep.hash,
            origin: "mision",
            agent: Some(&m.agent),
            mission_id: Some(m.id),
            step_id: Some(step.id),
        })?;
        let mut result = base;
        result["solicitud"] = json!(req);
        self.step_set(step.id, "espera_aprobacion", Some(&result), None)?;
        self.mission_set(m.id, "espera_aprobacion", None)?;
        Ok(Some(req))
    }

    /// Avanza una misión todo lo que se puede sin salir del negocio ni esperar a la persona, y dice
    /// qué toca después.
    pub fn mission_advance(&mut self, id: i64) -> AppResult<MissionNext> {
        self.require("ventas.ver")?;
        for _ in 0..(MAX_STEPS * 4) {
            let m = self.mission_load(id)?;
            if !m.is_active() {
                return Ok(MissionNext::Done);
            }
            if self.agents_paused()? {
                return Ok(MissionNext::Blocked(
                    "los agentes están en pausa en este negocio".into(),
                ));
            }
            if m.status == "pausada" {
                return Ok(MissionNext::Blocked(
                    m.status_note
                        .clone()
                        .unwrap_or_else(|| "la misión está en pausa".into()),
                ));
            }
            let Some(step) = m
                .steps
                .iter()
                .find(|s| !matches!(s.status.as_str(), "hecho" | "omitido"))
                .cloned()
            else {
                let summary = flows::summary(self, &m);
                self.mission_finish(&m, "terminada", &summary)?;
                return Ok(MissionNext::Done);
            };
            match step.status.as_str() {
                "desconocido" => {
                    self.mission_set(
                        id,
                        "pausada",
                        Some("No se sabe si un envío salió: una persona tiene que decirlo."),
                    )?;
                    continue;
                }
                "fallido" => {
                    let why = step
                        .detail
                        .clone()
                        .unwrap_or_else(|| "un paso falló".into());
                    self.mission_finish(&m, "fallida", &why)?;
                    return Ok(MissionNext::Done);
                }
                "espera_aprobacion" => {
                    let req = step.result.as_ref().and_then(|r| r["solicitud"].as_i64());
                    let status = match req {
                        Some(r) => self.approval_request_get(r)?.status,
                        None => "anulada".into(),
                    };
                    match status.as_str() {
                        "pendiente" => {
                            if m.status != "espera_aprobacion" {
                                self.mission_set(id, "espera_aprobacion", None)?;
                            }
                            return Ok(MissionNext::Waiting(req.unwrap_or_default()));
                        }
                        "aprobada" => {
                            self.mission_on_decision(id, Some(step.id), true, "")?;
                            continue;
                        }
                        "rechazada" => {
                            self.mission_on_decision(id, Some(step.id), false, "")?;
                            return Ok(MissionNext::Done);
                        }
                        _ => {
                            self.step_set(
                                step.id,
                                "omitido",
                                None,
                                Some("La solicitud venció sin respuesta."),
                            )?;
                            self.mission_finish(
                                &m,
                                "cancelada",
                                "La solicitud venció sin respuesta de la persona: no se hizo nada.",
                            )?;
                            return Ok(MissionNext::Done);
                        }
                    }
                }
                _ => {}
            }
            // Pendiente (o «en curso» que quedó de un cierre anterior y se retoma).
            match step.effect.as_str() {
                "aprobacion" => {
                    if m.shadow {
                        let prep = flows::approval_prepare(self, &m, &step)?;
                        if let Some(msg) = &prep.nothing {
                            self.step_set(step.id, "omitido", None, Some(msg))?;
                            self.mission_finish(&m, "terminada", msg)?;
                            return Ok(MissionNext::Done);
                        }
                        self.step_set(
                            step.id,
                            "omitido",
                            Some(
                                &json!({ "tipo": prep.kind, "titulo": prep.title, "sombra": true }),
                            ),
                            Some(&format!(
                                "Modo sombra: habría pedido tu aprobación para «{}».",
                                prep.title
                            )),
                        )?;
                        continue;
                    }
                    match self.step_approval(&m, &step) {
                        Ok(Some(req)) => return Ok(MissionNext::Waiting(req)),
                        Ok(None) => continue,
                        Err(e) => {
                            self.step_set(step.id, "fallido", None, Some(&e.to_string()))?;
                            self.mission_finish(&m, "fallida", &e.to_string())?;
                            return Ok(MissionNext::Done);
                        }
                    }
                }
                "interno" | "operacion" => {
                    if m.shadow && step.effect == "operacion" {
                        let note = flows::shadow_note(self, &m, &step);
                        self.step_set(
                            step.id,
                            "omitido",
                            Some(&json!({ "sombra": note })),
                            Some(&note),
                        )?;
                        continue;
                    }
                    let mut spend: Option<(MissionStep, String, String)> = None;
                    if step.effect == "operacion"
                        && let Some(approval) = Self::approval_before(&m, &step)
                    {
                        match self.approval_still_good(&m, approval)? {
                            Ok(Some((k, h))) => spend = Some((approval.clone(), k, h)),
                            Ok(None) => {}
                            Err(why) => {
                                if self.mission_replan(&m, approval, &why)? {
                                    continue;
                                }
                                return Ok(MissionNext::Done);
                            }
                        }
                    }
                    self.step_start(step.id)?;
                    // El paso se vuelve a leer: trae el intento y lo que alcanzó a avanzar antes.
                    let fresh = self.mission_load(id)?;
                    let cur = fresh
                        .steps
                        .iter()
                        .find(|s| s.id == step.id)
                        .cloned()
                        .unwrap_or(step.clone());
                    match flows::run_step(self, &fresh, &cur) {
                        Ok(StepOutcome::Done(v)) => {
                            if let Some((approval, k, h)) = &spend {
                                self.approval_spend(approval, k, h)?;
                            }
                            self.step_set(step.id, "hecho", Some(&v), None)?;
                        }
                        Ok(StepOutcome::Finish(summary)) => {
                            self.step_set(
                                step.id,
                                "hecho",
                                Some(&json!({ "resumen": summary })),
                                None,
                            )?;
                            let m2 = self.mission_load(id)?;
                            self.mission_finish(&m2, "terminada", &summary)?;
                            return Ok(MissionNext::Done);
                        }
                        Err(e) => {
                            self.step_set(step.id, "fallido", None, Some(&e.to_string()))?;
                            let m2 = self.mission_load(id)?;
                            self.mission_finish(&m2, "fallida", &e.to_string())?;
                            return Ok(MissionNext::Done);
                        }
                    }
                }
                "externo" => {
                    if m.shadow {
                        let note = flows::shadow_note(self, &m, &step);
                        self.step_set(
                            step.id,
                            "omitido",
                            Some(&json!({ "sombra": note })),
                            Some(&note),
                        )?;
                        continue;
                    }
                    return Ok(MissionNext::External(step.id));
                }
                other => {
                    let why = format!("clase de paso desconocida: {other}");
                    self.step_set(step.id, "fallido", None, Some(&why))?;
                    self.mission_finish(&m, "fallida", &why)?;
                    return Ok(MissionNext::Done);
                }
            }
        }
        Err(AppError::Validation(
            "la misión no termina de avanzar: revísala en Agentes".into(),
        ))
    }

    /* ───────────────────────── Pasos que salen del negocio ───────────────────────── */

    fn external_step(&self, step_id: i64) -> AppResult<(Mission, MissionStep)> {
        let mission_id: i64 = self
            .db
            .conn()
            .query_row(
                "SELECT mission_id FROM agent_mission_steps WHERE id = ?1",
                [step_id],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("ese paso".into()))?;
        let m = self.mission_load(mission_id)?;
        let step = m
            .steps
            .iter()
            .find(|s| s.id == step_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound("ese paso".into()))?;
        Ok((m, step))
    }

    /// Lo que tiene que salir en un paso externo. `None`: ahora no sale nada (la misión volvió a
    /// pedir aprobación, o ya no puede seguir): hay que llamar otra vez a [`Self::mission_advance`].
    /// Lo que ya salió en un intento anterior no vuelve en la lista.
    pub fn mission_external_plan(&mut self, step_id: i64) -> AppResult<Option<Vec<OutWork>>> {
        self.require("ventas.ver")?;
        let (m, step) = self.external_step(step_id)?;
        if !m.is_active() || m.status == "pausada" || m.shadow || step.effect != "externo" {
            return Ok(None);
        }
        if self.agents_paused()? {
            return Ok(None);
        }
        let next = m
            .steps
            .iter()
            .find(|s| !matches!(s.status.as_str(), "hecho" | "omitido"))
            .map(|s| s.id);
        if next != Some(step_id) || !matches!(step.status.as_str(), "pendiente" | "en_curso") {
            return Ok(None);
        }
        let open: i64 = self.db.conn().query_row(
            "SELECT count(*) FROM agent_effects WHERE step_id = ?1 AND status IN ('en_curso', 'desconocido')",
            [step_id],
            |r| r.get(0),
        )?;
        if open > 0 {
            return Err(AppError::Validation(
                "hay un envío de este paso que no se sabe si salió: primero hay que resolverlo"
                    .into(),
            ));
        }
        let approval = Self::approval_before(&m, &step).cloned();
        let mut spend = None;
        if let Some(a) = &approval {
            match self.approval_still_good(&m, a)? {
                Ok(Some(kh)) => spend = Some(kh),
                Ok(None) => {}
                Err(why) => {
                    self.mission_replan(&m, a, &why)?;
                    return Ok(None);
                }
            }
        }
        let works = match flows::external_plan(self, &m, &step) {
            Ok(ExternalPlan::Work(w)) => w,
            Ok(ExternalPlan::Replan(why)) => {
                match &approval {
                    Some(a) => {
                        self.mission_replan(&m, a, &why)?;
                    }
                    None => {
                        self.step_set(step.id, "fallido", None, Some(&why))?;
                        self.mission_finish(&m, "fallida", &why)?;
                    }
                }
                return Ok(None);
            }
            Err(e) => {
                self.step_set(step.id, "fallido", None, Some(&e.to_string()))?;
                self.mission_finish(&m, "fallida", &e.to_string())?;
                return Ok(None);
            }
        };
        if let (Some(a), Some((k, h))) = (&approval, &spend) {
            self.approval_spend(a, k, h)?;
        }
        if step.status == "pendiente" {
            self.step_start(step.id)?;
        }
        let mut out = Vec::new();
        for w in works {
            let done: Option<String> = self
                .db
                .conn()
                .query_row(
                    "SELECT status FROM agent_effects WHERE idem_key = ?1",
                    [&w.idem_key],
                    |r| r.get(0),
                )
                .optional()?;
            if done.as_deref() != Some("hecho") {
                out.push(w);
            }
        }
        Ok(Some(out))
    }

    /// Anota que un efecto va a salir, **antes** de salir. `false`: con esa llave ya salió antes y
    /// no hay que enviarlo otra vez.
    pub fn mission_effect_begin(&mut self, step_id: i64, w: &OutWork) -> AppResult<bool> {
        self.require("ventas.ver")?;
        let (m, _) = self.external_step(step_id)?;
        self.effect_begin(&w.idem_key, "correo", &w.subject, Some(m.id), Some(step_id))
    }

    /// Anota un efecto externo antes de que salga. Sirve también fuera de una misión.
    pub(crate) fn effect_begin(
        &mut self,
        key: &str,
        kind: &str,
        subject: &str,
        mission_id: Option<i64>,
        step_id: Option<i64>,
    ) -> AppResult<bool> {
        let conn = self.db.conn();
        let found: Option<(i64, String)> = conn
            .query_row(
                "SELECT id, status FROM agent_effects WHERE idem_key = ?1",
                [key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        match found {
            None => {
                conn.execute(
                    "INSERT INTO agent_effects (idem_key, kind, subject, mission_id, step_id, status, started_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, 'en_curso', ?6)",
                    params![key, kind, clip(subject, 300), mission_id, step_id, now_utc()],
                )?;
                Ok(true)
            }
            Some((_, st)) if st == "hecho" => Ok(false),
            Some((id, st)) if st == "fallido" => {
                conn.execute(
                    "UPDATE agent_effects SET status = 'en_curso', detail = NULL, started_at = ?2, finished_at = NULL,
                        mission_id = ?3, step_id = ?4
                     WHERE id = ?1",
                    params![id, now_utc(), mission_id, step_id],
                )?;
                Ok(true)
            }
            Some(_) => Err(AppError::Validation(
                "no se sabe si ese envío ya salió: una persona tiene que decirlo antes de reintentarlo".into(),
            )),
        }
    }

    pub(crate) fn effect_finish(&mut self, key: &str, ok: bool, detail: &str) -> AppResult<()> {
        self.db.conn().execute(
            "UPDATE agent_effects SET status = ?2, detail = ?3, finished_at = ?4
             WHERE idem_key = ?1 AND status = 'en_curso'",
            params![
                key,
                if ok { "hecho" } else { "fallido" },
                (!detail.trim().is_empty()).then(|| clip(detail.trim(), 300)),
                now_utc()
            ],
        )?;
        Ok(())
    }

    /// Registra cómo salió un efecto: el correo en su registro y el efecto como hecho o fallido.
    pub fn mission_effect_done(
        &mut self,
        _step_id: i64,
        w: &OutWork,
        result: &Result<(), String>,
    ) -> AppResult<()> {
        self.require("ventas.ver")?;
        let user = self.actor_name()?;
        self.mail_record_as(&w.mail, result, &format!("{user} (misión)"))?;
        self.effect_finish(
            &w.idem_key,
            result.is_ok(),
            result.as_ref().err().map(String::as_str).unwrap_or(""),
        )
    }

    /// Cierra un paso externo: cuenta lo que salió y lo que no, y deja el paso hecho (o fallido si
    /// no salió nada).
    pub fn mission_external_close(&mut self, step_id: i64) -> AppResult<()> {
        self.require("ventas.ver")?;
        let (m, step) = self.external_step(step_id)?;
        if step.status != "en_curso" {
            return Ok(());
        }
        let (sent, failed, open, errors) = {
            let conn = self.db.conn();
            let count = |status: &str| -> AppResult<i64> {
                Ok(conn.query_row(
                    "SELECT count(*) FROM agent_effects WHERE step_id = ?1 AND status = ?2",
                    params![step_id, status],
                    |r| r.get(0),
                )?)
            };
            let mut st = conn.prepare(
                "SELECT subject || ': ' || COALESCE(detail, 'no salió') FROM agent_effects
                 WHERE step_id = ?1 AND status = 'fallido' ORDER BY id LIMIT 10",
            )?;
            let errors: Vec<String> = st
                .query_map([step_id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            (
                count("hecho")?,
                count("fallido")?,
                count("en_curso")? + count("desconocido")?,
                errors,
            )
        };
        if open > 0 {
            return Ok(());
        }
        let result = json!({ "enviados": sent, "fallidos": failed, "errores": errors });
        if sent == 0 && failed > 0 {
            let why = format!(
                "No salió ninguno de los {failed} envíos: {}",
                errors.join("; ")
            );
            self.step_set(step_id, "fallido", Some(&result), Some(&why))?;
            self.mission_finish(&m, "fallida", &why)?;
        } else {
            self.step_set(step_id, "hecho", Some(&result), None)?;
        }
        Ok(())
    }

    /* ───────────────────────── Recuperación ───────────────────────── */

    /// Deja en un estado conocido lo que quedó a medias. `startup`: se llama al abrir el negocio,
    /// cuando nada puede estar saliendo de verdad; si no, solo toca lo que lleva más de diez
    /// minutos «en curso».
    pub fn missions_recover(&mut self, startup: bool) -> AppResult<Recovery> {
        // Al abrir el negocio corre aunque todavía nadie haya iniciado sesión: es mantención.
        if !startup {
            self.actor()?;
        }
        let age = if startup { -1 } else { STALE_MINUTES };
        let conn = self.db.conn();
        let unknown = conn.execute(
            "UPDATE agent_effects SET status = 'desconocido',
                detail = 'NÚCLEO se cerró o la conexión se cortó antes de saber si salió'
             WHERE status = 'en_curso' AND (julianday('now') - julianday(started_at)) * 1440 > ?1",
            [age],
        )? as i64;
        conn.execute(
            "UPDATE agent_mission_steps SET status = 'desconocido'
             WHERE status = 'en_curso' AND id IN (SELECT step_id FROM agent_effects WHERE status = 'desconocido')",
            [],
        )?;
        let paused = conn.execute(
            "UPDATE agent_missions SET status = 'pausada', updated_at = ?1,
                status_note = 'No se sabe si un envío salió: una persona tiene que decirlo.'
             WHERE status IN ('en_curso', 'espera_aprobacion')
               AND id IN (SELECT mission_id FROM agent_mission_steps WHERE status = 'desconocido')",
            [now_utc()],
        )? as i64;
        // Lo demás que quedó «en curso» se retoma: lo interno se repite completo (o sigue desde su
        // avance guardado) y lo externo salta lo que ya salió.
        let resumed = conn.execute(
            "UPDATE agent_mission_steps SET status = 'pendiente'
             WHERE status = 'en_curso'
               AND (?1 < 0 OR (julianday('now') - julianday(started_at)) * 1440 > ?1)
               AND mission_id IN (SELECT id FROM agent_missions WHERE status IN ('en_curso', 'espera_aprobacion', 'pausada'))",
            [age],
        )? as i64;
        Ok(Recovery {
            unknown_effects: unknown,
            resumed_steps: resumed,
            paused_missions: paused,
        })
    }

    fn effects_unknown_of(&self, mission_id: i64) -> AppResult<i64> {
        Ok(self.db.conn().query_row(
            "SELECT count(*) FROM agent_effects WHERE mission_id = ?1 AND status = 'desconocido'",
            [mission_id],
            |r| r.get(0),
        )?)
    }

    /// Deja anotado que la misión espera el horario de envío del negocio (no cambia su estado:
    /// sigue en curso y retoma sola cuando abre).
    pub fn mission_wait_hours(&mut self, id: i64, opens: &str) -> AppResult<Mission> {
        self.require("ventas.ver")?;
        self.db.conn().execute(
            "UPDATE agent_missions SET status_note = ?2, updated_at = ?3
             WHERE id = ?1 AND status = 'en_curso'",
            params![
                id,
                format!("Espera el horario de envío del negocio: sale el {opens}."),
                now_utc()
            ],
        )?;
        self.mission_load(id)
    }

    /// Misiones en curso (no en sombra) que no esperan a la persona: las que el Director puede
    /// seguir avanzando solo.
    pub fn missions_runnable(&self) -> AppResult<Vec<i64>> {
        self.require("ventas.ver")?;
        let mut st = self
            .db
            .conn()
            .prepare("SELECT id FROM agent_missions WHERE status = 'en_curso' ORDER BY id")?;
        let ids = st
            .query_map([], |r| r.get(0))?
            .collect::<Result<Vec<i64>, _>>()?;
        Ok(ids)
    }

    /// Los efectos externos que no se sabe si salieron.
    pub fn effects_unknown(&self) -> AppResult<Vec<Effect>> {
        self.require("ventas.ver")?;
        let mut st = self.db.conn().prepare(&format!(
            "SELECT {EFFECT_COLS} FROM agent_effects WHERE status = 'desconocido' ORDER BY id"
        ))?;
        let rows = st
            .query_map([], effect_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Los efectos de una misión (para verla completa).
    pub fn mission_effects(&self, mission_id: i64) -> AppResult<Vec<Effect>> {
        self.require("ventas.ver")?;
        let mut st = self.db.conn().prepare(&format!(
            "SELECT {EFFECT_COLS} FROM agent_effects WHERE mission_id = ?1 ORDER BY id"
        ))?;
        let rows = st
            .query_map([mission_id], effect_row)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// La persona dice si un envío de resultado desconocido salió o no. Si salió, queda hecho y no
    /// se repite; si no salió, se puede reintentar. Cuando no quedan dudas, la misión sigue.
    pub fn effect_resolve(&mut self, effect_id: i64, happened: bool) -> AppResult<Effect> {
        let actor = self.actor()?;
        actor.require("ventas.ver")?;
        self.person_only("decir si un envío salió")?;
        let user = actor.username.clone();
        let e = self
            .db
            .conn()
            .query_row(
                &format!("SELECT {EFFECT_COLS} FROM agent_effects WHERE id = ?1"),
                [effect_id],
                effect_row,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("ese envío".into()))?;
        if e.status != "desconocido" {
            return Err(AppError::Validation(format!(
                "ese envío ya está {}",
                e.status
            )));
        }
        let conn = self.db.conn();
        conn.execute(
            "UPDATE agent_effects SET status = ?2, detail = ?3, finished_at = ?4, resolved_by = ?5 WHERE id = ?1",
            params![
                effect_id,
                if happened { "hecho" } else { "fallido" },
                if happened {
                    "La persona confirmó que sí salió."
                } else {
                    "La persona confirmó que no salió."
                },
                now_utc(),
                user
            ],
        )?;
        log(
            conn,
            &user,
            "update",
            "mision",
            &e.mission_id.unwrap_or_default().to_string(),
            &format!(
                "Indicó que «{}» {} salió",
                clip(&e.subject, 200),
                if happened { "sí" } else { "no" }
            ),
            None,
        )?;
        if let (Some(mission), Some(step)) = (e.mission_id, e.step_id) {
            let left: i64 = conn.query_row(
                "SELECT count(*) FROM agent_effects WHERE step_id = ?1 AND status = 'desconocido'",
                [step],
                |r| r.get(0),
            )?;
            if left == 0 {
                conn.execute(
                    "UPDATE agent_mission_steps SET status = 'pendiente' WHERE id = ?1 AND status = 'desconocido'",
                    [step],
                )?;
                if self.effects_unknown_of(mission)? == 0 {
                    conn.execute(
                        "UPDATE agent_missions SET status = 'en_curso', status_note = NULL, updated_at = ?2
                         WHERE id = ?1 AND status = 'pausada'",
                        params![mission, now_utc()],
                    )?;
                }
            }
        }
        Ok(self.db.conn().query_row(
            &format!("SELECT {EFFECT_COLS} FROM agent_effects WHERE id = ?1"),
            [effect_id],
            effect_row,
        )?)
    }
}

/// Corre una misión hasta donde se pueda con este transporte: avanza lo interno y envía lo externo
/// de a uno, anotando cada envío antes y después. La capa de escritorio hace lo mismo sin tener
/// tomada la sesión mientras sale a la red.
pub fn run(s: &mut CompanySession, id: i64, transport: &dyn MailTransport) -> AppResult<Mission> {
    for _ in 0..MAX_STEPS {
        match s.mission_advance(id)? {
            MissionNext::External(step) => {
                let Some(work) = s.mission_external_plan(step)? else {
                    continue;
                };
                for w in &work {
                    if !s.mission_effect_begin(step, w)? {
                        continue;
                    }
                    let r = transport.send(&w.mail);
                    s.mission_effect_done(step, w, &r)?;
                }
                s.mission_external_close(step)?;
            }
            _ => break,
        }
    }
    s.mission_load(id)
}
