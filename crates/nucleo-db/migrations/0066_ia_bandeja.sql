-- IA de NÚCLEO, entrega 2: registro de cada pedido a la IA y bandeja de propuestas (D-IA-05).
-- Todo queda en la base de este negocio, en su computador: el servidor de IA no guarda nada.

-- Un renglón por pedido, haya salido bien o mal: con esto se mide cuánto se resuelve sin modelo,
-- cuánto tarda y cuánto falla. No lleva contenido.
CREATE TABLE ia_events (
    id         INTEGER PRIMARY KEY,
    at         TEXT NOT NULL,                 -- UTC, RFC 3339
    pedido     TEXT NOT NULL,                 -- identificador del pedido (no dice nada del negocio)
    endpoint   TEXT NOT NULL,                 -- clasificar, extraer, borrador, sugerir_conciliacion, ficha_empresa
    mode       TEXT NOT NULL CHECK (mode IN ('simulado', 'local')),
    process    INTEGER,                       -- proceso de NÚCLEO (1 a 19), si se sabe
    outcome    TEXT NOT NULL,                 -- ok, o la clase de falla: llave, cupo, ocupado, red, contrato, pedido, servidor
    detail     TEXT,
    level      INTEGER,                       -- nivel informado por el servidor (0 = sin modelo)
    tokens_in  INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    server_ms  INTEGER,
    total_ms   INTEGER,
    redacted   INTEGER NOT NULL DEFAULT 0,    -- datos sensibles tapados antes de enviar
    notes      INTEGER NOT NULL DEFAULT 0,    -- cosas que NÚCLEO descartó de la respuesta
    username   TEXT NOT NULL
) STRICT;
CREATE INDEX idx_ia_events_at ON ia_events (at);

-- La bandeja: lo que la IA (o una regla de NÚCLEO) propone y lo que la persona decidió. La edición
-- y el rechazo se guardan completos: son lo que después enseña a la IA.
CREATE TABLE ia_proposals (
    id            INTEGER PRIMARY KEY,
    uid           TEXT NOT NULL UNIQUE,
    event_id      INTEGER REFERENCES ia_events (id),
    created_at    TEXT NOT NULL,
    kind          TEXT NOT NULL,              -- igual que ia_events.endpoint
    origin        TEXT NOT NULL CHECK (origin IN ('ia', 'reglas')),
    mode          TEXT NOT NULL,              -- simulado o local
    source        TEXT NOT NULL,              -- correo, whatsapp, web, banco, prueba, sistema
    source_ref    TEXT NOT NULL DEFAULT '',   -- de qué correo, chat o movimiento salió
    title         TEXT NOT NULL,
    request_json  TEXT NOT NULL,              -- lo que se envió, ya recortado y con secretos tapados
    proposed_json TEXT NOT NULL,              -- lo propuesto, ya validado contra el contrato
    notes_json    TEXT NOT NULL DEFAULT '[]', -- lo que NÚCLEO descartó o corrigió
    blocked       INTEGER NOT NULL DEFAULT 0, -- borrador con cifras o enlaces sin respaldo
    level         INTEGER NOT NULL DEFAULT 0,
    status        TEXT NOT NULL CHECK (status IN ('pendiente', 'aprobada', 'editada', 'rechazada', 'descartada')),
    final_json    TEXT,                       -- lo que quedó tras la decisión de la persona
    reason        TEXT,                       -- motivo del rechazo
    reason_note   TEXT,
    resolved_at   TEXT,
    resolved_by   TEXT
) STRICT;
CREATE INDEX idx_ia_proposals_status ON ia_proposals (status, created_at);
CREATE INDEX idx_ia_proposals_source ON ia_proposals (kind, source, source_ref);
