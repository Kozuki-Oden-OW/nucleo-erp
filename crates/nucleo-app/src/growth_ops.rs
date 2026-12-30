//! Crecer (D-AGENTE-15): a quién venderle.
//!
//! Dos cosas distintas:
//!
//! 1. **Oportunidades** con quien ya se conoce, calculadas por NÚCLEO sin IA: cotizaciones sin
//!    respuesta, clientes que compraban y dejaron de hacerlo, y compras que cumplen un año (lo que se
//!    renueva o se calibra una vez al año).
//! 2. **Posibles clientes** nuevos: los que encuentra el asistente buscando en internet, o los que
//!    anota la persona, con de dónde salieron y por qué les serviría lo que vende el negocio.
//!
//! Escribirle a alguien que no lo pidió tiene reglas que cuida el backend, no el modelo: un tope de
//! primeros contactos al día, no repetir antes de unos días y **nunca** a quien pidió que no.

use crate::company::CompanySession;
use crate::inventory_ops::{date_ord, date_str};
use crate::sales_ops::{local_today, log};
use crate::{AppError, AppResult};
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

pub const STATUSES: [&str; 7] = [
    "nuevo",
    "contactado",
    "respondio",
    "cotizado",
    "cliente",
    "descartado",
    "no_contactar",
];
const KEY: &str = "crecimiento";

/// Lo que el negocio decide sobre cómo busca clientes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct GrowthSettings {
    /// A quién buscar: rubros, tamaño, zona. Lo escribe la persona.
    pub target: String,
    /// Primeros contactos que pueden salir en un día.
    pub daily_max: i64,
    /// Días antes de volver a escribirle a la misma persona.
    pub repeat_days: i64,
    /// Lo que va al final de un primer contacto para que pueda decir que no.
    pub optout: String,
}
impl Default for GrowthSettings {
    fn default() -> Self {
        Self {
            target: String::new(),
            daily_max: 10,
            repeat_days: 21,
            optout:
                "Si prefieres que no te escribamos, responde «no» y no te volveremos a contactar."
                    .into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Opportunity {
    /// "cotizacion", "dejo_de_comprar" o "aniversario".
    pub kind: String,
    pub customer_uid: Option<String>,
    pub customer: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    /// Número de la cotización o de la venta.
    pub reference: String,
    pub why: String,
    pub amount_minor: i64,
    pub days: i64,
    pub products: Vec<String>,
    /// Compra por Mercado Público: no se le ofrece por fuera.
    pub public_buying: bool,
    /// Último correo que se le envió desde NÚCLEO.
    pub last_contact: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Prospect {
    pub uid: String,
    pub name: String,
    pub rut: Option<String>,
    pub activity: String,
    pub place: String,
    pub contact_name: String,
    pub email: String,
    pub phone: String,
    pub website: String,
    pub source: String,
    pub why: String,
    pub status: String,
    pub customer: Option<String>,
    pub contacts: i64,
    pub last_contact_at: Option<String>,
    pub next_on: Option<String>,
    pub notes: String,
    pub created_by: String,
    pub created_at: String,
}

/// Cómo quedó un posible cliente al guardarlo.
#[derive(Debug, Clone, Serialize)]
pub struct ProspectSaved {
    pub prospect: Option<Prospect>,
    /// Ya estaba anotado: se completó lo que faltaba.
    pub existed: bool,
    /// Ya es cliente: no se anota como posible.
    pub customer: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProspectBoard {
    pub settings: GrowthSettings,
    pub counts: Vec<(String, i64)>,
    pub rows: Vec<Prospect>,
    /// Primeros contactos que todavía pueden salir hoy.
    pub left_today: i64,
}

const FREE_MAIL: &[&str] = &[
    "gmail.com",
    "hotmail.com",
    "outlook.com",
    "live.com",
    "yahoo.com",
    "yahoo.es",
    "icloud.com",
    "outlook.es",
    "hotmail.es",
    "outlook.cl",
    "vtr.net",
    "live.cl",
];

fn bad(m: impl Into<String>) -> AppError {
    AppError::Validation(m.into())
}
fn keep(s: &str, max: usize) -> String {
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max)
        .collect()
}
/// «https://www.Empresa.cl/contacto» → «empresa.cl».
fn site(url: &str) -> String {
    let u = url.trim().to_lowercase();
    let u = u
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_start_matches("www.");
    u.split(['/', '?', '#']).next().unwrap_or("").to_string()
}
fn mail_domain(email: &str) -> Option<String> {
    let d = email.rsplit_once('@')?.1.trim().to_lowercase();
    (!d.is_empty() && !FREE_MAIL.contains(&d.as_str())).then_some(d)
}
/// Los últimos nueve dígitos de un teléfono chileno.
fn phone9(p: &str) -> Option<String> {
    let d: String = p.chars().filter(char::is_ascii_digit).collect();
    (d.len() >= 9).then(|| d[d.len() - 9..].to_string())
}
/// Un organismo del Estado por su nombre.
fn public_name(name: &str) -> bool {
    let n = format!(" {} ", crate::notes_ops::fold(name));
    [
        " municipalidad ",
        " hospital ",
        " servicio de salud ",
        " ministerio ",
        " subsecretaria ",
        " gobierno regional ",
        " corporacion municipal ",
        " servicio nacional ",
        " direccion de salud ",
        " direccion de prevision ",
        " carabineros ",
        " armada ",
        " ejercito ",
        " servicio local de educacion ",
        " servicio agricola ",
    ]
    .iter()
    .any(|k| n.contains(k))
        || n.starts_with(" i municipalidad ")
        || n.starts_with(" ilustre ")
}

fn prospect(r: &Row<'_>) -> rusqlite::Result<Prospect> {
    Ok(Prospect {
        uid: r.get(0)?,
        name: r.get(1)?,
        rut: r.get(2)?,
        activity: r.get(3)?,
        place: r.get(4)?,
        contact_name: r.get(5)?,
        email: r.get(6)?,
        phone: r.get(7)?,
        website: r.get(8)?,
        source: r.get(9)?,
        why: r.get(10)?,
        status: r.get(11)?,
        customer: r.get(12)?,
        contacts: r.get(13)?,
        last_contact_at: r.get(14)?,
        next_on: r.get(15)?,
        notes: r.get(16)?,
        created_by: r.get(17)?,
        created_at: r.get(18)?,
    })
}
const SELECT: &str = "SELECT p.uid, p.name, p.rut, p.activity, p.place, p.contact_name, p.email, p.phone, p.website, p.source, p.why,
    p.status, c.name, p.contacts, p.last_contact_at, p.next_on, p.notes, p.created_by, p.created_at
    FROM prospects p LEFT JOIN customers c ON c.id = p.customer_id";

impl CompanySession {
    pub fn growth_settings(&self) -> AppResult<GrowthSettings> {
        self.actor()?;
        Ok(nucleo_db::core::get_setting(self.db.conn(), KEY)?
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default())
    }

    /// Lo decide la persona: ni el tope ni la salida del que no quiere los cambia el agente.
    pub fn growth_settings_save(&mut self, s: &GrowthSettings) -> AppResult<GrowthSettings> {
        let user = self.require("config.editar")?.username.clone();
        self.person_only("cambiar cómo se buscan clientes")?;
        if !(0..=50).contains(&s.daily_max) {
            return Err(bad("los primeros contactos al día van de 0 a 50"));
        }
        if !(7..=365).contains(&s.repeat_days) {
            return Err(bad("los días antes de volver a escribir van de 7 a 365"));
        }
        if s.optout.trim().chars().count() < 15 {
            return Err(bad(
                "un primer contacto tiene que decir cómo pedir que no le escriban más",
            ));
        }
        let next = GrowthSettings {
            target: s.target.trim().chars().take(1_500).collect(),
            optout: keep(&s.optout, 300),
            ..s.clone()
        };
        nucleo_db::core::set_setting(
            self.db.conn(),
            KEY,
            &serde_json::to_value(&next).unwrap_or_default(),
        )?;
        log(
            self.db.conn(),
            &user,
            "update",
            "configuracion",
            KEY,
            "Cambió cómo se buscan clientes nuevos",
            None,
        )?;
        Ok(next)
    }

    /* ───────────── Oportunidades ───────────── */

    /// A quién conviene escribirle entre los que ya se conocen. Deja fuera a los que se les escribió
    /// hace poco y a los que pidieron que no, salvo que se pidan todos.
    pub fn opportunities(&self, all: bool) -> AppResult<Vec<Opportunity>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let today = local_today(conn)?;
        let t = date_ord(&today).unwrap_or(0);
        let day = |back: i64| date_str(t - back);
        let rules = self.growth_settings()?;
        let mut out: Vec<Opportunity> = Vec::new();

        // Cotizaciones enviadas hace más de tres días y sin respuesta.
        let mut st = conn.prepare(
            "SELECT q.number, q.issue_date, q.total_minor, c.uid, coalesce(c.name, q.prospect_name, ''), c.email, c.phone, q.valid_until,
                    (SELECT group_concat(i.description, ' · ') FROM (SELECT description FROM quote_items WHERE quote_id = q.id ORDER BY line_no LIMIT 4) i)
             FROM quotes q LEFT JOIN customers c ON c.id = q.customer_id
             WHERE q.status = 'enviada' AND q.issue_date BETWEEN ?1 AND ?2
               AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.customer_id = q.customer_id AND s.issue_date >= q.issue_date AND s.commercial_state <> 'anulada')
             ORDER BY q.total_minor DESC LIMIT 60",
        )?;
        type Q = (
            String,
            String,
            i64,
            Option<String>,
            String,
            Option<String>,
            Option<String>,
            Option<String>,
            Option<String>,
        );
        for r in st.query_map(params![day(60), day(3)], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
                r.get(6)?,
                r.get(7)?,
                r.get(8)?,
            ))
        })? {
            let (number, date, total, uid, name, email, phone, valid, items): Q = r?;
            let days = date_ord(&date).map_or(0, |d| t - d);
            let expired = valid.as_deref().is_some_and(|v| v < today.as_str());
            out.push(Opportunity {
                kind: "cotizacion".into(),
                customer_uid: uid,
                public_buying: public_name(&name),
                customer: name,
                email,
                phone,
                why: format!(
                    "se le cotizó hace {days} días y no ha comprado{}",
                    if expired {
                        "; la cotización ya venció, habría que renovarla"
                    } else {
                        ""
                    }
                ),
                reference: number,
                amount_minor: total,
                days,
                products: items
                    .map(|i| i.split(" · ").map(String::from).collect())
                    .unwrap_or_default(),
                last_contact: None,
            });
        }

        // Clientes con dos o más compras que dejaron de comprar, y compras que cumplen un año.
        let mut st = conn.prepare(&format!(
            "SELECT c.id, c.uid, c.name, c.email, c.phone, count(*), min(s.issue_date), max(s.issue_date), sum(s.net_minor + s.exempt_minor)
             FROM sales s JOIN customers c ON c.id = s.customer_id
             WHERE c.archived_at IS NULL AND {} GROUP BY c.id",
            nucleo_db::sales::REVENUE
        ))?;
        type C = (
            i64,
            String,
            String,
            Option<String>,
            Option<String>,
            i64,
            String,
            String,
            i64,
        );
        let clients: Vec<C> = st
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                ))
            })?
            .collect::<Result<_, _>>()?;
        for (id, uid, name, email, phone, n, first, last, net) in clients {
            if out.iter().any(|o| o.customer_uid.as_deref() == Some(&uid)) {
                continue;
            }
            let (Some(f), Some(l)) = (date_ord(&first), date_ord(&last)) else {
                continue;
            };
            let since = t - l;
            let every = if n >= 2 {
                ((l - f) / (n - 1)).max(1)
            } else {
                0
            };
            let base = Opportunity {
                kind: String::new(),
                customer_uid: Some(uid),
                public_buying: public_name(&name) || self.buys_public(id)?,
                customer: name,
                email,
                phone,
                reference: String::new(),
                why: String::new(),
                amount_minor: net,
                days: since,
                products: Vec::new(),
                last_contact: None,
            };
            let (reference, products) = self.last_bought(id, &last)?;
            if (330..=400).contains(&since) {
                out.push(Opportunity {
                    kind: "aniversario".into(),
                    why: format!(
                        "su última compra cumple un año (hace {since} días): buen momento para renovar, calibrar o reponer"
                    ),
                    reference,
                    products,
                    ..base
                });
            } else if n >= 2 && since > (2 * every).max(45) && since < 540 {
                out.push(Opportunity {
                    kind: "dejo_de_comprar".into(),
                    why: format!(
                        "compraba cada {every} días en promedio ({n} compras) y lleva {since} sin comprar"
                    ),
                    reference,
                    products,
                    ..base
                });
            }
        }

        // A quién ya se le escribió, y quién pidió que no.
        let mut last_mail = conn.prepare(
            "SELECT max(e.sent_at) FROM email_log e WHERE e.status = 'enviado' AND e.kind <> 'prueba'
               AND (e.customer_id = (SELECT id FROM customers WHERE uid = ?1) OR (?2 <> '' AND instr(lower(e.to_addr), ?2) > 0))",
        )?;
        let mut asked_no = conn.prepare("SELECT EXISTS (SELECT 1 FROM prospects WHERE status = 'no_contactar' AND email <> '' AND email = ?1)")?;
        let recent = day(rules.repeat_days);
        let mut kept = Vec::with_capacity(out.len());
        for mut o in out {
            let mail = o.email.as_deref().unwrap_or("").trim().to_lowercase();
            o.last_contact = last_mail.query_row(
                params![o.customer_uid.as_deref().unwrap_or(""), mail],
                |r| r.get::<_, Option<String>>(0),
            )?;
            let no: bool = asked_no.query_row([&mail], |r| r.get(0))?;
            // En una cotización, el correo con que se envió no cuenta como seguimiento.
            let written = o.last_contact.as_deref().is_some_and(|c| {
                c[..10.min(c.len())] >= *recent.as_str()
                    && (o.kind != "cotizacion"
                        || date_ord(&c[..10.min(c.len())]).is_some_and(|x| t - x < o.days - 1))
            });
            if all || (!no && !written && !o.public_buying) {
                kept.push(o);
            }
        }
        let rank = |k: &str| match k {
            "cotizacion" => 0,
            "dejo_de_comprar" => 1,
            _ => 2,
        };
        kept.sort_by(|a, b| {
            rank(&a.kind)
                .cmp(&rank(&b.kind))
                .then(b.amount_minor.cmp(&a.amount_minor))
        });
        Ok(kept)
    }

    /// Compra con orden de compra de Mercado Público («1234-56-SE26»).
    fn buys_public(&self, customer_id: i64) -> AppResult<bool> {
        let mut st = self.db.conn().prepare(
            "SELECT json_extract(r.value, '$.folio') FROM sales s, json_each(s.terms_json, '$.references') r
             WHERE s.customer_id = ?1 AND s.terms_json IS NOT NULL AND json_extract(r.value, '$.folio') IS NOT NULL",
        )?;
        let refs = st
            .query_map([customer_id], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(refs.iter().any(|f| public_oc(f)))
    }

    fn last_bought(&self, customer_id: i64, day: &str) -> AppResult<(String, Vec<String>)> {
        let conn = self.db.conn();
        let sale: Option<(i64, String)> = conn
            .query_row(
                "SELECT id, number FROM sales WHERE customer_id = ?1 AND issue_date = ?2 AND commercial_state <> 'anulada' ORDER BY id DESC LIMIT 1",
                params![customer_id, day],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((id, number)) = sale else {
            return Ok((String::new(), Vec::new()));
        };
        let mut st = conn.prepare(
            "SELECT description FROM sale_items WHERE sale_id = ?1 ORDER BY net_minor DESC LIMIT 3",
        )?;
        let items = st
            .query_map([id], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        Ok((number, items))
    }

    /* ───────────── Posibles clientes ───────────── */

    /// Primeros contactos que todavía pueden salir hoy.
    fn outreach_left(&self) -> AppResult<i64> {
        let conn = self.db.conn();
        let used: i64 = conn.query_row(
            "SELECT count(*) FROM prospects WHERE contacts = 1 AND date(last_contact_at, 'localtime') = date('now', 'localtime')",
            [],
            |r| r.get(0),
        )?;
        Ok((self.growth_settings()?.daily_max - used).max(0))
    }

    /// El tablero de posibles clientes. `status` vacío = los que siguen abiertos.
    pub fn prospects(&self, status: &str, query: &str, limit: i64) -> AppResult<ProspectBoard> {
        self.require("clientes.ver")?;
        let conn = self.db.conn();
        let q = format!("%{}%", query.trim().replace(['%', '_'], ""));
        let filter = match status.trim() {
            "" => "p.status NOT IN ('cliente', 'descartado', 'no_contactar')".to_string(),
            "todos" => "1 = 1".to_string(),
            s if STATUSES.contains(&s) => format!("p.status = '{s}'"),
            s => return Err(bad(format!("«{s}» no es un estado de un posible cliente"))),
        };
        let mut st = conn.prepare(&format!(
            "{SELECT} WHERE {filter} AND (p.name LIKE ?1 OR p.activity LIKE ?1 OR p.place LIKE ?1 OR p.email LIKE ?1 OR p.contact_name LIKE ?1)
             ORDER BY CASE p.status WHEN 'respondio' THEN 0 WHEN 'cotizado' THEN 1 WHEN 'nuevo' THEN 2 ELSE 3 END, p.updated_at DESC LIMIT ?2"
        ))?;
        let rows = st
            .query_map(params![q, limit.clamp(1, 300)], prospect)?
            .collect::<Result<_, _>>()?;
        let mut st = conn.prepare("SELECT status, count(*) FROM prospects GROUP BY status")?;
        let counts = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        Ok(ProspectBoard {
            settings: self.growth_settings()?,
            counts,
            rows,
            left_today: self.outreach_left()?,
        })
    }

    fn prospect_by_uid(&self, uid: &str) -> AppResult<Prospect> {
        self.db
            .conn()
            .query_row(&format!("{SELECT} WHERE p.uid = ?1"), [uid], prospect)
            .optional()?
            .ok_or_else(|| AppError::NotFound("ese posible cliente".into()))
    }

    /// El cliente que ya existe con ese RUT, correo, dominio o teléfono.
    fn already_customer(&self, p: &Prospect) -> AppResult<Option<String>> {
        let mut st = self.db.conn().prepare(
            "SELECT name, coalesce(rut, ''), lower(coalesce(email, '')), lower(coalesce(invoice_email, '')), coalesce(phone, '') FROM customers WHERE archived_at IS NULL",
        )?;
        let rut = p.rut.as_deref().unwrap_or("");
        let email = p.email.to_lowercase();
        let domain =
            mail_domain(&email).or_else(|| Some(site(&p.website)).filter(|s| !s.is_empty()));
        let phone = phone9(&p.phone);
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            let (name, crut, m1, m2, ph): (String, String, String, String, String) =
                (r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?);
            let mine = [&m1, &m2];
            if (!rut.is_empty() && crut == rut)
                || (!email.is_empty() && mine.iter().any(|m| **m == email))
                || domain
                    .as_deref()
                    .is_some_and(|d| mine.iter().any(|m| mail_domain(m).as_deref() == Some(d)))
                || (phone.is_some() && phone9(&ph) == phone)
            {
                return Ok(Some(name));
            }
        }
        Ok(None)
    }

    /// Anota un posible cliente o completa el que ya estaba. Con `uid`, lo corrige.
    pub fn prospect_save(&mut self, input: &Prospect) -> AppResult<ProspectSaved> {
        self.require("clientes.editar")?;
        let user = self.actor_name()?;
        let name = keep(&input.name, 160);
        if name.chars().count() < 3 {
            return Err(bad("falta el nombre del posible cliente"));
        }
        let email = input.email.trim().to_lowercase();
        if !email.is_empty() && !crate::mail_ops::valid_email(&email) {
            return Err(bad(format!("la dirección «{email}» no es válida")));
        }
        let rut = match input
            .rut
            .as_deref()
            .map(str::trim)
            .filter(|r| !r.is_empty())
        {
            Some(r) => Some(
                nucleo_domain::Rut::parse(r)
                    .map_err(|e| bad(e.to_string()))?
                    .compact(),
            ),
            None => None,
        };
        let source = keep(&input.source, 400);
        if source.is_empty() {
            return Err(bad(
                "di de dónde salió: la página donde aparece o quién lo recomendó",
            ));
        }
        let p = Prospect {
            uid: input.uid.trim().to_string(),
            name,
            rut,
            activity: keep(&input.activity, 120),
            place: keep(&input.place, 120),
            contact_name: keep(&input.contact_name, 120),
            email,
            phone: keep(&input.phone, 40),
            website: keep(&input.website, 200),
            source,
            why: keep(&input.why, 600),
            notes: input.notes.trim().chars().take(2_000).collect(),
            ..Default::default()
        };
        if p.uid.is_empty()
            && let Some(c) = self.already_customer(&p)?
        {
            return Ok(ProspectSaved {
                prospect: None,
                existed: true,
                customer: Some(c),
            });
        }
        let now = now_utc();
        let conn = self.db.conn();
        // El mismo, por su correo, RUT, sitio o nombre.
        let known: Option<String> = if p.uid.is_empty() {
            conn.query_row(
                "SELECT uid FROM prospects WHERE (?1 <> '' AND email = ?1) OR (?2 IS NOT NULL AND rut = ?2)
                    OR (?3 <> '' AND lower(website) LIKE '%' || ?3 || '%') OR lower(name) = lower(?4) LIMIT 1",
                params![p.email, p.rut, site(&p.website), p.name],
                |r| r.get(0),
            )
            .optional()?
        } else {
            Some(self.prospect_by_uid(&p.uid)?.uid)
        };
        let (uid, existed) = match known {
            Some(uid) => {
                // Con su identificador manda lo nuevo; si solo coincidió, se completa lo vacío.
                let set = |col: &str, n: usize| {
                    if p.uid.is_empty() {
                        format!("{col} = CASE WHEN {col} = '' THEN ?{n} ELSE {col} END")
                    } else {
                        format!("{col} = CASE WHEN ?{n} <> '' THEN ?{n} ELSE {col} END")
                    }
                };
                conn.execute(
                    &format!(
                        "UPDATE prospects SET {}, {}, {}, {}, {}, {}, {}, {}, rut = coalesce(rut, ?10), updated_at = ?11 WHERE uid = ?1",
                        set("activity", 2),
                        set("place", 3),
                        set("contact_name", 4),
                        set("email", 5),
                        set("phone", 6),
                        set("website", 7),
                        set("why", 8),
                        set("notes", 9)
                    ),
                    params![uid, p.activity, p.place, p.contact_name, p.email, p.phone, p.website, p.why, p.notes, p.rut, now],
                )?;
                (uid, true)
            }
            None => {
                let uid = uuid::Uuid::now_v7().to_string();
                conn.execute(
                    "INSERT INTO prospects (uid, name, rut, activity, place, contact_name, email, phone, website, source, why, notes, created_by, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)",
                    params![uid, p.name, p.rut, p.activity, p.place, p.contact_name, p.email, p.phone, p.website, p.source, p.why, p.notes, user, now],
                )?;
                log(
                    conn,
                    &user,
                    "create",
                    "posible_cliente",
                    &uid,
                    &format!("Anotó a {} como posible cliente", p.name),
                    None,
                )?;
                (uid, false)
            }
        };
        Ok(ProspectSaved {
            prospect: Some(self.prospect_by_uid(&uid)?),
            existed,
            customer: None,
        })
    }

    /// Cambia en qué va un posible cliente.
    pub fn prospect_move(
        &mut self,
        uid: &str,
        status: &str,
        note: &str,
        next_on: Option<&str>,
    ) -> AppResult<Prospect> {
        self.require("clientes.editar")?;
        let user = self.actor_name()?;
        let before = self.prospect_by_uid(uid)?;
        if !STATUSES.contains(&status) {
            return Err(bad(format!(
                "estado desconocido: usa {}",
                STATUSES.join(", ")
            )));
        }
        if before.status == "no_contactar" && self.via_agent() {
            return Err(bad(format!(
                "{} pidió que no le escribieran: solo la persona puede cambiar eso",
                before.name
            )));
        }
        let next = match next_on.map(str::trim).filter(|d| !d.is_empty()) {
            Some(d) => Some(crate::sales_ops::parse_date("la fecha", d)?),
            None => None,
        };
        let now = now_utc();
        let day = local_today(self.db.conn())?;
        let note = note.trim();
        let notes = if note.is_empty() {
            before.notes.clone()
        } else {
            format!("{}\n{day}: {}", before.notes, keep(note, 500))
                .trim()
                .to_string()
        };
        // Se vuelve cliente cuando tiene su ficha.
        let customer: Option<i64> = if status == "cliente" {
            self.db
                .conn()
                .query_row(
                    "SELECT id FROM customers WHERE (?1 <> '' AND (lower(email) = ?1 OR lower(invoice_email) = ?1)) OR (?2 IS NOT NULL AND rut = ?2)
                        OR lower(name) = lower(?3) ORDER BY id DESC LIMIT 1",
                    params![before.email, before.rut, before.name],
                    |r| r.get(0),
                )
                .optional()?
        } else {
            None
        };
        self.db.conn().execute(
            "UPDATE prospects SET status = ?2, notes = ?3, next_on = ?4, customer_id = coalesce(?5, customer_id), updated_at = ?6 WHERE uid = ?1",
            params![uid, status, notes, next, customer, now],
        )?;
        log(
            self.db.conn(),
            &user,
            "update",
            "posible_cliente",
            uid,
            &format!("{}: {} → {status}", before.name, before.status),
            None,
        )?;
        self.prospect_by_uid(uid)
    }

    /// Lo que cuida NÚCLEO antes de que salga un correo: nunca a quien pidió que no, y los primeros
    /// contactos con un tope al día y con la forma de decir que no.
    pub(crate) fn outreach_check(&self, to: &[String], body: &str) -> AppResult<()> {
        let conn = self.db.conn();
        for a in to {
            let row: Option<(String, String, i64)> = conn
                .query_row(
                    "SELECT name, status, contacts FROM prospects WHERE email = ?1 LIMIT 1",
                    [a.to_lowercase()],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let Some((name, status, contacts)) = row else {
                continue;
            };
            if status == "no_contactar" {
                return Err(bad(format!(
                    "{name} ({a}) pidió que no le escribieran: no se le envía"
                )));
            }
            if contacts > 0 || !self.via_agent() || status == "respondio" || status == "cliente" {
                continue;
            }
            if self.outreach_left()? < 1 {
                return Err(bad(format!(
                    "hoy ya salieron los {} primeros contactos que permite el negocio: {name} queda para mañana",
                    self.growth_settings()?.daily_max
                )));
            }
            let says_how = crate::notes_ops::fold(body);
            if ![
                "no te escriba",
                "no le escriba",
                "no te volver",
                "no le volver",
                "no recibir",
                "no volver a contactar",
                "dejar de recibir",
                "no te contact",
                "no le contact",
            ]
            .iter()
            .any(|k| says_how.contains(k))
            {
                return Err(bad(format!(
                    "es el primer contacto con {name}: el correo tiene que terminar diciendo cómo pedir que no le escriban más. El negocio usa: «{}»",
                    self.growth_settings()?.optout
                )));
            }
        }
        Ok(())
    }

    /// Un correo que salió hacia un posible cliente queda anotado como contacto.
    pub(crate) fn outreach_sent(&self, to: &str) -> AppResult<()> {
        for a in crate::mail_ops::split_addrs(to) {
            self.db.conn().execute(
                "UPDATE prospects SET contacts = contacts + 1, last_contact_at = ?2, updated_at = ?2,
                    status = CASE WHEN status = 'nuevo' THEN 'contactado' ELSE status END WHERE email = ?1",
                params![a.to_lowercase(), now_utc()],
            )?;
        }
        Ok(())
    }

    /// Los posibles clientes que contestaron: pasan a «respondió» al leer la bandeja.
    pub fn prospects_from_inbox(
        &mut self,
        fetch: &crate::inbox_ops::InboxFetch,
    ) -> AppResult<Vec<String>> {
        self.require("ventas.ver")?;
        let conn = self.db.conn();
        let mut out = Vec::new();
        for m in &fetch.mails {
            if m.auto || m.from_email.is_empty() {
                continue;
            }
            let n = conn.execute(
                "UPDATE prospects SET status = 'respondio', updated_at = ?2 WHERE email = ?1 AND status = 'contactado'",
                params![m.from_email.to_lowercase(), now_utc()],
            )?;
            if n > 0 {
                out.push(m.from_email.clone());
            }
        }
        Ok(out)
    }
}

/// «1234-56-SE26»: orden de compra de Mercado Público.
fn public_oc(f: &str) -> bool {
    f.split_whitespace().any(|w| {
        let p: Vec<&str> = w.split('-').collect();
        p.len() == 3
            && p[..2]
                .iter()
                .all(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit()))
            && p[2].len() == 4
            && p[2][..2].chars().all(|c| c.is_ascii_alphabetic())
            && p[2][2..].chars().all(|c| c.is_ascii_digit())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconoce_sitios_dominios_y_organismos() {
        assert_eq!(site("https://www.Clinica.cl/contacto?x=1"), "clinica.cl");
        assert_eq!(mail_domain("a@gmail.com"), None);
        assert_eq!(mail_domain("a@Clinica.CL").as_deref(), Some("clinica.cl"));
        assert_eq!(phone9("+56 9 1234 5678").as_deref(), Some("912345678"));
        assert_eq!(phone9("1234"), None);
        assert!(public_name("Ilustre Municipalidad de Ejemplo"));
        assert!(public_name("Hospital de Prueba"));
        assert!(!public_name("Clínica Los Robles SpA"));
        assert!(public_oc("1234-56-SE26") && !public_oc("OC 4500-12") && !public_oc("1-2-3"));
    }
}
