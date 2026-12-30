//! Turnos (D-AGENTE-17): cada especialista trabaja a sus horas.
//!
//! Un turno es una pasada de una sola área (`pass.ts`): el especialista revisa lo suyo con el modelo y
//! deja propuestas numeradas. El motor de la pasada corre en la interfaz del computador central; aquí
//! se decide **cuándo** le toca a cada uno y cuánta confianza se ha ganado.
//!
//! Le toca cuando está encendido, los agentes no están en pausa, el asistente está conectado, es día
//! de semana y pasó una de sus horas hace menos de [`CATCH_UP_MIN`] minutos sin que haya trabajado
//! desde entonces (así, si el computador estaba apagado a las 8:45, lo hace al abrir).

use crate::agents::{CATALOG, GRADUATION_STREAK, spec};
use crate::company::CompanySession;
use crate::recall_ops::PassProposal;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

/// Cuánto después de su hora se hace igual un turno que no se pudo hacer a tiempo.
pub const CATCH_UP_MIN: i64 = 180;
pub const MAX_HOURS: usize = 6;
const KEY: &str = "turnos";

/// La pasada completa sola, a una hora fija.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ShiftSettings {
    /// Horas de la pasada completa («08:35»); vacío = solo cuando la persona la pide.
    pub full_hours: String,
}

/// A quién le toca trabajar ahora.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ShiftDue {
    /// Vacío = la pasada completa.
    pub agent: String,
    pub name: String,
    pub parts: Vec<String>,
    pub autonomy: String,
    pub hour: String,
    /// Un turno de hoy que quedó a medias y se retoma.
    pub resume: Option<String>,
}

/// «8:45, 13:00» → «08:45,13:00», ordenadas y sin repetir.
pub fn parse_hours(s: &str) -> AppResult<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for h in s
        .split([',', ';', ' '])
        .map(str::trim)
        .filter(|h| !h.is_empty())
    {
        let ok = h.split_once(':').and_then(|(a, b)| {
            let (x, y) = (a.parse::<u32>().ok()?, b.parse::<u32>().ok()?);
            (x < 24 && y < 60 && b.len() == 2).then(|| format!("{x:02}:{y:02}"))
        });
        let Some(t) = ok else {
            return Err(AppError::Validation(format!(
                "«{h}» no es una hora: escribe por ejemplo 08:45"
            )));
        };
        if !out.contains(&t) {
            out.push(t);
        }
    }
    if out.len() > MAX_HOURS {
        return Err(AppError::Validation(format!(
            "hasta {MAX_HOURS} turnos al día por especialista"
        )));
    }
    out.sort();
    Ok(out)
}

fn minutes(hhmm: &str) -> i64 {
    hhmm.split_once(':').map_or(0, |(h, m)| {
        h.parse::<i64>().unwrap_or(0) * 60 + m.parse::<i64>().unwrap_or(0)
    })
}

/// La última hora que ya pasó y todavía se puede hacer.
pub fn due_hour(hours: &[String], now: &str) -> Option<String> {
    let n = minutes(now);
    hours
        .iter()
        .rfind(|h| minutes(h) <= n)
        .filter(|h| n - minutes(h) <= CATCH_UP_MIN)
        .cloned()
}

/// Lo que se decidió de lo que propuso un especialista, de lo más nuevo a lo más viejo: `true` = se
/// hizo tal cual; `false` = se descartó o hubo que corregirlo.
pub fn verdicts(list: &[PassProposal]) -> Vec<bool> {
    list.iter()
        .rev()
        .filter(|p| p.tool.is_some())
        .filter_map(|p| match p.state.as_str() {
            "hecha" => Some(!p.edited),
            "descartada" => Some(p.outcome.starts_with("Ya no corresponde")),
            _ => None,
        })
        .collect()
}

impl CompanySession {
    pub fn shift_settings(&self) -> AppResult<ShiftSettings> {
        self.actor()?;
        Ok(nucleo_db::core::get_setting(self.db.conn(), KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    pub fn shift_settings_save(&mut self, s: &ShiftSettings) -> AppResult<ShiftSettings> {
        let user = self.require("config.editar")?.username.clone();
        self.person_only("cambiar los turnos")?;
        let next = ShiftSettings {
            full_hours: parse_hours(&s.full_hours)?.join(","),
        };
        nucleo_db::core::set_setting(
            self.db.conn(),
            KEY,
            &serde_json::to_value(&next).unwrap_or_default(),
        )?;
        log(
            self.db.conn(),
            &user,
            "update",
            "configuracion",
            KEY,
            &if next.full_hours.is_empty() {
                "La pasada completa se hace solo cuando la pide".to_string()
            } else {
                format!("La pasada completa se hace sola a las {}", next.full_hours)
            },
            None,
        )?;
        Ok(next)
    }

    /// Cómo le ha ido a un especialista con sus propuestas: (hechas tal cual, descartadas o
    /// corregidas, seguidas sin corregir).
    pub(crate) fn proposal_record(&self, agent: &str) -> AppResult<(i64, i64, i64)> {
        let Some(a) = spec(agent).filter(|a| !a.parts.is_empty()) else {
            return Ok((0, 0, 0));
        };
        let mut st = self
            .db
            .conn()
            .prepare("SELECT proposals FROM assistant_passes ORDER BY id DESC LIMIT 90")?;
        let raw = st
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut all: Vec<bool> = Vec::new();
        for j in raw {
            let list: Vec<PassProposal> = serde_json::from_str(&j).unwrap_or_default();
            let mine: Vec<PassProposal> = list
                .into_iter()
                .filter(|p| a.parts.contains(&p.part.as_str()))
                .collect();
            all.extend(verdicts(&mine));
        }
        let ok = all.iter().filter(|v| **v).count() as i64;
        let streak = all.iter().take_while(|v| **v).count() as i64;
        Ok((ok, all.len() as i64 - ok, streak))
    }

    /// ¿Se ganó trabajar solo? Con su evaluación aprobada, o con la evidencia de este negocio.
    pub(crate) fn can_go_alone(&self, agent: &str) -> AppResult<bool> {
        let Some(a) = spec(agent) else {
            return Ok(false);
        };
        Ok(a.evaluated || self.proposal_record(agent)?.2 >= GRADUATION_STREAK)
    }

    /// A quién le toca trabajar ahora, si a alguien.
    pub fn shift_due(&self) -> AppResult<Option<ShiftDue>> {
        let (day, now, weekday): (String, String, String) = self.db.conn().query_row(
            "SELECT date('now', 'localtime'), strftime('%H:%M', 'now', 'localtime'), strftime('%w', 'now', 'localtime')",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        self.shift_due_at(&day, &now, weekday.parse().unwrap_or(0))
    }

    pub(crate) fn shift_due_at(
        &self,
        day: &str,
        now: &str,
        weekday: u8,
    ) -> AppResult<Option<ShiftDue>> {
        self.actor()?;
        if !(1..=5).contains(&weekday)
            || self.agents_paused()?
            || !self.assistant_status()?.configured
        {
            return Ok(None);
        }
        let conn = self.db.conn();
        let mut out: Vec<ShiftDue> = Vec::new();
        if let Some(hour) = due_hour(&parse_hours(&self.shift_settings()?.full_hours)?, now) {
            out.push(ShiftDue {
                agent: String::new(),
                name: "Pasada completa".into(),
                parts: Vec::new(),
                autonomy: "aprobacion".into(),
                hour,
                resume: None,
            });
        }
        for a in CATALOG.iter().filter(|a| !a.parts.is_empty()) {
            let row: Option<(bool, String, String)> = conn
                .query_row(
                    "SELECT enabled, autonomy, hours FROM agent_profiles WHERE agent = ?1",
                    [a.id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let Some((true, autonomy, hours)) = row else {
                continue;
            };
            let Some(hour) = due_hour(&parse_hours(&hours).unwrap_or_default(), now) else {
                continue;
            };
            // La autonomía se revisa cada vez: si dejó de cumplirse, vuelve a pedir aprobación.
            let autonomy = if autonomy == "solo" && !self.can_go_alone(a.id)? {
                "aprobacion".to_string()
            } else {
                autonomy
            };
            out.push(ShiftDue {
                agent: a.id.into(),
                name: a.name.into(),
                parts: a.parts.iter().map(|p| p.to_string()).collect(),
                autonomy,
                hour,
                resume: None,
            });
        }
        out.sort_by(|x, y| x.hour.cmp(&y.hour));
        for mut d in out {
            // Lo que ya trabajó hoy desde esa hora (una pasada completa cuenta para todos).
            let done: Option<(String, String)> = conn
                .query_row(
                    "SELECT uid, status FROM assistant_passes
                     WHERE day = ?1 AND strftime('%H:%M', started_at, 'localtime') >= ?2 AND (agent = ?3 OR agent = '')
                     ORDER BY id DESC LIMIT 1",
                    params![day, d.hour, d.agent],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            match done {
                None => return Ok(Some(d)),
                Some((uid, status)) if status == "detenida" => {
                    let same: bool = conn.query_row(
                        "SELECT agent = ?2 FROM assistant_passes WHERE uid = ?1",
                        params![uid, d.agent],
                        |r| r.get(0),
                    )?;
                    if same {
                        d.resume = Some(uid);
                        return Ok(Some(d));
                    }
                }
                Some(_) => {}
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn las_horas_se_ordenan_y_se_validan() {
        assert_eq!(parse_hours("13:00, 8:45;8:45").unwrap(), ["08:45", "13:00"]);
        assert!(parse_hours("25:00").is_err() && parse_hours("8:5").is_err());
        assert!(parse_hours("").unwrap().is_empty());
        let h = parse_hours("08:45,13:00").unwrap();
        assert_eq!(due_hour(&h, "08:44"), None);
        assert_eq!(due_hour(&h, "09:10").as_deref(), Some("08:45"));
        assert_eq!(due_hour(&h, "13:00").as_deref(), Some("13:00"));
        assert_eq!(due_hour(&h, "16:01"), None);
    }

    #[test]
    fn la_confianza_se_cuenta_por_lo_que_se_hizo_tal_cual() {
        let p = |state: &str, edited: bool, outcome: &str| PassProposal {
            tool: Some("correo_responder".into()),
            state: state.into(),
            edited,
            outcome: outcome.into(),
            ..Default::default()
        };
        let list = [
            p("descartada", false, ""),
            p("hecha", false, ""),
            p("propuesta", false, ""),
            p(
                "descartada",
                false,
                "Ya no corresponde: respondió la persona",
            ),
            p("hecha", true, ""),
            p("hecha", false, ""),
        ];
        assert_eq!(verdicts(&list), [true, false, true, true, false]);
    }

    #[test]
    fn a_cada_uno_le_toca_a_su_hora_una_vez() {
        use crate::agents::AgentProfileInput;
        use crate::assistant_ops::AssistantSetup;
        use crate::recall_ops::{PassSave, PassStep};
        let dir = tempfile::tempdir().unwrap();
        let mut app =
            crate::AppService::open(dir.path(), Box::new(crate::MemoryKeyStore::default()))
                .unwrap();
        let c = app
            .create_company("Prueba", crate::BusinessProfile::Empresa)
            .unwrap();
        let mut s = app.open_company(&c.company.uid).unwrap();
        s.assistant_save(&AssistantSetup {
            key: format!("sk-ant-{}", "x".repeat(60)),
            model_fast: "claude-haiku-5-5".into(),
            model_smart: "claude-opus-5-6".into(),
            api_version: "2023-06-01".into(),
            usd_clp: 950,
            ..Default::default()
        })
        .unwrap();
        s.set_agent_profile(&AgentProfileInput {
            agent: "correo".into(),
            enabled: true,
            autonomy: "aprobacion".into(),
            budget_cents: 0,
            hours: Some("00:00".into()),
        })
        .unwrap();
        let today = crate::sales_ops::local_today(s.db.conn()).unwrap();
        // Fin de semana no; a su hora sí, con lo que tiene que revisar.
        assert!(s.shift_due_at(&today, "00:10", 6).unwrap().is_none());
        let d = s.shift_due_at(&today, "00:10", 2).unwrap().unwrap();
        assert_eq!((d.agent.as_str(), d.hour.as_str()), ("correo", "00:00"));
        assert_eq!(d.parts, ["correos"]);
        // Muy tarde ya no: espera su próxima hora.
        assert!(s.shift_due_at(&today, "04:00", 2).unwrap().is_none());
        // Empezó y se detuvo: se retoma ese mismo. Terminado, no le toca otra vez.
        let step = [PassStep {
            id: "correos".into(),
            ..Default::default()
        }];
        let p = s.assistant_pass_start("", &step, "correo").unwrap();
        assert!(s.shift_due_at(&today, "00:10", 2).unwrap().is_none());
        let mut save = PassSave {
            status: "detenida".into(),
            steps: step.to_vec(),
            ..Default::default()
        };
        s.assistant_pass_save(&p.uid, &save).unwrap();
        let d = s.shift_due_at(&today, "00:10", 2).unwrap().unwrap();
        assert_eq!(d.resume.as_deref(), Some(p.uid.as_str()));
        save.status = "lista".into();
        s.assistant_pass_save(&p.uid, &save).unwrap();
        assert!(s.shift_due_at(&today, "00:10", 2).unwrap().is_none());
    }
}
