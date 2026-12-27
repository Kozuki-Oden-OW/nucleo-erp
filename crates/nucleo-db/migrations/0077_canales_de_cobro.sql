-- 0077 · Cuentas de canal y ajustes de saldo (D-BANCO-06).
-- Lo que se cobra por Mercado Pago (tienda y Mercado Libre) o por Webpay no llega directo al banco:
-- queda en Mercado Pago, o Transbank lo abona después en lotes, descontada su comisión. Cada canal
-- tiene su propia cuenta de dinero: el cobro cae ahí y lo que llega al banco es un traspaso.
ALTER TABLE money_accounts ADD COLUMN channel TEXT
    CHECK (channel IS NULL OR channel IN ('mercadopago', 'transbank'));
CREATE UNIQUE INDEX idx_money_accounts_channel ON money_accounts (channel)
    WHERE channel IS NOT NULL AND archived_at IS NULL;

-- Corrección del saldo de una cuenta sin que sea venta ni gasto (por ejemplo, cobros anotados en
-- la caja que en realidad se depositaron en el banco antes de su saldo inicial). Positivo sube el
-- saldo; negativo lo baja. Siempre con el motivo.
CREATE TABLE money_adjustments (
    id               INTEGER PRIMARY KEY,
    uid              TEXT NOT NULL UNIQUE,
    money_account_id INTEGER NOT NULL REFERENCES money_accounts (id),
    adjustment_date  TEXT NOT NULL CHECK (date(adjustment_date) IS adjustment_date),
    amount_minor     INTEGER NOT NULL CHECK (amount_minor <> 0),
    reason           TEXT NOT NULL CHECK (length(trim(reason)) > 0),
    created_by       INTEGER REFERENCES users (id),
    created_at       TEXT NOT NULL
) STRICT;
CREATE INDEX idx_money_adjustments_account ON money_adjustments (money_account_id, adjustment_date);

-- Gasto con la comisión y el envío que Mercado Libre descuenta de cada venta (una sola vez).
ALTER TABLE ml_orders ADD COLUMN fee_expense_id INTEGER REFERENCES expenses (id);
