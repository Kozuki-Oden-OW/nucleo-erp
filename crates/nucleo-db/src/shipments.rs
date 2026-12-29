//! Envíos: agencia, número de seguimiento, destinatario, fechas y estado.

use crate::DbResult;
use rusqlite::{Connection, OptionalExtension, Row};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct ShipmentRow {
    #[serde(skip)]
    pub id: i64,
    pub uid: String,
    pub number: String,
    pub sale_uid: Option<String>,
    pub sale_number: Option<String>,
    pub customer_uid: Option<String>,
    pub customer_name: Option<String>,
    pub carrier: Option<String>,
    pub tracking: Option<String>,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub commune: Option<String>,
    pub city: Option<String>,
    pub region: Option<String>,
    pub shipped_on: Option<String>,
    pub delivered_on: Option<String>,
    /// Cuándo se dejó en el punto del courier (un Punto Blue Express, por ejemplo).
    pub dropped_on: Option<String>,
    /// "no_despachado", "en_camino", "entregado", "no_entregado" o "anulado" (registrado de más: no
    /// cuenta).
    pub status: String,
    pub notes: Option<String>,
    pub email: Option<String>,
    pub street: Option<String>,
    pub street_number: Option<String>,
    pub unit: Option<String>,
    pub reference: Option<String>,
    /// "domicilio" o "punto" (retiro en un punto del courier).
    pub delivery_mode: Option<String>,
    pub origin_point: Option<String>,
    pub service: Option<String>,
    pub content: Option<String>,
    pub declared_value_minor: Option<i64>,
    /// Talla del courier: XS, S, M o L.
    pub size: Option<String>,
    pub weight_g: Option<i64>,
    pub length_cm: Option<i64>,
    pub width_cm: Option<i64>,
    pub height_cm: Option<i64>,
    /// Se declaró que no contiene mercancías peligrosas.
    pub no_dangerous: bool,
    /// Lo que cobró el courier y el n.º de transacción del pago.
    pub cost_minor: Option<i64>,
    pub payment_ref: Option<String>,
    pub created_at: String,
    pub updated_at: Option<String>,
    /// Lo que va en el paquete, breve: «10 x RC-51H · 2 x RC-5+ Con sonda». De las líneas de la venta
    /// (sin servicios ni el cobro del despacho); sin venta, el contenido declarado al courier.
    pub products: Option<String>,
    /// Cuándo y por qué se anuló, si se registró de más.
    pub voided_at: Option<String>,
    pub void_reason: Option<String>,
    /// Sigue abierto y sin despachar, pero la venta ya tiene otro envío que cuenta: el número de ese.
    /// Lo llena la aplicación al listar.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spare_of: Option<String>,
    /// Es otro paquete de la misma venta, dicho por la persona: cuenta aparte y no sobra.
    pub extra: bool,
    #[serde(skip)]
    pub sale_id: Option<i64>,
}

/// Datos que se guardan (ya validados).
pub struct ShipmentWrite<'a> {
    pub sale_id: Option<i64>,
    pub customer_id: Option<i64>,
    pub carrier: Option<&'a str>,
    pub tracking: Option<&'a str>,
    pub first_name: Option<&'a str>,
    pub last_name: Option<&'a str>,
    pub phone: Option<&'a str>,
    pub address: Option<&'a str>,
    pub commune: Option<&'a str>,
    pub city: Option<&'a str>,
    pub region: Option<&'a str>,
    pub shipped_on: Option<&'a str>,
    pub delivered_on: Option<&'a str>,
    pub dropped_on: Option<&'a str>,
    pub status: &'a str,
    pub notes: Option<&'a str>,
    pub email: Option<&'a str>,
    pub street: Option<&'a str>,
    pub street_number: Option<&'a str>,
    pub unit: Option<&'a str>,
    pub reference: Option<&'a str>,
    pub delivery_mode: Option<&'a str>,
    pub origin_point: Option<&'a str>,
    pub service: Option<&'a str>,
    pub content: Option<&'a str>,
    pub declared_value_minor: Option<i64>,
    pub size: Option<&'a str>,
    pub weight_g: Option<i64>,
    pub length_cm: Option<i64>,
    pub width_cm: Option<i64>,
    pub height_cm: Option<i64>,
    pub no_dangerous: bool,
    pub cost_minor: Option<i64>,
    pub payment_ref: Option<&'a str>,
    pub extra: bool,
    pub now: &'a str,
}

const SELECT: &str = "SELECT e.id, e.uid, e.number, s.uid, s.number, c.uid, c.name, e.carrier, e.tracking, e.first_name,
        e.last_name, e.phone, e.address, e.commune, e.city, e.region, e.shipped_on, e.delivered_on,
        CASE WHEN e.voided_at IS NULL THEN e.status ELSE 'anulado' END, e.notes,
        e.created_at, e.updated_at, e.email, e.street, e.street_number, e.unit, e.reference, e.delivery_mode,
        e.origin_point, e.service, e.content, e.declared_value_minor, e.size, e.weight_g, e.length_cm, e.width_cm,
        e.height_cm, e.no_dangerous, e.cost_minor, e.payment_ref, e.sale_id, e.dropped_on,
        e.voided_at, e.void_reason, e.extra
    FROM shipments e LEFT JOIN sales s ON s.id = e.sale_id LEFT JOIN customers c ON c.id = e.customer_id";

fn map(r: &Row<'_>) -> rusqlite::Result<ShipmentRow> {
    Ok(ShipmentRow {
        id: r.get(0)?,
        uid: r.get(1)?,
        number: r.get(2)?,
        sale_uid: r.get(3)?,
        sale_number: r.get(4)?,
        customer_uid: r.get(5)?,
        customer_name: r.get(6)?,
        carrier: r.get(7)?,
        tracking: r.get(8)?,
        first_name: r.get(9)?,
        last_name: r.get(10)?,
        phone: r.get(11)?,
        address: r.get(12)?,
        commune: r.get(13)?,
        city: r.get(14)?,
        region: r.get(15)?,
        shipped_on: r.get(16)?,
        delivered_on: r.get(17)?,
        status: r.get(18)?,
        notes: r.get(19)?,
        created_at: r.get(20)?,
        updated_at: r.get(21)?,
        email: r.get(22)?,
        street: r.get(23)?,
        street_number: r.get(24)?,
        unit: r.get(25)?,
        reference: r.get(26)?,
        delivery_mode: r.get(27)?,
        origin_point: r.get(28)?,
        service: r.get(29)?,
        content: r.get(30)?,
        declared_value_minor: r.get(31)?,
        size: r.get(32)?,
        weight_g: r.get(33)?,
        length_cm: r.get(34)?,
        width_cm: r.get(35)?,
        height_cm: r.get(36)?,
        no_dangerous: r.get::<_, i64>(37)? != 0,
        cost_minor: r.get(38)?,
        payment_ref: r.get(39)?,
        sale_id: r.get(40)?,
        dropped_on: r.get(41)?,
        voided_at: r.get(42)?,
        void_reason: r.get(43)?,
        extra: r.get::<_, i64>(44)? != 0,
        spare_of: None,
        products: None,
    })
}

/// Nombre corto de un producto para la lista de envíos: el modelo, sin el rango ni la variante de la
/// tienda («Rc-51H, rango de -30C° a 70C°…» → «RC-51H»; «RC-5+ Con sonda + Soporte - Sin
/// verificación» → «RC-5+ Con sonda + Soporte»).
pub fn short_product_name(name: &str) -> String {
    let lower = name.to_lowercase();
    let cut = [",", " - ", " rango", " (", "\n", ";"]
        .iter()
        .filter_map(|m| lower.find(m))
        .min()
        .unwrap_or(name.len());
    let short = name[..cut].trim();
    let short = if short.is_empty() { name.trim() } else { short };
    // El modelo va en mayúsculas («Rc-51H» → «RC-51H»): la primera palabra si lleva números.
    let first = short.split(' ').next().unwrap_or("");
    if first.chars().any(|c| c.is_ascii_digit()) {
        format!("{}{}", first.to_uppercase(), &short[first.len()..])
    } else {
        short.to_string()
    }
}

/// Una línea de venta es el cobro del despacho (no va dentro del paquete).
fn is_shipping_charge(description: &str) -> bool {
    let d = description.trim().to_lowercase();
    ["despacho", "envío", "envio", "flete", "shipping"]
        .iter()
        .any(|w| d.starts_with(w))
}

fn format_qty(qty_milli: i64) -> String {
    if qty_milli % 1000 == 0 {
        (qty_milli / 1000).to_string()
    } else {
        format!("{:.3}", qty_milli as f64 / 1000.0)
            .trim_end_matches('0')
            .replace('.', ",")
    }
}

/// «10 x RC-51H · 2 x RC-5+ Con sonda» con las líneas de la venta que van en el paquete.
pub fn sale_products(conn: &Connection, sale_id: i64) -> DbResult<Option<String>> {
    let mut stmt = conn.prepare(
        "SELECT coalesce(p.name, i.description), i.description, i.qty_milli, p.kind
         FROM sale_items i LEFT JOIN products p ON p.id = i.product_id
         WHERE i.sale_id = ?1 ORDER BY i.line_no",
    )?;
    let rows = stmt.query_map([sale_id], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, i64>(2)?,
            r.get::<_, Option<String>>(3)?,
        ))
    })?;
    let mut items: Vec<(String, i64)> = Vec::new();
    for row in rows {
        let (name, description, qty, kind) = row?;
        if kind.as_deref() == Some("servicio") || is_shipping_charge(&description) || qty <= 0 {
            continue;
        }
        let short = short_product_name(&name);
        match items
            .iter_mut()
            .find(|(n, _)| n.eq_ignore_ascii_case(&short))
        {
            Some((_, q)) => *q += qty,
            None => items.push((short, qty)),
        }
    }
    Ok((!items.is_empty()).then(|| {
        items
            .iter()
            .map(|(n, q)| format!("{} x {n}", format_qty(*q)))
            .collect::<Vec<_>>()
            .join(" · ")
    }))
}

fn with_products(conn: &Connection, mut row: ShipmentRow) -> DbResult<ShipmentRow> {
    row.products = match row.sale_id {
        Some(id) => sale_products(conn, id)?,
        None => None,
    }
    .or_else(|| row.content.clone().filter(|c| !c.trim().is_empty()));
    Ok(row)
}

/// Envíos, los más nuevos primero (opcionalmente de una venta).
pub fn list(conn: &Connection, sale_id: Option<i64>) -> DbResult<Vec<ShipmentRow>> {
    let mut stmt = conn.prepare(&format!(
        "{SELECT} WHERE (?1 IS NULL OR e.sale_id = ?1) ORDER BY e.id DESC"
    ))?;
    let rows = stmt
        .query_map([sale_id], map)?
        .collect::<Result<Vec<_>, _>>()?;
    rows.into_iter().map(|r| with_products(conn, r)).collect()
}

/// Envíos de una venta que cuentan (sin los anulados), los más nuevos primero.
pub fn live(conn: &Connection, sale_id: i64) -> DbResult<Vec<ShipmentRow>> {
    let mut all = list(conn, Some(sale_id))?;
    all.retain(|e| e.voided_at.is_none());
    Ok(all)
}

/// Ventas con más de un envío sin anular.
pub fn sales_with_several(conn: &Connection) -> DbResult<Vec<i64>> {
    let mut st = conn.prepare(
        "SELECT sale_id FROM shipments WHERE sale_id IS NOT NULL AND voided_at IS NULL
          GROUP BY sale_id HAVING count(*) > 1",
    )?;
    let rows = st.query_map([], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Envíos sin despachar de ventas que se anularon: ya no hay nada que enviar.
pub fn open_of_voided_sales(conn: &Connection) -> DbResult<Vec<ShipmentRow>> {
    let mut st = conn.prepare(&format!(
        "{SELECT} WHERE e.voided_at IS NULL AND e.status = 'no_despachado' AND s.commercial_state = 'anulada'"
    ))?;
    let rows = st.query_map([], map)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Anula un envío: queda guardado con su motivo y deja de contar.
pub fn void(conn: &Connection, id: i64, reason: &str, now: &str) -> DbResult<()> {
    conn.execute(
        "UPDATE shipments SET voided_at = ?2, void_reason = ?3, updated_at = ?2 WHERE id = ?1 AND voided_at IS NULL",
        rusqlite::params![id, now, reason],
    )?;
    Ok(())
}

pub fn by_uid(conn: &Connection, uid: &str) -> DbResult<Option<ShipmentRow>> {
    conn.query_row(&format!("{SELECT} WHERE e.uid = ?1"), [uid], map)
        .optional()?
        .map(|r| with_products(conn, r))
        .transpose()
}

/// Datos del courier (columnas de las migraciones 39 y 67).
fn write_courier(
    conn: &Connection,
    id_sql: &str,
    key: &dyn rusqlite::ToSql,
    w: &ShipmentWrite<'_>,
) -> DbResult<()> {
    conn.execute(
        &format!(
            "UPDATE shipments SET email = ?2, street = ?3, street_number = ?4, unit = ?5, reference = ?6,
                delivery_mode = ?7, origin_point = ?8, service = ?9, content = ?10, declared_value_minor = ?11,
                size = ?12, weight_g = ?13, length_cm = ?14, width_cm = ?15, height_cm = ?16, no_dangerous = ?17,
                cost_minor = ?18, payment_ref = ?19, dropped_on = ?20, extra = ?21 WHERE {id_sql} = ?1"
        ),
        rusqlite::params![
            key, w.email, w.street, w.street_number, w.unit, w.reference, w.delivery_mode, w.origin_point,
            w.service, w.content, w.declared_value_minor, w.size, w.weight_g, w.length_cm, w.width_cm, w.height_cm,
            w.no_dangerous as i64, w.cost_minor, w.payment_ref, w.dropped_on, w.extra as i64
        ],
    )?;
    Ok(())
}

pub fn insert(conn: &Connection, uid: &str, number: &str, w: &ShipmentWrite<'_>) -> DbResult<()> {
    conn.execute(
        "INSERT INTO shipments (uid, number, sale_id, customer_id, carrier, tracking, first_name, last_name, phone,
            address, commune, city, region, shipped_on, delivered_on, status, notes, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
        rusqlite::params![
            uid, number, w.sale_id, w.customer_id, w.carrier, w.tracking, w.first_name, w.last_name, w.phone,
            w.address, w.commune, w.city, w.region, w.shipped_on, w.delivered_on, w.status, w.notes, w.now
        ],
    )?;
    write_courier(conn, "uid", &uid, w)
}

pub fn update(conn: &Connection, id: i64, w: &ShipmentWrite<'_>) -> DbResult<()> {
    conn.execute(
        "UPDATE shipments SET sale_id = ?2, customer_id = ?3, carrier = ?4, tracking = ?5, first_name = ?6,
            last_name = ?7, phone = ?8, address = ?9, commune = ?10, city = ?11, region = ?12, shipped_on = ?13,
            delivered_on = ?14, status = ?15, notes = ?16, updated_at = ?17 WHERE id = ?1",
        rusqlite::params![
            id, w.sale_id, w.customer_id, w.carrier, w.tracking, w.first_name, w.last_name, w.phone, w.address,
            w.commune, w.city, w.region, w.shipped_on, w.delivered_on, w.status, w.notes, w.now
        ],
    )?;
    write_courier(conn, "id", &id, w)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nombre_corto_del_producto() {
        for (largo, corto) in [
            ("Rc-51H, rango de -30C° a 70C° y 10%HR a 95%HR", "RC-51H"),
            (
                "RC-4H PRO rango de -40C° a 85C° y 0%HR a 100%HR",
                "RC-4H PRO",
            ),
            (
                "RC-5+ Con sonda + Soporte - Sin verificación",
                "RC-5+ Con sonda + Soporte",
            ),
            (
                "GSP-6 PRO, rango de -40C° a 85C° y 0%HR a 100%HR",
                "GSP-6 PRO",
            ),
            (
                "RCW-800 THE, rango de -40C° a 80C° y 0%HR a 100%HR",
                "RCW-800 THE",
            ),
            ("Tlog 10E, rango de -40C° a 85C°", "Tlog 10E"),
            ("Bolsa isotérmica", "Bolsa isotérmica"),
        ] {
            assert_eq!(short_product_name(largo), corto);
        }
    }

    #[test]
    fn el_cobro_del_despacho_no_va_en_el_paquete() {
        assert!(is_shipping_charge("Despacho a Valdivia"));
        assert!(is_shipping_charge(
            "Envío Despacho a domicilio (Bluexpress)"
        ));
        assert!(!is_shipping_charge("RC-5+ Con sonda"));
        assert_eq!(format_qty(10_000), "10");
        assert_eq!(format_qty(1_500), "1,5");
    }
}
