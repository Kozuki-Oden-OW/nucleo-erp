//! Canales de cobro (D-BANCO-06): lo que se cobra por Mercado Pago (la tienda y Mercado Libre) o
//! por Webpay no llega directo al banco. Queda en Mercado Pago, o Transbank lo abona después en
//! lotes, descontada su comisión. Cada canal tiene su propia cuenta de dinero: el cobro cae ahí y
//! lo que llega al banco es un traspaso, no una venta. La comisión y el envío que Mercado Libre
//! descuenta de cada venta quedan como gasto pagado desde Mercado Pago; las comisiones que no se
//! conocen venta a venta (Mercado Pago en la tienda, Webpay) salen al ajustar el saldo de la cuenta
//! con el que muestra el portal.
//!
//! También aquí: mover un cobro a otra cuenta, anular un cobro sin anular la venta y ajustar el
//! saldo de una cuenta (comisión o corrección).

use crate::company::CompanySession;
use crate::customer_balance::By;
use crate::finance_ops::ExpenseInput;
use crate::sales_ops::{SaleDetail, local_today, log, opt_text, parse_date, payment_str};
use crate::{AppError, AppResult};
use nucleo_db::finance::{self as db, AccountWrite};
use nucleo_db::now_utc;
use nucleo_domain::sales_state;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

/// Categoría de gasto de las comisiones de venta (Mercado Libre, Mercado Pago, Webpay).
const SALES_FEES: &str = "Comisiones de venta y plataformas";

/// Código del canal a partir de lo que escriba la persona o el asistente.
pub fn channel_code(s: &str) -> Option<&'static str> {
    let f = crate::bank_ops::fold(s).replace([' ', '-', '_'], "");
    if f.contains("mercadopago") || f == "mp" {
        Some("mercadopago")
    } else if f.contains("transbank") || f.contains("webpay") {
        Some("transbank")
    } else {
        None
    }
}

/// Nombre del canal para mostrar.
pub fn channel_label(code: &str) -> &'static str {
    match code {
        "mercadopago" => "Mercado Pago",
        "transbank" => "Transbank (Webpay)",
        _ => "otro canal",
    }
}

/// Canal por donde entra el dinero según el medio de pago de un pedido de la tienda.
pub fn channel_of_method(method: Option<&str>) -> Option<&'static str> {
    let m = crate::bank_ops::fold(method?);
    if m.contains("mercado pago") || m.contains("mercadopago") {
        Some("mercadopago")
    } else if m.contains("webpay") || m.contains("transbank") || m.contains("onepay") {
        Some("transbank")
    } else {
        None
    }
}

/// Cuenta del canal (la crea si no existe, como billetera con saldo inicial cero desde `date`).
/// Devuelve (id, uid).
pub(crate) fn ensure_channel_account(
    conn: &Connection,
    channel: &str,
    date: &str,
    user: &str,
    now: &str,
) -> AppResult<(i64, String)> {
    if let Some(id) = db::channel_account(conn, channel)? {
        let (uid, opening, opening_date): (String, i64, Option<String>) = conn.query_row(
            "SELECT uid, opening_minor, opening_date FROM money_accounts WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )?;
        // Creada sola y sin saldo inicial: parte el día del primer cobro que recibe.
        if opening == 0 && opening_date.as_deref().is_some_and(|d| date < d) {
            conn.execute(
                "UPDATE money_accounts SET opening_date = ?2 WHERE id = ?1",
                params![id, date],
            )?;
        }
        return Ok((id, uid));
    }
    let label = channel_label(channel);
    let uid = uuid::Uuid::now_v7().to_string();
    let id = db::insert_account(
        conn,
        &uid,
        &AccountWrite {
            kind: "billetera",
            name: label,
            bank_name: Some(if channel == "transbank" {
                "Transbank"
            } else {
                "Mercado Pago"
            }),
            account_label: None,
            opening_minor: 0,
            opening_date: Some(date),
            por_rendir: false,
            channel: Some(channel),
        },
        now,
    )?;
    log(
        conn,
        user,
        "cuenta.crear",
        "cuenta",
        &uid,
        &format!(
            "Cuenta {label} creada para los cobros que entran por {label}: lo que llega al banco desde ahí es un traspaso"
        ),
        None,
    )?;
    Ok((id, uid))
}

fn sales_fee_category(conn: &Connection, bank: bool) -> AppResult<i64> {
    let wanted = if bank {
        "Comisiones bancarias"
    } else {
        SALES_FEES
    };
    let found: Option<i64> = conn
        .query_row(
            "SELECT id FROM expense_categories WHERE name = ?1 AND archived_at IS NULL",
            [wanted],
            |r| r.get(0),
        )
        .optional()?;
    match found {
        Some(id) => Ok(id),
        None => Ok(conn.query_row(
            "SELECT id FROM expense_categories WHERE archived_at IS NULL
              ORDER BY name = 'Otros' DESC, id LIMIT 1",
            [],
            |r| r.get(0),
        )?),
    }
}

/* ───────────────────────────── Resultados ───────────────────────────── */

/// Un cobro que pasó (o pasaría) a la cuenta de su canal.
#[derive(Debug, Clone, Serialize)]
pub struct ChannelMove {
    pub payment: String,
    pub date: String,
    pub amount_minor: i64,
    pub sale: String,
    pub sale_uid: String,
    pub customer: String,
    pub from_account: String,
    /// "mercadopago" o "transbank".
    pub channel: String,
    /// De dónde vino: "Mercado Libre" o el medio de pago del pedido de la tienda.
    pub origin: String,
}

/// Comisión y envío de una venta de Mercado Libre que se anota (o se anotaría) como gasto.
#[derive(Debug, Clone, Serialize)]
pub struct MlFee {
    pub sale: String,
    pub date: String,
    pub fee_minor: i64,
    pub shipping_minor: i64,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct ChannelReclass {
    /// false = solo la lista de lo que haría.
    pub applied: bool,
    /// Desde qué fecha se miran los cobros (el saldo inicial del banco).
    pub since: Option<String>,
    pub moves: Vec<ChannelMove>,
    pub fees: Vec<MlFee>,
    /// Cuentas creadas para los canales.
    pub created: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PaymentMoved {
    pub payment: String,
    pub amount_minor: i64,
    pub from: String,
    pub to: String,
    pub sale: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BalanceAdjustInput {
    pub account_uid: String,
    /// Saldo que muestra el banco o el portal (Mercado Pago, Transbank) a esa fecha.
    pub real_balance_minor: i64,
    /// AAAA-MM-DD; vacío = hoy.
    #[serde(default)]
    pub date: Option<String>,
    /// "comision" (la diferencia es comisión: gasto) o "correccion" (no es venta ni gasto).
    pub kind: String,
    #[serde(default)]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BalanceAdjusted {
    pub account: String,
    pub date: String,
    /// Saldo de NÚCLEO a esa fecha, antes del ajuste.
    pub before_minor: i64,
    pub real_minor: i64,
    pub difference_minor: i64,
    pub kind: String,
    /// Gasto creado (si fue comisión).
    pub expense: Option<String>,
}

/* ───────────────────────────── Operaciones ───────────────────────────── */

impl CompanySession {
    /// Pasa un cobro (o pago) a otra cuenta de dinero: por ejemplo, un pago por Webpay que quedó
    /// anotado en el banco y en realidad está en Transbank. No cambia la venta ni el monto.
    pub fn move_payment(
        &mut self,
        payment: &str,
        account_uid: &str,
        reason: &str,
    ) -> AppResult<PaymentMoved> {
        self.require("cobros.registrar")?;
        let reason = reason.trim();
        if reason.is_empty() || reason.chars().count() > 300 {
            return Err(AppError::Validation(
                "escribe por qué cambia de cuenta (queda en la auditoría)".into(),
            ));
        }
        let conn = self.db.conn();
        let p = db::payment_info(conn, payment)?
            .ok_or_else(|| AppError::NotFound("ese cobro".into()))?;
        if p.status != "vigente" {
            return Err(AppError::Validation(format!("{} está anulado", p.number)));
        }
        if p.bank_line_id.is_some() {
            return Err(AppError::Validation(format!(
                "{} está conciliado con un movimiento del banco: deshaz esa conciliación antes de moverlo",
                p.number
            )));
        }
        let to = db::account_by_uid(conn, account_uid)?
            .ok_or_else(|| AppError::NotFound("la cuenta de destino".into()))?;
        if to.archived {
            return Err(AppError::Validation(format!(
                "la cuenta {} está archivada",
                to.name
            )));
        }
        if to.id == p.account_id {
            return Err(AppError::Validation(format!(
                "{} ya está en {}",
                p.number, to.name
            )));
        }
        let from: String = conn.query_row(
            "SELECT name FROM money_accounts WHERE id = ?1",
            [p.account_id],
            |r| r.get(0),
        )?;
        let sale: Option<(String, String)> = match p.sale_id {
            Some(id) => conn
                .query_row("SELECT uid, number FROM sales WHERE id = ?1", [id], |r| {
                    Ok((r.get(0)?, r.get(1)?))
                })
                .optional()?,
            None => None,
        };
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        db::set_payment_account(&tx, p.id, to.id)?;
        let text = format!(
            "{} (${}) pasó de {from} a {}: {reason}",
            p.number, p.amount_minor, to.name
        );
        match &sale {
            Some((uid, _)) => log(&tx, &user, "pago.mover", "venta", uid, &text, Some(reason))?,
            None => log(
                &tx,
                &user,
                "pago.mover",
                "pago",
                &p.uid,
                &text,
                Some(reason),
            )?,
        }
        tx.commit()?;
        Ok(PaymentMoved {
            payment: p.number,
            amount_minor: p.amount_minor,
            from,
            to: to.name,
            sale: sale.map(|s| s.1),
        })
    }

    /// Anula un cobro de una venta sin anular la venta: lo cobrado vuelve a «Te deben». Para un
    /// pago que se anotó y no llegó (o se anotó dos veces). Si ya está conciliado con el banco,
    /// primero se deshace esa conciliación.
    pub fn void_sale_payment(&mut self, payment: &str, reason: &str) -> AppResult<SaleDetail> {
        self.void_payment_of_sale(payment, reason, None)
    }

    /// Lo mismo, diciendo de qué venta: un cobro que pasó de una venta anulada a otras puede pagar
    /// más de una (D-SALDO-01).
    pub fn void_payment_of_sale(
        &mut self,
        payment: &str,
        reason: &str,
        sale_uid: Option<&str>,
    ) -> AppResult<SaleDetail> {
        self.require("cobros.registrar")?;
        let reason = reason.trim();
        if reason.chars().count() < 3 || reason.chars().count() > 300 {
            return Err(AppError::Validation(
                "escribe por qué se anula el cobro (queda en la auditoría)".into(),
            ));
        }
        let conn = self.db.conn();
        let p = db::payment_info(conn, payment)?
            .ok_or_else(|| AppError::NotFound("ese cobro".into()))?;
        if p.status != "vigente" {
            return Err(AppError::Validation(format!(
                "{} ya está anulado",
                p.number
            )));
        }
        if p.bank_line_id.is_some() && p.direction == "salida" {
            return Err(AppError::Validation(format!(
                "{} está conciliado con un movimiento del banco: deshaz esa conciliación antes de anularlo",
                p.number
            )));
        }
        // La devolución de un saldo a un cliente: se anula y el dinero vuelve al saldo.
        if p.direction == "salida" {
            let user_id = self.user_id();
            let user = self.actor_name()?;
            let now = now_utc();
            let tx = self.db.conn_mut().transaction()?;
            let today = local_today(&tx)?;
            let by = By {
                user_id,
                user: &user,
                today: &today,
                now: &now,
            };
            let Some((sale_id, amount)) =
                crate::customer_balance::undo_refund(&tx, p.id, reason, &by)?
            else {
                return Err(AppError::Validation(format!(
                    "{} no es el cobro de una venta",
                    p.number
                )));
            };
            let s = nucleo_db::sales::sale_by_id(&tx, sale_id)?
                .ok_or_else(|| AppError::NotFound("la venta".into()))?;
            log(
                &tx,
                &user,
                "pago.anular",
                "venta",
                &s.uid,
                &format!(
                    "Devolución {} de ${amount} anulada: {reason}. Vuelve al saldo del cliente",
                    p.number
                ),
                Some(reason),
            )?;
            tx.commit()?;
            return self.sale(&s.uid);
        }
        let paid: Vec<(i64, String, String)> = {
            let mut st = conn.prepare(
                "SELECT DISTINCT s.id, s.uid, s.number FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id
                   JOIN sales s ON s.id = r.sale_id WHERE a.payment_id = ?1 AND r.status <> 'anulada' ORDER BY s.id",
            )?;
            st.query_map([p.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect::<Result<_, _>>()?
        };
        let chosen = match sale_uid.filter(|u| !u.is_empty()) {
            Some(u) => Some(
                paid.iter()
                    .find(|x| x.1 == u)
                    .ok_or_else(|| AppError::Validation(format!("{} no paga esa venta", p.number)))?
                    .0,
            ),
            None if paid.len() > 1 => {
                return Err(AppError::Validation(format!(
                    "{} paga varias ventas ({}): indica de cuál se quita",
                    p.number,
                    paid.iter()
                        .map(|x| x.2.as_str())
                        .collect::<Vec<_>>()
                        .join(", ")
                )));
            }
            None => p.sale_id,
        };
        let Some(sale_id) = chosen else {
            let credit: bool = conn.query_row(
                "SELECT EXISTS (SELECT 1 FROM customer_credits WHERE payment_id = ?1 AND voided_at IS NULL)",
                [p.id],
                |r| r.get(0),
            )?;
            return Err(AppError::Validation(if credit {
                format!(
                    "{} quedó como saldo del cliente: decide qué pasa con él en la venta de donde viene",
                    p.number
                )
            } else {
                format!("{} no es el cobro de una venta", p.number)
            }));
        };
        let s = nucleo_db::sales::sale_by_id(conn, sale_id)?
            .ok_or_else(|| AppError::NotFound("la venta".into()))?;
        if s.commercial_state == "anulada" {
            return Err(AppError::Validation(format!("{} está anulada", s.number)));
        }
        // Un cobro que vino del saldo de otra venta no se anula: vuelve al saldo del cliente (puede
        // estar conciliado, porque el dinero sigue en la cuenta).
        {
            let user_id = self.user_id();
            let user = self.actor_name()?;
            let now = now_utc();
            let tx = self.db.conn_mut().transaction()?;
            let today = local_today(&tx)?;
            let by = By {
                user_id,
                user: &user,
                today: &today,
                now: &now,
            };
            if let Some(back) = crate::customer_balance::unapply(&tx, p.id, &s, reason, &by)? {
                let paid = (s.paid_minor - back).max(0);
                let state = sales_state::payment_state(s.totals.total_minor, paid);
                nucleo_db::sales::set_payment(&tx, s.id, paid, payment_str(state), &now)?;
                if s.commercial_state == "cerrada" {
                    nucleo_db::sales::set_commercial_state(&tx, s.id, "efectuada", &now)?;
                }
                log(
                    &tx,
                    &user,
                    "pago.anular",
                    "venta",
                    &s.uid,
                    &format!(
                        "{} deja de pagar esta venta (${back}): {reason}. Vuelve al saldo del cliente",
                        p.number
                    ),
                    Some(reason),
                )?;
                tx.commit()?;
                return self.sale(&s.uid);
            }
        }
        if p.bank_line_id.is_some() {
            return Err(AppError::Validation(format!(
                "{} está conciliado con un movimiento del banco: deshaz esa conciliación antes de anularlo",
                p.number
            )));
        }
        let now = now_utc();
        let user = self.actor_name()?;
        let tx = self.db.conn_mut().transaction()?;
        let amount = db::void_sale_payment(&tx, p.id, reason)?;
        let paid = (s.paid_minor - amount).max(0);
        let state = sales_state::payment_state(s.totals.total_minor, paid);
        nucleo_db::sales::set_payment(&tx, s.id, paid, payment_str(state), &now)?;
        if s.commercial_state == "cerrada" {
            nucleo_db::sales::set_commercial_state(&tx, s.id, "efectuada", &now)?;
        }
        log(
            &tx,
            &user,
            "pago.anular",
            "venta",
            &s.uid,
            &format!(
                "Cobro {} de ${amount} anulado: {reason}. Te deben ${}",
                p.number,
                s.totals.total_minor - paid
            ),
            Some(reason),
        )?;
        tx.commit()?;
        self.sale(&s.uid)
    }

    /// Comisión que un canal descontó de un abono: gasto pagado desde su cuenta, para que lo cobrado
    /// menos la comisión sea lo que llegó al banco.
    pub(crate) fn register_channel_fee(
        &mut self,
        account_uid: &str,
        channel: &str,
        fee: i64,
        deposit: i64,
        date: &str,
    ) -> AppResult<()> {
        let category_id = sales_fee_category(self.db.conn(), false)?;
        self.register_expense(&ExpenseInput {
            category_id,
            supplier_uid: None,
            date: date.to_string(),
            description: format!(
                "Comisión de {} del abono del {}",
                channel_label(channel),
                crate::digest_ops::dmy(date)
            ),
            total_minor: fee,
            tax_included: true,
            due_date: None,
            paid_method: Some("Transferencia".into()),
            paid_account_uid: Some(account_uid.to_string()),
            notes: Some(format!("Descontada del abono de ${deposit} al banco")),
            recurring_id: None,
            quantity_milli: None,
            unit_minor: None,
        })?;
        Ok(())
    }

    /// Pasa a la cuenta de su canal los cobros de pedidos de la tienda (pagados con Mercado Pago o
    /// Webpay) y de Mercado Libre que quedaron anotados en el banco o en la caja, desde el saldo
    /// inicial del banco; y anota como gasto la comisión y el envío de las ventas de Mercado Libre
    /// que no los tienen. Lo ya conciliado con un movimiento del banco no se toca. Con `apply =
    /// false` solo muestra lo que haría.
    pub fn channel_reclass(&mut self, apply: bool) -> AppResult<ChannelReclass> {
        self.require("dinero.ver")?;
        if apply {
            self.require("cobros.registrar")?;
        }
        let conn = self.db.conn();
        // Desde cuándo NÚCLEO lleva el banco: antes de eso, el dinero ya pasó al banco y está en
        // su saldo inicial.
        let since: Option<String> = conn.query_row(
            "SELECT min(opening_date) FROM money_accounts
              WHERE kind = 'banco' AND archived_at IS NULL AND channel IS NULL AND por_rendir = 0",
            [],
            |r| r.get(0),
        )?;
        let moves: Vec<(i64, ChannelMove)> = {
            let mut st = conn.prepare(
                "SELECT p.id, p.number, p.payment_date, p.amount_minor, s.number, s.uid,
                        coalesce(c.name, 'Cliente ocasional'), m.name,
                        EXISTS (SELECT 1 FROM ml_orders o WHERE o.sale_id = s.id),
                        (SELECT w.payment_method FROM woo_orders w WHERE w.sale_id = s.id LIMIT 1)
                   FROM payments p
                   JOIN payment_allocations a ON a.payment_id = p.id
                   JOIN receivables r ON r.id = a.receivable_id
                   JOIN sales s ON s.id = r.sale_id
                   LEFT JOIN customers c ON c.id = s.customer_id
                   JOIN money_accounts m ON m.id = p.money_account_id
                  WHERE p.status = 'vigente' AND p.direction = 'entrada'
                    AND m.channel IS NULL AND m.por_rendir = 0
                    AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.payment_id = p.id)
                    AND (?1 IS NULL OR p.payment_date >= ?1)
                  GROUP BY p.id ORDER BY p.payment_date, p.id",
            )?;
            let rows = st.query_map(params![since], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, bool>(8)?,
                    r.get::<_, Option<String>>(9)?,
                ))
            })?;
            let mut out = Vec::new();
            for row in rows {
                let (id, number, date, amount, sale, sale_uid, customer, from, ml, woo) = row?;
                let (channel, origin) = if ml {
                    ("mercadopago", "Mercado Libre".to_string())
                } else {
                    match channel_of_method(woo.as_deref()) {
                        Some(c) => (c, format!("Tienda · {}", woo.unwrap_or_default())),
                        None => continue,
                    }
                };
                out.push((
                    id,
                    ChannelMove {
                        payment: number,
                        date,
                        amount_minor: amount,
                        sale,
                        sale_uid,
                        customer,
                        from_account: from,
                        channel: channel.into(),
                        origin,
                    },
                ));
            }
            out
        };
        let fees: Vec<(i64, MlFee)> = {
            let mut st = conn.prepare(
                "SELECT s.id, s.number, s.issue_date, sum(o.sale_fee_minor), sum(o.shipping_cost_minor)
                   FROM ml_orders o JOIN sales s ON s.id = o.sale_id
                  WHERE o.status = 'importada' AND s.commercial_state IN ('efectuada', 'cerrada')
                    AND (?1 IS NULL OR s.issue_date >= ?1)
                  GROUP BY s.id
                 HAVING max(o.fee_expense_id) IS NULL AND sum(o.sale_fee_minor + o.shipping_cost_minor) > 0
                  ORDER BY s.issue_date, s.id",
            )?;
            st.query_map(params![since], |r| {
                Ok((
                    r.get(0)?,
                    MlFee {
                        sale: r.get(1)?,
                        date: r.get(2)?,
                        fee_minor: r.get(3)?,
                        shipping_minor: r.get(4)?,
                    },
                ))
            })?
            .collect::<Result<_, _>>()?
        };
        let mut report = ChannelReclass {
            applied: apply,
            since: since.clone(),
            moves: moves.iter().map(|m| m.1.clone()).collect(),
            fees: fees.iter().map(|f| f.1.clone()).collect(),
            created: Vec::new(),
        };
        if !apply || (moves.is_empty() && fees.is_empty()) {
            return Ok(report);
        }
        let user = self.actor_name()?;
        let now = now_utc();
        {
            let tx = self.db.conn_mut().transaction()?;
            for channel in ["mercadopago", "transbank"] {
                let first = moves
                    .iter()
                    .filter(|m| m.1.channel == channel)
                    .map(|m| m.1.date.as_str())
                    .chain(
                        fees.iter()
                            .filter(|_| channel == "mercadopago")
                            .map(|f| f.1.date.as_str()),
                    )
                    .min();
                let Some(first) = first else { continue };
                let existed = db::channel_account(&tx, channel)?.is_some();
                let (account, _) = ensure_channel_account(&tx, channel, first, &user, &now)?;
                if !existed {
                    report.created.push(channel_label(channel).into());
                }
                for (pid, m) in moves.iter().filter(|m| m.1.channel == channel) {
                    db::set_payment_account(&tx, *pid, account)?;
                    log(
                        &tx,
                        &user,
                        "pago.mover",
                        "venta",
                        &m.sale_uid,
                        &format!(
                            "{} (${}) pasó de {} a {}: el pago entró por {} ({})",
                            m.payment,
                            m.amount_minor,
                            m.from_account,
                            channel_label(channel),
                            channel_label(channel),
                            m.origin
                        ),
                        None,
                    )?;
                }
            }
            tx.commit()?;
        }
        for (sale_id, f) in &fees {
            if let Err(e) = self.ml_record_fee(*sale_id) {
                return Err(AppError::Validation(format!(
                    "los cobros quedaron en su cuenta, pero la comisión de {} no se anotó: {e}",
                    f.sale
                )));
            }
        }
        Ok(report)
    }

    /// Anota como gasto (pagado desde la cuenta de Mercado Pago) la comisión y el envío que
    /// Mercado Libre descontó de una venta importada. Una sola vez por venta. Devuelve el monto.
    pub(crate) fn ml_record_fee(&mut self, sale_id: i64) -> AppResult<i64> {
        let conn = self.db.conn();
        let (orders, fee, ship, done): (String, i64, i64, bool) = conn.query_row(
            "SELECT coalesce(group_concat(order_id, ', '), ''), coalesce(sum(sale_fee_minor), 0),
                    coalesce(sum(shipping_cost_minor), 0), max(fee_expense_id) IS NOT NULL
               FROM ml_orders WHERE sale_id = ?1 AND status = 'importada'",
            [sale_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?;
        if done || fee + ship <= 0 || orders.is_empty() {
            return Ok(0);
        }
        let s = nucleo_db::sales::sale_by_id(conn, sale_id)?
            .ok_or_else(|| AppError::NotFound("la venta".into()))?;
        let category_id = sales_fee_category(conn, false)?;
        let user = self.actor_name()?;
        let account_uid = {
            let now = now_utc();
            let tx = self.db.conn_mut().transaction()?;
            let (_, uid) = ensure_channel_account(&tx, "mercadopago", &s.issue_date, &user, &now)?;
            tx.commit()?;
            uid
        };
        let mut parts = Vec::new();
        if fee > 0 {
            parts.push(format!("comisión ${fee}"));
        }
        if ship > 0 {
            parts.push(format!("envío ${ship}"));
        }
        let g = self.register_expense(&ExpenseInput {
            category_id,
            supplier_uid: None,
            date: s.issue_date.clone(),
            description: format!(
                "Mercado Libre {} (pedido {orders}): {}",
                s.number,
                parts.join(" + ")
            ),
            total_minor: fee + ship,
            tax_included: true,
            due_date: None,
            paid_method: Some("Transferencia".into()),
            paid_account_uid: Some(account_uid),
            notes: Some("Descontado por Mercado Libre del pago de la venta (D-BANCO-06)".into()),
            recurring_id: None,
            quantity_milli: None,
            unit_minor: None,
        })?;
        let conn = self.db.conn();
        let expense_id: i64 = conn.query_row(
            "SELECT id FROM expenses WHERE uid = ?1",
            [&g.summary.uid],
            |r| r.get(0),
        )?;
        conn.execute(
            "UPDATE ml_orders SET fee_expense_id = ?2 WHERE sale_id = ?1",
            params![sale_id, expense_id],
        )?;
        Ok(fee + ship)
    }

    /// Ajusta el saldo de una cuenta al que muestra el banco o el portal. «comision»: la
    /// diferencia es lo que cobró el canal o el banco y queda como gasto pagado desde la cuenta;
    /// solo puede bajar el saldo. «correccion»: no es venta ni gasto (por ejemplo, cobros anotados
    /// en la caja que se depositaron en el banco antes de su saldo inicial); necesita el motivo.
    pub fn adjust_account_balance(
        &mut self,
        input: &BalanceAdjustInput,
    ) -> AppResult<BalanceAdjusted> {
        self.require("dinero.registrar")?;
        let a = db::account_by_uid(self.db.conn(), &input.account_uid)?
            .ok_or_else(|| AppError::NotFound("la cuenta".into()))?;
        if a.archived {
            return Err(AppError::Validation(format!(
                "la cuenta {} está archivada",
                a.name
            )));
        }
        let date = match input
            .date
            .as_deref()
            .map(str::trim)
            .filter(|d| !d.is_empty())
        {
            Some(d) => parse_date("la fecha del saldo", d)?,
            None => crate::sales_ops::local_today(self.db.conn())?,
        };
        if input.real_balance_minor.abs() > crate::sales_ops::MAX_PRICE_MINOR {
            return Err(AppError::Validation("el saldo no es válido".into()));
        }
        let reason = opt_text(&input.reason, 300, "el motivo")?;
        let before = db::balance_at(self.db.conn(), a.id, &date)?;
        let diff = input.real_balance_minor - before;
        if diff == 0 {
            return Err(AppError::Validation(format!(
                "el saldo de {} al {date} ya es ${before}: no hay nada que ajustar",
                a.name
            )));
        }
        let user = self.actor_name()?;
        let mut expense = None;
        match input.kind.as_str() {
            "comision" => {
                if diff > 0 {
                    return Err(AppError::Validation(format!(
                        "NÚCLEO tiene ${diff} menos que el saldo real: falta anotar algún cobro o traspaso. Eso no es comisión"
                    )));
                }
                let category_id = sales_fee_category(self.db.conn(), a.channel.is_none())?;
                let what = match a.channel.as_deref() {
                    Some(c) => format!("Comisiones de {}", channel_label(c)),
                    None => format!("Comisiones de {}", a.name),
                };
                let g = self.register_expense(&ExpenseInput {
                    category_id,
                    supplier_uid: None,
                    date: date.clone(),
                    description: format!(
                        "{what} hasta el {date}{}",
                        reason.as_ref().map(|r| format!(" · {r}")).unwrap_or_default()
                    ),
                    total_minor: -diff,
                    tax_included: true,
                    due_date: None,
                    paid_method: Some("Transferencia".into()),
                    paid_account_uid: Some(a.uid.clone()),
                    notes: Some(format!(
                        "Ajuste del saldo de {} al que muestra el portal: ${} (NÚCLEO tenía ${before})",
                        a.name, input.real_balance_minor
                    )),
                    recurring_id: None,
                    quantity_milli: None,
                    unit_minor: None,
                })?;
                expense = Some(g.summary.number);
            }
            "correccion" => {
                let Some(reason) = reason.as_deref().filter(|r| r.chars().count() >= 5) else {
                    return Err(AppError::Validation(
                        "escribe por qué se corrige el saldo (queda en la cuenta y en la auditoría)"
                            .into(),
                    ));
                };
                let now = now_utc();
                let by = self.user_id();
                let uid = uuid::Uuid::now_v7().to_string();
                let tx = self.db.conn_mut().transaction()?;
                db::insert_adjustment(&tx, &uid, a.id, &date, diff, reason, by, &now)?;
                log(
                    &tx,
                    &user,
                    "cuenta.ajustar",
                    "cuenta",
                    &a.uid,
                    &format!(
                        "Saldo de {} al {date} corregido de ${before} a ${}: {reason}",
                        a.name, input.real_balance_minor
                    ),
                    Some(reason),
                )?;
                tx.commit()?;
            }
            _ => {
                return Err(AppError::Validation(
                    "elige si la diferencia es comisión o corrección".into(),
                ));
            }
        }
        Ok(BalanceAdjusted {
            account: a.name,
            date,
            before_minor: before,
            real_minor: input.real_balance_minor,
            difference_minor: diff,
            kind: input.kind.clone(),
            expense,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn canales() {
        assert_eq!(channel_code("Mercado Pago"), Some("mercadopago"));
        assert_eq!(channel_code("webpay"), Some("transbank"));
        assert_eq!(channel_code("BCI"), None);
        assert_eq!(
            channel_of_method(Some("Mercado Pago (tarjetas, efectivo y más)")),
            Some("mercadopago")
        );
        assert_eq!(channel_of_method(Some("Webpay Plus")), Some("transbank"));
        assert_eq!(channel_of_method(Some("Transferencia bancaria")), None);
        assert_eq!(channel_of_method(None), None);
    }
}
