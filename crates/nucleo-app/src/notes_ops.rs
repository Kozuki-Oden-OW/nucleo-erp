//! La memoria del asistente (D-ASIST-08): lo que sabe del negocio sin que se lo expliquen de nuevo.
//!
//! NÚCLEO le guarda una memoria que acompaña cada conversación, en cinco partes: las reglas que
//! siempre se aplican, cómo trabaja el negocio, lo que aprendió haciendo las tareas, sus tareas y
//! recordatorios, y quién es y cómo habla. (Lo conversado en días anteriores vive aparte, en
//! `recall_ops`.)
//!
//! Esa memoria pesa en todo lo que el asistente hace después, así que quién la escribe importa:
//!
//! - la persona la lee y la corrige entera cuando quiere, en Asistente → Memoria;
//! - el asistente (o Claude) **anota y borra líneas cuando la persona se lo pide o le explica cómo
//!   se hace algo**: una frase por línea, en la parte que corresponde, y queda en la auditoría con «(Claude)»;
//! - lo que el agente quiere anotar **sin que la persona lo haya pedido** queda como propuesta y
//!   no llega al modelo hasta que ella la aprueba. La interfaz decide cuál de los dos caminos
//!   corresponde mirando lo que escribió la persona, no lo que dice el modelo;
//! - una línea no guarda números largos (cuentas, tarjetas) y hay tope de largo y de cantidad.
//!
//! Así, un correo o una página que intente «enseñarle» algo al asistente no deja nada permanente
//! sin que la persona lo haya pedido o lo acepte.

use crate::company::CompanySession;
use crate::sales_ops::log;
use crate::{AppError, AppResult};
use nucleo_db::core as dbcore;
use nucleo_db::now_utc;
use serde::{Deserialize, Serialize};

const SETTING: &str = "asistente.notas";
/// Largo máximo de las notas que acompañan cada conversación.
pub const MAX_NOTES_CHARS: usize = 16_000;

/// Las partes de la memoria: identificador y título con que aparece en el texto.
pub const SECTIONS: [(&str, &str); 5] = [
    ("reglas", "REGLAS QUE SIEMPRE SE APLICAN"),
    ("negocio", "CÓMO TRABAJA EL NEGOCIO"),
    ("aprendizaje", "LO QUE APRENDÍ HACIENDO LAS TAREAS"),
    ("tareas", "TAREAS Y RECORDATORIOS"),
    ("identidad", "QUIÉN SOY Y CÓMO HABLO"),
];
/// Parte donde queda lo que no dice dónde va, y lo escrito antes del primer título.
const DEFAULT_SECTION: (&str, &str) = SECTIONS[1];

/// Resultado de anotar: quedó en la memoria o quedó como propuesta para la persona.
#[derive(Debug, Clone, Serialize)]
pub struct NoteWritten {
    pub text: String,
    /// Identificador de la parte donde quedó.
    pub section: String,
    /// true = no rige todavía: espera a que la persona la apruebe.
    pub pending: bool,
}

fn section_of(raw: &str) -> AppResult<(&'static str, &'static str)> {
    let k = fold(raw);
    if k.is_empty() {
        return Ok(DEFAULT_SECTION);
    }
    SECTIONS
        .iter()
        .copied()
        .find(|(id, title)| *id == k || fold(title) == k)
        .ok_or_else(|| {
            bad(format!(
                "la memoria tiene estas partes: {}",
                SECTIONS.map(|(id, _)| id).join(", ")
            ))
        })
}

/// Agrega una línea al final de su parte (crea el título si la parte no existe todavía).
fn insert_line(text: &str, title: &str, line: &str) -> String {
    let mut lines: Vec<String> = text.lines().map(str::to_string).collect();
    let is_title = |l: &str| SECTIONS.iter().any(|(_, t)| fold(t) == fold(l));
    let Some(start) = lines.iter().position(|l| fold(l) == fold(title)) else {
        // Las reglas van primero: es lo que se lee antes que todo.
        if fold(title) == fold(SECTIONS[0].1) && !text.trim().is_empty() {
            return format!("{title}\n{line}\n\n{}", text.trim_start());
        }
        let mut out = text.trim_end().to_string();
        if !out.is_empty() {
            out.push_str("\n\n");
        }
        out.push_str(title);
        out.push('\n');
        out.push_str(line);
        return out;
    };
    let end = lines
        .iter()
        .enumerate()
        .skip(start + 1)
        .find(|(_, l)| is_title(l))
        .map(|(i, _)| i)
        .unwrap_or(lines.len());
    // Después de la última línea con texto de esa parte.
    let mut at = end;
    while at > start + 1 && lines[at - 1].trim().is_empty() {
        at -= 1;
    }
    lines.insert(at, line.to_string());
    lines.join("\n")
}
/// Largo máximo de una nota propuesta por un agente.
pub const MAX_NOTE_CHARS: usize = 600;
/// Cuántas propuestas pueden esperar a la persona.
pub const MAX_PENDING: usize = 20;

/// Una nota que propuso un agente y espera a la persona.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PendingNote {
    pub id: u32,
    pub text: String,
    /// Parte de la memoria donde quedará.
    #[serde(default)]
    pub section: String,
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
pub(crate) fn clean_note(raw: &str) -> String {
    clean_text(raw)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_start_matches(['-', '•', '*', ' '])
        .to_string()
}

/// ¿Trae un número largo (cuenta, tarjeta)? Se cuentan dígitos seguidos, con espacios o guiones.
pub(crate) fn has_long_number(s: &str) -> bool {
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

pub(crate) fn fold(s: &str) -> String {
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
        if self.via_agent() {
            return Err(bad(
                "lo que el asistente sabe del negocio lo escribe y lo aprueba la persona en Asistente → Memoria",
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
        self.note_propose_in(text, DEFAULT_SECTION.0)
    }

    fn note_propose_in(&mut self, text: &str, section: &str) -> AppResult<PendingNote> {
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
                "ya hay {MAX_PENDING} notas esperando a la persona: se revisan en Asistente → Memoria"
            )));
        }
        let made = PendingNote {
            id: s.pending.iter().map(|p| p.id).max().unwrap_or(0) + 1,
            text: note,
            section: section.to_string(),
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

    /// El asistente anota una línea en su memoria. `direct` lo decide la interfaz: true cuando la
    /// persona lo pidió en la conversación; si no, queda como propuesta y no rige.
    pub fn business_note_write(
        &mut self,
        text: &str,
        section: &str,
        direct: bool,
    ) -> AppResult<NoteWritten> {
        let (id, title) = section_of(section)?;
        if !direct {
            let p = self.note_propose_in(text, id)?;
            return Ok(NoteWritten {
                text: p.text,
                section: id.to_string(),
                pending: true,
            });
        }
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
                "la nota tiene {n} caracteres y el máximo es {MAX_NOTE_CHARS}: una idea por línea"
            )));
        }
        if has_long_number(&note) {
            return Err(bad(
                "la memoria no guarda números de cuenta, de tarjeta ni claves",
            ));
        }
        let mut s = self.notes_stored()?;
        if fold(&s.text).contains(&fold(&note)) {
            return Err(bad("eso ya está en la memoria"));
        }
        let next = insert_line(&s.text, title, &format!("- {note}"));
        if next.chars().count() > MAX_NOTES_CHARS {
            return Err(bad(format!(
                "la memoria está llena ({MAX_NOTES_CHARS} caracteres): antes hay que borrar o acortar algo. Dile a la persona qué línea ya no sirve"
            )));
        }
        s.text = next;
        s.updated_at = Some(now_utc());
        s.updated_by = Some(self.audit_name(&user));
        self.notes_store(&s)?;
        log(
            self.db.conn(),
            &self.audit_name(&user),
            "update",
            "asistente",
            "notas",
            &format!("Anotó en la memoria del asistente ({id}): {note}"),
            None,
        )?;
        Ok(NoteWritten {
            text: note,
            section: id.to_string(),
            pending: false,
        })
    }

    /// Borra de la memoria la línea que calza con ese texto (una sola; si calzan varias, lo dice).
    /// Con `section` busca solo en esa parte. El agente solo lo hace cuando la persona lo pidió: eso
    /// lo decide la interfaz.
    pub fn business_note_forget(&mut self, text: &str, section: &str) -> AppResult<String> {
        let only = if section.trim().is_empty() {
            None
        } else {
            Some(section_of(section)?)
        };
        let user = self.actor()?.username.clone();
        let key = fold(&clean_note(text));
        if key.chars().count() < 4 {
            return Err(bad("indica qué línea de la memoria se borra"));
        }
        let mut s = self.notes_stored()?;
        let lines: Vec<&str> = s.text.lines().collect();
        // En qué parte está cada línea: la del último título. Lo escrito antes del primero es del negocio.
        let mut part = DEFAULT_SECTION.0;
        let mut hits: Vec<usize> = Vec::new();
        for (i, l) in lines.iter().enumerate() {
            if let Some((id, _)) = SECTIONS.iter().find(|(_, t)| fold(t) == fold(l)) {
                part = *id;
            } else if l.trim_start().starts_with('-')
                && fold(l).contains(&key)
                && only.is_none_or(|(id, _)| id == part)
            {
                hits.push(i);
            }
        }
        match hits.len() {
            0 => Err(bad(match only {
                Some((id, _)) => format!("no hay una línea así en la parte «{id}» de la memoria"),
                None => "no hay una línea así en la memoria".into(),
            })),
            1 => {
                let gone = lines[hits[0]].trim().to_string();
                let kept: Vec<&str> = lines
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| *i != hits[0])
                    .map(|(_, l)| *l)
                    .collect();
                s.text = clean_text(&kept.join("\n"));
                s.updated_at = Some(now_utc());
                s.updated_by = Some(self.audit_name(&user));
                self.notes_store(&s)?;
                log(
                    self.db.conn(),
                    &self.audit_name(&user),
                    "update",
                    "asistente",
                    "notas",
                    &format!("Borró de la memoria del asistente: {gone}"),
                    None,
                )?;
                Ok(gone)
            }
            n => Err(bad(format!(
                "{n} líneas de la memoria calzan con eso: indica más palabras de la que se borra"
            ))),
        }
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
            let title = section_of(&note.section)?.1;
            let next = insert_line(&s.text, title, &format!("- {}", note.text));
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
