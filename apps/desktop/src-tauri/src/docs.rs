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
    /// La imagen en base64 (JPG o PNG), para leer su texto con OCR en este computador.
    pub image_b64: Option<String>,
}

/// Lo que se puede leer de un archivo: el texto directo, o el PDF o la imagen que lee la ventana.
#[derive(Debug, Default)]
pub struct Readable {
    pub text: Option<String>,
    pub truncated: bool,
    pub pdf_b64: Option<String>,
    pub image_b64: Option<String>,
}

/// Imagen más grande que esto no se lee con OCR.
const MAX_IMAGE: usize = 12 * 1024 * 1024;

/// Prepara un archivo para leerlo según lo que es (se mira su contenido, no solo la extensión).
pub fn readable(name: &str, data: &[u8]) -> Result<Readable, String> {
    let ext = name
        .rsplit_once('.')
        .map(|(_, e)| e.to_lowercase())
        .unwrap_or_default();
    let mut out = Readable::default();
    let b64 = |d: &[u8]| Some(data_encoding::BASE64.encode(d));
    if data.starts_with(b"%PDF-") {
        out.pdf_b64 = b64(data);
        return Ok(out);
    }
    if data.starts_with(b"\xFF\xD8\xFF") || data.starts_with(b"\x89PNG") {
        if data.len() <= MAX_IMAGE {
            out.image_b64 = b64(data);
        }
        return Ok(out);
    }
    match ext.as_str() {
        "pdf" => return Err(format!("{name} no es un PDF válido")),
        "txt" | "csv" | "xml" => {
            let text = decode(data);
            out.truncated = text.chars().count() > MAX_TEXT;
            out.text = Some(if out.truncated {
                text.chars().take(MAX_TEXT).collect()
            } else {
                text
            });
        }
        "xlsx" | "xlsm" | "xls" | "ods" => {
            let sheet = nucleo_io::sheets::to_text(data, MAX_TEXT)?;
            out.truncated = sheet.truncated;
            out.text = Some(sheet.text);
        }
        _ => {}
    }
    Ok(out)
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
    let r = readable(&f.name, &data).map_err(err)?;
    let out = DocContent {
        folder: f.folder,
        file: f.rel,
        name: f.name,
        bytes: f.bytes,
        text: r.text,
        truncated: r.truncated,
        pdf_b64: r.pdf_b64,
        image_b64: r.image_b64,
        ext: f.ext,
    };
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::{decode, readable};

    #[test]
    fn cada_archivo_se_lee_por_lo_que_es() {
        assert!(readable("oc.pdf", b"%PDF-1.4").unwrap().pdf_b64.is_some());
        assert!(readable("oc.pdf", b"hola").is_err());
        assert!(
            readable("foto.jpg", b"\xFF\xD8\xFFx")
                .unwrap()
                .image_b64
                .is_some()
        );
        assert_eq!(
            readable("a.csv", b"x;1").unwrap().text.as_deref(),
            Some("x;1")
        );
        assert!(
            readable("a.xlsx", b"no es planilla")
                .unwrap_err()
                .contains("planilla")
        );
        let word = readable("carta.docx", b"PK").unwrap();
        assert!(word.text.is_none() && word.pdf_b64.is_none());
    }

    #[test]
    fn lee_utf8_con_marca_y_latin1() {
        assert_eq!(decode(b"\xEF\xBB\xBFa\xC3\xB1o"), "año");
        assert_eq!(decode(b"a\xF1o;1"), "año;1");
    }
}
