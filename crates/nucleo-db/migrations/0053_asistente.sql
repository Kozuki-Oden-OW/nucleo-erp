-- Asistente de NÚCLEO (la IA que administra el negocio desde dentro del programa).
-- `assistant_usage`: cada llamada al modelo con sus tokens y su costo, para que el dueño vea cuánto
-- gasta el asistente por tarea, por modelo y por día. El costo se guarda en nanodólares (mil
-- millonésimas de dólar) porque una llamada chica cuesta fracciones de centavo.
-- `assistant_briefs`: el resumen del día que escribe el asistente (uno por fecha).
-- Ninguna de las dos tablas se sincroniza con otros dispositivos.
CREATE TABLE assistant_usage (
    id                 INTEGER PRIMARY KEY,
    at                 TEXT NOT NULL,
    day                TEXT NOT NULL,
    run_id             TEXT NOT NULL,
    task               TEXT NOT NULL,
    model              TEXT NOT NULL,
    input_tokens       INTEGER NOT NULL DEFAULT 0,
    output_tokens      INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
    cost_nano          INTEGER NOT NULL DEFAULT 0,
    username           TEXT NOT NULL
) STRICT;
CREATE INDEX assistant_usage_day ON assistant_usage (day);
CREATE INDEX assistant_usage_run ON assistant_usage (run_id);

CREATE TABLE assistant_briefs (
    day        TEXT PRIMARY KEY,
    text       TEXT NOT NULL,
    model      TEXT NOT NULL,
    cost_nano  INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
) STRICT;
