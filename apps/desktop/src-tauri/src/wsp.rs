//! Comandos de WhatsApp. Los chats se leen y los mensajes se escriben en WhatsApp Web dentro del
//! Navegador de NÚCLEO (`browser.rs`); aquí quedan el permiso de envío, los números excluidos, la
//! revisión de cada mensaje antes de escribirlo y su registro en la auditoría.

use crate::commands::{AppState, CommandError};
use nucleo_app::wsp_ops::{WspDraft, WspPlan, WspSetup, WspStatus};
use nucleo_app::{AppError, CompanySession};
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

#[tauri::command]
pub fn wsp_status(state: State<'_, AppState>) -> CmdResult<WspStatus> {
    with(&state, |s| s.wsp_status())
}

#[tauri::command]
pub fn wsp_save(state: State<'_, AppState>, setup: WspSetup) -> CmdResult<WspStatus> {
    with(&state, |s| s.wsp_save(&setup))
}

/// Revisa el mensaje ya aprobado por la persona y lo deja listo para escribirse en WhatsApp Web.
#[tauri::command]
pub fn wsp_plan(state: State<'_, AppState>, draft: WspDraft) -> CmdResult<WspPlan> {
    with(&state, |s| {
        // Lo que envía el agente respeta el horario del negocio (lo de la persona, no).
        s.agent_hours_guard("whatsapp")?;
        s.wsp_plan(&draft)
    })
}

/// Deja en la auditoría lo que salió por WhatsApp Web, o que no se pudo enviar.
#[tauri::command]
pub fn wsp_record(
    state: State<'_, AppState>,
    plan: WspPlan,
    sent: bool,
    detail: Option<String>,
) -> CmdResult<()> {
    with(&state, |s| {
        s.wsp_record(&plan, sent, detail.as_deref().unwrap_or(""))
    })
}
