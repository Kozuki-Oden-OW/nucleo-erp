-- Capa agéntica, Fase 7: memoria del negocio.
-- Cada cosa que los agentes saben del negocio tiene fuente, fecha y vigencia. La persona la ve, la
-- corrige y la retira; un agente solo propone. Vive en la base del negocio: no se cruza con otro.
CREATE TABLE agent_memory (
    id          INTEGER PRIMARY KEY,
    uid         TEXT NOT NULL UNIQUE,
    kind        TEXT NOT NULL CHECK (kind IN ('regla', 'hecho', 'preferencia', 'aprendizaje')),
    topic       TEXT NOT NULL DEFAULT '',  -- 'correo', 'whatsapp', 'envios', 'facturacion'…
    text        TEXT NOT NULL,
    source      TEXT NOT NULL CHECK (source IN ('persona', 'correccion', 'documento', 'agente')),
    source_ref  TEXT,                      -- de dónde salió (una conversación, un documento, una misión)
    author      TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN ('vigente', 'propuesta', 'retirada')),
    valid_from  TEXT NOT NULL,             -- AAAA-MM-DD
    valid_until TEXT,                      -- AAAA-MM-DD; NULL = sin vencimiento
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    retired_by  TEXT,
    replaces_id INTEGER
) STRICT;
CREATE INDEX idx_agent_memory_status ON agent_memory (status, topic);

CREATE VIRTUAL TABLE agent_memory_fts USING fts5(
    text, topic,
    content = 'agent_memory', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER agent_memory_ai AFTER INSERT ON agent_memory BEGIN
    INSERT INTO agent_memory_fts (rowid, text, topic) VALUES (new.id, new.text, new.topic);
END;
CREATE TRIGGER agent_memory_ad AFTER DELETE ON agent_memory BEGIN
    INSERT INTO agent_memory_fts (agent_memory_fts, rowid, text, topic) VALUES ('delete', old.id, old.text, old.topic);
END;
CREATE TRIGGER agent_memory_au AFTER UPDATE OF text, topic ON agent_memory BEGIN
    INSERT INTO agent_memory_fts (agent_memory_fts, rowid, text, topic) VALUES ('delete', old.id, old.text, old.topic);
    INSERT INTO agent_memory_fts (rowid, text, topic) VALUES (new.id, new.text, new.topic);
END;
