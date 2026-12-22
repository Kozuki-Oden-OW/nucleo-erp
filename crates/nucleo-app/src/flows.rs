//! Los tres flujos completos (Fase 4): plantillas de misión que corren de punta a punta.
//!
//! - **Cobranza supervisada** (`cobranza`): ronda → aprobación → recordatorios → cierre → verificación.
//! - **Seguimiento comercial** (`seguimiento`): cotizaciones enviadas sin respuesta → aprobación →
//!   correos → anotar el contacto → verificación.
//! - **Reposición inteligente** (`reposicion`): cobertura de stock → chequeo de caja → aprobación →
//!   órdenes de compra en borrador → verificación.
//!
//! Aquí no decide ningún modelo: todo se calcula con los casos de uso que ya existen, y lo que
//! sale usa las plantillas del negocio. El motor (`missions.rs`) pone el orden, las aprobaciones,
//! la recuperación y el modo sombra.

use crate::agent_policy::{collect_ask, collect_out_hash};
use crate::agentic::approval_hash;
use crate::collect_ops::{CollectItem, CollectRound, collect_pick};
use crate::company::CompanySession;
use crate::insight_ops::money;
use crate::mail_ops::{MailDraft, render};
use crate::missions::{Mission, MissionStep, NewMission, OutWork, StepPlan};
use crate::purchase_ops::{BuyLineInput, PoInput};
use crate::sales_ops::local_today;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// Plantillas de misión disponibles.
pub const TEMPLATES: [&str; 4] = ["cobranza", "seguimiento", "reposicion", "pedidos"];
const FOLLOWUP_KEY: &str = "agentes.seguimiento.plantilla";

pub(crate) enum StepOutcome {
    /// Paso hecho, con su resultado.
    Done(Value),
    /// No hay más que hacer: la misión termina bien con este resumen.
    Finish(String),
}

pub(crate) enum ExternalPlan {
    Work(Vec<OutWork>),
    /// Lo que había que enviar cambió: hay que volver a pedir la aprobación.
    Replan(String),
}

/// Lo que se le pide aprobar a la persona, armado desde los datos.
pub(crate) struct ApprovalPrep {
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub hash: String,
    /// Ya no queda nada que hacer: la misión termina bien con este texto.
    pub nothing: Option<String>,
}

impl ApprovalPrep {
    fn nothing(kind: &str, msg: String) -> Self {
        Self {
            kind: kind.into(),
            title: String::new(),
            detail: String::new(),
            hash: approval_hash(kind, &"nada"),
            nothing: Some(msg),
        }
    }
}

fn int(v: &Value, key: &str, default: i64, min: i64, max: i64) -> i64 {
    v[key].as_i64().unwrap_or(default).clamp(min, max)
}

fn units(milli: i64) -> String {
    if milli % 1000 == 0 {
        (milli / 1000).to_string()
    } else {
        format!("{:.3}", milli as f64 / 1000.0)
            .trim_end_matches('0')
            .trim_end_matches('.')
            .replace('.', ",")
    }
}

fn dmy(iso: &str) -> String {
    if iso.len() >= 10 {
        format!("{}-{}-{}", &iso[8..10], &iso[5..7], &iso[..4])
    } else {
        iso.to_string()
    }
}

fn step(kind: &'static str, title: &str, effect: &'static str, input: Value) -> StepPlan {
    StepPlan {
        kind,
        title: title.into(),
        effect,
        input,
    }
}

/// Texto de fábrica del correo de seguimiento de una cotización.
pub fn followup_default() -> crate::mail_ops::MailTemplate {
    crate::mail_ops::MailTemplate {
        subject: "¿Pudiste revisar la cotización {numero}? — {empresa}".into(),
        body: "Hola {cliente}:\n\nTe escribo para saber si pudiste revisar la cotización {numero} del {fecha} por {total}.{validez}\n\nSi tienes dudas o necesitas ajustar algo, responde este correo y lo vemos.\n\nSaludos,\n{firma}".into(),
    }
}

/* ───────────────────────── Seguimiento: candidatas ───────────────────────── */

#[derive(Debug, Clone)]
pub(crate) struct QuoteCand {
    uid: String,
    number: String,
    issue_date: String,
    valid_until: Option<String>,
    total_minor: i64,
    customer_uid: String,
    customer: String,
    email: String,
    days: i64,
    prior: i64,
}

pub(crate) fn quote_cands(
    s: &CompanySession,
    days: i64,
    repeat: i64,
    only: Option<&[String]>,
) -> AppResult<Vec<QuoteCand>> {
    let mut st = s.db.conn().prepare(
        "SELECT q.id, q.uid, q.number, q.issue_date, q.valid_until, q.total_minor, c.uid, c.name, trim(c.email),
                CAST(julianday(date('now', 'localtime')) - julianday(q.issue_date) AS INTEGER),
                (SELECT count(*) FROM agent_followups f WHERE f.quote_id = q.id),
                (SELECT CAST(julianday('now') - julianday(max(f.at)) AS INTEGER) FROM agent_followups f WHERE f.quote_id = q.id)
         FROM quotes q JOIN customers c ON c.id = q.customer_id
         WHERE q.status = 'enviada'
           AND (q.valid_until IS NULL OR q.valid_until >= date('now', 'localtime'))
           AND c.email IS NOT NULL AND trim(c.email) <> ''
         ORDER BY q.issue_date, q.id",
    )?;
    let rows: Vec<(QuoteCand, Option<i64>)> = st
        .query_map([], |r| {
            Ok((
                QuoteCand {
                    uid: r.get(1)?,
                    number: r.get(2)?,
                    issue_date: r.get(3)?,
                    valid_until: r.get(4)?,
                    total_minor: r.get(5)?,
                    customer_uid: r.get(6)?,
                    customer: r.get(7)?,
                    email: r.get(8)?,
                    days: r.get(9)?,
                    prior: r.get(10)?,
                },
                r.get(11)?,
            ))
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows
        .into_iter()
        .filter(|(q, since)| match only {
            // Ya elegidas: siguen valiendo mientras la cotización siga «enviada» y vigente.
            Some(uids) => uids.contains(&q.uid),
            None => q.days >= days && since.is_none_or(|d| d >= repeat),
        })
        .map(|(q, _)| q)
        .collect())
}

impl CompanySession {
    /// Plantilla del correo de seguimiento de cotizaciones (la de fábrica si nadie la cambió).
    pub fn followup_template(&self) -> AppResult<crate::mail_ops::MailTemplate> {
        self.require("ventas.ver")?;
        Ok(nucleo_db::core::get_setting(self.db.conn(), FOLLOWUP_KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_else(followup_default))
    }

    /// La persona cambia el texto del correo de seguimiento.
    pub fn followup_template_save(
        &mut self,
        t: &crate::mail_ops::MailTemplate,
    ) -> AppResult<crate::mail_ops::MailTemplate> {
        let user = self.require("config.editar")?.username.clone();
        self.person_only("cambiar el texto del correo de seguimiento")?;
        if t.subject.trim().is_empty() || t.body.trim().is_empty() {
            return Err(AppError::Validation(
                "la plantilla necesita asunto y texto".into(),
            ));
        }
        if t.subject.len() > 200 || t.body.len() > 20_000 {
            return Err(AppError::Validation(
                "la plantilla es demasiado larga".into(),
            ));
        }
        nucleo_db::core::set_setting(self.db.conn(), FOLLOWUP_KEY, &json!(t))?;
        crate::sales_ops::log(
            self.db.conn(),
            &user,
            "update",
            "integracion",
            "correo",
            "Cambió la plantilla del correo de seguimiento de cotizaciones",
            None,
        )?;
        self.followup_template()
    }

    /// Borrador del correo de seguimiento de una cotización enviada.
    pub fn mail_draft_followup(&self, quote_uid: &str) -> AppResult<MailDraft> {
        self.require("ventas.ver")?;
        let only = [quote_uid.to_string()];
        let q = quote_cands(self, 0, 0, Some(&only))?
            .into_iter()
            .next()
            .ok_or_else(|| {
                AppError::Validation(
                    "esa cotización no está enviada y vigente, o su cliente no tiene correo".into(),
                )
            })?;
        self.followup_draft(&q)
    }

    fn followup_draft(&self, q: &QuoteCand) -> AppResult<MailDraft> {
        let (empresa, firma) = self.mail_firma()?;
        let t = self.followup_template()?;
        let vars = [
            ("cliente", q.customer.clone()),
            ("empresa", empresa),
            ("numero", q.number.clone()),
            ("fecha", dmy(&q.issue_date)),
            ("total", money(q.total_minor)),
            (
                "validez",
                match &q.valid_until {
                    Some(v) => format!(" Está vigente hasta el {}.", dmy(v)),
                    None => String::new(),
                },
            ),
            ("firma", firma),
        ];
        Ok(MailDraft {
            kind: "otro".into(),
            to: q.email.clone(),
            subject: render(&t.subject, &vars),
            body: render(&t.body, &vars),
            customer_uid: Some(q.customer_uid.clone()),
            reference: Some(q.number.clone()),
            ..Default::default()
        })
    }

    /// Crea una misión desde una plantilla. `shadow`: solo anota lo que haría. Un especialista en
    /// «propone» trabaja siempre en modo sombra.
    pub fn mission_create(
        &mut self,
        template: &str,
        params: &Value,
        origin: &str,
        shadow: bool,
    ) -> AppResult<Mission> {
        self.mission_create_for(template, params, origin, shadow, None, None)
    }

    pub(crate) fn mission_create_for(
        &mut self,
        template: &str,
        params: &Value,
        origin: &str,
        shadow: bool,
        event_id: Option<i64>,
        goal_id: Option<i64>,
    ) -> AppResult<Mission> {
        let (agent, title, steps, clean) = build(template, params)?;
        let shadow = shadow || self.agent_profile(agent)?.autonomy == "propone";
        let m = self.mission_insert(&NewMission {
            template: template.into(),
            agent: agent.into(),
            title,
            origin: origin.into(),
            shadow,
            params: clean,
            steps,
            event_id,
            goal_id,
            budget_nano: None,
        })?;
        // Lo que el Director encontró hoy para esta plantilla queda atendido por esta misión.
        self.events_attend(template, m.id)?;
        Ok(m)
    }
}

/// Pasos de una plantilla, con sus parámetros ya revisados.
fn build(
    template: &str,
    params: &Value,
) -> AppResult<(&'static str, String, Vec<StepPlan>, Value)> {
    let no_params = params.is_null() || params.as_object().is_some_and(|o| o.is_empty());
    if !no_params && !params.is_object() {
        return Err(AppError::Validation(
            "los parámetros de la misión van como un objeto".into(),
        ));
    }
    match template {
        "cobranza" => {
            let uids: Vec<String> = params["clientes"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_string))
                        .collect()
                })
                .unwrap_or_default();
            if uids.len() > 200 {
                return Err(AppError::Validation(
                    "una misión de cobranza lleva hasta 200 clientes".into(),
                ));
            }
            let clean = if uids.is_empty() {
                json!({})
            } else {
                json!({ "clientes": uids })
            };
            Ok((
                "cobranza",
                "Cobrar los documentos vencidos".into(),
                vec![
                    step(
                        "cobranza.ronda",
                        "Revisar quién debe y a quién le toca recordatorio",
                        "interno",
                        json!({}),
                    ),
                    step(
                        "cobranza.aprobar",
                        "Pedir tu aprobación para enviar los recordatorios",
                        "aprobacion",
                        json!({ "tipo": "cobranza" }),
                    ),
                    step(
                        "cobranza.enviar",
                        "Enviar los recordatorios por correo",
                        "externo",
                        json!({}),
                    ),
                    step(
                        "cobranza.cerrar",
                        "Anotar cómo terminó la ronda",
                        "operacion",
                        json!({}),
                    ),
                    step(
                        "cobranza.verificar",
                        "Comprobar que cada correo quedó registrado",
                        "interno",
                        json!({}),
                    ),
                ],
                clean,
            ))
        }
        "seguimiento" => {
            let clean = json!({
                "dias": int(params, "dias", 3, 1, 90),
                "repetir": int(params, "repetir", 7, 1, 90),
                "max": int(params, "max", 10, 1, 50),
            });
            Ok((
                "comercial",
                "Hacer seguimiento a las cotizaciones sin respuesta".into(),
                vec![
                    step(
                        "seguimiento.buscar",
                        "Buscar cotizaciones enviadas que siguen sin respuesta",
                        "interno",
                        json!({}),
                    ),
                    step(
                        "seguimiento.aprobar",
                        "Pedir tu aprobación para escribirle a cada cliente",
                        "aprobacion",
                        json!({ "tipo": "correo" }),
                    ),
                    step(
                        "seguimiento.enviar",
                        "Enviar los correos de seguimiento",
                        "externo",
                        json!({}),
                    ),
                    step(
                        "seguimiento.anotar",
                        "Anotar el contacto en cada cotización",
                        "operacion",
                        json!({}),
                    ),
                    step(
                        "seguimiento.verificar",
                        "Comprobar que cada correo quedó registrado",
                        "interno",
                        json!({}),
                    ),
                ],
                clean,
            ))
        }
        "reposicion" => {
            let alert = int(params, "alerta", 30, 1, 180);
            let clean = json!({
                "alerta": alert,
                "objetivo": int(params, "objetivo", 60, alert, 365),
                "ventana": params["ventana"].as_i64().filter(|w| [30, 90, 180, 365].contains(w)).unwrap_or(90),
            });
            Ok((
                "reposicion",
                "Reponer los productos que se agotan".into(),
                vec![
                    step(
                        "reposicion.cobertura",
                        "Calcular cuántos días de venta cubre el stock",
                        "interno",
                        json!({}),
                    ),
                    step(
                        "reposicion.caja",
                        "Comparar el costo de reponer con la plata disponible",
                        "interno",
                        json!({}),
                    ),
                    step(
                        "reposicion.aprobar",
                        "Pedir tu aprobación para dejar las órdenes de compra en borrador",
                        "aprobacion",
                        json!({ "tipo": "compra" }),
                    ),
                    step(
                        "reposicion.ordenes",
                        "Dejar las órdenes de compra en borrador",
                        "operacion",
                        json!({}),
                    ),
                    step(
                        "reposicion.verificar",
                        "Comprobar que las órdenes quedaron guardadas",
                        "interno",
                        json!({}),
                    ),
                ],
                clean,
            ))
        }
        "pedidos" => Ok((
            "pedidos",
            "Revisar los pedidos que esperan".into(),
            vec![
                step(
                    "pedidos.revisar",
                    "Buscar OC sin venta, pedidos en borrador y ventas detenidas",
                    "interno",
                    json!({}),
                ),
                step(
                    "pedidos.informe",
                    "Dejar la lista con la siguiente acción de cada pedido",
                    "interno",
                    json!({}),
                ),
            ],
            json!({}),
        )),
        other => Err(AppError::Validation(format!(
            "no existe la misión «{other}». Disponibles: {}",
            TEMPLATES.join(", ")
        ))),
    }
}

/* ───────────────────────── Cobranza ───────────────────────── */

fn str_list(v: &Value, key: &str) -> Vec<String> {
    v[key]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

/// A quiénes se les escribe ahora: los de la ronda de la misión que siguen listos (o los que la
/// persona pidió por nombre, aunque ya se les haya escrito hace poco).
fn cobranza_now<'a>(round: &'a CollectRound, m: &Mission) -> Vec<&'a CollectItem> {
    let asked = str_list(&m.params, "clientes");
    let picked: Vec<String> = m
        .step("cobranza.ronda")
        .and_then(|s| s.result.as_ref())
        .and_then(|r| r["clientes"].as_array())
        .map(|a| {
            a.iter()
                .filter_map(|c| c["uid"].as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    round
        .items
        .iter()
        .filter(|i| picked.contains(&i.customer_uid))
        .filter(|i| {
            i.state == "listo" || (i.state == "reciente" && asked.contains(&i.customer_uid))
        })
        .collect()
}

fn cobranza_ronda(s: &CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let round = s.collect_round()?;
    if !round.mail_ready {
        return Err(AppError::Validation(
            "configura primero el correo de la empresa (Configuración → Integraciones → Correo)"
                .into(),
        ));
    }
    let asked = str_list(&m.params, "clientes");
    let chosen = collect_pick(&round, (!asked.is_empty()).then_some(asked.as_slice()))?;
    if chosen.is_empty() {
        return Ok(StepOutcome::Finish(
            "No hay clientes con documentos por cobrar a los que les toque recordatorio hoy."
                .into(),
        ));
    }
    let total: i64 = chosen.iter().map(|i| i.total_minor).sum();
    let list: Vec<Value> = chosen
        .iter()
        .map(|i| {
            json!({
                "uid": i.customer_uid, "nombre": i.customer_name, "correo": i.email,
                "total": i.total_minor, "vencido": i.overdue_minor, "dias": i.max_days_late,
            })
        })
        .collect();
    Ok(StepOutcome::Done(json!({
        "clientes": list, "total": total, "hoy": round.today,
        "resumen": format!("{} cliente(s) por {}", chosen.len(), money(total)),
    })))
}

fn cobranza_prep(s: &CompanySession, m: &Mission) -> AppResult<ApprovalPrep> {
    let round = s.collect_round()?;
    let chosen = cobranza_now(&round, m);
    if chosen.is_empty() {
        return Ok(ApprovalPrep::nothing(
            "cobranza",
            "Ya no queda nadie a quien cobrar: los clientes de la ronda pagaron o ya recibieron su recordatorio.".into(),
        ));
    }
    let ask = collect_ask(&chosen);
    Ok(ApprovalPrep {
        kind: "cobranza".into(),
        title: format!("Enviar {}", ask.subject),
        detail: ask.text.replacen(
            "El agente pide ENVIAR",
            "El especialista de cobranza propone enviar",
            1,
        ),
        hash: collect_out_hash(&chosen),
        nothing: None,
    })
}

fn cobranza_works(
    s: &mut CompanySession,
    m: &Mission,
    st: &MissionStep,
) -> AppResult<ExternalPlan> {
    let round = s.collect_round()?;
    let chosen: Vec<CollectItem> = cobranza_now(&round, m).into_iter().cloned().collect();
    if chosen.is_empty() {
        return Ok(ExternalPlan::Replan(
            "ya no queda nadie a quien cobrar de los que se aprobaron".into(),
        ));
    }
    let day = m.result_of("cobranza.ronda")?["hoy"]
        .as_str()
        .unwrap_or(&round.today)
        .to_string();
    let mut works = Vec::new();
    for it in &chosen {
        let key = format!("cobranza:{day}:{}", it.customer_uid);
        let subject = format!(
            "Cobranza a {} ({}) por {}",
            it.customer_name,
            it.email.as_deref().unwrap_or("sin correo"),
            money(it.total_minor)
        );
        match s
            .mail_draft_collection(&it.customer_uid)
            .and_then(|d| s.mail_plan_ungated(&d))
        {
            Ok(mail) => works.push(OutWork {
                idem_key: key,
                subject,
                mail,
            }),
            // Un cliente que no se puede preparar (el correo mal escrito) queda anotado y no
            // detiene a los demás.
            Err(e) => {
                if s.effect_begin(&key, "correo", &subject, Some(m.id), Some(st.id))? {
                    s.effect_finish(&key, false, &e.to_string())?;
                }
            }
        }
    }
    Ok(ExternalPlan::Work(works))
}

fn sent_failed(m: &Mission, kind: &str) -> (i64, i64) {
    let r = m
        .step(kind)
        .and_then(|s| s.result.clone())
        .unwrap_or_default();
    (
        r["enviados"].as_i64().unwrap_or(0),
        r["fallidos"].as_i64().unwrap_or(0),
    )
}

fn cobranza_cerrar(s: &mut CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let (sent, failed) = sent_failed(m, "cobranza.enviar");
    let kind = if matches!(m.origin.as_str(), "evento" | "programada") {
        "programada"
    } else {
        "manual"
    };
    s.collect_finish(kind, sent, failed)?;
    Ok(StepOutcome::Done(
        json!({ "enviados": sent, "fallidos": failed }),
    ))
}

/// Comprueba en el registro de correos lo que la misión dice haber enviado.
fn verify_mails(
    s: &CompanySession,
    m: &Mission,
    step_kind: &str,
    mail_kind: &str,
) -> AppResult<Value> {
    let (sent, failed) = sent_failed(m, step_kind);
    let logged: i64 = s.db.conn().query_row(
        "SELECT count(*) FROM email_log
         WHERE kind = ?1 AND status = 'enviado' AND julianday(sent_at) >= julianday(?2) AND user_name LIKE '%(misión)'",
        params![mail_kind, m.created_at],
        |r| r.get(0),
    )?;
    Ok(
        json!({ "enviados": sent, "fallidos": failed, "registrados": logged, "cuadra": logged >= sent }),
    )
}

/* ───────────────────────── Seguimiento ───────────────────────── */

fn seguimiento_buscar(s: &CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let st = s.mail_status()?;
    if !st.configured {
        return Err(AppError::Validation(
            "configura primero el correo de la empresa (Configuración → Integraciones → Correo)"
                .into(),
        ));
    }
    let days = int(&m.params, "dias", 3, 1, 90);
    let repeat = int(&m.params, "repetir", 7, 1, 90);
    let max = int(&m.params, "max", 10, 1, 50) as usize;
    let all = quote_cands(s, days, repeat, None)?;
    if all.is_empty() {
        return Ok(StepOutcome::Finish(format!(
            "No hay cotizaciones enviadas hace {days} día(s) o más que sigan sin respuesta."
        )));
    }
    let list: Vec<Value> = all
        .iter()
        .take(max)
        .map(|q| {
            json!({
                "uid": q.uid, "numero": q.number, "cliente": q.customer, "correo": q.email,
                "total": q.total_minor, "dias": q.days, "vez": q.prior + 1,
            })
        })
        .collect();
    Ok(StepOutcome::Done(json!({
        "cotizaciones": list, "encontradas": all.len(),
        "resumen": format!("{} cotización(es) sin respuesta", all.len().min(max)),
    })))
}

fn seguimiento_now(s: &CompanySession, m: &Mission) -> AppResult<Vec<(QuoteCand, i64)>> {
    let picked: Vec<(String, i64)> = m.result_of("seguimiento.buscar")?["cotizaciones"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|c| {
                    Some((
                        c["uid"].as_str()?.to_string(),
                        c["vez"].as_i64().unwrap_or(1),
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    let uids: Vec<String> = picked.iter().map(|p| p.0.clone()).collect();
    Ok(quote_cands(s, 0, 0, Some(&uids))?
        .into_iter()
        .filter_map(|q| {
            let turn = picked.iter().find(|p| p.0 == q.uid)?.1;
            // Si ya se le escribió por esta vuelta (otra misión, o esta misma antes), no se repite.
            (q.prior < turn).then_some((q, turn))
        })
        .collect())
}

fn seguimiento_prep(s: &CompanySession, m: &Mission) -> AppResult<ApprovalPrep> {
    let now = seguimiento_now(s, m)?;
    if now.is_empty() {
        return Ok(ApprovalPrep::nothing(
            "correo",
            "Ya no queda ninguna cotización por seguir: respondieron, vencieron o ya se les escribió.".into(),
        ));
    }
    let mut rows = Vec::new();
    let mut lines = Vec::new();
    let mut sample = String::new();
    for (q, _) in &now {
        let d = s.followup_draft(q)?;
        if sample.is_empty() {
            sample = format!("Asunto: {}\n\n{}", d.subject, d.body);
        }
        lines.push(format!(
            "· {} · {} ({}) · {} · enviada hace {} día(s)",
            q.number,
            q.customer,
            q.email,
            money(q.total_minor),
            q.days
        ));
        rows.push((q.uid.clone(), d.to, d.subject, d.body));
    }
    rows.sort();
    Ok(ApprovalPrep {
        kind: "correo".into(),
        title: format!(
            "Enviar {} correo(s) de seguimiento de cotizaciones",
            now.len()
        ),
        detail: format!(
            "El especialista comercial propone escribirles a estos clientes por su cotización sin respuesta:\n\n{}\n\nTexto (el del primero; cambia el nombre, el número y el monto en cada uno):\n\n{}",
            lines.join("\n"),
            sample
        ),
        hash: approval_hash("correo", &rows),
        nothing: None,
    })
}

fn seguimiento_works(s: &mut CompanySession, m: &Mission) -> AppResult<ExternalPlan> {
    let now = seguimiento_now(s, m)?;
    if now.is_empty() {
        return Ok(ExternalPlan::Replan(
            "ya no queda ninguna cotización por seguir de las que se aprobaron".into(),
        ));
    }
    let mut works = Vec::new();
    for (q, turn) in &now {
        let draft = s.followup_draft(q)?;
        let mail = s.mail_plan_ungated(&draft)?;
        works.push(OutWork {
            idem_key: format!("seguimiento:{}:{turn}", q.uid),
            subject: format!("Seguimiento de {} a {} ({})", q.number, q.customer, q.email),
            mail,
        });
    }
    Ok(ExternalPlan::Work(works))
}

fn seguimiento_anotar(s: &mut CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let user = s.actor_name()?;
    let conn = s.db.conn();
    let mut st = conn.prepare(
        "SELECT idem_key FROM agent_effects WHERE mission_id = ?1 AND status = 'hecho' AND idem_key LIKE 'seguimiento:%'",
    )?;
    let keys: Vec<String> = st
        .query_map([m.id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let mut noted = 0;
    for key in &keys {
        let Some(uid) = key.split(':').nth(1) else {
            continue;
        };
        let quote: Option<i64> = conn
            .query_row("SELECT id FROM quotes WHERE uid = ?1", [uid], |r| r.get(0))
            .optional()?;
        let Some(quote) = quote else { continue };
        let already: i64 = conn.query_row(
            "SELECT count(*) FROM agent_followups WHERE quote_id = ?1 AND mission_id = ?2",
            params![quote, m.id],
            |r| r.get(0),
        )?;
        if already == 0 {
            conn.execute(
                "INSERT INTO agent_followups (quote_id, at, channel, mission_id, user_name) VALUES (?1, ?2, 'correo', ?3, ?4)",
                params![quote, now_utc(), m.id, user],
            )?;
        }
        noted += 1;
    }
    Ok(StepOutcome::Done(json!({ "anotadas": noted })))
}

/* ───────────────────────── Reposición ───────────────────────── */

/// Productos cuyo stock (más lo que ya viene en camino) cubre menos de `alert` días de venta, con
/// la compra sugerida para llegar a `target` días. Devuelve la lista y la ventana usada.
pub(crate) fn low_stock_list(
    s: &CompanySession,
    alert: i64,
    target: i64,
    window: i64,
) -> AppResult<(Vec<Value>, i64)> {
    let pi = s.product_insights(window)?;
    let costs = s.can("costos.ver");
    let conn = s.db.conn();
    let mut list = Vec::new();
    for p in pi.rows.iter().filter(|p| !p.is_service && p.qty_milli > 0) {
        let on_hand = p.on_hand_milli.max(0);
        // Lo que ya viene en camino (órdenes de compra abiertas o en borrador) cuenta como stock:
        // si no, cada revisión volvería a proponer lo mismo hasta que llegue la mercadería.
        let on_order: i64 = conn.query_row(
            "SELECT coalesce(sum(i.qty_milli - i.received_milli), 0)
             FROM purchase_order_items i
             JOIN purchase_orders o ON o.id = i.purchase_order_id
             JOIN products pr ON pr.id = i.product_id
             WHERE pr.uid = ?1 AND i.received_milli < i.qty_milli
               AND o.status IN ('borrador', 'emitida', 'despachada_proveedor', 'parcial')",
            [&p.uid],
            |r| r.get(0),
        )?;
        let cover = (on_hand + on_order) * pi.window_days / p.qty_milli;
        if cover >= alert {
            continue;
        }
        // Lo que falta para cubrir los días objetivo, en unidades enteras.
        let need = p.qty_milli * target / pi.window_days - on_hand - on_order;
        let need = ((need.max(1) + 999) / 1000) * 1000;
        let cost_e4: i64 = if costs {
            conn.query_row(
                "SELECT COALESCE(NULLIF(last_cost_e4, 0), avg_cost_e4, 0) FROM products WHERE uid = ?1",
                [&p.uid],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or(0)
        } else {
            0
        };
        let supplier: Option<(String, String)> = conn
            .query_row(
                "SELECT s.uid, s.name FROM purchase_items pi
                 JOIN purchases pu ON pu.id = pi.purchase_id
                 JOIN suppliers s ON s.id = pu.supplier_id
                 JOIN products pr ON pr.id = pi.product_id
                 WHERE pr.uid = ?1 AND pu.status = 'registrada'
                 ORDER BY pu.issue_date DESC, pu.id DESC LIMIT 1",
                [&p.uid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        list.push(json!({
            "uid": p.uid, "sku": p.sku, "nombre": p.name,
            "stock_milli": on_hand, "en_compra_milli": on_order, "venta_milli": p.qty_milli,
            "cobertura_dias": cover,
            "sugerido_milli": need, "costo_minor": (cost_e4 + 5000) / 10000,
            "proveedor_uid": supplier.as_ref().map(|x| x.0.clone()),
            "proveedor": supplier.as_ref().map(|x| x.1.clone()),
        }));
    }
    Ok((list, pi.window_days))
}

fn reposicion_cobertura(s: &CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let alert = int(&m.params, "alerta", 30, 1, 180);
    let target = int(&m.params, "objetivo", 60, alert, 365);
    let window = int(&m.params, "ventana", 90, 30, 365);
    let (list, window_days) = low_stock_list(s, alert, target, window)?;
    if list.is_empty() {
        return Ok(StepOutcome::Finish(format!(
            "El stock de todo lo que se vende cubre {alert} días o más: no hay nada que reponer."
        )));
    }
    let n = list.len();
    Ok(StepOutcome::Done(json!({
        "productos": list, "ventana": window_days, "alerta": alert, "objetivo": target,
        "resumen": format!("{n} producto(s) con menos de {alert} días de venta en stock"),
    })))
}

fn cost_of(p: &Value) -> i64 {
    p["sugerido_milli"].as_i64().unwrap_or(0) * p["costo_minor"].as_i64().unwrap_or(0) / 1000
}

fn reposicion_caja(s: &CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let products = m.result_of("reposicion.cobertura")?["productos"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let cost: i64 = products.iter().map(cost_of).sum();
    let cash: Option<i64> = if s.can("dinero.ver") {
        Some(
            s.money_accounts()?
                .iter()
                .filter(|a| !a.archived)
                .map(|a| a.balance_minor)
                .sum(),
        )
    } else {
        None
    };
    Ok(StepOutcome::Done(json!({
        "costo": cost, "disponible": cash, "alcanza": cash.map(|c| c >= cost),
        "resumen": match cash {
            Some(c) if c >= cost => format!("Reponer cuesta {} y hay {} disponibles", money(cost), money(c)),
            Some(c) => format!("Reponer cuesta {} y hay solo {} disponibles", money(cost), money(c)),
            None => format!("Reponer cuesta {}", money(cost)),
        },
    })))
}

/// Un proveedor con lo que se le pediría: (uid, nombre, productos).
type SupplierGroup = (String, String, Vec<Value>);
/// Una orden por armar: (uid del proveedor, líneas como (uid del producto, cantidad, costo)).
type OrderRows = Vec<(String, Vec<(String, i64, i64)>)>;

/// La propuesta agrupada por proveedor, y los productos sin proveedor conocido.
fn reposicion_groups(m: &Mission) -> AppResult<(Vec<SupplierGroup>, Vec<Value>)> {
    let products = m.result_of("reposicion.cobertura")?["productos"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut groups: BTreeMap<String, (String, Vec<Value>)> = BTreeMap::new();
    let mut orphans = Vec::new();
    for p in products {
        match p["proveedor_uid"].as_str() {
            Some(uid) => {
                let name = p["proveedor"].as_str().unwrap_or_default().to_string();
                groups
                    .entry(uid.to_string())
                    .or_insert((name, Vec::new()))
                    .1
                    .push(p);
            }
            None => orphans.push(p),
        }
    }
    Ok((
        groups
            .into_iter()
            .map(|(uid, (name, ps))| (uid, name, ps))
            .collect(),
        orphans,
    ))
}

fn product_line(p: &Value) -> String {
    format!(
        "{} × {} ({}; quedan {} y cubren {} día(s))",
        units(p["sugerido_milli"].as_i64().unwrap_or(0)),
        p["nombre"].as_str().unwrap_or_default(),
        money(cost_of(p)),
        units(p["stock_milli"].as_i64().unwrap_or(0)),
        p["cobertura_dias"].as_i64().unwrap_or(0)
    )
}

fn reposicion_prep(m: &Mission) -> AppResult<ApprovalPrep> {
    let (groups, orphans) = reposicion_groups(m)?;
    let orphan_note = if orphans.is_empty() {
        String::new()
    } else {
        format!(
            "\n\nSin proveedor conocido en NÚCLEO (no entran en ninguna orden; decide tú a quién comprarlos):\n{}",
            orphans
                .iter()
                .map(|p| format!("· {}", product_line(p)))
                .collect::<Vec<_>>()
                .join("\n")
        )
    };
    if groups.is_empty() {
        return Ok(ApprovalPrep::nothing(
            "compra",
            format!(
                "Hay {} producto(s) por agotarse, pero ninguno tiene una compra anterior registrada en NÚCLEO, así que no sé a qué proveedor pedirlos.{orphan_note}",
                orphans.len()
            ),
        ));
    }
    let total: i64 = groups.iter().flat_map(|g| g.2.iter()).map(cost_of).sum();
    let cash = m
        .step("reposicion.caja")
        .and_then(|s| s.result.clone())
        .unwrap_or_default();
    let cash_note = match (cash["disponible"].as_i64(), cash["alcanza"].as_bool()) {
        (Some(c), Some(true)) => format!("\n\nPlata disponible hoy: {} (alcanza).", money(c)),
        (Some(c), Some(false)) => format!(
            "\n\nOJO: la plata disponible hoy es {} y no alcanza para todo.",
            money(c)
        ),
        _ => String::new(),
    };
    let mut rows: OrderRows = Vec::new();
    let mut lines = Vec::new();
    for (uid, name, ps) in &groups {
        lines.push(format!("{name}:"));
        let mut items = Vec::new();
        for p in ps {
            lines.push(format!("  · {}", product_line(p)));
            items.push((
                p["uid"].as_str().unwrap_or_default().to_string(),
                p["sugerido_milli"].as_i64().unwrap_or(0),
                p["costo_minor"].as_i64().unwrap_or(0),
            ));
        }
        items.sort();
        rows.push((uid.clone(), items));
    }
    Ok(ApprovalPrep {
        kind: "compra".into(),
        title: format!(
            "Dejar {} orden(es) de compra en borrador por {}",
            groups.len(),
            money(total)
        ),
        detail: format!(
            "El especialista de reposición propone dejar estas órdenes de compra EN BORRADOR (no se envían al proveedor: las revisas y las emites tú):\n\n{}{cash_note}{orphan_note}",
            lines.join("\n")
        ),
        hash: approval_hash("compra", &rows),
        nothing: None,
    })
}

fn reposicion_ordenes(
    s: &mut CompanySession,
    m: &Mission,
    st: &MissionStep,
) -> AppResult<StepOutcome> {
    let (groups, _) = reposicion_groups(m)?;
    let today = local_today(s.db.conn())?;
    // Lo que ya quedó creado en un intento anterior no se repite.
    let mut done: Vec<Value> = st
        .result
        .as_ref()
        .and_then(|r| r["ordenes"].as_array().cloned())
        .unwrap_or_default();
    for (uid, name, ps) in &groups {
        if done.iter().any(|o| o["proveedor_uid"] == json!(uid)) {
            continue;
        }
        let lines: Vec<BuyLineInput> = ps
            .iter()
            .map(|p| BuyLineInput {
                product_uid: p["uid"].as_str().map(str::to_string),
                description: p["nombre"].as_str().unwrap_or_default().to_string(),
                qty_milli: p["sugerido_milli"].as_i64().unwrap_or(0),
                unit_cost_minor: p["costo_minor"].as_i64().unwrap_or(0),
                taxable: true,
            })
            .collect();
        let po = s.save_purchase_order(
            &PoInput {
                supplier_uid: uid.clone(),
                issue_date: today.clone(),
                expected_date: None,
                lines,
                notes: Some(format!(
                    "Propuesta de reposición (misión N.º {}): cubre {} días de venta.",
                    m.id,
                    int(&m.params, "objetivo", 60, 1, 365)
                )),
            },
            None,
        )?;
        done.push(json!({
            "proveedor_uid": uid, "proveedor": name, "uid": po.summary.uid,
            "numero": po.summary.number, "total": po.summary.total_minor,
        }));
        s.mission_step_progress(st.id, &json!({ "ordenes": done }))?;
    }
    Ok(StepOutcome::Done(json!({ "ordenes": done })))
}

fn reposicion_verificar(s: &CompanySession, m: &Mission) -> AppResult<StepOutcome> {
    let orders = m.result_of("reposicion.ordenes")?["ordenes"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut ok = 0;
    for o in &orders {
        let status: Option<String> =
            s.db.conn()
                .query_row(
                    "SELECT status FROM purchase_orders WHERE uid = ?1",
                    [o["uid"].as_str().unwrap_or_default()],
                    |r| r.get(0),
                )
                .optional()?;
        if status.as_deref() == Some("borrador") {
            ok += 1;
        }
    }
    Ok(StepOutcome::Done(
        json!({ "ordenes": orders.len(), "en_borrador": ok, "cuadra": ok == orders.len() }),
    ))
}

/* ───────────────────────── Lo que usa el motor ───────────────────────── */

/// Ejecuta un paso interno o de operación.
pub(crate) fn run_step(
    s: &mut CompanySession,
    m: &Mission,
    st: &MissionStep,
) -> AppResult<StepOutcome> {
    match st.kind.as_str() {
        "cobranza.ronda" => cobranza_ronda(s, m),
        "cobranza.cerrar" => cobranza_cerrar(s, m),
        "cobranza.verificar" => Ok(StepOutcome::Done(verify_mails(
            s,
            m,
            "cobranza.enviar",
            "cobro",
        )?)),
        "seguimiento.buscar" => seguimiento_buscar(s, m),
        "seguimiento.anotar" => seguimiento_anotar(s, m),
        "seguimiento.verificar" => Ok(StepOutcome::Done(verify_mails(
            s,
            m,
            "seguimiento.enviar",
            "otro",
        )?)),
        "reposicion.cobertura" => reposicion_cobertura(s, m),
        "reposicion.caja" => reposicion_caja(s, m),
        "reposicion.ordenes" => reposicion_ordenes(s, m, st),
        "reposicion.verificar" => reposicion_verificar(s, m),
        "pedidos.revisar" => pedidos_revisar(s),
        "pedidos.informe" => pedidos_informe(m),
        other => Err(AppError::Validation(format!(
            "paso de misión desconocido: {other}"
        ))),
    }
}

/// Arma lo que se le pide aprobar a la persona, desde los datos de ahora.
pub(crate) fn approval_prepare(
    s: &CompanySession,
    m: &Mission,
    st: &MissionStep,
) -> AppResult<ApprovalPrep> {
    match st.kind.as_str() {
        "cobranza.aprobar" => cobranza_prep(s, m),
        "seguimiento.aprobar" => seguimiento_prep(s, m),
        "reposicion.aprobar" => reposicion_prep(m),
        other => Err(AppError::Validation(format!(
            "paso de aprobación desconocido: {other}"
        ))),
    }
}

/// Lo que tiene que salir en un paso externo.
pub(crate) fn external_plan(
    s: &mut CompanySession,
    m: &Mission,
    st: &MissionStep,
) -> AppResult<ExternalPlan> {
    match st.kind.as_str() {
        "cobranza.enviar" => cobranza_works(s, m, st),
        "seguimiento.enviar" => seguimiento_works(s, m),
        other => Err(AppError::Validation(format!(
            "paso externo desconocido: {other}"
        ))),
    }
}

/// En modo sombra: qué habría hecho este paso.
pub(crate) fn shadow_note(s: &CompanySession, m: &Mission, st: &MissionStep) -> String {
    let fallback = format!("Modo sombra: no se hizo «{}».", st.title);
    match st.kind.as_str() {
        "cobranza.enviar" => cobranza_prep(s, m)
            .ok()
            .filter(|p| p.nothing.is_none())
            .map(|p| format!("Modo sombra: habría hecho esto → {}.", p.title))
            .unwrap_or(fallback),
        "seguimiento.enviar" => seguimiento_prep(s, m)
            .ok()
            .filter(|p| p.nothing.is_none())
            .map(|p| format!("Modo sombra: habría hecho esto → {}.", p.title))
            .unwrap_or(fallback),
        "reposicion.ordenes" => reposicion_prep(m)
            .ok()
            .filter(|p| p.nothing.is_none())
            .map(|p| format!("Modo sombra: habría hecho esto → {}.", p.title))
            .unwrap_or(fallback),
        "cobranza.cerrar" | "seguimiento.anotar" => {
            "Modo sombra: no se anotó nada porque no se envió nada.".into()
        }
        _ => fallback,
    }
}

/* ───────────────────────── Pedidos ───────────────────────── */

fn pedidos_revisar(s: &CompanySession) -> AppResult<StepOutcome> {
    let r = s.orders_report()?;
    if r.is_empty() {
        return Ok(StepOutcome::Finish(
            "Todo al día: no hay OC sin venta, pedidos en borrador ni ventas detenidas.".into(),
        ));
    }
    Ok(StepOutcome::Done(json!({
        "resumen": r.headline(),
        "lineas": r.lines(),
        "oc": r.oc.iter().map(|e| json!({ "evento": e.id, "titulo": e.title })).collect::<Vec<_>>(),
        "detenidas": r.stuck.iter().map(|o| json!({ "uid": o.sale.uid, "numero": o.sale.number, "siguiente": o.next })).collect::<Vec<_>>(),
        "tienda": r.woo_pending,
        "mercadolibre": r.ml_pending,
    })))
}

fn pedidos_informe(m: &Mission) -> AppResult<StepOutcome> {
    let found = m.result_of("pedidos.revisar")?;
    let lines: Vec<String> = found["lineas"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|l| l.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    Ok(StepOutcome::Done(json!({
        "resumen": found["resumen"],
        "informe": lines.join("\n"),
    })))
}

/// Resumen de una misión que llegó al final, en lenguaje de la persona.
pub(crate) fn summary(s: &CompanySession, m: &Mission) -> String {
    if m.template == "pedidos" {
        // Pedidos solo informa: en sombra y fuera de ella el resultado es el mismo.
        let r = m
            .step("pedidos.informe")
            .and_then(|st| st.result.clone())
            .unwrap_or_default();
        return format!(
            "Pedidos que esperan ({}):\n{}",
            r["resumen"].as_str().unwrap_or(""),
            r["informe"].as_str().unwrap_or("")
        )
        .trim()
        .to_string();
    }
    if m.shadow {
        let would: Vec<String> = m
            .steps
            .iter()
            .filter(|st| {
                st.effect == "aprobacion"
                    || st.effect == "externo"
                    || st.kind == "reposicion.ordenes"
            })
            .filter_map(|st| st.detail.clone())
            .filter(|d| d.contains("habría"))
            .collect();
        let found = m
            .steps
            .first()
            .and_then(|st| st.result.as_ref())
            .and_then(|r| r["resumen"].as_str())
            .unwrap_or("");
        return format!(
            "Modo sombra (no se hizo nada): {found}. {}",
            would.last().cloned().unwrap_or_default()
        )
        .trim()
        .to_string();
    }
    match m.template.as_str() {
        "cobranza" => {
            let (sent, failed) = sent_failed(m, "cobranza.enviar");
            let total = m
                .step("cobranza.ronda")
                .and_then(|st| st.result.as_ref())
                .and_then(|r| r["total"].as_i64())
                .unwrap_or(0);
            format!(
                "Envió {sent} recordatorio(s) de cobranza (la ronda sumaba {}){}.",
                money(total),
                if failed > 0 {
                    format!("; {failed} no salieron")
                } else {
                    String::new()
                }
            )
        }
        "seguimiento" => {
            let (sent, failed) = sent_failed(m, "seguimiento.enviar");
            format!(
                "Envió {sent} correo(s) de seguimiento de cotizaciones y anotó el contacto en cada una{}.",
                if failed > 0 {
                    format!("; {failed} no salieron")
                } else {
                    String::new()
                }
            )
        }
        "reposicion" => {
            let orders = m
                .step("reposicion.ordenes")
                .and_then(|st| st.result.as_ref())
                .and_then(|r| r["ordenes"].as_array().cloned())
                .unwrap_or_default();
            let total: i64 = orders
                .iter()
                .map(|o| o["total"].as_i64().unwrap_or(0))
                .sum();
            let names: Vec<String> = orders
                .iter()
                .map(|o| {
                    format!(
                        "{} ({})",
                        o["numero"].as_str().unwrap_or_default(),
                        o["proveedor"].as_str().unwrap_or_default()
                    )
                })
                .collect();
            let orphans = reposicion_groups(m).map(|g| g.1.len()).unwrap_or(0);
            format!(
                "Dejó {} orden(es) de compra en borrador por {}: {}.{}",
                orders.len(),
                money(total),
                names.join(", "),
                if orphans > 0 {
                    format!(" Quedaron {orphans} producto(s) sin proveedor conocido: revísalos.")
                } else {
                    String::new()
                }
            )
        }
        _ => {
            let _ = s;
            "Misión terminada.".into()
        }
    }
}
