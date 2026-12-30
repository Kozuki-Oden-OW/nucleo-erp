-- 0083 · El equipo de NÚCLEO: cómo responde el negocio, clientes nuevos, recados y turnos
-- (D-AGENTE-14 a D-AGENTE-17).

-- Lo que el negocio respondió antes, con la pregunta que lo motivó: de aquí aprende el asistente el
-- trato y las respuestas de este negocio. Sale de los correos enviados y de los WhatsApp propios; se
-- guarda en la base cifrada, no se sincroniza y se puede borrar completo.
CREATE TABLE reply_examples (
    id       INTEGER PRIMARY KEY,
    channel  TEXT NOT NULL CHECK (channel IN ('correo', 'whatsapp')),
    ref      TEXT NOT NULL UNIQUE,          -- identificador del mensaje enviado: no se repite
    contact  TEXT NOT NULL DEFAULT '',      -- a quién (correo o nombre del chat)
    subject  TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL,
    answer   TEXT NOT NULL,
    at       TEXT NOT NULL                  -- cuándo se envió
) STRICT;
CREATE INDEX idx_reply_examples_contact ON reply_examples (contact, at);

CREATE VIRTUAL TABLE reply_examples_fts USING fts5(
    subject, question,
    content = 'reply_examples', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER reply_examples_ai AFTER INSERT ON reply_examples BEGIN
    INSERT INTO reply_examples_fts (rowid, subject, question) VALUES (new.id, new.subject, new.question);
END;
CREATE TRIGGER reply_examples_ad AFTER DELETE ON reply_examples BEGIN
    INSERT INTO reply_examples_fts (reply_examples_fts, rowid, subject, question) VALUES ('delete', old.id, old.subject, old.question);
END;

-- Posibles clientes: a quién se le podría vender, por qué y en qué va la conversación.
CREATE TABLE prospects (
    id              INTEGER PRIMARY KEY,
    uid             TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL CHECK (length(trim(name)) > 0),
    rut             TEXT,
    activity        TEXT NOT NULL DEFAULT '',   -- rubro
    place           TEXT NOT NULL DEFAULT '',   -- comuna, ciudad o región
    contact_name    TEXT NOT NULL DEFAULT '',
    email           TEXT NOT NULL DEFAULT '',
    phone           TEXT NOT NULL DEFAULT '',
    website         TEXT NOT NULL DEFAULT '',
    source          TEXT NOT NULL,              -- de dónde salió (la página o quién lo dijo)
    why             TEXT NOT NULL DEFAULT '',   -- por qué le serviría lo que vende el negocio
    status          TEXT NOT NULL DEFAULT 'nuevo'
        CHECK (status IN ('nuevo', 'contactado', 'respondio', 'cotizado', 'cliente', 'descartado', 'no_contactar')),
    customer_id     INTEGER REFERENCES customers (id),
    contacts        INTEGER NOT NULL DEFAULT 0,
    last_contact_at TEXT,
    next_on         TEXT CHECK (next_on IS NULL OR date(next_on) IS next_on),
    notes           TEXT NOT NULL DEFAULT '',
    created_by      TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
) STRICT;
CREATE INDEX idx_prospects_status ON prospects (status, updated_at);
CREATE INDEX idx_prospects_email ON prospects (email) WHERE email <> '';

-- Recados entre quienes trabajan en el negocio. Sin destinatario: para todos.
CREATE TABLE team_notes (
    id         INTEGER PRIMARY KEY,
    uid        TEXT NOT NULL UNIQUE,
    from_user  TEXT NOT NULL,
    to_user    TEXT NOT NULL DEFAULT '',
    text       TEXT NOT NULL CHECK (length(trim(text)) > 0),
    about      TEXT NOT NULL DEFAULT '',        -- venta, cliente o documento del que habla
    created_at TEXT NOT NULL,
    done_at    TEXT,
    done_by    TEXT
) STRICT;
CREATE INDEX idx_team_notes_open ON team_notes (to_user, created_at) WHERE done_at IS NULL;
CREATE TABLE team_note_reads (
    note_id INTEGER NOT NULL REFERENCES team_notes (id) ON DELETE CASCADE,
    user    TEXT NOT NULL,
    at      TEXT NOT NULL,
    PRIMARY KEY (note_id, user)
) STRICT;

-- Turnos: una pasada de un solo especialista, a sus horas. Vacío = la pasada completa.
ALTER TABLE assistant_passes ADD COLUMN agent TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_profiles ADD COLUMN hours TEXT NOT NULL DEFAULT '';   -- «08:45,13:00»; vacío = sin turnos
