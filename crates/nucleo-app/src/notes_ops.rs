//! Lo que el asistente sabe del negocio (D-ASIST-08).
//!
//! El asistente parte cada conversación sin recuerdos. Para que no haya que explicarle de nuevo
//! cómo trabaja el negocio (desde dónde despacha, a quién no se le cobra, cómo se saluda), NÚCLEO
//! guarda unas notas cortas que acompañan cada conversación.
//!
//! Esas notas pesan en todo lo que el asistente hace después, así que quién las escribe importa:
//!
//! - el texto que rige lo escribe o lo aprueba **solo la persona**;
//! - un agente (el asistente o Claude) puede **proponer** una nota corta; queda esperando y no
//!   llega al modelo hasta que la persona la aprueba en Configuración → Asistente;
//! - una nota no guarda números largos (cuentas, tarjetas) y tiene tope de largo y de cantidad.
//!
//! Así, un correo o una página que intente «enseñarle» algo al asistente no deja nada permanente
//! sin que la persona lo lea y lo acepte.

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use nucleo_db::now_utc;
use serde::{Deserialize, Serialize};

const SETTING: &str = "asistente.notas";
/// Largo máximo de las notas que acompañan cada conversación.
pub const MAX_NOTES_CHARS: usize = 6000;
/// Largo máximo de una nota propuesta por un agente.
pub const MAX_NOTE_CHARS: usize = 400;
/// Cuántas propuestas pueden esperar a la persona.
pub const MAX_PENDING: usize = 20;

/// Una nota que propuso un agente y espera a la persona.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PendingNote {
    pub id: u32,
    pub text: String,
    /// Quién la propuso, como queda en la auditoría: «nico (Claude)».
    pub by: String,
    pub at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Stored {
    text: String,
    pending: Vec<PendingNote>,
    updated_at: Option<String>,
    updated_by: Option<String>,
}

/// Lo que ve la pantalla.
#[derive(Debug, Clone, Serialize)]
pub struct BusinessNotes {
    pub text: String,
    pub pending: Vec<PendingNote>,
    pub max_chars: usize,
    pub max_note_chars: usize,
    pub updated_at: Option<String>,
    pub updated_by: Option<String>,
}

fn bad(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// Texto sin caracteres de control (salvo saltos de línea) y sin espacios sobrantes por línea.
fn clean_text(raw: &str) -> String {
    let lines: Vec<String> = raw
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .lines()
        .map(|l| {
            l.chars()
                .filter(|c| !c.is_control() || *c == '\t')
                .collect::<String>()
                .trim_end()
                .to_string()
        })
        .collect();
    // Nunca más de una línea en blanco seguida.
    let mut out: Vec<String> = Vec::new();
    for l in lines {
        if l.is_empty() && out.last().is_none_or(|p| p.is_empty()) {
            continue;
        }
        out.push(l);
    }
    out.join("\n").trim().to_string()
}

/// Una nota propuesta es una sola frase: sin saltos de línea.
fn clean_note(raw: &str) -> String {
    clean_text(raw)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_start_matches(['-', '•', '*', ' '])
        .to_string()
}

/// ¿Trae un número largo (cuenta, tarjeta)? Se cuentan dígitos seguidos, con espacios o guiones.
fn has_long_number(s: &str) -> bool {
    let mut run = 0usize;
    for c in s.chars() {
        if c.is_ascii_digit() {
            run += 1;
            if run >= 12 {
                return true;
            }
        } else if !(c == ' ' || c == '-' || c == '.') {
            run = 0;
        }
    }
    false
}

fn fold(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' => 'a',
            'é' => 'e',
            'í' => 'i',
            'ó' => 'o',
            'ú' | 'ü' => 'u',
            other => other,
        })
        .filter(|c| c.is_alphanumeric() || *c == ' ')
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

impl CompanySession {
    fn notes_stored(&self) -> AppResult<Stored> {
        Ok(dbcore::get_setting(self.db.conn(), SETTING)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    fn notes_store(&self, s: &Stored) -> AppResult<()> {
        dbcore::set_setting(
            self.db.conn(),
            SETTING,
            &serde_json::to_value(s).map_err(|e| bad(e.to_string()))?,
        )?;
        Ok(())
    }

    /// Las notas aprobadas, tal como acompañan cada conversación del asistente.
    pub fn business_notes_text(&self) -> AppResult<String> {
        Ok(self.notes_stored()?.text)
    }

    pub fn business_notes(&self) -> AppResult<BusinessNotes> {
        self.actor()?;
        let s = self.notes_stored()?;
        Ok(BusinessNotes {
            text: s.text,
            pending: s.pending,
            max_chars: MAX_NOTES_CHARS,
            max_note_chars: MAX_NOTE_CHARS,
            updated_at: s.updated_at,
            updated_by: s.updated_by,
        })
    }

    fn notes_person(&self) -> AppResult<String> {
        let user = self.require("config.editar")?.username.clone();
        if self.via_agent {
            return Err(bad(
                "lo que el asistente sabe del negocio lo escribe y lo aprueba la persona en Configuración → Asistente",
            ));
        }
        Ok(user)
    }

    /// La persona escribe o corrige las notas.
    pub fn business_notes_save(&mut self, text: &str) -> AppResult<BusinessNotes> {
        let user = self.notes_person()?;
        let clean = clean_text(text);
        let n = clean.chars().count();
        if n > MAX_NOTES_CHARS {
            return Err(bad(format!(
                "las notas del negocio tienen {n} caracteres y el máximo es {MAX_NOTES_CHARS}: deja lo que sirve en todas las conversaciones"
            )));
        }
        let mut s = self.notes_stored()?;
        s.text = clean;
        s.updated_at = Some(now_utc());
        s.updated_by = Some(user.clone());
        self.notes_store(&s)?;
        log(
            self.db.conn(),
            &self.audit_name(&user),
            "update",
            "asistente",
            "notas",
            &format!("Editó lo que el asistente sabe del negocio ({n} caracteres)"),
            None,
        )?;
        self.business_notes()
    }

    /// Un agente (o la persona) propone una nota corta. No rige hasta que la persona la aprueba.
    pub fn business_note_propose(&mut self, text: &str) -> AppResult<PendingNote> {
        let user = self.actor()?.username.clone();
        let note = clean_note(text);
        let n = note.chars().count();
        if n < 8 {
            return Err(bad(
                "la nota está vacía o es demasiado corta: escribe una frase completa",
            ));
        }
        if n > MAX_NOTE_CHARS {
            return Err(bad(format!(
                "la nota tiene {n} caracteres y el máximo es {MAX_NOTE_CHARS}: una idea por nota"
            )));
        }
        if has_long_number(&note) {
            return Err(bad(
                "una nota no guarda números de cuenta, de tarjeta ni claves",
            ));
        }
        let mut s = self.notes_stored()?;
        let key = fold(&note);
        if fold(&s.text).contains(&key) {
            return Err(bad("eso ya está en las notas del negocio"));
        }
        if let Some(p) = s.pending.iter().find(|p| fold(&p.text) == key) {
            return Ok(p.clone());
        }
        if s.pending.len() >= MAX_PENDING {
            return Err(bad(format!(
                "ya hay {MAX_PENDING} notas esperando a la persona: se revisan en Configuración → Asistente"
            )));
        }
        let made = PendingNote {
            id: s.pending.iter().map(|p| p.id).max().unwrap_or(0) + 1,
            text: note,
            by: self.audit_name(&user),
            at: now_utc(),
        };
        s.pending.push(made.clone());
        self.notes_store(&s)?;
        log(
            self.db.conn(),
            &made.by,
            "create",
            "asistente",
            "notas",
            &format!("Propuso una nota del negocio: {}", made.text),
            None,
        )?;
        Ok(made)
    }

    /// La persona aprueba (pasa a las notas) o descarta una propuesta.
    pub fn business_note_resolve(&mut self, id: u32, accept: bool) -> AppResult<BusinessNotes> {
        let user = self.notes_person()?;
        let mut s = self.notes_stored()?;
        let Some(i) = s.pending.iter().position(|p| p.id == id) else {
            return Err(bad("esa nota ya no está esperando"));
        };
        let note = s.pending[i].clone();
        if accept {
            let line = format!("- {}", note.text);
            let next = if s.text.is_empty() {
                line
            } else {
                format!("{}\n{line}", s.text)
            };
            if next.chars().count() > MAX_NOTES_CHARS {
                return Err(bad(format!(
                    "la nota no cabe: las notas del negocio llegan a {MAX_NOTES_CHARS} caracteres. Acorta o borra algo antes"
                )));
            }
            s.text = next;
            s.updated_at = Some(now_utc());
            s.updated_by = Some(user.clone());
        }
        s.pending.remove(i);
        self.notes_store(&s)?;
        log(
            self.db.conn(),
            &self.audit_name(&user),
            "update",
            "asistente",
            "notas",
            &format!(
                "{} la nota propuesta por {}: {}",
                if accept { "Aprobó" } else { "Descartó" },
                note.by,
                note.text
            ),
            None,
        )?;
        self.business_notes()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limpia_y_detecta_numeros() {
        assert_eq!(clean_text("  a  \r\n\r\n\r\n b\u{7}\n"), "a\n\n b");
        assert_eq!(
            clean_note("- Despachamos\n  por   Bluexpress "),
            "Despachamos por Bluexpress"
        );
        assert!(has_long_number("cuenta 1234 5678 9012 3456"));
        assert!(has_long_number("12345678-9012"));
        assert!(!has_long_number("talla S hasta 16 equipos, M desde 17"));
        assert!(!has_long_number("RUT 77.334.963-0 y fono 9 1234 5678 x"));
        assert_eq!(fold("  Envío  por BLUEXPRESS. "), "envio por bluexpress");
    }
}
