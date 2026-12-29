# Receta: los pendientes que avisa el asistente (NÚCLEO DUET)

> Escrita el 14-12-2026 (D-DUET-01). Primera entrega de NÚCLEO DUET: que el programa le recuerde a la
> persona lo que falta y le ofrezca hacerlo.

## Qué es

Abajo a la derecha, sobre la cara del asistente, aparece **«N pendientes»** cuando hay algo por
hacer. Al abrirlo, el asistente lista cada pendiente con sus casos y hasta tres botones:

| Botón | Qué hace |
|---|---|
| **Que lo haga Núcleo** | Le pasa al asistente el encargo ya redactado y abre la conversación. Aparece solo en lo que el asistente puede hacer |
| **Ver** | Abre la pantalla donde está ese pendiente |
| **Ocultar por hoy** | Lo saca de la lista en este computador. Mañana vuelve si sigue pendiente; hoy mismo vuelve si cambia (un pedido nuevo, por ejemplo) |

Los pendientes los calcula NÚCLEO con los datos del negocio: **no se le pregunta a ningún modelo, no
sale nada del computador y no cuesta**. Se recalculan al abrir NÚCLEO, cada 10 minutos y cuando el
asistente termina un trabajo. Funcionan aunque el asistente no esté conectado: en ese caso solo
quedan «Ver» y «Ocultar por hoy».

## Qué avisa

| Pendiente | Urgencia | El asistente puede… |
|---|---|---|
| La pasada de hoy está sin hacer, quedó a medias o tiene propuestas que esperan tu sí (con el asistente conectado) | Media | Hacerla o seguirla donde quedó |
| Documentos firmados sin enviar al SII | Alta | Enviarlos (pide tu permiso) |
| Documentos rechazados por el SII | Alta | Decir por qué y qué corregir |
| Sin folios, o quedan 3 o menos de un tipo | Alta o media | Pedirlos en el SII y cargarlos |
| Pedidos listos para avisarle al cliente | Media | Preparar los avisos y mostrártelos antes de enviar |
| Pedidos detenidos porque falta un dato del cliente | Media | Pedírselo al cliente, mostrándote el mensaje |
| Pedidos por despachar | Media | Preparar el despacho y detenerse antes de pagar |
| Pedidos sin pago anotado | Informativo | Revisar los avisos de pago del correo |
| Ventas listas para emitir en el SII | Informativo | Nada: emitir es tuyo |
| Pedidos que esperan sus números de serie | Informativo | Nada: las series las anotas tú |
| Ventas en borrador por confirmar | Informativo | Nada: confirmar es tuyo |

Lo que el asistente haga sigue las mismas reglas de siempre: pagar, firmar, emitir y enviar mensajes
pasan por tu permiso según «Cuándo te pide permiso» (Configuración → Asistente).

## Lo que viene

Avisos de Windows cuando NÚCLEO está minimizado, pendientes del banco y de la cobranza, y los
recordatorios para crecer y cuidar a los clientes.
