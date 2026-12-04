-- Modo oficina (D-OFICINA-01): otros computadores de la red local se emparejan con el computador
-- central igual que los celulares, con el papel «computador». No sincronizan: cada operación la
-- atiende el central con el usuario que entró desde ese computador.
CREATE TABLE sync_peers_new (
    id            INTEGER PRIMARY KEY,
    device_uid    TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('escritorio', 'celular', 'computador')),
    paired_at     TEXT NOT NULL,
    revoked_at    TEXT,
    sent_hlc      TEXT NOT NULL DEFAULT '',
    received_hlc  TEXT NOT NULL DEFAULT '',
    last_sync_at  TEXT,
    secret        BLOB,
    address       TEXT
);
INSERT INTO sync_peers_new (id, device_uid, name, role, paired_at, revoked_at, sent_hlc, received_hlc, last_sync_at, secret, address)
    SELECT id, device_uid, name, role, paired_at, revoked_at, sent_hlc, received_hlc, last_sync_at, secret, address FROM sync_peers;
DROP TABLE sync_peers;
ALTER TABLE sync_peers_new RENAME TO sync_peers;
