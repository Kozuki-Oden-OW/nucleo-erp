//! Comandos del equipo de NÚCLEO: respuestas de las que aprende, oportunidades y posibles clientes,
//! recados entre personas, turnos y el cuadre explicado del banco.
use crate::commands::{AppState, CommandError};
use nucleo_app::bank_ops::BankSquare;
use nucleo_app::growth_ops::{GrowthSettings, Opportunity, Prospect, ProspectBoard, ProspectSaved};
use nucleo_app::shift_ops::{ShiftDue, ShiftSettings};
use nucleo_app::style_ops::ReplyExample;
use nucleo_app::team_ops::{TeamBoard, TeamNote};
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

/* ───────────── Cómo responde el negocio ───────────── */

#[tauri::command]
pub fn reply_examples_add(
    state: State<'_, AppState>,
    examples: Vec<ReplyExample>,
) -> CmdResult<usize> {
    with(&state, |s| s.reply_examples_add(&examples))
}

#[tauri::command]
pub fn reply_examples_find(
    state: State<'_, AppState>,
    text: String,
    contact: String,
    channel: String,
    limit: i64,
) -> CmdResult<Vec<ReplyExample>> {
    with(&state, |s| {
        s.reply_examples_find(&text, &contact, &channel, limit)
    })
}

#[tauri::command]
pub fn reply_examples_list(state: State<'_, AppState>, limit: i64) -> CmdResult<Vec<ReplyExample>> {
    with(&state, |s| s.reply_examples_list(limit))
}

/// Cuántas guarda de cada canal: correo y WhatsApp.
#[tauri::command]
pub fn reply_examples_count(state: State<'_, AppState>) -> CmdResult<(i64, i64)> {
    with(&state, |s| s.reply_examples_count())
}

#[tauri::command]
pub fn reply_examples_clear(state: State<'_, AppState>) -> CmdResult<usize> {
    with(&state, |s| s.reply_examples_clear())
}

/* ───────────── Crecer ───────────── */

#[tauri::command]
pub fn growth_settings(state: State<'_, AppState>) -> CmdResult<GrowthSettings> {
    with(&state, |s| s.growth_settings())
}

#[tauri::command]
pub fn growth_settings_save(
    state: State<'_, AppState>,
    settings: GrowthSettings,
) -> CmdResult<GrowthSettings> {
    with(&state, |s| s.growth_settings_save(&settings))
}

#[tauri::command]
pub fn opportunities(state: State<'_, AppState>, all: bool) -> CmdResult<Vec<Opportunity>> {
    with(&state, |s| s.opportunities(all))
}

#[tauri::command]
pub fn prospects(
    state: State<'_, AppState>,
    status: String,
    query: String,
    limit: i64,
) -> CmdResult<ProspectBoard> {
    with(&state, |s| s.prospects(&status, &query, limit))
}

#[tauri::command]
pub fn prospect_save(state: State<'_, AppState>, prospect: Prospect) -> CmdResult<ProspectSaved> {
    with(&state, |s| s.prospect_save(&prospect))
}

#[tauri::command]
pub fn prospect_move(
    state: State<'_, AppState>,
    uid: String,
    status: String,
    note: String,
    next_on: Option<String>,
) -> CmdResult<Prospect> {
    with(&state, |s| {
        s.prospect_move(&uid, &status, &note, next_on.as_deref())
    })
}

/* ───────────── Recados ───────────── */

#[tauri::command]
pub fn team_board(state: State<'_, AppState>, only_open: bool, limit: i64) -> CmdResult<TeamBoard> {
    with(&state, |s| s.team_board(only_open, limit))
}

#[tauri::command]
pub fn team_note_send(
    state: State<'_, AppState>,
    to: String,
    text: String,
    about: String,
) -> CmdResult<TeamNote> {
    with(&state, |s| s.team_note_send(&to, &text, &about))
}

#[tauri::command]
pub fn team_notes_read(state: State<'_, AppState>, uids: Vec<String>) -> CmdResult<()> {
    with(&state, |s| s.team_notes_read(&uids))
}

#[tauri::command]
pub fn team_note_done(state: State<'_, AppState>, uid: String, done: bool) -> CmdResult<()> {
    with(&state, |s| s.team_note_done(&uid, done))
}

/* ───────────── Turnos ───────────── */

#[tauri::command]
pub fn shift_settings(state: State<'_, AppState>) -> CmdResult<ShiftSettings> {
    with(&state, |s| s.shift_settings())
}

#[tauri::command]
pub fn shift_settings_save(
    state: State<'_, AppState>,
    settings: ShiftSettings,
) -> CmdResult<ShiftSettings> {
    with(&state, |s| s.shift_settings_save(&settings))
}

/// A quién le toca trabajar ahora. Solo en el computador central.
#[tauri::command]
pub fn shift_due(state: State<'_, AppState>) -> CmdResult<Option<ShiftDue>> {
    with(&state, |s| s.shift_due())
}

/* ───────────── Banco ───────────── */

#[tauri::command]
pub fn bank_square(
    state: State<'_, AppState>,
    account_uid: String,
) -> CmdResult<Option<BankSquare>> {
    with(&state, |s| s.bank_square(&account_uid))
}
