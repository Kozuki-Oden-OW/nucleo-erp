-- Capa agéntica, Fase 1 (tarea 1.2): identidad del agente y delegación.
-- El agente no es un usuario con contraseña: actúa en nombre de la persona que tiene la sesión
-- abierta y solo dentro de lo que el negocio le delegó. Aquí queda esa delegación (una por negocio):
-- qué permisos se le prestan, hasta qué monto por operación y hasta cuándo. Sin fila rige la
-- delegación por defecto: todo lo que puede el usuario, menos lo que nunca se delega, sin topes ni
-- vencimiento (lo mismo que hacía NÚCLEO antes de esta tabla). Solo la cambia una persona.
CREATE TABLE agent_delegation (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    permissions_json  TEXT,             -- lista de permisos delegados; NULL = todos los del usuario
    max_sale_minor    INTEGER CHECK (max_sale_minor IS NULL OR max_sale_minor >= 0),
    max_collect_minor INTEGER CHECK (max_collect_minor IS NULL OR max_collect_minor >= 0),
    max_spend_minor   INTEGER CHECK (max_spend_minor IS NULL OR max_spend_minor >= 0),
    expires_on        TEXT,             -- AAAA-MM-DD, último día en que vale; NULL = sin vencimiento
    updated_by        TEXT NOT NULL,
    updated_at        TEXT NOT NULL     -- UTC, RFC 3339
) STRICT;
