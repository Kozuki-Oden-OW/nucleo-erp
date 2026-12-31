//! Correo de la empresa (docs/INTEGRACIONES.md, I5): NÚCLEO envía avisos de despacho, recordatorios de
//! cobro y promociones **desde la casilla de la empresa** por SMTP, con usuario y clave de aplicación
//! guardados en la base cifrada.
//!
//! Cada correo lo inicia la persona: NÚCLEO arma un borrador con la plantilla y los datos (envío,
//! deuda del cliente), la persona lo revisa y lo envía. Igual que las otras conexiones, el envío ocurre
//! fuera de la sesión (preparar → enviar → registrar) y el transporte está detrás de [`MailTransport`]
//! para probar sin servidor.

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use nucleo_db::customers;
use nucleo_db::integrations::{self as idb, IntegrationRow};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

pub const PROVIDER: &str = "correo";
const TEMPLATES_KEY: &str = "correo.plantillas";

/* ─────────────────────────────── Configuración ─────────────────────────────── */

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct MailConfig {
    pub host: String,
    pub port: u16,
    /// "tls" (puerto 465), "starttls" (587) o "ninguna" (solo pruebas en la red local).
    pub security: String,
    pub username: String,
    pub password: String,
    pub from_name: String,
    pub from_email: String,
    pub reply_to: String,
    /// Enviar copia oculta a la misma casilla (para tener registro en «Enviados»).
    pub bcc_self: bool,
    /// El dueño permite que Claude envíe correos cuando se lo pide (apagado de fábrica). Sin esto,
    /// Claude solo puede preparar el texto y la persona lo envía.
    pub agent_send: bool,
    /// Servidor de lectura (IMAP). Vacío = el que corresponde al de salida (smtp.x → imap.x).
    pub imap_host: String,
    /// Puerto de lectura; 0 = 993.
    pub imap_port: u16,
    /// El dueño permite que el asistente lea la bandeja de entrada (apagado de fábrica). La lectura
    /// nunca marca, mueve ni borra correos.
    pub inbox_read: bool,
    /// Otras casillas del negocio que NÚCLEO solo lee (nunca envía desde ellas).
    pub extra_inboxes: Vec<ExtraInbox>,
}

/// Una casilla adicional de solo lectura. La clave la escribe la persona y no vuelve a la interfaz.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ExtraInbox {
    pub email: String,
    /// Servidor IMAP; vacío = el de la casilla principal.
    pub host: String,
    pub port: u16,
    /// Vacío = la dirección.
    pub username: String,
    pub password: String,
    /// Nombre con que firma como remitente; vacío = el de la casilla principal.
    pub from_name: String,
}

/// Lo que ve la interfaz de una casilla adicional (sin la clave).
#[derive(Debug, Clone, Serialize)]
pub struct ExtraInboxView {
    pub email: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub has_password: bool,
    pub from_name: String,
}

pub const MAX_EXTRA_INBOXES: usize = 6;

impl MailConfig {
    /// La configuración para que el correo salga de otra casilla del negocio: mismo servidor de
    /// salida, con el usuario y la clave de esa casilla. Sin `from`, la principal.
    pub(crate) fn sending_from(mut self, from: Option<&str>) -> AppResult<Self> {
        let Some(from) = from
            .map(|f| f.trim().to_lowercase())
            .filter(|f| !f.is_empty() && *f != self.from_email)
        else {
            return Ok(self);
        };
        let x = self.extra_inboxes.iter().find(|x| x.email == from).cloned().ok_or_else(|| {
            AppError::Validation(format!(
                "{from} no es una casilla de este negocio: se agregan en Configuración → Integraciones → Correo"
            ))
        })?;
        self.username = if x.username.trim().is_empty() {
            x.email.clone()
        } else {
            x.username.clone()
        };
        self.password = x.password.clone();
        if !x.from_name.trim().is_empty() {
            self.from_name = x.from_name.clone();
        }
        self.from_email = x.email.clone();
        // Las respuestas del cliente vuelven a esa misma casilla.
        self.reply_to = String::new();
        Ok(self)
    }

    pub fn configured(&self) -> bool {
        !self.host.is_empty() && !self.from_email.is_empty() && !self.password.is_empty()
    }
}

/// Lo que ve la interfaz (sin la clave).
#[derive(Debug, Clone, Serialize)]
pub struct MailStatus {
    pub configured: bool,
    pub host: String,
    pub port: u16,
    pub security: String,
    pub username: String,
    pub has_password: bool,
    pub from_name: String,
    pub from_email: String,
    pub reply_to: String,
    pub bcc_self: bool,
    pub agent_send: bool,
    /// Servidor de lectura en uso (el indicado o el que corresponde al de salida).
    pub imap_host: String,
    pub imap_port: u16,
    pub inbox_read: bool,
    /// Otras casillas que NÚCLEO lee (solo lectura).
    pub extra_inboxes: Vec<ExtraInboxView>,
    pub last_test_at: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct MailSetup {
    pub host: String,
    pub port: Option<u16>,
    pub security: String,
    pub username: String,
    /// Vacía = conserva la guardada.
    pub password: String,
    pub from_name: String,
    pub from_email: String,
    pub reply_to: String,
    pub bcc_self: bool,
    pub agent_send: bool,
    /// Vacío = el que corresponde al servidor de salida.
    pub imap_host: String,
    pub imap_port: Option<u16>,
    pub inbox_read: bool,
}

/// Valores conocidos de servidores comunes (la persona puede cambiarlos).
#[derive(Debug, Clone, Serialize)]
pub struct MailPreset {
    pub name: &'static str,
    pub host: &'static str,
    pub port: u16,
    pub security: &'static str,
    pub note: &'static str,
}

pub fn presets() -> Vec<MailPreset> {
    vec![
        MailPreset {
            name: "Titan (Hostinger)",
            host: "smtp.titan.email",
            port: 465,
            security: "tls",
            note: "Usuario: la dirección completa; clave: la de la casilla.",
        },
        MailPreset {
            name: "Gmail / Google Workspace",
            host: "smtp.gmail.com",
            port: 465,
            security: "tls",
            note: "Requiere verificación en dos pasos y una «contraseña de aplicación».",
        },
        MailPreset {
            name: "Outlook / Microsoft 365",
            host: "smtp.office365.com",
            port: 587,
            security: "starttls",
            note: "El administrador debe permitir SMTP autenticado en la casilla.",
        },
        MailPreset {
            name: "Zoho Mail",
            host: "smtp.zoho.com",
            port: 465,
            security: "tls",
            note: "Con verificación en dos pasos, usa una contraseña de aplicación.",
        },
    ]
}

/* ─────────────────────────────── Plantillas ─────────────────────────────── */

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MailTemplate {
    pub subject: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MailTemplates {
    pub envio: MailTemplate,
    pub cobro: MailTemplate,
    pub promocion: MailTemplate,
    /// Aviso de un pedido que el cliente retira en bodega (Mesa de pedidos).
    #[serde(default = "retiro_template")]
    pub retiro: MailTemplate,
}

fn retiro_template() -> MailTemplate {
    MailTemplate {
        subject: "Tu pedido está listo para retirar — {empresa}".into(),
        body: "Hola {cliente}:\n\nTu {pedido} está listo para retirar.\nProductos: {productos}\n\n{factura}\n\nCualquier duda, responde este correo.\n\nSaludos,\n{firma}".into(),
    }
}

impl Default for MailTemplates {
    fn default() -> Self {
        Self {
            envio: MailTemplate {
                subject: "Tu pedido va en camino — {empresa}".into(),
                body: "Hola {cliente}:\n\nTu {venta} fue despachado por {courier}.\nN° de orden de transporte: {seguimiento}\nSeguimiento: {enlace}\nProductos: {productos}\nDestino: {destino}\n\n{factura}\n\nCualquier duda, responde este correo.\n\nSaludos,\n{firma}".into(),
            },
            cobro: MailTemplate {
                subject: "Documentos pendientes de pago — {empresa}".into(),
                body: "Hola {cliente}:\n\nTe escribimos para recordarte los documentos pendientes de pago:\n\n{detalle}\n\nTotal pendiente: {total}{vencido}\n\n{pago}Si ya pagaste, por favor responde este correo con el comprobante y lo registramos. ¡Gracias!\n\nSaludos,\n{firma}".into(),
            },
            promocion: MailTemplate {
                subject: "Novedades de {empresa}".into(),
                body: "Hola {cliente}:\n\n(escribe aquí la promoción)\n\nSaludos,\n{firma}\n\nSi no quieres recibir más promociones, responde este correo con la palabra BAJA.".into(),
            },
            retiro: retiro_template(),
        }
    }
}

/// Reemplaza `{campo}` por su valor; los campos desconocidos quedan tal cual.
pub fn render(template: &str, vars: &[(&str, String)]) -> String {
    let mut out = template.to_string();
    for (k, v) in vars {
        out = out.replace(&format!("{{{k}}}"), v);
    }
    out
}

pub(crate) fn clp(minor: i64) -> String {
    let neg = minor < 0;
    let digits = minor.unsigned_abs().to_string();
    let mut s = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            s.push('.');
        }
        s.push(c);
    }
    format!("{}${s}", if neg { "-" } else { "" })
}

fn dmy(iso: &str) -> String {
    if iso.len() >= 10 {
        format!("{}-{}-{}", &iso[8..10], &iso[5..7], &iso[..4])
    } else {
        iso.to_string()
    }
}

/* ─────────────────────────────── Borradores y envío ─────────────────────────────── */

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct MailDraft {
    /// "prueba", "envio", "cobro", "promocion" u "otro".
    pub kind: String,
    pub to: String,
    pub subject: String,
    pub body: String,
    pub customer_uid: Option<String>,
    /// Envío o venta relacionada (número), para el registro.
    pub reference: Option<String>,
    /// Cotizaciones cuyo PDF emitido se adjunta (se lee de la carpeta de cotizaciones del negocio).
    pub quote_uids: Vec<String>,
    /// Documentos tributarios timbrados que se adjuntan, con el PDF que arma la interfaz.
    pub sii_pdfs: Vec<SiiPdfAttachment>,
    /// Documentos tributarios cuyo XML va para la casilla de intercambio del cliente (lo arma y lo
    /// firma NÚCLEO al enviar).
    pub sii_xmls: Vec<i64>,
    /// Archivos de las carpetas de documentos (carpeta y nombre): una ficha, un certificado.
    pub files: Vec<crate::doc_ops::DocPick>,
    /// Casilla desde la que sale; vacía = la principal. Solo casillas del negocio.
    pub from: Option<String>,
    /// Identificador del correo que se responde: el cliente lo ve dentro de la misma conversación.
    pub in_reply_to: Option<String>,
}

/// PDF de un documento tributario ya timbrado (la factura del pedido), en base64.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct SiiPdfAttachment {
    pub sii_doc_id: i64,
    pub pdf_base64: String,
}

/// Archivo adjunto de un correo. El tipo de contenido sale de la extensión del nombre.
#[derive(Debug, Clone)]
pub struct MailAttachment {
    pub name: String,
    pub data: Vec<u8>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MailLogRow {
    pub id: i64,
    pub kind: String,
    pub to_addr: String,
    pub subject: String,
    pub customer_name: Option<String>,
    pub reference: Option<String>,
    pub status: String,
    pub error: Option<String>,
    pub user_name: String,
    pub sent_at: String,
    /// Casilla desde la que salió (vacío en los registros anteriores a esta columna).
    pub from_addr: Option<String>,
}

/// Mensaje listo para salir (lo arma la sesión, lo envía el transporte).
#[derive(Debug, Clone)]
pub struct OutgoingMail {
    pub cfg: MailConfig,
    pub draft: MailDraft,
    pub customer_id: Option<i64>,
    pub attachments: Vec<MailAttachment>,
    /// Firma de quien lo envía: con HTML, el correo lleva también una versión HTML con esa firma.
    pub signature: Option<crate::mail_signature::Signature>,
}

pub trait MailTransport {
    fn send(&self, mail: &OutgoingMail) -> Result<(), String>;
}

/// Envío real por SMTP. El certificado del servidor se valida con el almacén de certificados del
/// sistema (en Windows, el mismo que usa el navegador): así funciona también cuando un antivirus o la
/// red de la oficina revisan las conexiones seguras con su propio certificado instalado en Windows.
pub struct SmtpMail;

fn mailbox(name: &str, email: &str) -> Result<lettre::message::Mailbox, String> {
    let addr: lettre::Address = email
        .trim()
        .parse()
        .map_err(|_| format!("dirección no válida: {email}"))?;
    Ok(lettre::message::Mailbox::new(
        Some(name.trim().to_string()).filter(|n| !n.is_empty()),
        addr,
    ))
}

impl MailTransport for SmtpMail {
    fn send(&self, m: &OutgoingMail) -> Result<(), String> {
        use lettre::message::header::ContentType;
        use lettre::transport::smtp::authentication::Credentials;
        use lettre::{Message, SmtpTransport, Transport};
        let c = &m.cfg;
        let mut b = Message::builder()
            .from(mailbox(&c.from_name, &c.from_email)?)
            .subject(m.draft.subject.clone());
        for to in split_addrs(&m.draft.to) {
            b = b.to(mailbox("", &to)?);
        }
        if !c.reply_to.trim().is_empty() {
            b = b.reply_to(mailbox("", &c.reply_to)?);
        }
        // Respuesta a un correo recibido: queda en la misma conversación del cliente.
        if let Some(id) = m
            .draft
            .in_reply_to
            .as_deref()
            .map(str::trim)
            .filter(|i| !i.is_empty())
        {
            let id = format!("<{}>", id.trim_matches(['<', '>']));
            b = b.in_reply_to(id.clone()).references(id);
        }
        if c.bcc_self {
            b = b.bcc(mailbox("", &c.from_email)?);
        }
        use lettre::message::{Attachment, MultiPart, SinglePart};
        // Con firma HTML el texto va en dos versiones: HTML (con la firma de logo) y texto.
        let html = m
            .signature
            .as_ref()
            .filter(|sig| !sig.html.trim().is_empty())
            .map(|sig| crate::mail_signature::body_html(&m.draft.body, sig));
        let msg = match (&html, m.attachments.is_empty()) {
            (None, true) => b.header(ContentType::TEXT_PLAIN).body(m.draft.body.clone()),
            (Some(h), true) => b.multipart(MultiPart::alternative_plain_html(
                m.draft.body.clone(),
                h.clone(),
            )),
            (_, false) => {
                let mut parts = match &html {
                    Some(h) => MultiPart::mixed().multipart(MultiPart::alternative_plain_html(
                        m.draft.body.clone(),
                        h.clone(),
                    )),
                    None => MultiPart::mixed().singlepart(SinglePart::plain(m.draft.body.clone())),
                };
                for a in &m.attachments {
                    let kind = ContentType::parse(crate::doc_ops::mime_of(&a.name))
                        .map_err(|e| format!("no se pudo armar el adjunto: {e}"))?;
                    parts = parts
                        .singlepart(Attachment::new(a.name.clone()).body(a.data.clone(), kind));
                }
                b.multipart(parts)
            }
        }
        .map_err(|e| format!("no se pudo armar el correo: {e}"))?;
        let builder = match c.security.as_str() {
            "tls" => SmtpTransport::relay(&c.host),
            "starttls" => SmtpTransport::starttls_relay(&c.host),
            _ => Ok(SmtpTransport::builder_dangerous(&c.host)),
        }
        .map_err(|e| format!("servidor no válido: {e}"))?;
        let user = if c.username.trim().is_empty() {
            c.from_email.clone()
        } else {
            c.username.clone()
        };
        let transport = builder
            .port(c.port)
            .credentials(Credentials::new(user, c.password.clone()))
            .timeout(Some(std::time::Duration::from_secs(30)))
            .build();
        transport.send(&msg).map(|_| ()).map_err(|e| {
            let t = e.to_string();
            let low = t.to_lowercase();
            if t.contains("535") || low.contains("authentication") {
                "el servidor rechazó el usuario o la clave (en Gmail/Outlook usa una contraseña de aplicación)".into()
            } else if low.contains("certificate") {
                format!(
                    "este computador no confía en el certificado del servidor de correo ({t}). Revisa el nombre del servidor; si un antivirus revisa las conexiones seguras, deja fuera a {} o el puerto {}",
                    c.host, c.port
                )
            } else {
                format!("no se pudo enviar: {t}")
            }
        })
    }
}

pub fn split_addrs(s: &str) -> Vec<String> {
    s.split([',', ';'])
        .map(|x| x.trim().to_string())
        .filter(|x| !x.is_empty())
        .collect()
}

pub(crate) fn valid_email(s: &str) -> bool {
    s.parse::<lettre::Address>().is_ok()
}

const KINDS: &[&str] = &["prueba", "envio", "cobro", "promocion", "otro", "informe"];
const MAX_ATTACHMENTS: usize = 5;
const MAX_ATTACHMENT_BYTES: usize = 15 * 1024 * 1024;
/// Lo que pueden pesar todos los adjuntos de un correo (los servidores cortan cerca de 25 MB).
const MAX_MAIL_BYTES: usize = 20 * 1024 * 1024;

impl CompanySession {
    fn mail_row(&self) -> AppResult<IntegrationRow> {
        Ok(
            idb::get(self.db.conn(), PROVIDER)?.unwrap_or(IntegrationRow {
                provider: PROVIDER.into(),
                config_json: "{}".into(),
                ..Default::default()
            }),
        )
    }

    pub(crate) fn mail_config(&self) -> AppResult<MailConfig> {
        Ok(serde_json::from_str(&self.mail_row()?.config_json).unwrap_or_default())
    }

    /// (¿hay casilla configurada?, ¿Claude puede enviar?) para quien solo necesita saber eso.
    pub(crate) fn mail_config_public(&self) -> AppResult<(bool, bool)> {
        let c = self.mail_config()?;
        Ok((c.configured(), c.agent_send))
    }

    /// Direcciones de correo del propio negocio, en minúsculas: la casilla principal, su usuario,
    /// «responder a», las otras casillas y el correo de «Mi negocio». Sirve para no confundirlas
    /// con el correo de un cliente (en un envío se suele anotar el propio para los avisos del
    /// courier).
    pub(crate) fn own_addresses(&self) -> AppResult<std::collections::BTreeSet<String>> {
        let c = self.mail_config()?;
        let stored = nucleo_db::core::get_setting(self.db.conn(), "negocio")?.unwrap_or_default();
        let business = stored["email"].as_str().unwrap_or("").to_string();
        Ok([c.from_email, c.reply_to, c.username, business]
            .into_iter()
            .chain(c.extra_inboxes.into_iter().map(|x| x.email))
            .map(|a| a.trim().to_lowercase())
            .filter(|a| a.contains('@'))
            .collect())
    }

    /// El correo, salvo que sea uno del propio negocio (entonces no hay correo del cliente).
    pub(crate) fn customer_email(&self, email: Option<String>) -> AppResult<Option<String>> {
        let Some(e) = email.filter(|e| !e.trim().is_empty()) else {
            return Ok(None);
        };
        let own = self.own_addresses()?;
        Ok(Some(e).filter(|e| !own.contains(&e.trim().to_lowercase())))
    }

    /// Rechaza anotar como correo de un cliente uno que es del propio negocio.
    pub(crate) fn reject_own_email(
        &self,
        email: Option<&str>,
        before: Option<&str>,
    ) -> AppResult<()> {
        let Some(e) = email
            .map(|e| e.trim().to_lowercase())
            .filter(|e| !e.is_empty())
        else {
            return Ok(());
        };
        // Una ficha que ya lo tenía se puede seguir editando; lo que no se puede es ponerlo.
        if before.is_some_and(|b| b.trim().to_lowercase() == e) {
            return Ok(());
        }
        if self.own_addresses()?.contains(&e) {
            return Err(AppError::Validation(format!(
                "«{e}» es un correo de tu propio negocio: anota el del cliente o deja el campo vacío"
            )));
        }
        Ok(())
    }

    /// Dirección de la casilla de la empresa (vacía si no está configurada).
    pub(crate) fn mail_from(&self) -> AppResult<String> {
        Ok(self.mail_config()?.from_email)
    }

    pub fn mail_status(&self) -> AppResult<MailStatus> {
        self.require("config.ver")?;
        let row = self.mail_row()?;
        let c: MailConfig = serde_json::from_str(&row.config_json).unwrap_or_default();
        Ok(MailStatus {
            configured: c.configured(),
            host: c.host.clone(),
            port: c.port,
            security: if c.security.is_empty() {
                "tls".into()
            } else {
                c.security.clone()
            },
            username: c.username.clone(),
            has_password: !c.password.is_empty(),
            from_name: c.from_name.clone(),
            from_email: c.from_email.clone(),
            reply_to: c.reply_to.clone(),
            bcc_self: c.bcc_self,
            agent_send: c.agent_send,
            imap_host: if c.imap_host.is_empty() {
                crate::inbox_ops::imap_default(&c.host)
            } else {
                c.imap_host.clone()
            },
            imap_port: if c.imap_port == 0 { 993 } else { c.imap_port },
            inbox_read: c.inbox_read,
            extra_inboxes: c
                .extra_inboxes
                .iter()
                .map(|x| ExtraInboxView {
                    email: x.email.clone(),
                    host: x.host.clone(),
                    port: if x.port == 0 { 993 } else { x.port },
                    username: x.username.clone(),
                    has_password: !x.password.is_empty(),
                    from_name: x.from_name.clone(),
                })
                .collect(),
            last_test_at: row.last_sync_at,
        })
    }

    /// Guarda la casilla de la empresa. La clave la escribe la persona; vacía conserva la guardada.
    pub fn mail_save(&mut self, s: &MailSetup) -> AppResult<MailStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        let host = s.host.trim().to_lowercase();
        if host.is_empty() || host.len() > 120 || host.contains(['/', ' ', ':']) {
            return Err(AppError::Validation(
                "escribe el servidor SMTP sin «https://» ni puerto (ej. smtp.titan.email)".into(),
            ));
        }
        let security = match s.security.as_str() {
            "tls" | "starttls" | "ninguna" => s.security.clone(),
            "" => "tls".into(),
            _ => {
                return Err(AppError::Validation(
                    "seguridad: tls, starttls o ninguna".into(),
                ));
            }
        };
        let port = s
            .port
            .unwrap_or(if security == "starttls" { 587 } else { 465 });
        if port == 0 {
            return Err(AppError::Validation("puerto no válido".into()));
        }
        let from = s.from_email.trim().to_lowercase();
        if !valid_email(&from) {
            return Err(AppError::Validation(
                "la dirección del remitente no es válida".into(),
            ));
        }
        let reply = s.reply_to.trim().to_lowercase();
        if !reply.is_empty() && !valid_email(&reply) {
            return Err(AppError::Validation(
                "la dirección de respuesta no es válida".into(),
            ));
        }
        let mut c = self.mail_config()?;
        c.host = host;
        c.port = port;
        c.security = security;
        c.username = s.username.trim().to_string();
        if !s.password.is_empty() {
            if s.password.len() > 200 {
                return Err(AppError::Validation("la clave es demasiado larga".into()));
            }
            c.password = s.password.clone();
        }
        if c.password.is_empty() {
            return Err(AppError::Validation(
                "falta la clave de la casilla (o la contraseña de aplicación)".into(),
            ));
        }
        c.from_name = s.from_name.trim().chars().take(80).collect();
        c.from_email = from.clone();
        c.reply_to = reply;
        c.bcc_self = s.bcc_self;
        // El permiso para que Claude envíe lo da (o lo quita) la persona, nunca el propio Claude.
        if self.via_agent() && s.agent_send != c.agent_send {
            return Err(AppError::Validation(
                "el permiso para que Claude envíe correos lo cambia la persona en Configuración → Integraciones → Correo".into(),
            ));
        }
        c.agent_send = s.agent_send;
        if self.via_agent() && s.inbox_read != c.inbox_read {
            return Err(AppError::Validation(
                "el permiso para leer la bandeja de entrada lo cambia la persona en Configuración → Integraciones → Correo".into(),
            ));
        }
        c.inbox_read = s.inbox_read;
        let imap = s.imap_host.trim().to_lowercase();
        if imap.len() > 120 || imap.contains(['/', ' ', ':']) {
            return Err(AppError::Validation(
                "escribe el servidor de lectura sin «https://» ni puerto (ej. imap.titan.email)"
                    .into(),
            ));
        }
        // Si es el que corresponde al de salida, no se guarda: así sigue al servidor si cambia.
        c.imap_host = if imap == crate::inbox_ops::imap_default(&c.host) {
            String::new()
        } else {
            imap
        };
        c.imap_port = s.imap_port.filter(|p| *p != 993).unwrap_or(0);
        let mut row = self.mail_row()?;
        row.config_json =
            serde_json::to_string(&c).map_err(|e| AppError::Validation(e.to_string()))?;
        row.account_name = Some(from.clone());
        if row.connected_at.is_none() {
            row.connected_at = Some(now_utc());
        }
        idb::upsert(self.db.conn(), &row, &now_utc())?;
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "integracion",
            PROVIDER,
            &format!("Configuró el correo de la empresa ({from})"),
            None,
        )?;
        self.mail_status()
    }

    /// Agrega o cambia una casilla adicional de solo lectura. Solo la persona: lleva una clave.
    pub fn mail_inbox_account_save(&mut self, a: &ExtraInbox) -> AppResult<MailStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(AppError::Validation(
                "las casillas de lectura las agrega la persona en Configuración → Integraciones → Correo".into(),
            ));
        }
        let email = a.email.trim().to_lowercase();
        if !valid_email(&email) {
            return Err(AppError::Validation(
                "la dirección de la casilla no es válida".into(),
            ));
        }
        let host = a.host.trim().to_lowercase();
        if host.len() > 120 || host.contains(['/', ' ', ':']) {
            return Err(AppError::Validation(
                "escribe el servidor de lectura sin «https://» ni puerto (ej. imap.titan.email)"
                    .into(),
            ));
        }
        if a.password.len() > 200 {
            return Err(AppError::Validation("la clave es demasiado larga".into()));
        }
        let mut c = self.mail_config()?;
        if !c.configured() {
            return Err(AppError::Validation(
                "configura primero la casilla principal del correo".into(),
            ));
        }
        if email == c.from_email {
            return Err(AppError::Validation(
                "esa es la casilla principal: ya se lee".into(),
            ));
        }
        let old = c.extra_inboxes.iter().position(|x| x.email == email);
        let password = if a.password.is_empty() {
            old.map(|i| c.extra_inboxes[i].password.clone())
                .unwrap_or_default()
        } else {
            a.password.clone()
        };
        if password.is_empty() {
            return Err(AppError::Validation(
                "falta la clave de esa casilla (o su contraseña de aplicación)".into(),
            ));
        }
        let item = ExtraInbox {
            email: email.clone(),
            host,
            port: if a.port == 993 { 0 } else { a.port },
            username: a.username.trim().to_string(),
            password,
            from_name: a.from_name.trim().chars().take(80).collect(),
        };
        match old {
            Some(i) => c.extra_inboxes[i] = item,
            None => {
                if c.extra_inboxes.len() >= MAX_EXTRA_INBOXES {
                    return Err(AppError::Validation(format!(
                        "hasta {MAX_EXTRA_INBOXES} casillas adicionales"
                    )));
                }
                c.extra_inboxes.push(item);
            }
        }
        self.mail_store_config(&c)?;
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "integracion",
            PROVIDER,
            &format!("Agregó la casilla {email}"),
            None,
        )?;
        self.mail_status()
    }

    /// Quita una casilla adicional de lectura.
    pub fn mail_inbox_account_delete(&mut self, email: &str) -> AppResult<MailStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(AppError::Validation(
                "las casillas de lectura las quita la persona en Configuración → Integraciones → Correo".into(),
            ));
        }
        let email = email.trim().to_lowercase();
        let mut c = self.mail_config()?;
        let before = c.extra_inboxes.len();
        c.extra_inboxes.retain(|x| x.email != email);
        if c.extra_inboxes.len() == before {
            return Err(AppError::Validation(
                "esa casilla no está en la lista".into(),
            ));
        }
        self.mail_store_config(&c)?;
        log(
            self.db.conn(),
            &user_audit,
            "delete",
            "integracion",
            PROVIDER,
            &format!("Quitó la casilla {email}"),
            None,
        )?;
        self.mail_status()
    }

    fn mail_store_config(&self, c: &MailConfig) -> AppResult<()> {
        let mut row = self.mail_row()?;
        row.config_json =
            serde_json::to_string(c).map_err(|e| AppError::Validation(e.to_string()))?;
        idb::upsert(self.db.conn(), &row, &now_utc())?;
        Ok(())
    }

    pub fn mail_disconnect(&mut self) -> AppResult<MailStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        self.db
            .conn()
            .execute("DELETE FROM integrations WHERE provider = ?1", [PROVIDER])?;
        log(
            self.db.conn(),
            &user_audit,
            "delete",
            "integracion",
            PROVIDER,
            "Quitó el correo de la empresa",
            None,
        )?;
        self.mail_status()
    }

    pub fn mail_templates(&self) -> AppResult<MailTemplates> {
        self.require("ventas.ver")?;
        Ok(dbcore::get_setting(self.db.conn(), TEMPLATES_KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    pub fn mail_save_templates(&mut self, t: &MailTemplates) -> AppResult<MailTemplates> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        for m in [&t.envio, &t.cobro, &t.promocion, &t.retiro] {
            if m.subject.trim().is_empty() || m.body.trim().is_empty() {
                return Err(AppError::Validation(
                    "cada plantilla necesita asunto y texto".into(),
                ));
            }
            if m.subject.len() > 200 || m.body.len() > 20_000 {
                return Err(AppError::Validation(
                    "la plantilla es demasiado larga".into(),
                ));
            }
        }
        dbcore::set_setting(
            self.db.conn(),
            TEMPLATES_KEY,
            &serde_json::to_value(t).map_err(|e| AppError::Validation(e.to_string()))?,
        )?;
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "integracion",
            PROVIDER,
            "Cambió las plantillas de correo",
            None,
        )?;
        self.mail_templates()
    }

    pub(crate) fn mail_firma(&self) -> AppResult<(String, String)> {
        let b = self.business()?;
        let empresa = b
            .legal_name
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or(b.name.clone());
        // La firma de texto de quien escribe, si tiene una propia (Configuración → Correo → Firmas).
        if let Some(sig) = self.my_signature()?.filter(|s| !s.text.trim().is_empty()) {
            return Ok((empresa, sig.text.trim().to_string()));
        }
        let mut firma = vec![b.name.clone()];
        if let Some(p) = b.phone.filter(|s| !s.is_empty()) {
            firma.push(p);
        }
        if let Some(e) = b.email.filter(|s| !s.is_empty()) {
            firma.push(e);
        }
        Ok((empresa, firma.join("\n")))
    }

    /// Borrador del aviso de despacho de un envío.
    pub fn mail_draft_shipment(&self, shipment_uid: &str) -> AppResult<MailDraft> {
        self.require("ventas.ver")?;
        let s = self
            .shipments(None)?
            .into_iter()
            .find(|x| x.uid == shipment_uid)
            .ok_or_else(|| AppError::NotFound("el envío".into()))?;
        let to = match s.customer_uid.as_deref() {
            Some(u) => customers::by_uid(self.db.conn(), u)?
                .and_then(|c| c.email)
                .unwrap_or_default(),
            None => String::new(),
        };
        let (empresa, firma) = self.mail_firma()?;
        let nombre = [s.first_name.clone(), s.last_name.clone()]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" ");
        let cliente = s
            .customer_name
            .clone()
            .filter(|n| !n.is_empty())
            .unwrap_or(nombre);
        let destino = [s.address.clone(), s.commune.clone(), s.city.clone()]
            .into_iter()
            .flatten()
            .filter(|x| !x.is_empty())
            .collect::<Vec<_>>()
            .join(", ");
        let t = self.mail_templates()?.envio;
        let vars = [
            ("cliente", cliente),
            ("empresa", empresa),
            (
                "venta",
                s.sale_number.clone().unwrap_or_else(|| s.number.clone()),
            ),
            (
                "courier",
                s.carrier.clone().unwrap_or_else(|| "el courier".into()),
            ),
            (
                "seguimiento",
                s.tracking
                    .clone()
                    .unwrap_or_else(|| "(por informar)".into()),
            ),
            (
                "destino",
                if destino.is_empty() {
                    "—".into()
                } else {
                    destino
                },
            ),
            ("firma", firma),
        ];
        Ok(MailDraft {
            kind: "envio".into(),
            to,
            subject: render(&t.subject, &vars),
            body: render(&t.body, &vars),
            customer_uid: s.customer_uid.clone(),
            reference: Some(s.number.clone()),
            quote_uids: Vec::new(),
            sii_pdfs: Vec::new(),
            ..Default::default()
        })
    }

    /// Borrador del recordatorio de cobro con todo lo que el cliente debe.
    pub fn mail_draft_collection(&self, customer_uid: &str) -> AppResult<MailDraft> {
        self.require("ventas.ver")?;
        let c = customers::by_uid(self.db.conn(), customer_uid)?
            .ok_or_else(|| AppError::NotFound("el cliente".into()))?;
        let today: String =
            self.db
                .conn()
                .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))?;
        let mut st = self.db.conn().prepare(
            "SELECT number, issue_date, due_date, total_minor - paid_minor FROM sales
             WHERE customer_id = ?1 AND commercial_state IN ('efectuada', 'cerrada') AND payment_state <> 'pagada'
               AND total_minor > paid_minor
             ORDER BY COALESCE(due_date, issue_date), id",
        )?;
        let rows: Vec<(String, String, Option<String>, i64)> = st
            .query_map([c.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect::<Result<_, _>>()?;
        if rows.is_empty() {
            return Err(AppError::Validation(format!(
                "{} no tiene documentos pendientes de pago",
                c.name
            )));
        }
        let mut total = 0;
        let mut vencido = 0;
        let mut lines = Vec::new();
        for (num, fecha, vence, saldo) in &rows {
            total += saldo;
            let atrasado = vence.as_deref().is_some_and(|v| v < today.as_str());
            if atrasado {
                vencido += saldo;
            }
            lines.push(format!(
                "• {num} del {} — {}{}",
                dmy(fecha),
                clp(*saldo),
                match vence {
                    Some(v) if atrasado => format!(" (venció el {})", dmy(v)),
                    Some(v) => format!(" (vence el {})", dmy(v)),
                    None => String::new(),
                }
            ));
        }
        let (empresa, firma) = self.mail_firma()?;
        let mut t = self.mail_templates()?.cobro;
        // Cómo pagar: los datos de transferencia y el enlace de tarjeta que el negocio muestra en sus
        // cotizaciones. Una plantilla antigua sin «{pago}» los recibe al final.
        let pago = crate::quote_doc_ops::payment_block(self.db.conn())?;
        if !t.body.contains("{pago}") && !pago.is_empty() {
            t.body.push_str("\n\n{pago}");
        }
        let vars = [
            ("cliente", c.name.clone()),
            ("empresa", empresa),
            ("pago", pago),
            ("detalle", lines.join("\n")),
            ("total", clp(total)),
            (
                "vencido",
                if vencido > 0 {
                    format!(" (vencido: {})", clp(vencido))
                } else {
                    String::new()
                },
            ),
            ("firma", firma),
        ];
        Ok(MailDraft {
            kind: "cobro".into(),
            to: c.email.clone().unwrap_or_default(),
            subject: render(&t.subject, &vars),
            body: render(&t.body, &vars).trim_end().to_string(),
            customer_uid: Some(c.uid.clone()),
            reference: Some(
                rows.iter()
                    .map(|r| r.0.as_str())
                    .take(6)
                    .collect::<Vec<_>>()
                    .join(", "),
            ),
            quote_uids: Vec::new(),
            sii_pdfs: Vec::new(),
            ..Default::default()
        })
    }

    /// Borrador de promoción para un cliente.
    pub fn mail_draft_promotion(&self, customer_uid: &str) -> AppResult<MailDraft> {
        self.require("ventas.ver")?;
        let c = customers::by_uid(self.db.conn(), customer_uid)?
            .ok_or_else(|| AppError::NotFound("el cliente".into()))?;
        let (empresa, firma) = self.mail_firma()?;
        let t = self.mail_templates()?.promocion;
        let vars = [
            ("cliente", c.name.clone()),
            ("empresa", empresa),
            ("firma", firma),
        ];
        Ok(MailDraft {
            kind: "promocion".into(),
            to: c.email.clone().unwrap_or_default(),
            subject: render(&t.subject, &vars),
            body: render(&t.body, &vars),
            customer_uid: Some(c.uid.clone()),
            reference: None,
            quote_uids: Vec::new(),
            sii_pdfs: Vec::new(),
            ..Default::default()
        })
    }

    /// Correo de prueba a la propia casilla (o a otra dirección).
    pub fn mail_test_plan(&self, to: Option<&str>) -> AppResult<OutgoingMail> {
        self.require("config.editar")?;
        let cfg = self.mail_config()?;
        let (empresa, firma) = self.mail_firma()?;
        let to = to
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(String::from)
            .unwrap_or(cfg.from_email.clone());
        let draft = MailDraft {
            kind: "prueba".into(),
            to,
            subject: format!("Prueba de correo desde NÚCLEO — {empresa}"),
            body: format!(
                "Este es un correo de prueba enviado desde NÚCLEO ERP.\nSi lo recibes, el correo de la empresa quedó bien configurado.\n\n{firma}"
            ),
            ..Default::default()
        };
        self.mail_plan(&draft)
    }

    /// Valida el borrador y lo deja listo para enviar (la persona ya lo revisó). Si lo pide el
    /// agente y la política del negocio pregunta por los correos, exige la aprobación de la
    /// persona para este mismo correo (`agent_policy.rs`).
    pub fn mail_plan(&self, d: &MailDraft) -> AppResult<OutgoingMail> {
        // Primero lo propio del correo (permisos, casilla, adjuntos): la aprobación se pide solo
        // por algo que de verdad puede salir.
        let out = self.mail_plan_ungated(d)?;
        self.out_gate("correo", &crate::agent_policy::mail_out_hash(d))?;
        Ok(out)
    }

    /// Revisa el correo igual que [`Self::mail_plan`], sin exigir la aprobación: para saber si
    /// vale la pena preguntarle a la persona.
    pub fn mail_check(&self, d: &MailDraft) -> AppResult<()> {
        self.mail_plan_ungated(d).map(|_| ())
    }

    /// Igual que [`Self::mail_plan`], sin la compuerta de salida: para lo que ya tiene su propia
    /// aprobación (una tanda de cobranza, un paso aprobado de una misión).
    pub(crate) fn mail_plan_ungated(&self, d: &MailDraft) -> AppResult<OutgoingMail> {
        self.require("ventas.ver")?;
        let cfg = self.mail_config()?;
        if !cfg.configured() {
            return Err(AppError::Validation("configura primero el correo de la empresa (Configuración → Integraciones → Correo)".into()));
        }
        if self.via_agent() && !cfg.agent_send {
            return Err(AppError::Validation(
                "Claude no tiene permiso para enviar correos en este negocio. La persona lo activa en Configuración → Integraciones → Correo («Permitir que Claude envíe los correos que le pidas»); mientras tanto, muéstrale el texto para que lo envíe ella".into(),
            ));
        }
        if !KINDS.contains(&d.kind.as_str()) {
            return Err(AppError::Validation("tipo de correo no válido".into()));
        }
        let cfg = cfg.sending_from(d.from.as_deref())?;
        if d.in_reply_to
            .as_deref()
            .is_some_and(|i| i.len() > 400 || i.chars().any(|c| c.is_control() || c == ' '))
        {
            return Err(AppError::Validation(
                "el identificador del correo que se responde no es válido".into(),
            ));
        }
        let to = split_addrs(&d.to);
        if to.is_empty() {
            return Err(AppError::Validation(
                "falta el destinatario (el cliente no tiene correo en su ficha)".into(),
            ));
        }
        if to.len() > 10 {
            return Err(AppError::Validation(
                "hasta 10 destinatarios por correo".into(),
            ));
        }
        if let Some(bad) = to.iter().find(|a| !valid_email(a)) {
            return Err(AppError::Validation(format!("dirección no válida: {bad}")));
        }
        if d.subject.trim().is_empty() || d.body.trim().is_empty() {
            return Err(AppError::Validation(
                "el correo necesita asunto y texto".into(),
            ));
        }
        if d.body.len() > 100_000 {
            return Err(AppError::Validation("el texto es demasiado largo".into()));
        }
        self.outreach_check(&to, &d.body)?;
        let customer_id = match d.customer_uid.as_deref().filter(|u| !u.is_empty()) {
            Some(u) => Some(
                customers::by_uid(self.db.conn(), u)?
                    .ok_or_else(|| AppError::NotFound("el cliente".into()))?
                    .id,
            ),
            None => None,
        };
        // Adjuntos: el PDF ya emitido de cotizaciones, documentos del SII de este negocio y archivos
        // de las carpetas de documentos (por carpeta y nombre; nunca una ruta cualquiera).
        if d.quote_uids.len() > MAX_ATTACHMENTS {
            return Err(AppError::Validation(format!(
                "hasta {MAX_ATTACHMENTS} cotizaciones adjuntas por correo"
            )));
        }
        let mut attachments = Vec::new();
        let mut numbers = Vec::new();
        for uid in &d.quote_uids {
            let (number, path) = self.quote_pdf_path(uid)?;
            let data = std::fs::read(&path).map_err(|_| {
                AppError::Validation(format!(
                    "la cotización {number} aún no tiene su PDF en la carpeta: emítela primero («Emitir documento»)"
                ))
            })?;
            if !data.starts_with(b"%PDF-") || data.len() > MAX_ATTACHMENT_BYTES {
                return Err(AppError::Validation(format!(
                    "el PDF de la cotización {number} no se puede adjuntar: vuelve a emitirla"
                )));
            }
            attachments.push(MailAttachment {
                name: format!("{number}.pdf"),
                data,
            });
            numbers.push(number);
        }
        // Documentos del SII: solo los de este negocio y, si el correo va a un cliente, los suyos.
        if d.quote_uids.len() + d.sii_pdfs.len() + d.sii_xmls.len() + d.files.len()
            > MAX_ATTACHMENTS
        {
            return Err(AppError::Validation(format!(
                "hasta {MAX_ATTACHMENTS} adjuntos por correo"
            )));
        }
        for a in &d.sii_pdfs {
            let doc: Option<(i64, i64, Option<i64>)> = self
                .db
                .conn()
                .query_row(
                    "SELECT d.tipo, d.folio, s.customer_id FROM sii_documents d
                     LEFT JOIN sales s ON s.id = d.sale_id WHERE d.id = ?1",
                    [a.sii_doc_id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let (tipo, folio, doc_customer) =
                doc.ok_or_else(|| AppError::NotFound("el documento tributario".into()))?;
            if customer_id.is_some() && doc_customer.is_some() && doc_customer != customer_id {
                return Err(AppError::Validation(format!(
                    "el documento {tipo}-{folio} es de otro cliente: no se adjunta"
                )));
            }
            let data = data_encoding::BASE64
                .decode(a.pdf_base64.trim().as_bytes())
                .map_err(|_| {
                    AppError::Validation("el PDF llegó dañado: vuelve a generarlo".into())
                })?;
            if !data.starts_with(b"%PDF-") || data.len() > MAX_ATTACHMENT_BYTES {
                return Err(AppError::Validation(format!(
                    "el PDF del documento {tipo}-{folio} no es válido: vuelve a generarlo"
                )));
            }
            let name = format!("{} {folio}.pdf", crate::desk_ops::doc_short_name(tipo));
            numbers.push(name.trim_end_matches(".pdf").to_string());
            attachments.push(MailAttachment { name, data });
        }
        for id in &d.sii_xmls {
            let (name, data) = self.sii_client_envelope(*id)?;
            numbers.push(name.trim_end_matches(".xml").to_string());
            attachments.push(MailAttachment { name, data });
        }
        for pick in &d.files {
            let (file, data) = self.doc_read(pick)?;
            if attachments.iter().any(|a| a.name == file.name) {
                return Err(AppError::Validation(format!(
                    "hay dos adjuntos llamados {}: envíalos en correos separados",
                    file.name
                )));
            }
            numbers.push(file.name.clone());
            attachments.push(MailAttachment {
                name: file.name,
                data,
            });
        }
        let total: usize = attachments.iter().map(|a| a.data.len()).sum();
        if total > MAX_MAIL_BYTES {
            return Err(AppError::Validation(format!(
                "los adjuntos pesan más de {} MB entre todos: envíalos en correos separados",
                MAX_MAIL_BYTES / 1024 / 1024
            )));
        }
        let reference = d
            .reference
            .clone()
            .filter(|r| !r.trim().is_empty())
            .or_else(|| Some(numbers.join(", ")).filter(|n| !n.is_empty()));
        Ok(OutgoingMail {
            cfg,
            draft: MailDraft {
                to: to.join(", "),
                reference,
                ..d.clone()
            },
            customer_id,
            attachments,
            signature: self.my_signature()?,
        })
    }

    /// Registra el resultado del envío (enviado o fallido) y la auditoría.
    pub fn mail_record(
        &mut self,
        m: &OutgoingMail,
        result: &Result<(), String>,
    ) -> AppResult<MailLogRow> {
        let user = self.actor_name()?;
        // La aprobación de la persona vale para un envío: salga o no, no sirve para otro.
        self.out_used("correo", &crate::agent_policy::mail_out_hash(&m.draft))?;
        self.mail_record_as(m, result, &user)
    }

    /// Igual que [`Self::mail_record`], con el nombre que queda en el registro (los envíos
    /// programados quedan como «usuario (programado)»).
    pub(crate) fn mail_record_as(
        &mut self,
        m: &OutgoingMail,
        result: &Result<(), String>,
        user: &str,
    ) -> AppResult<MailLogRow> {
        let user = user.to_string();
        let now = now_utc();
        let (status, error) = match result {
            Ok(()) => ("enviado", None),
            Err(e) => ("fallido", Some(e.clone())),
        };
        self.db.conn().execute(
            "INSERT INTO email_log (kind, to_addr, subject, customer_id, ref, status, error, user_name, sent_at, from_addr)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![m.draft.kind, m.draft.to, m.draft.subject, m.customer_id, m.draft.reference, status, error, user, now, m.cfg.from_email],
        )?;
        let id = self.db.conn().last_insert_rowid();
        if result.is_ok() {
            if m.draft.kind == "prueba" {
                let mut row = self.mail_row()?;
                row.last_sync_at = Some(now.clone());
                idb::upsert(self.db.conn(), &row, &now)?;
            }
            log(
                self.db.conn(),
                &user,
                "create",
                "correo",
                &id.to_string(),
                &format!(
                    "Envió el correo «{}» a {} desde {}",
                    m.draft.subject, m.draft.to, m.cfg.from_email
                ),
                None,
            )?;
            self.sii_xml_sent(&m.draft.sii_xmls, &m.draft.to)?;
            self.outreach_sent(&m.draft.to)?;
        }
        self.mail_log_where("WHERE e.id = ?1", params![id], 1)?
            .pop()
            .ok_or_else(|| AppError::NotFound("el registro".into()))
    }

    fn mail_log_where(
        &self,
        filter: &str,
        p: impl rusqlite::Params,
        limit: i64,
    ) -> AppResult<Vec<MailLogRow>> {
        let sql = format!(
            "SELECT e.id, e.kind, e.to_addr, e.subject, c.name, e.ref, e.status, e.error, e.user_name, e.sent_at, e.from_addr
             FROM email_log e LEFT JOIN customers c ON c.id = e.customer_id {filter} ORDER BY e.id DESC LIMIT {limit}"
        );
        let mut st = self.db.conn().prepare(&sql)?;
        let rows = st.query_map(p, |r| {
            Ok(MailLogRow {
                id: r.get(0)?,
                kind: r.get(1)?,
                to_addr: r.get(2)?,
                subject: r.get(3)?,
                customer_name: r.get(4)?,
                reference: r.get(5)?,
                status: r.get(6)?,
                error: r.get(7)?,
                user_name: r.get(8)?,
                sent_at: r.get(9)?,
                from_addr: r.get(10)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Correos enviados (todos o los de un cliente).
    pub fn mail_log(
        &self,
        customer_uid: Option<&str>,
        limit: Option<i64>,
    ) -> AppResult<Vec<MailLogRow>> {
        self.require("ventas.ver")?;
        let limit = limit.unwrap_or(100).clamp(1, 1000);
        match customer_uid.filter(|u| !u.is_empty()) {
            None => self.mail_log_where("", [], limit),
            Some(u) => {
                let id: Option<i64> = self
                    .db
                    .conn()
                    .query_row("SELECT id FROM customers WHERE uid = ?1", [u], |r| r.get(0))
                    .optional()?;
                let id = id.ok_or_else(|| AppError::NotFound("el cliente".into()))?;
                self.mail_log_where("WHERE e.customer_id = ?1", params![id], limit)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plantillas_y_formatos() {
        assert_eq!(
            render("Hola {cliente}, {otro}", &[("cliente", "Ana".into())]),
            "Hola Ana, {otro}"
        );
        assert_eq!(clp(1234567), "$1.234.567");
        assert_eq!(clp(500), "$500");
        assert_eq!(dmy("2026-11-22"), "22-11-2026");
        assert_eq!(split_addrs("a@b.cl; c@d.cl ,"), vec!["a@b.cl", "c@d.cl"]);
        assert!(valid_email("ventas@datalogger.cl") && !valid_email("ventas@"));
    }
}
