# Receta: Mesa de pedidos (de la venta al aviso al cliente)

> Para el dueño y para el agente (Claude con la extensión de NÚCLEO, 0.19.0 o posterior). Escrita el
> 08-12-2026. Objetivo: que ningún pedido se quede a medio camino. Cada venta pasa por seis pasos, que
> la Mesa muestra en una sola fila: **venta confirmada → pago → envío → series → factura → aviso al
> cliente**.

## Dónde está

Menú **Mesa de pedidos**, debajo de Vender. Muestra las ventas de los últimos 7, 30 o 90 días:

- **Por hacer**: pedidos con algún paso pendiente (la pestaña de entrada).
- **Listos**: todo hecho.
- **Todos**.

Cada fila trae el pedido (número de venta y, debajo, «pedido web N° …» u «OC …»), el cliente con sus
productos («10 x RC-51H») y el total, los seis pasos en fichas y el botón de la **siguiente acción**.
Las fichas se ven **verdes** si el paso está hecho, **ámbar** si está pendiente y **grises** si no
aplica (por ejemplo, series en un producto que nunca se vendió con serie).

## Los seis pasos y cuándo están hechos

| Paso | Hecho cuando… | Si falta, la Mesa ofrece… |
|---|---|---|
| Venta | La venta está confirmada (no es borrador) | «Confirmar la venta»: abre la venta |
| Pago | Está pagada. **A crédito no frena el pedido**: se muestra «A crédito · vence dd-mm» | «Registrar el pago»: abre la venta |
| Envío | Tiene envío con N° de OT, o **retira en bodega**, o ya se entregó. Cuando el cliente ya pasó a buscar su pedido, abre el envío y márcalo **Retirado bodega**: queda en verde en Envíos y aquí | «Crear envío» (abre la venta) o «Retira» |
| Series | Tiene anotadas tantas series como unidades de productos que se venden con serie. En ventas de Mercado Libre no se piden, salvo que se active en Reglas de despacho | «Anotar las series»: abre la venta |
| Factura | Tiene su documento del SII emitido (o anotado como documentada). Una venta Full no lo espera: la emite Mercado Libre | «Emitir en el SII»: abre la venta |
| Aviso | Se envió el correo de despacho, se anotó un aviso por WhatsApp o el cliente ya recibió | «Avisar» |

Un producto «se vende con serie» si alguna vez se registró una serie suya en NÚCLEO.

## Avisar al cliente

**Uno por uno.** «Avisar» abre el aviso armado con la plantilla de despacho, o con la de retiro si
retira en bodega:

- **Correo**: para (el del cliente; se puede cambiar), asunto y texto con el N° de orden de transporte,
  el enlace de seguimiento de Bluexpress, los productos y el destino. **La factura va adjunta** («Factura
  567.pdf»), en el mismo PDF que se guarda con «Guardar PDF». «Enviar correo» la envía desde la casilla
  de la empresa.
- **WhatsApp**: el texto corto con la OT y el enlace. «Copiar», o «Abrir en WhatsApp Web», que lo abre
  en el Navegador de NÚCLEO con el mensaje escrito: lo envía la persona allá. Después, «Ya lo avisé por
  WhatsApp» deja el pedido listo.

**Programado.** En el aviso, «Enviar más tarde» → día y hora → «Programar envío». NÚCLEO guarda el
correo tal como se revisó (texto y factura) y lo envía solo a esa hora desde la casilla de la empresa,
**aunque la pantalla esté bloqueada**, siempre que NÚCLEO esté abierto con el negocio. Si estuvo
cerrado, sale apenas se abre (hasta 24 horas después; si no, queda «vencido» y no sale). «Programados»
(arriba en la Mesa) muestra los pendientes y los ya resueltos, y permite cancelar. Un aviso programado
ya cuenta como hecho en la Mesa.

**Por lote.** Se marcan las casillas de los pedidos por avisar (o «Elegir los N por avisar») y se usa
«Avisar a N». La Mesa muestra la lista (cliente, correo, OT y factura) y, con la confirmación, envía
cada correo con su factura (o los programa: «Enviar más tarde» con día y hora). Al final dice cuáles salieron y cuáles no (por ejemplo, un cliente sin
correo).

Las plantillas se cambian en Configuración → Integraciones → Correo → Plantillas («Despacho» y «Retiro
en bodega»). Campos: `{cliente} {pedido} {courier} {seguimiento} {enlace} {productos} {destino}
{factura} {firma}`.

## Lo que hace el agente (Claude)

| Pide el dueño | El agente |
|---|---|
| «¿Qué falta con los pedidos?» | `mesa_pedidos` y responde por siguiente paso: qué cobrar, enviar, pedir series, emitir y avisar |
| «Avisa a Ruta Ejemplo» | `aviso_pedido`, le muestra el correo y el WhatsApp, y con su «sí» usa `avisar_pedido` |
| «Prográmalos para mañana 8:37» | `avisar_pedido` con `programar` (ej. `2026-12-09T08:37`), uno por pedido; `correos_programados` para revisarlos |
| «Cancela el aviso a Lácteos» | `cancelar_correo_programado` |
| «Ya le avisé por WhatsApp a …» | `marcar_avisado` con `via: whatsapp` |
| «El cliente retira en bodega» | `retira_en_bodega`: queda un solo envío, sin dirección. «Listo para retiro» mientras espera; «Retirado bodega» cuando ya vino |
| «Ese envío está repetido» | `anular_envio` con el motivo |
| «Estas son las series, de la 681 a la 700» | `registrar_series {producto, venta, primera, ultima}`: el paso «series» queda hecho |

Reglas que no cambian:

- **Emitir en el SII, pagar el envío en Bluexpress y enviar los avisos son de la persona.** El agente
  prepara todo y muestra el resumen; envía un aviso solo con el «sí» de la persona para ese texto (y con
  «Permitir que Claude envíe los correos que le pidas» activado).
- WhatsApp: el agente nunca envía solo; propone el texto y la persona lo envía.
- Las facturas en PDF se siguen guardando en `D:\Facturas` (`guardar_pdf_sii`).

## Lo que viene (entregas 2 y 3)

2. **Ronda de revisión y pagos**: NÚCLEO lee correos, WhatsApp, Mercado Libre y WooCommerce, importa los
   abonos de Transbank y la cartola del BCI, y deja en la Mesa los pedidos encontrados y si están pagados.
3. **Envíos Bluexpress desde la Mesa**: armar y pagar los envíos (con la aprobación de la persona) y
   registrar la etiqueta y la OT solos.

## De dónde sale el contacto del aviso

El correo y el teléfono salen, en este orden, de la ficha del cliente, del receptor anotado en la
venta y del envío. Un correo o teléfono **del propio negocio** nunca cuenta como contacto del cliente:
en el formulario del courier se suele anotar el propio para recibir sus avisos, y la Mesa lo descarta.

| Si en la Mesa el pedido aparece | Qué hacer |
|---|---|
| Sin correo | Anotar el correo del contacto en la ficha del cliente (`actualizar_cliente {cliente, correo, contacto}`) y volver a «Avisar» |
| Con el contacto de otra compra del mismo cliente | Anotar el de esta compra en el receptor de la venta o en el envío |

Para una orden de compra de Mercado Público, el contacto es el de la ficha de la OC: sección
«3.- Datos del Contacto para esta Compra» (nombre, cargo, teléfono y correo).
