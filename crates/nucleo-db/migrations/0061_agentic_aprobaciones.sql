-- Capa agéntica, Fase 1: aprobaciones de la persona para lo irreversible.
-- Cuando el agente pide algo que no se deshace (enviar documentos o libros al SII), NÚCLEO muestra a
-- la persona un aviso propio del sistema con el detalle exacto. Su «sí» queda aquí: vale para esos
-- datos y no otros (huella), una sola vez y por pocos minutos. El agente no puede crearla.
CREATE TABLE agent_approvals (
    id         INTEGER PRIMARY KEY,
    at         TEXT NOT NULL,           -- UTC, RFC 3339
    kind       TEXT NOT NULL,           -- 'sii_enviar', 'sii_libro'
    subject    TEXT NOT NULL,           -- lo que se le mostró a la persona
    hash       TEXT NOT NULL,           -- SHA-256 de los datos exactos aprobados
    granted_by TEXT NOT NULL,
    expires_at TEXT NOT NULL,           -- UTC, RFC 3339
    used_at    TEXT,
    revoked_at TEXT
) STRICT;
CREATE INDEX idx_agent_approvals_open ON agent_approvals (kind, hash) WHERE used_at IS NULL AND revoked_at IS NULL;
