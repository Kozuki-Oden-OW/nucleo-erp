//! Bandeja de entrada de la casilla de la empresa, **solo lectura** (D-CORREO-ENTRADA-01).
//!
//! NÚCLEO lee los correos por IMAP con la misma casilla y clave del correo de salida, sin marcarlos
//! como leídos y sin mover ni borrar nada (`EXAMINE` y `BODY.PEEK`). El texto de cada correo se
//! entrega a la interfaz ya decodificado; ahí se clasifica **por reglas, sin IA** (avisos de banco,
//! courier, copias propias, boletines) y el modelo solo ve los correos de clientes, recortados.
//!
//! Lo que no sale de aquí: la clave de la casilla (el plan de lectura no se serializa) y el
//! contenido de los correos, que no se guarda en la base: solo el último correo ya revisado.
//!
//! El cliente IMAP es mínimo a propósito (ingresar, abrir la bandeja en modo lectura, buscar y
//! traer): menos superficie que una biblioteca completa, y se prueba contra un servidor de mentira.

use crate::company::CompanySession;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::time::Duration;

const STATE_KEY: &str = "correo.bandeja";
/// Tope de cada correo en una lectura de bandeja (los adjuntos grandes llegan cortados y se
/// piden completos uno a uno).
const PART_BYTES: usize = 1_500_000;
/// Tope al pedir un correo completo (para guardar un adjunto).
const FULL_BYTES: usize = 30 * 1024 * 1024;
const MAX_TEXT: usize = 60_000;
const MAX_HTML: usize = 300_000;
pub const MAX_MAILS: usize = 80;
const TIMEOUT: Duration = Duration::from_secs(40);

/* ─────────────────────────────── Datos ─────────────────────────────── */

/// Qué se pide. `uid` = un correo completo; si no, la bandeja: lo nuevo desde la última revisión
/// (`fresh`) o los últimos `days` días.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct InboxAsk {
    pub days: Option<u32>,
    pub uid: Option<u32>,
    pub fresh: bool,
    pub limit: Option<usize>,
    /// Dirección de la casilla; vacía = la principal.
    pub account: Option<String>,
    /// Identificador permanente del correo (`Message-ID`): lo encuentra aunque su número haya
    /// cambiado o lo hayan movido a otra carpeta.
    pub message_id: Option<String>,
    /// Búsqueda: quién lo envió, palabras del asunto, palabras en cualquier parte.
    pub from: Option<String>,
    pub subject: Option<String>,
    pub words: Option<String>,
    /// Búsqueda: desde y hasta qué fecha (AAAA-MM-DD, las dos incluidas).
    pub since: Option<String>,
    pub until: Option<String>,
    /// Lee la carpeta de enviados en vez de la bandeja: lo que el negocio ya respondió.
    pub sent: bool,
    /// Búsqueda: a quién se le envió.
    pub to: Option<String>,
}

impl InboxAsk {
    /// Es una búsqueda: no cuenta como revisión de lo nuevo.
    fn is_search(&self) -> bool {
        [
            &self.from,
            &self.to,
            &self.subject,
            &self.words,
            &self.since,
            &self.until,
        ]
        .iter()
        .any(|v| v.as_deref().is_some_and(|t| !t.trim().is_empty()))
    }
}

/// Lectura ya autorizada. Lleva la clave: no se serializa ni vuelve a la interfaz.
#[derive(Debug, Clone)]
pub struct InboxPlan {
    pub host: String,
    pub port: u16,
    pub tls: bool,
    pub username: String,
    pub password: String,
    pub since: Option<String>,
    pub after_uid: Option<u32>,
    pub uid: Option<u32>,
    pub limit: usize,
    pub fresh: bool,
    /// UIDVALIDITY con que se guardó `after_uid` (si la casilla se rehízo, no vale).
    pub validity: Option<u32>,
    /// Dirección de la casilla que se lee.
    pub account: String,
    pub message_id: Option<String>,
    /// Criterios de la búsqueda, ya en el lenguaje de IMAP («FROM "x"»).
    pub criteria: Vec<String>,
    /// La misma búsqueda para revisar lo que llegó (el servidor busca solo por trozos en ASCII).
    pub wanted: Vec<(&'static str, String)>,
    /// Se lee la carpeta de enviados.
    pub sent: bool,
}

/// Un correo tal como llegó del servidor.
#[derive(Debug, Clone, Default)]
pub struct RawMail {
    pub uid: u32,
    pub seen: bool,
    pub size: usize,
    pub internal_date: String,
    pub raw: Vec<u8>,
    /// Carpeta donde está; vacía = la bandeja de entrada.
    pub folder: String,
}

#[derive(Debug, Clone, Default)]
pub struct RawFetch {
    pub validity: u32,
    pub exists: u32,
    pub mails: Vec<RawMail>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct InboxAttachment {
    pub name: String,
    pub mime: String,
    pub bytes: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct InboxMail {
    pub uid: u32,
    /// RFC 3339; vacía si el correo no trae fecha legible.
    pub date: String,
    pub from_name: String,
    pub from_email: String,
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub subject: String,
    pub text: String,
    pub html: String,
    pub seen: bool,
    pub attachments: Vec<InboxAttachment>,
    /// Envío masivo o automático (lista de distribución, respuesta automática).
    pub auto: bool,
    pub is_reply: bool,
    /// El correo pesa más que el tope de lectura: sus adjuntos pueden venir incompletos.
    pub truncated: bool,
    /// Identificador del mensaje, para responderlo dentro de la misma conversación.
    pub message_id: String,
    /// Dirección a la que pide que se le responda, si es distinta del remitente.
    pub reply_to: String,
    /// Carpeta donde está ahora; vacía = la bandeja de entrada.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub folder: String,
    /// Mensajes de la misma conversación a los que responde (sus identificadores).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub replies_to: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct InboxFetch {
    pub account: String,
    pub mails: Vec<InboxMail>,
    /// Correos en la bandeja.
    pub exists: u32,
    /// Hay más correos que el tope pedido: se entregan los más recientes.
    pub more: bool,
    /// Última revisión anterior (RFC 3339), si la hubo.
    pub previous_check: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct InboxState {
    validity: u32,
    last_uid: u32,
    checked_at: String,
}

/* ─────────────────────────────── Servidor ─────────────────────────────── */

/// Servidor IMAP que corresponde al de salida, cuando la persona no indicó otro.
pub fn imap_default(smtp_host: &str) -> String {
    let h = smtp_host.trim().to_lowercase();
    match h.as_str() {
        "smtp.office365.com" | "smtp-mail.outlook.com" => "outlook.office365.com".into(),
        _ => match h.strip_prefix("smtp.") {
            Some(rest) => format!("imap.{rest}"),
            None => h,
        },
    }
}

fn month(m: u8) -> &'static str {
    [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ][usize::from(m.clamp(1, 12)) - 1]
}

/// «AAAA-MM-DD» → «DD-Mon-AAAA» (fecha de IMAP).
fn imap_date(iso: &str) -> Option<String> {
    let mut p = iso.split('-');
    let (y, m, d) = (p.next()?, p.next()?, p.next()?);
    let (y, m, d): (u16, u8, u8) = (y.parse().ok()?, m.parse().ok()?, d.parse().ok()?);
    (1..=12)
        .contains(&m)
        .then(|| format!("{d}-{}-{y}", month(m)))
}

fn quoted(s: &str) -> Result<String, String> {
    if s.chars().any(|c| c.is_control()) || !s.is_ascii() {
        return Err("el usuario o la clave de la casilla tienen caracteres que el servidor no admite en el ingreso".into());
    }
    Ok(format!(
        "\"{}\"",
        s.replace('\\', "\\\\").replace('"', "\\\"")
    ))
}

#[derive(Debug)]
enum Piece {
    Text(String),
    Literal(Vec<u8>),
}

struct Imap<S: Read + Write> {
    s: BufReader<S>,
    tag: u32,
}

impl<S: Read + Write> Imap<S> {
    fn line(&mut self) -> Result<String, String> {
        let mut buf = Vec::new();
        let n = self
            .s
            .read_until(b'\n', &mut buf)
            .map_err(|e| format!("se cortó la conexión con el servidor de correo: {e}"))?;
        if n == 0 {
            return Err("el servidor de correo cerró la conexión".into());
        }
        if buf.len() > 1_000_000 {
            return Err("respuesta del servidor de correo demasiado larga".into());
        }
        Ok(String::from_utf8_lossy(&buf)
            .trim_end_matches(['\r', '\n'])
            .to_string())
    }

    /// Ingreso con AUTHENTICATE PLAIN: usuario y clave viajan en UTF-8 (base64), así una clave con
    /// tildes, eñes u otros signos entra igual. LOGIN solo admite ASCII.
    fn auth_plain(&mut self, user: &str, pass: &str) -> Result<(), String> {
        self.tag += 1;
        let tag = format!("N{}", self.tag);
        let token = data_encoding::BASE64.encode(format!("\0{user}\0{pass}").as_bytes());
        let mut pending = Some(format!("{tag} AUTHENTICATE PLAIN\r\n"));
        loop {
            if let Some(text) = pending.take() {
                let inner = self.s.get_mut();
                inner
                    .write_all(text.as_bytes())
                    .and_then(|()| inner.flush())
                    .map_err(|e| format!("no se pudo hablar con el servidor de correo: {e}"))?;
            }
            let line = self.line()?;
            if line.starts_with('+') {
                // El servidor pide las credenciales: van una sola vez.
                pending = Some(format!("{token}\r\n"));
                continue;
            }
            if let Some(rest) = line.strip_prefix(&format!("{tag} ")) {
                return if rest.to_uppercase().starts_with("OK") {
                    Ok(())
                } else {
                    Err(rest.to_string())
                };
            }
        }
    }

    /// Ingresa a la casilla. Lo que se pega junto con una clave sin querer (un salto de línea, un
    /// tabulador) se quita de los extremos; un carácter de control en medio no se acepta.
    fn login(&mut self, user: &str, pass: &str) -> Result<(), String> {
        let edge = |s: &str| s.trim_matches(|ch: char| ch.is_control()).to_string();
        let (user, pass) = (edge(user), edge(pass));
        if user.chars().chain(pass.chars()).any(char::is_control) {
            return Err("el usuario o la clave de la casilla tienen caracteres que el servidor no admite en el ingreso: escribe la clave de nuevo en Configuración → Integraciones → Correo".into());
        }
        if user.is_ascii() && pass.is_ascii() {
            self.cmd(&format!("LOGIN {} {}", quoted(&user)?, quoted(&pass)?), 0)
                .map(|_| ())
        } else {
            self.auth_plain(&user, &pass)
        }
    }

    /// Envía un comando y junta las respuestas sin etiqueta hasta el resultado.
    fn cmd(&mut self, command: &str, max_literal: usize) -> Result<Vec<Vec<Piece>>, String> {
        self.tag += 1;
        let tag = format!("N{}", self.tag);
        let inner = self.s.get_mut();
        inner
            .write_all(format!("{tag} {command}\r\n").as_bytes())
            .and_then(|()| inner.flush())
            .map_err(|e| format!("no se pudo hablar con el servidor de correo: {e}"))?;
        let mut out = Vec::new();
        loop {
            let first = self.line()?;
            if let Some(rest) = first.strip_prefix(&format!("{tag} ")) {
                let up = rest.to_uppercase();
                if up.starts_with("OK") {
                    return Ok(out);
                }
                return Err(rest.to_string());
            }
            let mut pieces = Vec::new();
            let mut cur = first;
            loop {
                let lit = cur
                    .strip_suffix('}')
                    .and_then(|x| x.rfind('{').map(|i| (i, &x[i + 1..])))
                    .and_then(|(i, n)| n.parse::<usize>().ok().map(|n| (i, n)));
                match lit {
                    Some((i, n)) => {
                        if n > max_literal {
                            return Err(
                                "un correo supera el tamaño que NÚCLEO lee de una vez".into()
                            );
                        }
                        pieces.push(Piece::Text(cur[..i].to_string()));
                        let mut data = vec![0u8; n];
                        self.s
                            .read_exact(&mut data)
                            .map_err(|e| format!("se cortó la descarga de un correo: {e}"))?;
                        pieces.push(Piece::Literal(data));
                        cur = self.line()?;
                    }
                    None => {
                        pieces.push(Piece::Text(cur));
                        break;
                    }
                }
            }
            out.push(pieces);
        }
    }
}

/// Sin tildes, en minúsculas y con un solo espacio: así se compara lo buscado con lo que llegó.
fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let c = match c.to_lowercase().next().unwrap_or(c) {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            c => c,
        };
        if c.is_whitespace() {
            if !out.ends_with(' ') {
                out.push(' ');
            }
        } else {
            out.push(c);
        }
    }
    out.trim().to_string()
}

/// Trozos en ASCII de lo que se busca («cotización RC-5» → «cotizaci», «RC-5»). IMAP busca por parte
/// de la palabra, y así no depende de que el servidor entienda tildes.
fn ascii_parts(v: &str) -> Vec<String> {
    v.split(|c: char| {
        !c.is_ascii() || c.is_ascii_whitespace() || c.is_control() || "\"\\".contains(c)
    })
    .filter(|p| p.len() >= 3)
    .take(6)
    .map(str::to_string)
    .collect()
}

fn text_of(pieces: &[Piece]) -> String {
    pieces
        .iter()
        .filter_map(|p| match p {
            Piece::Text(t) => Some(t.as_str()),
            Piece::Literal(_) => None,
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// El número que sigue a `key` («UID 345», «RFC822.SIZE 1200»).
fn number_after(text: &str, key: &str) -> Option<u32> {
    let up = text.to_uppercase();
    let at = up.find(key)? + key.len();
    let digits: String = text
        .get(at..)?
        .trim_start()
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

/// Números de los correos que cumplen una búsqueda, del más antiguo al más nuevo.
fn search<S: Read + Write>(c: &mut Imap<S>, query: &str) -> Result<Vec<u32>, String> {
    let found = c
        .cmd(query, 0)
        .map_err(|e| format!("no se pudo buscar en la bandeja: {e}"))?;
    let mut list: Vec<u32> = found
        .iter()
        .map(|r| text_of(r))
        .filter(|t| t.to_uppercase().starts_with("* SEARCH"))
        .flat_map(|t| {
            t.split_whitespace()
                .skip(2)
                .filter_map(|x| x.parse().ok())
                .collect::<Vec<u32>>()
        })
        .collect();
    list.sort_unstable();
    list.dedup();
    Ok(list)
}

/// Nombre y atributos de una línea de `LIST` («(\\HasNoChildren \\Sent) "/" "Enviados"»).
fn listed_folder(r: &[Piece]) -> Option<(String, String)> {
    let line = text_of(r);
    if !line.to_uppercase().starts_with("* LIST") || line.contains("\\Noselect") {
        return None;
    }
    // El nombre viene como literal, entre comillas o suelto, al final de la línea.
    let literal = r.iter().find_map(|p| match p {
        Piece::Literal(d) => Some(String::from_utf8_lossy(d).into_owned()),
        Piece::Text(_) => None,
    });
    let name = literal.unwrap_or_else(|| {
        let t = line.trim_end();
        match t.strip_suffix('"') {
            Some(x) => {
                let start = x
                    .char_indices()
                    .rev()
                    .find(|(i, ch)| *ch == '"' && !x[..*i].ends_with('\\'))
                    .map_or(0, |(i, _)| i + 1);
                x[start..].replace("\\\"", "\"").replace("\\\\", "\\")
            }
            None => t.rsplit(' ').next().unwrap_or("").to_string(),
        }
    });
    let flags = line
        .split_once('(')
        .and_then(|(_, t)| t.split_once(')'))
        .map(|(f, _)| f.to_lowercase())
        .unwrap_or_default();
    (!name.is_empty() && !name.eq_ignore_ascii_case("INBOX")).then_some((name, flags))
}

/// Las demás carpetas de la casilla (hasta 40), tal como las nombra el servidor, y sus atributos.
fn all_folders<S: Read + Write>(c: &mut Imap<S>) -> Vec<(String, String)> {
    let Ok(rows) = c.cmd("LIST \"\" \"*\"", 1_000) else {
        return Vec::new();
    };
    rows.iter()
        .filter_map(|r| listed_folder(r))
        .take(40)
        .collect()
}

fn folders<S: Read + Write>(c: &mut Imap<S>) -> Vec<String> {
    all_folders(c).into_iter().map(|(n, _)| n).collect()
}

/// La carpeta de enviados: la que el servidor marca como tal o, si no marca ninguna, la que se llama así.
fn sent_folder(list: &[(String, String)]) -> Option<String> {
    let named = |n: &str| {
        let last = plain(n.rsplit(['/', '.', '\\']).next().unwrap_or(n));
        [
            "sent",
            "sent items",
            "sent mail",
            "sent messages",
            "enviados",
            "elementos enviados",
            "mensajes enviados",
            "correos enviados",
        ]
        .contains(&last.as_str())
    };
    list.iter()
        .find(|(_, f)| f.split_whitespace().any(|x| x == "\\sent"))
        .or_else(|| list.iter().find(|(n, _)| named(n)))
        .map(|(n, _)| n.clone())
}

/// Trae los correos `uids` de la carpeta abierta: completos o hasta el tope de una bandeja.
fn bring<S: Read + Write>(
    c: &mut Imap<S>,
    uids: &[u32],
    whole: bool,
    folder: &str,
    out: &mut RawFetch,
) -> Result<(), String> {
    let (item, cap) = if whole {
        ("BODY.PEEK[]".to_string(), FULL_BYTES)
    } else {
        (format!("BODY.PEEK[]<0.{PART_BYTES}>"), PART_BYTES)
    };
    for chunk in uids.chunks(8) {
        let set = chunk
            .iter()
            .map(u32::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let got = c
            .cmd(
                &format!("UID FETCH {set} (UID FLAGS INTERNALDATE RFC822.SIZE {item})"),
                cap,
            )
            .map_err(|e| format!("no se pudieron traer los correos: {e}"))?;
        for r in got {
            let t = text_of(&r);
            if !t.to_uppercase().contains(" FETCH ") {
                continue;
            }
            let Some(uid) = number_after(&t, "UID ") else {
                continue;
            };
            let raw = r.into_iter().find_map(|p| match p {
                Piece::Literal(d) => Some(d),
                Piece::Text(_) => None,
            });
            let Some(raw) = raw else { continue };
            let internal_date = t
                .to_uppercase()
                .find("INTERNALDATE \"")
                .and_then(|i| t.get(i + 14..))
                .map(|rest| rest.chars().take_while(|c| *c != '"').collect())
                .unwrap_or_default();
            out.mails.push(RawMail {
                uid,
                seen: t.contains("\\Seen"),
                size: number_after(&t, "RFC822.SIZE").map_or(raw.len(), |n| n as usize),
                internal_date,
                raw,
                folder: folder.to_string(),
            });
        }
    }
    Ok(())
}

fn run<S: Read + Write>(stream: S, plan: &InboxPlan) -> Result<RawFetch, String> {
    let mut c = Imap {
        s: BufReader::new(stream),
        tag: 0,
    };
    let hello = c.line()?;
    if !hello.to_uppercase().starts_with("* OK") && !hello.to_uppercase().starts_with("* PREAUTH") {
        return Err(format!(
            "el servidor de correo no respondió como se esperaba: {hello}"
        ));
    }
    c.login(&plan.username, &plan.password)
        .map_err(|e| {
            let low = e.to_lowercase();
            if low.contains("caracteres que el servidor no admite") {
                e
            } else if low.contains("auth") || low.contains("login") || low.contains("credential") || low.contains("password") {
                "el servidor rechazó el usuario o la clave al leer la bandeja (en Gmail/Outlook usa una contraseña de aplicación y deja activado IMAP)".to_string()
            } else {
                format!("no se pudo ingresar a la casilla: {e}")
            }
        })?;
    // EXAMINE abre la bandeja en modo lectura: nada queda marcado como leído.
    let folder = if plan.sent {
        let Some(f) = sent_folder(&all_folders(&mut c)) else {
            let _ = c.cmd("LOGOUT", 0);
            return Err(
                "esta casilla no tiene una carpeta de enviados que NÚCLEO reconozca".into(),
            );
        };
        f
    } else {
        String::new()
    };
    let opened = c
        .cmd(
            &if folder.is_empty() {
                "EXAMINE INBOX".to_string()
            } else {
                format!("EXAMINE {}", quoted(&folder)?)
            },
            0,
        )
        .map_err(|e| {
            if folder.is_empty() {
                format!("no se pudo abrir la bandeja de entrada: {e}")
            } else {
                format!("no se pudo abrir la carpeta de enviados: {e}")
            }
        })?;
    let mut out = RawFetch::default();
    for r in &opened {
        let t = text_of(r);
        let up = t.to_uppercase();
        if up.ends_with(" EXISTS") {
            out.exists = number_after(&t, "*").unwrap_or(0);
        }
        if let Some(v) = number_after(&t, "UIDVALIDITY") {
            out.validity = v;
        }
    }
    let mut uids: Vec<u32> = match (plan.uid, &plan.message_id) {
        (Some(u), _) => vec![u],
        (None, Some(id)) => {
            let query = format!("UID SEARCH HEADER Message-ID {}", quoted(id)?);
            let found = search(&mut c, &query)?;
            if found.is_empty() {
                // No está en la bandeja: alguien lo movió. Se busca en las demás carpetas.
                for folder in folders(&mut c) {
                    if c.cmd(&format!("EXAMINE {}", quoted(&folder)?), 0).is_err() {
                        continue;
                    }
                    let there = search(&mut c, &query).unwrap_or_default();
                    if there.is_empty() {
                        continue;
                    }
                    bring(&mut c, &there, true, &folder, &mut out)?;
                    break;
                }
                let _ = c.cmd("LOGOUT", 0);
                return Ok(out);
            }
            found
        }
        (None, None) => {
            let after = plan
                .after_uid
                .filter(|_| plan.validity == Some(out.validity));
            let query = if !plan.criteria.is_empty() {
                format!("UID SEARCH {}", plan.criteria.join(" "))
            } else {
                match (after, &plan.since) {
                    (Some(a), _) => format!("UID SEARCH UID {}:*", a.saturating_add(1)),
                    (None, Some(d)) => format!("UID SEARCH SINCE {d}"),
                    (None, None) => "UID SEARCH ALL".to_string(),
                }
            };
            let mut list = search(&mut c, &query)?;
            // «n:*» siempre devuelve el último correo, aunque sea anterior.
            list.retain(|u| after.is_none_or(|a| *u > a));
            list
        }
    };
    let total = uids.len();
    if total > plan.limit {
        uids.drain(..total - plan.limit);
    }
    let whole = plan.uid.is_some() || plan.message_id.is_some();
    bring(&mut c, &uids, whole, &folder, &mut out)?;
    let _ = c.cmd("LOGOUT", 0);
    out.mails.sort_by_key(|m| m.uid);
    out.exists = out.exists.max(total as u32);
    Ok(out)
}

pub trait InboxTransport {
    fn fetch(&self, plan: &InboxPlan) -> Result<RawFetch, String>;
}

/// Lectura real por IMAP. Como el envío, valida el certificado con el almacén del sistema.
pub struct ImapInbox;

impl InboxTransport for ImapInbox {
    fn fetch(&self, plan: &InboxPlan) -> Result<RawFetch, String> {
        let addr = (plan.host.as_str(), plan.port)
            .to_socket_addrs()
            .map_err(|_| format!("no se encontró el servidor de correo {}", plan.host))?
            .next()
            .ok_or_else(|| format!("no se encontró el servidor de correo {}", plan.host))?;
        let tcp = TcpStream::connect_timeout(&addr, TIMEOUT)
            .map_err(|e| format!("no se pudo conectar con {}:{} ({e})", plan.host, plan.port))?;
        let _ = tcp.set_read_timeout(Some(TIMEOUT));
        let _ = tcp.set_write_timeout(Some(TIMEOUT));
        if !plan.tls {
            return run(tcp, plan);
        }
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let verifier = rustls_platform_verifier::Verifier::new(Arc::clone(&provider))
            .map_err(|e| format!("no se pudo preparar la conexión segura: {e}"))?;
        let config = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(|e| format!("no se pudo preparar la conexión segura: {e}"))?
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(verifier))
            .with_no_client_auth();
        let name = rustls::pki_types::ServerName::try_from(plan.host.clone()).map_err(|_| {
            format!(
                "el nombre del servidor de correo no es válido: {}",
                plan.host
            )
        })?;
        let conn = rustls::ClientConnection::new(Arc::new(config), name)
            .map_err(|e| format!("no se pudo iniciar la conexión segura: {e}"))?;
        run(rustls::StreamOwned::new(conn, tcp), plan).map_err(|e| {
            if e.to_lowercase().contains("certificate") {
                format!(
                    "este computador no confía en el certificado de {} ({e})",
                    plan.host
                )
            } else {
                e
            }
        })
    }
}

/* ─────────────────────────────── Lectura del correo ─────────────────────────────── */

fn clip(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    let mut end = max;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    s[..end].to_string()
}

/// ¿El encabezado trae una marca de envío masivo o automático?
fn is_auto(headers: &[u8]) -> bool {
    let h = String::from_utf8_lossy(headers).to_lowercase();
    let has = |k: &str| h.starts_with(&k[1..]) || h.contains(k);
    has("\nlist-unsubscribe:")
        || has("\nlist-id:")
        || has("\nx-auto-response-suppress:")
        || h.contains("\nprecedence: bulk")
        || h.contains("\nprecedence: list")
        || h.contains("\nprecedence: junk")
        || (has("\nauto-submitted:") && !h.contains("\nauto-submitted: no"))
}

/// Los adjuntos que se muestran, en orden: sin los logos de las firmas ni los textos en línea.
fn listed<'a, 'x>(
    msg: &'a mail_parser::Message<'x>,
) -> Vec<(&'a mail_parser::MessagePart<'x>, InboxAttachment)> {
    use mail_parser::{MimeHeaders, PartType};
    let mut out = Vec::new();
    for id in &msg.attachments {
        let Some(p) = msg.parts.get(*id as usize) else {
            continue;
        };
        let name = p.attachment_name().unwrap_or_default().trim().to_string();
        let mime = p
            .content_type()
            .map(|c| match &c.c_subtype {
                Some(sub) => format!("{}/{}", c.c_type, sub).to_lowercase(),
                None => c.c_type.to_lowercase(),
            })
            .unwrap_or_default();
        let nameless_noise = name.is_empty()
            && (mime.starts_with("image/")
                || matches!(
                    p.body,
                    PartType::InlineBinary(_) | PartType::Text(_) | PartType::Html(_)
                ));
        if nameless_noise || matches!(p.body, PartType::Multipart(_)) {
            continue;
        }
        let fallback = if matches!(p.body, PartType::Message(_)) {
            "correo adjunto.eml"
        } else {
            "(sin nombre)"
        };
        out.push((
            p,
            InboxAttachment {
                name: if name.is_empty() {
                    fallback.into()
                } else {
                    name
                },
                mime,
                bytes: p.contents().len(),
            },
        ));
    }
    out
}

/// Decodifica un correo: remitente, asunto, texto (plano y HTML por separado) y adjuntos.
pub fn parse_mail(m: &RawMail) -> InboxMail {
    use mail_parser::{HeaderValue, PartType};
    let mut out = InboxMail {
        uid: m.uid,
        seen: m.seen,
        truncated: m.size > m.raw.len(),
        folder: m.folder.clone(),
        ..Default::default()
    };
    let Some(msg) = mail_parser::MessageParser::default().parse(&m.raw) else {
        out.subject = "(correo que no se pudo leer)".into();
        return out;
    };
    let boxes = |l: Option<&mail_parser::Address<'_>>| -> Vec<String> {
        l.map(|l| {
            l.iter()
                .filter_map(|b| b.address.as_deref().map(str::to_lowercase))
                .take(12)
                .collect()
        })
        .unwrap_or_default()
    };
    if let Some(f) = msg.from().and_then(|l| l.first()) {
        out.from_name = f.name.as_deref().unwrap_or_default().trim().to_string();
        out.from_email = f
            .address
            .as_deref()
            .unwrap_or_default()
            .trim()
            .to_lowercase();
    }
    out.to = boxes(msg.to());
    out.cc = boxes(msg.cc());
    out.subject = msg.subject().unwrap_or_default().trim().to_string();
    out.date = msg.date().map(|d| d.to_rfc3339()).unwrap_or_default();
    out.is_reply = !matches!(msg.in_reply_to(), HeaderValue::Empty);
    out.replies_to = [msg.in_reply_to(), msg.references()]
        .into_iter()
        .flat_map(|h| match h {
            HeaderValue::Text(t) => vec![t.trim().to_string()],
            HeaderValue::TextList(l) => l.iter().map(|t| t.trim().to_string()).collect(),
            _ => Vec::new(),
        })
        .filter(|t| !t.is_empty())
        .take(12)
        .collect();
    out.message_id = msg.message_id().unwrap_or_default().trim().to_string();
    out.reply_to = msg
        .reply_to()
        .and_then(|l| l.first())
        .and_then(|a| a.address.as_deref())
        .map(|a| a.trim().to_lowercase())
        .filter(|a| *a != out.from_email)
        .unwrap_or_default();
    let head_end = msg
        .parts
        .first()
        .map_or(0, |p| p.offset_body as usize)
        .min(m.raw.len());
    out.auto = is_auto(&m.raw[..head_end]);
    for id in &msg.text_body {
        if let Some(PartType::Text(t)) = msg.parts.get(*id as usize).map(|p| &p.body) {
            out.text = clip(t, MAX_TEXT);
            break;
        }
    }
    for id in &msg.html_body {
        if let Some(PartType::Html(t)) = msg.parts.get(*id as usize).map(|p| &p.body) {
            out.html = clip(t, MAX_HTML);
            break;
        }
    }
    // Un correo reenviado como adjunto, sin texto propio: vale lo que dice el reenviado.
    if out.text.trim().is_empty() && out.html.trim().is_empty() {
        for p in &msg.parts {
            if let PartType::Message(inner) = &p.body {
                let head = format!(
                    "[Correo reenviado como adjunto: {} · de {}]\n",
                    inner.subject().unwrap_or("(sin asunto)"),
                    inner
                        .from()
                        .and_then(|l| l.first())
                        .and_then(|f| f.address.as_deref())
                        .unwrap_or("remitente desconocido")
                );
                // `body_text` arma el texto desde el HTML cuando el correo no trae texto plano.
                if let Some(t) = inner.body_text(0) {
                    out.text = clip(&format!("{head}{t}"), MAX_TEXT);
                    break;
                }
            }
        }
    }
    out.attachments = listed(&msg).into_iter().map(|(_, a)| a).collect();
    out
}

/// El adjunto `index` (en el orden de `parse_mail`) de un correo completo: nombre, tipo y bytes.
pub fn attachment(m: &RawMail, index: usize) -> Result<(InboxAttachment, Vec<u8>), String> {
    let msg = mail_parser::MessageParser::default()
        .parse(&m.raw)
        .ok_or("no se pudo leer ese correo")?;
    listed(&msg)
        .into_iter()
        .nth(index)
        .map(|(p, a)| (a, p.contents().to_vec()))
        .ok_or_else(|| "ese correo no tiene ese adjunto".to_string())
}

/* ─────────────────────────────── Sesión ─────────────────────────────── */

impl CompanySession {
    /// Hasta dónde se revisó cada casilla (por dirección).
    fn inbox_states(&self) -> AppResult<std::collections::BTreeMap<String, InboxState>> {
        Ok(dbcore::get_setting(self.db.conn(), STATE_KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    /// Prepara la lectura. El agente solo lee la bandeja si la persona lo permitió.
    pub fn inbox_plan(&self, ask: &InboxAsk) -> AppResult<InboxPlan> {
        self.require("ventas.ver")?;
        let c = self.mail_config()?;
        if !c.configured() {
            return Err(AppError::Validation(
                "configura primero el correo de la empresa (Configuración → Integraciones → Correo)".into(),
            ));
        }
        if self.via_agent() && !c.inbox_read {
            return Err(AppError::Validation(
                "el asistente no tiene permiso para leer la bandeja de entrada. La persona lo activa en Configuración → Integraciones → Correo («Permitir que el asistente lea la bandeja de entrada»)".into(),
            ));
        }
        let main_host = if c.imap_host.trim().is_empty() {
            imap_default(&c.host)
        } else {
            c.imap_host.trim().to_lowercase()
        };
        let main_port = if c.imap_port == 0 { 993 } else { c.imap_port };
        let wanted = ask
            .account
            .as_deref()
            .map(|a| a.trim().to_lowercase())
            .filter(|a| !a.is_empty() && *a != c.from_email);
        let (account, host, port, username, password) = match wanted {
            None => (
                c.from_email.clone(),
                main_host,
                main_port,
                if c.username.trim().is_empty() {
                    c.from_email.clone()
                } else {
                    c.username.clone()
                },
                c.password.clone(),
            ),
            Some(email) => {
                let x = c.extra_inboxes.iter().find(|x| x.email == email).ok_or_else(|| {
                    AppError::Validation(format!(
                        "la casilla {email} no está entre las que NÚCLEO lee (Configuración → Integraciones → Correo)"
                    ))
                })?;
                (
                    x.email.clone(),
                    if x.host.is_empty() {
                        main_host
                    } else {
                        x.host.clone()
                    },
                    if x.port == 0 { main_port } else { x.port },
                    if x.username.trim().is_empty() {
                        x.email.clone()
                    } else {
                        x.username.clone()
                    },
                    x.password.clone(),
                )
            }
        };
        let st = self.inbox_states()?.remove(&account).unwrap_or_default();
        let days = ask.days.unwrap_or(3).clamp(1, 60);
        let today = crate::sales_ops::local_today(self.db.conn())?;
        let since = crate::inventory_ops::date_ord(&today)
            .map(|o| crate::inventory_ops::date_str(o - i64::from(days)))
            .and_then(|d| imap_date(&d));
        let searching = ask.is_search();
        let message_id = ask
            .message_id
            .as_deref()
            .map(|m| m.trim().trim_matches(['<', '>']).trim().to_string())
            .filter(|m| !m.is_empty());
        if let Some(m) = &message_id
            && (m.len() > 400 || !m.is_ascii() || m.chars().any(|c| c.is_control() || c == ' '))
        {
            return Err(AppError::Validation(
                "ese identificador de correo no es válido".into(),
            ));
        }
        let mut criteria = Vec::new();
        let mut wanted: Vec<(&'static str, String)> = Vec::new();
        if searching {
            let day = |label: &str, v: &Option<String>, plus: i64| -> AppResult<Option<String>> {
                match v.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
                    Some(d) => {
                        let d = crate::sales_ops::parse_date(label, d)?;
                        Ok(crate::inventory_ops::date_ord(&d)
                            .map(|o| crate::inventory_ops::date_str(o + plus))
                            .and_then(|d| imap_date(&d)))
                    }
                    None => Ok(None),
                }
            };
            // Sin fecha, un año hacia atrás: suficiente para encontrarlo y acotado para el servidor.
            let from_day = match day("la fecha desde", &ask.since, 0)? {
                Some(d) => Some(d),
                None => crate::inventory_ops::date_ord(&today)
                    .map(|o| crate::inventory_ops::date_str(o - 365))
                    .and_then(|d| imap_date(&d)),
            };
            if let Some(d) = from_day {
                criteria.push(format!("SINCE {d}"));
            }
            // BEFORE no incluye el día: «hasta» sí.
            if let Some(d) = day("la fecha hasta", &ask.until, 1)? {
                criteria.push(format!("BEFORE {d}"));
            }
            for (key, name, v) in [
                ("FROM", "from", &ask.from),
                ("TO", "to", &ask.to),
                ("SUBJECT", "subject", &ask.subject),
                ("TEXT", "words", &ask.words),
            ] {
                let Some(v) = v.as_deref().map(str::trim).filter(|t| !t.is_empty()) else {
                    continue;
                };
                for p in ascii_parts(v) {
                    criteria.push(format!(
                        "{key} {}",
                        quoted(&p).map_err(AppError::Validation)?
                    ));
                }
                wanted.push((name, plain(v)));
            }
        }
        let fresh = ask.fresh
            && ask.uid.is_none()
            && ask.days.is_none()
            && message_id.is_none()
            && !ask.sent
            && !searching;
        Ok(InboxPlan {
            host,
            port,
            tls: c.security != "ninguna",
            username,
            password,
            since,
            after_uid: (fresh && st.last_uid > 0).then_some(st.last_uid),
            uid: ask.uid,
            limit: ask.limit.unwrap_or(40).clamp(1, MAX_MAILS),
            fresh,
            validity: (st.validity > 0).then_some(st.validity),
            account,
            message_id: message_id.filter(|_| ask.uid.is_none()),
            criteria,
            wanted,
            sent: ask.sent,
        })
    }

    /// Entrega lo leído y, si era la revisión de lo nuevo, anota hasta dónde se llegó.
    pub fn inbox_done(&mut self, plan: &InboxPlan, raw: &RawFetch) -> AppResult<InboxFetch> {
        self.require("ventas.ver")?;
        let mut states = self.inbox_states()?;
        let st = states.get(&plan.account).cloned().unwrap_or_default();
        let full = raw.mails.len() >= plan.limit;
        let mut mails: Vec<InboxMail> = raw.mails.iter().map(parse_mail).collect();
        // El servidor buscó por trozos: aquí se exige lo pedido completo (sin tildes ni mayúsculas).
        for (field, want) in &plan.wanted {
            mails.retain(|m| {
                let hay = match *field {
                    "from" => plain(&format!("{} {}", m.from_name, m.from_email)),
                    "to" => plain(&m.to.join(" ")),
                    "subject" => plain(&m.subject),
                    _ => return true,
                };
                want.split(' ').all(|w| hay.contains(w))
            });
        }
        let out = InboxFetch {
            account: plan.account.clone(),
            more: plan.uid.is_none() && plan.message_id.is_none() && full,
            mails,
            exists: raw.exists,
            previous_check: Some(st.checked_at.clone()).filter(|c| !c.is_empty()),
        };
        if plan.fresh {
            let top = raw.mails.iter().map(|m| m.uid).max().unwrap_or(0);
            let same = st.validity == raw.validity;
            let next = InboxState {
                validity: raw.validity,
                last_uid: if same { st.last_uid.max(top) } else { top },
                checked_at: nucleo_db::now_utc(),
            };
            states.insert(plan.account.clone(), next);
            dbcore::set_setting(
                self.db.conn(),
                STATE_KEY,
                &serde_json::to_value(states).unwrap_or_default(),
            )?;
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    const MAIL: &str = "From: =?UTF-8?Q?Carlos_Soto?= <Cesar@Cliente.cl>\r\nTo: ventas@empresa.cl\r\nSubject: =?UTF-8?Q?Cotizaci=C3=B3n_RC-5?=\r\nDate: Fri, 11 Dec 2026 10:15:00 -0300\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"b1\"\r\n\r\n--b1\r\nContent-Type: multipart/alternative; boundary=\"b2\"\r\n\r\n--b2\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHola, necesito 10 equipos. Adjunto la orden.=0D=0ASaludos, C=C3=A9sar\r\n--b2\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hola, necesito <b>10 equipos</b>.</p>\r\n--b2--\r\n--b1\r\nContent-Type: application/pdf; name=\"OC 512.pdf\"\r\nContent-Disposition: attachment; filename=\"OC 512.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n--b1--\r\n";

    #[test]
    fn decodifica_remitente_texto_y_adjunto() {
        let raw = RawMail {
            uid: 7,
            seen: false,
            size: MAIL.len(),
            internal_date: String::new(),
            raw: MAIL.as_bytes().to_vec(),
            folder: String::new(),
        };
        let m = parse_mail(&raw);
        assert_eq!(m.from_name, "Carlos Soto");
        assert_eq!(m.from_email, "cesar@cliente.cl");
        assert_eq!(m.subject, "Cotización RC-5");
        assert!(m.text.contains("necesito 10 equipos"));
        assert!(m.text.contains("César"));
        assert!(m.html.contains("<b>10 equipos</b>"));
        assert!(m.date.starts_with("2026-12-11T10:15:00"));
        assert_eq!(
            m.attachments,
            vec![InboxAttachment {
                name: "OC 512.pdf".into(),
                mime: "application/pdf".into(),
                bytes: 9
            }]
        );
        assert!(!m.auto && !m.truncated);
        let (a, bytes) = attachment(&raw, 0).unwrap();
        assert_eq!(a.name, "OC 512.pdf");
        assert_eq!(bytes, b"%PDF-1.4\n");
        assert!(attachment(&raw, 1).is_err());
    }

    #[test]
    fn un_reenviado_como_adjunto_se_lee() {
        let inner = "From: compras@cliente.cl\r\nSubject: Orden 55\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Necesito <b>4 equipos</b></p>\r\n";
        let raw = format!(
            "From: sofia@empresa.cl\r\nSubject: RV\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"b\"\r\n\r\n--b\r\nContent-Type: message/rfc822\r\nContent-Disposition: attachment\r\n\r\n{inner}\r\n--b--\r\n"
        );
        let m = parse_mail(&RawMail {
            uid: 3,
            raw: raw.into_bytes(),
            ..Default::default()
        });
        assert!(
            m.text.contains("Orden 55") && m.text.contains("compras@cliente.cl"),
            "{}",
            m.text
        );
        assert!(
            m.text.contains("4 equipos") && !m.text.contains("<b>"),
            "{}",
            m.text
        );
    }

    #[test]
    fn lo_buscado_se_parte_en_trozos_ascii() {
        assert_eq!(ascii_parts("cotización RC-5"), vec!["cotizaci", "RC-5"]);
        assert_eq!(ascii_parts("a \"b\\ñu"), Vec::<String>::new());
        assert_eq!(plain("  Cotización\n Nº 5 "), "cotizacion nº 5");
    }

    #[test]
    fn reconoce_envios_masivos() {
        let raw = RawMail {
            uid: 1,
            raw:
                b"From: a@b.cl\r\nList-Unsubscribe: <mailto:x@b.cl>\r\nSubject: Oferta\r\n\r\nHola"
                    .to_vec(),
            ..Default::default()
        };
        assert!(parse_mail(&raw).auto);
        let raw = RawMail {
            uid: 2,
            raw: b"From: a@b.cl\r\nAuto-Submitted: no\r\nSubject: Hola\r\n\r\nHola".to_vec(),
            ..Default::default()
        };
        assert!(!parse_mail(&raw).auto);
    }

    #[test]
    fn servidores_y_fechas() {
        assert_eq!(imap_default("smtp.titan.email"), "imap.titan.email");
        assert_eq!(imap_default("smtp.office365.com"), "outlook.office365.com");
        assert_eq!(imap_default("mail.empresa.cl"), "mail.empresa.cl");
        assert_eq!(imap_date("2026-12-09").as_deref(), Some("9-Dec-2026"));
        assert!(quoted("clave\"con\\raros").unwrap().contains("\\\""));
        assert!(quoted("clave\r\nA1 DELETE").is_err());
    }

    /// Una clave con eñes o tildes no cabe en LOGIN: entra con AUTHENTICATE PLAIN, en UTF-8. Lo que
    /// se pegó junto con la clave (un salto de línea) se quita de los extremos.
    #[test]
    fn una_clave_con_tildes_entra_con_authenticate_plain() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut seen = Vec::new();
            s.write_all(b"* OK listo\r\n").unwrap();
            loop {
                let mut l = String::new();
                if r.read_line(&mut l).unwrap() == 0 {
                    break;
                }
                let l = l.trim_end().to_string();
                let (tag, cmd) = l.split_once(' ').unwrap();
                seen.push(cmd.to_string());
                let up = cmd.to_uppercase();
                if up == "AUTHENTICATE PLAIN" {
                    s.write_all(b"+ \r\n").unwrap();
                    let mut token = String::new();
                    r.read_line(&mut token).unwrap();
                    seen.push(token.trim_end().to_string());
                } else if up.starts_with("EXAMINE") {
                    s.write_all(b"* 0 EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n")
                        .unwrap();
                } else if up.starts_with("UID SEARCH") {
                    s.write_all(b"* SEARCH\r\n").unwrap();
                } else if up.starts_with("LOGOUT") {
                    s.write_all(format!("* BYE\r\n{tag} OK\r\n").as_bytes())
                        .unwrap();
                    break;
                }
                s.write_all(format!("{tag} OK hecho\r\n").as_bytes())
                    .unwrap();
            }
            seen
        });
        let plan = InboxPlan {
            host: "127.0.0.1".into(),
            port,
            tls: false,
            username: "contacto@empresa.cl".into(),
            password: "Señal¡2026\r\n".into(),
            since: None,
            after_uid: None,
            uid: None,
            limit: 2,
            fresh: true,
            validity: None,
            account: "contacto@empresa.cl".into(),
            message_id: None,
            criteria: Vec::new(),
            wanted: Vec::new(),
            sent: false,
        };
        ImapInbox.fetch(&plan).unwrap();
        let seen = server.join().unwrap();
        assert_eq!(seen[0], "AUTHENTICATE PLAIN");
        let creds = data_encoding::BASE64.decode(seen[1].as_bytes()).unwrap();
        assert_eq!(
            String::from_utf8(creds).unwrap(),
            "\0contacto@empresa.cl\0Señal¡2026"
        );
        assert!(!seen.iter().any(|c| c.to_uppercase().starts_with("LOGIN")));
    }

    /// Servidor IMAP de mentira: comprueba que NÚCLEO abre en modo lectura, no marca nada y
    /// entiende respuestas con literales.
    #[test]
    fn conversa_con_el_servidor_en_modo_lectura() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut seen = Vec::new();
            s.write_all(b"* OK listo\r\n").unwrap();
            loop {
                let mut l = String::new();
                if r.read_line(&mut l).unwrap() == 0 {
                    break;
                }
                let l = l.trim_end().to_string();
                let (tag, cmd) = l.split_once(' ').unwrap();
                seen.push(cmd.to_string());
                let up = cmd.to_uppercase();
                if up.starts_with("LOGIN") {
                    assert_eq!(cmd, "LOGIN \"ventas@empresa.cl\" \"se\\\"creta\"");
                } else if up.starts_with("EXAMINE") {
                    s.write_all(b"* 3 EXISTS\r\n* OK [UIDVALIDITY 99] ok\r\n")
                        .unwrap();
                } else if up.starts_with("UID SEARCH") {
                    s.write_all(b"* SEARCH 5 6 7\r\n").unwrap();
                } else if up.starts_with("UID FETCH") {
                    for uid in [6u32, 7] {
                        let head = format!(
                            "* {uid} FETCH (UID {uid} FLAGS (\\Seen) INTERNALDATE \"11-Dec-2026 10:15:00 -0300\" RFC822.SIZE {} BODY[]<0> {{{}}}\r\n",
                            MAIL.len(),
                            MAIL.len()
                        );
                        s.write_all(head.as_bytes()).unwrap();
                        s.write_all(MAIL.as_bytes()).unwrap();
                        s.write_all(b")\r\n").unwrap();
                    }
                } else if up.starts_with("LOGOUT") {
                    s.write_all(format!("* BYE\r\n{tag} OK\r\n").as_bytes())
                        .unwrap();
                    break;
                }
                s.write_all(format!("{tag} OK hecho\r\n").as_bytes())
                    .unwrap();
            }
            seen
        });
        let plan = InboxPlan {
            host: "127.0.0.1".into(),
            port,
            tls: false,
            username: "ventas@empresa.cl".into(),
            password: "se\"creta".into(),
            since: None,
            after_uid: Some(5),
            uid: None,
            limit: 2,
            fresh: true,
            validity: Some(99),
            account: "ventas@empresa.cl".into(),
            message_id: None,
            criteria: Vec::new(),
            wanted: Vec::new(),
            sent: false,
        };
        let got = ImapInbox.fetch(&plan).unwrap();
        let seen = server.join().unwrap();
        assert_eq!(got.validity, 99);
        assert_eq!(
            got.mails.iter().map(|m| m.uid).collect::<Vec<_>>(),
            vec![6, 7]
        );
        assert!(got.mails[0].seen);
        assert_eq!(got.mails[1].raw, MAIL.as_bytes());
        assert_eq!(seen[1], "EXAMINE INBOX");
        assert_eq!(seen[2], "UID SEARCH UID 6:*");
        assert!(seen[3].contains("BODY.PEEK[]<0."));
        // Nada que escriba en la casilla.
        assert!(!seen.iter().any(|c| {
            [
                "STORE", "SELECT", "EXPUNGE", "DELETE", "APPEND", "COPY", "MOVE",
            ]
            .iter()
            .any(|w| c.to_uppercase().contains(w))
        }));
    }

    /// Un correo movido a otra carpeta se encuentra por su identificador permanente; una búsqueda
    /// manda al servidor trozos en ASCII y no toca «lo nuevo».
    #[test]
    fn encuentra_por_identificador_en_otra_carpeta_y_busca() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let mut all = Vec::new();
            for _ in 0..3 {
                let (mut s, _) = listener.accept().unwrap();
                let mut r = BufReader::new(s.try_clone().unwrap());
                let mut folder = String::new();
                s.write_all(b"* OK listo\r\n").unwrap();
                loop {
                    let mut l = String::new();
                    if r.read_line(&mut l).unwrap() == 0 {
                        break;
                    }
                    let l = l.trim_end().to_string();
                    let (tag, cmd) = l.split_once(' ').unwrap();
                    all.push(cmd.to_string());
                    let up = cmd.to_uppercase();
                    if up.starts_with("EXAMINE") {
                        folder = cmd[8..].to_string();
                        s.write_all(b"* 1 EXISTS\r\n* OK [UIDVALIDITY 4] ok\r\n")
                            .unwrap();
                    } else if up.starts_with("LIST") {
                        s.write_all(b"* LIST (\\HasNoChildren) \"/\" INBOX\r\n* LIST (\\Noselect) \"/\" \"Todo\"\r\n* LIST () \"/\" \"Clientes 2026\"\r\n* LIST () \"/\" Archivo\r\n* LIST (\\HasNoChildren \\Sent) \"/\" \"Correo saliente\"\r\n").unwrap();
                    } else if up.starts_with("UID SEARCH HEADER") {
                        s.write_all(if folder == "\"Clientes 2026\"" {
                            b"* SEARCH 31\r\n"
                        } else {
                            b"* SEARCH\r\n"
                        })
                        .unwrap();
                    } else if up.starts_with("UID SEARCH") {
                        s.write_all(b"* SEARCH 7\r\n").unwrap();
                    } else if up.starts_with("UID FETCH") {
                        s.write_all(
                            format!(
                                "* 1 FETCH (UID 7 RFC822.SIZE {n} BODY[] {{{n}}}\r\n{MAIL})\r\n",
                                n = MAIL.len()
                            )
                            .as_bytes(),
                        )
                        .unwrap();
                    } else if up.starts_with("LOGOUT") {
                        s.write_all(format!("{tag} OK\r\n").as_bytes()).unwrap();
                        break;
                    }
                    s.write_all(format!("{tag} OK hecho\r\n").as_bytes())
                        .unwrap();
                }
            }
            all
        });
        let base = InboxPlan {
            host: "127.0.0.1".into(),
            port,
            tls: false,
            username: "ventas@empresa.cl".into(),
            password: "x".into(),
            since: None,
            after_uid: None,
            uid: None,
            limit: 20,
            fresh: false,
            validity: None,
            account: "ventas@empresa.cl".into(),
            message_id: Some("abc@cliente.cl".into()),
            criteria: Vec::new(),
            wanted: Vec::new(),
            sent: false,
        };
        let got = ImapInbox.fetch(&base).unwrap();
        assert_eq!(got.mails.len(), 1);
        assert_eq!(got.mails[0].folder, "Clientes 2026");
        let plan = InboxPlan {
            message_id: None,
            criteria: vec!["SINCE 1-Dec-2026".into(), "SUBJECT \"cotizaci\"".into()],
            ..base
        };
        let got = ImapInbox.fetch(&plan).unwrap();
        assert_eq!(got.mails[0].folder, "");
        // Los enviados salen de la carpeta que el servidor marca como tal, se llame como se llame.
        let got = ImapInbox.fetch(&InboxPlan { sent: true, ..plan }).unwrap();
        assert_eq!(got.mails[0].folder, "Correo saliente");
        let seen = server.join().unwrap();
        assert!(seen.contains(&"UID SEARCH HEADER Message-ID \"abc@cliente.cl\"".to_string()));
        assert!(
            !seen
                .iter()
                .any(|c| c == "EXAMINE \"Todo\"" || c == "EXAMINE \"Archivo\""),
            "se detiene donde lo encuentra: {seen:?}"
        );
        assert!(seen.contains(&"UID SEARCH SINCE 1-Dec-2026 SUBJECT \"cotizaci\"".to_string()));
    }

    #[test]
    fn reconoce_la_carpeta_de_enviados_y_a_que_responde_un_correo() {
        let f = |n: &str, x: &str| (n.to_string(), x.to_string());
        let list = [f("Archivo", ""), f("INBOX.Sent", "\\hasnochildren")];
        assert_eq!(sent_folder(&list).as_deref(), Some("INBOX.Sent"));
        let list = [f("Elementos enviados", ""), f("[Gmail]/Enviados", "\\sent")];
        assert_eq!(sent_folder(&list).as_deref(), Some("[Gmail]/Enviados"));
        assert_eq!(sent_folder(&[f("Enviados a imprenta", "")]), None);
        let m = parse_mail(&RawMail {
            raw: b"From: ventas@empresa.cl\r\nTo: Ana <ana@cliente.cl>\r\nSubject: RE: Precio\r\nIn-Reply-To: <b@cliente.cl>\r\nReferences: <a@cliente.cl> <b@cliente.cl>\r\n\r\nHola Ana".to_vec(),
            ..Default::default()
        });
        assert_eq!(
            m.replies_to,
            ["b@cliente.cl", "a@cliente.cl", "b@cliente.cl"]
        );
        assert_eq!(m.to, ["ana@cliente.cl"]);
    }
}
