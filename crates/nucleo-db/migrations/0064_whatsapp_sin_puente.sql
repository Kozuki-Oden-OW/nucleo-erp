-- WhatsApp se usa en WhatsApp Web dentro del Navegador de NÚCLEO: ya no hay puente local.
-- De la configuración guardada se van la dirección y la llave del puente; quedan el permiso para
-- que Claude envíe y los números excluidos.
UPDATE integrations
   SET config_json = json_remove(config_json, '$.url', '$.key'),
       account_name = NULL
 WHERE provider = 'whatsapp'
   AND json_valid(config_json);
