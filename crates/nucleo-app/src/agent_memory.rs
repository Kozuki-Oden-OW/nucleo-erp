//! Memoria del negocio: lo que los agentes deben saber para trabajar como trabaja este negocio,
//! con su origen, su fecha y su vigencia.
//!
//! Cada recuerdo es una frase con cuatro datos que lo hacen confiable: **de dónde salió** (lo dijo
//! la persona, es una corrección, viene de un documento o lo propuso un agente), **quién** lo
//! anotó, **desde cuándo** vale y **hasta cuándo**. Solo lo «vigente» y dentro de su fecha llega a
//! los agentes. Lo que propone un agente queda como «propuesta» y no rige hasta que una persona lo
//! acepta: un agente no puede enseñarse reglas a sí mismo.
//!
//! La búsqueda es por texto (FTS5, sin tildes) y se queda dentro de este negocio: cada empresa
//! tiene su base y su memoria; nada cruza de una a otra.
//!
//! Convive con las «Notas del negocio» (`notes_ops.rs`), que son el texto libre que la persona
//! escribe a mano; esta memoria es la versión ordenada que usan las misiones.

use crate::company::CompanySession;
use crate::notes_ops::{clean_note, fold, has_long_number};
use crate::sales_ops::{local_today, log};
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

pub const KINDS: [&str; 4] = ["regla", "hecho", "preferencia", "aprendizaje"];
pub const MAX_TEXT: usize = 600;
pub const MAX_TOPIC: usize = 40;
/// Propuestas de agentes que pueden estar esperando a la persona.
pub const MAX_PROPOSED: i64 = 40;

#[derive(Debug, Clone, Serialize)]
pub struct MemoryItem {
    pub uid: String,
    pub kind: String,
    pub topic: String,
    pub text: String,
    /// "persona", "correccion", "documento" o "agente".
    pub source: String,
    pub source_ref: Option<String>,
    pub author: String,
    /// "vigente", "propuesta" o "retirada".
    pub status: String,
    pub valid_from: String,
    pub valid_until: Option<String>,
    /// Vigente pero ya pasó su fecha: no llega a los agentes.
    pub expired: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct MemoryInput {
    pub kind: String,
    pub topic: String,
    pub text: String,
    /// De dónde salió (una conversación, un documento, una misión).
    pub source_ref: Option<String>,
    /// AAAA-MM-DD; vacío = no vence.
    pub valid_until: Option<String>,
    /// Viene de un documento que la persona cargó (solo vale cuando lo anota la persona).
    pub from_document: bool,
}

const COLS: &str = "m.uid, m.kind, m.topic, m.text, m.source, m.source_ref, m.author, m.status, m.valid_from, m.valid_until, m.created_at, m.updated_at";

fn item(r: &rusqlite::Row<'_>, today: &str) -> rusqlite::Result<MemoryItem> {
    let valid_until: Option<String> = r.get(9)?;
    Ok(MemoryItem {
        uid: r.get(0)?,
        kind: r.get(1)?,
        topic: r.get(2)?,
        text: r.get(3)?,
        source: r.get(4)?,
        source_ref: r.get(5)?,
        author: r.get(6)?,
        status: r.get(7)?,
        valid_from: r.get(8)?,
        expired: valid_until.as_deref().is_some_and(|d| d < today),
        valid_until,
        created_at: r.get(10)?,
        updated_at: r.get(11)?,
    })
}

fn bad(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// Convierte lo que escribe alguien en una consulta de FTS segura: solo palabras, cada una entre
/// comillas y con prefijo, unidas por OR (basta que calce una; el orden lo da la relevancia).
pub fn fts_query(raw: &str) -> String {
    fold(raw)
        .split_whitespace()
        .filter(|w| w.chars().count() >= 3)
        .take(12)
        .map(|w| format!("\"{w}\"*"))
        .collect::<Vec<_>>()
        .join(" OR ")
}

impl CompanySession {
    fn memory_clean(&self, m: &MemoryInput) -> AppResult<(String, String, String, Option<String>)> {
        if !KINDS.contains(&m.kind.as_str()) {
            return Err(bad(format!(
                "tipo de recuerdo desconocido: {}. Los que hay: {}",
                m.kind,
                KINDS.join(", ")
            )));
        }
        let text = clean_note(&m.text);
        let n = text.chars().count();
        if n < 8 {
            return Err(bad(
                "el recuerdo está vacío o es demasiado corto: escribe una frase completa",
            ));
        }
        if n > MAX_TEXT {
            return Err(bad(format!(
                "el recuerdo tiene {n} caracteres y el máximo es {MAX_TEXT}: una idea por recuerdo"
            )));
        }
        if has_long_number(&text) {
            return Err(bad(
                "la memoria no guarda números de cuenta, de tarjeta ni claves",
            ));
        }
        let topic: String = fold(&m.topic).chars().take(MAX_TOPIC).collect();
        let until = m
            .valid_until
            .as_deref()
            .map(str::trim)
            .filter(|d| !d.is_empty())
            .map(str::to_string);
        if let Some(d) = &until {
            let ok: bool = self
                .db
                .conn()
                .query_row("SELECT date(?1) IS ?1", [d], |r| r.get(0))?;
            if !ok {
                return Err(bad("la fecha de vencimiento va como AAAA-MM-DD"));
            }
        }
        Ok((m.kind.clone(), topic, text, until))
    }

    fn memory_by_uid(&self, uid: &str) -> AppResult<MemoryItem> {
        let today = local_today(self.db.conn())?;
        self.db
            .conn()
            .query_row(
                &format!("SELECT {COLS} FROM agent_memory m WHERE m.uid = ?1"),
                [uid],
                |r| item(r, &today),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("el recuerdo".into()))
    }

    /// Anota un recuerdo. Si lo anota la persona, rige de inmediato; si lo anota el agente, queda
    /// como propuesta hasta que la persona la acepte.
    pub fn memory_add(&mut self, m: &MemoryInput) -> AppResult<MemoryItem> {
        let user = self.require("ventas.ver")?.username.clone();
        let (kind, topic, text, until) = self.memory_clean(m)?;
        let agent = self.agent_in_effect();
        let conn = self.db.conn();
        let today = local_today(conn)?;
        // Lo mismo no se anota dos veces.
        let key = fold(&text);
        let mut st = conn.prepare(
            "SELECT uid, text FROM agent_memory WHERE status IN ('vigente', 'propuesta')",
        )?;
        let same: Option<String> = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .filter_map(Result::ok)
            .find(|(_, t)| fold(t) == key)
            .map(|(u, _)| u);
        drop(st);
        if let Some(uid) = same {
            return self.memory_by_uid(&uid);
        }
        if agent {
            let waiting: i64 = conn.query_row(
                "SELECT count(*) FROM agent_memory WHERE status = 'propuesta'",
                [],
                |r| r.get(0),
            )?;
            if waiting >= MAX_PROPOSED {
                return Err(bad(format!(
                    "ya hay {MAX_PROPOSED} recuerdos propuestos esperando a la persona: se revisan en Agentes → Memoria"
                )));
            }
        }
        let uid = uuid::Uuid::now_v7().to_string();
        let now = now_utc();
        let author = self.audit_name(&user);
        let (source, status) = if agent {
            ("agente", "propuesta")
        } else if m.from_document {
            ("documento", "vigente")
        } else {
            ("persona", "vigente")
        };
        conn.execute(
            "INSERT INTO agent_memory (uid, kind, topic, text, source, source_ref, author, status,
                valid_from, valid_until, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![
                uid,
                kind,
                topic,
                text,
                source,
                m.source_ref
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty()),
                author,
                status,
                today,
                until,
                now
            ],
        )?;
        log(
            conn,
            &author,
            "agente.memoria",
            "memoria",
            &uid,
            &format!(
                "{}: {text}",
                if agent {
                    "Propuso un recuerdo"
                } else {
                    "Anotó un recuerdo"
                }
            ),
            None,
        )?;
        self.memory_by_uid(&uid)
    }

    /// La persona corrige un recuerdo: el anterior se retira y queda el nuevo, enlazado al que
    /// reemplaza (así se ve qué se sabía antes y desde cuándo cambió).
    pub fn memory_correct(&mut self, uid: &str, m: &MemoryInput) -> AppResult<MemoryItem> {
        let user = self.require("ventas.ver")?.username.clone();
        self.person_only("corregir la memoria del negocio")?;
        let (kind, topic, text, until) = self.memory_clean(m)?;
        let old_id: i64 = self
            .db
            .conn()
            .query_row(
                "SELECT id FROM agent_memory WHERE uid = ?1 AND status <> 'retirada'",
                [uid],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("el recuerdo (o ya está retirado)".into()))?;
        let new_uid = uuid::Uuid::now_v7().to_string();
        let now = now_utc();
        let today = local_today(self.db.conn())?;
        let tx = self.db.conn_mut().transaction()?;
        tx.execute(
            "UPDATE agent_memory SET status = 'retirada', retired_by = ?2, updated_at = ?3 WHERE id = ?1",
            params![old_id, user, now],
        )?;
        tx.execute(
            "INSERT INTO agent_memory (uid, kind, topic, text, source, source_ref, author, status,
                valid_from, valid_until, created_at, updated_at, replaces_id)
             VALUES (?1, ?2, ?3, ?4, 'correccion', ?5, ?6, 'vigente', ?7, ?8, ?9, ?9, ?10)",
            params![
                new_uid,
                kind,
                topic,
                text,
                m.source_ref
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty()),
                user,
                today,
                until,
                now,
                old_id
            ],
        )?;
        log(
            &tx,
            &user,
            "agente.memoria",
            "memoria",
            &new_uid,
            &format!("Corrigió un recuerdo: {text}"),
            None,
        )?;
        tx.commit()?;
        self.memory_by_uid(&new_uid)
    }

    /// La persona acepta o descarta lo que propuso un agente.
    pub fn memory_resolve(&mut self, uid: &str, accept: bool) -> AppResult<MemoryItem> {
        let user = self.require("ventas.ver")?.username.clone();
        self.person_only("aceptar un recuerdo propuesto")?;
        let n = self.db.conn().execute(
            "UPDATE agent_memory SET status = ?2, retired_by = ?3, updated_at = ?4
             WHERE uid = ?1 AND status = 'propuesta'",
            params![
                uid,
                if accept { "vigente" } else { "retirada" },
                if accept { None } else { Some(user.as_str()) },
                now_utc()
            ],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(
                "la propuesta (o ya fue resuelta)".into(),
            ));
        }
        let it = self.memory_by_uid(uid)?;
        log(
            self.db.conn(),
            &user,
            "agente.memoria",
            "memoria",
            uid,
            &format!(
                "{} un recuerdo propuesto: {}",
                if accept { "Aceptó" } else { "Descartó" },
                it.text
            ),
            None,
        )?;
        Ok(it)
    }

    /// La persona retira un recuerdo: deja de llegar a los agentes (no se borra).
    pub fn memory_retire(&mut self, uid: &str) -> AppResult<()> {
        let user = self.require("ventas.ver")?.username.clone();
        self.person_only("retirar un recuerdo")?;
        let n = self.db.conn().execute(
            "UPDATE agent_memory SET status = 'retirada', retired_by = ?2, updated_at = ?3
             WHERE uid = ?1 AND status <> 'retirada'",
            params![uid, user, now_utc()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound(
                "el recuerdo (o ya está retirado)".into(),
            ));
        }
        log(
            self.db.conn(),
            &user,
            "agente.memoria",
            "memoria",
            uid,
            "Retiró un recuerdo",
            None,
        )?;
        Ok(())
    }

    /// La memoria para la pantalla: `status` vacío = lo vigente y lo propuesto.
    pub fn memory_list(&self, status: &str, topic: &str) -> AppResult<Vec<MemoryItem>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let topic = fold(topic);
        let mut st = conn.prepare(&format!(
            "SELECT {COLS} FROM agent_memory m
             WHERE (?1 = '' AND m.status IN ('vigente', 'propuesta') OR m.status = ?1)
               AND (?2 = '' OR m.topic = ?2)
             ORDER BY m.status = 'propuesta' DESC, m.topic, m.id DESC LIMIT 500"
        ))?;
        let rows = st
            .query_map(params![status, topic], |r| item(r, &today))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Busca en la memoria lo que sirve para una tarea. Solo devuelve lo vigente y dentro de su
    /// fecha: una propuesta sin aceptar o un recuerdo vencido no llegan a los agentes.
    pub fn memory_search(&self, query: &str, limit: u32) -> AppResult<Vec<MemoryItem>> {
        self.require("ventas.ver")?;
        let q = fts_query(query);
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let mut st = conn.prepare(&format!(
            "SELECT {COLS} FROM agent_memory_fts f JOIN agent_memory m ON m.id = f.rowid
             WHERE agent_memory_fts MATCH ?1 AND m.status = 'vigente'
               AND m.valid_from <= ?2 AND (m.valid_until IS NULL OR m.valid_until >= ?2)
             ORDER BY bm25(agent_memory_fts), m.id DESC LIMIT ?3"
        ))?;
        let rows = st
            .query_map(params![q, today, limit.clamp(1, 50)], |r| item(r, &today))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    /// Las reglas y preferencias vigentes de un tema, listas para entregárselas a un especialista
    /// (una por línea, con su origen). Tema vacío = todas.
    pub fn memory_context(&self, topic: &str, max_chars: usize) -> AppResult<String> {
        let mut out = String::new();
        for m in self
            .memory_list("vigente", topic)?
            .into_iter()
            .filter(|m| !m.expired)
        {
            let line = format!("- [{}] {} ({})\n", m.kind, m.text, m.source);
            if out.chars().count() + line.chars().count() > max_chars {
                break;
            }
            out.push_str(&line);
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_consulta_de_busqueda_solo_lleva_palabras() {
        assert_eq!(
            fts_query("¿Envíos a Punta Arenas?"),
            "\"envios\"* OR \"punta\"* OR \"arenas\"*"
        );
        // Nada de operadores ni comillas de quien escribe: se vuelven palabras o desaparecen.
        assert_eq!(fts_query("correo\" OR 1=1 --"), "\"correo\"*");
        assert_eq!(fts_query("a de el"), "");
        assert_eq!(
            fts_query("NEAR(factura* boleta)"),
            "\"nearfactura\"* OR \"boleta\"*"
        );
    }
}
