//! Costo de lo vendido completo (D-COSTO-01).
//!
//! La utilidad es venta menos costo. Una línea vendida sin costo deja ese margen en 100 % e infla la
//! utilidad: pasa con una línea escrita a mano que nombra un producto del catálogo sin elegirlo
//! (por ejemplo, la factura de una guía armada con el nombre del producto) y con un producto que no
//! tenía costo cuando se vendió. NÚCLEO:
//!
//! - al guardar una venta, une al producto del catálogo la línea que lo nombra exactamente (por su
//!   nombre o su código), así descuenta stock y fija costo como cualquier otra;
//! - completa el costo que quedó vacío o en cero en las ventas confirmadas: con el costo de la guía
//!   si la venta es la factura de una guía, o con el costo promedio del producto. Nunca cambia un
//!   costo que ya estaba, ni cantidades, precios o stock (lo que no salió de bodega lo cuadra el
//!   inventario). Corre sola al abrir la empresa y al cambiar el costo de un producto;
//! - cuenta lo vendido en el mes que sigue sin costo, para avisar que la utilidad está inflada.

use crate::AppResult;
use crate::company::CompanySession;
use crate::sales_ops::{line_cost_minor, log};
use nucleo_db::sales::{IS_GUIDE, REVENUE};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

/// Palabras de una línea escrita a mano que es un servicio o un cobro sin costo de mercadería
/// (despacho, plataforma, calibración…): no se avisa como «sin costo».
const SERVICE_WORDS: &[&str] = &[
    "despacho",
    "envio",
    "flete",
    "plataforma",
    "membresia",
    "suscripcion",
    "servicio",
    "calibracion",
    "verificacion",
    "arriendo",
    "instalacion",
    "capacitacion",
    "mantencion",
    "mano de obra",
    "comision",
];

/// La línea escrita a mano es un servicio (no lleva costo de mercadería).
pub(crate) fn looks_like_service(description: &str) -> bool {
    let d = crate::bank_ops::fold(description);
    SERVICE_WORDS.iter().any(|w| d.contains(w))
}

/// El producto del catálogo (no archivado) que nombra exactamente un texto, por su nombre o su
/// código, sin distinguir mayúsculas, tildes ni signos. Solo si es uno: si dos productos se
/// escriben igual, no se elige ninguno.
pub(crate) fn product_named(conn: &Connection, text: &str) -> AppResult<Option<i64>> {
    let key = crate::bank_ops::fold(text);
    if key.is_empty() {
        return Ok(None);
    }
    let mut st =
        conn.prepare("SELECT id, name, coalesce(sku, '') FROM products WHERE archived_at IS NULL")?;
    let rows = st.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;
    let mut hit = None;
    for row in rows {
        let (id, name, sku) = row?;
        let sku = crate::bank_ops::fold(&sku);
        if crate::bank_ops::fold(&name) == key || (!sku.is_empty() && sku == key) {
            if hit.is_some() {
                return Ok(None);
            }
            hit = Some(id);
        }
    }
    Ok(hit)
}

/// Una venta cuyo costo de lo vendido se completó.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CostFilled {
    pub sale: String,
    /// Líneas que recibieron su costo.
    pub lines: usize,
    /// Costo agregado.
    pub cost_minor: i64,
}

/// Lo vendido en un período que sigue sin costo de mercadería.
#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
pub struct Uncosted {
    /// Neto de esas líneas.
    pub net_minor: i64,
    /// Qué se vendió sin costo (nombre del producto o de la línea), de mayor a menor neto.
    pub items: Vec<String>,
}

/// Quién figura en la auditoría de una reparación automática.
const REPAIR_USER: &str = "NÚCLEO (reparación)";

impl CompanySession {
    /// Completa el costo de lo vendido que quedó vacío o en cero en las ventas confirmadas (que no
    /// son historial ni guías): une al producto la línea que lo nombra exactamente y le pone el
    /// costo de la guía (si la venta es la factura de una guía) o el costo promedio del producto.
    /// No cambia costos ya puestos, cantidades, precios ni stock. Se puede correr las veces que sea.
    pub fn complete_sale_costs(&mut self) -> AppResult<Vec<CostFilled>> {
        struct Fill {
            line: i64,
            product: i64,
            linked: bool,
            unit_e4: i64,
            cost: i64,
        }
        let mut plan: Vec<(i64, String, String, Vec<Fill>)> = Vec::new();
        {
            let conn = self.db.conn();
            let mut st = conn.prepare(&format!(
                "SELECT i.id, i.sale_id, i.product_id, i.description, i.qty_milli
                   FROM sale_items i JOIN sales s ON s.id = i.sale_id
                  WHERE s.commercial_state IN ('efectuada', 'cerrada') AND s.historical = 0
                    AND NOT {IS_GUIDE} AND coalesce(i.unit_cost_e4, 0) = 0
                  ORDER BY i.sale_id, i.line_no"
            ))?;
            let rows: Vec<(i64, i64, Option<i64>, String, i64)> = st
                .query_map([], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
                })?
                .collect::<Result<_, _>>()?;
            for (line, sale_id, product_id, description, qty) in rows {
                let (product, linked) = match product_id {
                    Some(p) => (p, false),
                    None => match product_named(conn, &description)? {
                        Some(p) => (p, true),
                        None => continue,
                    },
                };
                let (kind, avg): (String, i64) = conn.query_row(
                    "SELECT kind, coalesce(avg_cost_e4, 0) FROM products WHERE id = ?1",
                    [product],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )?;
                // Un servicio no lleva costo de mercadería.
                if kind == "servicio" {
                    continue;
                }
                let unit_e4 = guide_line_cost(conn, sale_id, product)?.unwrap_or(avg);
                if unit_e4 <= 0 {
                    continue;
                }
                let fill = Fill {
                    line,
                    product,
                    linked,
                    unit_e4,
                    cost: line_cost_minor(unit_e4, qty),
                };
                match plan.last_mut() {
                    Some((id, _, _, fills)) if *id == sale_id => fills.push(fill),
                    _ => {
                        let (uid, number): (String, String) = conn.query_row(
                            "SELECT uid, number FROM sales WHERE id = ?1",
                            [sale_id],
                            |r| Ok((r.get(0)?, r.get(1)?)),
                        )?;
                        plan.push((sale_id, uid, number, vec![fill]));
                    }
                }
            }
        }
        let mut out = Vec::new();
        for (sale_id, uid, number, fills) in plan {
            let tx = self.db.conn_mut().transaction()?;
            let added: i64 = fills.iter().map(|f| f.cost).sum();
            let linked = fills.iter().filter(|f| f.linked).count();
            for f in &fills {
                tx.execute(
                    "UPDATE sale_items SET product_id = ?2, unit_cost_e4 = ?3, cost_minor = ?4 WHERE id = ?1",
                    params![f.line, f.product, f.unit_e4, f.cost],
                )?;
            }
            tx.execute(
                "UPDATE sales SET cost_minor = (SELECT coalesce(sum(cost_minor), 0) FROM sale_items WHERE sale_id = ?1)
                  WHERE id = ?1",
                [sale_id],
            )?;
            let mut text = format!(
                "Costo de lo vendido completado: {} línea(s), {} (costo de la guía o costo promedio del producto)",
                fills.len(),
                crate::insight_ops::money(added)
            );
            if linked > 0 {
                text.push_str(&format!(
                    "; {linked} línea(s) quedaron unidas al producto del catálogo que nombraban (sin mover stock: lo cuadra el inventario)"
                ));
            }
            log(&tx, REPAIR_USER, "venta.costo", "venta", &uid, &text, None)?;
            tx.commit()?;
            out.push(CostFilled {
                sale: number,
                lines: fills.len(),
                cost_minor: added,
            });
        }
        Ok(out)
    }

    /// Lo vendido entre dos fechas (inclusive) que sigue sin costo de mercadería: líneas de
    /// productos sin costo y líneas escritas a mano que no son servicios.
    pub fn uncosted_sales(&self, from: &str, to: &str) -> AppResult<Uncosted> {
        let conn = self.db.conn();
        let mut st = conn.prepare(&format!(
            "SELECT coalesce(p.name, i.description), i.product_id IS NULL, coalesce(p.kind, ''),
                    sum(i.net_minor)
               FROM sale_items i JOIN sales s ON s.id = i.sale_id
               LEFT JOIN products p ON p.id = i.product_id
              WHERE {REVENUE} AND s.issue_date BETWEEN ?1 AND ?2 AND coalesce(i.cost_minor, 0) = 0
              GROUP BY coalesce(CAST(i.product_id AS TEXT), 'd:' || i.description)
              ORDER BY 4 DESC"
        ))?;
        let rows: Vec<(String, bool, String, i64)> = st
            .query_map(params![from, to], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })?
            .collect::<Result<_, _>>()?;
        let mut out = Uncosted::default();
        for (name, free, kind, net) in rows {
            let goods = if free {
                !looks_like_service(&name)
            } else {
                kind != "servicio"
            };
            if goods && net > 0 {
                out.net_minor += net;
                out.items.push(name);
            }
        }
        Ok(out)
    }
}

/// Costo unitario con que salió el producto en la guía que cobra esta venta (si es la factura de
/// una guía y la guía lo tenía con costo).
fn guide_line_cost(conn: &Connection, sale_id: i64, product_id: i64) -> AppResult<Option<i64>> {
    let guide: Option<String> = conn
        .query_row(
            "SELECT json_extract(terms_json, '$.from_guide') FROM sales WHERE id = ?1",
            [sale_id],
            |r| r.get(0),
        )
        .optional()?
        .flatten();
    let Some(guide) = guide else {
        return Ok(None);
    };
    Ok(conn
        .query_row(
            "SELECT i.unit_cost_e4 FROM sale_items i JOIN sales g ON g.id = i.sale_id
              WHERE g.uid = ?1 AND i.product_id = ?2 AND coalesce(i.unit_cost_e4, 0) > 0
              ORDER BY i.line_no LIMIT 1",
            params![guide, product_id],
            |r| r.get(0),
        )
        .optional()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn un_despacho_o_una_plataforma_no_se_avisa_como_mercaderia_sin_costo() {
        assert!(looks_like_service("Despacho a Valdivia"));
        assert!(looks_like_service(
            "Envío Despacho a domicilio (Bluexpress)"
        ));
        assert!(looks_like_service("Plataforma anual"));
        assert!(looks_like_service(
            "Verificación puntos de temperatura 2C° y 8C°"
        ));
        assert!(!looks_like_service("Termohigrómetro digital HTC-2"));
        assert!(!looks_like_service(
            "RC-5+ con sonda, rango de -40C° a 85C°"
        ));
    }
}
