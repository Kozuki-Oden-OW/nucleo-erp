-- Capa agéntica, Fase 3: reserva del presupuesto de IA.
-- Antes de cada llamada al modelo se reserva su costo máximo; con varias tareas a la vez, lo
-- gastado más lo reservado nunca supera el tope del mes. Al llegar la respuesta la reserva se
-- reemplaza por el costo real.
CREATE TABLE agent_budget_holds (
    id         INTEGER PRIMARY KEY,
    at         TEXT NOT NULL,              -- UTC, RFC 3339
    month      TEXT NOT NULL,              -- AAAA-MM (hora local, igual que assistant_usage.day)
    agent      TEXT NOT NULL DEFAULT '',
    mission_id INTEGER,
    run_id     TEXT NOT NULL DEFAULT '',
    hold_nano  INTEGER NOT NULL CHECK (hold_nano >= 0),
    status     TEXT NOT NULL CHECK (status IN ('abierta', 'cobrada', 'liberada')),
    cost_nano  INTEGER,
    closed_at  TEXT
) STRICT;
CREATE INDEX idx_agent_budget_holds_open ON agent_budget_holds (status, month);

-- A qué especialista y a qué misión pertenece cada llamada medida.
ALTER TABLE assistant_usage ADD COLUMN agent TEXT;
ALTER TABLE assistant_usage ADD COLUMN mission_id INTEGER;
