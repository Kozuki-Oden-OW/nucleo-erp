-- Capa agéntica, Fase 8: especialistas.
-- El catálogo de especialistas (qué hace cada uno, con qué herramientas y qué flujo) vive en el
-- programa. Aquí queda lo que decide cada negocio: si está encendido, con cuánta autonomía y con
-- qué tope de gasto de IA al mes. Lo cambia una persona.
CREATE TABLE agent_profiles (
    agent        TEXT PRIMARY KEY NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    autonomy     TEXT NOT NULL CHECK (autonomy IN ('propone', 'aprobacion', 'solo')),
    budget_cents INTEGER NOT NULL DEFAULT 0 CHECK (budget_cents >= 0),
    updated_by   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
) STRICT;
