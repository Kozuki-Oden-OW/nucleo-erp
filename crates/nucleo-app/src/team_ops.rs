//! Recados entre quienes trabajan en el negocio (D-AGENTE-16).
//!
//! Un recado es una frase con destinatario («dile a Sofía que la OC 123 no trae casilla»). Vive en la
//! base del computador central, así que en modo oficina lo ven los dos computadores. Lo puede dejar
//! una persona o el asistente por ella; queda abierto hasta que alguien lo da por hecho.

use crate::company::CompanySession;
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TeamNote {
    pub uid: String,
    pub from: String,
    /// Vacío = para todos.
    pub to: String,
    pub text: String,
    pub about: String,
    pub created_at: String,
    pub done_at: Option<String>,
    pub done_by: Option<String>,
    /// Lo dejó quien está mirando.
    pub mine: bool,
    pub read: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Teammate {
    pub username: String,
    pub name: String,
    pub me: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct TeamBoard {
    pub people: Vec<Teammate>,
    pub notes: Vec<TeamNote>,
    /// Recados para mí que no he leído.
    pub unread: i64,
}

fn bad(m: impl Into<String>) -> AppError {
    AppError::Validation(m.into())
}

impl CompanySession {
    fn teammates(&self) -> AppResult<Vec<Teammate>> {
        let me = self.actor()?.username.to_lowercase();
        let mut st = self
            .db
            .conn()
            .prepare("SELECT username, display_name FROM users WHERE is_active = 1 AND archived_at IS NULL ORDER BY display_name")?;
        let rows = st
            .query_map([], |r| {
                let username: String = r.get(0)?;
                Ok(Teammate {
                    me: username.to_lowercase() == me,
                    name: r.get(1)?,
                    username,
                })
            })?
            .collect::<Result<_, _>>()?;
        Ok(rows)
    }

    /// La persona a la que se refiere «Sofía», «sofia» o «Sofía Pardo».
    fn teammate(&self, who: &str) -> AppResult<Teammate> {
        let w = crate::notes_ops::fold(who);
        let list = self.teammates()?;
        let hits: Vec<&Teammate> = list
            .iter()
            .filter(|t| {
                let n = crate::notes_ops::fold(&t.name);
                t.username.to_lowercase() == who.trim().to_lowercase()
                    || n == w
                    || n.split(' ').next() == Some(w.as_str())
            })
            .collect();
        match hits.as_slice() {
            [one] => Ok((*one).clone()),
            _ => Err(bad(format!(
                "no sé a quién dejarle el recado: en este negocio están {}",
                list.iter()
                    .map(|t| t.name.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            ))),
        }
    }

    /// Deja un recado. `to` vacío o «todos» = para todos.
    pub fn team_note_send(&mut self, to: &str, text: &str, about: &str) -> AppResult<TeamNote> {
        let from = self.actor()?.username.clone();
        let text = text.trim();
        if text.chars().count() < 3 || text.chars().count() > 2_000 {
            return Err(bad("el recado va de 3 a 2.000 caracteres"));
        }
        let to = match to.trim() {
            "" | "todos" | "Todos" => String::new(),
            w => self.teammate(w)?.username,
        };
        let uid = uuid::Uuid::now_v7().to_string();
        self.db.conn().execute(
            "INSERT INTO team_notes (uid, from_user, to_user, text, about, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![uid, from, to, text, about.trim().chars().take(120).collect::<String>(), now_utc()],
        )?;
        self.team_board(true, 200)?
            .notes
            .into_iter()
            .find(|n| n.uid == uid)
            .ok_or_else(|| AppError::NotFound("el recado".into()))
    }

    /// Los recados que me tocan (para mí, para todos o que dejé yo).
    pub fn team_board(&self, only_open: bool, limit: i64) -> AppResult<TeamBoard> {
        let me = self.actor()?.username.clone();
        let people = self.teammates()?;
        let name = |u: &str| {
            people
                .iter()
                .find(|p| p.username == u)
                .map_or_else(|| u.to_string(), |p| p.name.clone())
        };
        let mut st = self.db.conn().prepare(
            "SELECT n.uid, n.from_user, n.to_user, n.text, n.about, n.created_at, n.done_at, n.done_by,
                    EXISTS (SELECT 1 FROM team_note_reads r WHERE r.note_id = n.id AND r.user = ?1)
             FROM team_notes n
             WHERE (n.to_user = ?1 OR n.to_user = '' OR n.from_user = ?1) AND (?2 = 0 OR n.done_at IS NULL)
             ORDER BY n.id DESC LIMIT ?3",
        )?;
        let notes: Vec<TeamNote> = st
            .query_map(params![me, only_open, limit.clamp(1, 300)], |r| {
                let (from, to): (String, String) = (r.get(1)?, r.get(2)?);
                let mine = from == me;
                Ok(TeamNote {
                    uid: r.get(0)?,
                    from: name(&from),
                    to: if to.is_empty() { to } else { name(&to) },
                    text: r.get(3)?,
                    about: r.get(4)?,
                    created_at: r.get(5)?,
                    done_at: r.get(6)?,
                    done_by: r.get::<_, Option<String>>(7)?.map(|u| name(&u)),
                    mine,
                    read: mine || r.get::<_, bool>(8)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        let unread = notes
            .iter()
            .filter(|n| !n.read && n.done_at.is_none())
            .count() as i64;
        Ok(TeamBoard {
            people,
            notes,
            unread,
        })
    }

    fn team_note_id(&self, uid: &str) -> AppResult<i64> {
        let me = self.actor()?.username.clone();
        self.db
            .conn()
            .query_row(
                "SELECT id FROM team_notes WHERE uid = ?1 AND (to_user = ?2 OR to_user = '' OR from_user = ?2)",
                params![uid, me],
                |r| r.get(0),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("ese recado".into()))
    }

    /// Marca recados como leídos por quien mira.
    pub fn team_notes_read(&mut self, uids: &[String]) -> AppResult<()> {
        let me = self.actor()?.username.clone();
        for u in uids.iter().take(300) {
            let id = self.team_note_id(u)?;
            self.db.conn().execute(
                "INSERT OR IGNORE INTO team_note_reads (note_id, user, at) VALUES (?1, ?2, ?3)",
                params![id, me, now_utc()],
            )?;
        }
        Ok(())
    }

    /// Da un recado por hecho (o lo vuelve a abrir).
    pub fn team_note_done(&mut self, uid: &str, done: bool) -> AppResult<()> {
        let me = self.actor()?.username.clone();
        let id = self.team_note_id(uid)?;
        self.db.conn().execute(
            "UPDATE team_notes SET done_at = ?2, done_by = ?3 WHERE id = ?1",
            params![id, done.then(now_utc), done.then_some(me)],
        )?;
        Ok(())
    }
}
