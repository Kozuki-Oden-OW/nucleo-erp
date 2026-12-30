//! Bandeja de propuestas de la IA de NÚCLEO y registro de cada pedido (D-IA-05, migración 66).
//!
//! Todo lo que la IA devuelve entra aquí como **propuesta** y espera a la persona: aprobar, corregir
//! o rechazar. Nada se ejecuta solo. Lo que la persona corrige o rechaza se guarda completo, junto
//! a lo que se había propuesto: esa diferencia es lo que después enseña a la IA.
//!
//! Reglas que impone el programa:
//! - resolver una propuesta es de la persona; el agente puede pedirlas, no aprobarlas;
//! - un borrador con cifras o enlaces sin respaldo no se aprueba tal cual: se corrige, o la persona
//!   marca que revisó lo señalado (y cuenta como corrección);
//! - lo que la persona edita pasa por la misma revisión que lo que llega de la IA;
//! - cada pedido deja un renglón en `ia_events`, haya salido bien o mal, sin contenido.

use crate::company::CompanySession;
use crate::ia_ops::{self, IaAsk, IaCall, IaEndpoint, IaFail, IaMode, IaReply, IaResult};
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Ajuste donde queda la ficha del negocio que la persona aprobó.
pub const FICHA_KEY: &str = "ia.ficha_empresa";
pub const REASONS: &[&str] = &["equivocada", "datos", "tono", "no_corresponde", "otro"];
const SOURCES: &[&str] = &["correo", "whatsapp", "web", "banco", "prueba", "sistema"];
/// Hasta este nivel la IA resolvió sin un modelo que interpreta o redacta: reglas, una respuesta
/// ya aprobada, una plantilla o el parecido con algo ya respondido.
pub const NO_MODEL_MAX: i64 = 3;
/// Productos que caben en la ficha que acompaña a un pedido.
const CONTEXT_PRODUCTS: usize = 200;
const CONTEXT_PRODUCTS_CHARS: usize = 9_000;

fn bad(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// De dónde sale lo que se le pide a la IA (para mostrarlo en la bandeja y no duplicar propuestas).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct IaOrigin {
    pub source: String,
    /// Identifica el correo, el chat o el movimiento: una propuesta nueva reemplaza a la pendiente.
    pub source_ref: String,
    pub title: String,
    pub process: Option<u8>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Proposal {
    pub uid: String,
    pub created_at: String,
    pub kind: String,
    pub origin: String,
    pub mode: String,
    pub source: String,
    pub source_ref: String,
    pub title: String,
    pub request: Value,
    pub proposed: Value,
    pub notes: Vec<String>,
    pub blocked: bool,
    pub level: i64,
    pub status: String,
    #[serde(rename = "final")]
    pub final_value: Option<Value>,
    pub reason: Option<String>,
    pub reason_note: Option<String>,
    pub resolved_at: Option<String>,
    pub resolved_by: Option<String>,
}

/// Cómo terminó un pedido: con la IA apagada (`off`), con una propuesta en la bandeja o con una
/// falla. Una falla no es un error del programa: la tarea sigue sin IA.
#[derive(Debug, Clone, Default, Serialize)]
pub struct IaOutcome {
    pub off: bool,
    pub proposal: Option<Proposal>,
    pub fail: Option<IaFail>,
}

/// Lo que decide la persona sobre una propuesta.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct IaDecision {
    /// "aprobar", "editar" o "rechazar".
    pub action: String,
    /// Con «editar»: el resultado corregido, con la misma forma que el propuesto.
    pub value: Option<Value>,
    /// La persona revisó las cifras y enlaces marcados y son correctos.
    pub confirm_flagged: bool,
    pub reason: String,
    pub note: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct IaSummaryRow {
    pub endpoint: String,
    pub calls: i64,
    pub failed: i64,
    /// Resueltos sin modelo (niveles 0 a 3).
    pub no_model: i64,
    pub tokens_in: i64,
    pub tokens_out: i64,
    pub p50_ms: i64,
    pub p95_ms: i64,
    pub pending: i64,
    pub approved: i64,
    pub edited: i64,
    pub rejected: i64,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct IaSummary {
    pub days: i64,
    pub rows: Vec<IaSummaryRow>,
    pub total: IaSummaryRow,
}

fn mode_name(m: IaMode) -> &'static str {
    match m {
        IaMode::Apagado => "apagado",
        IaMode::Simulado => "simulado",
        IaMode::Local => "local",
    }
}

fn fail_name(f: &IaFail) -> String {
    serde_json::to_value(f.kind)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_else(|| "servidor".into())
}

/// Permiso que hace falta para pedir y resolver cada clase de propuesta.
fn perm_for(kind: &str) -> &'static str {
    match kind {
        "sugerir_conciliacion" => "cobros.registrar",
        "ficha_empresa" => "config.editar",
        _ => "ventas.crear",
    }
}

fn percentile(sorted: &[i64], pct: usize) -> i64 {
    if sorted.is_empty() {
        return 0;
    }
    sorted[((sorted.len() - 1) * pct).div_ceil(100)]
}

fn clip(text: &str, max: usize) -> String {
    let t = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() <= max {
        t
    } else {
        format!("{}…", t.chars().take(max).collect::<String>())
    }
}

/// Título de la propuesta cuando quien la pide no entrega uno.
fn default_title(body: &Value) -> String {
    for key in ["asunto", "texto", "mensaje", "intencion"] {
        if let Some(t) = body[key].as_str().filter(|t| !t.trim().is_empty()) {
            return clip(t, 80);
        }
    }
    if let Some(g) = body["movimiento"]["glosa"].as_str() {
        return clip(g, 80);
    }
    "Ficha del negocio".into()
}

const PROPOSAL_COLS: &str = "uid, created_at, kind, origin, mode, source, source_ref, title, request_json, proposed_json, notes_json, blocked, level, status, final_json, reason, reason_note, resolved_at, resolved_by";

fn row_to_proposal(r: &rusqlite::Row<'_>) -> rusqlite::Result<Proposal> {
    let json_at = |i: usize| -> rusqlite::Result<Value> {
        let t: String = r.get(i)?;
        Ok(serde_json::from_str(&t).unwrap_or_default())
    };
    let notes: String = r.get(10)?;
    let final_json: Option<String> = r.get(14)?;
    Ok(Proposal {
        uid: r.get(0)?,
        created_at: r.get(1)?,
        kind: r.get(2)?,
        origin: r.get(3)?,
        mode: r.get(4)?,
        source: r.get(5)?,
        source_ref: r.get(6)?,
        title: r.get(7)?,
        request: json_at(8)?,
        proposed: json_at(9)?,
        notes: serde_json::from_str(&notes).unwrap_or_default(),
        blocked: r.get::<_, i64>(11)? != 0,
        level: r.get(12)?,
        status: r.get(13)?,
        final_value: final_json.and_then(|t| serde_json::from_str(&t).ok()),
        reason: r.get(15)?,
        reason_note: r.get(16)?,
        resolved_at: r.get(17)?,
        resolved_by: r.get(18)?,
    })
}

/// El resultado ya validado, como JSON sin la etiqueta de qué camino es.
fn result_value(r: &IaResult) -> Value {
    let mut v = serde_json::to_value(r).unwrap_or_default();
    if let Some(o) = v.as_object_mut() {
        o.remove("que");
    }
    v
}

fn is_blocked(r: &IaResult) -> bool {
    matches!(r, IaResult::Borrador(b) if b.bloqueado)
}

/// Anota un pedido a la IA y cómo terminó: con esto se mide cuánto resuelve y cuánto demora.
fn insert_event(
    conn: &rusqlite::Connection,
    call: &IaCall,
    result: &Result<IaReply, IaFail>,
    process: Option<i64>,
    now: &str,
    user: &str,
) -> AppResult<()> {
    let (outcome, detail, meta, notes) = match result {
        Ok(r) => ("ok".to_string(), None, Some(&r.meta), r.avisos.len() as i64),
        Err(f) => (fail_name(f), Some(clip(&f.message, 200)), None, 0),
    };
    conn.execute(
        "INSERT INTO ia_events (at, pedido, endpoint, mode, process, outcome, detail, level, tokens_in, tokens_out, server_ms, total_ms, redacted, notes, username)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            now, call.pedido, call.endpoint.kind(), mode_name(call.mode), process, outcome, detail,
            meta.map(|m| i64::from(m.nivel)),
            meta.map_or(0, |m| m.tokens_entrada),
            meta.map_or(0, |m| m.tokens_salida),
            meta.map(|m| m.latencia_ms),
            meta.map(|m| m.total_ms),
            call.redacted as i64, notes, user
        ],
    )?;
    Ok(())
}

/// Lo que respondió la IA a un pedido que NÚCLEO usa al momento, sin pasar por la bandeja.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct IaRun {
    /// La IA de NÚCLEO está apagada.
    pub off: bool,
    pub fail: Option<IaFail>,
    pub result: Option<Value>,
    pub notes: Vec<String>,
}

impl CompanySession {
    /// Ficha compacta que acompaña a un pedido: lo mínimo del negocio (lo que la persona aprobó
    /// en su ficha) y los productos con código, **sin precios**.
    pub fn ia_context(&self) -> AppResult<Value> {
        self.actor()?;
        let conn = self.db.conn();
        let b = self.business()?;
        let ficha = dbcore::get_setting(conn, FICHA_KEY)?.unwrap_or_default();
        let mut empresa = json!({
            "nombre": b.legal_name.filter(|n| !n.trim().is_empty()).unwrap_or(b.name),
        });
        for key in ["rubro", "tono", "horario", "despacho", "pagos"] {
            if let Some(v) = ficha[key].as_str().filter(|v| !v.trim().is_empty()) {
                empresa[key] = json!(v);
            }
        }
        let mut stmt = conn.prepare(
            "SELECT sku, name, unit_code FROM products
             WHERE archived_at IS NULL AND sku IS NOT NULL AND trim(sku) <> ''
             ORDER BY coalesce(updated_at, created_at) DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map([CONTEXT_PRODUCTS as i64], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        let mut productos = Vec::new();
        let mut size = 0usize;
        for row in rows {
            let (sku, name, unit) = row?;
            let p = json!({ "sku": sku, "nombre": clip(&name, 80), "unidad": unit.to_lowercase() });
            size += p.to_string().chars().count() + 1;
            if size > CONTEXT_PRODUCTS_CHARS {
                break;
            }
            productos.push(p);
        }
        Ok(json!({ "empresa": empresa, "productos": productos }))
    }

    /// Prepara un pedido para la bandeja. Con `ficha`, NÚCLEO agrega la ficha compacta si quien
    /// pide no trajo una. `None` con la IA apagada.
    pub fn ia_prepare(&self, ask: &IaAsk, ficha: bool) -> AppResult<Option<IaCall>> {
        let endpoint = ask.endpoint();
        if endpoint == IaEndpoint::Salud {
            return Err(bad(
                "la salud del servidor se prueba en Configuración → Asistente",
            ));
        }
        self.require(perm_for(endpoint.kind()))?;
        if self.ia_mode()? == IaMode::Apagado {
            return Ok(None);
        }
        let mut ask = ask.clone();
        if ficha {
            let slot = match &mut ask {
                IaAsk::Clasificar(a) => Some(&mut a.contexto),
                IaAsk::Extraer(a) => Some(&mut a.contexto),
                IaAsk::Borrador(a) => Some(&mut a.contexto),
                _ => None,
            };
            if let Some(ctx) = slot.filter(|c| c.is_null()) {
                *ctx = self.ia_context()?;
            }
        }
        self.ia_plan(&ask)
    }

    /// Para las respuestas automáticas: anota el pedido y entrega lo que respondió, sin dejar una
    /// propuesta en la bandeja (lo que no se pueda enviar queda esperando en su propia lista).
    pub fn ia_ran(&mut self, call: &IaCall, result: Result<IaReply, IaFail>) -> AppResult<IaRun> {
        let user = self.actor_name()?;
        insert_event(self.db.conn(), call, &result, None, &now_utc(), &user)?;
        Ok(match result {
            Ok(r) => IaRun {
                result: Some(result_value(&r.result)),
                notes: r.avisos,
                ..Default::default()
            },
            Err(f) => IaRun {
                fail: Some(f),
                ..Default::default()
            },
        })
    }

    /// Anota cómo terminó el pedido y, si hubo respuesta válida, deja la propuesta en la bandeja.
    pub fn ia_record(
        &mut self,
        call: &IaCall,
        result: &Result<IaReply, IaFail>,
        origin: &IaOrigin,
    ) -> AppResult<IaOutcome> {
        let user = self.actor_name()?;
        let kind = call.endpoint.kind();
        let source = if origin.source.trim().is_empty() {
            "sistema".to_string()
        } else {
            origin.source.trim().to_lowercase()
        };
        if !SOURCES.contains(&source.as_str()) {
            return Err(bad(format!(
                "el origen «{source}» no existe: puede ser {}",
                SOURCES.join(", ")
            )));
        }
        let process = origin
            .process
            .filter(|p| (1..=19).contains(p))
            .map(i64::from);
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        insert_event(&tx, call, result, process, &now, &user)?;
        let event_id = tx.last_insert_rowid();
        let reply = match result {
            Ok(r) => r,
            Err(f) => {
                tx.commit()?;
                return Ok(IaOutcome {
                    fail: Some(f.clone()),
                    ..Default::default()
                });
            }
        };
        let source_ref = clip(&origin.source_ref, 200);
        if !source_ref.is_empty() {
            // Una propuesta nueva sobre lo mismo reemplaza a la que seguía pendiente.
            tx.execute(
                "UPDATE ia_proposals SET status = 'descartada', resolved_at = ?1, resolved_by = ?2
                 WHERE status = 'pendiente' AND kind = ?3 AND source = ?4 AND source_ref = ?5",
                params![now, user, kind, source, source_ref],
            )?;
        }
        let uid = uuid::Uuid::now_v7().to_string();
        let title = if origin.title.trim().is_empty() {
            default_title(&call.body)
        } else {
            clip(&origin.title, 120)
        };
        tx.execute(
            "INSERT INTO ia_proposals (uid, event_id, created_at, kind, origin, mode, source, source_ref, title, request_json, proposed_json, notes_json, blocked, level, status)
             VALUES (?1, ?2, ?3, ?4, 'ia', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pendiente')",
            params![
                uid, event_id, now, kind, mode_name(call.mode), source, source_ref, title,
                call.body.to_string(),
                result_value(&reply.result).to_string(),
                serde_json::to_string(&reply.avisos).unwrap_or_else(|_| "[]".into()),
                i64::from(is_blocked(&reply.result)),
                i64::from(reply.meta.nivel),
            ],
        )?;
        tx.commit()?;
        Ok(IaOutcome {
            proposal: Some(self.ia_proposal(&uid)?),
            ..Default::default()
        })
    }

    pub fn ia_proposal(&self, uid: &str) -> AppResult<Proposal> {
        self.actor()?;
        let p = self
            .db
            .conn()
            .query_row(
                &format!("SELECT {PROPOSAL_COLS} FROM ia_proposals WHERE uid = ?1"),
                [uid],
                row_to_proposal,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("la propuesta".into()))?;
        self.require(perm_for(&p.kind))?;
        Ok(p)
    }

    /// Propuestas de la bandeja que quien opera puede ver. `status`: "pendiente", "resueltas" o
    /// "todas".
    pub fn ia_proposals(&self, status: &str, limit: i64) -> AppResult<Vec<Proposal>> {
        self.actor()?;
        let filter = match status {
            "pendiente" => "status = 'pendiente'",
            "resueltas" => "status IN ('aprobada', 'editada', 'rechazada')",
            "todas" => "1 = 1",
            _ => return Err(bad("la bandeja se pide por pendiente, resueltas o todas")),
        };
        let order = if status == "pendiente" {
            "created_at ASC, id ASC"
        } else {
            "coalesce(resolved_at, created_at) DESC, id DESC"
        };
        let mut stmt = self.db.conn().prepare(&format!(
            "SELECT {PROPOSAL_COLS} FROM ia_proposals WHERE {filter} ORDER BY {order} LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit.clamp(1, 500)], row_to_proposal)?;
        let mut out = Vec::new();
        for p in rows {
            let p = p?;
            if self.can(perm_for(&p.kind)) {
                out.push(p);
            }
        }
        Ok(out)
    }

    /// La persona aprueba, corrige o rechaza una propuesta. Queda guardado qué se propuso y qué
    /// decidió.
    pub fn ia_resolve(&mut self, uid: &str, decision: &IaDecision) -> AppResult<Proposal> {
        let p = self.ia_proposal(uid)?;
        self.person_only("aprobar, corregir o rechazar una propuesta de la IA")?;
        let user = self.actor_name()?;
        if p.status != "pendiente" {
            return Err(bad("esa propuesta ya fue resuelta"));
        }
        let endpoint = IaEndpoint::from_kind(&p.kind)
            .ok_or_else(|| bad("la propuesta es de una clase que este NÚCLEO no conoce"))?;
        let note = clip(&decision.note, 300);
        let (status, final_value, reason, verb) = match decision.action.as_str() {
            "rechazar" => {
                let reason = decision.reason.trim().to_lowercase();
                if !REASONS.contains(&reason.as_str()) {
                    return Err(bad(format!(
                        "indica por qué la rechazas: {}",
                        REASONS.join(", ")
                    )));
                }
                if reason == "otro" && note.is_empty() {
                    return Err(bad(
                        "con el motivo «otro», escribe en una línea qué estaba mal",
                    ));
                }
                ("rechazada", None, Some(reason), "Rechazó")
            }
            "aprobar" => {
                if p.blocked && !decision.confirm_flagged {
                    return Err(bad(
                        "este borrador tiene cifras o enlaces que NÚCLEO no entregó: corrígelo, o marca que los revisaste",
                    ));
                }
                // Confirmar algo que la IA no debía afirmar cuenta como corrección.
                let status = if p.blocked { "editada" } else { "aprobada" };
                (status, Some(p.proposed.clone()), None, "Aprobó")
            }
            "editar" => {
                let edited = decision
                    .value
                    .as_ref()
                    .filter(|v| v.is_object())
                    .ok_or_else(|| bad("falta el resultado corregido"))?;
                let reply = ia_ops::recheck(endpoint, &p.request, edited).map_err(|f| {
                    bad(f.message.replace("la IA respondió", "la corrección tiene"))
                })?;
                let mut v = result_value(&reply.result);
                if endpoint == IaEndpoint::Borrador {
                    // Lo que escribe la persona es decisión suya: queda anotado, no bloqueado.
                    v["bloqueado"] = json!(false);
                }
                if v == p.proposed {
                    if p.blocked && !decision.confirm_flagged {
                        return Err(bad(
                            "el borrador sigue igual y tiene cifras o enlaces sin respaldo: corrígelo, o marca que los revisaste",
                        ));
                    }
                    let status = if p.blocked { "editada" } else { "aprobada" };
                    (status, Some(v), None, "Aprobó")
                } else {
                    ("editada", Some(v), None, "Corrigió")
                }
            }
            _ => return Err(bad("la decisión es aprobar, editar o rechazar")),
        };
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        let changed = tx.execute(
            "UPDATE ia_proposals SET status = ?1, final_json = ?2, reason = ?3, reason_note = ?4, resolved_at = ?5, resolved_by = ?6
             WHERE uid = ?7 AND status = 'pendiente'",
            params![
                status,
                final_value.as_ref().map(Value::to_string),
                reason,
                (!note.is_empty()).then_some(&note),
                now, user, uid
            ],
        )?;
        if changed != 1 {
            return Err(bad("esa propuesta ya fue resuelta"));
        }
        // Único efecto propio de esta entrega: la ficha del negocio aprobada pasa a ser la vigente.
        if endpoint == IaEndpoint::FichaEmpresa
            && let Some(v) = &final_value
        {
            dbcore::set_setting(&tx, FICHA_KEY, &v["ficha"])?;
        }
        log(
            &tx,
            &user,
            "update",
            "ia_propuesta",
            uid,
            &format!("{verb} la propuesta de la IA «{}»", p.title),
            (!note.is_empty()).then_some(note.as_str()),
        )?;
        tx.commit()?;
        self.ia_proposal(uid)
    }

    /// Ficha del negocio vigente (la última que la persona aprobó).
    pub fn ia_ficha(&self) -> AppResult<Value> {
        self.actor()?;
        Ok(dbcore::get_setting(self.db.conn(), FICHA_KEY)?.unwrap_or(Value::Null))
    }

    /// Cuánto se usó la IA en los últimos días y qué pasó con lo que propuso.
    pub fn ia_summary(&self, days: i64) -> AppResult<IaSummary> {
        self.actor()?;
        let days = days.clamp(1, 366);
        let conn = self.db.conn();
        let since: String = conn.query_row(
            "SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?1)",
            [format!("-{days} days")],
            |r| r.get(0),
        )?;
        let mut rows: Vec<IaSummaryRow> = Vec::new();
        let mut times: Vec<(String, i64)> = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT endpoint, outcome, level, tokens_in, tokens_out, total_ms FROM ia_events WHERE at >= ?1",
            )?;
            let mut q = stmt.query([&since])?;
            while let Some(r) = q.next()? {
                let endpoint: String = r.get(0)?;
                let ok = r.get::<_, String>(1)? == "ok";
                let i = match rows.iter().position(|x| x.endpoint == endpoint) {
                    Some(i) => i,
                    None => {
                        rows.push(IaSummaryRow {
                            endpoint: endpoint.clone(),
                            ..Default::default()
                        });
                        rows.len() - 1
                    }
                };
                let row = &mut rows[i];
                row.calls += 1;
                if !ok {
                    row.failed += 1;
                    continue;
                }
                if r.get::<_, Option<i64>>(2)?
                    .is_some_and(|l| l <= NO_MODEL_MAX)
                {
                    row.no_model += 1;
                }
                row.tokens_in += r.get::<_, i64>(3)?;
                row.tokens_out += r.get::<_, i64>(4)?;
                times.push((endpoint, r.get::<_, Option<i64>>(5)?.unwrap_or(0)));
            }
        }
        {
            let mut stmt = conn.prepare(
                "SELECT kind, status, count(*) FROM ia_proposals WHERE created_at >= ?1 OR status = 'pendiente' GROUP BY kind, status",
            )?;
            let mut q = stmt.query([&since])?;
            while let Some(r) = q.next()? {
                let kind: String = r.get(0)?;
                let status: String = r.get(1)?;
                let n: i64 = r.get(2)?;
                let i = match rows.iter().position(|x| x.endpoint == kind) {
                    Some(i) => i,
                    None => {
                        rows.push(IaSummaryRow {
                            endpoint: kind,
                            ..Default::default()
                        });
                        rows.len() - 1
                    }
                };
                match status.as_str() {
                    "pendiente" => rows[i].pending += n,
                    "aprobada" => rows[i].approved += n,
                    "editada" => rows[i].edited += n,
                    "rechazada" => rows[i].rejected += n,
                    _ => {}
                }
            }
        }
        let mut total = IaSummaryRow {
            endpoint: "total".into(),
            ..Default::default()
        };
        for row in &mut rows {
            let mut own: Vec<i64> = times
                .iter()
                .filter(|(e, _)| *e == row.endpoint)
                .map(|(_, ms)| *ms)
                .collect();
            own.sort_unstable();
            row.p50_ms = percentile(&own, 50);
            row.p95_ms = percentile(&own, 95);
            total.calls += row.calls;
            total.failed += row.failed;
            total.no_model += row.no_model;
            total.tokens_in += row.tokens_in;
            total.tokens_out += row.tokens_out;
            total.pending += row.pending;
            total.approved += row.approved;
            total.edited += row.edited;
            total.rejected += row.rejected;
        }
        let mut all: Vec<i64> = times.iter().map(|(_, ms)| *ms).collect();
        all.sort_unstable();
        total.p50_ms = percentile(&all, 50);
        total.p95_ms = percentile(&all, 95);
        rows.sort_by(|a, b| a.endpoint.cmp(&b.endpoint));
        Ok(IaSummary { days, rows, total })
    }

    /// Las propuestas ya resueltas, una por línea (JSONL): qué se pidió, qué propuso la IA y qué
    /// decidió la persona. Es el material para enseñar y evaluar a la IA.
    pub fn ia_export_text(&self) -> AppResult<(String, i64)> {
        self.require("config.editar")?;
        let mut stmt = self.db.conn().prepare(&format!(
            "SELECT {PROPOSAL_COLS} FROM ia_proposals WHERE status IN ('aprobada', 'editada', 'rechazada') ORDER BY id"
        ))?;
        let rows = stmt.query_map([], row_to_proposal)?;
        let mut out = String::new();
        let mut n = 0;
        for p in rows {
            let p = p?;
            let mut request = p.request.clone();
            if let Some(o) = request.as_object_mut() {
                o.remove("pedido");
                o.remove("contrato");
            }
            let line = json!({
                "tipo": p.kind, "fuente": p.source, "modo": p.mode, "nivel": p.level,
                "pedido": request, "propuesta": p.proposed, "avisos": p.notes,
                "resultado": p.status, "final": p.final_value,
                "motivo": p.reason, "nota": p.reason_note,
            });
            out.push_str(&line.to_string());
            out.push('\n');
            n += 1;
        }
        Ok((out, n))
    }

    /// Guarda la exportación donde la persona eligió. Lleva textos de clientes: no sale del
    /// computador sola y no la pide el agente.
    pub fn ia_export_file(&mut self, dest: &std::path::Path) -> AppResult<i64> {
        self.person_only("exportar las propuestas de la IA")?;
        let user = self.actor_name()?;
        let ext = dest
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        if ext != "jsonl" {
            return Err(bad("el archivo debe terminar en .jsonl"));
        }
        let (text, n) = self.ia_export_text()?;
        if n == 0 {
            return Err(bad("todavía no hay propuestas resueltas que exportar"));
        }
        std::fs::write(dest, text)
            .map_err(|e| bad(format!("no se pudo guardar el archivo: {e}")))?;
        let file = dest.file_name().and_then(|f| f.to_str()).unwrap_or("");
        log(
            self.db.conn(),
            &user,
            "export",
            "ia_propuesta",
            "todas",
            &format!("Exportó {n} propuestas resueltas de la IA a «{file}»"),
            None,
        )?;
        Ok(n)
    }
}
