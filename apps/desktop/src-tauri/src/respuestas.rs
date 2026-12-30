//! Comandos de las respuestas automáticas (D-AG-26): qué se contesta solo, lo que espera a la persona y
//! el material para enseñarle a la IA.
use crate::commands::{AppState, CommandError};
use nucleo_app::auto_reply_ops::{AutoReply, AutoReplyBoard, AutoReplyDue, AutoReplySettings};
use nucleo_app::{AppError, CompanySession};
use tauri::State;

type CmdResult<T> = Result<T, CommandError>;

fn with<T>(
    state: &State<'_, AppState>,
    f: impl FnOnce(&mut CompanySession) -> Result<T, AppError>,
) -> CmdResult<T> {
    let bad = |m: &str| CommandError::from(AppError::Validation(m.into()));
    let mut g = state.session.lock().map_err(|_| bad("sesión bloqueada"))?;
    let s = g.as_mut().ok_or_else(|| bad("no hay un negocio abierto"))?;
    Ok(f(s)?)
}

#[tauri::command]
pub fn auto_reply_board(
    state: State<'_, AppState>,
    view: String,
    limit: i64,
) -> CmdResult<AutoReplyBoard> {
    with(&state, |s| s.auto_reply_board(&view, limit))
}

/// Qué se contesta solo: lo decide la persona.
#[tauri::command]
pub fn auto_reply_settings_save(
    state: State<'_, AppState>,
    settings: AutoReplySettings,
) -> CmdResult<AutoReplySettings> {
    with(&state, |s| s.auto_reply_settings_save(&settings))
}

#[tauri::command]
pub fn auto_reply_settings(state: State<'_, AppState>) -> CmdResult<AutoReplySettings> {
    with(&state, |s| s.auto_reply_settings())
}

#[tauri::command]
pub fn auto_reply_due(state: State<'_, AppState>) -> CmdResult<AutoReplyDue> {
    with(&state, |s| s.auto_reply_due())
}

#[tauri::command]
pub fn auto_reply_known(
    state: State<'_, AppState>,
    channel: String,
    refs: Vec<String>,
) -> CmdResult<Vec<String>> {
    with(&state, |s| s.auto_reply_known(&channel, &refs))
}

#[tauri::command]
pub fn auto_reply_open(
    state: State<'_, AppState>,
    message: AutoReply,
) -> CmdResult<Option<AutoReply>> {
    with(&state, |s| s.auto_reply_open(&message))
}

#[tauri::command]
pub fn auto_reply_save(state: State<'_, AppState>, message: AutoReply) -> CmdResult<AutoReply> {
    with(&state, |s| s.auto_reply_save(&message))
}

/// El permiso para que salga: topes, horario y temas los revisa el programa.
#[tauri::command]
pub fn auto_reply_send(state: State<'_, AppState>, uid: String) -> CmdResult<AutoReply> {
    with(&state, |s| s.auto_reply_send(&uid))
}

#[tauri::command]
pub fn auto_reply_resolve(
    state: State<'_, AppState>,
    uid: String,
    sent: bool,
    text: String,
) -> CmdResult<AutoReply> {
    with(&state, |s| s.auto_reply_resolve(&uid, sent, &text))
}

#[tauri::command]
pub fn auto_reply_judge(
    state: State<'_, AppState>,
    uid: String,
    good: bool,
    fixed: String,
) -> CmdResult<AutoReply> {
    with(&state, |s| s.auto_reply_judge(&uid, good, &fixed))
}

/// Escribe el material de entrenamiento en la carpeta que eligió la persona: (entrenar, examinar).
#[tauri::command]
pub fn training_export(state: State<'_, AppState>, dir: String) -> CmdResult<(usize, usize)> {
    with(&state, |s| s.training_export(std::path::Path::new(&dir)))
}
