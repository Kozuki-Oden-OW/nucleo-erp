//! El dinero de un cliente que quedó sin venta (D-SALDO-01).
//!
//! Al anular una venta que tenía cobros hay que decir qué pasa con ese dinero. NÚCLEO no lo supone:
//! - **anular**: ese dinero nunca llegó (el cobro se anotó por error o al contado sin pago);
//! - **devolver**: llegó y hay que devolverlo;
//! - **a_favor**: llegó y queda a favor del cliente;
//! - **otra_venta**: llegó y paga otra venta (la que reemplaza a la anulada, por ejemplo).
//!
//! En los tres últimos el cobro sigue vigente, porque el dinero está en la cuenta: solo deja de
//! pagar la venta anulada. Aquí queda el saldo, de qué venta viene y en qué se usó. Un cobro tiene
//! un solo saldo. Nada se borra: cada uso, devolución o vuelta atrás es una línea.

use crate::sales_ops::{
    SaleDetail, auto_close, local_today, log, method_code, method_label, parse_date, payment_str,
};
use crate::{AppError, AppResult, CompanySession};
use nucleo_db::sales::{self as db, SaleRow};
use nucleo_db::{core as dbcore, finance, now_utc};
use nucleo_domain::sales_state;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

/// Prefijo del motivo con que queda un cobro anulado junto con su venta.
pub(crate) const VOIDED_WITH_SALE: &str = "Venta anulada:";

/// Qué pasa con el dinero cobrado de una venta que se anula.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct VoidMoney {
    /// "anular", "devolver", "a_favor" u "otra_venta".
    pub fate: String,
    /// Para «otra_venta»: la venta que paga.
    pub to_sale_uid: Option<String>,
}

impl VoidMoney {
    /// El cobro no correspondía: se anula con la venta.
    pub fn void() -> Self {
        Self {
            fate: "anular".into(),
            to_sale_uid: None,
        }
    }
}

/// En qué se usó un saldo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CreditMove {
    pub date: String,
    /// "aplicado", "devuelto" o "repuesto".
    pub kind: String,
    pub amount_minor: i64,
    pub sale_uid: Option<String>,
    pub sale_number: Option<String>,
    /// Egreso con que se devolvió.
    pub refund_number: Option<String>,
    pub note: Option<String>,
}

/// Saldo de un cliente: dinero que pagó y que hoy no paga ninguna venta.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CustomerBalance {
    pub uid: String,
    pub payment_number: String,
    pub payment_date: String,
    pub method: String,
    pub account: String,
    pub account_uid: String,
    /// La venta de donde viene (la anulada o rebajada).
    pub sale_uid: String,
    pub sale_number: String,
    pub customer_uid: Option<String>,
    pub customer_name: String,
    pub amount_minor: i64,
    pub used_minor: i64,
    pub left_minor: i64,
    /// "devolver" o "a_favor".
    pub intent: String,
    pub reason: Option<String>,
    pub created_at: String,
    pub moves: Vec<CreditMove>,
}

/// Un cobro que la venta tuvo y que ya no la paga, con lo que pasó con él.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FormerPayment {
    pub number: String,
    pub date: String,
    pub amount_minor: i64,
    pub method: String,
    pub account: String,
    /// "anulado", "por_devolver", "a_favor" o "usado" (devuelto o aplicado por completo).
    pub state: String,
    /// Lo mismo, en palabras.
    pub text: String,
    /// Lo que todavía se puede decidir de él: el saldo que queda o, si se anuló, el cobro completo.
    pub open_minor: i64,
}

/// Devolución de un saldo al cliente.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct RefundInput {
    /// Vacío: todo lo que queda.
    pub amount_minor: Option<i64>,
    pub date: String,
    pub method: String,
    pub account_uid: Option<String>,
    pub reference: Option<String>,
}

fn pesos(n: i64) -> String {
    crate::insight_ops::money(n)
}

/// Un cobro vigente de una venta.
struct Live {
    id: i64,
    number: String,
    /// Lo que paga de esta venta.
    here_minor: i64,
    /// Lo que paga de otras ventas.
    elsewhere_minor: i64,
    reconciled: bool,
    /// Ya tuvo un saldo (vino de otra venta).
    has_credit: bool,
}

/// Cobros vigentes que pagan la venta, el más nuevo primero.
fn live_payments(conn: &Connection, sale_id: i64) -> AppResult<Vec<Live>> {
    let mut st = conn.prepare(
        "SELECT p.id, p.number,
                (SELECT coalesce(sum(a.amount_minor), 0) FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id
                  WHERE a.payment_id = p.id AND r.sale_id = ?1),
                (SELECT coalesce(sum(a.amount_minor), 0) FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id
                  WHERE a.payment_id = p.id AND r.sale_id <> ?1),
                EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.payment_id = p.id),
                EXISTS (SELECT 1 FROM customer_credits c WHERE c.payment_id = p.id AND c.voided_at IS NULL)
           FROM payments p
          WHERE p.status = 'vigente' AND p.direction = 'entrada'
            AND p.id IN (SELECT a.payment_id FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id WHERE r.sale_id = ?1)
          ORDER BY p.payment_date DESC, p.id DESC",
    )?;
    Ok(st
        .query_map([sale_id], |r| {
            Ok(Live {
                id: r.get(0)?,
                number: r.get(1)?,
                here_minor: r.get(2)?,
                elsewhere_minor: r.get(3)?,
                reconciled: r.get(4)?,
                has_credit: r.get(5)?,
            })
        })?
        .collect::<Result<_, _>>()?)
}

/// Lo que se registra en cada operación: quién y cuándo.
pub(crate) struct By<'a> {
    pub user_id: Option<i64>,
    pub user: &'a str,
    pub today: &'a str,
    pub now: &'a str,
}

#[allow(clippy::too_many_arguments)]
fn add_move(
    conn: &Connection,
    credit_id: i64,
    kind: &str,
    amount: i64,
    sale_id: Option<i64>,
    refund: Option<i64>,
    date: &str,
    note: Option<&str>,
    by: &By<'_>,
) -> AppResult<()> {
    conn.execute(
        "INSERT INTO customer_credit_moves (credit_id, kind, amount_minor, sale_id, refund_payment_id, move_date, note, created_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![credit_id, kind, amount, sale_id, refund, date, note, by.user_id, by.now],
    )?;
    Ok(())
}

/// Suelta `amount` de lo que un cobro paga de una venta y lo deja en su saldo. El cobro sigue
/// vigente y en su cuenta. Devuelve el saldo.
fn release(
    conn: &Connection,
    payment_id: i64,
    sale: &SaleRow,
    amount: i64,
    intent: &str,
    reason: &str,
    by: &By<'_>,
) -> AppResult<i64> {
    let allocs: Vec<(i64, i64, i64)> = {
        let mut st = conn.prepare(
            "SELECT a.id, a.receivable_id, a.amount_minor FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id
              WHERE a.payment_id = ?1 AND r.sale_id = ?2 ORDER BY a.id DESC",
        )?;
        st.query_map([payment_id, sale.id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })?
        .collect::<Result<_, _>>()?
    };
    let mut left = amount;
    for (alloc, rec, a) in allocs {
        if left <= 0 {
            break;
        }
        let take = a.min(left);
        // Una aplicación no se edita: se quita y, si queda una parte, se vuelve a poner.
        conn.execute("DELETE FROM payment_allocations WHERE id = ?1", [alloc])?;
        conn.execute(
            "UPDATE receivables SET paid_minor = max(paid_minor - ?2, 0),
                status = CASE WHEN status = 'anulada' THEN status ELSE 'abierta' END WHERE id = ?1",
            (rec, a),
        )?;
        if a > take {
            conn.execute(
                "INSERT INTO payment_allocations (payment_id, receivable_id, amount_minor, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![payment_id, rec, a - take, by.now],
            )?;
        }
        left -= take;
    }
    let freed = amount - left;
    if freed <= 0 {
        return Err(AppError::Validation(
            "ese cobro no paga nada de la venta".into(),
        ));
    }
    let existing: Option<(i64, bool)> = conn
        .query_row(
            "SELECT id, voided_at IS NOT NULL FROM customer_credits WHERE payment_id = ?1",
            [payment_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let Some((id, voided)) = existing else {
        conn.execute(
            "INSERT INTO customer_credits (uid, payment_id, sale_id, customer_id, amount_minor, intent, reason, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                uuid::Uuid::now_v7().to_string(),
                payment_id,
                sale.id,
                sale.customer_id,
                freed,
                intent,
                reason,
                by.user_id,
                by.now
            ],
        )?;
        return Ok(conn.last_insert_rowid());
    };
    if voided {
        conn.execute(
            "UPDATE customer_credits SET voided_at = NULL, amount_minor = used_minor + ?2, intent = ?3, reason = ?4, updated_at = ?5 WHERE id = ?1",
            params![id, freed, intent, reason, by.now],
        )?;
        return Ok(id);
    }
    // Lo que esta venta había recibido del saldo vuelve a él; el resto lo agranda.
    let applied: i64 = conn.query_row(
        "SELECT coalesce(sum(CASE kind WHEN 'aplicado' THEN amount_minor WHEN 'repuesto' THEN -amount_minor ELSE 0 END), 0)
           FROM customer_credit_moves WHERE credit_id = ?1 AND sale_id = ?2",
        [id, sale.id],
        |r| r.get(0),
    )?;
    let back = applied.clamp(0, freed);
    if back > 0 {
        conn.execute(
            "UPDATE customer_credits SET used_minor = used_minor - ?2 WHERE id = ?1",
            (id, back),
        )?;
        add_move(
            conn,
            id,
            "repuesto",
            back,
            Some(sale.id),
            None,
            by.today,
            Some(reason),
            by,
        )?;
    }
    conn.execute(
        "UPDATE customer_credits SET amount_minor = amount_minor + ?2, intent = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, freed - back, intent, by.now],
    )?;
    Ok(id)
}

/// La venta que recibe un saldo: confirmada, con deuda y que se cobra (no una guía).
fn payable_sale(conn: &Connection, dest: &SaleRow) -> AppResult<i64> {
    if crate::guide_ops::is_guide_sale(conn, dest.id)? {
        return Err(AppError::Validation(format!(
            "{} es una guía de despacho: se cobra con su factura",
            dest.number
        )));
    }
    let due = dest.totals.total_minor - dest.paid_minor;
    if dest.commercial_state != "efectuada" || due <= 0 {
        return Err(AppError::Validation(format!(
            "{} no tiene deuda que pagar: el saldo se aplica a una venta confirmada y por cobrar",
            dest.number
        )));
    }
    Ok(due)
}

/// Aplica hasta `amount` de un saldo a una venta. Devuelve lo aplicado.
fn apply_to_sale(
    conn: &Connection,
    credit_id: i64,
    dest_id: i64,
    amount: i64,
    note: &str,
    by: &By<'_>,
) -> AppResult<i64> {
    let dest =
        db::sale_by_id(conn, dest_id)?.ok_or_else(|| AppError::NotFound("esa venta".into()))?;
    let due = payable_sale(conn, &dest)?;
    let (payment_id, number, left, from): (i64, String, i64, String) = conn.query_row(
        "SELECT c.payment_id, p.number, c.amount_minor - c.used_minor, s.number FROM customer_credits c
           JOIN payments p ON p.id = c.payment_id JOIN sales s ON s.id = c.sale_id
          WHERE c.id = ?1",
        [credit_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let take = amount.min(left).min(due);
    if take <= 0 {
        return Err(AppError::Validation("ese saldo ya se usó completo".into()));
    }
    let open: Vec<(i64, i64)> = {
        let mut st = conn.prepare(
            "SELECT id, amount_minor - paid_minor FROM receivables
              WHERE sale_id = ?1 AND status = 'abierta' AND amount_minor > paid_minor ORDER BY due_date, id",
        )?;
        st.query_map([dest.id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?
    };
    let mut rest = take;
    for (rec, owed) in open {
        let part = owed.min(rest);
        if part <= 0 {
            break;
        }
        conn.execute(
            "INSERT INTO payment_allocations (payment_id, receivable_id, amount_minor, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![payment_id, rec, part, by.now],
        )?;
        rest -= part;
    }
    let take = take - rest;
    if take <= 0 {
        return Err(AppError::Validation(format!(
            "{} no tiene saldo por cobrar",
            dest.number
        )));
    }
    conn.execute(
        "UPDATE customer_credits SET used_minor = used_minor + ?2, updated_at = ?3 WHERE id = ?1",
        params![credit_id, take, by.now],
    )?;
    add_move(
        conn,
        credit_id,
        "aplicado",
        take,
        Some(dest.id),
        None,
        by.today,
        Some(note),
        by,
    )?;
    let paid = dest.paid_minor + take;
    db::set_payment(
        conn,
        dest.id,
        paid,
        payment_str(sales_state::payment_state(dest.totals.total_minor, paid)),
        by.now,
    )?;
    db::insert_link(
        conn,
        ("PAG", payment_id),
        (dest.doc_type.as_str(), dest.id),
        "paga",
        by.now,
    )?;
    log(
        conn,
        by.user,
        "pago.reasignar",
        "venta",
        &dest.uid,
        &format!(
            "{} de {number} (cobro de {from}) pagan esta venta",
            pesos(take)
        ),
        None,
    )?;
    auto_close(conn, by.user, dest.id, &dest.uid, by.now)?;
    Ok(take)
}

/// «$251.999 (PAG-000087)»: lo cobrado y vigente de una venta, o `None` si no tiene cobros.
pub(crate) fn paid_with(conn: &Connection, sale_id: i64) -> AppResult<Option<String>> {
    let live = live_payments(conn, sale_id)?;
    Ok((!live.is_empty()).then(|| {
        format!(
            "{} ({})",
            pesos(live.iter().map(|p| p.here_minor).sum()),
            live.iter()
                .map(|p| p.number.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        )
    }))
}

fn check_fate(m: &VoidMoney) -> AppResult<()> {
    match m.fate.as_str() {
        "anular" | "devolver" | "a_favor" => Ok(()),
        "otra_venta" if m.to_sale_uid.as_deref().is_some_and(|u| !u.is_empty()) => Ok(()),
        "otra_venta" => Err(AppError::Validation(
            "indica qué venta paga ese dinero".into(),
        )),
        _ => Err(AppError::Validation(
            "el dinero cobrado se puede: anular (nunca llegó), devolver, dejar a favor del cliente o pasar a otra venta".into(),
        )),
    }
}

/// Lo que pasa con los cobros de una venta que se está anulando, dentro de su transacción.
pub(crate) fn settle_payments_of(
    conn: &Connection,
    s: &SaleRow,
    money: &VoidMoney,
    reason: &str,
    by: &By<'_>,
) -> AppResult<Vec<String>> {
    let live = live_payments(conn, s.id)?;
    if live.is_empty() {
        return Ok(Vec::new());
    }
    check_fate(money)?;
    let names = live
        .iter()
        .map(|p| p.number.as_str())
        .collect::<Vec<_>>()
        .join(", ");
    let total: i64 = live.iter().map(|p| p.here_minor).sum();
    if money.fate == "anular" {
        if let Some(p) = live.iter().find(|p| p.reconciled) {
            return Err(AppError::Validation(format!(
                "{} está conciliado con un movimiento del banco: ese dinero llegó. Elige si se devuelve, queda a favor del cliente o paga otra venta",
                p.number
            )));
        }
        if let Some(p) = live.iter().find(|p| p.has_credit || p.elsewhere_minor > 0) {
            return Err(AppError::Validation(format!(
                "{} también es de otra venta: elige si se devuelve, queda a favor del cliente o paga otra venta",
                p.number
            )));
        }
        for p in &live {
            conn.execute(
                "UPDATE payments SET status = 'anulado', void_reason = ?2 WHERE id = ?1",
                params![p.id, format!("{VOIDED_WITH_SALE} {reason}")],
            )?;
        }
        return Ok(vec![format!(
            "Cobros anulados ({names}, {}): ese dinero no se recibió",
            pesos(total)
        )]);
    }
    let dest = destination(conn, s, money)?;
    let intent = if money.fate == "devolver" {
        "devolver"
    } else {
        "a_favor"
    };
    let mut credits = Vec::new();
    for p in &live {
        credits.push(release(
            conn,
            p.id,
            s,
            p.here_minor,
            intent,
            &format!("{VOIDED_WITH_SALE} {reason}"),
            by,
        )?);
    }
    spend(conn, s, dest, &credits, total, intent, &names, by)
}

/// La venta de destino de «otra_venta», ya revisada.
fn destination(conn: &Connection, s: &SaleRow, money: &VoidMoney) -> AppResult<Option<SaleRow>> {
    if money.fate != "otra_venta" {
        return Ok(None);
    }
    let uid = money.to_sale_uid.as_deref().unwrap_or("");
    let d = db::sale_by_uid(conn, uid)?
        .ok_or_else(|| AppError::NotFound("la venta que paga ese dinero".into()))?;
    if d.id == s.id {
        return Err(AppError::Validation(
            "elige una venta distinta de la que se anula".into(),
        ));
    }
    payable_sale(conn, &d)?;
    Ok(Some(d))
}

/// Cuenta lo decidido y, con destino, aplica los saldos a esa venta hasta pagarla.
#[allow(clippy::too_many_arguments)]
fn spend(
    conn: &Connection,
    s: &SaleRow,
    dest: Option<SaleRow>,
    credits: &[i64],
    total: i64,
    intent: &str,
    names: &str,
    by: &By<'_>,
) -> AppResult<Vec<String>> {
    let Some(d) = dest else {
        return Ok(vec![if intent == "devolver" {
            format!("{} por devolver al cliente ({names})", pesos(total))
        } else {
            format!("{} quedan a favor del cliente ({names})", pesos(total))
        }]);
    };
    let mut used = 0;
    let mut due = d.totals.total_minor - d.paid_minor;
    for c in credits {
        if due <= 0 {
            break;
        }
        let left: i64 = conn.query_row(
            "SELECT amount_minor - used_minor FROM customer_credits WHERE id = ?1",
            [c],
            |r| r.get(0),
        )?;
        if left <= 0 {
            continue;
        }
        let n = apply_to_sale(conn, *c, d.id, left, &format!("Venía de {}", s.number), by)?;
        used += n;
        due -= n;
    }
    let mut out = vec![format!(
        "{} pasaron a pagar {} ({names})",
        pesos(used),
        d.number
    )];
    if used < total {
        out.push(format!(
            "{} quedan a favor del cliente",
            pesos(total - used)
        ));
    }
    if s.customer_id.is_some() && d.customer_id.is_some() && s.customer_id != d.customer_id {
        out.push(format!(
            "Ojo: {} es de otro cliente ({})",
            d.number, d.customer_name
        ));
    }
    Ok(out)
}

/// Deja `amount` de lo cobrado de una venta como saldo del cliente (una nota de crédito la rebajó
/// estando pagada). Devuelve cuánto se pudo: una venta histórica puede no tener su cobro anotado.
pub(crate) fn release_from_sale(
    conn: &Connection,
    s: &SaleRow,
    amount: i64,
    intent: &str,
    reason: &str,
    by: &By<'_>,
) -> AppResult<i64> {
    let mut left = amount;
    for p in live_payments(conn, s.id)? {
        if left <= 0 {
            break;
        }
        let take = p.here_minor.min(left);
        release(conn, p.id, s, take, intent, reason, by)?;
        left -= take;
    }
    Ok(amount - left)
}

/// Un cobro de la venta viene de un saldo (de otra venta): no se anula con ella.
pub(crate) fn payment_from_credit(conn: &Connection, sale_id: i64) -> AppResult<Option<String>> {
    Ok(live_payments(conn, sale_id)?
        .into_iter()
        .find(|p| p.has_credit || p.elsewhere_minor > 0)
        .map(|p| p.number))
}

/// Anula el cobro de una venta que vino de un saldo: el dinero vuelve al saldo del cliente.
/// `None` si el cobro no viene de un saldo.
pub(crate) fn unapply(
    conn: &Connection,
    payment_id: i64,
    s: &SaleRow,
    reason: &str,
    by: &By<'_>,
) -> AppResult<Option<i64>> {
    let intent: Option<String> = conn
        .query_row(
            "SELECT intent FROM customer_credits WHERE payment_id = ?1 AND voided_at IS NULL",
            [payment_id],
            |r| r.get(0),
        )
        .optional()?;
    let Some(intent) = intent else {
        return Ok(None);
    };
    let here = live_payments(conn, s.id)?
        .into_iter()
        .find(|p| p.id == payment_id)
        .map(|p| p.here_minor)
        .unwrap_or(0);
    if here <= 0 {
        return Ok(None);
    }
    release(conn, payment_id, s, here, &intent, reason, by)?;
    Ok(Some(here))
}

/// Deshace la devolución de un saldo: el egreso queda anulado y el dinero vuelve al saldo.
/// `None` si ese egreso no es una devolución.
pub(crate) fn undo_refund(
    conn: &Connection,
    refund_id: i64,
    reason: &str,
    by: &By<'_>,
) -> AppResult<Option<(i64, i64)>> {
    let row: Option<(i64, i64, i64)> = conn
        .query_row(
            "SELECT m.credit_id, m.amount_minor, c.sale_id FROM customer_credit_moves m JOIN customer_credits c ON c.id = m.credit_id
              WHERE m.refund_payment_id = ?1",
            [refund_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((credit, amount, sale_id)) = row else {
        return Ok(None);
    };
    conn.execute(
        "UPDATE payments SET status = 'anulado', void_reason = ?2 WHERE id = ?1 AND status = 'vigente'",
        params![refund_id, reason],
    )?;
    conn.execute(
        "UPDATE customer_credits SET used_minor = used_minor - ?2, updated_at = ?3 WHERE id = ?1",
        params![credit, amount, by.now],
    )?;
    add_move(
        conn,
        credit,
        "repuesto",
        amount,
        Some(sale_id),
        None,
        by.today,
        Some(reason),
        by,
    )?;
    Ok(Some((sale_id, amount)))
}

/// Los cobros que la venta tuvo y que ya no la pagan.
pub(crate) fn former_payments(conn: &Connection, sale_id: i64) -> AppResult<Vec<FormerPayment>> {
    let mut out: Vec<FormerPayment> = db::sale_payments(conn, sale_id)?
        .into_iter()
        .filter(|p| p.status != "vigente")
        .map(|p| {
            let why: Option<String> = conn
                .query_row(
                    "SELECT void_reason FROM payments WHERE id = ?1",
                    [p.id],
                    |r| r.get(0),
                )
                .unwrap_or_default();
            FormerPayment {
                number: p.number,
                date: p.date,
                amount_minor: p.amount_minor,
                method: method_label(&p.method).into(),
                account: p.account,
                open_minor: p.amount_minor,
                state: "anulado".into(),
                text: format!("anulado: {}", why.unwrap_or_default().trim()),
            }
        })
        .collect();
    for c in credit_rows(
        conn,
        "c.sale_id = ?1 AND c.voided_at IS NOT NULL",
        [sale_id],
    )? {
        out.push(FormerPayment {
            number: c.payment_number,
            date: c.payment_date,
            amount_minor: c.amount_minor,
            method: c.method,
            account: c.account,
            state: "anulado".into(),
            text: "anulado: ese dinero no se recibió".into(),
            open_minor: c.left_minor,
        });
    }
    for c in credit_rows(conn, "c.sale_id = ?1 AND c.voided_at IS NULL", [sale_id])? {
        let mut parts = Vec::new();
        if c.left_minor > 0 {
            parts.push(if c.intent == "devolver" {
                format!("quedan {} por devolver al cliente", pesos(c.left_minor))
            } else {
                format!("quedan {} a favor del cliente", pesos(c.left_minor))
            });
        }
        for m in &c.moves {
            match m.kind.as_str() {
                "aplicado" => parts.push(format!(
                    "{} pagaron {}",
                    pesos(m.amount_minor),
                    m.sale_number.clone().unwrap_or_default()
                )),
                "devuelto" => parts.push(format!(
                    "{} devueltos el {} ({})",
                    pesos(m.amount_minor),
                    crate::digest_ops::dmy(&m.date),
                    m.refund_number.clone().unwrap_or_default()
                )),
                _ => parts.push(format!("{} volvieron al saldo", pesos(m.amount_minor))),
            }
        }
        out.push(FormerPayment {
            number: c.payment_number,
            date: c.payment_date,
            amount_minor: c.amount_minor,
            method: c.method,
            account: c.account,
            state: if c.left_minor == 0 {
                "usado"
            } else if c.intent == "devolver" {
                "por_devolver"
            } else {
                "a_favor"
            }
            .into(),
            text: parts.join("; "),
            open_minor: c.left_minor,
        });
    }
    Ok(out)
}

/// Número de la venta de donde viene un cobro que se pasó a otra, si es el caso.
pub(crate) fn came_from(
    conn: &Connection,
    payment: i64,
    sale_id: i64,
) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT s.number FROM customer_credits c JOIN sales s ON s.id = c.sale_id
              WHERE c.payment_id = ?1 AND c.voided_at IS NULL AND c.sale_id <> ?2",
            [payment, sale_id],
            |r| r.get(0),
        )
        .optional()?)
}

fn credit_rows(
    conn: &Connection,
    filter: &str,
    p: impl rusqlite::Params,
) -> AppResult<Vec<CustomerBalance>> {
    let mut st = conn.prepare(&format!(
        "SELECT c.id, c.uid, p.number, p.payment_date, p.method, a.name, a.uid, s.uid, s.number, k.uid,
                coalesce(k.name, 'Cliente ocasional'), c.amount_minor, c.used_minor, c.intent, c.reason, c.created_at
           FROM customer_credits c JOIN payments p ON p.id = c.payment_id
           JOIN money_accounts a ON a.id = p.money_account_id
           JOIN sales s ON s.id = c.sale_id LEFT JOIN customers k ON k.id = c.customer_id
          WHERE {filter} ORDER BY c.id DESC LIMIT 500"
    ))?;
    let rows: Vec<(i64, CustomerBalance)> = st
        .query_map(p, |r| {
            let method: String = r.get(4)?;
            let (amount, used): (i64, i64) = (r.get(11)?, r.get(12)?);
            Ok((
                r.get(0)?,
                CustomerBalance {
                    uid: r.get(1)?,
                    payment_number: r.get(2)?,
                    payment_date: r.get(3)?,
                    method: method_label(&method).into(),
                    account: r.get(5)?,
                    account_uid: r.get(6)?,
                    sale_uid: r.get(7)?,
                    sale_number: r.get(8)?,
                    customer_uid: r.get(9)?,
                    customer_name: r.get(10)?,
                    amount_minor: amount,
                    used_minor: used,
                    left_minor: amount - used,
                    intent: r.get(13)?,
                    reason: r.get(14)?,
                    created_at: r.get(15)?,
                    moves: Vec::new(),
                },
            ))
        })?
        .collect::<Result<_, _>>()?;
    let mut mv = conn.prepare(
        "SELECT m.move_date, m.kind, m.amount_minor, s.uid, s.number, p.number, m.note
           FROM customer_credit_moves m LEFT JOIN sales s ON s.id = m.sale_id LEFT JOIN payments p ON p.id = m.refund_payment_id
          WHERE m.credit_id = ?1 ORDER BY m.id",
    )?;
    let mut out = Vec::with_capacity(rows.len());
    for (id, mut c) in rows {
        c.moves = mv
            .query_map([id], |r| {
                Ok(CreditMove {
                    date: r.get(0)?,
                    kind: r.get(1)?,
                    amount_minor: r.get(2)?,
                    sale_uid: r.get(3)?,
                    sale_number: r.get(4)?,
                    refund_number: r.get(5)?,
                    note: r.get(6)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        out.push(c);
    }
    Ok(out)
}

/// Total por devolver y a favor de los clientes, y cuántos clientes hay en cada caso.
pub(crate) fn open_totals(conn: &Connection) -> AppResult<((i64, i64), (i64, i64))> {
    let one = |intent: &str| -> AppResult<(i64, i64)> {
        Ok(conn.query_row(
            "SELECT coalesce(sum(amount_minor - used_minor), 0), count(DISTINCT coalesce(customer_id, -id)) FROM customer_credits
              WHERE voided_at IS NULL AND used_minor < amount_minor AND intent = ?1",
            [intent],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?)
    };
    Ok((one("devolver")?, one("a_favor")?))
}

/// Otra venta vigente y pagada del mismo pedido de la tienda o de Mercado Libre: un pedido se paga una
/// vez. (Una orden de compra no sirve: puede tener varias ventas.)
fn paid_again(conn: &Connection, sale_id: i64) -> AppResult<Option<String>> {
    Ok(conn
        .query_row(
            "SELECT o.number FROM sales o, sales v
              WHERE v.id = ?1 AND o.id <> v.id AND o.commercial_state IN ('efectuada', 'cerrada')
                AND o.payment_state = 'pagada'
                AND EXISTS (SELECT 1 FROM json_each(o.terms_json, '$.references') a
                              JOIN json_each(v.terms_json, '$.references') b
                                ON json_extract(a.value, '$.kind') = json_extract(b.value, '$.kind')
                               AND trim(json_extract(a.value, '$.folio')) = trim(json_extract(b.value, '$.folio'))
                             WHERE json_extract(a.value, '$.kind') IN ('WEB', 'ML'))
              ORDER BY o.id DESC LIMIT 1",
            [sale_id],
            |r| r.get(0),
        )
        .optional()?)
}

impl CompanySession {
    /// Saldos de clientes: dinero por devolver o a favor. `all`: también los ya usados.
    pub fn customer_balances(
        &self,
        customer_uid: Option<&str>,
        all: bool,
    ) -> AppResult<Vec<CustomerBalance>> {
        self.require("ventas.ver")?;
        let open = if all {
            "1 = 1"
        } else {
            "c.used_minor < c.amount_minor"
        };
        let conn = self.db.conn();
        match customer_uid {
            Some(u) => credit_rows(
                conn,
                &format!("c.voided_at IS NULL AND {open} AND k.uid = ?1"),
                [u],
            ),
            None => credit_rows(conn, &format!("c.voided_at IS NULL AND {open}"), []),
        }
    }

    fn open_credit(&self, uid: &str) -> AppResult<(i64, i64, SaleRow)> {
        let conn = self.db.conn();
        let (id, left, sale_id): (i64, i64, i64) = conn
            .query_row(
                "SELECT id, amount_minor - used_minor, sale_id FROM customer_credits WHERE uid = ?1 AND voided_at IS NULL",
                [uid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
            .ok_or_else(|| AppError::NotFound("ese saldo".into()))?;
        if left <= 0 {
            return Err(AppError::Validation("ese saldo ya se usó completo".into()));
        }
        let s = db::sale_by_id(conn, sale_id)?
            .ok_or_else(|| AppError::NotFound("la venta de ese saldo".into()))?;
        Ok((id, left, s))
    }

    /// Decide qué pasa con el dinero de una venta que ya está anulada: un cobro que se anuló junto
    /// con ella (y sí había llegado) vuelve a quedar vigente, y un saldo cambia de destino.
    pub fn settle_void_money(
        &mut self,
        sale_uid: &str,
        money: &VoidMoney,
    ) -> AppResult<SaleDetail> {
        self.require("ventas.anular")?;
        self.require("cobros.registrar")?;
        check_fate(money)?;
        let s = self.sale_row(sale_uid)?;
        if s.commercial_state != "anulada" {
            return Err(AppError::Validation(format!(
                "{} no está anulada: el destino del dinero se decide al anularla",
                s.number
            )));
        }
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
        // Un saldo que se había anulado («nunca llegó») y ahora resulta que sí: vuelve a estar.
        let mut revived = 0;
        if money.fate != "anular" {
            revived = tx.execute(
                "UPDATE payments SET status = 'vigente', void_reason = NULL WHERE id IN (
                    SELECT payment_id FROM customer_credits WHERE sale_id = ?1 AND voided_at IS NOT NULL)",
                [s.id],
            )?;
            tx.execute(
                "UPDATE customer_credits SET voided_at = NULL, updated_at = ?2 WHERE sale_id = ?1 AND voided_at IS NOT NULL",
                params![s.id, now],
            )?;
        }
        let voided: Vec<(i64, String, i64)> = {
            let mut st = tx.prepare(
                "SELECT p.id, p.number, sum(a.amount_minor) FROM payments p JOIN payment_allocations a ON a.payment_id = p.id
                   JOIN receivables r ON r.id = a.receivable_id
                  WHERE r.sale_id = ?1 AND p.status = 'anulado' AND p.direction = 'entrada' AND p.void_reason LIKE ?2
                  GROUP BY p.id ORDER BY p.id",
            )?;
            st.query_map(params![s.id, format!("{VOIDED_WITH_SALE}%")], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })?
            .collect::<Result<_, _>>()?
        };
        // El pedido de la tienda se volvió a registrar y ya está pagado: es el mismo dinero.
        if money.fate != "anular"
            && (revived > 0 || !voided.is_empty())
            && let Some(other) = paid_again(&tx, s.id)?
        {
            return Err(AppError::Validation(format!(
                "ese dinero ya está anotado en {other}, que es el mismo pedido y está pagada: contarlo otra vez lo duplicaría"
            )));
        }
        let open: Vec<(i64, i64, String, i64, i64)> = {
            let mut st = tx.prepare(
                "SELECT c.id, c.payment_id, p.number, c.amount_minor - c.used_minor, c.used_minor FROM customer_credits c
                   JOIN payments p ON p.id = c.payment_id
                  WHERE c.sale_id = ?1 AND c.voided_at IS NULL AND c.used_minor < c.amount_minor ORDER BY c.id",
            )?;
            st.query_map([s.id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<Result<_, _>>()?
        };
        if open.is_empty() && (voided.is_empty() || money.fate == "anular") {
            return Err(AppError::Validation(format!(
                "{} no tiene dinero por decidir",
                s.number
            )));
        }
        let texts = if money.fate == "anular" {
            for (id, pid, number, _, used) in &open {
                let elsewhere: i64 = tx.query_row(
                    "SELECT count(*) FROM payment_allocations WHERE payment_id = ?1",
                    [pid],
                    |r| r.get(0),
                )?;
                let in_bank: bool = tx.query_row(
                    "SELECT EXISTS (SELECT 1 FROM bank_statement_lines WHERE payment_id = ?1)",
                    [pid],
                    |r| r.get(0),
                )?;
                if in_bank {
                    return Err(AppError::Validation(format!(
                        "{number} está conciliado con un movimiento del banco: ese dinero llegó"
                    )));
                }
                if *used > 0 || elsewhere > 0 {
                    return Err(AppError::Validation(format!(
                        "una parte de {number} ya se usó: devuélvela o déjala a favor del cliente"
                    )));
                }
                tx.execute(
                    "UPDATE payments SET status = 'anulado', void_reason = ?2 WHERE id = ?1",
                    params![pid, format!("{VOIDED_WITH_SALE} el dinero no se recibió")],
                )?;
                tx.execute(
                    "UPDATE customer_credits SET voided_at = ?2, updated_at = ?2 WHERE id = ?1",
                    params![id, now],
                )?;
            }
            vec![format!(
                "Cobros anulados ({}): ese dinero no se recibió",
                open.iter()
                    .map(|c| c.2.as_str())
                    .collect::<Vec<_>>()
                    .join(", ")
            )]
        } else {
            let dest = destination(&tx, &s, money)?;
            let intent = if money.fate == "devolver" {
                "devolver"
            } else {
                "a_favor"
            };
            let mut credits = Vec::new();
            let mut names = Vec::new();
            let mut total = 0;
            for (id, number, amount) in &voided {
                tx.execute(
                    "UPDATE payments SET status = 'vigente', void_reason = NULL WHERE id = ?1",
                    [id],
                )?;
                credits.push(release(
                    &tx,
                    *id,
                    &s,
                    *amount,
                    intent,
                    &format!(
                        "{VOIDED_WITH_SALE} {}",
                        s.void_reason.as_deref().unwrap_or("")
                    ),
                    &by,
                )?);
                names.push(number.clone());
                total += amount;
            }
            for (id, _, number, left, _) in &open {
                tx.execute(
                    "UPDATE customer_credits SET intent = ?2, updated_at = ?3 WHERE id = ?1",
                    params![id, intent, now],
                )?;
                credits.push(*id);
                names.push(number.clone());
                total += left;
            }
            spend(
                &tx,
                &s,
                dest,
                &credits,
                total,
                intent,
                &names.join(", "),
                &by,
            )?
        };
        for t in &texts {
            log(&tx, &user, "venta.dinero_anulada", "venta", &s.uid, t, None)?;
        }
        tx.commit()?;
        self.sale(sale_uid)
    }

    /// Usa un saldo para pagar otra venta (todo lo que alcance, o el monto indicado).
    pub fn apply_customer_balance(
        &mut self,
        credit_uid: &str,
        sale_uid: &str,
        amount_minor: Option<i64>,
    ) -> AppResult<SaleDetail> {
        self.require("cobros.registrar")?;
        let (id, left, from) = self.open_credit(credit_uid)?;
        let dest = self.sale_row(sale_uid)?;
        if dest.id == from.id {
            return Err(AppError::Validation(format!(
                "el saldo viene de {}: elige otra venta",
                from.number
            )));
        }
        let due = payable_sale(self.db.conn(), &dest)?;
        let amount = amount_minor.unwrap_or(left.min(due));
        if amount <= 0 || amount > left || amount > due {
            return Err(AppError::Validation(format!(
                "el monto va de $1 a {}: el saldo es de {} y {} debe {}",
                pesos(left.min(due)),
                pesos(left),
                dest.number,
                pesos(due)
            )));
        }
        self.agent_limit(crate::delegation::Cap::Collect, amount)?;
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
        let used = apply_to_sale(
            &tx,
            id,
            dest.id,
            amount,
            &format!("Venía de {}", from.number),
            &by,
        )?;
        log(
            &tx,
            &user,
            "pago.reasignar",
            "venta",
            &from.uid,
            &format!(
                "{} de su cobro pasaron a pagar {}",
                pesos(used),
                dest.number
            ),
            None,
        )?;
        tx.commit()?;
        self.sale(sale_uid)
    }

    /// Anota la devolución de un saldo al cliente: sale de la cuenta con un egreso. NÚCLEO no
    /// transfiere dinero; registra lo que la persona ya devolvió.
    pub fn refund_customer_balance(
        &mut self,
        credit_uid: &str,
        input: &RefundInput,
    ) -> AppResult<SaleDetail> {
        self.require("dinero.registrar")?;
        let (id, left, from) = self.open_credit(credit_uid)?;
        let amount = input.amount_minor.unwrap_or(left);
        if amount <= 0 || amount > left {
            return Err(AppError::Validation(format!(
                "el monto va de $1 a {}, lo que queda del saldo",
                pesos(left)
            )));
        }
        self.agent_limit(crate::delegation::Cap::Spend, amount)?;
        let date = parse_date("la fecha de la devolución", &input.date)?;
        if date > local_today(self.db.conn())? {
            return Err(AppError::Validation(
                "la fecha de la devolución no puede ser futura".into(),
            ));
        }
        let reference = crate::sales_ops::opt_text(&input.reference, 80, "la referencia")?;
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
        let code = method_code(if input.method.trim().is_empty() {
            "Transferencia"
        } else {
            &input.method
        });
        let account =
            crate::finance_ops::account_for(&tx, input.account_uid.as_deref(), code, &now)?;
        let number = dbcore::take_number(&tx, "EGR")?;
        let pid = finance::insert_customer_refund(
            &tx,
            &uuid::Uuid::now_v7().to_string(),
            &number,
            from.customer_id,
            account,
            &date,
            code,
            amount,
            reference.as_deref(),
            user_id,
            &now,
        )?;
        tx.execute(
            "UPDATE customer_credits SET used_minor = used_minor + ?2, updated_at = ?3 WHERE id = ?1",
            params![id, amount, now],
        )?;
        add_move(
            &tx,
            id,
            "devuelto",
            amount,
            None,
            Some(pid),
            &date,
            reference.as_deref(),
            &by,
        )?;
        log(
            &tx,
            &user,
            "pago.devolver",
            "venta",
            &from.uid,
            &format!(
                "{} devueltos al cliente el {} ({}, {number})",
                pesos(amount),
                crate::digest_ops::dmy(&date),
                method_label(code)
            ),
            None,
        )?;
        tx.commit()?;
        self.sale(&from.uid)
    }
}
