//! Biblioteca del agente: lo que el negocio ya enseñó una vez y NÚCLEO repite por programa, para que
//! el modelo no lo vuelva a pensar ni a escribir en cada tarea (D-AHORRO-01).
//!
//! - **Flujos web** (`flujo_web`): la secuencia de pasos de un trámite en un sitio (abrir, escribir,
//!   elegir, clic…) con los datos como parámetros. El Navegador de NÚCLEO la recorre sola en una
//!   llamada y se detiene antes de cualquier control que comprometa algo.
//! - **Respuestas** (`respuesta`): textos frecuentes de WhatsApp y de correo con espacios para los
//!   datos. El modelo indica cuál y con qué datos; el texto lo arma NÚCLEO.
//!
//! Son datos de la empresa, no código: se guardan en sus ajustes, se sincronizan con ella y quedan
//! en la auditoría. Aquí se valida la forma; el recorrido de un flujo ocurre en la interfaz, con las
//! mismas herramientas del navegador y la misma compuerta.

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const KINDS: [&str; 2] = ["flujo_web", "respuesta"];
const MAX_ITEMS: usize = 120;
const MAX_BODY: usize = 24_000;
const MAX_STEPS: usize = 80;
/// Palabras de los controles que un flujo no pulsa nunca (misma lista que `HARD_STOP` en la interfaz).
const HARD_STOP: [&str; 18] = [
    "pagar",
    "pago",
    "transferir",
    "transferencia",
    "comprar",
    "firmar",
    "emitir",
    "acept",
    "autorizar",
    "declarar",
    "contratar",
    "suscribir",
    "eliminar",
    "borrar",
    "anular",
    "rechazar",
    "aprobar",
    "publicar",
];
/// Claves que puede traer un paso de un flujo web.
const STEP_KEYS: [&str; 12] = [
    "abrir", "escribir", "texto", "enter", "elegir", "opcion", "clic", "marcar", "esperar",
    "opcional", "si_vacio", "cual",
];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LibraryItem {
    pub kind: String,
    pub name: String,
    pub about: String,
    pub body: Value,
    pub updated_at: String,
    pub updated_by: String,
}

fn key(kind: &str) -> AppResult<String> {
    if KINDS.contains(&kind) {
        Ok(format!("biblioteca.{kind}"))
    } else {
        Err(AppError::Validation(
            "tipo de biblioteca no válido: flujo_web o respuesta".into(),
        ))
    }
}

fn bad(m: impl Into<String>) -> AppError {
    AppError::Validation(m.into())
}

fn text_of<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

/// Un flujo web: sitio, parámetros y pasos con claves conocidas. Nunca lleva claves ni secretos:
/// el ingreso a los sitios lo hace NÚCLEO con el acceso guardado, fuera del flujo.
fn check_flow(body: &Value) -> AppResult<()> {
    let site = text_of(body, "site").trim();
    if site.is_empty() || site.len() > 120 || site.contains(['/', ' ']) {
        return Err(bad(
            "el flujo indica su sitio como dominio, sin «https://» (ejemplo: app.bluex.cl)",
        ));
    }
    let steps = body
        .get("steps")
        .and_then(Value::as_array)
        .ok_or_else(|| bad("el flujo no trae pasos"))?;
    if steps.is_empty() || steps.len() > MAX_STEPS {
        return Err(bad(format!("un flujo lleva entre 1 y {MAX_STEPS} pasos")));
    }
    for (i, s) in steps.iter().enumerate() {
        let n = i + 1;
        let o = s
            .as_object()
            .ok_or_else(|| bad(format!("paso {n}: no es un objeto")))?;
        if let Some(k) = o.keys().find(|k| !STEP_KEYS.contains(&k.as_str())) {
            return Err(bad(format!("paso {n}: no se entiende «{k}»")));
        }
        let acts = ["abrir", "escribir", "elegir", "clic", "marcar", "esperar"]
            .iter()
            .filter(|k| o.contains_key(**k))
            .count();
        if acts != 1 {
            return Err(bad(format!(
                "paso {n}: lleva una sola acción (abrir, escribir, elegir, clic, marcar o esperar)"
            )));
        }
        for (k, v) in o {
            let low = k.to_lowercase();
            let t = v.as_str().unwrap_or("");
            if t.len() > 600 {
                return Err(bad(format!("paso {n}: «{low}» es demasiado largo")));
            }
        }
        // Lo que paga, firma, acepta o borra no entra en un flujo: lo decide la persona cada vez.
        for k in ["clic", "marcar"] {
            let label = o
                .get(k)
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_lowercase();
            if let Some(w) = HARD_STOP.iter().find(|w| label.contains(**w)) {
                return Err(bad(format!(
                    "paso {n}: un flujo no pulsa controles de «{w}…»: llega hasta antes y ahí decide la persona"
                )));
            }
        }
        let field = o
            .get("escribir")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_lowercase();
        if ["clave", "contrase", "password"]
            .iter()
            .any(|w| field.contains(w))
        {
            return Err(bad(format!(
                "paso {n}: un flujo no escribe claves: el ingreso lo hace NÚCLEO con el acceso guardado"
            )));
        }
        if o.contains_key("escribir") && !o.contains_key("texto") {
            return Err(bad(format!("paso {n}: «escribir» necesita «texto»")));
        }
        if o.contains_key("elegir") && !o.contains_key("opcion") {
            return Err(bad(format!("paso {n}: «elegir» necesita «opcion»")));
        }
    }
    if let Some(p) = body.get("params")
        && p.as_array().is_none_or(|a| a.len() > 60)
    {
        return Err(bad("los parámetros del flujo van en una lista (máximo 60)"));
    }
    Ok(())
}

fn check_reply(body: &Value) -> AppResult<()> {
    let t = text_of(body, "texto").trim();
    if t.is_empty() || t.chars().count() > 4000 {
        return Err(bad("la respuesta lleva su texto (hasta 4.000 caracteres)"));
    }
    match text_of(body, "canal") {
        "" | "whatsapp" | "correo" | "ambos" => {}
        _ => return Err(bad("canal: whatsapp, correo o ambos")),
    }
    if text_of(body, "asunto").chars().count() > 200 {
        return Err(bad("el asunto es demasiado largo"));
    }
    Ok(())
}

impl CompanySession {
    /// Lo guardado de un tipo, por nombre.
    pub fn library_list(&self, kind: &str) -> AppResult<Vec<LibraryItem>> {
        self.actor()?;
        Ok(dbcore::get_setting(self.db.conn(), &key(kind)?)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    fn library_store(&self, kind: &str, list: &[LibraryItem]) -> AppResult<()> {
        dbcore::set_setting(
            self.db.conn(),
            &key(kind)?,
            &serde_json::to_value(list).unwrap_or_default(),
        )?;
        Ok(())
    }

    /// Crea o reemplaza (por nombre). Puede hacerlo el agente: un flujo solo repite pasos que el
    /// agente ya puede dar uno a uno, en sitios permitidos y sin pasar los controles que
    /// comprometen algo; una respuesta es un texto que igual aprueba la persona antes de salir.
    pub fn library_save(&mut self, item: &LibraryItem) -> AppResult<Vec<LibraryItem>> {
        self.require("config.editar")?;
        let user = self.actor_name()?;
        let kind = item.kind.trim().to_string();
        key(&kind)?;
        let name = item.name.trim().to_lowercase();
        let name_ok = (2..=48).contains(&name.len())
            && name
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
        if !name_ok {
            return Err(bad(
                "el nombre va en minúsculas, con letras, números y guiones (ejemplo: bluexpress-envio)",
            ));
        }
        let size = serde_json::to_string(&item.body)
            .map(|s| s.len())
            .unwrap_or(usize::MAX);
        if !item.body.is_object() || size > MAX_BODY {
            return Err(bad("el contenido no es válido o es demasiado largo"));
        }
        match kind.as_str() {
            "flujo_web" => check_flow(&item.body)?,
            _ => check_reply(&item.body)?,
        }
        let mut list = self.library_list(&kind)?;
        // La aprobación de un flujo la da la persona (library_approve), nunca quien lo guarda: se
        // conserva solo si los pasos no cambiaron.
        let mut body = item.body.clone();
        if kind == "flujo_web" {
            let kept = list
                .iter()
                .find(|x| x.name == name)
                .filter(|x| {
                    x.body.get("steps") == body.get("steps")
                        && x.body.get("site") == body.get("site")
                })
                .and_then(|x| x.body.get("aprobado").cloned())
                .unwrap_or(Value::Bool(false));
            body["aprobado"] = kept;
        } else {
            // Una respuesta puede salir sola a un cliente (D-AG-26): vale la que escribió o aprobó la
            // persona. Lo que guarda el agente queda por aprobar, salvo que el texto sea el mismo.
            let same = list.iter().any(|x| {
                x.name == name
                    && text_of(&x.body, "texto").trim() == text_of(&body, "texto").trim()
                    && x.body.get("aprobado") == Some(&Value::Bool(true))
            });
            body["aprobado"] = Value::Bool(same || !self.via_agent());
        }
        let saved = LibraryItem {
            kind: kind.clone(),
            name: name.clone(),
            about: item.about.trim().chars().take(240).collect(),
            body,
            updated_at: nucleo_db::now_utc(),
            updated_by: user.clone(),
        };
        match list.iter_mut().find(|x| x.name == name) {
            Some(x) => *x = saved,
            None => {
                if list.len() >= MAX_ITEMS {
                    return Err(bad(format!(
                        "ya hay {MAX_ITEMS} guardados: borra los que no se usan"
                    )));
                }
                list.push(saved);
            }
        }
        list.sort_by(|a, b| a.name.cmp(&b.name));
        self.library_store(&kind, &list)?;
        let what = if kind == "flujo_web" {
            "el flujo web"
        } else {
            "la respuesta"
        };
        log(
            self.db.conn(),
            &user,
            "update",
            "biblioteca",
            &name,
            &format!("Guardó {what} «{name}»"),
            None,
        )?;
        Ok(list)
    }

    /// La persona aprueba (o deja de aprobar) un flujo web: con eso el flujo puede pasar por los
    /// controles que ella revisó («Enviar a domicilio», «Guardar dirección»). Nunca el agente.
    pub fn library_approve(&mut self, name: &str, approved: bool) -> AppResult<Vec<LibraryItem>> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(bad(
                "aprobar un flujo lo hace la persona en Configuración → Asistente",
            ));
        }
        let mut list = self.library_list("flujo_web")?;
        let item = list
            .iter_mut()
            .find(|x| x.name == name.trim())
            .ok_or_else(|| bad("ese flujo no existe"))?;
        item.body["aprobado"] = Value::Bool(approved);
        self.library_store("flujo_web", &list)?;
        log(
            self.db.conn(),
            &user_audit,
            "update",
            "biblioteca",
            name.trim(),
            &format!(
                "{} el flujo web «{}»",
                if approved {
                    "Aprobó"
                } else {
                    "Quitó la aprobación de"
                },
                name.trim()
            ),
            None,
        )?;
        Ok(list)
    }

    /// La persona aprueba una respuesta que guardó el agente: desde ahí puede usarse al contestar solo.
    pub fn library_approve_reply(
        &mut self,
        name: &str,
        approved: bool,
    ) -> AppResult<Vec<LibraryItem>> {
        let user = self.require("config.editar")?.username.clone();
        self.person_only("aprobar una respuesta")?;
        let mut list = self.library_list("respuesta")?;
        let item = list
            .iter_mut()
            .find(|x| x.name == name.trim())
            .ok_or_else(|| bad("esa respuesta no existe"))?;
        item.body["aprobado"] = Value::Bool(approved);
        self.library_store("respuesta", &list)?;
        log(
            self.db.conn(),
            &user,
            "update",
            "biblioteca",
            name.trim(),
            &format!(
                "{} la respuesta «{}»",
                if approved {
                    "Aprobó"
                } else {
                    "Quitó la aprobación de"
                },
                name.trim()
            ),
            None,
        )?;
        Ok(list)
    }

    /// Borra uno. Solo la persona.
    pub fn library_delete(&mut self, kind: &str, name: &str) -> AppResult<Vec<LibraryItem>> {
        let user = self.require("config.editar")?.username.clone();
        let user_audit = self.audit_name(&user);
        if self.via_agent() {
            return Err(bad(
                "borrar de la biblioteca lo hace la persona en Configuración → Asistente",
            ));
        }
        let mut list = self.library_list(kind)?;
        let before = list.len();
        list.retain(|x| x.name != name.trim());
        if list.len() == before {
            return Err(bad("ese nombre no existe"));
        }
        self.library_store(kind, &list)?;
        log(
            self.db.conn(),
            &user_audit,
            "delete",
            "biblioteca",
            name.trim(),
            &format!("Borró de la biblioteca «{}»", name.trim()),
            None,
        )?;
        Ok(list)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn flujo_valido_y_pasos_mal_formados() {
        let ok = json!({ "site": "app.bluex.cl", "steps": [
            { "abrir": "https://app.bluex.cl/envio-unitario/origen" },
            { "escribir": "Nombre", "texto": "{nombre}" },
            { "clic": "Siguiente" },
        ]});
        assert!(check_flow(&ok).is_ok());
        let sin_sitio = json!({ "steps": [{ "clic": "Siguiente" }] });
        assert!(check_flow(&sin_sitio).is_err());
        let dos_acciones =
            json!({ "site": "a.cl", "steps": [{ "clic": "A", "abrir": "https://a.cl" }] });
        assert!(check_flow(&dos_acciones).is_err());
        let clave_rara = json!({ "site": "a.cl", "steps": [{ "clic": "A", "guion": "x" }] });
        assert!(check_flow(&clave_rara).is_err());
        let sin_texto = json!({ "site": "a.cl", "steps": [{ "escribir": "Nombre" }] });
        assert!(check_flow(&sin_texto).is_err());
        let paga = json!({ "site": "a.cl", "steps": [{ "clic": "Pagar" }] });
        assert!(check_flow(&paga).is_err());
        let acepta =
            json!({ "site": "a.cl", "steps": [{ "marcar": "Acepto términos y condiciones" }] });
        assert!(check_flow(&acepta).is_err());
        let clave =
            json!({ "site": "a.cl", "steps": [{ "escribir": "Contraseña", "texto": "x" }] });
        assert!(check_flow(&clave).is_err());
        let elige = json!({ "site": "a.cl", "steps": [{ "clic": "Enviar a domicilio" }] });
        assert!(check_flow(&elige).is_ok());
    }

    #[test]
    fn respuesta_valida() {
        assert!(check_reply(&json!({ "texto": "Hola {nombre}", "canal": "whatsapp" })).is_ok());
        assert!(check_reply(&json!({ "texto": "" })).is_err());
        assert!(check_reply(&json!({ "texto": "x", "canal": "sms" })).is_err());
    }
}
