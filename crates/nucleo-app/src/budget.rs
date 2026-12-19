//! Presupuesto de IA: se reserva antes de llamar y se cobra lo real al responder.
//!
//! El tope del mes ya existía, pero se revisaba mirando solo lo gastado: con dos tareas a la vez
//! las dos pasaban y entre ambas podían superarlo. Aquí cada llamada **reserva** primero su costo
//! máximo (lo que pesa lo que manda más todo lo que puede responder, al precio del modelo); si lo
//! gastado más lo reservado más esta reserva no cabe en el tope, la llamada no sale. Al llegar la
//! respuesta la reserva se cambia por el costo real; si la llamada falla, se libera.
//!
//! Tres topes, del más amplio al más fino, y los tres se revisan en la misma operación:
//! el del mes (Configuración → Asistente), el de cada especialista (`agent_profiles.budget_cents`)
//! y el de cada misión (`agent_missions.budget_nano`). Un tope en cero significa «sin tope».
//!
//! Una reserva que nadie cerró (se cortó la luz en plena llamada) deja de contar a los
//! [`HOLD_MINUTES`] minutos: nunca bloquea el presupuesto para siempre.

use crate::assistant_ops::{ModelPrice, price_for};
use crate::company::CompanySession;
use crate::sales_ops::local_today;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;

/// Minutos que una reserva sin cerrar sigue contando.
pub const HOLD_MINUTES: i64 = 10;
const NANO_PER_CENT: i64 = 10_000_000;
/// Caracteres por token al estimar lo que se manda. Se estima por lo alto (el español ronda los
/// cuatro): reservar de más solo demora una llamada, reservar de menos rompe el tope.
const CHARS_PER_TOKEN: i64 = 3;

/// A quién se le carga una llamada.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BudgetOwner {
    /// Especialista («cobranza», «comercial»…); vacío = el asistente de siempre.
    pub agent: String,
    pub mission_id: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct AgentSpend {
    pub agent: String,
    pub budget_nano: i64,
    pub spent_nano: i64,
    pub held_nano: i64,
    pub calls: i64,
}

/// Lo gastado y lo reservado este mes, en total y por especialista.
#[derive(Debug, Clone, Default, Serialize)]
pub struct BudgetView {
    pub month: String,
    pub budget_nano: i64,
    pub spent_nano: i64,
    pub held_nano: i64,
    pub usd_clp: i64,
    pub by_agent: Vec<AgentSpend>,
    /// Lo que este número no incluye (para decirlo en pantalla, H-13).
    pub not_measured: String,
}

/// Costo máximo de una llamada antes de hacerla: todo el cuerpo como entrada (al precio más caro
/// entre leer y escribir caché) más el tope de salida completo.
pub fn estimate_nano(prices: &[ModelPrice], model: &str, body: &Value) -> i64 {
    let Some(p) = price_for(prices, model) else {
        return 0;
    };
    let chars = serde_json::to_string(body).map(|s| s.len()).unwrap_or(0) as i64;
    let input = chars / CHARS_PER_TOKEN + 1;
    let output = body["max_tokens"].as_i64().unwrap_or(0).max(0);
    let above = p.tier_tokens > 0 && input > p.tier_tokens;
    let (pi, pw, po) = if above {
        (p.input_above, p.cache_write_above, p.output_above)
    } else {
        (p.input, p.cache_write, p.output)
    };
    input * pi.max(pw) + output * po
}

fn money(nano: i64) -> String {
    let cents = nano / NANO_PER_CENT;
    format!("US${}.{:02}", cents / 100, cents % 100)
}

impl CompanySession {
    /// Suelta las reservas que nadie cerró a tiempo.
    fn budget_sweep(&self) -> AppResult<()> {
        self.db.conn().execute(
            "UPDATE agent_budget_holds SET status = 'liberada', closed_at = ?1
             WHERE status = 'abierta'
               AND at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?2)",
            params![now_utc(), format!("-{HOLD_MINUTES} minutes")],
        )?;
        Ok(())
    }

    fn month_now(&self) -> AppResult<String> {
        Ok(local_today(self.db.conn())?[..7].to_string())
    }

    /// Gastado y reservado del mes para un filtro (`None` = todo el negocio).
    fn budget_used(&self, month: &str, agent: Option<&str>) -> AppResult<(i64, i64)> {
        let conn = self.db.conn();
        let (spent, held): (i64, i64) = match agent {
            None => (
                conn.query_row(
                    "SELECT coalesce(sum(cost_nano), 0) FROM assistant_usage WHERE substr(day, 1, 7) = ?1",
                    [month],
                    |r| r.get(0),
                )?,
                conn.query_row(
                    "SELECT coalesce(sum(hold_nano), 0) FROM agent_budget_holds WHERE status = 'abierta' AND month = ?1",
                    [month],
                    |r| r.get(0),
                )?,
            ),
            Some(a) => (
                conn.query_row(
                    "SELECT coalesce(sum(cost_nano), 0) FROM assistant_usage
                     WHERE substr(day, 1, 7) = ?1 AND coalesce(agent, '') = ?2",
                    params![month, a],
                    |r| r.get(0),
                )?,
                conn.query_row(
                    "SELECT coalesce(sum(hold_nano), 0) FROM agent_budget_holds
                     WHERE status = 'abierta' AND month = ?1 AND agent = ?2",
                    params![month, a],
                    |r| r.get(0),
                )?,
            ),
        };
        Ok((spent, held))
    }

    /// Reserva el costo máximo de una llamada. Devuelve la reserva, o el motivo por el que no cabe.
    /// Va en una sola transacción: entre revisar y anotar no se cuela otra llamada.
    pub(crate) fn budget_reserve(
        &self,
        estimate: i64,
        month_cap_cents: i64,
        owner: &BudgetOwner,
        run_id: &str,
    ) -> AppResult<i64> {
        let conn = self.db.conn();
        let tx = conn.unchecked_transaction()?;
        self.budget_sweep()?;
        let month = self.month_now()?;
        let estimate = estimate.max(0);
        // 1. El tope del mes.
        if month_cap_cents > 0 {
            let cap = month_cap_cents * NANO_PER_CENT;
            let (spent, held) = self.budget_used(&month, None)?;
            if spent >= cap {
                return Err(AppError::Validation(format!(
                    "el asistente llegó al tope de gasto de este mes ({}). El dueño puede subirlo en Configuración → Asistente",
                    money(cap)
                )));
            }
            if spent + held + estimate > cap {
                return Err(AppError::Validation(format!(
                    "esta llamada no cabe en el tope de gasto del mes ({}): van {} gastados y {} reservados por tareas en curso. Espera a que terminen o sube el tope en Configuración → Asistente",
                    money(cap),
                    money(spent),
                    money(held)
                )));
            }
        }
        // 2. El tope del especialista.
        if !owner.agent.is_empty() {
            let cap_cents: i64 = conn
                .query_row(
                    "SELECT budget_cents FROM agent_profiles WHERE agent = ?1",
                    [&owner.agent],
                    |r| r.get(0),
                )
                .optional()?
                .unwrap_or(0);
            if cap_cents > 0 {
                let cap = cap_cents * NANO_PER_CENT;
                let (spent, held) = self.budget_used(&month, Some(&owner.agent))?;
                if spent + held + estimate > cap {
                    return Err(AppError::Validation(format!(
                        "el especialista «{}» llegó a su tope de gasto del mes ({}). Se sube en Agentes",
                        owner.agent,
                        money(cap)
                    )));
                }
            }
        }
        // 3. El tope de la misión.
        if let Some(mid) = owner.mission_id {
            let row: Option<(Option<i64>, i64)> = conn
                .query_row(
                    "SELECT budget_nano, spent_nano FROM agent_missions WHERE id = ?1",
                    [mid],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            if let Some((Some(cap), spent)) = row
                && cap > 0
            {
                let held: i64 = conn.query_row(
                    "SELECT coalesce(sum(hold_nano), 0) FROM agent_budget_holds
                     WHERE status = 'abierta' AND mission_id = ?1",
                    [mid],
                    |r| r.get(0),
                )?;
                if spent + held + estimate > cap {
                    return Err(AppError::Validation(format!(
                        "la misión llegó a su presupuesto ({}): no hace más llamadas al modelo",
                        money(cap)
                    )));
                }
            }
        }
        conn.execute(
            "INSERT INTO agent_budget_holds (at, month, agent, mission_id, run_id, hold_nano, status)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'abierta')",
            params![
                now_utc(),
                month,
                owner.agent,
                owner.mission_id,
                run_id,
                estimate
            ],
        )?;
        let id = conn.last_insert_rowid();
        tx.commit()?;
        Ok(id)
    }

    /// Cambia la reserva por el costo real (la respuesta llegó).
    pub(crate) fn budget_settle(&self, hold_id: i64, cost: i64) -> AppResult<()> {
        if hold_id <= 0 {
            return Ok(());
        }
        let conn = self.db.conn();
        let mission: Option<Option<i64>> = conn
            .query_row(
                "SELECT mission_id FROM agent_budget_holds WHERE id = ?1 AND status <> 'cobrada'",
                [hold_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(mission) = mission else {
            return Ok(());
        };
        conn.execute(
            "UPDATE agent_budget_holds SET status = 'cobrada', cost_nano = ?2, closed_at = ?3 WHERE id = ?1",
            params![hold_id, cost.max(0), now_utc()],
        )?;
        if let Some(mid) = mission {
            conn.execute(
                "UPDATE agent_missions SET spent_nano = spent_nano + ?2, updated_at = ?3 WHERE id = ?1",
                params![mid, cost.max(0), now_utc()],
            )?;
        }
        Ok(())
    }

    /// Suelta una reserva: la llamada no salió o falló, así que no costó nada.
    pub fn budget_release(&self, hold_id: i64) -> AppResult<()> {
        if hold_id <= 0 {
            return Ok(());
        }
        self.db.conn().execute(
            "UPDATE agent_budget_holds SET status = 'liberada', closed_at = ?2
             WHERE id = ?1 AND status = 'abierta'",
            params![hold_id, now_utc()],
        )?;
        Ok(())
    }

    /// Lo gastado y lo reservado este mes, con el detalle por especialista.
    pub fn budget_view(&self) -> AppResult<BudgetView> {
        self.require("config.ver")?;
        self.budget_sweep()?;
        let conn = self.db.conn();
        let month = self.month_now()?;
        let st = self.assistant_status()?;
        let (spent, held) = self.budget_used(&month, None)?;
        let mut by_agent: Vec<AgentSpend> = Vec::new();
        let mut q = conn.prepare(
            "SELECT coalesce(agent, ''), coalesce(sum(cost_nano), 0), count(*)
             FROM assistant_usage WHERE substr(day, 1, 7) = ?1 GROUP BY 1 ORDER BY 2 DESC",
        )?;
        let rows = q
            .query_map([&month], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (agent, spent_nano, calls) in rows {
            let (_, held_nano) = self.budget_used(&month, Some(&agent))?;
            let cap: i64 = conn
                .query_row(
                    "SELECT budget_cents FROM agent_profiles WHERE agent = ?1",
                    [&agent],
                    |r| r.get(0),
                )
                .optional()?
                .unwrap_or(0);
            by_agent.push(AgentSpend {
                agent,
                budget_nano: cap * NANO_PER_CENT,
                spent_nano,
                held_nano,
                calls,
            });
        }
        Ok(BudgetView {
            month,
            budget_nano: st.budget_cents * NANO_PER_CENT,
            spent_nano: spent,
            held_nano: held,
            usd_clp: st.usd_clp,
            by_agent,
            not_measured: "Aquí está lo que gasta el asistente de NÚCLEO con tu llave. Lo que haces con Claude (la extensión) corre por tu plan de Claude y no se mide aquí.".into(),
        })
    }
}
