# Receta: la pasada diaria (pasos 1 a 6)

> Regla del dueño (11-12-2026): se hace **todos los días** y el agente la ofrece sin que se la pidan.
> Va antes que cualquier otro avance. Todo en NÚCLEO y en el Navegador de NÚCLEO: ningún otro
> navegador y **sin tomar el control del computador** (ni pantalla, ni teclado, ni ratón). Los correos
> salen de NÚCLEO y los WhatsApp se leen y se responden en el Navegador de NÚCLEO.

## Con el asistente de NÚCLEO: un botón

**Asistente → «Pasada completa»** (o decirle «haz la pasada completa»). NÚCLEO recorre las partes que
el negocio tiene conectadas, en este orden: estado del negocio, tiendas, correos, WhatsApp, banco,
tarjetas, pedidos, envíos, documentos del SII, inventario y —si el negocio dijo a quién buscar— clientes
nuevos. Puede hacerse sola a una hora fija (`turnos-de-los-especialistas.md`). No hay que explicarle nada: si alguna vez se le explica
cómo se quiere, guarda ese paso a paso y lo sigue siempre (Asistente → Memoria → «Cómo hacer cada
trabajo» → Pasada completa).

- Mientras corre no envía, no registra dinero y no emite. Todo lo que haría queda como **propuesta**.
- Al terminar entrega: un resumen con lo urgente; en **azul**, lo que necesita tu ayuda (se le contesta
  ahí mismo); cada respuesta a un cliente con su texto para corregir y enviar; cobros, documentos y
  envíos listos para aprobar; y en **amarillo** los pedidos por despachar con sus series, con Mercado
  Público aparte.
- También se le puede decir «haz la 1 y la 3», «descarta la 2» o «en la 4 cambia…».
- Si faltaba «Autorizar por hoy», se autoriza y se pulsa **«Revisar lo que faltó»**: no repite lo demás.
  Si se detuvo o se cerró NÚCLEO, **«Seguir»** parte donde quedó.
- Las pasadas anteriores están en Asistente → Memoria → Pasadas.

Lo que sigue es la pasada paso a paso, para Claude o para hacerla a mano.

## Antes de partir (lo hace la persona, una vez al día)

Configuración → Integraciones → Navegador → **«Autorizar por hoy»** en BCI Pyme, Transbank y
Bluexpress. Sin ese permiso el agente no entra a esos tres sitios y lo dice al inicio, no al final.

## El orden

**Primero, una sola consulta:** `pasada_del_dia` entrega juntos los pedidos por su siguiente paso, la
bandeja de entrada ya ordenada (pagos recibidos con la venta con que calzan, courier, correos de
clientes) y los WhatsApp sin leer. Lo de la tabla es lo que esa consulta no trae o lo que sigue
después (ver `flujos-web-y-respuestas.md`).

| Paso | Qué se revisa | Dónde | Con qué |
|---|---|---|---|
| 1 | Pedidos, correo (todas las casillas que NÚCLEO lee) y WhatsApp | NÚCLEO | `pasada_del_dia` |
| 1 | Tienda web | WooCommerce | `sincronizar_woocommerce` |
| 1 | Mercado Libre | Portal de vendedores en el Navegador | `mercadolibre-revision-ventas.md` |
| 2 | Avisos de transferencia | Ya vienen en `pasada_del_dia` («PAGOS RECIBIDOS») | `registrar_cobro` si calza con una sola venta |
| 2 | Cartola | BCI Pyme | `web_ingresar`, «Mis Movimientos», `registrar_movimientos_banco`, `conciliacion_banco` |
| 2 | Abonos de tarjetas | Transbank | `web_ingresar {acceso: "Transbank"}` |
| 2 | Cobros de Mercado Libre | Detalle de cada venta | Sección «Cobro» |
| 3 | Pedidos encontrados y pagados | NÚCLEO | Cliente completo (`consultar_rut`), venta en borrador o confirmada |
| 4 | Envíos | `mesa_pedidos {paso: "enviar"}` + Bluexpress | `ejecutar_flujo_web` si existe el flujo; si no, `bluexpress-envio-unitario.md` y se graba |
| 5 | Facturas | `mesa_pedidos {paso: "emitir"}` | Series anotadas, la persona timbra, el agente envía al SII |
| 6 | Avisos al cliente | `mesa_pedidos {paso: "avisar"}` | `aviso_pedido` → `avisar_pedido` (correo con OT y factura) y el texto de WhatsApp |

## Paso 1 — Revisar (solo mirar)

- **Correos.** `correo_bandeja` (o `pasada_del_dia`) ya los entrega ordenados y dice cuáles **ya se
  respondieron** (los cruza con lo enviado desde todas las casillas, NÚCLEO incluido: esos no se tocan). El que
  dice «OJO: se le escribió…» puede estar contestado con ese otro correo: se mira antes de proponer una respuesta. Para contestar uno, `contexto_cliente`
  con su número trae en una llamada el mensaje, el hilo, la ficha, sus ventas con factura y seguimiento,
  los productos que nombra y cómo ha respondido antes el negocio; se abre con
  `correo_leer` solo el que haga falta (para encontrar uno: `correo_bandeja` con `buscar`, `de` o `asunto`). De cada correo de cliente sale una de estas cosas: un pedido u orden de compra, un pago, una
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
  Pago, depósitos). Lo que llega de Mercado Pago o Transbank es un **traspaso** desde su cuenta de
  canal, no una venta. Lo que se transfiere a la cuenta del dueño es un **traspaso** a la cuenta por
  rendir («Pagos de Nicolás por la empresa»), no un gasto: el gasto es cada pago que él hace desde ahí.
- `registrar_movimientos_banco` dice qué concilió solo y con qué: revísalo. `conciliacion_banco`
  entrega la acción completa de cada sugerencia; se muestra la lista y se registra con el «sí».
- **Notas de crédito.** Si la pasada dice «sin registrar», `notas_credito` muestra qué factura corrige
  cada una; se registran con `registrar_nota_credito` después del «sí» del dueño.
- En el banco no se pulsa nada que mueva dinero.

## Paso 3 — Ventas y cotizaciones

- Pedido pagado: cliente con todos los datos del SII, venta con el documento que corresponde y la
  orden de compra en referencias.
- Cotización pedida: `crear_cotizacion` + `emitir_cotizacion` (sigue sola la numeración de la
  carpeta) y borrador de respuesta en Titan con el PDF adjunto. Condición de pago: contado; crédito a
  30 días solo con evaluación (carpeta tributaria, vigencia, anotaciones marginales, poderes, Dicom).

## Paso 4 — Envíos

Mesa de pedidos → «Crear el envío». Origen Brown Sur 306, Ñuñoa; Punto Blue Express Market Plaza
Ñuñoa; talla S hasta 16 equipos y M desde 17; «no contiene mercancías peligrosas»; el medio
de pago y el cupón, según la memoria del negocio. El agente llena y se detiene antes de pagar: muestra destinatario, dirección, talla y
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
