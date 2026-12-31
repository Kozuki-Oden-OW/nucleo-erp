-- 0084 · Respuestas automáticas de correo y WhatsApp (D-AG-26).

-- Cada mensaje que NÚCLEO tomó para contestar solo: qué era, qué hizo con él y por qué. Sirve para no
-- contestar dos veces, para que la persona vea y corrija, y para enseñarle a la IA. Vive en la base
-- cifrada de este computador y no se sincroniza.
CREATE TABLE auto_replies (
    id           INTEGER PRIMARY KEY,
    uid          TEXT NOT NULL UNIQUE,
    channel      TEXT NOT NULL CHECK (channel IN ('correo', 'whatsapp')),
    ref          TEXT NOT NULL,                     -- identificador del mensaje: uno se trabaja una vez
    account      TEXT NOT NULL DEFAULT '',          -- casilla que lo recibió
    contact      TEXT NOT NULL,                     -- correo o chat de quien escribió
    contact_name TEXT NOT NULL DEFAULT '',
    customer_uid TEXT,
    subject      TEXT NOT NULL DEFAULT '',
    question     TEXT NOT NULL,
    topic        TEXT NOT NULL DEFAULT 'otro',
    state        TEXT NOT NULL DEFAULT 'trabajando'
        CHECK (state IN ('trabajando', 'enviando', 'enviada', 'espera', 'omitida', 'fallo', 'descartada')),
    why          TEXT NOT NULL DEFAULT '',          -- por qué espera, se omitió o falló
    answer       TEXT NOT NULL DEFAULT '',
    call         TEXT NOT NULL DEFAULT '',          -- con qué herramienta y datos sale (JSON)
    facts        TEXT NOT NULL DEFAULT '',          -- los datos con que se redactó
    files        TEXT NOT NULL DEFAULT '',
    engine       TEXT NOT NULL DEFAULT '',          -- quién redactó: la IA de NÚCLEO o el asistente
    cost_nano    INTEGER NOT NULL DEFAULT 0,
    received_at  TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    decided_at   TEXT,
    decided_by   TEXT NOT NULL DEFAULT '',          -- vacío = salió sola
    verdict      TEXT NOT NULL DEFAULT '' CHECK (verdict IN ('', 'bien', 'mal')),
    judged_at    TEXT,
    fixed        TEXT NOT NULL DEFAULT '',          -- cómo debió responder, según la persona
    UNIQUE (channel, ref)
) STRICT;
CREATE INDEX idx_auto_replies_state ON auto_replies (state, id);
CREATE INDEX idx_auto_replies_contact ON auto_replies (channel, contact, decided_at);
