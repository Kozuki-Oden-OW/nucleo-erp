//! Comandos de NÚCLEO Agéntico: centro de control, bandeja de aprobaciones, misiones, Director,
//! objetivos y memoria del negocio.
//!
//! Lo que sale a la red (los correos de una misión) ocurre sin tener tomada la sesión, de a un
//! envío, anotando cada uno antes y después: si NÚCLEO se cierra a mitad, queda escrito qué salió,
//! qué no y de qué no se sabe.
//!
//! El Director corre solo cada pocos minutos mientras hay un negocio abierto con sesión iniciada:
//! revisa el negocio, pone a trabajar a los especialistas encendidos y sigue las misiones ya
//! aprobadas (respetando el horario de envío). No depende de la pantalla.

use crate::commands::{AppState, CommandError};
use nucleo_app::agent_memory::{MemoryInput, MemoryItem};
use nucleo_app::agent_policy::{AgentPolicy, AgentPolicyInput, ApprovalRequest};
use nucleo_app::agents::{AgentProfile, AgentProfileInput};
use nucleo_app::director::{AgentEvent, AgentsOverview, Goal, GoalInput, TickReport};
use nucleo_app::inbox_ops::{ImapInbox, InboxAsk, InboxTransport};
use nucleo_app::mail_ops::{MailTemplate, MailTransport, SmtpMail};
use nucleo_app::missions::{Effect, Mission, MissionNext};
use nucleo_app::{AppError, CompanySession};
use serde_json::Value;
use std::sync::{Arc, Mutex};
use tauri::{Emitter, State};

type CmdResult<T> = Result<T, CommandError>;
type Shared = Arc<Mutex<Option<CompanySession>>>;

/// Cada cuánto da una vuelta el Director.
const TICK_SECONDS: u64 = 300;
/// Pasos que una misión puede avanzar de una vez (evita un ciclo si algo queda repitiéndose).
const MAX_ROUNDS: usize = 40;

fn err(msg: impl Into<String>) -> CommandError {
    AppError::Validation(msg.into()).into()
}

fn locked<T>(
    session: &Shared,
    f: impl FnOnce(&mut CompanySession) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let mut g = session
        .lock()
        .map_err(|_| AppError::Validation("sesión bloqueada".into()))?;
    let s = g
        .as_mut()
        .ok_or_else(|| AppError::Validation("no hay un negocio abierto".into()))?;
    f(s)
}

fn with<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut CompanySession) -> Result<T, AppError>,
) -> CmdResult<T> {
    Ok(locked(&state.session, f)?)
}

/* ───────────── Centro de control ───────────── */

#[tauri::command]
pub fn agents_overview(state: State<'_, AppState>) -> CmdResult<AgentsOverview> {
    with(&state, |s| s.agents_overview())
}

/// Cuándo el agente pide permiso y en qué horario envía. Solo la persona.
#[tauri::command]
pub fn agents_policy_set(
    state: State<'_, AppState>,
    input: AgentPolicyInput,
) -> CmdResult<AgentPolicy> {
    with(&state, |s| s.set_agent_policy(&input))
}

/// Pausa general: se acepta siempre; reanudar lo hace la persona.
#[tauri::command]
pub fn agents_pause(state: State<'_, AppState>, paused: bool) -> CmdResult<AgentPolicy> {
    with(&state, |s| s.agent_pause(paused))
}

#[tauri::command]
pub fn agents_profile_set(
    state: State<'_, AppState>,
    input: AgentProfileInput,
) -> CmdResult<AgentProfile> {
    with(&state, |s| s.set_agent_profile(&input))
}

/// Si el agente quisiera enviar ahora, ¿desde cuándo puede? (`null` = ahora mismo).
#[tauri::command]
pub fn agents_out_wait(state: State<'_, AppState>) -> CmdResult<Option<String>> {
    with(&state, |s| s.agent_out_wait())
}

/* ───────────── Bandeja de aprobaciones ───────────── */

#[tauri::command]
pub fn agents_approvals(
    state: State<'_, AppState>,
    only_pending: Option<bool>,
) -> CmdResult<Vec<ApprovalRequest>> {
    with(&state, |s| {
        s.approval_requests(only_pending.unwrap_or(true), 200)
    })
}

/// La persona aprueba o rechaza una solicitud. Si era de una misión y la aprobó, la misión sigue.
#[tauri::command]
pub async fn agents_approval_decide(
    state: State<'_, AppState>,
    id: i64,
    approve: bool,
    note: Option<String>,
) -> CmdResult<ApprovalRequest> {
    let done = with(&state, |s| {
        s.approval_decide(id, approve, note.as_deref().unwrap_or(""))
    })?;
    if approve && let Some(mid) = done.mission_id {
        // Si falla al seguir, la decisión ya quedó anotada: el motivo queda en la misión.
        let _ = run_mission(state.session.clone(), mid).await;
    }
    Ok(done)
}

/* ───────────── Misiones ───────────── */

/// Avanza una misión hasta donde se pueda: lo interno de corrido y cada envío de a uno, fuera de
/// la sesión. Fuera del horario de envío deja la misión esperando la apertura.
pub fn run_mission_sync(session: &Shared, id: i64) -> Result<Mission, AppError> {
    for _ in 0..MAX_ROUNDS {
        match locked(session, |s| s.mission_advance(id))? {
            MissionNext::External(step) => {
                if let Some(opens) = locked(session, |s| s.out_hours_wait())? {
                    return locked(session, |s| s.mission_wait_hours(id, &opens));
                }
                let Some(work) = locked(session, |s| s.mission_external_plan(step))? else {
                    continue;
                };
                for w in &work {
                    if !locked(session, |s| s.mission_effect_begin(step, w))? {
                        continue;
                    }
                    let r = SmtpMail.send(&w.mail);
                    locked(session, |s| s.mission_effect_done(step, w, &r))?;
                }
                locked(session, |s| s.mission_external_close(step))?;
            }
            _ => break,
        }
    }
    locked(session, |s| s.mission_get(id))
}

async fn run_mission(session: Shared, id: i64) -> CmdResult<Mission> {
    tauri::async_runtime::spawn_blocking(move || run_mission_sync(&session, id))
        .await
        .map_err(|e| err(e.to_string()))?
        .map_err(Into::into)
}

/// Empieza una misión de una plantilla («cobranza», «seguimiento», «reposicion») y la avanza
/// hasta donde pueda sin la persona. `shadow`: solo anota lo que haría.
#[tauri::command]
pub async fn mission_create(
    state: State<'_, AppState>,
    template: String,
    params: Option<Value>,
    shadow: Option<bool>,
) -> CmdResult<Mission> {
    let m = with(&state, |s| {
        let origin = if s.is_via_agent() {
            "claude"
        } else {
            "persona"
        };
        s.mission_create(
            &template,
            &params.unwrap_or_else(|| Value::Object(Default::default())),
            origin,
            shadow.unwrap_or(false),
        )
    })?;
    run_mission(state.session.clone(), m.id).await
}

#[tauri::command]
pub fn mission_get(state: State<'_, AppState>, id: i64) -> CmdResult<Mission> {
    with(&state, |s| s.mission_get(id))
}

#[tauri::command]
pub fn missions_list(
    state: State<'_, AppState>,
    only_active: Option<bool>,
) -> CmdResult<Vec<Mission>> {
    with(&state, |s| s.missions(only_active.unwrap_or(false), 100))
}

/// Sigue una misión que quedó a medias (aprobada, pausada y reanudada, o esperando el horario).
#[tauri::command]
pub async fn mission_run(state: State<'_, AppState>, id: i64) -> CmdResult<Mission> {
    run_mission(state.session.clone(), id).await
}

#[tauri::command]
pub fn mission_cancel(
    state: State<'_, AppState>,
    id: i64,
    note: Option<String>,
) -> CmdResult<Mission> {
    with(&state, |s| {
        s.mission_cancel(id, note.as_deref().unwrap_or(""))
    })
}

#[tauri::command]
pub fn mission_pause(state: State<'_, AppState>, id: i64, paused: bool) -> CmdResult<Mission> {
    with(&state, |s| s.mission_pause(id, paused))
}

#[tauri::command]
pub fn mission_effects(state: State<'_, AppState>, id: i64) -> CmdResult<Vec<Effect>> {
    with(&state, |s| s.mission_effects(id))
}

/// La persona dice si un envío del que no se sabe salió o no. Con eso la misión retoma.
#[tauri::command]
pub async fn mission_effect_resolve(
    state: State<'_, AppState>,
    effect_id: i64,
    happened: bool,
) -> CmdResult<Effect> {
    let e = with(&state, |s| s.effect_resolve(effect_id, happened))?;
    if let Some(mid) = e.mission_id {
        let _ = run_mission(state.session.clone(), mid).await;
    }
    Ok(e)
}

/* ───────────── Director: eventos y objetivos ───────────── */

/// Cada cuánto el Director lee las casillas buscando órdenes de compra (con el especialista de
/// pedidos encendido).
const MAIL_SCAN_MINUTES: u64 = 60;
static LAST_MAIL_SCAN: Mutex<Option<std::time::Instant>> = Mutex::new(None);

/// Lee las casillas del negocio (solo lectura, sin marcar nada) y anota las OC sin venta. La red se
/// usa sin tener tomada la sesión. `force`: aunque no haya pasado la hora (botón «Revisar ahora»).
fn scan_orders_mail(session: &Shared, force: bool) {
    let due = LAST_MAIL_SCAN
        .lock()
        .map(|g| force || g.is_none_or(|t| t.elapsed().as_secs() >= MAIL_SCAN_MINUTES * 60));
    if !due.unwrap_or(false) {
        return;
    }
    let accounts = locked(session, |s| {
        if s.current_user().is_none() || s.is_via_agent() || !s.orders_watch_on() {
            return Ok(Vec::new());
        }
        s.orders_mail_accounts()
    })
    .unwrap_or_default();
    if accounts.is_empty() {
        return;
    }
    if let Ok(mut g) = LAST_MAIL_SCAN.lock() {
        *g = Some(std::time::Instant::now());
    }
    for account in accounts {
        let ask = InboxAsk {
            days: Some(nucleo_app::orders_watch::MAIL_DAYS),
            limit: Some(nucleo_app::inbox_ops::MAX_MAILS),
            account: Some(account),
            ..Default::default()
        };
        let Ok(plan) = locked(session, |s| s.inbox_plan(&ask)) else {
            continue;
        };
        let Ok(raw) = ImapInbox.fetch(&plan) else {
            continue;
        };
        let _ = locked(session, |s| {
            let read = s.inbox_done(&plan, &raw)?;
            s.orders_from_inbox(&read)
        });
    }
}

/// Lo que hace una vuelta del Director, también cuando la pide la persona con «Revisar ahora».
fn tick_sync(session: &Shared) -> Result<TickReport, AppError> {
    tick_with(session, false)
}

fn tick_with(session: &Shared, force_mail: bool) -> Result<TickReport, AppError> {
    // Primero las OC que llegaron por correo: así la revisión del negocio ya las ve.
    scan_orders_mail(session, force_mail);
    let report = locked(session, |s| {
        if s.current_user().is_none() {
            return Ok(TickReport::default());
        }
        // Lo que quedó a medias hace rato (se cortó la luz en plena tarea) se recupera primero.
        let _ = s.missions_recover(false);
        s.director_tick()
    })?;
    // Las misiones en curso que no esperan a la persona siguen solas (aprobadas, en horario).
    let ids = locked(session, |s| {
        if s.current_user().is_none() || s.is_via_agent() || s.agents_paused()? {
            return Ok(Vec::new());
        }
        s.missions_runnable()
    })
    .unwrap_or_default();
    for id in ids {
        let _ = run_mission_sync(session, id);
    }
    Ok(report)
}

#[tauri::command]
pub async fn agents_tick(state: State<'_, AppState>) -> CmdResult<TickReport> {
    let session = state.session.clone();
    tauri::async_runtime::spawn_blocking(move || tick_with(&session, true))
        .await
        .map_err(|e| err(e.to_string()))?
        .map_err(Into::into)
}

#[tauri::command]
pub fn agents_events(
    state: State<'_, AppState>,
    only_new: Option<bool>,
) -> CmdResult<Vec<AgentEvent>> {
    with(&state, |s| s.agent_events(only_new.unwrap_or(true), 100))
}

/// La persona pone a trabajar un evento aunque su especialista esté apagado.
#[tauri::command]
pub async fn agents_event_take(state: State<'_, AppState>, id: i64) -> CmdResult<Mission> {
    let m = with(&state, |s| {
        let origin = if s.is_via_agent() {
            "claude"
        } else {
            "persona"
        };
        s.event_take(id, origin)
    })?;
    run_mission(state.session.clone(), m.id).await
}

#[tauri::command]
pub fn agents_event_dismiss(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    with(&state, |s| s.event_dismiss(id))
}

#[tauri::command]
pub fn goals_list(state: State<'_, AppState>, archived: Option<bool>) -> CmdResult<Vec<Goal>> {
    with(&state, |s| s.goals(archived.unwrap_or(false)))
}

#[tauri::command]
pub fn goal_save(state: State<'_, AppState>, goal: GoalInput) -> CmdResult<Goal> {
    with(&state, |s| s.goal_save(&goal))
}

#[tauri::command]
pub fn goal_archive(state: State<'_, AppState>, uid: String) -> CmdResult<()> {
    with(&state, |s| s.goal_archive(&uid))
}

/* ───────────── Memoria del negocio ───────────── */

#[tauri::command]
pub fn memory_list(
    state: State<'_, AppState>,
    status: Option<String>,
    topic: Option<String>,
) -> CmdResult<Vec<MemoryItem>> {
    with(&state, |s| {
        s.memory_list(
            status.as_deref().unwrap_or(""),
            topic.as_deref().unwrap_or(""),
        )
    })
}

#[tauri::command]
pub fn memory_search(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,
) -> CmdResult<Vec<MemoryItem>> {
    with(&state, |s| s.memory_search(&query, limit.unwrap_or(8)))
}

/// La persona anota y rige; el agente propone y queda esperando.
#[tauri::command]
pub fn memory_add(state: State<'_, AppState>, item: MemoryInput) -> CmdResult<MemoryItem> {
    with(&state, |s| s.memory_add(&item))
}

#[tauri::command]
pub fn memory_correct(
    state: State<'_, AppState>,
    uid: String,
    item: MemoryInput,
) -> CmdResult<MemoryItem> {
    with(&state, |s| s.memory_correct(&uid, &item))
}

#[tauri::command]
pub fn memory_resolve(
    state: State<'_, AppState>,
    uid: String,
    accept: bool,
) -> CmdResult<MemoryItem> {
    with(&state, |s| s.memory_resolve(&uid, accept))
}

#[tauri::command]
pub fn memory_retire(state: State<'_, AppState>, uid: String) -> CmdResult<()> {
    with(&state, |s| s.memory_retire(&uid))
}

/* ───────────── Plantilla del seguimiento comercial ───────────── */

#[tauri::command]
pub fn followup_template(state: State<'_, AppState>) -> CmdResult<MailTemplate> {
    with(&state, |s| s.followup_template())
}

#[tauri::command]
pub fn followup_template_save(
    state: State<'_, AppState>,
    template: MailTemplate,
) -> CmdResult<MailTemplate> {
    with(&state, |s| s.followup_template_save(&template))
}

/* ───────────── El Director, andando solo ───────────── */

/// Cada [`TICK_SECONDS`], mientras hay un negocio abierto con sesión iniciada, da una vuelta del
/// Director y avisa a la ventana si algo cambió (hay algo nuevo por aprobar, una misión avanzó).
pub fn start_director<R: tauri::Runtime>(session: Shared, app: tauri::AppHandle<R>) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(45));
        let mut last_pending = -1i64;
        loop {
            let report = tick_sync(&session).ok();
            let pending = locked(&session, |s| {
                if s.current_user().is_none() {
                    return Ok(-1);
                }
                s.approval_pending_count()
            })
            .unwrap_or(-1);
            let moved = report.is_some_and(|r| {
                !r.missions.is_empty() || !r.events.is_empty() || !r.goals_reached.is_empty()
            });
            if pending >= 0 && (moved || pending != last_pending) {
                let _ = app.emit_to("main", "nucleo://agentes", pending);
            }
            last_pending = pending;
            std::thread::sleep(std::time::Duration::from_secs(TICK_SECONDS));
        }
    });
}
