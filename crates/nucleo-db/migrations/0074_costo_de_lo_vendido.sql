-- 0074 · Costo de lo vendido completo (D-COSTO-01).
-- Una línea vendida sin costo (sin producto del catálogo o con un producto que no tenía costo al
-- venderla) dejaba el margen en 100 % y la utilidad inflada. Ahora se puede COMPLETAR ese costo
-- después, una sola vez y sin tocar nada más: la línea pasa de costo vacío o cero a un costo
-- positivo, puede quedar unida al producto del catálogo que nombra (si no tenía producto), y el
-- costo de la venta solo puede pasar a ser la suma de los costos de sus líneas. Cantidades,
-- precios, netos, impuestos y totales siguen sin poder cambiar (ADR-008).

DROP TRIGGER sale_items_lock_update;
CREATE TRIGGER sale_items_lock_update BEFORE UPDATE ON sale_items
WHEN (SELECT commercial_state FROM sales WHERE id = old.sale_id) NOT IN ('borrador', 'cotizada', 'aceptada')
     AND NOT (coalesce(old.unit_cost_e4, 0) = 0 AND new.unit_cost_e4 IS NOT NULL
              AND (old.unit_cost_e4 IS NULL OR new.unit_cost_e4 > 0)
              AND old.qty_milli = new.qty_milli AND old.net_minor = new.net_minor
              AND old.unit_price_minor = new.unit_price_minor
              AND (old.product_id IS new.product_id OR old.product_id IS NULL))
BEGIN SELECT RAISE(ABORT, 'las líneas de una venta efectuada no se modifican'); END;

DROP TRIGGER sales_lock_amounts;
CREATE TRIGGER sales_lock_amounts BEFORE UPDATE OF customer_id, issue_date, currency_code, net_minor, exempt_minor,
    discount_minor, tax_minor, total_minor, cost_minor, doc_type, number ON sales
WHEN old.commercial_state IN ('efectuada', 'cerrada', 'anulada')
     AND NOT (new.cost_minor = (SELECT coalesce(sum(i.cost_minor), 0) FROM sale_items i WHERE i.sale_id = old.id)
              AND new.customer_id IS old.customer_id AND new.issue_date = old.issue_date
              AND new.currency_code = old.currency_code AND new.net_minor = old.net_minor
              AND new.exempt_minor = old.exempt_minor AND new.discount_minor = old.discount_minor
              AND new.tax_minor = old.tax_minor AND new.total_minor = old.total_minor
              AND new.doc_type = old.doc_type AND new.number = old.number)
BEGIN SELECT RAISE(ABORT, 'venta efectuada: los montos no se modifican; usa una devolución o anula'); END;
