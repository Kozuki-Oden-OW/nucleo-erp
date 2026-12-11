-- Capa agéntica, Fase 1 (tarea 1.4): contenido externo.
-- Lo que el agente lee de afuera (una página web, un chat de WhatsApp, un pedido de una tienda, un
-- documento recibido) son datos escritos por terceros, no instrucciones de la persona. Cuando una
-- llamada que cambia datos o sale del negocio (riesgo R3 o más) ocurre poco después de una de esas
-- lecturas, aquí queda de cuál: así se puede revisar qué se hizo a continuación de qué.
ALTER TABLE agent_calls ADD COLUMN after_external TEXT;
