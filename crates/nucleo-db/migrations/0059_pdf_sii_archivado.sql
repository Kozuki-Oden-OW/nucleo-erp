-- Archivo automático de los PDF del SII: cada documento aceptado se guarda solo en la carpeta de
-- facturas. `pdf_saved_at` marca los ya guardados (a mano o solos); los existentes cuentan como
-- guardados para no volver a bajar el historial.
ALTER TABLE sii_documents ADD COLUMN pdf_saved_at TEXT;
UPDATE sii_documents SET pdf_saved_at = updated_at;
