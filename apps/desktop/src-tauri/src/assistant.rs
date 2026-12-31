//! Comandos del asistente de NÚCLEO (la IA dentro del programa). La llave la pega la persona en
//! Configuración → Asistente y no sale de aquí: la interfaz arma la conversación y este módulo la
//! envía al proveedor del modelo (Anthropic, DeepSeek o Kimi) sin tener tomada la sesión, anota el gasto y devuelve la respuesta.

use crate::commands::{AppState, CommandError};
use nucleo_app::agentic::AgentCall;
use nucleo_app::assistant_ops::{
    self, AssistantBrief, AssistantCall, AssistantReply, AssistantRequest, AssistantSetup,
    AssistantStatus, AssistantUsage, Persona, UreqAssistant,
};
use nucleo_app::delegation::{Delegation, DelegationView};
use nucleo_app::ia_box::{IaDecision, IaOrigin, IaOutcome, IaRun, IaSummary, Proposal};
use nucleo_app::ia_ops::{self, IaAsk, IaSetup, IaStatus, UreqIa};
use nucleo_app::notes_ops::{BusinessNotes, NoteWritten, PendingNote};
use nucleo_app::recall_ops::{Chat, ChatHead, Pass, PassSave, PassStep, Procedure, TurnInput};
use nucleo_app::{AppError, CompanySession};
use serde_json::{Value, json};
use tauri::State;

type CmdResult<T> = Result<T, CommandError>;

fn err(msg: impl Into<String>) -> CommandError {
    AppError::Validation(msg.into()).into()
}

fn with<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut CompanySession) -> Result<T, AppError>,
) -> CmdResult<T> {
    let mut g = state.session.lock().map_err(|_| err("sesión bloqueada"))?;
    let s = g.as_mut().ok_or_else(|| err("no hay un negocio abierto"))?;
    Ok(f(s)?)
}

/// Llama al proveedor del modelo en otro hilo (una respuesta larga puede tardar más de un minuto).
async fn call(c: AssistantCall) -> CmdResult<(AssistantCall, Value)> {
    tauri::async_runtime::spawn_blocking(move || {
        let r = assistant_ops::send(&UreqAssistant::default(), &c);
        r.map(|v| (c, v))
    })
    .await
    .map_err(|e| err(e.to_string()))?
    .map_err(err)
}

/// Llama al modelo; si la llamada falla, suelta la reserva de presupuesto que se había tomado
/// (no costó nada) antes de devolver el error.
async fn call_or_release(state: &State<'_, AppState>, planned: AssistantCall) -> CmdResult<Value> {
    match call(planned.clone()).await {
        Ok((_, resp)) => Ok(resp),
        Err(e) => {
            let _ = with(state, |s| s.assistant_release(&planned));
            Err(e)
        }
    }
}

#[tauri::command]
pub fn assistant_status(state: State<'_, AppState>) -> CmdResult<AssistantStatus> {
    with(&state, |s| s.assistant_status())
}

#[tauri::command]
pub fn assistant_save(
    state: State<'_, AppState>,
    setup: AssistantSetup,
) -> CmdResult<AssistantStatus> {
    with(&state, |s| s.assistant_save(&setup))
}

#[tauri::command]
pub fn assistant_save_persona(
    state: State<'_, AppState>,
    persona: Persona,
) -> CmdResult<AssistantStatus> {
    with(&state, |s| s.assistant_save_persona(&persona))
}

/// Lo que el asistente sabe del negocio (D-ASIST-08): la persona lo escribe y aprueba; un agente
/// solo propone. Las reglas viven en `nucleo_app::notes_ops`.
#[tauri::command]
pub fn assistant_notes(state: State<'_, AppState>) -> CmdResult<BusinessNotes> {
    with(&state, |s| s.business_notes())
}

#[tauri::command]
pub fn assistant_notes_save(state: State<'_, AppState>, text: String) -> CmdResult<BusinessNotes> {
    with(&state, |s| s.business_notes_save(&text))
}

#[tauri::command]
pub fn assistant_note_propose(state: State<'_, AppState>, text: String) -> CmdResult<PendingNote> {
    with(&state, |s| s.business_note_propose(&text))
}

/// El asistente anota en su memoria: directo si la persona lo pidió (lo decide la interfaz), o
/// como propuesta si no.
#[tauri::command]
pub fn assistant_note_write(
    state: State<'_, AppState>,
    text: String,
    section: String,
    direct: bool,
) -> CmdResult<NoteWritten> {
    with(&state, |s| s.business_note_write(&text, &section, direct))
}

#[tauri::command]
pub fn assistant_note_forget(
    state: State<'_, AppState>,
    text: String,
    section: Option<String>,
) -> CmdResult<String> {
    with(&state, |s| {
        s.business_note_forget(&text, section.as_deref().unwrap_or(""))
    })
}

#[tauri::command]
pub fn assistant_note_resolve(
    state: State<'_, AppState>,
    id: u32,
    accept: bool,
) -> CmdResult<BusinessNotes> {
    with(&state, |s| s.business_note_resolve(id, accept))
}

/* Lo que recuerda de un día para otro (D-ASIST-11 a D-ASIST-13): conversaciones de cada persona,
procedimientos del negocio y pasadas. Las reglas viven en `nucleo_app::recall_ops`. */

#[tauri::command]
pub fn assistant_chat_save(state: State<'_, AppState>, turn: TurnInput) -> CmdResult<String> {
    with(&state, |s| s.assistant_chat_save(&turn))
}

#[tauri::command]
pub fn assistant_chats(
    state: State<'_, AppState>,
    query: String,
    limit: i64,
) -> CmdResult<Vec<ChatHead>> {
    with(&state, |s| s.assistant_chats(&query, limit))
}

#[tauri::command]
pub fn assistant_chat(state: State<'_, AppState>, uid: String) -> CmdResult<Chat> {
    with(&state, |s| s.assistant_chat(&uid))
}

#[tauri::command]
pub fn assistant_chat_delete(state: State<'_, AppState>, uid: String) -> CmdResult<()> {
    with(&state, |s| s.assistant_chat_delete(&uid))
}

/// Lo último que se hizo, para acompañar una conversación nueva (sin llamar al modelo).
#[tauri::command]
pub fn assistant_recall(state: State<'_, AppState>, current: String) -> CmdResult<String> {
    with(&state, |s| s.assistant_recall(&current))
}

/// Busca en lo conversado antes (herramienta `conversaciones` del asistente).
#[tauri::command]
pub fn assistant_history(
    state: State<'_, AppState>,
    query: String,
    day: String,
    id: i64,
) -> CmdResult<String> {
    with(&state, |s| s.assistant_history(&query, &day, id))
}

#[tauri::command]
pub fn assistant_procedures(state: State<'_, AppState>) -> CmdResult<Vec<Procedure>> {
    with(&state, |s| s.assistant_procedures())
}

#[tauri::command]
pub fn assistant_procedure_save(
    state: State<'_, AppState>,
    name: String,
    title: String,
    text: String,
) -> CmdResult<Procedure> {
    with(&state, |s| s.assistant_procedure_save(&name, &title, &text))
}

#[tauri::command]
pub fn assistant_procedure_delete(state: State<'_, AppState>, name: String) -> CmdResult<()> {
    with(&state, |s| s.assistant_procedure_delete(&name))
}

#[tauri::command]
pub fn assistant_pass_start(
    state: State<'_, AppState>,
    extra: String,
    steps: Vec<PassStep>,
    agent: Option<String>,
) -> CmdResult<Pass> {
    with(&state, |s| {
        s.assistant_pass_start(&extra, &steps, agent.as_deref().unwrap_or(""))
    })
}

#[tauri::command]
pub fn assistant_pass_save(
    state: State<'_, AppState>,
    uid: String,
    pass: PassSave,
) -> CmdResult<Pass> {
    with(&state, |s| s.assistant_pass_save(&uid, &pass))
}

#[tauri::command]
pub fn assistant_passes(state: State<'_, AppState>, limit: i64) -> CmdResult<Vec<Pass>> {
    with(&state, |s| s.assistant_passes(limit))
}

#[tauri::command]
pub fn assistant_disconnect(state: State<'_, AppState>) -> CmdResult<AssistantStatus> {
    with(&state, |s| s.assistant_disconnect())
}

/// Una vuelta de conversación: la interfaz manda mensajes y herramientas; vuelve la respuesta del
/// modelo con su costo ya anotado.
#[tauri::command]
pub async fn assistant_message(
    state: State<'_, AppState>,
    request: AssistantRequest,
) -> CmdResult<AssistantReply> {
    let planned = with(&state, |s| s.assistant_plan(&request))?;
    let resp = call_or_release(&state, planned.clone()).await?;
    with(&state, |s| s.assistant_record(&planned, &resp))
}

/// Prueba la llave y los dos modelos con una llamada mínima a cada uno.
#[tauri::command]
pub async fn assistant_test(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    let mut out = Vec::new();
    for role in ["rapido", "criterio"] {
        let req = AssistantRequest {
            task: "Prueba de conexión".into(),
            run_id: format!("prueba-{role}"),
            role: role.into(),
            system: String::new(),
            messages: json!([{ "role": "user", "content": "Responde solo: listo" }]),
            tools: Value::Null,
            max_tokens: 256,
            ..Default::default()
        };
        let planned = with(&state, |s| s.assistant_plan(&req))?;
        let resp = call_or_release(&state, planned.clone()).await?;
        let r = with(&state, |s| s.assistant_record(&planned, &resp))?;
        out.push(format!("{} respondió", r.model));
    }
    Ok(out)
}

#[tauri::command]
pub fn assistant_usage(state: State<'_, AppState>, month: String) -> CmdResult<AssistantUsage> {
    with(&state, |s| s.assistant_usage(&month))
}

/// Lo gastado y lo reservado este mes, en total y por especialista.
#[tauri::command]
pub fn assistant_budget(state: State<'_, AppState>) -> CmdResult<nucleo_app::budget::BudgetView> {
    with(&state, |s| s.budget_view())
}

#[tauri::command]
pub fn assistant_facts(state: State<'_, AppState>) -> CmdResult<String> {
    with(&state, |s| s.assistant_facts())
}

#[tauri::command]
pub fn assistant_brief_today(state: State<'_, AppState>) -> CmdResult<Option<AssistantBrief>> {
    with(&state, |s| s.assistant_brief_today())
}

/// Escribe el resumen del día (una llamada al modelo de criterio) y lo guarda.
#[tauri::command]
pub async fn assistant_brief(state: State<'_, AppState>) -> CmdResult<AssistantBrief> {
    let planned = with(&state, |s| s.assistant_brief_plan())?;
    let resp = call_or_release(&state, planned.clone()).await?;
    with(&state, |s| s.assistant_brief_finish(&planned, &resp))
}

/// El asistente de NÚCLEO pide permiso para ejecutar una herramienta: pasa por la misma compuerta
/// del backend que las llamadas de Claude (nivel de acceso y registro de herramientas) y queda
/// anotada. Desde aquí y hasta [`agent_call_end`], lo que se ejecute rige como hecho por la IA: lo
/// reservado a la persona se rechaza y la auditoría lo anota como tal.
#[tauri::command]
pub fn agent_call_begin<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    agent: State<'_, std::sync::Arc<crate::agent::AgentState>>,
    tool: String,
    args: Value,
) -> CmdResult<Option<i64>> {
    crate::agent::begin_call(&app, "asistente", &tool, &args, &agent.config()).map_err(err)
}

/// Cierra la llamada del asistente: anota cómo terminó y la sesión vuelve a la persona.
#[tauri::command]
pub fn agent_call_end(
    state: State<'_, AppState>,
    id: Option<i64>,
    ok: bool,
    detail: Option<String>,
) -> CmdResult<()> {
    let Some(id) = id else { return Ok(()) };
    with(&state, |s| {
        s.agent_call_end(id, ok, detail.as_deref().unwrap_or(""))
    })
}

/// Lo que el negocio le presta al agente: permisos, topes por operación y vencimiento.
#[tauri::command]
pub fn agent_delegation(state: State<'_, AppState>) -> CmdResult<DelegationView> {
    with(&state, |s| s.agent_delegation())
}

/// Cambia la delegación. Solo una persona con permiso de gestionar usuarios; el agente no.
#[tauri::command]
pub fn agent_delegation_set(
    state: State<'_, AppState>,
    delegation: Delegation,
) -> CmdResult<DelegationView> {
    with(&state, |s| s.set_agent_delegation(&delegation))
}

/// Las últimas llamadas del agente (Claude y el asistente), para la pantalla de actividad.
#[tauri::command]
pub fn agent_calls(state: State<'_, AppState>, limit: Option<u32>) -> CmdResult<Vec<AgentCall>> {
    with(&state, |s| s.agent_calls(limit.unwrap_or(100)))
}

/* ─────────────────────────────── IA de NÚCLEO ─────────────────────────────── */

#[tauri::command]
pub fn ia_status(state: State<'_, AppState>) -> CmdResult<IaStatus> {
    with(&state, |s| s.ia_status())
}

/// Modo, dirección y llave de la IA propia. Solo la persona; la llave no vuelve a la interfaz.
#[tauri::command]
pub fn ia_save(state: State<'_, AppState>, setup: IaSetup) -> CmdResult<IaStatus> {
    with(&state, |s| s.ia_save(&setup))
}

#[tauri::command]
pub fn ia_disconnect(state: State<'_, AppState>) -> CmdResult<IaStatus> {
    with(&state, |s| s.ia_disconnect())
}

/// Prueba la conexión con datos inventados: salud del servidor y una clasificación de ejemplo.
/// La red va en otro hilo, sin tener tomada la sesión.
#[tauri::command]
pub async fn ia_test(state: State<'_, AppState>) -> CmdResult<IaStatus> {
    let calls = with(&state, |s| s.ia_probe_plan())?;
    let check =
        tauri::async_runtime::spawn_blocking(move || ia_ops::probe(&UreqIa::default(), &calls))
            .await
            .map_err(|e| err(e.to_string()))?;
    with(&state, |s| s.ia_checked(&check))
}

/// Un pedido a la IA: se prepara con la sesión, viaja en otro hilo y la respuesta, ya validada,
/// queda como propuesta en la bandeja. Con la IA apagada responde `off` y no hace nada.
#[tauri::command]
pub async fn ia_ask(
    state: State<'_, AppState>,
    ask: IaAsk,
    origin: IaOrigin,
    ficha: bool,
) -> CmdResult<IaOutcome> {
    let Some(call) = with(&state, |s| s.ia_prepare(&ask, ficha))? else {
        return Ok(IaOutcome {
            off: true,
            ..Default::default()
        });
    };
    let (call, result) = tauri::async_runtime::spawn_blocking(move || {
        let r = ia_ops::run(&UreqIa::default(), &call);
        (call, r)
    })
    .await
    .map_err(|e| err(e.to_string()))?;
    with(&state, |s| s.ia_record(&call, &result, &origin))
}

/// Lo mismo, para usar la respuesta al momento (respuestas automáticas): no deja propuesta.
#[tauri::command]
pub async fn ia_run(state: State<'_, AppState>, ask: IaAsk) -> CmdResult<IaRun> {
    let Some(call) = with(&state, |s| s.ia_prepare(&ask, true))? else {
        return Ok(IaRun {
            off: true,
            ..Default::default()
        });
    };
    let (call, result) = tauri::async_runtime::spawn_blocking(move || {
        let r = ia_ops::run(&UreqIa::default(), &call);
        (call, r)
    })
    .await
    .map_err(|e| err(e.to_string()))?;
    with(&state, |s| s.ia_ran(&call, result))
}

#[tauri::command]
pub fn ia_proposals(
    state: State<'_, AppState>,
    status: String,
    limit: i64,
) -> CmdResult<Vec<Proposal>> {
    with(&state, |s| s.ia_proposals(&status, limit))
}

/// Aprobar, corregir o rechazar una propuesta: solo la persona.
#[tauri::command]
pub fn ia_resolve(
    state: State<'_, AppState>,
    uid: String,
    decision: IaDecision,
) -> CmdResult<Proposal> {
    with(&state, |s| s.ia_resolve(&uid, &decision))
}

#[tauri::command]
pub fn ia_summary(state: State<'_, AppState>, days: i64) -> CmdResult<IaSummary> {
    with(&state, |s| s.ia_summary(days))
}

#[tauri::command]
pub fn ia_ficha(state: State<'_, AppState>) -> CmdResult<Value> {
    with(&state, |s| s.ia_ficha())
}

/// Guarda las propuestas resueltas (JSONL) en el archivo que eligió la persona.
#[tauri::command]
pub fn ia_export_file(state: State<'_, AppState>, path: String) -> CmdResult<i64> {
    with(&state, |s| s.ia_export_file(std::path::Path::new(&path)))
}
