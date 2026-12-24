-- 0075 · Una venta cerrada puede volver a efectuada para quedar por cobrar (D-GUIA-03).
-- Pasa cuando una venta anotada con una guía quedó sin deuda porque se le unió una factura, y esa
-- factura se anula después (por ejemplo, porque duplicaba otra): la venta vuelve a cobrar su saldo.
-- Ya se permitía para las ventas históricas (0035). Las demás transiciones no cambian.
DROP TRIGGER sales_state_flow;
CREATE TRIGGER sales_state_flow BEFORE UPDATE OF commercial_state ON sales
WHEN NOT (
    (old.commercial_state = new.commercial_state)
    OR (old.commercial_state = 'borrador'  AND new.commercial_state IN ('cotizada', 'aceptada', 'efectuada', 'anulada'))
    OR (old.commercial_state = 'cotizada'  AND new.commercial_state IN ('aceptada', 'anulada'))
    OR (old.commercial_state = 'aceptada'  AND new.commercial_state IN ('efectuada', 'anulada'))
    OR (old.commercial_state = 'efectuada' AND new.commercial_state IN ('cerrada', 'anulada'))
    OR (old.commercial_state = 'cerrada'   AND new.commercial_state IN ('anulada', 'efectuada'))
    OR (old.commercial_state IN ('efectuada', 'cerrada') AND new.commercial_state = 'borrador' AND old.historical = 0)
)
BEGIN SELECT RAISE(ABORT, 'transición de estado comercial no permitida'); END;
