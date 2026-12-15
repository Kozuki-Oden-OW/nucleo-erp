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
}

/// Un correo tal como llegó del servidor.
#[derive(Debug, Clone, Default)]
pub struct RawMail {
    pub uid: u32,
    pub seen: bool,
    pub size: usize,
    pub internal_date: String,
    pub raw: Vec<u8>,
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
    let opened = c
        .cmd("EXAMINE INBOX", 0)
        .map_err(|e| format!("no se pudo abrir la bandeja de entrada: {e}"))?;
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
    let mut uids: Vec<u32> = match plan.uid {
        Some(u) => vec![u],
        None => {
            let after = plan
                .after_uid
                .filter(|_| plan.validity == Some(out.validity));
            let query = match (after, &plan.since) {
                (Some(a), _) => format!("UID SEARCH UID {}:*", a.saturating_add(1)),
                (None, Some(d)) => format!("UID SEARCH SINCE {d}"),
                (None, None) => "UID SEARCH ALL".to_string(),
            };
            let found = c
                .cmd(&query, 0)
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
                // «n:*» siempre devuelve el último correo, aunque sea anterior.
                .filter(|u| after.is_none_or(|a| *u > a))
                .collect();
            list.sort_unstable();
            list.dedup();
            list
        }
    };
    let total = uids.len();
    if total > plan.limit {
        uids.drain(..total - plan.limit);
    }
    let (item, cap) = if plan.uid.is_some() {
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
            });
        }
    }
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
        let fresh = ask.fresh && ask.uid.is_none() && ask.days.is_none();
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
        })
    }

    /// Entrega lo leído y, si era la revisión de lo nuevo, anota hasta dónde se llegó.
    pub fn inbox_done(&mut self, plan: &InboxPlan, raw: &RawFetch) -> AppResult<InboxFetch> {
        self.require("ventas.ver")?;
        let mut states = self.inbox_states()?;
        let st = states.get(&plan.account).cloned().unwrap_or_default();
        let mails: Vec<InboxMail> = raw.mails.iter().map(parse_mail).collect();
        let out = InboxFetch {
            account: plan.account.clone(),
            more: plan.uid.is_none() && mails.len() >= plan.limit,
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

    const MAIL: &str = "From: =?UTF-8?Q?C=C3=A9sar_Garc=C3=ADa?= <Cesar@Cliente.cl>\r\nTo: ventas@empresa.cl\r\nSubject: =?UTF-8?Q?Cotizaci=C3=B3n_RC-5?=\r\nDate: Fri, 11 Dec 2026 10:15:00 -0300\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=\"b1\"\r\n\r\n--b1\r\nContent-Type: multipart/alternative; boundary=\"b2\"\r\n\r\n--b2\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHola, necesito 10 equipos. Adjunto la orden.=0D=0ASaludos, C=C3=A9sar\r\n--b2\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hola, necesito <b>10 equipos</b>.</p>\r\n--b2--\r\n--b1\r\nContent-Type: application/pdf; name=\"OC 512.pdf\"\r\nContent-Disposition: attachment; filename=\"OC 512.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n--b1--\r\n";

    #[test]
    fn decodifica_remitente_texto_y_adjunto() {
        let raw = RawMail {
            uid: 7,
            seen: false,
            size: MAIL.len(),
            internal_date: String::new(),
            raw: MAIL.as_bytes().to_vec(),
        };
        let m = parse_mail(&raw);
        assert_eq!(m.from_name, "César García");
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
}
