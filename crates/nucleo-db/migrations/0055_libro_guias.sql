-- El libro de guías de despacho (LibroGuia) se guarda junto a los de compras y ventas: la tabla
-- admite ahora la operación «guia». SQLite no cambia un CHECK en su lugar: se rehace la tabla.
CREATE TABLE sii_libros_nueva (
    id                 INTEGER PRIMARY KEY,
    ambiente           TEXT NOT NULL CHECK (ambiente IN ('certificacion', 'produccion')),
    operacion          TEXT NOT NULL CHECK (operacion IN ('venta', 'compra', 'guia')),
    periodo            TEXT NOT NULL,
    tipo_libro         TEXT NOT NULL CHECK (tipo_libro IN ('MENSUAL', 'ESPECIAL', 'RECTIFICA')),
    folio_notificacion INTEGER,
    documentos         INTEGER NOT NULL,
    xml                BLOB NOT NULL,
    estado             TEXT NOT NULL CHECK (estado IN ('firmado', 'enviado', 'aceptado', 'reparos', 'rechazado')),
    track_id           TEXT,
    glosa              TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
) STRICT;

INSERT INTO sii_libros_nueva (id, ambiente, operacion, periodo, tipo_libro, folio_notificacion, documentos, xml, estado, track_id, glosa, created_at, updated_at)
SELECT id, ambiente, operacion, periodo, tipo_libro, folio_notificacion, documentos, xml, estado, track_id, glosa, created_at, updated_at FROM sii_libros;

DROP TABLE sii_libros;
ALTER TABLE sii_libros_nueva RENAME TO sii_libros;
CREATE INDEX idx_sii_libros_track ON sii_libros (track_id);
