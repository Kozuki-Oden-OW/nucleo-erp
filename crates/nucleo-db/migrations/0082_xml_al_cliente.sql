-- 0082 · El XML de la factura al cliente y sus reclamos (D-SII-13).
--
-- Emitir en el SII no le entrega la factura al cliente: el receptor electrónico la recibe en su
-- casilla de intercambio. Si no le llega, muchos organismos del Estado la reclaman solos en el SII y
-- hay que anularla y emitir otra.

-- Casilla del cliente para el XML (puede ser más de una, separadas por coma).
ALTER TABLE customers ADD COLUMN dte_email TEXT;

CREATE TRIGGER sync_customers_au_dte AFTER UPDATE OF dte_email ON customers
WHEN (SELECT applying FROM sync_state WHERE id = 1) = 0 AND NEW.uid IS NOT NULL AND OLD.dte_email IS NOT NEW.dte_email
BEGIN
    UPDATE sync_state SET
        hlc_counter = CASE WHEN max(CAST(unixepoch('subsec') * 1000 AS INTEGER), hlc_ms) = hlc_ms THEN hlc_counter + 1 ELSE 0 END,
        hlc_ms = max(CAST(unixepoch('subsec') * 1000 AS INTEGER), hlc_ms)
    WHERE id = 1;
    INSERT INTO change_log (hlc, device_uid, entity, entity_uid, field, value_json)
    SELECT (SELECT printf('%013d-%05d-%s', hlc_ms, hlc_counter, device_uid) FROM sync_state WHERE id = 1), (SELECT device_uid FROM sync_state WHERE id = 1), 'customers', NEW.uid, 'dte_email', json_quote(NEW.dte_email);
END;

-- Cuándo y a dónde salió el XML, y lo que el cliente registró en el SII (aceptó o reclamó).
ALTER TABLE sii_documents ADD COLUMN xml_sent_at TEXT;
ALTER TABLE sii_documents ADD COLUMN xml_sent_to TEXT;
ALTER TABLE sii_documents ADD COLUMN claim_code TEXT;
ALTER TABLE sii_documents ADD COLUMN claim_text TEXT;
ALTER TABLE sii_documents ADD COLUMN claim_at TEXT;
ALTER TABLE sii_documents ADD COLUMN claim_checked_at TEXT;

-- Un correo programado con el XML anota la entrega cuando de verdad sale.
ALTER TABLE scheduled_mails ADD COLUMN sii_xmls TEXT;
