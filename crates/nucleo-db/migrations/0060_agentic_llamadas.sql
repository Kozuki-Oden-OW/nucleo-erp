-- Capa agéntica, Fase 1: registro de cada llamada del agente a una herramienta.
-- Lo escribe la compuerta de política del backend (nucleo-app, agentic.rs) antes de que la
-- herramienta se ejecute: qué se pidió, con qué nivel y riesgo, y cómo terminó. Las llamadas que la
-- compuerta rechaza también quedan («denegada»).
CREATE TABLE agent_calls (
    id        INTEGER PRIMARY KEY,
    at        TEXT NOT NULL,                 -- UTC, RFC 3339
    origin    TEXT NOT NULL CHECK (origin IN ('claude', 'asistente')),
    username  TEXT NOT NULL,
    tool      TEXT NOT NULL,
    risk      TEXT NOT NULL,                 -- R0 a R5; vacío si la herramienta no existe
    level     TEXT NOT NULL,                 -- nivel de acceso vigente al pedirla
    args_json TEXT NOT NULL,                 -- argumentos sin secretos y recortados
    args_hash TEXT NOT NULL,                 -- SHA-256 de los argumentos completos
    outcome   TEXT NOT NULL CHECK (outcome IN ('en_curso', 'ok', 'error', 'denegada')),
    detail    TEXT,
    ms        INTEGER
) STRICT;
CREATE INDEX idx_agent_calls_at ON agent_calls (at);
