//! Aprobaciones de la persona para lo irreversible que pide el agente.
//!
//! Enviar documentos o libros al SII no se deshace. Cuando lo pide el agente (Claude o el asistente,
//! con una herramienta o con un clic en la pantalla), NÚCLEO muestra un **aviso propio del sistema**
//! con el detalle que arma el backend desde la base, no desde lo que dice el agente. Solo si la
//! persona aprueba se anota la aprobación, ligada a esos mismos datos, de un solo uso y por pocos
//! minutos. El aviso no es parte de la ventana: las herramientas de pantalla del agente no lo
//! pueden pulsar, y ningún comando de la interfaz anota una aprobación por sí solo.
//!
//! Cuando lo hace la persona (sin el agente actuando), no aparece nada: su propio clic es la
//! aprobación, igual que antes.

use crate::commands::{AppState, CommandError};
use nucleo_app::agentic::approval_hash_ids;
use nucleo_app::{AppError, CompanySession};
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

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

/// Pide la aprobación de la persona si hace falta. Devuelve «no_hace_falta» (lo pide la persona o
/// ya está aprobado) o «aprobado»; si la persona dice que no, falla con ese motivo.
#[tauri::command]
pub async fn approval_request<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    kind: String,
    ids: Vec<i64>,
) -> CmdResult<String> {
    let hash = approval_hash_ids(&kind, &ids);
    if !with(&state, |s| s.approval_needed(&kind, &hash))? {
        return Ok("no_hace_falta".into());
    }
    let ask = with(&state, |s| s.approval_describe(&kind, &ids))?;
    let (title, text, subject) = (ask.title, ask.text, ask.subject);
    let dialog = app
        .dialog()
        .message(format!("{text}\n\n¿Lo apruebas?"))
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Aprobar y enviar".into(),
            "No aprobar".into(),
        ));
    let approved = tauri::async_runtime::spawn_blocking(move || dialog.blocking_show())
        .await
        .map_err(|e| err(e.to_string()))?;
    if !approved {
        return Err(err(
            "La persona no aprobó el envío al SII. No lo reintentes ni busques otro camino: pregúntale qué prefiere",
        ));
    }
    with(&state, |s| s.approval_grant(&kind, &subject, &hash))?;
    Ok("aprobado".into())
}

/// Interruptor de emergencia: anula las aprobaciones pendientes. Solo la persona.
#[tauri::command]
pub fn approvals_revoke_all(state: State<'_, AppState>) -> CmdResult<i64> {
    with(&state, |s| s.approvals_revoke_all())
}
