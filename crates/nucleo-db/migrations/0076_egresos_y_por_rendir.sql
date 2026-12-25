-- 0076 · Egresos que no son gasto y cuentas por rendir (D-BANCO-05).
-- Pagar el F29 (IVA y PPM) o el capital de una cuota de crédito baja el dinero, pero no la utilidad:
-- el IVA es plata de los clientes que se traspasa al SII, el PPM es un adelanto de la renta y el
-- capital devuelve un préstamo. Solo los intereses son gasto. Cada categoría dice qué es.
ALTER TABLE expense_categories ADD COLUMN nature TEXT NOT NULL DEFAULT 'gasto'
    CHECK (nature IN ('gasto', 'impuestos', 'deuda'));
INSERT OR IGNORE INTO expense_categories (name, behavior, group_name) VALUES
    ('Pago de impuestos (F29)', 'variable', 'Impuestos y finanzas'),
    ('Cuota de crédito: capital', 'fijo', 'Impuestos y finanzas');
UPDATE expense_categories SET nature = 'impuestos' WHERE name = 'Pago de impuestos (F29)';
UPDATE expense_categories SET nature = 'deuda' WHERE name = 'Cuota de crédito: capital';

-- Una cuenta «por rendir» es dinero de la empresa que tiene o paga otra persona (por ejemplo, lo
-- que se le transfiere al dueño para que pague cuotas o el IVA desde su cuenta). No cuenta como
-- dinero disponible y su saldo es lo que falta rendir: en qué se usó.
ALTER TABLE money_accounts ADD COLUMN por_rendir INTEGER NOT NULL DEFAULT 0 CHECK (por_rendir IN (0, 1));

-- Cuentas contables para lo anterior (si el plan ya usa esos códigos, se respetan los suyos).
INSERT OR IGNORE INTO accounting_accounts (code, name, simple_name, parent_id, nature, is_postable)
SELECT v.code, v.name, v.simple, (SELECT id FROM accounting_accounts WHERE code = v.parent), v.nature, 1 FROM (
    SELECT '1.1.08' AS code, 'Fondos por rendir' AS name, 'Dinero de la empresa que paga otra persona' AS simple, '1.1' AS parent, 'activo' AS nature
    UNION ALL SELECT '1.1.09', 'PPM por recuperar', 'Adelantos de la renta (PPM del F29)', '1.1', 'activo'
    UNION ALL SELECT '2.1.07', 'Impuestos por pagar', 'F29 por pagar', '2.1', 'pasivo'
) v WHERE EXISTS (SELECT 1 FROM accounting_accounts WHERE code = v.parent);
