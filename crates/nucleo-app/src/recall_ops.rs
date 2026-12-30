//! Lo que el asistente recuerda de un día para otro (D-ASIST-11, D-ASIST-12 y D-ASIST-13).
//!
//! - **Conversaciones**: qué se le pidió y qué respondió, por persona. Un resumen de las últimas
//!   acompaña cada conversación nueva (`assistant_recall`) y las anteriores se buscan.
//! - **Procedimientos**: el paso a paso que la persona explicó una vez. Con el mismo nombre que una
//!   receta de NÚCLEO, manda el del negocio.
//! - **Pasadas**: los pasos de la pasada completa, con lo que encontró cada uno, lo que propone y el
//!   informe. Si NÚCLEO se cierra a la mitad, sigue donde quedó.
//!
//! El resumen lo arma NÚCLEO con lo guardado, sin llamar al modelo. Las conversaciones son de quien
//! las tuvo: otro usuario no las ve ni llegan a las suyas. Antes de guardar se tapan claves y números
//! de tarjeta. Todo queda en la base cifrada del negocio y se borra solo a los 180 días.

use crate::company::CompanySession;
use crate::ia_ops::redact as hide_secrets;
use crate::inventory_ops::{date_ord, date_str};
use crate::notes_ops::{clean_note, fold, has_long_number};
use crate::sales_ops::{local_today, log};
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Días que se guardan conversaciones y pasadas.
pub const KEEP_DAYS: i64 = 180;
/// Días hacia atrás y largo de lo que acompaña una conversación nueva.
const RECALL_DAYS: i64 = 14;
const RECALL_CHARS: usize = 3_600;
/// Largo de lo que se guarda para retomar una conversación con el modelo.
const MAX_MESSAGES: usize = 400_000;
const MAX_TEXT: usize = 20_000;
pub const MAX_PROCEDURE: usize = 12_000;
const MAX_PROCEDURES: i64 = 40;
const MAX_PASS_JSON: usize = 600_000;

/// Una herramienta usada en un pedido y cómo terminó.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TurnAction {
    pub name: String,
    /// "ok", "error" o "rechazada".
    pub status: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct TurnInput {
    /// Conversación a la que pertenece; vacío = empieza una.
    pub chat_uid: Option<String>,
    pub ask: String,
    pub answer: String,
    pub actions: Vec<TurnAction>,
    pub cost_nano: i64,
    /// "listo", "detenido", "pasos" o "error".
    pub ended: String,
    /// La conversación con el modelo, ya resumida, para retomarla.
    pub messages: Value,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChatTurn {
    pub id: i64,
    pub at: String,
    pub ask: String,
    pub answer: String,
    pub actions: Vec<TurnAction>,
    pub cost_nano: i64,
    pub ended: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChatHead {
    pub uid: String,
    pub title: String,
    pub started_at: String,
    pub last_at: String,
    pub turns: i64,
    /// Con qué terminó, breve.
    pub preview: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Chat {
    #[serde(flatten)]
    pub head: ChatHead,
    pub list: Vec<ChatTurn>,
    pub messages: Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Procedure {
    pub name: String,
    pub title: String,
    pub text: String,
    pub updated_at: String,
    pub updated_by: String,
}

/// Un paso de la pasada.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct PassStep {
    pub id: String,
    pub label: String,
    /// "pendiente", "haciendo", "listo", "omitido" o "error".
    pub state: String,
    /// Lo que encontró, o por qué no se pudo.
    pub result: String,
}

/// Algo que la pasada propone y espera el «sí» de la persona.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PassProposal {
    pub id: u32,
    /// "respuesta", "dinero", "envio", "venta", "ayuda" u "otro".
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub tool: Option<String>,
    pub args: Value,
    /// "propuesta", "hecha", "descartada" o "fallo".
    pub state: String,
    pub outcome: String,
    /// Parte de la pasada que la dejó («correos», «banco»…): dice qué especialista fue.
    pub part: String,
    /// La persona corrigió el texto o los datos antes de aprobarla.
    pub edited: bool,
    /// Lo que NÚCLEO encontró dudoso al revisarla (un monto sin respaldo, un dato por completar).
    pub warn: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Pass {
    /// Especialista que la hizo en su turno; vacío = la pasada completa.
    pub agent: String,
    pub uid: String,
    pub day: String,
    /// "en_curso", "lista" o "detenida".
    pub status: String,
    pub extra: String,
    pub steps: Vec<PassStep>,
    pub proposals: Vec<PassProposal>,
    pub report: String,
    pub cost_nano: i64,
    pub started_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct PassSave {
    pub status: String,
    pub extra: String,
    pub steps: Vec<PassStep>,
    pub proposals: Vec<PassProposal>,
    pub report: String,
    pub cost_nano: i64,
}

fn bad(msg: impl Into<String>) -> AppError {
    AppError::Validation(msg.into())
}

/// Recorta por caracteres, con puntos suspensivos si faltó algo.
fn cut(s: &str, max: usize) -> String {
    let one: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.chars().count() <= max {
        return one;
    }
    let mut out: String = one.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

fn keep(s: &str, max: usize) -> String {
    hide_secrets(s.trim()).0.chars().take(max).collect()
}

/// «2026-12-28» → «28-12-2026».
fn dmy(day: &str) -> String {
    match day.split('-').collect::<Vec<_>>()[..] {
        [y, m, d] => format!("{d}-{m}-{y}"),
        _ => day.to_string(),
    }
}

/// Hora local de una marca UTC guardada.
fn local_time(conn: &Connection, at: &str) -> AppResult<String> {
    Ok(conn
        .query_row("SELECT strftime('%H:%M', ?1, 'localtime')", [at], |r| {
            r.get::<_, Option<String>>(0)
        })?
        .unwrap_or_default())
}

fn turn(r: &Row<'_>) -> rusqlite::Result<ChatTurn> {
    let actions: String = r.get(4)?;
    Ok(ChatTurn {
        id: r.get(0)?,
        at: r.get(1)?,
        ask: r.get(2)?,
        answer: r.get(3)?,
        actions: serde_json::from_str(&actions).unwrap_or_default(),
        cost_nano: r.get(5)?,
        ended: r.get(6)?,
    })
}
const TURN: &str = "t.id, t.at, t.ask, t.answer, t.actions, t.cost_nano, t.ended";

const HEAD: &str = "SELECT c.uid, c.title, c.started_at, c.last_at,
        (SELECT count(*) FROM assistant_turns t WHERE t.chat_id = c.id),
        coalesce((SELECT t.answer FROM assistant_turns t WHERE t.chat_id = c.id ORDER BY t.id DESC LIMIT 1), '')
    FROM assistant_chats c";
fn head(r: &Row<'_>) -> rusqlite::Result<ChatHead> {
    Ok(ChatHead {
        uid: r.get(0)?,
        title: r.get(1)?,
        started_at: r.get(2)?,
        last_at: r.get(3)?,
        turns: r.get(4)?,
        preview: cut(&r.get::<_, String>(5)?, 160),
    })
}

fn pass(r: &Row<'_>) -> rusqlite::Result<Pass> {
    let (steps, proposals): (String, String) = (r.get(4)?, r.get(5)?);
    Ok(Pass {
        uid: r.get(0)?,
        day: r.get(1)?,
        status: r.get(2)?,
        extra: r.get(3)?,
        steps: serde_json::from_str(&steps).unwrap_or_default(),
        proposals: serde_json::from_str(&proposals).unwrap_or_default(),
        report: r.get(6)?,
        cost_nano: r.get(7)?,
        started_at: r.get(8)?,
        updated_at: r.get(9)?,
        agent: r.get(10)?,
    })
}
const PASS: &str =
    "SELECT uid, day, status, extra, steps, proposals, report, cost_nano, started_at, updated_at, agent
    FROM assistant_passes";

/// Nombre de un procedimiento: minúsculas, números y guiones, como las recetas.
fn slug(raw: &str) -> String {
    fold(&raw.replace(['-', '_'], " "))
        .chars()
        .map(|c| if c == 'ñ' { 'n' } else { c })
        .collect::<String>()
        .split(' ')
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .take(60)
        .collect()
}

impl CompanySession {
    /* ───────────── Conversaciones ───────────── */

    /// Guarda un pedido y su respuesta. Devuelve la conversación donde quedó.
    pub fn assistant_chat_save(&mut self, t: &TurnInput) -> AppResult<String> {
        self.actor()?;
        let ask = keep(&t.ask, MAX_TEXT);
        if ask.is_empty() {
            return Err(bad("no hay nada que guardar"));
        }
        let ended = match t.ended.as_str() {
            e @ ("listo" | "detenido" | "pasos" | "error") => e,
            _ => "listo",
        };
        // Lo que pesa demasiado no se guarda para retomar: quedan el pedido y la respuesta.
        let messages = hide_secrets(&t.messages.to_string()).0;
        let messages = if t.messages.is_array()
            && messages.len() <= MAX_MESSAGES
            && serde_json::from_str::<Value>(&messages).is_ok()
        {
            messages
        } else {
            "[]".into()
        };
        let user = self.user_id();
        let now = now_utc();
        let tx = self.db.conn_mut().transaction()?;
        let day = local_today(&tx)?;
        let found: Option<(i64, String)> = match t.chat_uid.as_deref().filter(|u| !u.is_empty()) {
            Some(u) => tx
                .query_row(
                    "SELECT id, uid FROM assistant_chats WHERE uid = ?1 AND user_id IS ?2",
                    params![u, user],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?,
            None => None,
        };
        let (id, uid) = match found {
            Some(x) => x,
            None => {
                let uid = uuid::Uuid::now_v7().to_string();
                tx.execute(
                    "INSERT INTO assistant_chats (uid, user_id, title, started_at, last_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                    params![uid, user, cut(&ask, 80), now],
                )?;
                (tx.last_insert_rowid(), uid)
            }
        };
        tx.execute(
            "INSERT INTO assistant_turns (chat_id, day, at, ask, answer, actions, cost_nano, ended)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                day,
                now,
                ask,
                keep(&t.answer, MAX_TEXT),
                serde_json::to_string(&t.actions.iter().take(200).collect::<Vec<_>>())
                    .unwrap_or_else(|_| "[]".into()),
                t.cost_nano.max(0),
                ended
            ],
        )?;
        tx.execute(
            "UPDATE assistant_chats SET last_at = ?2, messages = ?3 WHERE id = ?1",
            params![id, now, messages],
        )?;
        tx.commit()?;
        Ok(uid)
    }

    /// Las conversaciones de quien pregunta, la más reciente primero. `query` busca en lo que se pidió
    /// y en lo que respondió.
    pub fn assistant_chats(&self, query: &str, limit: i64) -> AppResult<Vec<ChatHead>> {
        self.actor()?;
        let conn = self.db.conn();
        let q = query.trim();
        let mut st = conn.prepare(&format!(
            "{HEAD} WHERE c.user_id IS ?1 AND (?2 = '' OR EXISTS (SELECT 1 FROM assistant_turns t
                WHERE t.chat_id = c.id AND (t.ask LIKE ?3 ESCAPE '\\' OR t.answer LIKE ?3 ESCAPE '\\')))
             ORDER BY c.last_at DESC LIMIT ?4"
        ))?;
        let rows = st.query_map(
            params![self.user_id(), q, like(q), limit.clamp(1, 200)],
            head,
        )?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn assistant_chat(&self, uid: &str) -> AppResult<Chat> {
        self.actor()?;
        let conn = self.db.conn();
        let head = conn
            .query_row(
                &format!("{HEAD} WHERE c.uid = ?1 AND c.user_id IS ?2"),
                params![uid, self.user_id()],
                head,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("esa conversación".into()))?;
        let mut st = conn.prepare(&format!(
            "SELECT {TURN} FROM assistant_turns t JOIN assistant_chats c ON c.id = t.chat_id WHERE c.uid = ?1 ORDER BY t.id"
        ))?;
        let list = st.query_map([uid], turn)?.collect::<Result<_, _>>()?;
        let messages: String = conn.query_row(
            "SELECT messages FROM assistant_chats WHERE uid = ?1",
            [uid],
            |r| r.get(0),
        )?;
        Ok(Chat {
            head,
            list,
            messages: serde_json::from_str(&messages).unwrap_or(Value::Array(Vec::new())),
        })
    }

    /// Borra una conversación. Solo la persona: el asistente no borra lo que se le pidió.
    pub fn assistant_chat_delete(&mut self, uid: &str) -> AppResult<()> {
        self.actor()?;
        if self.via_agent() {
            return Err(bad("las conversaciones las borra la persona"));
        }
        let n = self.db.conn().execute(
            "DELETE FROM assistant_chats WHERE uid = ?1 AND user_id IS ?2",
            params![uid, self.user_id()],
        )?;
        if n == 0 {
            return Err(AppError::NotFound("esa conversación".into()));
        }
        Ok(())
    }

    /// Lo último que se hizo con el asistente, para acompañar una conversación nueva: de lo más
    /// reciente a lo más antiguo, sin la conversación en curso (`current`). Vacío si no hay nada.
    pub fn assistant_recall(&self, current: &str) -> AppResult<String> {
        self.actor()?;
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let user = self.user_id();
        let from = date_ord(&today).map(|d| date_str(d - RECALL_DAYS));
        let mut out: Vec<String> = Vec::new();
        let mut size = 0usize;
        // La última pasada: cuándo fue y qué quedó esperando.
        let last: Option<Pass> = conn
            .query_row(
                &format!("{PASS} WHERE user_id IS ?1 AND day >= ?2 ORDER BY id DESC LIMIT 1"),
                params![user, from],
                pass,
            )
            .optional()?;
        if let Some(p) = last {
            let open: Vec<String> = p
                .proposals
                .iter()
                .filter(|x| x.state == "propuesta")
                .map(|x| cut(&x.title, 90))
                .collect();
            let missed: Vec<&str> = p
                .steps
                .iter()
                .filter(|s| matches!(s.state.as_str(), "error" | "omitido" | "pendiente"))
                .map(|s| s.label.as_str())
                .collect();
            let mut line = format!(
                "- Última pasada completa: {} {}, {}.",
                when(&p.day, &today),
                local_time(conn, &p.started_at)?,
                match p.status.as_str() {
                    "lista" => "terminada",
                    "en_curso" => "sin terminar",
                    _ => "detenida",
                }
            );
            if !missed.is_empty() {
                line.push_str(&format!(" No se revisó: {}.", missed.join(", ")));
            }
            if !open.is_empty() {
                line.push_str(&format!(
                    " Quedó esperando el sí de la persona ({}): {}.",
                    open.len(),
                    open.iter().take(8).cloned().collect::<Vec<_>>().join("; ")
                ));
            }
            size += line.chars().count();
            out.push(line);
        }
        let mut st = conn.prepare(
            "SELECT t.day, t.at, t.ask, t.answer, t.id FROM assistant_turns t JOIN assistant_chats c ON c.id = t.chat_id
              WHERE c.user_id IS ?1 AND c.uid <> ?2 AND t.day >= ?3 ORDER BY t.id DESC LIMIT 40",
        )?;
        let rows: Vec<(String, String, String, String, i64)> = st
            .query_map(params![user, current, from], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<_, _>>()?;
        for (i, (day, at, ask, answer, id)) in rows.iter().enumerate() {
            // Lo reciente, con más detalle.
            let (a, b) = if i < 3 { (220, 700) } else { (120, 220) };
            let line = format!(
                "- {} {} [n.º {id}] Te pidieron: «{}». Respondiste: {}",
                when(day, &today),
                local_time(conn, at)?,
                cut(ask, a),
                if answer.trim().is_empty() {
                    "(no alcanzaste a responder)".into()
                } else {
                    cut(answer, b)
                }
            );
            size += line.chars().count();
            if size > RECALL_CHARS && !out.is_empty() {
                break;
            }
            out.push(line);
        }
        Ok(out.join("\n"))
    }

    /// Busca en lo que se conversó antes (herramienta `conversaciones`): por palabras, por día o un
    /// pedido completo por su número.
    pub fn assistant_history(&self, query: &str, day: &str, id: i64) -> AppResult<String> {
        self.actor()?;
        let conn = self.db.conn();
        let user = self.user_id();
        let today = local_today(conn)?;
        if id > 0 {
            let t = conn
                .query_row(
                    &format!(
                        "SELECT {TURN}, t.day FROM assistant_turns t JOIN assistant_chats c ON c.id = t.chat_id
                          WHERE t.id = ?1 AND c.user_id IS ?2"
                    ),
                    params![id, user],
                    |r| Ok((turn(r)?, r.get::<_, String>(7)?)),
                )
                .optional()?
                .ok_or_else(|| AppError::NotFound("ese pedido anterior".into()))?;
            let (t, d) = t;
            return Ok(format!(
                "{} {} [n.º {}]\nPIDIERON: {}\n\nRESPONDISTE: {}",
                when(&d, &today),
                local_time(conn, &t.at)?,
                t.id,
                t.ask,
                t.answer
            ));
        }
        let day = day.trim();
        if !day.is_empty() && date_ord(day).is_none() {
            return Err(bad("la fecha va como AAAA-MM-DD"));
        }
        // Cada palabra tiene que aparecer en el pedido o en la respuesta.
        let words: Vec<String> = query
            .split_whitespace()
            .filter(|w| w.chars().count() >= 3)
            .take(6)
            .map(like)
            .collect();
        let mut sql = "SELECT t.day, t.at, t.ask, t.answer, t.id FROM assistant_turns t JOIN assistant_chats c ON c.id = t.chat_id
              WHERE c.user_id IS ?1 AND (?2 = '' OR t.day = ?2)"
            .to_string();
        for i in 0..words.len() {
            let n = i + 3;
            sql.push_str(&format!(
                " AND (t.ask LIKE ?{n} ESCAPE '\\' OR t.answer LIKE ?{n} ESCAPE '\\')"
            ));
        }
        sql.push_str(" ORDER BY t.id DESC LIMIT 12");
        let mut args: Vec<Box<dyn rusqlite::ToSql>> =
            vec![Box::new(user), Box::new(day.to_string())];
        for w in words {
            args.push(Box::new(w));
        }
        let mut st = conn.prepare(&sql)?;
        let rows: Vec<(String, String, String, String, i64)> = st
            .query_map(
                rusqlite::params_from_iter(args.iter().map(|a| a.as_ref())),
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )?
            .collect::<Result<_, _>>()?;
        if rows.is_empty() {
            return Ok(if day.is_empty() && query.trim().is_empty() {
                "Todavía no hay conversaciones guardadas con esta persona.".into()
            } else {
                "No hay conversaciones guardadas que calcen con eso. NÚCLEO las guarda desde la versión que trae la memoria entre días: lo anterior no está.".into()
            });
        }
        let mut out = vec![format!(
            "{} pedidos anteriores (el más reciente primero). Para leer uno completo: conversaciones con «ver» y su número.",
            rows.len()
        )];
        for (d, at, ask, answer, id) in &rows {
            out.push(format!(
                "- {} {} [n.º {id}] Pidieron: «{}». Respondiste: {}",
                when(d, &today),
                local_time(conn, at)?,
                cut(ask, 200),
                cut(answer, 500)
            ));
        }
        Ok(out.join("\n"))
    }

    /* ───────────── Procedimientos ───────────── */

    pub fn assistant_procedures(&self) -> AppResult<Vec<Procedure>> {
        self.actor()?;
        let mut st = self.db.conn().prepare(
            "SELECT name, title, text, updated_at, updated_by FROM assistant_procedures ORDER BY title",
        )?;
        let rows = st.query_map([], |r| {
            Ok(Procedure {
                name: r.get(0)?,
                title: r.get(1)?,
                text: r.get(2)?,
                updated_at: r.get(3)?,
                updated_by: r.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Guarda (o reemplaza) un procedimiento del negocio. El agente lo hace cuando la persona se lo
    /// explicó o se lo pidió: eso lo decide la interfaz mirando su mensaje, igual que con la memoria.
    pub fn assistant_procedure_save(
        &mut self,
        name: &str,
        title: &str,
        text: &str,
    ) -> AppResult<Procedure> {
        let user = self.actor()?.username.clone();
        let title = clean_note(title);
        let key = slug(if name.trim().is_empty() { &title } else { name });
        if key.len() < 3 || title.chars().count() < 4 {
            return Err(bad("el procedimiento necesita un nombre"));
        }
        let text: String = text.replace("\r\n", "\n").trim().to_string();
        let n = text.chars().count();
        if n < 40 {
            return Err(bad("escribe los pasos del procedimiento"));
        }
        if n > MAX_PROCEDURE {
            return Err(bad(format!(
                "el procedimiento tiene {n} caracteres y el máximo es {MAX_PROCEDURE}: deja los pasos y las reglas"
            )));
        }
        if text.lines().any(has_long_number) || hide_secrets(&text).1 > 0 {
            return Err(bad(
                "un procedimiento no guarda claves ni números de cuenta o de tarjeta",
            ));
        }
        let by = self.audit_name(&user);
        let now = now_utc();
        let conn = self.db.conn();
        let exists: bool = conn.query_row(
            "SELECT EXISTS (SELECT 1 FROM assistant_procedures WHERE name = ?1)",
            [&key],
            |r| r.get(0),
        )?;
        let count: i64 = conn.query_row("SELECT count(*) FROM assistant_procedures", [], |r| {
            r.get(0)
        })?;
        if !exists && count >= MAX_PROCEDURES {
            return Err(bad(format!(
                "ya hay {MAX_PROCEDURES} procedimientos: borra uno que no se use"
            )));
        }
        conn.execute(
            "INSERT INTO assistant_procedures (name, title, text, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (name) DO UPDATE SET title = ?2, text = ?3, updated_at = ?4, updated_by = ?5",
            params![key, title, text, now, by],
        )?;
        log(
            conn,
            &by,
            if exists { "update" } else { "create" },
            "asistente",
            "procedimiento",
            &format!("Guardó el procedimiento «{title}» ({n} caracteres)"),
            None,
        )?;
        Ok(Procedure {
            name: key,
            title,
            text,
            updated_at: now,
            updated_by: by,
        })
    }

    /// Borra un procedimiento: quien administra el negocio, o quien lo enseñó.
    pub fn assistant_procedure_delete(&mut self, name: &str) -> AppResult<()> {
        let user = self.actor()?.username.clone();
        if self.via_agent() {
            return Err(bad("los procedimientos los borra la persona"));
        }
        let mine = self
            .assistant_procedures()?
            .iter()
            .any(|p| p.name == name && p.updated_by.split(" (").next() == Some(user.as_str()));
        if !mine {
            self.require("config.editar")?;
        }
        let conn = self.db.conn();
        if conn.execute("DELETE FROM assistant_procedures WHERE name = ?1", [name])? == 0 {
            return Err(AppError::NotFound("ese procedimiento".into()));
        }
        log(
            conn,
            &self.audit_name(&user),
            "delete",
            "asistente",
            "procedimiento",
            &format!("Borró el procedimiento «{name}»"),
            None,
        )?;
        Ok(())
    }

    /* ───────────── Pasadas ───────────── */

    /// Empieza una pasada. Si había otra a medias de esta persona, queda detenida.
    /// `agent`: el especialista, si es un turno; vacío = la pasada completa.
    pub fn assistant_pass_start(
        &mut self,
        extra: &str,
        steps: &[PassStep],
        agent: &str,
    ) -> AppResult<Pass> {
        self.actor()?;
        if !agent.is_empty() && crate::agents::spec(agent).is_none_or(|a| a.parts.is_empty()) {
            return Err(bad("ese especialista no tiene turnos"));
        }
        if steps.is_empty() || steps.len() > 30 {
            return Err(bad("la pasada necesita sus pasos"));
        }
        let user = self.user_id();
        let now = now_utc();
        let uid = uuid::Uuid::now_v7().to_string();
        let json = serde_json::to_string(steps).map_err(|e| bad(e.to_string()))?;
        let tx = self.db.conn_mut().transaction()?;
        let day = local_today(&tx)?;
        tx.execute(
            "UPDATE assistant_passes SET status = 'detenida', updated_at = ?2 WHERE status = 'en_curso' AND user_id IS ?1",
            params![user, now],
        )?;
        tx.execute(
            "INSERT INTO assistant_passes (uid, user_id, day, status, extra, steps, started_at, updated_at, agent)
             VALUES (?1, ?2, ?3, 'en_curso', ?4, ?5, ?6, ?6, ?7)",
            params![uid, user, day, keep(extra, MAX_TEXT), json, now, agent],
        )?;
        tx.commit()?;
        self.assistant_pass(&uid)
    }

    pub fn assistant_pass(&self, uid: &str) -> AppResult<Pass> {
        self.actor()?;
        self.db
            .conn()
            .query_row(
                &format!("{PASS} WHERE uid = ?1 AND user_id IS ?2"),
                params![uid, self.user_id()],
                pass,
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("esa pasada".into()))
    }

    /// Anota el avance de una pasada (cada paso que termina, una propuesta resuelta, el informe).
    pub fn assistant_pass_save(&mut self, uid: &str, p: &PassSave) -> AppResult<Pass> {
        self.assistant_pass(uid)?;
        if !matches!(p.status.as_str(), "en_curso" | "lista" | "detenida") {
            return Err(bad("estado de la pasada no válido"));
        }
        let steps: Vec<PassStep> = p
            .steps
            .iter()
            .take(30)
            .map(|s| PassStep {
                result: keep(&s.result, MAX_TEXT),
                ..s.clone()
            })
            .collect();
        let steps = serde_json::to_string(&steps).map_err(|e| bad(e.to_string()))?;
        let proposals = serde_json::to_string(&p.proposals).map_err(|e| bad(e.to_string()))?;
        if steps.len() + proposals.len() > MAX_PASS_JSON {
            return Err(bad("la pasada trae demasiado texto"));
        }
        self.db.conn().execute(
            "UPDATE assistant_passes SET status = ?2, steps = ?3, proposals = ?4, report = ?5, cost_nano = ?6, extra = ?7, updated_at = ?8
              WHERE uid = ?1",
            params![
                uid,
                p.status,
                steps,
                proposals,
                keep(&p.report, MAX_TEXT),
                p.cost_nano.max(0),
                keep(&p.extra, MAX_TEXT),
                now_utc()
            ],
        )?;
        self.assistant_pass(uid)
    }

    /// Las últimas pasadas de esta persona, la más reciente primero.
    pub fn assistant_passes(&self, limit: i64) -> AppResult<Vec<Pass>> {
        self.actor()?;
        let mut st = self.db.conn().prepare(&format!(
            "{PASS} WHERE user_id IS ?1 ORDER BY id DESC LIMIT ?2"
        ))?;
        let rows = st.query_map(params![self.user_id(), limit.clamp(1, 60)], pass)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Borra lo que pasó el plazo de guarda. Se hace al abrir el negocio.
    pub(crate) fn assistant_forget_old(&mut self) -> AppResult<()> {
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let Some(limit) = date_ord(&today).map(|d| date_str(d - KEEP_DAYS)) else {
            return Ok(());
        };
        conn.execute(
            "DELETE FROM assistant_chats WHERE date(last_at) < ?1",
            [&limit],
        )?;
        conn.execute("DELETE FROM assistant_passes WHERE day < ?1", [&limit])?;
        Ok(())
    }
}

/// «hoy», «ayer» o la fecha.
fn when(day: &str, today: &str) -> String {
    match (date_ord(day), date_ord(today)) {
        (Some(d), Some(t)) if d == t => "hoy".into(),
        (Some(d), Some(t)) if d + 1 == t => format!("ayer {}", dmy(day)),
        _ => dmy(day),
    }
}

/// Texto para LIKE, con sus comodines escapados.
fn like(s: &str) -> String {
    let esc: String = s
        .trim()
        .chars()
        .flat_map(|c| match c {
            '%' | '_' | '\\' => vec!['\\', c],
            _ => vec![c],
        })
        .collect();
    format!("%{esc}%")
}

#[cfg(test)]
#[path = "recall_tests.rs"]
mod tests;
