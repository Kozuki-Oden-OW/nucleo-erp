-- Capa agéntica, Fase 2: misiones persistentes y recuperación.
-- Una misión es un trabajo con un fin (cobrar lo vencido, hacer seguimiento a cotizaciones) que
-- queda guardado paso a paso: si NÚCLEO se cierra, se retoma donde quedó sin repetir lo hecho.
CREATE TABLE agent_missions (
    id          INTEGER PRIMARY KEY,
    uid         TEXT NOT NULL UNIQUE,
    created_at  TEXT NOT NULL,             -- UTC, RFC 3339
    updated_at  TEXT NOT NULL,
    template    TEXT NOT NULL,             -- 'cobranza', 'seguimiento', 'reposicion'
    agent       TEXT NOT NULL,             -- especialista a cargo
    title       TEXT NOT NULL,
    origin      TEXT NOT NULL CHECK (origin IN ('persona', 'claude', 'asistente', 'evento', 'programada')),
    created_by  TEXT NOT NULL,
    shadow      INTEGER NOT NULL DEFAULT 0 CHECK (shadow IN (0, 1)),   -- 1 = solo anota lo que haría
    status      TEXT NOT NULL CHECK (status IN ('en_curso', 'espera_aprobacion', 'pausada', 'terminada', 'fallida', 'cancelada')),
    status_note TEXT,
    params_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(params_json)),
    summary     TEXT,
    event_id    INTEGER,
    goal_id     INTEGER,
    budget_nano INTEGER CHECK (budget_nano IS NULL OR budget_nano >= 0),  -- tope de IA de la misión
    spent_nano  INTEGER NOT NULL DEFAULT 0,
    finished_at TEXT
) STRICT;
CREATE INDEX idx_agent_missions_status ON agent_missions (status, updated_at);

CREATE TABLE agent_mission_steps (
    id          INTEGER PRIMARY KEY,
    mission_id  INTEGER NOT NULL REFERENCES agent_missions (id),
    seq         INTEGER NOT NULL,
    kind        TEXT NOT NULL,             -- 'cobranza.ronda', 'aprobacion', 'cobranza.enviar'…
    title       TEXT NOT NULL,
    effect      TEXT NOT NULL CHECK (effect IN ('interno', 'operacion', 'externo', 'aprobacion')),  -- consulta · cambia datos del negocio · sale hacia un tercero · espera a la persona
    status      TEXT NOT NULL CHECK (status IN ('pendiente', 'en_curso', 'hecho', 'fallido', 'omitido', 'espera_aprobacion', 'desconocido')),
    input_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(input_json)),
    result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
    detail      TEXT,
    attempts    INTEGER NOT NULL DEFAULT 0,
    started_at  TEXT,
    finished_at TEXT,
    UNIQUE (mission_id, seq)
) STRICT;

-- Efectos externos: lo que sale del negocio (un correo, un mensaje) se anota ANTES de salir, con
-- una llave que lo identifica. Si NÚCLEO se cae entre el envío y el registro, queda «desconocido»
-- hasta que una persona diga si salió; con la misma llave no se envía dos veces.
CREATE TABLE agent_effects (
    id          INTEGER PRIMARY KEY,
    idem_key    TEXT NOT NULL UNIQUE,
    kind        TEXT NOT NULL,             -- 'correo', 'whatsapp'
    subject     TEXT NOT NULL,             -- a quién y qué, para mostrarlo
    mission_id  INTEGER,
    step_id     INTEGER,
    status      TEXT NOT NULL CHECK (status IN ('en_curso', 'hecho', 'fallido', 'desconocido')),
    detail      TEXT,
    started_at  TEXT NOT NULL,
    finished_at TEXT,
    resolved_by TEXT
) STRICT;
CREATE INDEX idx_agent_effects_status ON agent_effects (status);

-- Seguimiento comercial: cada vez que se le escribió a un cliente por una cotización sin respuesta.
CREATE TABLE agent_followups (
    id         INTEGER PRIMARY KEY,
    quote_id   INTEGER NOT NULL REFERENCES quotes (id),
    at         TEXT NOT NULL,              -- UTC, RFC 3339
    channel    TEXT NOT NULL,              -- 'correo'
    mission_id INTEGER,
    user_name  TEXT NOT NULL
) STRICT;
CREATE INDEX idx_agent_followups_quote ON agent_followups (quote_id, at);
