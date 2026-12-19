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

/// Aprobación de la persona para algo que **sale del negocio** y pide el agente: un correo, un
/// mensaje de WhatsApp o una tanda de cobranza. Solo aparece si la política del negocio dice que
/// se pregunta (Agentes → «Cuándo pide permiso»). El aviso muestra lo que arma el backend desde
/// los mismos datos que van a salir; la aprobación vale para eso mismo, una vez y por pocos minutos.
///
/// `payload`: el borrador del correo, el del mensaje o `{ "customer_uids": [...] }` para la
/// cobranza. `scheduled`: el correo se va a programar (no aplica el horario de envío inmediato).
#[tauri::command]
pub async fn approval_out<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    kind: String,
    payload: serde_json::Value,
    scheduled: Option<bool>,
) -> CmdResult<String> {
    use nucleo_app::agent_policy::{mail_out_hash, wsp_out_hash};
    if !scheduled.unwrap_or(false) {
        // Fuera del horario de envío no se le pregunta nada a la persona: no va a salir.
        with(&state, |s| s.agent_hours_guard(&kind))?;
    }
    if !with(&state, |s| s.out_asks(&kind))? {
        return Ok("no_hace_falta".into());
    }
    let bad = |e: serde_json::Error| err(format!("datos de la aprobación inválidos: {e}"));
    // Primero se revisa que de verdad pueda salir: no se le pregunta a la persona por algo que
    // igual va a fallar.
    let (ask, hash) = match kind.as_str() {
        "correo" => {
            let d: nucleo_app::mail_ops::MailDraft =
                serde_json::from_value(payload).map_err(bad)?;
            let hash = mail_out_hash(&d);
            if !with(&state, |s| s.out_needs_approval("correo", &hash))? {
                return Ok("no_hace_falta".into());
            }
            with(&state, |s| {
                s.mail_check(&d)?;
                s.out_describe_mail(&d)
            })?
        }
        "whatsapp" => {
            let d: nucleo_app::wsp_ops::WspDraft = serde_json::from_value(payload).map_err(bad)?;
            let hash = wsp_out_hash(&d);
            if !with(&state, |s| s.out_needs_approval("whatsapp", &hash))? {
                return Ok("no_hace_falta".into());
            }
            with(&state, |s| {
                s.wsp_check(&d)?;
                s.out_describe_wsp(&d)
            })?
        }
        "cobranza" => {
            let uids: Option<Vec<String>> = payload
                .get("customer_uids")
                .cloned()
                .map(serde_json::from_value)
                .transpose()
                .map_err(bad)?;
            let (ask, hash) = with(&state, |s| s.out_describe_collect(uids.as_deref()))?;
            if !with(&state, |s| s.out_needs_approval("cobranza", &hash))? {
                return Ok("no_hace_falta".into());
            }
            (ask, hash)
        }
        _ => return Err(err("tipo de aprobación desconocido")),
    };
    let dialog = app
        .dialog()
        .message(format!("{}\n\n¿Lo apruebas?", ask.text))
        .title(ask.title.clone())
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
            "La persona no aprobó este envío. No lo reintentes ni busques otro camino: pregúntale qué prefiere",
        ));
    }
    with(&state, |s| s.approval_grant(&kind, &ask.subject, &hash))?;
    Ok("aprobado".into())
}

/// Interruptor de emergencia: anula las aprobaciones pendientes. Solo la persona.
#[tauri::command]
pub fn approvals_revoke_all(state: State<'_, AppState>) -> CmdResult<i64> {
    with(&state, |s| s.approvals_revoke_all())
}
