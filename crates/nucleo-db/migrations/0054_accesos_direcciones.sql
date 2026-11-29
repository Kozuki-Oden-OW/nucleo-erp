-- Un ingreso puede pasar por más de un dominio (Mercado Libre: mercadolibre.cl y mercadolibre.com;
-- e-Boleta: eboleta.sii.cl y la página de ingreso del SII). Cada acceso admite hasta dos direcciones
-- más, una por línea, donde NÚCLEO también puede rellenar su usuario y su clave.
ALTER TABLE site_accesses ADD COLUMN extra_urls TEXT NOT NULL DEFAULT '';
