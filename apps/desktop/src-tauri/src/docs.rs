//! Carpetas de documentos (D-DOC-01): lo que el asistente puede listar, leer y adjuntar del
//! computador. Las reglas (carpetas autorizadas, tipos, tamaño, no salir de la carpeta) viven en
//! `nucleo_app::doc_ops`; aquí solo se entregan a la interfaz.

use crate::commands::{AppState, CommandError};
use nucleo_app::doc_ops::{DocFolder, DocFoldersView, DocList, DocPick};
use nucleo_app::{AppError, CompanySession};
use serde::Serialize;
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

/// Cuánto texto de un archivo se entrega de una vez.
const MAX_TEXT: usize = 60_000;

/// Un archivo leído: su texto si es de texto, o sus bytes si es un PDF (la interfaz saca el texto).
#[derive(Debug, Serialize)]
pub struct DocContent {
    pub folder: String,
    /// Ruta relativa dentro de la carpeta.
    pub file: String,
    pub name: String,
    pub ext: String,
    pub bytes: u64,
    /// Texto de un .txt, .csv o .xml (recortado a `MAX_TEXT` caracteres).
    pub text: Option<String>,
    pub truncated: bool,
    /// El PDF en base64, para leer su texto.
    pub pdf_b64: Option<String>,
}

/// Texto de un archivo: UTF-8 o, si no lo es, Latin-1 (las planillas y cartolas antiguas).
fn decode(data: &[u8]) -> String {
    let data = data.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(data);
    match std::str::from_utf8(data) {
        Ok(t) => t.to_string(),
        Err(_) => data.iter().map(|b| *b as char).collect(),
    }
}

#[tauri::command]
pub fn doc_folders(state: State<'_, AppState>) -> CmdResult<DocFoldersView> {
    with(&state, |s| s.doc_folders())
}

/// Guarda las carpetas autorizadas. Solo la persona.
#[tauri::command]
pub fn doc_folders_save(
    state: State<'_, AppState>,
    folders: Vec<DocFolder>,
) -> CmdResult<DocFoldersView> {
    with(&state, |s| s.doc_folders_save(&folders))
}

#[tauri::command]
pub fn doc_list(
    state: State<'_, AppState>,
    folder: String,
    sub: Option<String>,
    query: Option<String>,
) -> CmdResult<DocList> {
    with(&state, |s| {
        s.doc_list(
            &folder,
            sub.as_deref().unwrap_or(""),
            query.as_deref().unwrap_or(""),
        )
    })
}

/// Lee un archivo de una carpeta autorizada. Lo que trae es contenido de terceros.
#[tauri::command]
pub fn doc_read(state: State<'_, AppState>, folder: String, file: String) -> CmdResult<DocContent> {
    let (f, data) = with(&state, |s| s.doc_read(&DocPick { folder, file }))?;
    let mut out = DocContent {
        folder: f.folder,
        file: f.rel,
        name: f.name,
        bytes: f.bytes,
        text: None,
        truncated: false,
        pdf_b64: None,
        ext: f.ext,
    };
    match out.ext.as_str() {
        "pdf" => {
            if !data.starts_with(b"%PDF-") {
                return Err(err(format!("{} no es un PDF válido", out.name)));
            }
            out.pdf_b64 = Some(data_encoding::BASE64.encode(&data));
        }
        "txt" | "csv" | "xml" => {
            let text = decode(&data);
            let total = text.chars().count();
            out.truncated = total > MAX_TEXT;
            out.text = Some(if out.truncated {
                text.chars().take(MAX_TEXT).collect()
            } else {
                text
            });
        }
        _ => {}
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::decode;

    #[test]
    fn lee_utf8_con_marca_y_latin1() {
        assert_eq!(decode(b"\xEF\xBB\xBFa\xC3\xB1o"), "año");
        assert_eq!(decode(b"a\xF1o;1"), "año;1");
    }
}
