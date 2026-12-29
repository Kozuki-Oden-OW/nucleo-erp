-- 0079 · Un envío vigente por venta (D-ENVIO-04) y el dinero de una venta anulada (D-SALDO-01).

-- Un envío registrado de más (duplicado, mal hecho, reemplazado) se anula con su motivo: no se
-- borra, no cuenta como pendiente y no toca el stock ni los montos de la venta.
ALTER TABLE shipments ADD COLUMN voided_at TEXT;
ALTER TABLE shipments ADD COLUMN void_reason TEXT;

-- Dinero que un cliente ya pagó y que quedó sin venta: la venta se anuló o una nota de crédito la
-- rebajó estando pagada. El cobro sigue vigente (el dinero está en la cuenta); aquí queda de qué
-- venta viene, cuánto se ha usado y qué se decidió: devolverlo o dejarlo a favor del cliente.
CREATE TABLE customer_credits (
    id            INTEGER PRIMARY KEY,
    uid           TEXT NOT NULL UNIQUE,
    payment_id    INTEGER NOT NULL UNIQUE REFERENCES payments (id),
    sale_id       INTEGER NOT NULL REFERENCES sales (id),        -- la venta de donde viene
    customer_id   INTEGER REFERENCES customers (id),
    amount_minor  INTEGER NOT NULL CHECK (amount_minor > 0),
    used_minor    INTEGER NOT NULL DEFAULT 0 CHECK (used_minor BETWEEN 0 AND amount_minor),
    intent        TEXT NOT NULL CHECK (intent IN ('devolver', 'a_favor')),
    reason        TEXT,
    voided_at     TEXT,                                           -- el cobro no había llegado
    created_by    INTEGER REFERENCES users (id),
    created_at    TEXT NOT NULL,
    updated_at    TEXT
) STRICT;
CREATE INDEX idx_customer_credits_open ON customer_credits (customer_id)
    WHERE voided_at IS NULL AND used_minor < amount_minor;
CREATE INDEX idx_customer_credits_sale ON customer_credits (sale_id);

-- Qué pasó con cada saldo: «aplicado» a otra venta, «devuelto» al cliente, o «repuesto» (volvió al
-- saldo porque la venta que pagaba se anuló).
CREATE TABLE customer_credit_moves (
    id                 INTEGER PRIMARY KEY,
    credit_id          INTEGER NOT NULL REFERENCES customer_credits (id),
    kind               TEXT NOT NULL CHECK (kind IN ('aplicado', 'devuelto', 'repuesto')),
    amount_minor       INTEGER NOT NULL CHECK (amount_minor > 0),
    sale_id            INTEGER REFERENCES sales (id),
    refund_payment_id  INTEGER REFERENCES payments (id),
    move_date          TEXT NOT NULL CHECK (date(move_date) IS move_date),
    note               TEXT,
    created_by         INTEGER REFERENCES users (id),
    created_at         TEXT NOT NULL,
    CHECK ((kind = 'devuelto') = (refund_payment_id IS NOT NULL)),
    CHECK (kind = 'devuelto' OR sale_id IS NOT NULL)
) STRICT;
CREATE INDEX idx_customer_credit_moves ON customer_credit_moves (credit_id);
CREATE INDEX idx_customer_credit_moves_sale ON customer_credit_moves (sale_id) WHERE sale_id IS NOT NULL;

-- Una venta anulada no está pagada ni por pagar: no debe nada.
UPDATE sales SET paid_minor = 0, payment_state = 'sin_pago' WHERE commercial_state = 'anulada';
