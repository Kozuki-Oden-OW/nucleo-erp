//! WhatsApp de la empresa (docs/INTEGRACIONES.md, I9): se usa en **WhatsApp Web dentro del Navegador
//! de NÚCLEO** (`https://web.whatsapp.com/`), vinculado una sola vez con el código QR desde el
//! teléfono, igual que en cualquier navegador. No hay puente ni servicio aparte, y no es la API de
//! Meta.
//!
//! NÚCLEO no guarda las conversaciones: las herramientas leen la página en el momento. Aquí vive lo
//! que decide la persona —el permiso para que Claude envíe y los números con los que no debe
//! tratar—, la revisión de cada mensaje antes de escribirlo en la página y el registro de lo
//! enviado. Escribir y pulsar «Enviar» lo hace el navegador (preparar → escribir → registrar).

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::integrations::{self as idb, IntegrationRow};
use nucleo_db::now_utc;
use serde::{Deserialize, Serialize};

pub const PROVIDER: &str = "whatsapp";
/// Dirección de WhatsApp Web: la única que abren las herramientas de WhatsApp.
pub const WEB_URL: &str = "https://web.whatsapp.com/";
const MAX_TEXT: usize = 4000;
const MAX_FILE_BYTES: usize = 15 * 1024 * 1024;

/* ─────────────────────────────── Configuración ─────────────────────────────── */

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct WspConfig {
    /// El dueño permite que Claude envíe los mensajes que él aprueba (apagado de fábrica).
    pub agent_send: bool,
    /// Chats con los que las herramientas de WhatsApp no tratan (familia, personales): el teléfono
    /// en dígitos o, si el contacto está guardado, su nombre tal como aparece en WhatsApp.
    pub ignore: Vec<String>,
}

/// Lo que ve la interfaz.
#[derive(Debug, Clone, Serialize)]
pub struct WspStatus {
    pub agent_send: bool,
    pub ignore: Vec<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct WspSetup {
    pub agent_send: bool,
    pub ignore: Vec<String>,
}

/* ─────────────────────────────── Mensajes ─────────────────────────────── */

/// Mensaje a enviar: a un chat (el nombre o el teléfono con que aparece en WhatsApp) o a un
/// teléfono; con texto y, si se pide, cotizaciones en PDF.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct WspDraft {
    pub chat: String,
    pub telefono: String,
    pub texto: String,
    pub quote_uids: Vec<String>,
    /// Archivos de las carpetas de documentos (carpeta y nombre).
    pub files: Vec<crate::doc_ops::DocPick>,
}

/// Mensaje revisado y listo para escribirse en WhatsApp Web.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct WspPlan {
    /// Cómo buscar el chat en WhatsApp Web: el nombre del contacto o el teléfono.
    pub destino: String,
    /// Teléfono del destinatario en dígitos, cuando se conoce.
    pub telefono: String,
    pub texto: String,
    /// Nombres de los archivos por adjuntar (para mostrar y registrar).
    pub archivos: Vec<String>,
    /// Dónde está cada uno: carpeta y nombre, en el mismo orden que `archivos`.
    pub adjuntos: Vec<crate::doc_ops::DocPick>,
    /// Números de las cotizaciones adjuntas, para el registro.
    pub referencia: String,
}

fn digits(s: &str) -> String {
    s.chars().filter(char::is_ascii_digit).collect()
}

/// Los dígitos de un teléfono, si el texto es un teléfono y nada más («+56 9 1234 5678»).
fn phone_of(s: &str) -> Option<String> {
    let t = s.trim();
    let only_phone = !t.is_empty()
        && t.chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '+' | ' ' | '-' | '(' | ')' | '.'));
    let d = digits(t);
    (only_phone && d.len() >= 8).then_some(d)
}

fn is_number(entry: &str) -> bool {
    !entry.is_empty() && entry.chars().all(|c| c.is_ascii_digit())
}

fn same_name(a: &str, b: &str) -> bool {
    let n = |t: &str| {
        t.split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
    };
    !n(a).is_empty() && n(a) == n(b)
}

/// ¿Ese chat está excluido? Un número calza aunque venga sin el código de país («9 7777 7777» y
/// «+56 9 7777 7777»); un contacto guardado, por su nombre.
fn ignored(ignore: &[String], phone: &str, name: &str) -> bool {
    let d = digits(phone);
    let by_phone = d.len() >= 8
        && ignore
            .iter()
            .filter(|n| is_number(n))
            .any(|n| n == &d || n.ends_with(&d) || d.ends_with(n.as_str()));
    by_phone
        || ignore
            .iter()
            .filter(|n| !is_number(n))
            .any(|n| same_name(n, name))
}

/* ─────────────────────────────── Sesión ─────────────────────────────── */

impl CompanySession {
    fn wsp_row(&self) -> AppResult<IntegrationRow> {
        Ok(
            idb::get(self.db.conn(), PROVIDER)?.unwrap_or(IntegrationRow {
                provider: PROVIDER.into(),
                config_json: "{}".into(),
                ..Default::default()
            }),
        )
    }

    fn wsp_config(&self) -> AppResult<WspConfig> {
        Ok(serde_json::from_str(&self.wsp_row()?.config_json).unwrap_or_default())
    }

    /// El permiso de envío y los números excluidos. Lo consultan la pantalla de configuración y las
    /// herramientas de WhatsApp, que no muestran ni abren los chats de esos números.
    pub fn wsp_status(&self) -> AppResult<WspStatus> {
        self.require("ventas.ver")?;
        let c = self.wsp_config()?;
        Ok(WspStatus {
            agent_send: c.agent_send,
            ignore: c.ignore,
        })
    }

    /// Guarda el permiso para que Claude envíe y los números excluidos. Lo decide la persona.
    pub fn wsp_save(&mut self, s: &WspSetup) -> AppResult<WspStatus> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        let mut ignore = Vec::new();
        for n in &s.ignore {
            let t = n.split_whitespace().collect::<Vec<_>>().join(" ");
            if t.is_empty() {
                continue;
            }
            let entry = if t.chars().any(char::is_alphabetic) {
                // Un contacto guardado: su nombre, tal como aparece en WhatsApp.
                if t.chars().count() > 60 {
                    return Err(AppError::Validation(format!(
                        "«{t}» es demasiado largo para ser el nombre de un chat"
                    )));
                }
                t
            } else {
                let d = digits(&t);
                if d.len() < 8 || d.len() > 15 {
                    return Err(AppError::Validation(format!(
                        "«{t}» no parece un teléfono: escríbelo con código de país, por ejemplo +56 9 1234 5678, o escribe el nombre del contacto"
                    )));
                }
                d
            };
            if !ignore.contains(&entry) {
                ignore.push(entry);
            }
        }
        if ignore.len() > 200 {
            return Err(AppError::Validation("hasta 200 chats excluidos".into()));
        }
        let mut c = self.wsp_config()?;
        // Lo que Claude puede enviar y con quién no trata lo decide la persona, nunca el propio Claude.
        if self.via_agent() && (s.agent_send != c.agent_send || ignore != c.ignore) {
            return Err(AppError::Validation(
                "los chats excluidos y el permiso para que Claude envíe por WhatsApp los cambia la persona en Configuración → Integraciones → WhatsApp".into(),
            ));
        }
        c.agent_send = s.agent_send;
        c.ignore = ignore;
        let mut row = self.wsp_row()?;
        row.config_json =
            serde_json::to_string(&c).map_err(|e| AppError::Validation(e.to_string()))?;
        row.account_name = None;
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
            &format!(
                "Configuró WhatsApp (Claude {} enviar; {} chats excluidos)",
                if c.agent_send { "puede" } else { "no puede" },
                c.ignore.len()
            ),
            None,
        )?;
        self.wsp_status()
    }

    /// Revisa el mensaje antes de escribirlo en WhatsApp Web (la persona ya aprobó el texto): el
    /// permiso de Claude, el destinatario, el largo y que cada cotización tenga su PDF emitido.
    pub fn wsp_plan(&self, d: &WspDraft) -> AppResult<WspPlan> {
        self.wsp_plan_with(d, true)
    }

    /// Revisa el mensaje igual que [`Self::wsp_plan`], sin exigir ni gastar la aprobación: para
    /// saber si vale la pena preguntarle a la persona.
    pub fn wsp_check(&self, d: &WspDraft) -> AppResult<()> {
        self.wsp_plan_with(d, false).map(|_| ())
    }

    fn wsp_plan_with(&self, d: &WspDraft, gate: bool) -> AppResult<WspPlan> {
        self.require("ventas.crear")?;
        // Si lo pide el agente y la política pregunta por WhatsApp, sale solo con el «sí» de la
        // persona para este mismo mensaje.
        let approval = crate::agent_policy::wsp_out_hash(d);
        let cfg = self.wsp_config()?;
        if self.via_agent() && !cfg.agent_send {
            return Err(AppError::Validation(
                "Claude no tiene permiso para enviar mensajes de WhatsApp en este negocio. La persona lo activa en Configuración → Integraciones → WhatsApp («Permitir que Claude envíe los mensajes que apruebes»); mientras tanto, muéstrale el texto para que lo envíe ella".into(),
            ));
        }
        let chat = d.chat.split_whitespace().collect::<Vec<_>>().join(" ");
        let typed_phone = digits(&d.telefono);
        if chat.is_empty() && typed_phone.is_empty() {
            return Err(AppError::Validation(
                "indica el chat (como aparece en WhatsApp) o el teléfono del destinatario".into(),
            ));
        }
        if !d.telefono.trim().is_empty() && (typed_phone.len() < 8 || typed_phone.len() > 15) {
            return Err(AppError::Validation(
                "el teléfono debe ir con código de país, por ejemplo +56 9 1234 5678".into(),
            ));
        }
        if chat.chars().count() > 120 {
            return Err(AppError::Validation(
                "el nombre del chat es demasiado largo".into(),
            ));
        }
        let phone = if typed_phone.is_empty() {
            phone_of(&chat).unwrap_or_default()
        } else {
            typed_phone
        };
        if ignored(&cfg.ignore, &phone, &chat) {
            return Err(AppError::Validation(
                "ese chat está excluido en Configuración → Integraciones → WhatsApp".into(),
            ));
        }
        if d.texto.trim().is_empty() && d.quote_uids.is_empty() && d.files.is_empty() {
            return Err(AppError::Validation("falta el texto del mensaje".into()));
        }
        if d.texto.chars().count() > MAX_TEXT {
            return Err(AppError::Validation(
                "el mensaje es demasiado largo (máximo 4.000 caracteres)".into(),
            ));
        }
        if d.quote_uids.len() + d.files.len() > 3 {
            return Err(AppError::Validation("hasta 3 archivos por mensaje".into()));
        }
        let mut picks = Vec::new();
        let mut files = Vec::new();
        let mut numbers = Vec::new();
        for uid in &d.quote_uids {
            let (number, path) = self.quote_pdf_path(uid)?;
            let data = std::fs::read(&path).map_err(|_| {
                AppError::Validation(format!(
                    "la cotización {number} aún no tiene su PDF en la carpeta: emítela primero («Emitir documento»)"
                ))
            })?;
            if !data.starts_with(b"%PDF-") || data.len() > MAX_FILE_BYTES {
                return Err(AppError::Validation(format!(
                    "el PDF de la cotización {number} no se puede adjuntar: vuelve a emitirla"
                )));
            }
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| format!("{number}.pdf"));
            picks.push(crate::doc_ops::DocPick {
                folder: "cotizaciones".into(),
                file: name.clone(),
            });
            files.push(name);
            numbers.push(number);
        }
        for pick in &d.files {
            let file = self.doc_find(pick)?;
            if files.contains(&file.name) {
                return Err(AppError::Validation(format!(
                    "hay dos archivos llamados {}: envíalos en mensajes separados",
                    file.name
                )));
            }
            picks.push(crate::doc_ops::DocPick {
                folder: file.folder.clone(),
                file: file.rel.clone(),
            });
            numbers.push(file.name.clone());
            files.push(file.name);
        }
        // Ya validado: recién aquí se exige la aprobación, y sirve para este mensaje y no otro.
        if gate {
            self.out_gate("whatsapp", &approval)?;
            self.out_used("whatsapp", &approval)?;
        }
        Ok(WspPlan {
            destino: if chat.is_empty() {
                format!("+{phone}")
            } else {
                chat
            },
            telefono: phone,
            texto: d.texto.trim().to_string(),
            archivos: files,
            adjuntos: picks,
            referencia: numbers.join(", "),
        })
    }

    /// Deja en la auditoría lo que se envió por WhatsApp Web (o que no se pudo) y por quién.
    pub fn wsp_record(&mut self, m: &WspPlan, sent: bool, detail: &str) -> AppResult<()> {
        self.require("ventas.crear")?;
        let user = self.actor_name()?;
        let to: String = m.destino.chars().take(120).collect();
        let preview: String = m.texto.chars().take(120).collect();
        let what = if sent {
            format!(
                "Envió por WhatsApp a {to}: «{preview}»{}",
                if m.referencia.is_empty() {
                    String::new()
                } else {
                    format!(" con {}", m.referencia)
                }
            )
        } else {
            let why: String = detail.chars().take(200).collect();
            format!("No se pudo enviar por WhatsApp a {to}: {why}")
        };
        log(
            self.db.conn(),
            &user,
            "create",
            "whatsapp",
            &to,
            &what,
            None,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_telefono_se_reconoce_solo_si_es_un_telefono() {
        assert_eq!(phone_of("+56 9 7149 5789").as_deref(), Some("56971495789"));
        assert_eq!(phone_of("7149 5789").as_deref(), Some("71495789"));
        assert_eq!(phone_of("Laboratorio Alfa 2"), None);
        assert_eq!(phone_of("12"), None);
    }

    /// La migración 0064 saca de la configuración guardada la dirección y la llave del puente y
    /// conserva el permiso y los números excluidos.
    #[test]
    fn al_actualizar_se_van_la_direccion_y_la_llave_del_puente() {
        let data = tempfile::tempdir().unwrap();
        let mut app =
            crate::AppService::open(data.path(), Box::new(crate::MemoryKeyStore::default()))
                .unwrap();
        let c = app
            .create_company("Data Logger", crate::BusinessProfile::Empresa)
            .unwrap();
        let s = app.open_company(&c.company.uid).unwrap();
        idb::upsert(
            s.db.conn(),
            &IntegrationRow {
                provider: PROVIDER.into(),
                config_json: r#"{"url":"http://127.0.0.1:47620","key":"nwsp_llave-de-prueba-0123456789","agent_send":true,"ignore":["56977777777"]}"#.into(),
                account_name: Some("http://127.0.0.1:47620".into()),
                ..Default::default()
            },
            "2026-11-25T12:00:00Z",
        )
        .unwrap();
        s.db.conn()
            .execute_batch(include_str!(
                "../../nucleo-db/migrations/0064_whatsapp_sin_puente.sql"
            ))
            .unwrap();
        let row = idb::get(s.db.conn(), PROVIDER).unwrap().unwrap();
        assert!(!row.config_json.contains("nwsp_"), "{}", row.config_json);
        assert!(
            !row.config_json.contains("127.0.0.1"),
            "{}",
            row.config_json
        );
        assert_eq!(row.account_name, None);
        let st = s.wsp_status().unwrap();
        assert!(st.agent_send);
        assert_eq!(st.ignore, vec!["56977777777".to_string()]);
    }

    #[test]
    fn un_chat_excluido_calza_por_numero_o_por_nombre() {
        let ig = vec!["56977777777".to_string(), "Mamá".to_string()];
        assert!(ignored(&ig, "+56 9 7777 7777", ""));
        assert!(ignored(&ig, "9 7777 7777", ""));
        assert!(!ignored(&ig, "+56 9 7777 7778", ""));
        assert!(!ignored(&ig, "77", ""));
        assert!(ignored(&ig, "", "  mamá "));
        assert!(!ignored(&ig, "", "Mamá Lab"));
        assert!(!ignored(&ig, "", ""));
    }
}
