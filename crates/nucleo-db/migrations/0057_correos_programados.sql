-- Correos programados: un correo ya revisado (aviso de despacho con su factura, cobranza…) que sale
-- solo a la hora indicada desde la casilla de la empresa. Los adjuntos se guardan aquí (en la base
-- cifrada) tal como se aprobaron, para que salga exactamente lo que la persona vio.
CREATE TABLE scheduled_mails (
    id          INTEGER PRIMARY KEY,
    uid         TEXT NOT NULL UNIQUE,
    kind        TEXT NOT NULL,
    to_addr     TEXT NOT NULL,
    subject     TEXT NOT NULL,
    body        TEXT NOT NULL,
    customer_id INTEGER REFERENCES customers (id),
    ref         TEXT,
    send_at     TEXT NOT NULL,           -- UTC, RFC 3339
    status      TEXT NOT NULL DEFAULT 'programado'
                CHECK (status IN ('programado', 'enviado', 'fallido', 'cancelado', 'vencido')),
    error       TEXT,
    created_by  TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    sent_at     TEXT
) STRICT;
CREATE INDEX idx_scheduled_mails_due ON scheduled_mails (send_at) WHERE status = 'programado';

CREATE TABLE scheduled_mail_files (
    id      INTEGER PRIMARY KEY,
    mail_id INTEGER NOT NULL REFERENCES scheduled_mails (id) ON DELETE CASCADE,
    name    TEXT NOT NULL,
    data    BLOB NOT NULL
) STRICT;
