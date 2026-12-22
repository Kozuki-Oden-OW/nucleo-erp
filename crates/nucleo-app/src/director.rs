//! NÚCLEO Director: mira el negocio, detecta lo que pide atención y pone a trabajar al
//! especialista que corresponde. No decide con un modelo: lee lo que NÚCLEO ya calcula.
//!
//! - **Eventos**: cada revisión ([`CompanySession::events_scan`]) anota lo que encontró —deuda
//!   vencida lista para un recordatorio, cotizaciones sin respuesta, productos por agotarse— con una
//!   llave que impide anotar lo mismo dos veces el mismo día.
//! - **Vuelta del Director** ([`CompanySession::director_tick`]): por cada evento nuevo cuyo
//!   especialista está encendido, crea la misión y la avanza hasta donde pueda sin la persona
//!   (pedir aprobación o dejar listo el envío). Con el especialista apagado, el evento queda a la
//!   vista para que la persona decida. En pausa no hace nada.
//! - **Objetivos**: metas sobre indicadores que NÚCLEO calcula (nunca un número que diga el
//!   modelo). El avance se lee del indicador; un objetivo se da por logrado cuando lo alcanza.
//!
//! Lo que el Director nunca hace: enviar, comprar o cambiar la política. Eso sigue pasando por las
//! misiones, con su aprobación y su registro.

use crate::agents;
use crate::company::CompanySession;
use crate::flows::{low_stock_list, quote_cands};
use crate::missions::Mission;
use crate::sales_ops::local_today;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Días que una cotización lleva sin respuesta para contar, y umbral de stock, igual que los
/// valores de partida de los flujos (`flows.rs`).
const QUOTE_DAYS: i64 = 3;
const QUOTE_REPEAT: i64 = 7;
const STOCK_ALERT: i64 = 30;
const STOCK_TARGET: i64 = 60;
const STOCK_WINDOW: i64 = 90;

/// Un indicador que NÚCLEO sabe calcular.
#[derive(Debug, Clone, Serialize)]
pub struct MetricSpec {
    pub id: &'static str,
    pub name: &'static str,
    /// "pesos" o "cantidad".
    pub unit: &'static str,
    /// "subir" o "bajar": hacia dónde es mejor.
    pub direction: &'static str,
    /// Plantilla de misión que ayuda a moverlo (vacío si ninguna).
    pub template: &'static str,
}

pub const METRICS: &[MetricSpec] = &[
    MetricSpec {
        id: "cobranza.vencido",
        name: "Plata vencida por cobrar",
        unit: "pesos",
        direction: "bajar",
        template: "cobranza",
    },
    MetricSpec {
        id: "cotizaciones.sin_respuesta",
        name: "Cotizaciones sin respuesta",
        unit: "cantidad",
        direction: "bajar",
        template: "seguimiento",
    },
    MetricSpec {
        id: "stock.por_agotarse",
        name: "Productos por agotarse",
        unit: "cantidad",
        direction: "bajar",
        template: "reposicion",
    },
    MetricSpec {
        id: "pedidos.sin_venta",
        name: "Órdenes de compra sin venta",
        unit: "cantidad",
        direction: "bajar",
        template: "pedidos",
    },
    MetricSpec {
        id: "ventas.mes",
        name: "Ventas del mes",
        unit: "pesos",
        direction: "subir",
        template: "",
    },
];

pub fn metric(id: &str) -> Option<&'static MetricSpec> {
    METRICS.iter().find(|m| m.id == id)
}

/// Qué plantilla y qué especialista atienden cada tipo de evento.
fn handler(kind: &str) -> Option<(&'static str, &'static str)> {
    match kind {
        "cobranza.vencida" => Some(("cobranza", "cobranza")),
        "cotizacion.sin_respuesta" => Some(("seguimiento", "comercial")),
        "stock.bajo" => Some(("reposicion", "reposicion")),
        crate::orders_watch::OC_KIND | crate::orders_watch::STUCK_KIND => {
            Some(("pedidos", "pedidos"))
        }
        _ => None,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AgentEvent {
    pub id: i64,
    pub at: String,
    pub kind: String,
    pub title: String,
    pub payload: Value,
    /// "nuevo", "tomado" o "descartado".
    pub status: String,
    pub mission_id: Option<i64>,
    /// Plantilla y especialista que lo atienden.
    pub template: String,
    pub agent: String,
    /// El especialista está encendido (si no, la persona decide qué hacer con el evento).
    pub agent_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Goal {
    pub uid: String,
    pub title: String,
    pub metric: String,
    pub metric_name: String,
    pub unit: String,
    pub direction: String,
    pub baseline: i64,
    pub target: i64,
    pub current: i64,
    /// Avance de 0 a 100 entre el punto de partida y la meta.
    pub progress: i64,
    pub due_on: Option<String>,
    /// "activo", "logrado" o "archivado".
    pub status: String,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct GoalInput {
    /// Vacío = objetivo nuevo.
    pub uid: String,
    pub title: String,
    pub metric: String,
    pub target: i64,
    pub due_on: Option<String>,
}

/// Todo lo que muestra el centro de control, en una sola lectura.
#[derive(Debug, Clone, Serialize)]
pub struct AgentsOverview {
    pub policy: crate::agent_policy::AgentPolicy,
    /// Si ahora está fuera del horario de envío, cuándo abre.
    pub hours_wait: Option<String>,
    pub pending: Vec<crate::agent_policy::ApprovalRequest>,
    pub missions: Vec<Mission>,
    pub agents: Vec<agents::AgentProfile>,
    pub events: Vec<AgentEvent>,
    pub goals: Vec<Goal>,
    pub unknown_effects: Vec<crate::missions::Effect>,
    pub memory_proposed: i64,
    pub metrics: Vec<MetricSpec>,
    /// Gasto de IA del mes (solo para quien puede ver la configuración).
    pub budget: Option<crate::budget::BudgetView>,
}

/// Lo que hizo una vuelta del Director.
#[derive(Debug, Clone, Default, Serialize)]
pub struct TickReport {
    pub paused: bool,
    /// Eventos anotados en esta vuelta.
    pub events: Vec<AgentEvent>,
    /// Misiones que empezaron en esta vuelta.
    pub missions: Vec<Mission>,
    /// Lo que no se pudo empezar y por qué.
    pub skipped: Vec<String>,
    /// Objetivos que se dieron por logrados.
    pub goals_reached: Vec<String>,
}

fn progress(direction: &str, baseline: i64, target: i64, current: i64) -> i64 {
    let (span, done) = if direction == "bajar" {
        (baseline - target, baseline - current)
    } else {
        (target - baseline, current - baseline)
    };
    if span <= 0 {
        // Ya partió en la meta: se cumple mientras no retroceda.
        let ok = if direction == "bajar" {
            current <= target
        } else {
            current >= target
        };
        return if ok { 100 } else { 0 };
    }
    (done * 100 / span).clamp(0, 100)
}

fn reached(direction: &str, target: i64, current: i64) -> bool {
    if direction == "bajar" {
        current <= target
    } else {
        current >= target
    }
}

impl CompanySession {
    /// Valor de hoy de un indicador, calculado por NÚCLEO.
    pub fn metric_value(&self, id: &str) -> AppResult<i64> {
        self.require("ventas.ver")?;
        match id {
            "cobranza.vencido" => Ok(self.dashboard()?.receivable_overdue_minor),
            "ventas.mes" => Ok(self.dashboard()?.month_sales_minor),
            "cotizaciones.sin_respuesta" => {
                Ok(quote_cands(self, QUOTE_DAYS, 0, None)?.len() as i64)
            }
            "pedidos.sin_venta" => {
                self.orders_resolve()?;
                Ok(self.db.conn().query_row(
                    "SELECT count(*) FROM agent_events WHERE kind = ?1 AND status = 'nuevo'",
                    [crate::orders_watch::OC_KIND],
                    |r| r.get(0),
                )?)
            }
            "stock.por_agotarse" => {
                Ok(
                    low_stock_list(self, STOCK_ALERT, STOCK_TARGET, STOCK_WINDOW)?
                        .0
                        .len() as i64,
                )
            }
            other => Err(AppError::Validation(format!(
                "indicador desconocido: {other}"
            ))),
        }
    }

    /* ───────────────────────── Eventos ───────────────────────── */

    fn event_row(&self, r: &rusqlite::Row<'_>) -> rusqlite::Result<AgentEvent> {
        let kind: String = r.get(2)?;
        let payload: String = r.get(4)?;
        let (template, agent) = handler(&kind).unwrap_or(("", ""));
        Ok(AgentEvent {
            id: r.get(0)?,
            at: r.get(1)?,
            title: r.get(3)?,
            payload: serde_json::from_str(&payload).unwrap_or(Value::Null),
            status: r.get(5)?,
            mission_id: r.get(6)?,
            template: template.into(),
            agent: agent.into(),
            agent_enabled: false,
            kind,
        })
    }

    fn agent_enabled(&self, agent: &str) -> AppResult<bool> {
        Ok(self
            .db
            .conn()
            .query_row(
                "SELECT enabled FROM agent_profiles WHERE agent = ?1",
                [agent],
                |r| r.get::<_, bool>(0),
            )
            .optional()?
            .unwrap_or(false))
    }

    /// Un especialista encendido atiende ese tipo de trabajo (lo usa lo programado para no
    /// hacerlo dos veces).
    pub(crate) fn specialist_on(&self, agent: &str) -> bool {
        self.agent_enabled(agent).unwrap_or(false) && !self.agents_paused().unwrap_or(true)
    }

    /// Los eventos del negocio, del más nuevo al más viejo.
    pub fn agent_events(&self, only_new: bool, limit: u32) -> AppResult<Vec<AgentEvent>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let mut st = conn.prepare(&format!(
            "SELECT id, at, kind, title, payload_json, status, mission_id FROM agent_events
             {} ORDER BY id DESC LIMIT ?1",
            if only_new {
                "WHERE status = 'nuevo'"
            } else {
                ""
            }
        ))?;
        let mut rows = st
            .query_map([limit.clamp(1, 500)], |r| self.event_row(r))?
            .collect::<Result<Vec<_>, _>>()?;
        for e in &mut rows {
            e.agent_enabled = !e.agent.is_empty() && self.agent_enabled(&e.agent)?;
        }
        Ok(rows)
    }

    fn event_add(&self, kind: &str, key: &str, title: &str, payload: &Value) -> AppResult<bool> {
        let n = self.db.conn().execute(
            "INSERT OR IGNORE INTO agent_events (at, kind, dedupe_key, title, payload_json, status)
             VALUES (?1, ?2, ?3, ?4, ?5, 'nuevo')",
            params![now_utc(), kind, key, title, payload.to_string()],
        )?;
        Ok(n > 0)
    }

    /// Revisa el negocio y anota lo que pide atención. Lo mismo no se anota dos veces el mismo
    /// día; lo que quedó sin atender de días anteriores se descarta (el de hoy lo reemplaza).
    /// Devuelve los eventos nuevos de esta revisión.
    pub fn events_scan(&mut self) -> AppResult<Vec<AgentEvent>> {
        self.require("ventas.ver")?;
        let today = local_today(self.db.conn())?;
        // Lo del día que nadie atendió se reemplaza por lo de hoy. Las OC recibidas por correo no
        // vencen: siguen a la vista hasta que tengan su venta o la persona las descarte.
        self.db.conn().execute(
            "UPDATE agent_events SET status = 'descartado', handled_at = ?1
             WHERE status = 'nuevo' AND kind <> ?3 AND dedupe_key NOT LIKE '%:' || ?2",
            params![now_utc(), today, crate::orders_watch::OC_KIND],
        )?;
        let before: i64 =
            self.db
                .conn()
                .query_row("SELECT coalesce(max(id), 0) FROM agent_events", [], |r| {
                    r.get(0)
                })?;
        // Cobranza: clientes con deuda vencida a los que hoy les saldría un recordatorio.
        if self.can("dinero.ver")
            && let Ok(round) = self.collect_round()
            && round.ready > 0
        {
            self.event_add(
                "cobranza.vencida",
                &format!("cobranza:{today}"),
                &format!(
                    "{} cliente(s) con deuda vencida listos para un recordatorio",
                    round.ready
                ),
                &json!({ "clientes": round.ready, "vencido": round.overdue_minor }),
            )?;
        }
        // Seguimiento: cotizaciones enviadas que siguen sin respuesta.
        let quotes = quote_cands(self, QUOTE_DAYS, QUOTE_REPEAT, None)?;
        if !quotes.is_empty() {
            self.event_add(
                "cotizacion.sin_respuesta",
                &format!("seguimiento:{today}"),
                &format!(
                    "{} cotización(es) sin respuesta hace {QUOTE_DAYS} días o más",
                    quotes.len()
                ),
                &json!({ "cotizaciones": quotes.len() }),
            )?;
        }
        // Reposición: productos que se venden y están por agotarse.
        if self.can("inventario.ver") {
            let (low, _) = low_stock_list(self, STOCK_ALERT, STOCK_TARGET, STOCK_WINDOW)?;
            if !low.is_empty() {
                self.event_add(
                    "stock.bajo",
                    &format!("reposicion:{today}"),
                    &format!(
                        "{} producto(s) con menos de {STOCK_ALERT} días de venta en stock",
                        low.len()
                    ),
                    &json!({ "productos": low.len() }),
                )?;
            }
        }
        // Pedidos: las OC sin venta se anotan al leer la bandeja; aquí, las ventas detenidas y los
        // pedidos de la tienda o de Mercado Libre que esperan revisión.
        if let Ok(r) = self.orders_report() {
            let waiting = r.stuck.len() as i64 + r.woo_pending + r.ml_pending;
            if waiting > 0 {
                self.event_add(
                    crate::orders_watch::STUCK_KIND,
                    &format!("pedidos:{today}"),
                    &format!(
                        "{waiting} pedido(s) detenido(s): ventas sin terminar hace más de {} días o en borrador",
                        crate::orders_watch::STUCK_DAYS
                    ),
                    &json!({ "detenidas": r.stuck.len(), "tienda": r.woo_pending, "mercadolibre": r.ml_pending }),
                )?;
            }
        }
        Ok(self
            .agent_events(true, 50)?
            .into_iter()
            .filter(|e| e.id > before)
            .collect())
    }

    /// La misión de esta plantilla que se empezó hoy (por la persona, por Claude o por el
    /// Director), si la hay: lo de hoy ya está atendido.
    pub(crate) fn mission_today(&self, template: &str) -> AppResult<Option<i64>> {
        Ok(self
            .db
            .conn()
            .query_row(
                "SELECT id FROM agent_missions
                 WHERE template = ?1 AND date(created_at, 'localtime') = date('now', 'localtime')
                 ORDER BY id DESC LIMIT 1",
                [template],
                |r| r.get(0),
            )
            .optional()?)
    }

    /// Una misión empezada a mano atiende lo que el Director encontró hoy para su plantilla: así
    /// no la repite. Las OC por correo siguen abiertas hasta que tengan su venta.
    pub(crate) fn events_attend(&self, template: &str, mission_id: i64) -> AppResult<()> {
        let kinds: Vec<&str> = [
            "cobranza.vencida",
            "cotizacion.sin_respuesta",
            "stock.bajo",
            crate::orders_watch::STUCK_KIND,
        ]
        .into_iter()
        .filter(|k| handler(k).is_some_and(|(t, _)| t == template))
        .collect();
        for k in kinds {
            self.db.conn().execute(
                "UPDATE agent_events SET status = 'tomado', mission_id = ?2, handled_at = ?3
                 WHERE kind = ?1 AND status = 'nuevo'",
                params![k, mission_id, now_utc()],
            )?;
        }
        Ok(())
    }

    /// La persona descarta un evento: no quiere que nadie lo atienda.
    pub fn event_dismiss(&mut self, id: i64) -> AppResult<()> {
        self.require("ventas.ver")?;
        let n = self.db.conn().execute(
            "UPDATE agent_events SET status = 'descartado', handled_at = ?2 WHERE id = ?1 AND status = 'nuevo'",
            params![id, now_utc()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("el evento (o ya fue atendido)".into()));
        }
        Ok(())
    }

    /// Empieza la misión que atiende un evento (lo pide la persona desde el centro de control, o
    /// el Director si el especialista está encendido).
    pub fn event_take(&mut self, id: i64, origin: &str) -> AppResult<Mission> {
        self.require("ventas.ver")?;
        let (kind, status): (String, String) = self
            .db
            .conn()
            .query_row(
                "SELECT kind, status FROM agent_events WHERE id = ?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("el evento".into()))?;
        if status != "nuevo" {
            return Err(AppError::Validation(
                "ese evento ya fue atendido o descartado".into(),
            ));
        }
        let (template, _) = handler(&kind).ok_or_else(|| {
            AppError::Validation(format!("nadie atiende todavía los eventos «{kind}»"))
        })?;
        let goal_id: Option<i64> = self
            .db
            .conn()
            .query_row(
                "SELECT id FROM agent_goals WHERE status = 'activo' AND metric = ?1 ORDER BY id DESC LIMIT 1",
                [METRICS
                    .iter()
                    .find(|m| m.template == template)
                    .map(|m| m.id)
                    .unwrap_or("")],
                |r| r.get(0),
            )
            .optional()?;
        let m = self.mission_create_for(template, &json!({}), origin, false, Some(id), goal_id)?;
        if kind == crate::orders_watch::OC_KIND {
            // La OC queda a la vista hasta que tenga su venta: solo se anota qué misión la vio.
            self.db.conn().execute(
                "UPDATE agent_events SET mission_id = ?2 WHERE id = ?1",
                params![id, m.id],
            )?;
        } else {
            self.db.conn().execute(
                "UPDATE agent_events SET status = 'tomado', mission_id = ?2, handled_at = ?3 WHERE id = ?1",
                params![id, m.id, now_utc()],
            )?;
        }
        Ok(m)
    }

    /* ───────────────────────── Objetivos ───────────────────────── */

    fn goal_view(
        &self,
        row: (
            String,
            String,
            String,
            String,
            i64,
            i64,
            Option<String>,
            String,
            String,
            String,
        ),
    ) -> AppResult<Goal> {
        let (
            uid,
            title,
            metric_id,
            direction,
            baseline,
            target,
            due_on,
            status,
            created_by,
            created_at,
        ) = row;
        let spec = metric(&metric_id);
        // Un objetivo cerrado muestra el valor con que cerró el día de hoy igual: es informativo.
        let current = self.metric_value(&metric_id).unwrap_or(baseline);
        Ok(Goal {
            uid,
            title,
            metric_name: spec.map(|m| m.name).unwrap_or(&metric_id).to_string(),
            unit: spec.map(|m| m.unit).unwrap_or("cantidad").to_string(),
            progress: progress(&direction, baseline, target, current),
            metric: metric_id,
            direction,
            baseline,
            target,
            current,
            due_on,
            status,
            created_by,
            created_at,
        })
    }

    /// Los objetivos del negocio (sin los archivados, salvo que se pidan).
    pub fn goals(&self, with_archived: bool) -> AppResult<Vec<Goal>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let mut st = conn.prepare(&format!(
            "SELECT uid, title, metric, direction, baseline, target, due_on, status, created_by, created_at
             FROM agent_goals {} ORDER BY status = 'activo' DESC, id DESC",
            if with_archived {
                ""
            } else {
                "WHERE status <> 'archivado'"
            }
        ))?;
        let rows = st
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        rows.into_iter().map(|r| self.goal_view(r)).collect()
    }

    /// La persona fija o cambia un objetivo. El punto de partida es el valor de hoy del indicador.
    pub fn goal_save(&mut self, g: &GoalInput) -> AppResult<Goal> {
        let actor = self.require("config.editar")?;
        self.person_only("fijar los objetivos del negocio")?;
        let spec = metric(&g.metric).ok_or_else(|| {
            AppError::Validation(format!(
                "indicador desconocido: {}. Los que NÚCLEO calcula: {}",
                g.metric,
                METRICS.iter().map(|m| m.id).collect::<Vec<_>>().join(", ")
            ))
        })?;
        let title = g.title.trim();
        if title.is_empty() || title.chars().count() > 120 {
            return Err(AppError::Validation(
                "el objetivo lleva un nombre de hasta 120 caracteres".into(),
            ));
        }
        if g.target < 0 {
            return Err(AppError::Validation("la meta no puede ser negativa".into()));
        }
        let due = g.due_on.as_deref().map(str::trim).filter(|d| !d.is_empty());
        if let Some(d) = due {
            let ok: bool = self
                .db
                .conn()
                .query_row("SELECT date(?1) IS ?1", [d], |r| r.get(0))?;
            if !ok {
                return Err(AppError::Validation(
                    "la fecha del objetivo va como AAAA-MM-DD".into(),
                ));
            }
        }
        let now = now_utc();
        let user = actor.username.clone();
        let uid = if g.uid.trim().is_empty() {
            let uid = uuid::Uuid::now_v7().to_string();
            let baseline = self.metric_value(spec.id)?;
            self.db.conn().execute(
                "INSERT INTO agent_goals (uid, title, metric, direction, baseline, target, due_on, status,
                    created_by, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'activo', ?8, ?9, ?9)",
                params![uid, title, spec.id, spec.direction, baseline, g.target, due, user, now],
            )?;
            uid
        } else {
            let n = self.db.conn().execute(
                "UPDATE agent_goals SET title = ?2, target = ?3, due_on = ?4, status = 'activo', updated_at = ?5
                 WHERE uid = ?1 AND metric = ?6",
                params![g.uid.trim(), title, g.target, due, now, spec.id],
            )?;
            if n == 0 {
                return Err(AppError::NotFound(
                    "el objetivo (el indicador de un objetivo no se cambia: archívalo y crea otro)"
                        .into(),
                ));
            }
            g.uid.trim().to_string()
        };
        crate::sales_ops::log(
            self.db.conn(),
            &user,
            "agente.objetivo",
            "objetivo",
            &uid,
            &format!("{title}: {} a {}", spec.name, g.target),
            None,
        )?;
        self.goals(true)?
            .into_iter()
            .find(|x| x.uid == uid)
            .ok_or_else(|| AppError::NotFound("el objetivo".into()))
    }

    /// La persona archiva un objetivo (deja de mostrarse; no se borra).
    pub fn goal_archive(&mut self, uid: &str) -> AppResult<()> {
        let actor = self.require("config.editar")?;
        self.person_only("archivar un objetivo")?;
        let n = self.db.conn().execute(
            "UPDATE agent_goals SET status = 'archivado', updated_at = ?2 WHERE uid = ?1",
            params![uid, now_utc()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("el objetivo".into()));
        }
        crate::sales_ops::log(
            self.db.conn(),
            &actor.username,
            "agente.objetivo",
            "objetivo",
            uid,
            "archivado",
            None,
        )?;
        Ok(())
    }

    /// Da por logrados los objetivos activos que ya alcanzaron su meta.
    fn goals_settle(&mut self) -> AppResult<Vec<String>> {
        let mut done = Vec::new();
        for g in self.goals(false)? {
            if g.status == "activo" && reached(&g.direction, g.target, g.current) {
                self.db.conn().execute(
                    "UPDATE agent_goals SET status = 'logrado', updated_at = ?2 WHERE uid = ?1",
                    params![g.uid, now_utc()],
                )?;
                done.push(g.title);
            }
        }
        Ok(done)
    }

    /* ───────────────────────── La vuelta del Director ───────────────────────── */

    /// Una vuelta: revisa el negocio, pone a trabajar a los especialistas encendidos y cierra los
    /// objetivos alcanzados. No corre mientras el agente está usando NÚCLEO ni con los agentes en
    /// pausa. Cada misión avanza solo hasta donde puede sin la persona.
    pub fn director_tick(&mut self) -> AppResult<TickReport> {
        let mut out = TickReport::default();
        if self.acting().is_none() || self.via_agent() || !self.can("ventas.ver") {
            return Ok(out);
        }
        if self.agents_paused()? {
            out.paused = true;
            return Ok(out);
        }
        out.events = self.events_scan()?;
        let pending = self.agent_events(true, 50)?;
        for e in pending.iter().rev() {
            if e.agent.is_empty() || !e.agent_enabled {
                continue;
            }
            // Si hoy ya hubo una misión de esta plantilla (también una empezada a mano), lo de hoy
            // está atendido: no se repite.
            if let Some(mid) = self.mission_today(&e.template)? {
                if e.kind != crate::orders_watch::OC_KIND {
                    self.db.conn().execute(
                        "UPDATE agent_events SET status = 'tomado', mission_id = ?2, handled_at = ?3
                         WHERE id = ?1 AND status = 'nuevo'",
                        params![e.id, mid, now_utc()],
                    )?;
                }
                continue;
            }
            match self.event_take(e.id, "evento") {
                Ok(m) => {
                    // Avanza lo interno: buscar, calcular y pedir la aprobación si hace falta.
                    let m = match self.mission_advance(m.id) {
                        Ok(_) => self.mission_get(m.id)?,
                        Err(err) => {
                            out.skipped.push(format!("{}: {err}", m.title));
                            self.mission_get(m.id)?
                        }
                    };
                    out.missions.push(m);
                }
                // Ya hay una misión igual en curso: el evento espera a la próxima vuelta.
                Err(err) => out.skipped.push(format!("{}: {err}", e.title)),
            }
        }
        out.goals_reached = self.goals_settle()?;
        Ok(out)
    }

    /// El centro de control completo: política, bandeja, misiones, especialistas, eventos,
    /// objetivos, envíos por resolver y gasto.
    pub fn agents_overview(&self) -> AppResult<AgentsOverview> {
        self.require("ventas.ver")?;
        let memory_proposed: i64 = self.db.conn().query_row(
            "SELECT count(*) FROM agent_memory WHERE status = 'propuesta'",
            [],
            |r| r.get(0),
        )?;
        // Las activas primero y después las últimas terminadas.
        let mut missions = self.missions(true, 50)?;
        let active: Vec<i64> = missions.iter().map(|m| m.id).collect();
        missions.extend(
            self.missions(false, 30)?
                .into_iter()
                .filter(|m| !active.contains(&m.id)),
        );
        Ok(AgentsOverview {
            policy: self.agent_policy()?,
            hours_wait: self.out_hours_wait()?,
            pending: self.approval_requests(true, 100)?,
            missions,
            agents: self.agent_profiles()?,
            events: self.agent_events(true, 50)?,
            goals: self.goals(false)?,
            unknown_effects: self.effects_unknown()?,
            memory_proposed,
            metrics: METRICS.to_vec(),
            budget: if self.can("config.ver") {
                self.budget_view().ok()
            } else {
                None
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_avance_de_un_objetivo_va_de_cero_a_cien() {
        // Bajar la plata vencida de 1.000.000 a 200.000.
        assert_eq!(progress("bajar", 1_000_000, 200_000, 1_000_000), 0);
        assert_eq!(progress("bajar", 1_000_000, 200_000, 600_000), 50);
        assert_eq!(progress("bajar", 1_000_000, 200_000, 200_000), 100);
        assert_eq!(progress("bajar", 1_000_000, 200_000, 0), 100);
        assert_eq!(progress("bajar", 1_000_000, 200_000, 1_500_000), 0);
        // Subir las ventas de 2 a 4 millones.
        assert_eq!(progress("subir", 2_000_000, 4_000_000, 3_000_000), 50);
        assert_eq!(progress("subir", 2_000_000, 4_000_000, 5_000_000), 100);
        // Si ya partió en la meta, vale mientras no retroceda.
        assert_eq!(progress("bajar", 0, 0, 0), 100);
        assert_eq!(progress("bajar", 0, 0, 10), 0);
        assert!(reached("bajar", 200_000, 150_000));
        assert!(!reached("subir", 4_000_000, 3_999_999));
    }

    #[test]
    fn cada_evento_tiene_quien_lo_atienda_y_cada_plantilla_su_indicador() {
        for kind in ["cobranza.vencida", "cotizacion.sin_respuesta", "stock.bajo"] {
            let (template, agent) = handler(kind).unwrap();
            assert!(crate::flows::TEMPLATES.contains(&template));
            let spec = agents::spec(agent).unwrap();
            assert!(
                spec.flows.contains(&template),
                "{agent} no tiene {template}"
            );
            assert!(METRICS.iter().any(|m| m.template == template));
        }
        assert!(handler("otra.cosa").is_none());
        assert!(metric("ventas.mes").is_some() && metric("inventado").is_none());
    }
}
