//! Firmas de correo por usuario: cada persona del negocio tiene su firma en texto (va en `{firma}`
//! de las plantillas) y, si quiere, una versión HTML con logo y colores. El correo sale con la firma
//! de quien lo envía —o de quien lo programó—; sin firma propia se usa la del negocio (nombre,
//! teléfono y correo de «Mi negocio»).
//!
//! La firma HTML reemplaza a la de texto en la versión HTML del correo (el correo lleva las dos
//! versiones: los programas de correo muestran la HTML y los que no pueden, el texto).

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use nucleo_db::users;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const KEY: &str = "correo.firmas";
const MAX_TEXT: usize = 2_000;
const MAX_HTML: usize = 30_000;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Signature {
    pub text: String,
    pub html: String,
}

/// La firma de una persona del negocio, para verla y editarla.
#[derive(Debug, Clone, Serialize)]
pub struct UserSignature {
    pub username: String,
    pub display_name: String,
    pub text: String,
    pub html: String,
}

/// Usuario de NÚCLEO tal como queda en los registros («nicolas (Claude)», «sofia (programado)»).
pub fn base_username(name: &str) -> &str {
    name.split(" (").next().unwrap_or(name).trim()
}

/// Texto del correo a HTML: escapado, con saltos de línea; si contiene la firma de texto, esta se
/// reemplaza por la firma HTML (si no, la firma HTML va al final).
pub fn body_html(body: &str, sig: &Signature) -> String {
    fn esc(s: &str) -> String {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
    }
    let lines = |s: &str| esc(s).replace("\r\n", "\n").replace('\n', "<br>\n");
    let text_sig = sig.text.trim();
    let (before, after, found) = match (!text_sig.is_empty())
        .then(|| body.rfind(text_sig))
        .flatten()
    {
        Some(i) => (&body[..i], &body[i + text_sig.len()..], true),
        None => (body, "", false),
    };
    let mut out = String::from(
        "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222\">\n",
    );
    out.push_str(&lines(before.trim_end_matches(['\n', ' '])));
    out.push_str("\n</div>\n");
    out.push_str(&sig.html);
    if found && !after.trim().is_empty() {
        out.push_str(
            "\n<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#555;margin-top:12px\">",
        );
        out.push_str(&lines(after.trim()));
        out.push_str("</div>");
    }
    out
}

impl CompanySession {
    fn signatures_map(&self) -> AppResult<BTreeMap<String, Signature>> {
        Ok(dbcore::get_setting(self.db.conn(), KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    /// La firma propia de un usuario (por su nombre de usuario), si la tiene.
    pub(crate) fn signature_of(&self, username: &str) -> AppResult<Option<Signature>> {
        let u = base_username(username).to_lowercase();
        Ok(self
            .signatures_map()?
            .into_iter()
            .find(|(k, s)| {
                k.to_lowercase() == u && (!s.text.trim().is_empty() || !s.html.trim().is_empty())
            })
            .map(|(_, s)| s))
    }

    /// La firma de quien opera ahora, si tiene una propia.
    pub(crate) fn my_signature(&self) -> AppResult<Option<Signature>> {
        match self.acting() {
            Some(a) => self.signature_of(&a.username),
            None => Ok(None),
        }
    }

    /// Las firmas de todas las personas del negocio (vacías si aún no tienen).
    pub fn mail_signatures(&self) -> AppResult<Vec<UserSignature>> {
        self.require("config.ver")?;
        let map = self.signatures_map()?;
        Ok(users::list(self.db.conn())?
            .into_iter()
            .filter(|u| u.is_active)
            .map(|u| {
                let s = map
                    .iter()
                    .find(|(k, _)| k.eq_ignore_ascii_case(&u.username))
                    .map(|(_, s)| s.clone())
                    .unwrap_or_default();
                UserSignature {
                    username: u.username,
                    display_name: u.display_name,
                    text: s.text,
                    html: s.html,
                }
            })
            .collect())
    }

    /// Guarda la firma de una persona. La propia la cambia cada uno; la de otros, quien configura
    /// el negocio.
    pub fn mail_save_signature(
        &mut self,
        username: &str,
        text: &str,
        html: &str,
    ) -> AppResult<Vec<UserSignature>> {
        let actor = self.actor()?;
        let own = actor.username.eq_ignore_ascii_case(username);
        if !own {
            self.require("config.editar")?;
        }
        let user = users::list(self.db.conn())?
            .into_iter()
            .find(|u| u.username.eq_ignore_ascii_case(username))
            .ok_or_else(|| AppError::NotFound("ese usuario".into()))?;
        let text = text.trim();
        let html = html.trim();
        if text.len() > MAX_TEXT || html.len() > MAX_HTML {
            return Err(AppError::Validation("la firma es demasiado larga".into()));
        }
        let low = html.to_lowercase();
        if [
            "<script",
            "javascript:",
            "<iframe",
            "<form",
            " onload=",
            " onerror=",
            " onclick=",
        ]
        .iter()
        .any(|x| low.contains(x))
        {
            return Err(AppError::Validation(
                "la firma HTML no puede llevar guiones, formularios ni marcos (los programas de correo los bloquean)".into(),
            ));
        }
        if html.contains("src=\"data:") || html.contains("src='data:") {
            return Err(AppError::Validation(
                "el logo de la firma HTML tiene que ser una dirección https:// (Gmail y Outlook no muestran imágenes incrustadas)".into(),
            ));
        }
        let mut map = self.signatures_map()?;
        map.retain(|k, _| !k.eq_ignore_ascii_case(&user.username));
        if !text.is_empty() || !html.is_empty() {
            map.insert(
                user.username.clone(),
                Signature {
                    text: text.into(),
                    html: html.into(),
                },
            );
        }
        dbcore::set_setting(
            self.db.conn(),
            KEY,
            &serde_json::to_value(&map).map_err(|e| AppError::Validation(e.to_string()))?,
        )?;
        let by = self.actor_name()?;
        log(
            self.db.conn(),
            &by,
            "update",
            "integracion",
            crate::mail_ops::PROVIDER,
            &format!("Cambió la firma de correo de {}", user.display_name),
            None,
        )?;
        self.mail_signatures()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_firma_html_reemplaza_a_la_de_texto() {
        let sig = Signature {
            text: "Nicolás\nData Logger".into(),
            html: "<table><tr><td>FIRMA</td></tr></table>".into(),
        };
        let h = body_html(
            "Hola <Ana>:\n\nTu pedido salió.\n\nSaludos,\nNicolás\nData Logger\n\nPara no recibir más, responde BAJA.",
            &sig,
        );
        assert!(h.contains("Hola &lt;Ana&gt;:<br>"));
        assert!(h.contains("Saludos,"));
        assert!(h.contains("<td>FIRMA</td>"));
        assert!(
            !h.contains("Data Logger<br>"),
            "la firma de texto no se repite: {h}"
        );
        assert!(
            h.contains("responde BAJA"),
            "lo que va después de la firma se conserva"
        );
        // Sin la firma de texto en el cuerpo, la HTML va al final.
        let h = body_html("Hola", &sig);
        assert!(h.ends_with("</table>"));
        assert_eq!(base_username("nicolas (Claude)"), "nicolas");
        assert_eq!(base_username("sofia (programado)"), "sofia");
    }
}
