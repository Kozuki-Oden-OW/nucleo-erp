-- 0080 · Un segundo paquete dicho por la persona (D-ENVIO-04) y el redondeo al conciliar (D-BANCO-08).

-- Una venta tiene un envío. Si de verdad va en dos paquetes, el segundo queda marcado: no «sobra».
ALTER TABLE shipments ADD COLUMN extra INTEGER NOT NULL DEFAULT 0 CHECK (extra IN (0, 1));

-- Unos pesos de diferencia entre el cobro anotado y el abono del banco quedan como corrección de la
-- cuenta, unida al movimiento: si la conciliación se deshace, la corrección también.
ALTER TABLE money_adjustments ADD COLUMN bank_line_id INTEGER REFERENCES bank_statement_lines (id);
CREATE INDEX idx_money_adjustments_line ON money_adjustments (bank_line_id) WHERE bank_line_id IS NOT NULL;
