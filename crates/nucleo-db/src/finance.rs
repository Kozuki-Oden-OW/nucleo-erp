//! Finanzas (Fase 8): cuentas de dinero (caja, banco, billetera), su libro, traspasos, gastos,
//! categorías, recurrentes y vencimientos por cobrar y por pagar.

use crate::{DbError, DbResult};
use rusqlite::{Connection, OptionalExtension, Row};
use serde::Serialize;

/* ───────────────────────────── Cuentas de dinero ───────────────────────────── */

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AccountRow {
    #[serde(skip)]
    pub id: i64,
    pub uid: String,
    /// "caja", "banco" o "billetera".
    pub kind: String,
    pub name: String,
    pub bank_name: Option<String>,
    pub account_label: Option<String>,
    pub opening_minor: i64,
    pub opening_date: Option<String>,
    pub archived: bool,
    pub balance_minor: i64,
    /// Dinero de la empresa que tiene o paga otra persona: no es dinero disponible y su saldo es
    /// lo que falta rendir.
    pub por_rendir: bool,
    /// Canal cuyos cobros recibe: "mercadopago" o "transbank" (D-BANCO-06).
    pub channel: Option<String>,
}

const BALANCE: &str = "a.opening_minor
    + coalesce((SELECT sum(CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END)
                FROM payments p WHERE p.money_account_id = a.id AND p.status = 'vigente'), 0)
    + coalesce((SELECT sum(t.amount_minor) FROM money_transfers t WHERE t.to_account_id = a.id), 0)
    - coalesce((SELECT sum(t.amount_minor) FROM money_transfers t WHERE t.from_account_id = a.id), 0)
    + coalesce((SELECT sum(j.amount_minor) FROM money_adjustments j WHERE j.money_account_id = a.id), 0)";

fn map_account(r: &Row<'_>) -> rusqlite::Result<AccountRow> {
    Ok(AccountRow {
        id: r.get(0)?,
        uid: r.get(1)?,
        kind: r.get(2)?,
        name: r.get(3)?,
        bank_name: r.get(4)?,
        account_label: r.get(5)?,
        opening_minor: r.get(6)?,
        opening_date: r.get(7)?,
        archived: r.get::<_, i64>(8)? == 1,
        balance_minor: r.get(9)?,
        por_rendir: r.get(10)?,
        channel: r.get(11)?,
    })
}

pub fn accounts(conn: &Connection) -> DbResult<Vec<AccountRow>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT a.id, a.uid, a.kind, a.name, a.bank_name, a.account_label, a.opening_minor, a.opening_date,
            a.archived_at IS NOT NULL, {BALANCE}, a.por_rendir = 1, a.channel
         FROM money_accounts a ORDER BY a.archived_at IS NOT NULL, CASE a.kind WHEN 'caja' THEN 0 WHEN 'banco' THEN 1 ELSE 2 END, a.id"
    ))?;
    let rows = stmt.query_map([], map_account)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn account_by_uid(conn: &Connection, uid: &str) -> DbResult<Option<AccountRow>> {
    Ok(accounts(conn)?.into_iter().find(|a| a.uid == uid))
}

pub struct AccountWrite<'a> {
    pub kind: &'a str,
    pub name: &'a str,
    pub bank_name: Option<&'a str>,
    pub account_label: Option<&'a str>,
    pub opening_minor: i64,
    pub opening_date: Option<&'a str>,
    pub por_rendir: bool,
    pub channel: Option<&'a str>,
}

pub fn insert_account(
    conn: &Connection,
    uid: &str,
    w: &AccountWrite<'_>,
    now: &str,
) -> DbResult<i64> {
    conn.execute(
        "INSERT INTO money_accounts (uid, kind, name, bank_name, account_label, opening_minor, opening_date, created_at, por_rendir, channel)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        rusqlite::params![uid, w.kind, w.name.trim(), w.bank_name, w.account_label, w.opening_minor, w.opening_date, now, w.por_rendir, w.channel],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn update_account(conn: &Connection, id: i64, w: &AccountWrite<'_>) -> DbResult<()> {
    conn.execute(
        "UPDATE money_accounts SET kind = ?2, name = ?3, bank_name = ?4, account_label = ?5, opening_minor = ?6, opening_date = ?7,
            por_rendir = ?8, channel = ?9
         WHERE id = ?1",
        rusqlite::params![id, w.kind, w.name.trim(), w.bank_name, w.account_label, w.opening_minor, w.opening_date, w.por_rendir, w.channel],
    )?;
    Ok(())
}

pub fn archive_account(conn: &Connection, id: i64, now: &str) -> DbResult<()> {
    conn.execute(
        "UPDATE money_accounts SET archived_at = ?2 WHERE id = ?1",
        (id, now),
    )?;
    Ok(())
}

/// Cuenta sugerida para un medio de pago: efectivo → la caja; los demás → el primer banco (o la caja).
pub fn account_for_method(conn: &Connection, method: &str) -> DbResult<Option<i64>> {
    let kind_order = if method == "efectivo" {
        "CASE kind WHEN 'caja' THEN 0 WHEN 'billetera' THEN 1 ELSE 2 END"
    } else {
        "CASE kind WHEN 'banco' THEN 0 WHEN 'billetera' THEN 1 ELSE 2 END"
    };
    Ok(conn
        .query_row(
            &format!("SELECT id FROM money_accounts WHERE archived_at IS NULL AND por_rendir = 0 AND channel IS NULL ORDER BY {kind_order}, id LIMIT 1"),
            [],
            |r| r.get(0),
        )
        .optional()?)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LedgerRow {
    pub date: String,
    /// "cobro", "pago", "traspaso_entrada", "traspaso_salida" o "ajuste".
    pub kind: String,
    pub document: String,
    pub detail: String,
    pub amount_minor: i64,
    pub link: Option<String>,
    pub status: String,
}

/// Libro de una cuenta: cobros, pagos y traspasos (más reciente primero).
pub fn ledger(conn: &Connection, account_id: i64, limit: u32) -> DbResult<Vec<LedgerRow>> {
    let mut stmt = conn.prepare(
        "SELECT * FROM (
            SELECT p.payment_date AS d, CASE p.direction WHEN 'entrada' THEN 'cobro' ELSE 'pago' END, p.number,
                coalesce(
                    (SELECT 'Cobro ' || s.number || ' · ' || coalesce(c.name, 'Cliente ocasional') FROM payment_allocations a
                       JOIN receivables r ON r.id = a.receivable_id JOIN sales s ON s.id = r.sale_id LEFT JOIN customers c ON c.id = s.customer_id
                      WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT 'Pago ' || coalesce(c.supplier_doc_kind || ' ' || c.supplier_doc_number, c.number) || ' · ' || v.name
                       FROM payment_allocations a JOIN payables b ON b.id = a.payable_id JOIN purchases c ON b.source_type = 'COM' AND c.id = b.source_id
                       JOIN suppliers v ON v.id = c.supplier_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT 'Gasto ' || g.number || ' · ' || g.description FROM payment_allocations a JOIN payables b ON b.id = a.payable_id
                       JOIN expenses g ON b.source_type = 'GAS' AND g.id = b.source_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT 'Importación ' || i.number || ' · ' || coalesce(k.description, replace(k.kind, '_', ' ')) FROM payment_allocations a
                       JOIN payables b ON b.id = a.payable_id JOIN import_costs k ON b.source_type = 'IMP' AND k.id = b.source_id
                       JOIN imports i ON i.id = k.import_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT CASE c.intent WHEN 'devolver' THEN 'Por devolver · ' ELSE 'A favor del cliente · ' END || s.number || ' · ' || coalesce(k.name, 'Cliente ocasional')
                       FROM customer_credits c JOIN sales s ON s.id = c.sale_id LEFT JOIN customers k ON k.id = c.customer_id
                      WHERE c.payment_id = p.id AND c.voided_at IS NULL),
                    (SELECT 'Devolución ' || s.number || ' · ' || coalesce(k.name, 'Cliente ocasional')
                       FROM customer_credit_moves m JOIN customer_credits c ON c.id = m.credit_id JOIN sales s ON s.id = c.sale_id
                       LEFT JOIN customers k ON k.id = c.customer_id WHERE m.refund_payment_id = p.id LIMIT 1),
                    p.number),
                CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END,
                coalesce(
                    (SELECT '/ventas/' || s.uid FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id JOIN sales s ON s.id = r.sale_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT '/compras/doc/' || c.uid FROM payment_allocations a JOIN payables b ON b.id = a.payable_id JOIN purchases c ON b.source_type = 'COM' AND c.id = b.source_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT '/dinero/gasto/' || g.uid FROM payment_allocations a JOIN payables b ON b.id = a.payable_id JOIN expenses g ON b.source_type = 'GAS' AND g.id = b.source_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT '/comex/importacion/' || i.uid FROM payment_allocations a JOIN payables b ON b.id = a.payable_id JOIN import_costs k ON b.source_type = 'IMP' AND k.id = b.source_id JOIN imports i ON i.id = k.import_id WHERE a.payment_id = p.id LIMIT 1),
                    (SELECT '/ventas/' || s.uid FROM customer_credits c JOIN sales s ON s.id = c.sale_id WHERE c.payment_id = p.id AND c.voided_at IS NULL),
                    (SELECT '/ventas/' || s.uid FROM customer_credit_moves m JOIN customer_credits c ON c.id = m.credit_id JOIN sales s ON s.id = c.sale_id
                      WHERE m.refund_payment_id = p.id LIMIT 1)),
                p.status, p.id AS k
            FROM payments p WHERE p.money_account_id = ?1
            UNION ALL
            SELECT t.transfer_date, 'traspaso_entrada', 'Traspaso', 'Desde ' || f.name || coalesce(' · ' || t.notes, ''), t.amount_minor, NULL, 'vigente', -t.id
            FROM money_transfers t JOIN money_accounts f ON f.id = t.from_account_id WHERE t.to_account_id = ?1
            UNION ALL
            SELECT t.transfer_date, 'traspaso_salida', 'Traspaso', 'A ' || d.name || coalesce(' · ' || t.notes, ''), -t.amount_minor, NULL, 'vigente', -t.id
            FROM money_transfers t JOIN money_accounts d ON d.id = t.to_account_id WHERE t.from_account_id = ?1
            UNION ALL
            SELECT j.adjustment_date, 'ajuste', 'Ajuste', 'Corrección de saldo · ' || j.reason, j.amount_minor, NULL, 'vigente', 0
            FROM money_adjustments j WHERE j.money_account_id = ?1
         ) ORDER BY d DESC, k DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map((account_id, limit), |r| {
        Ok(LedgerRow {
            date: r.get(0)?,
            kind: r.get(1)?,
            document: r.get(2)?,
            detail: r.get(3)?,
            amount_minor: r.get(4)?,
            link: r.get(5)?,
            status: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[allow(clippy::too_many_arguments)]
pub fn insert_transfer(
    conn: &Connection,
    uid: &str,
    from: i64,
    to: i64,
    date: &str,
    amount: i64,
    notes: Option<&str>,
    by: Option<i64>,
    now: &str,
) -> DbResult<()> {
    conn.execute(
        "INSERT INTO money_transfers (uid, from_account_id, to_account_id, transfer_date, amount_minor, notes, created_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        rusqlite::params![uid, from, to, date, amount, notes, by, now],
    )?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn insert_adjustment(
    conn: &Connection,
    uid: &str,
    account_id: i64,
    date: &str,
    amount: i64,
    reason: &str,
    by: Option<i64>,
    now: &str,
) -> DbResult<()> {
    conn.execute(
        "INSERT INTO money_adjustments (uid, money_account_id, adjustment_date, amount_minor, reason, created_by, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![uid, account_id, date, amount, reason, by, now],
    )?;
    Ok(())
}

/// Une una corrección de saldo al movimiento del banco que la explica.
pub fn link_adjustment_to_line(conn: &Connection, uid: &str, line_id: i64) -> DbResult<()> {
    conn.execute(
        "UPDATE money_adjustments SET bank_line_id = ?2 WHERE uid = ?1",
        rusqlite::params![uid, line_id],
    )?;
    Ok(())
}

/// Quita la corrección por redondeo de un movimiento cuya conciliación se deshace.
pub fn drop_line_adjustment(conn: &Connection, line_id: i64) -> DbResult<()> {
    conn.execute(
        "DELETE FROM money_adjustments WHERE bank_line_id = ?1",
        [line_id],
    )?;
    Ok(())
}

/// Saldo de una cuenta con lo registrado hasta una fecha (inclusive).
pub fn balance_at(conn: &Connection, account_id: i64, date: &str) -> DbResult<i64> {
    Ok(conn.query_row(
        "SELECT a.opening_minor
            + coalesce((SELECT sum(CASE p.direction WHEN 'entrada' THEN p.amount_minor ELSE -p.amount_minor END)
                        FROM payments p WHERE p.money_account_id = a.id AND p.status = 'vigente' AND p.payment_date <= ?2), 0)
            + coalesce((SELECT sum(t.amount_minor) FROM money_transfers t WHERE t.to_account_id = a.id AND t.transfer_date <= ?2), 0)
            - coalesce((SELECT sum(t.amount_minor) FROM money_transfers t WHERE t.from_account_id = a.id AND t.transfer_date <= ?2), 0)
            + coalesce((SELECT sum(j.amount_minor) FROM money_adjustments j WHERE j.money_account_id = a.id AND j.adjustment_date <= ?2), 0)
         FROM money_accounts a WHERE a.id = ?1",
        rusqlite::params![account_id, date],
        |r| r.get(0),
    )?)
}

/// Cuenta activa que recibe los cobros de un canal ("mercadopago" o "transbank").
pub fn channel_account(conn: &Connection, channel: &str) -> DbResult<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM money_accounts WHERE channel = ?1 AND archived_at IS NULL",
            [channel],
            |r| r.get(0),
        )
        .optional()?)
}

/// Un cobro o pago, para moverlo de cuenta o anularlo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PaymentInfo {
    pub id: i64,
    pub uid: String,
    pub number: String,
    pub direction: String,
    pub account_id: i64,
    pub date: String,
    pub method: String,
    pub amount_minor: i64,
    pub status: String,
    /// Venta que paga (si es un cobro de venta).
    pub sale_id: Option<i64>,
    /// Movimiento del banco con que quedó conciliado.
    pub bank_line_id: Option<i64>,
}

/// Busca un cobro o pago por su identificador o por su número (PAG-000087, EGR-000015…).
pub fn payment_info(conn: &Connection, key: &str) -> DbResult<Option<PaymentInfo>> {
    let key = key.trim();
    Ok(conn
        .query_row(
            "SELECT p.id, p.uid, p.number, p.direction, p.money_account_id, p.payment_date, p.method, p.amount_minor, p.status,
                (SELECT r.sale_id FROM payment_allocations a JOIN receivables r ON r.id = a.receivable_id WHERE a.payment_id = p.id LIMIT 1),
                (SELECT l.id FROM bank_statement_lines l WHERE l.payment_id = p.id LIMIT 1)
             FROM payments p WHERE p.uid = ?1 OR upper(p.number) = upper(?1)
             ORDER BY p.uid = ?1 DESC LIMIT 1",
            [key],
            |r| {
                Ok(PaymentInfo {
                    id: r.get(0)?,
                    uid: r.get(1)?,
                    number: r.get(2)?,
                    direction: r.get(3)?,
                    account_id: r.get(4)?,
                    date: r.get(5)?,
                    method: r.get(6)?,
                    amount_minor: r.get(7)?,
                    status: r.get(8)?,
                    sale_id: r.get(9)?,
                    bank_line_id: r.get(10)?,
                })
            },
        )
        .optional()?)
}

pub fn set_payment_account(conn: &Connection, payment_id: i64, account_id: i64) -> DbResult<()> {
    conn.execute(
        "UPDATE payments SET money_account_id = ?2 WHERE id = ?1",
        (payment_id, account_id),
    )?;
    Ok(())
}

/// Anula un cobro de venta y descuenta lo que había pagado de sus vencimientos (quedan abiertos).
pub fn void_sale_payment(conn: &Connection, payment_id: i64, reason: &str) -> DbResult<i64> {
    let changed = conn.execute(
        "UPDATE payments SET status = 'anulado', void_reason = ?2 WHERE id = ?1 AND status = 'vigente'",
        (payment_id, reason),
    )?;
    if changed == 0 {
        return Err(DbError::Rule("el cobro ya estaba anulado".into()));
    }
    let mut stmt = conn.prepare(
        "SELECT receivable_id, amount_minor FROM payment_allocations WHERE payment_id = ?1 AND receivable_id IS NOT NULL",
    )?;
    let allocs: Vec<(i64, i64)> = stmt
        .query_map([payment_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;
    let mut total = 0;
    for (rec, amount) in allocs {
        conn.execute(
            "UPDATE receivables SET paid_minor = max(paid_minor - ?2, 0),
                status = CASE WHEN status = 'anulada' THEN status ELSE 'abierta' END
             WHERE id = ?1",
            (rec, amount),
        )?;
        total += amount;
    }
    Ok(total)
}

/* ───────────────────────────── Gastos ───────────────────────────── */

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CategoryRow {
    pub id: i64,
    pub name: String,
    pub behavior: String,
    /// Grupo para ordenar y resumir (ej. «Vehículo y transporte»).
    pub group_name: String,
    /// Presupuesto mensual (con IVA, como se registran los gastos), si se definió.
    pub monthly_budget_minor: Option<i64>,
    pub archived: bool,
    /// "gasto" (baja la utilidad), "impuestos" (pago del F29: IVA y PPM) o "deuda" (capital de un
    /// crédito). Los dos últimos bajan el dinero, no la utilidad.
    pub nature: String,
}

const CAT_SELECT: &str = "SELECT id, name, behavior, group_name, monthly_budget_minor, archived_at IS NOT NULL, nature FROM expense_categories";

/// Condición SQL: el gasto `g` es un gasto del negocio (baja la utilidad). El pago del F29 y el
/// capital de una cuota de crédito son egresos, no gastos.
pub const IS_COST: &str =
    "g.category_id IN (SELECT id FROM expense_categories WHERE nature = 'gasto')";

fn map_category(r: &Row<'_>) -> rusqlite::Result<CategoryRow> {
    Ok(CategoryRow {
        id: r.get(0)?,
        name: r.get(1)?,
        behavior: r.get(2)?,
        group_name: r.get(3)?,
        monthly_budget_minor: r.get(4)?,
        archived: r.get(5)?,
        nature: r.get(6)?,
    })
}

/// Categorías vigentes, por nombre.
pub fn categories(conn: &Connection) -> DbResult<Vec<CategoryRow>> {
    let mut stmt = conn.prepare(&format!(
        "{CAT_SELECT} WHERE archived_at IS NULL ORDER BY name COLLATE NOCASE"
    ))?;
    let rows = stmt.query_map([], map_category)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Todas las categorías, también las archivadas (para administrarlas).
pub fn all_categories(conn: &Connection) -> DbResult<Vec<CategoryRow>> {
    let mut stmt = conn.prepare(&format!(
        "{CAT_SELECT} ORDER BY archived_at IS NOT NULL, group_name COLLATE NOCASE, name COLLATE NOCASE"
    ))?;
    let rows = stmt.query_map([], map_category)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn dup_category<T>(res: rusqlite::Result<T>) -> DbResult<T> {
    match res {
        Err(rusqlite::Error::SqliteFailure(e, _))
            if e.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            Err(DbError::Duplicate("categoría"))
        }
        other => Ok(other?),
    }
}

pub fn insert_category(conn: &Connection, name: &str, behavior: &str) -> DbResult<i64> {
    dup_category(conn.execute(
        "INSERT INTO expense_categories (name, behavior) VALUES (?1, ?2)",
        (name.trim(), behavior),
    ))?;
    Ok(conn.last_insert_rowid())
}

/// Cambia nombre, tipo, grupo, presupuesto, si está archivada y qué es (gasto, impuestos o deuda).
#[allow(clippy::too_many_arguments)]
pub fn update_category(
    conn: &Connection,
    id: i64,
    name: &str,
    behavior: &str,
    group_name: &str,
    budget: Option<i64>,
    archived_at: Option<&str>,
    nature: &str,
) -> DbResult<()> {
    dup_category(conn.execute(
        "UPDATE expense_categories SET name = ?2, behavior = ?3, group_name = ?4, monthly_budget_minor = ?5,
            archived_at = CASE WHEN ?6 IS NULL THEN NULL ELSE coalesce(archived_at, ?6) END, nature = ?7 WHERE id = ?1",
        rusqlite::params![id, name, behavior, group_name, budget, archived_at, nature],
    ))?;
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpenseRow {
    pub id: i64,
    pub uid: String,
    pub number: String,
    pub category_id: i64,
    pub category: String,
    pub supplier_uid: Option<String>,
    pub supplier_name: Option<String>,
    pub date: String,
    pub due_date: Option<String>,
    pub description: String,
    pub net_minor: i64,
    pub tax_minor: i64,
    pub total_minor: i64,
    pub paid_minor: i64,
    pub status: String,
    pub void_reason: Option<String>,
    pub notes: Option<String>,
    pub recurring_id: Option<i64>,
    pub quantity_milli: Option<i64>,
    pub unit_minor: Option<i64>,
    pub group_name: String,
}

const EXP_SELECT: &str = "SELECT g.id, g.uid, g.number, g.category_id, k.name, v.uid, v.name, g.expense_date, g.due_date, g.description,
        g.net_minor, g.tax_minor, g.total_minor,
        coalesce((SELECT sum(b.paid_minor) FROM payables b WHERE b.source_type = 'GAS' AND b.source_id = g.id AND b.status <> 'anulada'), 0),
        g.status, g.void_reason, g.notes, g.recurring_schedule_id, g.quantity_milli, g.unit_minor, k.group_name
    FROM expenses g JOIN expense_categories k ON k.id = g.category_id LEFT JOIN suppliers v ON v.id = g.supplier_id";

fn map_expense(r: &Row<'_>) -> rusqlite::Result<ExpenseRow> {
    Ok(ExpenseRow {
        id: r.get(0)?,
        uid: r.get(1)?,
        number: r.get(2)?,
        category_id: r.get(3)?,
        category: r.get(4)?,
        supplier_uid: r.get(5)?,
        supplier_name: r.get(6)?,
        date: r.get(7)?,
        due_date: r.get(8)?,
        description: r.get(9)?,
        net_minor: r.get(10)?,
        tax_minor: r.get(11)?,
        total_minor: r.get(12)?,
        paid_minor: r.get(13)?,
        status: r.get(14)?,
        void_reason: r.get(15)?,
        notes: r.get(16)?,
        recurring_id: r.get(17)?,
        quantity_milli: r.get(18)?,
        unit_minor: r.get(19)?,
        group_name: r.get(20)?,
    })
}

pub struct ExpenseWrite<'a> {
    pub category_id: i64,
    pub supplier_id: Option<i64>,
    pub date: &'a str,
    pub due_date: Option<&'a str>,
    pub description: &'a str,
    pub net_minor: i64,
    pub tax_minor: i64,
    pub total_minor: i64,
    pub recurring_id: Option<i64>,
    pub notes: Option<&'a str>,
    pub quantity_milli: Option<i64>,
    pub unit_minor: Option<i64>,
}

pub fn insert_expense(
    conn: &Connection,
    uid: &str,
    number: &str,
    w: &ExpenseWrite<'_>,
    by: Option<i64>,
    now: &str,
) -> DbResult<i64> {
    conn.execute(
        "INSERT INTO expenses (uid, number, category_id, supplier_id, expense_date, due_date, description, net_minor, tax_minor,
            total_minor, recurring_schedule_id, notes, created_by, created_at, quantity_milli, unit_minor)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        rusqlite::params![
            uid, number, w.category_id, w.supplier_id, w.date, w.due_date, w.description, w.net_minor, w.tax_minor,
            w.total_minor, w.recurring_id, w.notes, by, now, w.quantity_milli, w.unit_minor
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn expense_by_uid(conn: &Connection, uid: &str) -> DbResult<Option<ExpenseRow>> {
    Ok(conn
        .query_row(
            &format!("{EXP_SELECT} WHERE g.uid = ?1"),
            [uid],
            map_expense,
        )
        .optional()?)
}

pub fn list_expenses(
    conn: &Connection,
    query: &str,
    from: Option<&str>,
    to: Option<&str>,
    include_void: bool,
    category_id: Option<i64>,
    limit: u32,
) -> DbResult<Vec<ExpenseRow>> {
    let like = format!("%{}%", query.trim());
    let mut stmt = conn.prepare(&format!(
        "{EXP_SELECT} WHERE (?1 = '%%' OR g.number LIKE ?1 OR g.description LIKE ?1 OR k.name LIKE ?1 OR coalesce(v.name, '') LIKE ?1)
           AND (?2 IS NULL OR g.expense_date >= ?2) AND (?3 IS NULL OR g.expense_date <= ?3)
           AND (?4 = 1 OR g.status = 'registrado') AND (?6 IS NULL OR g.category_id = ?6)
         ORDER BY g.expense_date DESC, g.id DESC LIMIT ?5"
    ))?;
    let rows = stmt.query_map(
        rusqlite::params![like, from, to, include_void as i64, limit, category_id],
        map_expense,
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn void_expense(conn: &Connection, id: i64, reason: &str) -> DbResult<()> {
    conn.execute(
        "UPDATE expenses SET status = 'anulado', void_reason = ?2 WHERE id = ?1",
        (id, reason),
    )?;
    Ok(())
}

/// Gastos registrados por categoría en un período: (categoría, total).
pub fn expenses_by_category(
    conn: &Connection,
    from: &str,
    to: &str,
) -> DbResult<Vec<(String, i64)>> {
    let mut stmt = conn.prepare(
        "SELECT k.name, sum(g.total_minor) FROM expenses g JOIN expense_categories k ON k.id = g.category_id
         WHERE g.status = 'registrado' AND g.expense_date BETWEEN ?1 AND ?2 AND k.nature = 'gasto' GROUP BY k.name ORDER BY 2 DESC",
    )?;
    let rows = stmt.query_map((from, to), |r| Ok((r.get(0)?, r.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Gastos netos (sin IVA recuperable) por mes y categoría: (AAAA-MM, categoría, neto, total).
/// Solo los gastos del negocio: el pago del F29 y el capital de un crédito no son gasto.
pub fn expenses_by_month_category(
    conn: &Connection,
    from: &str,
    to: &str,
) -> DbResult<Vec<(String, i64, i64, i64)>> {
    let mut stmt = conn.prepare(
        &format!("SELECT substr(g.expense_date, 1, 7), g.category_id, sum(g.net_minor), sum(g.total_minor) FROM expenses g
         WHERE g.status = 'registrado' AND g.expense_date BETWEEN ?1 AND ?2 AND {IS_COST} GROUP BY 1, 2 ORDER BY 1"),
    )?;
    let rows = stmt.query_map((from, to), |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Primer día con actividad (venta vigente o gasto registrado), si hay.
pub fn first_activity(conn: &Connection) -> DbResult<Option<String>> {
    Ok(conn.query_row(
        "SELECT min(d) FROM (
            SELECT min(issue_date) AS d FROM sales WHERE commercial_state IN ('efectuada', 'cerrada')
            UNION ALL SELECT min(expense_date) FROM expenses WHERE status = 'registrado')",
        [],
        |r| r.get(0),
    )?)
}

pub fn insert_expense_payable(
    conn: &Connection,
    expense_id: i64,
    supplier_id: Option<i64>,
    due: &str,
    amount: i64,
) -> DbResult<i64> {
    conn.execute(
        "INSERT INTO payables (source_type, source_id, supplier_id, installment, due_date, amount_minor) VALUES ('GAS', ?1, ?2, 1, ?3, ?4)",
        (expense_id, supplier_id, due, amount),
    )?;
    Ok(conn.last_insert_rowid())
}

/* ───────────────────────────── Recurrentes ───────────────────────────── */

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecurringRow {
    pub id: i64,
    /// "ingreso" o "egreso".
    pub direction: String,
    pub description: String,
    pub category_id: Option<i64>,
    pub category: Option<String>,
    pub amount_minor: i64,
    /// "semanal", "mensual", "bimestral", "trimestral" o "anual".
    pub frequency: String,
    pub day_of_period: Option<i64>,
    pub starts_on: String,
    pub ends_on: Option<String>,
    pub active: bool,
}

pub fn recurring(conn: &Connection) -> DbResult<Vec<RecurringRow>> {
    let mut stmt = conn.prepare(
        "SELECT r.id, r.direction, r.description, r.category_id, k.name, r.amount_minor, r.frequency, r.day_of_period,
            r.starts_on, r.ends_on, r.is_active
         FROM recurring_schedules r LEFT JOIN expense_categories k ON k.id = r.category_id
         ORDER BY r.is_active DESC, r.direction, r.description COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(RecurringRow {
            id: r.get(0)?,
            direction: r.get(1)?,
            description: r.get(2)?,
            category_id: r.get(3)?,
            category: r.get(4)?,
            amount_minor: r.get(5)?,
            frequency: r.get(6)?,
            day_of_period: r.get(7)?,
            starts_on: r.get(8)?,
            ends_on: r.get(9)?,
            active: r.get::<_, i64>(10)? == 1,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[allow(clippy::too_many_arguments)]
pub fn save_recurring(
    conn: &Connection,
    id: Option<i64>,
    direction: &str,
    description: &str,
    category_id: Option<i64>,
    amount: i64,
    frequency: &str,
    day: Option<i64>,
    starts_on: &str,
    ends_on: Option<&str>,
    active: bool,
    now: &str,
) -> DbResult<i64> {
    match id {
        Some(id) => {
            conn.execute(
                "UPDATE recurring_schedules SET direction = ?2, description = ?3, category_id = ?4, amount_minor = ?5, frequency = ?6,
                    day_of_period = ?7, starts_on = ?8, ends_on = ?9, is_active = ?10 WHERE id = ?1",
                rusqlite::params![id, direction, description, category_id, amount, frequency, day, starts_on, ends_on, active as i64],
            )?;
            Ok(id)
        }
        None => {
            conn.execute(
                "INSERT INTO recurring_schedules (direction, description, category_id, amount_minor, frequency, day_of_period, starts_on,
                    ends_on, is_active, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                rusqlite::params![direction, description, category_id, amount, frequency, day, starts_on, ends_on, active as i64, now],
            )?;
            Ok(conn.last_insert_rowid())
        }
    }
}

/* ───────────────────────────── Vencimientos ───────────────────────────── */

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DueRow {
    /// "cobro" o "pago".
    pub kind: String,
    pub due_date: String,
    pub party: String,
    pub document: String,
    pub link: String,
    pub amount_minor: i64,
    pub pending_minor: i64,
}

/// Cuentas por cobrar abiertas.
pub fn open_receivables(conn: &Connection) -> DbResult<Vec<DueRow>> {
    let mut stmt = conn.prepare(
        "SELECT r.due_date, coalesce(c.name, 'Cliente ocasional'), s.number, s.uid, r.amount_minor, r.amount_minor - r.paid_minor
         FROM receivables r JOIN sales s ON s.id = r.sale_id LEFT JOIN customers c ON c.id = s.customer_id
         WHERE r.status = 'abierta' AND r.amount_minor > r.paid_minor ORDER BY r.due_date",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(DueRow {
            kind: "cobro".into(),
            due_date: r.get(0)?,
            party: r.get(1)?,
            document: r.get(2)?,
            link: format!("/ventas/{}", r.get::<_, String>(3)?),
            amount_minor: r.get(4)?,
            pending_minor: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Cuentas por pagar abiertas (documentos de compra y gastos).
pub fn open_payables(conn: &Connection) -> DbResult<Vec<DueRow>> {
    let mut stmt = conn.prepare(
        "SELECT b.due_date,
            coalesce(v.name, CASE b.source_type WHEN 'GAS' THEN (SELECT k.name FROM expenses g JOIN expense_categories k ON k.id = g.category_id WHERE g.id = b.source_id)
                WHEN 'IMP' THEN 'Importación' END, 'Proveedor'),
            CASE b.source_type
                WHEN 'COM' THEN (SELECT coalesce(c.supplier_doc_kind || ' ' || c.supplier_doc_number, c.number) FROM purchases c WHERE c.id = b.source_id)
                WHEN 'GAS' THEN (SELECT g.number || ' · ' || g.description FROM expenses g WHERE g.id = b.source_id)
                WHEN 'IMP' THEN (SELECT i.number || ' · ' || coalesce(k.description, replace(k.kind, '_', ' ')) FROM import_costs k JOIN imports i ON i.id = k.import_id WHERE k.id = b.source_id)
                ELSE b.source_type END,
            CASE b.source_type
                WHEN 'COM' THEN '/compras/doc/' || (SELECT c.uid FROM purchases c WHERE c.id = b.source_id)
                WHEN 'GAS' THEN '/dinero/gasto/' || (SELECT g.uid FROM expenses g WHERE g.id = b.source_id)
                WHEN 'IMP' THEN '/comex/importacion/' || (SELECT i.uid FROM import_costs k JOIN imports i ON i.id = k.import_id WHERE k.id = b.source_id)
                ELSE '/dinero' END,
            b.amount_minor, b.amount_minor - b.paid_minor
         FROM payables b LEFT JOIN suppliers v ON v.id = b.supplier_id
         WHERE b.status = 'abierta' AND b.amount_minor > b.paid_minor ORDER BY b.due_date",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(DueRow {
            kind: "pago".into(),
            due_date: r.get(0)?,
            party: r.get(1)?,
            document: r.get(2)?,
            link: r.get(3)?,
            amount_minor: r.get(4)?,
            pending_minor: r.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn open_payable_for_expense(conn: &Connection, expense_id: i64) -> DbResult<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM payables WHERE source_type = 'GAS' AND source_id = ?1 AND status = 'abierta' LIMIT 1",
            [expense_id],
            |r| r.get(0),
        )
        .optional()?)
}

/// Pagos vigentes de un gasto: (número, fecha, monto, medio).
pub fn expense_payments(
    conn: &Connection,
    expense_id: i64,
) -> DbResult<Vec<(String, String, i64, String)>> {
    let mut stmt = conn.prepare(
        "SELECT p.number, p.payment_date, a.amount_minor, p.method FROM payment_allocations a
         JOIN payments p ON p.id = a.payment_id JOIN payables b ON b.id = a.payable_id
         WHERE b.source_type = 'GAS' AND b.source_id = ?1 AND p.status = 'vigente' ORDER BY p.payment_date, p.id",
    )?;
    let rows = stmt.query_map([expense_id], |r| {
        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn void_expense_payments(conn: &Connection, expense_id: i64, reason: &str) -> DbResult<usize> {
    let n = conn.execute(
        "UPDATE payments SET status = 'anulado', void_reason = ?2 WHERE status = 'vigente' AND id IN (
            SELECT a.payment_id FROM payment_allocations a JOIN payables b ON b.id = a.payable_id
            WHERE b.source_type = 'GAS' AND b.source_id = ?1)",
        (expense_id, reason),
    )?;
    conn.execute(
        "UPDATE payables SET status = 'anulada' WHERE source_type = 'GAS' AND source_id = ?1",
        [expense_id],
    )?;
    Ok(n)
}

/// Devolución de dinero a un cliente (EGR sin cuenta por pagar).
#[allow(clippy::too_many_arguments)]
pub fn insert_customer_refund(
    conn: &Connection,
    uid: &str,
    number: &str,
    customer_id: Option<i64>,
    account_id: i64,
    date: &str,
    method: &str,
    amount: i64,
    reference: Option<&str>,
    by: Option<i64>,
    now: &str,
) -> DbResult<i64> {
    conn.execute(
        "INSERT INTO payments (uid, doc_type, number, direction, party_type, party_id, money_account_id, payment_date, method,
            amount_minor, reference, notes, created_by, created_at)
         VALUES (?1, 'EGR', ?2, 'salida', 'cliente', ?3, ?4, ?5, ?6, ?7, ?8, 'Devolución al cliente', ?9, ?10)",
        rusqlite::params![uid, number, customer_id, account_id, date, method, amount, reference, by, now],
    )?;
    Ok(conn.last_insert_rowid())
}

/// Pago (EGR) de una cuenta por pagar sin documento de compra (ej. un gasto), con o sin proveedor.
#[allow(clippy::too_many_arguments)]
pub fn insert_payable_payment(
    conn: &Connection,
    uid: &str,
    number: &str,
    supplier_id: Option<i64>,
    account_id: i64,
    date: &str,
    method: &str,
    amount: i64,
    payable_id: i64,
    by: Option<i64>,
    now: &str,
) -> DbResult<i64> {
    conn.execute(
        "INSERT INTO payments (uid, doc_type, number, direction, party_type, party_id, money_account_id, payment_date, method,
            amount_minor, created_by, created_at)
         VALUES (?1, 'EGR', ?2, 'salida', CASE WHEN ?3 IS NULL THEN NULL ELSE 'proveedor' END, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        rusqlite::params![uid, number, supplier_id, account_id, date, method, amount, by, now],
    )?;
    let id = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO payment_allocations (payment_id, payable_id, amount_minor, created_at) VALUES (?1, ?2, ?3, ?4)",
        (id, payable_id, amount, now),
    )?;
    Ok(id)
}
