//! Comandos del correo de la empresa (SMTP). La clave la escribe la persona en NÚCLEO; el envío ocurre
//! sin tener tomada la sesión (preparar → enviar → registrar).

use crate::commands::{AppState, CommandError};
use nucleo_app::inbox_ops::{ImapInbox, InboxAsk, InboxFetch, InboxTransport, RawFetch};
use nucleo_app::library_ops::LibraryItem;
use nucleo_app::mail_ops::{
    self, MailDraft, MailLogRow, MailPreset, MailSetup, MailStatus, MailTemplates, MailTransport,
    SmtpMail,
};
use nucleo_app::mail_schedule::ScheduledMail;
use nucleo_app::{AppError, CompanySession};
use std::sync::{Arc, Mutex};
use tauri::{Emitter, State};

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
pub fn mail_status(state: State<'_, AppState>) -> CmdResult<MailStatus> {
    with(&state, |s| s.mail_status())
}

#[tauri::command]
pub fn mail_presets() -> Vec<MailPreset> {
    mail_ops::presets()
}

#[tauri::command]
pub fn mail_save(state: State<'_, AppState>, setup: MailSetup) -> CmdResult<MailStatus> {
    with(&state, |s| s.mail_save(&setup))
}

#[tauri::command]
pub fn mail_disconnect(state: State<'_, AppState>) -> CmdResult<MailStatus> {
    with(&state, |s| s.mail_disconnect())
}

#[tauri::command]
pub fn mail_templates(state: State<'_, AppState>) -> CmdResult<MailTemplates> {
    with(&state, |s| s.mail_templates())
}

#[tauri::command]
pub fn mail_save_templates(
    state: State<'_, AppState>,
    templates: MailTemplates,
) -> CmdResult<MailTemplates> {
    with(&state, |s| s.mail_save_templates(&templates))
}

/// Borrador: `kind` = "envio" (ref = uid del envío), "cobro" o "promocion" (ref = uid del cliente).
#[tauri::command]
pub fn mail_draft(
    state: State<'_, AppState>,
    kind: String,
    reference: String,
) -> CmdResult<MailDraft> {
    with(&state, |s| match kind.as_str() {
        "envio" => s.mail_draft_shipment(&reference),
        "cobro" => s.mail_draft_collection(&reference),
        "promocion" => s.mail_draft_promotion(&reference),
        _ => Err(AppError::Validation("tipo de correo no válido".into())),
    })
}

async fn deliver(
    state: &State<'_, AppState>,
    mail: mail_ops::OutgoingMail,
) -> CmdResult<MailLogRow> {
    let (mail, result) = tauri::async_runtime::spawn_blocking(move || {
        let r = SmtpMail.send(&mail);
        (mail, r)
    })
    .await
    .map_err(|e| err(e.to_string()))?;
    let row = with(state, |s| s.mail_record(&mail, &result))?;
    result.map_err(err)?;
    Ok(row)
}

/// Envía el correo ya revisado por la persona.
#[tauri::command]
pub async fn mail_send(state: State<'_, AppState>, draft: MailDraft) -> CmdResult<MailLogRow> {
    // Lo que envía el agente respeta el horario del negocio (lo de la persona, no).
    with(&state, |s| s.agent_hours_guard("correo"))?;
    let mail = with(&state, |s| s.mail_plan(&draft))?;
    deliver(&state, mail).await
}

#[tauri::command]
pub async fn mail_test(state: State<'_, AppState>, to: Option<String>) -> CmdResult<MailLogRow> {
    let mail = with(&state, |s| s.mail_test_plan(to.as_deref()))?;
    deliver(&state, mail).await
}

#[tauri::command]
pub fn mail_log(
    state: State<'_, AppState>,
    customer_uid: Option<String>,
    limit: Option<i64>,
) -> CmdResult<Vec<MailLogRow>> {
    with(&state, |s| s.mail_log(customer_uid.as_deref(), limit))
}

/* ───────────── Bandeja de entrada (solo lectura) ───────────── */

async fn fetch_inbox(
    state: &State<'_, AppState>,
    ask: InboxAsk,
) -> CmdResult<(nucleo_app::inbox_ops::InboxPlan, RawFetch)> {
    let plan = with(state, |s| s.inbox_plan(&ask))?;
    tauri::async_runtime::spawn_blocking(move || {
        let r = ImapInbox.fetch(&plan);
        r.map(|raw| (plan, raw))
    })
    .await
    .map_err(|e| err(e.to_string()))?
    .map_err(err)
}

/// Lee la bandeja de entrada sin marcar ni mover nada: lo nuevo desde la última revisión
/// (`fresh`), los últimos días o un correo por su número.
#[tauri::command]
pub async fn mail_inbox(state: State<'_, AppState>, ask: InboxAsk) -> CmdResult<InboxFetch> {
    let (plan, raw) = fetch_inbox(&state, ask).await?;
    with(&state, |s| {
        let out = s.inbox_done(&plan, &raw)?;
        // Las órdenes de compra de terceros sin venta quedan anotadas para el especialista de
        // pedidos (si falla, la lectura de la bandeja no se pierde por eso).
        if !plan.sent {
            let _ = s.orders_from_inbox(&out);
            // Un posible cliente que contestó deja de esperar.
            let _ = s.prospects_from_inbox(&out);
        }
        Ok(out)
    })
}

#[derive(Debug, serde::Serialize)]
pub struct SavedAttachment {
    pub name: String,
    pub path: String,
    pub bytes: usize,
    pub mime: String,
    /// El archivo en base64 cuando es un PDF o una imagen de tamaño razonable, para leerle el texto.
    pub pdf_b64: Option<String>,
    pub image_b64: Option<String>,
    /// Texto directo de una planilla, un CSV, un XML o un archivo de texto.
    pub text: Option<String>,
}

#[tauri::command]
pub fn mail_inbox_account_save(
    state: State<'_, AppState>,
    account: nucleo_app::mail_ops::ExtraInbox,
) -> CmdResult<MailStatus> {
    with(&state, |s| s.mail_inbox_account_save(&account))
}

#[tauri::command]
pub fn mail_inbox_account_delete(
    state: State<'_, AppState>,
    email: String,
) -> CmdResult<MailStatus> {
    with(&state, |s| s.mail_inbox_account_delete(&email))
}

/// Guarda en la carpeta de descargas el adjunto `index` del correo `uid` de una casilla.
#[tauri::command]
pub async fn mail_inbox_attachment(
    state: State<'_, AppState>,
    shared: State<'_, crate::browser::BrowserState>,
    uid: u32,
    index: usize,
    account: Option<String>,
    message_id: Option<String>,
) -> CmdResult<SavedAttachment> {
    // Por su número, comprobando que sea el mismo correo; si no lo es (lo movieron o la casilla se
    // renumeró), por su identificador permanente. No todos los servidores buscan bien por ese
    // identificador, así que el número va primero.
    let message_id = message_id
        .map(|m| m.trim().trim_matches(['<', '>']).to_string())
        .filter(|m| !m.is_empty());
    let by_number = InboxAsk {
        uid: Some(uid),
        account: account.clone(),
        ..Default::default()
    };
    let (_, mut raw) = fetch_inbox(&state, by_number).await?;
    if let Some(id) = message_id
        && !raw
            .mails
            .first()
            .is_some_and(|m| nucleo_app::inbox_ops::parse_mail(m).message_id == id)
    {
        let by_id = InboxAsk {
            message_id: Some(id),
            account,
            ..Default::default()
        };
        raw = fetch_inbox(&state, by_id).await?.1;
    }
    let mail = raw
        .mails
        .first()
        .ok_or_else(|| err("ese correo ya no está en la bandeja"))?;
    let (info, bytes) = nucleo_app::inbox_ops::attachment(mail, index).map_err(err)?;
    // El nombre lo puso quien envió el correo: se limpia y solo se guardan documentos.
    let clean: String = info
        .name
        .chars()
        .map(|c| {
            if c.is_control() || "/\\:*?\"<>|".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let name = nucleo_app::browser_ops::safe_file_name(clean.trim().trim_matches('.'))
        .map_err(CommandError::from)?;
    let path = shared.save_incoming(&name, &bytes).map_err(err)?;
    // Guardarlo es lo pedido: si no se puede leer, igual queda guardado.
    let r = if bytes.len() <= 12 * 1024 * 1024 {
        crate::docs::readable(&name, &bytes).unwrap_or_default()
    } else {
        Default::default()
    };
    Ok(SavedAttachment {
        name,
        path: path.to_string_lossy().into_owned(),
        bytes: bytes.len(),
        mime: info.mime,
        pdf_b64: r.pdf_b64,
        image_b64: r.image_b64,
        text: r.text,
    })
}

/* ───────────── Biblioteca del agente (flujos web y respuestas) ───────────── */

#[tauri::command]
pub fn library_list(state: State<'_, AppState>, kind: String) -> CmdResult<Vec<LibraryItem>> {
    with(&state, |s| s.library_list(&kind))
}

#[tauri::command]
pub fn library_save(state: State<'_, AppState>, item: LibraryItem) -> CmdResult<Vec<LibraryItem>> {
    with(&state, |s| s.library_save(&item))
}

#[tauri::command]
pub fn library_approve(
    state: State<'_, AppState>,
    name: String,
    approved: bool,
) -> CmdResult<Vec<LibraryItem>> {
    with(&state, |s| s.library_approve(&name, approved))
}

/// Aprobar una respuesta que guardó el agente, para que pueda salir sola: solo la persona.
#[tauri::command]
pub fn library_approve_reply(
    state: State<'_, AppState>,
    name: String,
    approved: bool,
) -> CmdResult<Vec<LibraryItem>> {
    with(&state, |s| s.library_approve_reply(&name, approved))
}

#[tauri::command]
pub fn library_delete(
    state: State<'_, AppState>,
    kind: String,
    name: String,
) -> CmdResult<Vec<LibraryItem>> {
    with(&state, |s| s.library_delete(&kind, &name))
}

/* ───────────── Correos programados ───────────── */

/// Programa un correo ya revisado para que salga solo a la hora `send_at` (RFC 3339 con zona).
#[tauri::command]
pub fn mail_schedule(
    state: State<'_, AppState>,
    draft: MailDraft,
    send_at: String,
) -> CmdResult<ScheduledMail> {
    with(&state, |s| s.mail_schedule(&draft, &send_at))
}

#[tauri::command]
pub fn mail_scheduled(
    state: State<'_, AppState>,
    all: Option<bool>,
) -> CmdResult<Vec<ScheduledMail>> {
    with(&state, |s| s.mail_scheduled(all.unwrap_or(false)))
}

#[tauri::command]
pub fn mail_cancel_scheduled(state: State<'_, AppState>, uid: String) -> CmdResult<ScheduledMail> {
    with(&state, |s| s.mail_cancel_scheduled(&uid))
}

/// Cada minuto, mientras NÚCLEO está abierto con un negocio, envía los correos programados que ya
/// tocan. No depende de la pantalla (sigue con la pantalla bloqueada) y el envío ocurre sin tener
/// tomada la sesión. Avisa a la ventana principal cuántos salieron.
pub fn start_scheduler<R: tauri::Runtime>(
    session: Arc<Mutex<Option<CompanySession>>>,
    app: tauri::AppHandle<R>,
) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(20));
        loop {
            let due = match session.lock() {
                Ok(mut g) => match g.as_mut() {
                    Some(s) => s.mail_due().unwrap_or_default(),
                    None => Vec::new(),
                },
                Err(_) => Vec::new(),
            };
            let mut sent = 0;
            let mut failed = 0;
            for d in due {
                let r = SmtpMail.send(&d.mail);
                if r.is_ok() {
                    sent += 1
                } else {
                    failed += 1
                }
                if let Ok(mut g) = session.lock()
                    && let Some(s) = g.as_mut()
                {
                    let _ = s.mail_due_done(&d, &r);
                }
            }
            if sent + failed > 0 {
                let _ = app.emit_to("main", "nucleo://correos-programados", (sent, failed));
            }
            std::thread::sleep(std::time::Duration::from_secs(60));
        }
    });
}

/* ───────────── Firmas ───────────── */

#[tauri::command]
pub fn mail_signatures(
    state: State<'_, AppState>,
) -> CmdResult<Vec<nucleo_app::mail_signature::UserSignature>> {
    with(&state, |s| s.mail_signatures())
}

#[tauri::command]
pub fn mail_save_signature(
    state: State<'_, AppState>,
    username: String,
    text: String,
    html: String,
) -> CmdResult<Vec<nucleo_app::mail_signature::UserSignature>> {
    with(&state, |s| s.mail_save_signature(&username, &text, &html))
}
