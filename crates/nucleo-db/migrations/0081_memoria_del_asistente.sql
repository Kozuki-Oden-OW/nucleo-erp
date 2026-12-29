-- 0081 · El asistente recuerda: conversaciones, procedimientos y pasadas (D-ASIST-11 a D-ASIST-13).

-- Cada conversación con el asistente, de quien la tuvo. `messages` es lo que hace falta para
-- retomarla (la conversación con el modelo, ya resumida). Se guarda en la base cifrada del negocio y
-- no se sincroniza.
CREATE TABLE assistant_chats (
    id         INTEGER PRIMARY KEY,
    uid        TEXT NOT NULL UNIQUE,
    user_id    INTEGER REFERENCES users (id),
    title      TEXT NOT NULL,
    messages   TEXT NOT NULL DEFAULT '[]',
    started_at TEXT NOT NULL,               -- UTC, RFC 3339
    last_at    TEXT NOT NULL
) STRICT;
CREATE INDEX idx_assistant_chats_last ON assistant_chats (last_at);

-- Qué se le pidió y qué respondió, pedido por pedido: de aquí sale lo que recuerda al día siguiente.
CREATE TABLE assistant_turns (
    id         INTEGER PRIMARY KEY,
    chat_id    INTEGER NOT NULL REFERENCES assistant_chats (id) ON DELETE CASCADE,
    day        TEXT NOT NULL CHECK (date(day) IS day),   -- fecha local
    at         TEXT NOT NULL,               -- UTC, RFC 3339
    ask        TEXT NOT NULL,
    answer     TEXT NOT NULL,
    actions    TEXT NOT NULL DEFAULT '[]',  -- herramientas usadas y cómo terminaron
    cost_nano  INTEGER NOT NULL DEFAULT 0,
    ended      TEXT NOT NULL CHECK (ended IN ('listo', 'detenido', 'pasos', 'error'))
) STRICT;
CREATE INDEX idx_assistant_turns_chat ON assistant_turns (chat_id, id);
CREATE INDEX idx_assistant_turns_day ON assistant_turns (day);

-- Procedimientos propios del negocio: el paso a paso que la persona explicó una vez. Con el mismo
-- nombre que una receta de NÚCLEO, manda el del negocio.
CREATE TABLE assistant_procedures (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    title      TEXT NOT NULL,
    text       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL
) STRICT;

-- La pasada completa: sus pasos con lo que encontró cada uno, lo que propone y el informe. Si NÚCLEO
-- se cierra a la mitad, sigue donde quedó.
CREATE TABLE assistant_passes (
    id         INTEGER PRIMARY KEY,
    uid        TEXT NOT NULL UNIQUE,
    user_id    INTEGER REFERENCES users (id),
    day        TEXT NOT NULL CHECK (date(day) IS day),
    status     TEXT NOT NULL CHECK (status IN ('en_curso', 'lista', 'detenida')),
    extra      TEXT NOT NULL DEFAULT '',    -- lo que la persona pidió además para esta pasada
    steps      TEXT NOT NULL,
    proposals  TEXT NOT NULL DEFAULT '[]',
    report     TEXT NOT NULL DEFAULT '',
    cost_nano  INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX idx_assistant_passes_day ON assistant_passes (day);
