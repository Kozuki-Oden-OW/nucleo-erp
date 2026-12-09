-- Corregir una venta confirmada que aún no se envía al SII: vuelve a borrador (devuelve el stock y
-- anula su cobro) para editarla y confirmarla otra vez. Solo ventas que no son historial.
DROP TRIGGER sales_state_flow;
CREATE TRIGGER sales_state_flow BEFORE UPDATE OF commercial_state ON sales
WHEN NOT (
    (old.commercial_state = new.commercial_state)
    OR (old.commercial_state = 'borrador'  AND new.commercial_state IN ('cotizada', 'aceptada', 'efectuada', 'anulada'))
    OR (old.commercial_state = 'cotizada'  AND new.commercial_state IN ('aceptada', 'anulada'))
    OR (old.commercial_state = 'aceptada'  AND new.commercial_state IN ('efectuada', 'anulada'))
    OR (old.commercial_state = 'efectuada' AND new.commercial_state IN ('cerrada', 'anulada'))
    OR (old.commercial_state = 'cerrada'   AND new.commercial_state = 'anulada')
    OR (old.commercial_state = 'cerrada'   AND new.commercial_state = 'efectuada' AND old.historical = 1)
    OR (old.commercial_state IN ('efectuada', 'cerrada') AND new.commercial_state = 'borrador' AND old.historical = 0)
)
BEGIN SELECT RAISE(ABORT, 'transición de estado comercial no permitida'); END;
