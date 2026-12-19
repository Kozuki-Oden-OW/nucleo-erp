-- Capa agéntica, Fase 6: eventos del negocio y objetivos.
-- Un evento es algo que pasó o que toca (una factura venció, un producto se agota, una cotización
-- lleva días sin respuesta). NÚCLEO los detecta por programa y el Director decide qué misión los
-- atiende. La llave evita anotar dos veces lo mismo.
CREATE TABLE agent_events (
    id           INTEGER PRIMARY KEY,
    at           TEXT NOT NULL,            -- UTC, RFC 3339
    kind         TEXT NOT NULL,            -- 'cobranza.vencida', 'cotizacion.sin_respuesta', 'stock.bajo'
    dedupe_key   TEXT NOT NULL UNIQUE,
    title        TEXT NOT NULL,
    payload_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
    status       TEXT NOT NULL CHECK (status IN ('nuevo', 'tomado', 'descartado')),
    mission_id   INTEGER,
    handled_at   TEXT
) STRICT;
CREATE INDEX idx_agent_events_status ON agent_events (status, at);

-- Objetivos: una meta con un indicador que calcula NÚCLEO (no el modelo), su punto de partida y
-- la meta. Los fija una persona.
CREATE TABLE agent_goals (
    id         INTEGER PRIMARY KEY,
    uid        TEXT NOT NULL UNIQUE,
    title      TEXT NOT NULL,
    metric     TEXT NOT NULL,              -- indicador conocido por NÚCLEO
    direction  TEXT NOT NULL CHECK (direction IN ('subir', 'bajar')),
    baseline   INTEGER NOT NULL,
    target     INTEGER NOT NULL,
    due_on     TEXT,                       -- AAAA-MM-DD
    status     TEXT NOT NULL CHECK (status IN ('activo', 'logrado', 'archivado')),
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
) STRICT;
