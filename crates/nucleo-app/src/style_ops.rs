//! Cómo responde este negocio (D-AG-21): lo que ya contestó antes, con la pregunta que lo motivó.
//!
//! Al leer los correos enviados y los WhatsApp propios, NÚCLEO guarda cada respuesta junto a lo que el
//! cliente había escrito. Cuando el asistente tiene que contestar algo parecido, recibe esas respuestas
//! como ejemplo de trato y de contenido. No sale del computador salvo como parte de esa consulta, no se
//! sincroniza y la persona la borra completa cuando quiera.

use crate::company::CompanySession;
use crate::notes_ops::fold;
use crate::{AppError, AppResult};
use rusqlite::params;
use serde::{Deserialize, Serialize};

/// Cuántas respuestas se guardan: las más nuevas.
pub const MAX_EXAMPLES: i64 = 3_000;
const MAX_CHARS: usize = 1_500;
/// Una respuesta más corta que esto («ok», «gracias») no enseña nada.
const MIN_ANSWER: usize = 25;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct ReplyExample {
    /// "correo" o "whatsapp".
    pub channel: String,
    /// Identificador del mensaje enviado: el mismo no se guarda dos veces.
    pub reference: String,
    pub contact: String,
    pub subject: String,
    /// Lo que escribió el cliente.
    pub question: String,
    /// Lo que respondió el negocio.
    pub answer: String,
    /// Cuándo se envió (RFC 3339 o AAAA-MM-DD).
    pub at: String,
}

fn keep(s: &str, max: usize) -> String {
    s.trim().chars().take(max).collect()
}

/// Palabras de una pregunta que sirven para buscar otras parecidas.
fn keywords(text: &str) -> Vec<String> {
    const COMMON: &[&str] = &[
        "hola",
        "buenos",
        "buenas",
        "dias",
        "tardes",
        "noches",
        "estimado",
        "estimada",
        "estimados",
        "gracias",
        "favor",
        "saludos",
        "cordiales",
        "junto",
        "necesito",
        "quiero",
        "quisiera",
        "podrian",
        "puede",
        "pueden",
        "para",
        "como",
        "esta",
        "este",
        "estos",
        "desde",
        "sobre",
        "porque",
        "cuando",
        "donde",
        "tengo",
        "tiene",
        "tienen",
        "muchas",
        "quedo",
        "atento",
        "atenta",
        "ustedes",
        "adjunto",
        "correo",
        "mensaje",
        "consulta",
        "atte",
        "atentamente",
        "datos",
        "favor",
        "espera",
        "comentarios",
    ];
    let mut out: Vec<String> = Vec::new();
    for w in fold(text).split(' ') {
        if w.chars().count() < 4 || COMMON.contains(&w) || w.chars().all(|c| c.is_ascii_digit()) {
            continue;
        }
        if !out.iter().any(|x| x == w) {
            out.push(w.to_string());
        }
        if out.len() == 14 {
            break;
        }
    }
    out
}

fn example(r: &rusqlite::Row<'_>) -> rusqlite::Result<ReplyExample> {
    Ok(ReplyExample {
        channel: r.get(0)?,
        reference: r.get(1)?,
        contact: r.get(2)?,
        subject: r.get(3)?,
        question: r.get(4)?,
        answer: r.get(5)?,
        at: r.get(6)?,
    })
}
const FIELDS: &str = "e.channel, e.ref, e.contact, e.subject, e.question, e.answer, e.at";

impl CompanySession {
    /// Guarda respuestas del negocio. Las repetidas y las que no enseñan nada se saltan. Devuelve
    /// cuántas eran nuevas.
    pub fn reply_examples_add(&mut self, list: &[ReplyExample]) -> AppResult<usize> {
        self.require("ventas.ver")?;
        let tx = self.db.conn_mut().transaction()?;
        let mut new = 0;
        for e in list.iter().take(200) {
            let clean = |t: &str| keep(&crate::ia_ops::redact(t).0, MAX_CHARS);
            let (q, a) = (clean(&e.question), clean(&e.answer));
            if !matches!(e.channel.as_str(), "correo" | "whatsapp")
                || e.reference.trim().is_empty()
                || q.chars().count() < 4
                || a.chars().count() < MIN_ANSWER
            {
                continue;
            }
            new += tx.execute(
                "INSERT OR IGNORE INTO reply_examples (channel, ref, contact, subject, question, answer, at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    e.channel,
                    keep(&e.reference, 400),
                    keep(&e.contact, 200).to_lowercase(),
                    keep(&e.subject, 200),
                    q,
                    a,
                    keep(&e.at, 40)
                ],
            )?;
        }
        if new > 0 {
            tx.execute(
                "DELETE FROM reply_examples WHERE id NOT IN (SELECT id FROM reply_examples ORDER BY at DESC, id DESC LIMIT ?1)",
                [MAX_EXAMPLES],
            )?;
        }
        tx.commit()?;
        Ok(new)
    }

    /// Respuestas anteriores que sirven de ejemplo para contestar `text`: primero las parecidas y, con
    /// `contact`, lo último que se le respondió a esa misma persona.
    pub fn reply_examples_find(
        &self,
        text: &str,
        contact: &str,
        channel: &str,
        limit: i64,
    ) -> AppResult<Vec<ReplyExample>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let limit = limit.clamp(1, 8);
        let mut out: Vec<ReplyExample> = Vec::new();
        let words = keywords(text);
        if !words.is_empty() {
            let query = words
                .iter()
                .map(|w| format!("\"{w}\""))
                .collect::<Vec<_>>()
                .join(" OR ");
            let mut st = conn.prepare(&format!(
                "SELECT {FIELDS} FROM reply_examples_fts f JOIN reply_examples e ON e.id = f.rowid
                 WHERE reply_examples_fts MATCH ?1
                 ORDER BY bm25(reply_examples_fts) - CASE WHEN e.channel = ?2 THEN 0.5 ELSE 0 END, e.at DESC LIMIT ?3"
            ))?;
            out = st
                .query_map(params![query, channel, limit], example)?
                .collect::<Result<_, _>>()?;
        }
        let who = contact.trim().to_lowercase();
        if !who.is_empty() && !out.iter().any(|e| e.contact == who) {
            let mut st = conn.prepare(&format!(
                "SELECT {FIELDS} FROM reply_examples e WHERE e.contact = ?1 ORDER BY e.at DESC, e.id DESC LIMIT 1"
            ))?;
            out.extend(
                st.query_map([who], example)?
                    .collect::<Result<Vec<_>, _>>()?,
            );
        }
        Ok(out)
    }

    /// Las más nuevas, para sacar de ahí lo que el negocio siempre responde.
    pub fn reply_examples_list(&self, limit: i64) -> AppResult<Vec<ReplyExample>> {
        self.require("ventas.ver")?;
        let mut st = self.db.conn().prepare(&format!(
            "SELECT {FIELDS} FROM reply_examples e ORDER BY e.at DESC, e.id DESC LIMIT ?1"
        ))?;
        Ok(st
            .query_map([limit.clamp(1, 500)], example)?
            .collect::<Result<_, _>>()?)
    }

    /// Cuántas respuestas guarda de cada canal: (correo, WhatsApp).
    pub fn reply_examples_count(&self) -> AppResult<(i64, i64)> {
        self.actor()?;
        Ok(self.db.conn().query_row(
            "SELECT coalesce(sum(channel = 'correo'), 0), coalesce(sum(channel = 'whatsapp'), 0) FROM reply_examples",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    }

    /// Borra todo lo aprendido de las respuestas anteriores. Solo la persona.
    pub fn reply_examples_clear(&mut self) -> AppResult<usize> {
        let user = self.require("config.editar")?.username.clone();
        if self.via_agent() {
            return Err(AppError::Validation(
                "borrar las respuestas de las que aprende el asistente lo hace la persona".into(),
            ));
        }
        let n = self.db.conn().execute("DELETE FROM reply_examples", [])?;
        crate::sales_ops::log(
            self.db.conn(),
            &user,
            "delete",
            "asistente",
            "respuestas",
            &format!("Borró las {n} respuestas anteriores de las que aprende el asistente"),
            None,
        )?;
        Ok(n)
    }
}
