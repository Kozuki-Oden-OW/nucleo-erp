-- Capa agéntica, Fase 1 (tarea 1.3b) y Fase 5: bandeja de aprobaciones.
-- Lo que un agente o una misión quiere hacer y espera el «sí» de la persona queda aquí, con el
-- detalle que arma el backend desde los datos (no desde lo que dice el agente) y la huella de esos
-- datos. Al aprobarse se anota en `agent_approvals` (un solo uso, con vencimiento), que es lo que
-- comprueba la operación antes de ejecutarse. El agente no puede decidir una solicitud.
CREATE TABLE agent_approval_requests (
    id           INTEGER PRIMARY KEY,
    at           TEXT NOT NULL,            -- UTC, RFC 3339
    kind         TEXT NOT NULL,            -- 'correo', 'whatsapp', 'cobranza', 'compra'
    title        TEXT NOT NULL,
    detail       TEXT NOT NULL,            -- lo que se le muestra a la persona
    hash         TEXT NOT NULL,            -- SHA-256 de los datos exactos
    origin       TEXT NOT NULL CHECK (origin IN ('claude', 'asistente', 'mision')),
    agent        TEXT,                     -- especialista que la pide
    mission_id   INTEGER,
    step_id      INTEGER,
    requested_by TEXT NOT NULL,            -- usuario en cuyo nombre actúa el agente
    status       TEXT NOT NULL CHECK (status IN ('pendiente', 'aprobada', 'rechazada', 'vencida', 'anulada')),
    decided_by   TEXT,
    decided_at   TEXT,
    note         TEXT,
    expires_at   TEXT NOT NULL             -- UTC, RFC 3339
) STRICT;
CREATE INDEX idx_agent_approval_requests_status ON agent_approval_requests (status, at);

-- Política del negocio para lo que sale hacia terceros cuando lo pide el agente. Un negocio donde
-- Claude ya venía trabajando hereda lo que regía (la persona aprueba en la conversación y NÚCLEO no
-- pregunta de nuevo): nadie pierde nada al actualizar. Un negocio nuevo parte preguntando siempre.
INSERT INTO settings (key, value_json, updated_at)
SELECT 'agente.politica',
       '{"inherited":true,"profile":"personalizado","ask":{"correo":false,"whatsapp":false,"cobranza":false,"compra":true}}',
       strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE EXISTS (SELECT 1 FROM agent_calls WHERE origin = 'claude')
  AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'agente.politica');
