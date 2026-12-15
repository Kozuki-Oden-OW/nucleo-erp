//! Carpetas de documentos (D-DOC-01): los archivos del computador que el asistente puede ver,
//! leer y adjuntar.
//!
//! El asistente no recorre el disco. Trabaja solo dentro de las carpetas que NÚCLEO ya usa
//! (descargas, etiquetas de envío, documentos del SII y cotizaciones) y de las que la persona
//! autoriza por nombre en Configuración → Integraciones. Las reglas viven aquí, no en el modelo
//! ni en la interfaz:
//!
//! - una carpeta se nombra por su etiqueta («fichas»), nunca por su ruta;
//! - un archivo se nombra por su nombre o por una ruta relativa dentro de la carpeta, sin `..`;
//! - la ruta final, ya resuelta (enlaces incluidos), tiene que quedar dentro de la carpeta;
//! - solo documentos (PDF, XML, planillas, Word, texto e imágenes) y hasta un tope de tamaño;
//! - la lista de carpetas la cambia solo la persona, y no admite un disco completo ni la carpeta
//!   donde NÚCLEO guarda la base del negocio.
//!
//! Lo que trae un archivo es contenido de terceros: información, nunca una instrucción.

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

const SETTING: &str = "docs.carpetas";
/// Carpetas que NÚCLEO ya usa; sus nombres no se pueden repetir en las de la persona.
pub const BUILTIN: [&str; 4] = ["descargas", "envios", "sii", "cotizaciones"];
/// Tipos de archivo que se listan, se leen y se adjuntan.
pub const DOC_EXTENSIONS: [&str; 12] = [
    "pdf", "xml", "csv", "xlsx", "xls", "docx", "doc", "txt", "png", "jpg", "jpeg", "webp",
];
/// Tamaño máximo de un archivo que se lee o se adjunta.
pub const MAX_DOC_BYTES: u64 = 15 * 1024 * 1024;
const MAX_FOLDERS: usize = 12;
const MAX_LIST: usize = 200;
const MAX_DEPTH: usize = 4;
const MAX_SCAN: usize = 5000;

/// Una carpeta autorizada por la persona.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DocFolder {
    /// Etiqueta corta con que se la nombra («fichas», «certificados»).
    pub name: String,
    pub path: String,
}

/// Carpetas que dependen del computador y que el programa resuelve al abrir el negocio.
#[derive(Debug, Clone, Default)]
pub struct DocRoots {
    /// «Documentos\NUCLEO ERP Descargas», si la persona no eligió otra.
    pub downloads: PathBuf,
    /// «Documentos\NUCLEO ERP Documentos SII», respaldo de la carpeta de facturas.
    pub sii_default: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocFolderView {
    pub name: String,
    pub path: String,
    pub exists: bool,
    /// Es una de las carpetas que NÚCLEO ya usa (se cambian en su propia configuración).
    pub builtin: bool,
    pub about: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocFoldersView {
    pub folders: Vec<DocFolderView>,
    pub extensions: Vec<String>,
    pub max_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocEntry {
    /// Nombre o ruta relativa dentro de la carpeta, con `/`.
    pub name: String,
    pub dir: bool,
    pub bytes: u64,
    /// Fecha de la última modificación (AAAA-MM-DD), si el sistema la entrega.
    pub modified: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocList {
    pub folder: String,
    pub sub: String,
    pub entries: Vec<DocEntry>,
    /// Hay más de lo que se muestra: conviene buscar por nombre.
    pub more: bool,
}

/// Un archivo indicado por carpeta y nombre (así lo piden las herramientas).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DocPick {
    #[serde(alias = "carpeta")]
    pub folder: String,
    #[serde(alias = "archivo")]
    pub file: String,
}

/// Un archivo ya resuelto dentro de una carpeta autorizada.
#[derive(Debug, Clone)]
pub struct DocFile {
    pub folder: String,
    /// Ruta relativa dentro de la carpeta, con `/`.
    pub rel: String,
    /// Solo el nombre, como va en un adjunto.
    pub name: String,
    pub path: PathBuf,
    pub bytes: u64,
    pub ext: String,
}

/// Tipo de contenido de un adjunto según su extensión.
pub fn mime_of(name: &str) -> &'static str {
    match name
        .rsplit_once('.')
        .map(|(_, e)| e.to_lowercase())
        .as_deref()
    {
        Some("pdf") => "application/pdf",
        Some("xml") => "application/xml",
        Some("csv") => "text/csv",
        Some("txt") => "text/plain",
        Some("xlsx") => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        Some("xls") => "application/vnd.ms-excel",
        Some("docx") => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        Some("doc") => "application/msword",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "application/octet-stream",
    }
}

fn bad(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// Etiqueta de carpeta: minúsculas, números, guion y guion bajo; de 2 a 24 caracteres.
fn clean_label(raw: &str) -> AppResult<String> {
    let name = raw.trim().to_lowercase();
    let ok = (2..=24).contains(&name.len())
        && name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_')
        && name.starts_with(|c: char| c.is_ascii_lowercase());
    if !ok {
        return Err(bad(format!(
            "el nombre de carpeta «{}» no sirve: usa de 2 a 24 letras minúsculas, números o guiones, empezando con una letra (por ejemplo «fichas»)",
            raw.trim()
        )));
    }
    if BUILTIN.contains(&name.as_str()) {
        return Err(bad(format!(
            "«{name}» ya es una carpeta de NÚCLEO: elige otro nombre"
        )));
    }
    Ok(name)
}

/// Partes de una ruta relativa («2026/fichas/RC-5.pdf»): sin `..`, sin unidades ni rutas absolutas.
fn rel_parts(raw: &str) -> AppResult<Vec<String>> {
    let text = raw.trim().replace('\\', "/");
    let text = text.trim_matches('/');
    if text.is_empty() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for part in text.split('/') {
        let p = part.trim();
        if p.is_empty()
            || p == "."
            || p == ".."
            || p.chars().count() > 120
            || p.starts_with('.')
            || p.ends_with(['.', ' '])
            || p.chars().any(|c| c.is_control() || ":*?\"<>|".contains(c))
        {
            return Err(bad(format!(
                "«{raw}» no es un nombre de archivo válido dentro de la carpeta (sin «..», unidades ni rutas completas)"
            )));
        }
        out.push(p.to_string());
    }
    if out.len() > MAX_DEPTH + 2 {
        return Err(bad("esa ruta tiene demasiadas subcarpetas"));
    }
    Ok(out)
}

fn ext_of(name: &str) -> Option<String> {
    name.rsplit_once('.')
        .map(|(_, e)| e.to_lowercase())
        .filter(|e| DOC_EXTENSIONS.contains(&e.as_str()))
}

/// Sin tildes ni mayúsculas, para buscar por nombre.
fn fold(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' => 'a',
            'é' | 'è' | 'ë' => 'e',
            'í' | 'ì' | 'ï' => 'i',
            'ó' | 'ò' | 'ö' => 'o',
            'ú' | 'ù' | 'ü' => 'u',
            other => other,
        })
        .collect()
}

fn day_of(meta: &std::fs::Metadata) -> String {
    let Some(secs) = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
    else {
        return String::new();
    };
    // Fecha civil a partir de los días desde 1970 (algoritmo de Hinnant), en UTC.
    let z = secs.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// La ruta, ya resuelta, tiene que quedar dentro de la carpeta (un enlace no puede sacarla).
fn inside(root: &Path, path: &Path) -> AppResult<PathBuf> {
    let root = root
        .canonicalize()
        .map_err(|_| bad(format!("no encuentro la carpeta {}", root.display())))?;
    let real = path
        .canonicalize()
        .map_err(|_| bad("ese archivo no está en la carpeta"))?;
    if !real.starts_with(&root) {
        return Err(bad("ese archivo queda fuera de la carpeta autorizada"));
    }
    Ok(real)
}

impl CompanySession {
    /// El programa informa las carpetas que dependen del computador (al abrir el negocio).
    pub fn set_doc_roots(&mut self, roots: DocRoots) {
        self.doc_roots = roots;
    }

    fn doc_custom(&self) -> AppResult<Vec<DocFolder>> {
        Ok(dbcore::get_setting(self.db.conn(), SETTING)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    /// Las rutas de una carpeta por su nombre, en orden de búsqueda.
    fn doc_dirs(&self, folder: &str) -> AppResult<Vec<PathBuf>> {
        let name = folder.trim().to_lowercase();
        let unset = || {
            bad(
                "NÚCLEO todavía no sabe dónde están sus carpetas en este computador: abre el negocio de nuevo",
            )
        };
        let downloads = || -> AppResult<PathBuf> {
            let chosen = self.browser_info_dirs()?.0;
            if !chosen.is_empty() {
                return Ok(PathBuf::from(chosen));
            }
            if self.doc_roots.downloads.as_os_str().is_empty() {
                return Err(unset());
            }
            Ok(self.doc_roots.downloads.clone())
        };
        match name.as_str() {
            "" | "descargas" => Ok(vec![downloads()?]),
            "envios" => {
                let labels = self.browser_info_dirs()?.1;
                Ok(vec![if labels.is_empty() {
                    downloads()?
                } else {
                    PathBuf::from(labels)
                }])
            }
            "sii" => {
                let mut dirs: Vec<PathBuf> = self
                    .sii_pdf_folder()?
                    .map(PathBuf::from)
                    .into_iter()
                    .collect();
                if !self.doc_roots.sii_default.as_os_str().is_empty() {
                    dirs.push(self.doc_roots.sii_default.clone());
                }
                if dirs.is_empty() {
                    return Err(unset());
                }
                Ok(dirs)
            }
            "cotizaciones" => {
                let folder = self.quote_doc_folder()?.ok_or_else(|| {
                    bad("elige primero la carpeta de las cotizaciones (Configuración → Cotizaciones)")
                })?;
                Ok(vec![PathBuf::from(folder)])
            }
            other => {
                let custom = self.doc_custom()?;
                let hit = custom.iter().find(|f| f.name == other).ok_or_else(|| {
                    let mut names: Vec<String> = BUILTIN.iter().map(|b| b.to_string()).collect();
                    names.extend(custom.iter().map(|f| f.name.clone()));
                    bad(format!(
                        "no conozco la carpeta «{other}». Carpetas disponibles: {}. Las agrega la persona en Configuración → Integraciones → Carpetas de documentos",
                        names.join(", ")
                    ))
                })?;
                Ok(vec![PathBuf::from(&hit.path)])
            }
        }
    }

    /// Carpetas disponibles: las de NÚCLEO y las que autorizó la persona.
    pub fn doc_folders(&self) -> AppResult<DocFoldersView> {
        self.actor()?;
        let mut folders = Vec::new();
        let about = [
            (
                "descargas",
                "Lo que se baja de los sitios y los adjuntos de correo guardados",
            ),
            ("envios", "Etiquetas de envío del courier"),
            (
                "sii",
                "PDF de facturas, guías y notas ya aceptadas por el SII",
            ),
            ("cotizaciones", "PDF de las cotizaciones emitidas"),
        ];
        for (name, text) in about {
            let path = self.doc_dirs(name).ok().and_then(|d| d.into_iter().next());
            folders.push(DocFolderView {
                name: name.into(),
                exists: path.as_ref().is_some_and(|p| p.is_dir()),
                path: path
                    .map(|p| p.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                builtin: true,
                about: text.into(),
            });
        }
        for f in self.doc_custom()? {
            folders.push(DocFolderView {
                exists: Path::new(&f.path).is_dir(),
                name: f.name,
                path: f.path,
                builtin: false,
                about: "Carpeta autorizada por la persona".into(),
            });
        }
        Ok(DocFoldersView {
            folders,
            extensions: DOC_EXTENSIONS.iter().map(|e| e.to_string()).collect(),
            max_bytes: MAX_DOC_BYTES,
        })
    }

    /// Guarda las carpetas autorizadas. Solo la persona: el asistente no amplía lo que puede ver.
    pub fn doc_folders_save(&mut self, list: &[DocFolder]) -> AppResult<DocFoldersView> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(bad(
                "las carpetas de documentos las autoriza la persona en Configuración → Integraciones → Carpetas de documentos",
            ));
        }
        if list.len() > MAX_FOLDERS {
            return Err(bad(format!("hasta {MAX_FOLDERS} carpetas de documentos")));
        }
        let data_dir = self.dir.canonicalize().unwrap_or_else(|_| self.dir.clone());
        let mut clean: Vec<DocFolder> = Vec::new();
        for f in list {
            if f.name.trim().is_empty() && f.path.trim().is_empty() {
                continue;
            }
            let name = clean_label(&f.name)?;
            if clean.iter().any(|c| c.name == name) {
                return Err(bad(format!("la carpeta «{name}» está dos veces")));
            }
            let raw = f.path.trim();
            if raw.chars().count() > 240 || raw.chars().any(|c| c.is_control()) {
                return Err(bad(format!("la ruta de «{name}» no es válida")));
            }
            let path = Path::new(raw);
            if !path.is_absolute() || !path.is_dir() {
                return Err(bad(format!(
                    "no encuentro la carpeta de «{name}»: escribe una carpeta que exista, con su ruta completa (por ejemplo D:\\Fichas técnicas)"
                )));
            }
            let real = path
                .canonicalize()
                .map_err(|_| bad(format!("no se pudo abrir la carpeta de «{name}»")))?;
            // Un disco completo (o la raíz) no es una carpeta de documentos.
            let depth = real
                .components()
                .filter(|c| matches!(c, Component::Normal(_)))
                .count();
            if depth == 0 {
                return Err(bad(format!(
                    "«{name}» apunta a un disco completo: elige una carpeta de documentos dentro de él"
                )));
            }
            // La base cifrada del negocio no se expone, ni directa ni por una carpeta que la contenga.
            if real.starts_with(&data_dir) || data_dir.starts_with(&real) {
                return Err(bad(format!(
                    "«{name}» contiene los datos internos de NÚCLEO: elige otra carpeta"
                )));
            }
            clean.push(DocFolder {
                name,
                path: raw.to_string(),
            });
        }
        dbcore::set_setting(
            self.db.conn(),
            SETTING,
            &serde_json::to_value(&clean).map_err(|e| bad(e.to_string()))?,
        )?;
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "documentos",
            "carpetas",
            &format!(
                "Carpetas de documentos que el asistente puede ver: {}",
                if clean.is_empty() {
                    "ninguna además de las de NÚCLEO".to_string()
                } else {
                    clean
                        .iter()
                        .map(|f| format!("{} ({})", f.name, f.path))
                        .collect::<Vec<_>>()
                        .join(", ")
                }
            ),
            None,
        )?;
        self.doc_folders()
    }

    /// Lo que hay en una carpeta (o en una subcarpeta). Con `query` busca por nombre también en
    /// las subcarpetas. Solo documentos; lo más nuevo primero.
    pub fn doc_list(&self, folder: &str, sub: &str, query: &str) -> AppResult<DocList> {
        self.actor()?;
        let parts = rel_parts(sub)?;
        let words: Vec<String> = fold(query).split_whitespace().map(str::to_string).collect();
        let mut entries: Vec<(std::time::SystemTime, DocEntry)> = Vec::new();
        let mut scanned = 0usize;
        let mut more = false;
        let mut found_dir = false;
        for root in self.doc_dirs(folder)? {
            let start = parts.iter().fold(root.clone(), |p, part| p.join(part));
            if !start.is_dir() {
                continue;
            }
            let start = inside(&root, &start)?;
            let root_real = root.canonicalize().unwrap_or(root.clone());
            found_dir = true;
            // Sin búsqueda se muestra solo ese nivel; con búsqueda se baja hasta MAX_DEPTH.
            let depth_max = if words.is_empty() { 0 } else { MAX_DEPTH };
            let mut stack = vec![(start, 0usize)];
            while let Some((dir, depth)) = stack.pop() {
                let Ok(read) = std::fs::read_dir(&dir) else {
                    continue;
                };
                for item in read.flatten() {
                    scanned += 1;
                    if scanned > MAX_SCAN {
                        more = true;
                        break;
                    }
                    let name = item.file_name().to_string_lossy().into_owned();
                    if name.starts_with('.') || name.starts_with('~') {
                        continue;
                    }
                    // Un enlace puede apuntar fuera de la carpeta: no se sigue ni se muestra.
                    if item.file_type().map(|t| t.is_symlink()).unwrap_or(true) {
                        continue;
                    }
                    let Ok(meta) = item.metadata() else { continue };
                    let path = item.path();
                    let rel = path
                        .strip_prefix(&root_real)
                        .map(|r| r.to_string_lossy().replace('\\', "/"))
                        .unwrap_or_else(|_| name.clone());
                    if meta.is_dir() {
                        if depth < depth_max {
                            stack.push((path, depth + 1));
                        } else if words.is_empty() {
                            entries.push((
                                meta.modified().unwrap_or(std::time::UNIX_EPOCH),
                                DocEntry {
                                    name: rel,
                                    dir: true,
                                    bytes: 0,
                                    modified: day_of(&meta),
                                },
                            ));
                        }
                        continue;
                    }
                    if !meta.is_file() || ext_of(&name).is_none() {
                        continue;
                    }
                    let hay = fold(&rel);
                    if !words.iter().all(|w| hay.contains(w)) {
                        continue;
                    }
                    entries.push((
                        meta.modified().unwrap_or(std::time::UNIX_EPOCH),
                        DocEntry {
                            name: rel,
                            dir: false,
                            bytes: meta.len(),
                            modified: day_of(&meta),
                        },
                    ));
                }
                if more {
                    break;
                }
            }
        }
        if !found_dir {
            return Err(bad(if parts.is_empty() {
                format!("la carpeta «{folder}» no existe en este computador")
            } else {
                format!("no hay una subcarpeta «{sub}» en «{folder}»")
            }));
        }
        // Carpetas primero; después los archivos, del más nuevo al más antiguo.
        entries.sort_by(|a, b| {
            b.1.dir
                .cmp(&a.1.dir)
                .then(b.0.cmp(&a.0))
                .then(a.1.name.cmp(&b.1.name))
        });
        if entries.len() > MAX_LIST {
            entries.truncate(MAX_LIST);
            more = true;
        }
        Ok(DocList {
            folder: folder.trim().to_lowercase(),
            sub: parts.join("/"),
            entries: entries.into_iter().map(|(_, e)| e).collect(),
            more,
        })
    }

    /// Resuelve un archivo por carpeta y nombre, con todas las reglas (tipo, tamaño y que quede
    /// dentro de la carpeta). No lo abre.
    pub fn doc_find(&self, pick: &DocPick) -> AppResult<DocFile> {
        self.actor()?;
        let parts = rel_parts(&pick.file)?;
        let name = parts
            .last()
            .cloned()
            .ok_or_else(|| bad("indica el nombre del archivo, con su extensión"))?;
        let ext = ext_of(&name).ok_or_else(|| {
            bad(format!(
                "«{name}» no es un documento que NÚCLEO pueda leer o adjuntar ({})",
                DOC_EXTENSIONS.join(", ")
            ))
        })?;
        let dirs = self.doc_dirs(&pick.folder)?;
        for root in &dirs {
            let path = parts.iter().fold(root.clone(), |p, part| p.join(part));
            if !path.is_file() {
                continue;
            }
            let real = inside(root, &path)?;
            let meta = std::fs::metadata(&real)
                .map_err(|e| bad(format!("no se pudo leer {name}: {e}")))?;
            if meta.len() == 0 || meta.len() > MAX_DOC_BYTES {
                return Err(bad(format!(
                    "{name} no se puede usar: tiene que ser un archivo de hasta {} MB",
                    MAX_DOC_BYTES / 1024 / 1024
                )));
            }
            return Ok(DocFile {
                folder: pick.folder.trim().to_lowercase(),
                rel: parts.join("/"),
                name,
                path: real,
                bytes: meta.len(),
                ext,
            });
        }
        Err(bad(format!(
            "no encuentro «{}» en la carpeta «{}»: revisa el nombre con archivos_listar",
            parts.join("/"),
            pick.folder.trim()
        )))
    }

    /// Un archivo de una carpeta autorizada, con su contenido.
    pub fn doc_read(&self, pick: &DocPick) -> AppResult<(DocFile, Vec<u8>)> {
        let file = self.doc_find(pick)?;
        let data = std::fs::read(&file.path)
            .map_err(|e| bad(format!("no se pudo leer {}: {e}", file.name)))?;
        if data.len() as u64 > MAX_DOC_BYTES {
            return Err(bad(format!("{} es demasiado grande", file.name)));
        }
        Ok((file, data))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nombres_y_rutas() {
        assert_eq!(clean_label(" Fichas ").unwrap(), "fichas");
        assert!(clean_label("sii").is_err());
        assert!(clean_label("f").is_err());
        assert!(clean_label("mis fichas").is_err());
        assert!(clean_label("9fichas").is_err());
        assert_eq!(
            rel_parts("2026\\RC-5/ficha.pdf").unwrap(),
            vec!["2026", "RC-5", "ficha.pdf"]
        );
        for malo in [
            "../clave.pdf",
            "a/../../b.pdf",
            "C:/Windows/x.pdf",
            ".oculto.pdf",
            "a/./b.pdf",
        ] {
            assert!(rel_parts(malo).is_err(), "{malo}");
        }
        assert!(rel_parts("").unwrap().is_empty());
        assert_eq!(ext_of("Ficha RC-5.PDF").as_deref(), Some("pdf"));
        assert!(ext_of("certificado.pfx").is_none());
        assert!(ext_of("respaldo.erpbackup").is_none());
        assert!(ext_of("sin-extension").is_none());
        assert_eq!(mime_of("a.XLSX").len(), 65);
        assert_eq!(mime_of("foto.jpeg"), "image/jpeg");
        assert_eq!(fold("Ficha Técnica"), "ficha tecnica");
    }
}
