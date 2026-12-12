-- Cada correo enviado anota desde qué casilla salió (la principal u otra del negocio).
ALTER TABLE email_log ADD COLUMN from_addr TEXT;
