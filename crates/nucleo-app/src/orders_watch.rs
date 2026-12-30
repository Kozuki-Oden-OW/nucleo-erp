//! Especialista «Pedidos»: que ningún pedido se quede esperando.
//!
//! Vigila tres cosas, sin IA y sin enviar nada:
//!
//! 1. **Órdenes de compra que llegan por correo y no tienen venta.** Al leer la bandeja (la revisión
//!    del Director o cuando alguien la abre), cada correo de un tercero que trae una orden de compra
//!    —por el asunto o por el nombre del adjunto— se anota como evento, uno por OC. Se da por
//!    atendido apenas una venta lleva esa OC en sus referencias. Del correo se guarda solo lo que
//!    identifica el pedido (casilla, remitente, asunto, fecha y nombres de los adjuntos): el texto no.
//! 2. **Pedidos de la tienda y de Mercado Libre por revisar**: los que la sincronización dejó en
//!    borrador.
//! 3. **Ventas detenidas en la Mesa de pedidos**: confirmadas hace más de [`STUCK_DAYS`] días que
//!    todavía esperan cobrar, enviar, facturar o avisar.
//!
//! Lo que hace el especialista es un informe con la siguiente acción de cada pedido. No crea ventas
//! ni factura: leer una OC escaneada necesita IA, y confirmar o facturar sigue siendo de la persona.
//! Por eso no tiene paso de aprobación.

use crate::AppResult;
use crate::company::CompanySession;
use crate::desk_ops::DeskOrder;
use crate::director::AgentEvent;
use crate::inbox_ops::InboxMail;
use crate::sales_ops::local_today;
use nucleo_db::now_utc;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeSet;

/// Evento de una OC recibida por correo sin venta (uno por OC).
pub const OC_KIND: &str = "pedido.oc_correo";
/// Evento del día con los pedidos detenidos.
pub const STUCK_KIND: &str = "pedido.detenido";
/// Días desde la venta tras los cuales un pedido sin terminar se considera detenido.
pub const STUCK_DAYS: i64 = 2;
/// Días de correo que revisa el Director.
pub const MAIL_DAYS: u32 = 14;
/// Una OC más vieja que esto ya no es un pedido que espera: ni se anota al encontrarla buscando en el
/// correo, ni sigue avisándose.
pub const OC_MAX_DAYS: i64 = 30;
/// Dominios de correo gratuito: no sirven para reconocer a un cliente por su dominio.
const PUBLIC_DOMAINS: &[&str] = &[
    "gmail.com",
    "hotmail.com",
    "outlook.com",
    "live.com",
    "yahoo.com",
    "yahoo.es",
    "icloud.com",
    "outlook.es",
    "hotmail.es",
];
/// Dominios del Estado de compras públicas: la OC es de Mercado Público.
const PUBLIC_BUYING: &[&str] = &["mercadopublico.cl", "chilecompra.cl"];

/// Lo que identifica una orden de compra recibida por correo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OrderHint {
    pub account: String,
    pub uid: u32,
    /// RFC 3339 (puede venir vacía).
    pub date: String,
    pub from_email: String,
    pub from_name: String,
    pub subject: String,
    pub attachments: Vec<String>,
    /// Número de la OC, si se pudo leer del asunto o del adjunto.
    pub oc: Option<String>,
    /// Viene de Mercado Público (la atiende quien lleva esas compras).
    pub public_buying: bool,
}

fn plain(c: char) -> char {
    match c {
        'á' | 'à' | 'ä' | 'Á' => 'a',
        'é' | 'è' | 'ë' | 'É' => 'e',
        'í' | 'ì' | 'ï' | 'Í' => 'i',
        'ó' | 'ò' | 'ö' | 'Ó' => 'o',
        'ú' | 'ù' | 'ü' | 'Ú' => 'u',
        'ñ' | 'Ñ' => 'n',
        other => other.to_ascii_lowercase(),
    }
}

/// Palabras en minúsculas y sin tildes; el guion queda dentro de la palabra («2366-228-se26») y la
/// barra también si es parte de un número («2274/304»).
fn words(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    for c in text.chars() {
        let c = plain(c);
        let number = cur.chars().next().is_some_and(|x| x.is_ascii_digit());
        if c.is_ascii_alphanumeric() || (c == '-' && !cur.is_empty()) || (c == '/' && number) {
            cur.push(c);
        } else if !cur.is_empty() {
            out.push(std::mem::take(&mut cur));
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out.into_iter()
        .map(|w| w.trim_end_matches(['-', '/']).to_string())
        .filter(|w| !w.is_empty())
        .collect()
}

/// Dónde empieza el número después de «orden de compra», «OC» u «O.C.»: el índice de la primera
/// palabra que sigue a la marca, o `None` si no hay marca.
fn after_marker(w: &[String]) -> Vec<usize> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < w.len() {
        let next = if w[i] == "orden"
            && w.get(i + 1).is_some_and(|x| x == "de")
            && w.get(i + 2).is_some_and(|x| x == "compra")
        {
            Some(i + 3)
        } else if w[i] == "orden" && w.get(i + 1).is_some_and(|x| x == "compra") {
            Some(i + 2)
        } else if w[i] == "oc" {
            Some(i + 1)
        } else if w[i] == "o" && w.get(i + 1).is_some_and(|x| x == "c") {
            Some(i + 2)
        } else if w[i].starts_with("oc")
            && w[i][2..].chars().next().is_some_and(|c| c.is_ascii_digit())
        {
            // «OC228» pegado.
            out.push(usize::MAX - i);
            None
        } else {
            None
        };
        if let Some(n) = next {
            out.push(n);
        }
        i += 1;
    }
    out
}

/// ¿El texto habla de una orden de compra?
pub fn has_oc_marker(text: &str) -> bool {
    !after_marker(&words(text)).is_empty()
}

/// El número de la orden de compra que aparece en un asunto o en el nombre de un archivo.
/// Acepta «Orden de compra N° 228», «OC 512527», «O.C. 4500062046», «OC228» y los de Mercado
/// Público («OC 2366-228-SE26»).
pub fn oc_number(text: &str) -> Option<String> {
    let w = words(text);
    for start in after_marker(&w) {
        if start > w.len() {
            // Marca pegada al número.
            let i = usize::MAX - start;
            return Some(w[i][2..].to_uppercase());
        }
        let mut j = start;
        // Se saltan «N°», «Nro.», «número», «#», «de»…
        while j < w.len()
            && ["n", "no", "nro", "num", "numero", "nr", "de", "n0"].contains(&w[j].as_str())
        {
            j += 1;
        }
        if let Some(t) = w.get(j)
            && t.chars().next().is_some_and(|c| c.is_ascii_digit())
            && t.chars().filter(|c| c.is_ascii_digit()).count() >= 2
        {
            return Some(t.to_uppercase());
        }
    }
    None
}

/// Cómo se compara el número de una orden de compra: por sus partes, sin importar el separador
/// (guion, barra, punto o espacio), los ceros a la izquierda ni un «OC» o «N°» antepuesto.
/// «2274-304», «2274/304», «OC 2274 304» y «02274-0304» son la misma.
pub fn oc_key(oc: &str) -> Vec<String> {
    let mut parts: Vec<String> = Vec::new();
    let mut cur = String::new();
    for c in oc.chars().map(plain).chain([' ']) {
        if c.is_ascii_alphanumeric() {
            cur.push(c);
        } else if !cur.is_empty() {
            parts.push(std::mem::take(&mut cur));
        }
    }
    let skip = [
        "oc", "o", "c", "orden", "de", "compra", "n", "no", "nro", "num", "numero", "nr",
    ];
    let start = parts
        .iter()
        .position(|p| !skip.contains(&p.as_str()))
        .unwrap_or(parts.len());
    parts
        .drain(..)
        .skip(start)
        .map(|p| {
            // «OC228» pegado es 228; los ceros a la izquierda de un número no cuentan.
            let p = p
                .strip_prefix("oc")
                .filter(|x| x.chars().next().is_some_and(|c| c.is_ascii_digit()))
                .map(String::from)
                .unwrap_or(p);
            if p.chars().all(|c| c.is_ascii_digit()) {
                let t = p.trim_start_matches('0');
                if t.is_empty() { "0".into() } else { t.into() }
            } else {
                p
            }
        })
        .collect()
}

/// ¿Es la misma orden de compra, aunque se haya escrito distinto? También cuando una está con el
/// número corrido («2274304» y «2274-304»), si es largo para no confundir dos.
pub fn same_oc(a: &str, b: &str) -> bool {
    let (x, y) = (oc_key(a), oc_key(b));
    if x.is_empty() || y.is_empty() {
        return false;
    }
    x == y
        || ((x.len() == 1) != (y.len() == 1) && x.concat() == y.concat() && x.concat().len() >= 6)
}

fn domain(email: &str) -> &str {
    email.rsplit('@').next().unwrap_or("")
}

/// Si un correo trae una orden de compra de un tercero, lo que la identifica. Se descartan las
/// copias propias, los envíos automáticos y lo que no trae ni número ni un adjunto que la nombre.
pub fn order_hint(account: &str, m: &InboxMail, own: &BTreeSet<String>) -> Option<OrderHint> {
    let from = m.from_email.trim().to_lowercase();
    if from.is_empty() || own.contains(&from) || m.auto {
        return None;
    }
    let d = domain(&from);
    // Alguien del mismo negocio (otra casilla con su dominio) reenviando una OC.
    if !PUBLIC_DOMAINS.contains(&d) && own.iter().any(|o| domain(o) == d) {
        return None;
    }
    let names: Vec<String> = m.attachments.iter().map(|a| a.name.clone()).collect();
    let in_names = names.iter().find(|n| has_oc_marker(n));
    let in_subject = has_oc_marker(&m.subject);
    if !in_subject && in_names.is_none() {
        return None;
    }
    let oc = oc_number(&m.subject).or_else(|| names.iter().find_map(|n| oc_number(n)));
    if oc.is_none() && in_names.is_none() {
        // Habla de una OC pero no trae número ni el documento: no hay nada que buscar.
        return None;
    }
    Some(OrderHint {
        account: account.to_lowercase(),
        uid: m.uid,
        date: m.date.clone(),
        from_email: from.clone(),
        from_name: m.from_name.trim().to_string(),
        subject: m.subject.trim().chars().take(200).collect(),
        attachments: names.into_iter().take(10).collect(),
        oc,
        public_buying: PUBLIC_BUYING
            .iter()
            .any(|p| d == *p || d.ends_with(&format!(".{p}"))),
    })
}

fn dmy(iso: &str) -> String {
    let d = iso.get(..10).unwrap_or("");
    let p: Vec<&str> = d.split('-').collect();
    if p.len() == 3 {
        format!("{}-{}", p[2], p[1])
    } else {
        d.to_string()
    }
}

/// Lo que encontró la revisión de pedidos.
#[derive(Debug, Clone, Default, Serialize)]
pub struct OrdersReport {
    /// OC recibidas por correo sin venta, más antiguas primero.
    pub oc: Vec<AgentEvent>,
    /// Pedidos de la tienda en borrador («por revisar»).
    pub woo_pending: i64,
    /// Pedidos de Mercado Libre en borrador.
    pub ml_pending: i64,
    /// Ventas detenidas en la Mesa de pedidos.
    pub stuck: Vec<DeskOrder>,
}

impl OrdersReport {
    pub fn is_empty(&self) -> bool {
        self.oc.is_empty() && self.woo_pending == 0 && self.ml_pending == 0 && self.stuck.is_empty()
    }

    /// El informe en líneas, con la siguiente acción de cada pedido.
    pub fn lines(&self) -> Vec<String> {
        let mut out = Vec::new();
        for e in &self.oc {
            out.push(format!(
                "- {} → crear la venta con la OC en Referencias y facturar",
                e.title
            ));
        }
        if self.woo_pending > 0 {
            out.push(format!(
                "- {} pedido(s) de la tienda en borrador → revisarlos en Ventas → Borradores",
                self.woo_pending
            ));
        }
        if self.ml_pending > 0 {
            out.push(format!(
                "- {} venta(s) de Mercado Libre en borrador → revisarlas en Ventas → Borradores",
                self.ml_pending
            ));
        }
        for o in &self.stuck {
            out.push(format!(
                "- {} · {} · del {} → {}",
                o.sale.number,
                o.sale.customer_name,
                dmy(&o.sale.issue_date),
                o.next_label
            ));
        }
        out
    }

    pub fn headline(&self) -> String {
        let mut parts = Vec::new();
        if !self.oc.is_empty() {
            parts.push(format!("{} OC sin venta", self.oc.len()));
        }
        if self.woo_pending + self.ml_pending > 0 {
            parts.push(format!(
                "{} pedido(s) en borrador",
                self.woo_pending + self.ml_pending
            ));
        }
        if !self.stuck.is_empty() {
            parts.push(format!("{} venta(s) detenida(s)", self.stuck.len()));
        }
        parts.join(", ")
    }
}

impl CompanySession {
    /// ¿Alguna venta vigente lleva esta OC en sus referencias?
    pub(crate) fn oc_has_sale(&self, oc: &str) -> AppResult<bool> {
        Ok(!self.sales_with_oc(oc, false)?.is_empty())
    }

    /// Ventas que llevan esa OC en sus referencias, la más nueva primero; `voided`: también anuladas.
    pub(crate) fn sales_with_oc(&self, oc: &str, voided: bool) -> AppResult<Vec<i64>> {
        if oc_key(oc).is_empty() {
            return Ok(Vec::new());
        }
        let mut st = self.db.conn().prepare(
            "SELECT s.id, json_extract(r.value, '$.folio') FROM sales s, json_each(s.terms_json, '$.references') r
              WHERE s.terms_json IS NOT NULL AND (?1 OR s.commercial_state <> 'anulada')
                AND json_extract(r.value, '$.folio') IS NOT NULL
              ORDER BY s.commercial_state = 'anulada', s.id DESC",
        )?;
        let mut out: Vec<i64> = Vec::new();
        for row in st.query_map([voided], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })? {
            let (id, folio) = row?;
            if same_oc(&folio, oc) && !out.contains(&id) {
                out.push(id);
            }
        }
        Ok(out)
    }

    /// Nombre con que se conoce al que envía la OC: el cliente de NÚCLEO con ese correo, o con
    /// ese dominio si no es un correo gratuito.
    fn buyer_name(&self, h: &OrderHint) -> AppResult<String> {
        let conn = self.db.conn();
        let exact: Option<String> = conn
            .query_row(
                "SELECT name FROM customers WHERE lower(trim(email)) = ?1 OR lower(trim(invoice_email)) = ?1
                 ORDER BY id DESC LIMIT 1",
                [&h.from_email],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(n) = exact {
            return Ok(n);
        }
        let d = domain(&h.from_email).to_string();
        if !d.is_empty() && !PUBLIC_DOMAINS.contains(&d.as_str()) {
            let by_domain: Option<String> = conn
                .query_row(
                    "SELECT name FROM customers
                     WHERE lower(trim(email)) LIKE '%@' || ?1 OR lower(trim(invoice_email)) LIKE '%@' || ?1
                     ORDER BY id DESC LIMIT 1",
                    [&d],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(n) = by_domain {
                return Ok(n);
            }
        }
        Ok(if h.from_name.is_empty() {
            h.from_email.clone()
        } else {
            format!("{} ({})", h.from_name, h.from_email)
        })
    }

    /// ¿El que envía es un proveedor? (Sus correos sobre «la OC» son de nuestras compras.)
    fn is_supplier(&self, email: &str) -> AppResult<bool> {
        let n: i64 = self.db.conn().query_row(
            "SELECT count(*) FROM suppliers WHERE lower(trim(email)) = ?1",
            [email],
            |r| r.get(0),
        )?;
        Ok(n > 0)
    }

    /// Anota las OC recibidas por correo que todavía no tienen venta. Una OC se anota una sola vez
    /// (aunque lleguen varios correos sobre ella). Devuelve las nuevas.
    pub fn orders_from_mail(&mut self, hints: &[OrderHint]) -> AppResult<Vec<AgentEvent>> {
        self.require("ventas.ver")?;
        let before: i64 =
            self.db
                .conn()
                .query_row("SELECT coalesce(max(id), 0) FROM agent_events", [], |r| {
                    r.get(0)
                })?;
        let limit = self.oc_limit()?;
        for h in hints {
            if self.is_supplier(&h.from_email)? {
                continue;
            }
            if h.date.len() >= 10 && h.date[..10] < *limit {
                continue;
            }
            if let Some(oc) = &h.oc
                && self.oc_has_sale(oc)?
            {
                continue;
            }
            let key = match &h.oc {
                Some(oc) => {
                    // La misma OC escrita distinto en otro correo («2274-304», «2274/304») ya está.
                    let from = format!("oc:{}:", domain(&h.from_email));
                    let mut st = self.db.conn().prepare(
                        "SELECT dedupe_key FROM agent_events WHERE kind = ?1 AND substr(dedupe_key, 1, length(?2)) = ?2",
                    )?;
                    let known = st
                        .query_map(params![OC_KIND, from], |r| r.get::<_, String>(0))?
                        .collect::<Result<Vec<_>, _>>()?;
                    known
                        .into_iter()
                        .find(|k| same_oc(&k[from.len()..], oc))
                        .unwrap_or_else(|| format!("{from}{oc}"))
                }
                None => format!("oc-correo:{}:{}", h.account, h.uid),
            };
            let who = self.buyer_name(h)?;
            let title = format!(
                "{}OC {}de {who}, recibida el {}: no hay una venta con esa OC",
                if h.public_buying {
                    "Mercado Público: "
                } else {
                    ""
                },
                h.oc.as_deref().map(|n| format!("{n} ")).unwrap_or_default(),
                dmy(&h.date)
            );
            self.db.conn().execute(
                "INSERT OR IGNORE INTO agent_events (at, kind, dedupe_key, title, payload_json, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'nuevo')",
                params![
                    now_utc(),
                    OC_KIND,
                    key,
                    title,
                    json!({
                        "casilla": h.account, "uid": h.uid, "fecha": h.date, "de": h.from_email,
                        "nombre": h.from_name, "asunto": h.subject, "adjuntos": h.attachments,
                        "oc": h.oc, "mercado_publico": h.public_buying, "cliente": who,
                    })
                    .to_string()
                ],
            )?;
        }
        self.orders_resolve()?;
        Ok(self
            .agent_events(true, 200)?
            .into_iter()
            .filter(|e| e.id > before && e.kind == OC_KIND)
            .collect())
    }

    fn oc_limit(&self) -> AppResult<String> {
        let conn = self.db.conn();
        Ok(conn.query_row(
            "SELECT date(?1, ?2)",
            params![local_today(conn)?, format!("-{OC_MAX_DAYS} day")],
            |r| r.get(0),
        )?)
    }

    /// Un correo que habla de una OC sin decir cuál: se da por atendido si a ese cliente se le vendió
    /// desde ese día.
    fn sold_since(&self, from_email: &str, day: &str) -> AppResult<bool> {
        let d = domain(from_email);
        let by_domain = if d.is_empty() || PUBLIC_DOMAINS.contains(&d) {
            "\u{1}".to_string() // no calza con nada
        } else {
            format!("%@{d}")
        };
        Ok(self.db.conn().query_row(
            "SELECT EXISTS (SELECT 1 FROM sales s JOIN customers c ON c.id = s.customer_id
              WHERE s.commercial_state NOT IN ('anulada', 'borrador') AND s.issue_date >= ?3
                AND (lower(trim(c.email)) = ?1 OR lower(trim(c.invoice_email)) = ?1
                     OR lower(trim(c.email)) LIKE ?2 OR lower(trim(c.invoice_email)) LIKE ?2))",
            params![from_email, by_domain, day],
            |r| r.get(0),
        )?)
    }

    /// Da por atendidas las OC que ya tienen su venta (se anotó la OC en las referencias) y deja de
    /// avisar las que ya son viejas.
    pub(crate) fn orders_resolve(&self) -> AppResult<i64> {
        let conn = self.db.conn();
        let mut st = conn.prepare(
            "SELECT id, json_extract(payload_json, '$.oc'), coalesce(json_extract(payload_json, '$.de'), ''),
                    substr(coalesce(json_extract(payload_json, '$.fecha'), ''), 1, 10)
             FROM agent_events WHERE kind = ?1 AND status = 'nuevo'",
        )?;
        type Open = (i64, Option<String>, String, String);
        let open: Vec<Open> = st
            .query_map([OC_KIND], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<_, _>>()?;
        drop(st);
        let limit = self.oc_limit()?;
        let mut done = 0;
        for (id, oc, from, day) in open {
            let sold = match &oc {
                Some(oc) => self.oc_has_sale(oc)?,
                None => day.len() == 10 && self.sold_since(&from, &day)?,
            };
            let status = if sold {
                "tomado"
            } else if day.len() == 10 && day < limit {
                "descartado"
            } else {
                continue;
            };
            conn.execute(
                "UPDATE agent_events SET status = ?3, handled_at = ?2 WHERE id = ?1",
                params![id, now_utc(), status],
            )?;
            done += i64::from(sold);
        }
        Ok(done)
    }

    /// Ventas de la Mesa de pedidos que llevan más de [`STUCK_DAYS`] días sin terminar.
    pub(crate) fn stuck_orders(&self) -> AppResult<Vec<DeskOrder>> {
        let conn = self.db.conn();
        let limit: String = conn.query_row(
            "SELECT date(?1, ?2)",
            params![local_today(conn)?, format!("-{STUCK_DAYS} day")],
            |r| r.get(0),
        )?;
        let mut out: Vec<DeskOrder> = self
            .order_desk(Some(30))?
            .into_iter()
            .filter(|o| {
                o.next != "listo"
                    && o.next != "confirmar"
                    && o.sale.commercial_state != "anulada"
                    && o.sale.issue_date.as_str() <= limit.as_str()
            })
            .collect();
        out.sort_by(|a, b| a.sale.issue_date.cmp(&b.sale.issue_date));
        Ok(out)
    }

    /// Lo que la revisión de pedidos encuentra hoy.
    pub fn orders_report(&self) -> AppResult<OrdersReport> {
        self.require("ventas.ver")?;
        self.orders_resolve()?;
        let conn = self.db.conn();
        let pending = |table: &str| -> AppResult<i64> {
            Ok(conn.query_row(
                &format!("SELECT count(*) FROM {table} WHERE status = 'por_revisar'"),
                [],
                |r| r.get(0),
            )?)
        };
        let mut oc: Vec<AgentEvent> = self
            .agent_events(true, 200)?
            .into_iter()
            .filter(|e| e.kind == OC_KIND)
            .collect();
        oc.sort_by(|a, b| {
            a.payload["fecha"]
                .as_str()
                .unwrap_or("")
                .cmp(b.payload["fecha"].as_str().unwrap_or(""))
        });
        Ok(OrdersReport {
            oc,
            woo_pending: pending("woo_orders")?,
            ml_pending: pending("ml_orders")?,
            stuck: self.stuck_orders()?,
        })
    }

    /// El especialista de pedidos está encendido y los agentes trabajan: el Director lee la
    /// bandeja buscando OC.
    pub fn orders_watch_on(&self) -> bool {
        self.specialist_on("pedidos")
    }

    /// Lo que se leyó de una casilla: las OC de terceros sin venta quedan anotadas. Se usa cada
    /// vez que alguien lee la bandeja (también Claude o el asistente) y en la revisión del
    /// Director; no vuelve a leer nada.
    pub fn orders_from_inbox(
        &mut self,
        fetch: &crate::inbox_ops::InboxFetch,
    ) -> AppResult<Vec<AgentEvent>> {
        self.require("ventas.ver")?;
        let own = self.own_addresses()?;
        let hints: Vec<OrderHint> = fetch
            .mails
            .iter()
            .filter_map(|m| order_hint(&fetch.account, m, &own))
            .collect();
        if hints.is_empty() {
            return Ok(Vec::new());
        }
        self.orders_from_mail(&hints)
    }

    /// Las casillas que NÚCLEO lee: la principal y las adicionales. Vacío si el correo no está
    /// configurado.
    pub fn orders_mail_accounts(&self) -> AppResult<Vec<String>> {
        let c = self.mail_config()?;
        if !c.configured() {
            return Ok(Vec::new());
        }
        Ok(std::iter::once(c.from_email.clone())
            .chain(c.extra_inboxes.iter().map(|x| x.email.clone()))
            .map(|a| a.trim().to_lowercase())
            .filter(|a| a.contains('@'))
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::inbox_ops::InboxAttachment;

    #[test]
    fn el_numero_de_la_oc_sale_del_asunto_o_del_adjunto() {
        for (text, want) in [
            ("Fwd: orden de compra N°228", Some("228")),
            ("Re: Fwd: orden de compra N°228", Some("228")),
            ("ORDEN DE COMPRA N°228.pdf", Some("228")),
            ("OC 512527 Data Logger SPA.pdf", Some("512527")),
            ("Re: OC 253199 aprueba Cotiz.: N° 1508", Some("253199")),
            ("O.C. 4500062046", Some("4500062046")),
            ("OC4500062046.pdf", Some("4500062046")),
            ("Orden Compra nro. 3579", Some("3579")),
            ("Se emitió la OC 2366-228-SE26", Some("2366-228-SE26")),
            ("Envío de orden de compra", None),
            ("Cotización RC-5 para Ocoa", None),
            ("Doc 228", None),
            ("OC 7", None),
            ("OC 2274/304", Some("2274/304")),
            ("Orden de compra 2274/304.pdf", Some("2274/304")),
        ] {
            assert_eq!(oc_number(text).as_deref(), want, "«{text}»");
        }
        assert!(has_oc_marker("Envío de orden de compra"));
        assert!(!has_oc_marker("Cotización para la socia"));
        assert!(!has_oc_marker("Oceanía y ocaso"));
    }

    #[test]
    fn la_misma_oc_escrita_de_otra_forma() {
        for (a, b) in [
            ("2274-304", "2274/304"),
            ("2274-304", "OC 2274 304"),
            ("2274-304", "O.C. N° 2274.304"),
            ("2274-304", "02274-0304"),
            ("2274-304", "2274304"),
            ("2366-228-SE26", "2366/228/se26"),
            ("2366-228-SE26", "Orden de compra 2366 - 228 - SE26"),
            ("OC228", "228"),
            ("000228", "228"),
            ("4500062046", "OC 4500062046"),
        ] {
            assert!(same_oc(a, b) && same_oc(b, a), "«{a}» y «{b}»");
        }
        for (a, b) in [
            ("2274-304", "2274-305"),
            ("2274-304", "304-2274"),
            ("22-8", "228"), // corrido y corto: podría ser otra
            ("2274-304", "2274"),
            ("228", ""),
            ("OC", "N°"),
        ] {
            assert!(!same_oc(a, b), "«{a}» y «{b}»");
        }
    }

    fn mail(from: &str, subject: &str, files: &[&str]) -> InboxMail {
        InboxMail {
            uid: 3135,
            date: "2026-12-07T10:53:00-03:00".into(),
            from_name: "Paula Munoz Soto".into(),
            from_email: from.into(),
            subject: subject.into(),
            attachments: files
                .iter()
                .map(|n| InboxAttachment {
                    name: (*n).into(),
                    mime: "application/pdf".into(),
                    bytes: 1,
                })
                .collect(),
            ..Default::default()
        }
    }

    #[test]
    fn solo_se_anotan_las_oc_de_terceros_con_numero_o_documento() {
        let own: BTreeSet<String> = ["ventas@elitechchile.cl".to_string()].into();
        let h = order_hint(
            "ventas@elitechchile.cl",
            &mail(
                "Paula.Munoz@municipioejemplo.cl",
                "Fwd: orden de compra N°228",
                &["ORDEN DE COMPRA N°228.pdf"],
            ),
            &own,
        )
        .unwrap();
        assert_eq!(h.oc.as_deref(), Some("228"));
        assert_eq!(h.from_email, "paula.munoz@municipioejemplo.cl");
        assert!(!h.public_buying);
        // Nuestra respuesta no cuenta.
        assert!(
            order_hint(
                "x",
                &mail("ventas@elitechchile.cl", "Re: orden de compra N°228", &[]),
                &own
            )
            .is_none()
        );
        // Un envío automático tampoco.
        let mut auto = mail("avisos@banco.cl", "OC 999", &[]);
        auto.auto = true;
        assert!(order_hint("x", &auto, &own).is_none());
        // Sin número ni documento no hay qué buscar.
        assert!(
            order_hint(
                "x",
                &mail("a@b.cl", "Les envío la orden de compra", &[]),
                &own
            )
            .is_none()
        );
        // Con el documento adjunto sí, aunque el número no se lea.
        let doc = order_hint(
            "x",
            &mail("a@b.cl", "Pedido", &["Orden de compra firmada.pdf"]),
            &own,
        )
        .unwrap();
        assert_eq!(doc.oc, None);
        // Un correo que no habla de OC no se anota.
        assert!(
            order_hint(
                "x",
                &mail("a@b.cl", "Cotización RC-5", &["ficha.pdf"]),
                &own
            )
            .is_none()
        );
        // Mercado Público se marca.
        let mp = order_hint(
            "x",
            &mail(
                "notificaciones@mercadopublico.cl",
                "Se emitió la OC 2366-228-SE26",
                &[],
            ),
            &own,
        )
        .unwrap();
        assert!(mp.public_buying);
    }
}
