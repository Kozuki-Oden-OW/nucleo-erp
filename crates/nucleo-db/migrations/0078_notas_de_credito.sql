-- 0078 · Notas de crédito enlazadas a su factura (D-NC-01) y despacho de Mercado Libre (D-ML-04).

-- Nota de crédito electrónica (61) emitida por el negocio: con NÚCLEO o en el portal del SII.
--   «anula»:     deja sin efecto la factura completa; la venta queda anulada y no se cobra.
--   «descuenta»: rebaja una parte; la venta sigue vigente, se cobra menos y se vende menos.
-- La venta, su documento y su historial no se borran.
CREATE TABLE credit_notes (
    id             INTEGER PRIMARY KEY,
    uid            TEXT NOT NULL UNIQUE,
    folio          INTEGER NOT NULL UNIQUE CHECK (folio > 0),
    issue_date     TEXT NOT NULL CHECK (date(issue_date) IS issue_date),
    sale_id        INTEGER NOT NULL REFERENCES sales (id),
    kind           TEXT NOT NULL CHECK (kind IN ('anula', 'descuenta')),
    net_minor      INTEGER NOT NULL CHECK (net_minor >= 0),
    exempt_minor   INTEGER NOT NULL CHECK (exempt_minor >= 0),
    tax_minor      INTEGER NOT NULL CHECK (tax_minor >= 0),
    total_minor    INTEGER NOT NULL CHECK (total_minor > 0 AND total_minor = net_minor + exempt_minor + tax_minor),
    -- Lo que rebajó de la deuda. Si la factura ya estaba pagada, el resto es saldo a favor del cliente.
    applied_minor  INTEGER NOT NULL DEFAULT 0 CHECK (applied_minor BETWEEN 0 AND total_minor),
    reason         TEXT,
    source         TEXT NOT NULL CHECK (source IN ('nucleo', 'registro_sii', 'manual')),
    created_by     INTEGER REFERENCES users (id),
    created_at     TEXT NOT NULL
) STRICT;
CREATE INDEX idx_credit_notes_sale ON credit_notes (sale_id);

-- Las ventas con sus rebajas: cada nota que descuenta es una fila negativa con la fecha de la nota.
-- La usan los totales de ventas (Inicio, reportes, metas, informe diario). `docs` cuenta documentos.
CREATE VIEW sales_net AS
    SELECT s.id, s.customer_id, s.commercial_state, s.issue_date, s.terms_json,
           s.net_minor, s.exempt_minor, s.tax_minor, s.total_minor, s.cost_minor, 1 AS docs
      FROM sales s
    UNION ALL
    SELECT s.id, s.customer_id, s.commercial_state, n.issue_date, s.terms_json,
           -n.net_minor, -n.exempt_minor, -n.tax_minor, -n.total_minor, 0, 0
      FROM credit_notes n JOIN sales s ON s.id = n.sale_id
     WHERE n.kind = 'descuenta';

-- La factura que cobra cada guía se busca por aquí (una vez por fila en la lista de ventas).
CREATE INDEX idx_sales_from_guide ON sales (json_extract(terms_json, '$.from_guide'));

-- El Registro de Ventas del SII dice qué documento corrige cada nota de crédito o de débito.
ALTER TABLE tax_documents ADD COLUMN ref_type INTEGER;
ALTER TABLE tax_documents ADD COLUMN ref_folio TEXT;

-- Cómo va el despacho de cada venta en Mercado Libre (Full, Mercado Envíos) y su seguimiento.
ALTER TABLE ml_orders ADD COLUMN ship_status TEXT;
ALTER TABLE ml_orders ADD COLUMN ship_tracking TEXT;
ALTER TABLE ml_orders ADD COLUMN ship_mode TEXT;

-- Un correo programado sale de la casilla y en la conversación con que se programó.
ALTER TABLE scheduled_mails ADD COLUMN from_addr TEXT;
ALTER TABLE scheduled_mails ADD COLUMN in_reply_to TEXT;
