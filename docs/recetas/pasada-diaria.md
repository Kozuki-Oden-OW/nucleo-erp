# Receta: la pasada diaria (pasos 1 a 6)

> Regla del dueño (11-12-2026): se hace **todos los días** y el agente la ofrece sin que se la pidan.
> Va antes que cualquier otro avance. Todo en NÚCLEO y en el Navegador de NÚCLEO: ningún otro
> navegador y **sin tomar el control del computador** (ni pantalla, ni teclado, ni ratón). Los correos
> salen de NÚCLEO y los WhatsApp se leen y se responden en el Navegador de NÚCLEO.

## Antes de partir (lo hace la persona, una vez al día)

Configuración → Integraciones → Navegador → **«Autorizar por hoy»** en BCI Pyme, Transbank y
Bluexpress. Sin ese permiso el agente no entra a esos tres sitios y lo dice al inicio, no al final.

## El orden

| Paso | Qué se revisa | Dónde | Con qué |
|---|---|---|---|
| 1 | Correos (4 casillas) | Titan | `revisar_bandeja` (2 días, sin la etiqueta «Procesado») |
| 1 | WhatsApp | WhatsApp Web en el Navegador de NÚCLEO (ya vinculado) | `whatsapp_chats`; `whatsapp_leer` para el hilo de un chat |
| 1 | Tienda web | WooCommerce | `sincronizar_woocommerce` |
| 1 | Mercado Libre | Portal de vendedores en el Navegador | `mercadolibre-revision-ventas.md` |
| 2 | Avisos de transferencia | Titan | `avisos_pago` desde la última pasada |
| 2 | Cartola | BCI Pyme | `web_ingresar`, «Mis Movimientos», `registrar_movimientos_banco`, `conciliacion_banco` |
| 2 | Abonos de tarjetas | Transbank | `web_ingresar {acceso: "Transbank"}` |
| 2 | Cobros de Mercado Libre | Detalle de cada venta | Sección «Cobro» |
| 3 | Pedidos encontrados y pagados | NÚCLEO | Cliente completo (`consultar_rut`), venta en borrador o confirmada |
| 4 | Envíos | Mesa de pedidos + Bluexpress | `mesa_pedidos`, `bluexpress-envio-unitario.md` |
| 5 | Facturas | NÚCLEO | Series anotadas, la persona timbra, el agente envía al SII |
| 6 | Avisos al cliente | NÚCLEO | `aviso_pedido` → `avisar_pedido` (correo con OT y factura) y el texto de WhatsApp |

## Paso 1 — Revisar (solo mirar)

- **Correos.** De cada correo sale una de estas cosas: un pedido u orden de compra, un pago, una
  cotización pedida, una consulta por un despacho o por una factura. Nada se marca como leído.
- **WhatsApp.** `whatsapp_chats` entrega la lista sin abrir nada. Un chat **con mensajes sin leer**
  no se abre (abrirlo lo marca como leído): `whatsapp_leer` entrega lo que se ve desde la lista y solo
  lo abre con `marcar_leido=true`, cuando el dueño lo pidió. Uno ya leído se abre para ver el hilo.
  No se abren chats personales (el dueño los excluye en Configuración → Integraciones → WhatsApp).
- **WooCommerce.** `sincronizar_woocommerce` trae los pedidos pagados y no duplica.
- **Mercado Libre.** Solo se abren las ventas que NÚCLEO no tiene o que cambiaron. La que tiene
  «Etiqueta lista para imprimir» se informa con su hora límite de despacho.

## Paso 2 — Pagos

- Un aviso de banco cuyo monto es exactamente lo que falta por cobrar de una venta de ese cliente se
  registra con `registrar_cobro` (fecha del aviso). Lo que no calza exacto se propone y no se registra.
- La cartola del BCI confirma lo anterior y muestra lo que no avisa por correo (Transbank, Mercado
  Pago, depósitos). Los retiros a la cuenta del dueño son gasto «Nicolás».
- En el banco no se pulsa nada que mueva dinero.

## Paso 3 — Ventas y cotizaciones

- Pedido pagado: cliente con todos los datos del SII, venta con el documento que corresponde y la
  orden de compra en referencias.
- Cotización pedida: `crear_cotizacion` + `emitir_cotizacion` (sigue sola la numeración de la
  carpeta) y borrador de respuesta en Titan con el PDF adjunto. Condición de pago: contado; crédito a
  30 días solo con evaluación (carpeta tributaria, vigencia, anotaciones marginales, poderes, Dicom).

## Paso 4 — Envíos

Mesa de pedidos → «Crear el envío». Origen Brown Sur 306, Ñuñoa; Punto Blue Express Market Plaza
Ñuñoa; talla S hasta 16 equipos y M desde 17; «no contiene mercancías peligrosas»; cupón
`VAMOSMIPYME`. El agente llena y se detiene antes de pagar: muestra destinatario, dirección, talla y
total, y paga solo con el «sí» del dueño por cada envío. La etiqueta queda en
`D:\Datalogger spa\Envios` como `blue.<N° de transporte>.pdf` y el envío se registra de inmediato.

## Paso 5 — Facturar

Series anotadas en la venta (NÚCLEO las pone en la descripción). La persona pulsa «Emitir en el
SII»; el agente envía, verifica que el SII acepte y comprueba que el PDF quedó en `D:\Facturas`. Si
la venta es de Mercado Libre, adjunta la factura en el portal.

## Paso 6 — Avisar

Por cada venta con orden de transporte (o retiro) y factura: `aviso_pedido` para ver el texto y
`avisar_pedido` para enviarlo con la factura adjunta. El WhatsApp se propone y, con el «sí» del
dueño, se envía con `whatsapp_enviar` (abre el chat, comprueba que es el del cliente, escribe,
pulsa «Enviar» y comprueba que salió; adjunta el PDF de la cotización si se pide).

A un pedido facturado que todavía no sale se le envía igual la factura, confirmando la dirección de
despacho y preguntando solo lo que falte para la etiqueta (quién recibe, teléfono, envío o retiro).
Antes de preguntar se busca el dato en la venta, en la orden de compra y en los correos del cliente.

## El informe

Corto y en este orden: lo que quedó hecho; lo que necesita un «sí» (pagos, avisos, envíos); lo que
hace la persona (timbrar, autorizar); clientes esperando respuesta, con el borrador ya listo.

## Lo que el agente no hace

Escribir claves, pagar o transferir, timbrar, responder mensajes sin aprobación, aceptar órdenes de
compra en Mercado Público, usar otro navegador, ni tomar el control del computador.
