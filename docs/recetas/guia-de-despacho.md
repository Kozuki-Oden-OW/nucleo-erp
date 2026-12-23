# Receta: guía de despacho y su factura

> Para la persona del negocio y para el agente. D-GUIA-01 (04-12-2026), D-GUIA-02 (23-12-2026).

## Cuándo se usa

Cuando la mercadería sale antes de facturar: el cliente recibe con la guía y la factura se emite
después (al recibir, al llegar la orden de compra o a fin de mes). También para traslados que no
son venta (entre bodegas, a calibración, devoluciones).

## La guía no es una venta: la venta es su factura

La guía mueve mercadería; la venta (con su IVA, su cobro y su margen) es la factura. Por eso:

- **Ninguna guía entra en los totales de ventas**: Inicio, Resumen, reportes, análisis, metas, IVA
  estimado y contabilidad cuentan la factura, no la guía. Una guía y su factura se cuentan una sola
  vez, el día de la factura. Vale para todo tipo de traslado, también «Otros traslados no venta».
- Lo mismo con una venta anotada con una guía como su documento (guía emitida en otro sistema) y
  con las guías importadas como historial (`GD-…`).
- La guía **no genera cobro**: no aparece en «Dinero que te deben». Si una venta anotada con guía
  tenía un cobro, al facturarla el cobro pasa a ser el de la factura.

## Qué hace NÚCLEO con el stock

La mercadería sale del stock **una sola vez**: con la guía si su tipo de traslado la saca del
negocio, o con la factura si la guía fue un traslado que no la movió.

| Tipo de traslado (como en el SII) | Stock al confirmar la guía | ¿Se factura después? | Stock al facturar |
|---|---|---|---|
| 1 Operación constituye venta | Sale | Sí | No se mueve |
| 2 Ventas por efectuar | Sale | Sí | No se mueve |
| 3 Consignaciones | Sale | Sí, cuando se vende | No se mueve |
| 4 Entrega gratuita | Sale | No | — |
| 5 Traslados internos | No se mueve | No | — |
| 6 Otros traslados no venta | No se mueve | Sí, si después se vende | Sale |
| 7 Guía de devolución | No se mueve | No | — |
| 8 Traslado para exportación (no venta) | Sale | No | — |
| 9 Venta para exportación | Sale | Sí | No se mueve |

- Las series anotadas en la guía salen también en la factura.
- En la **Mesa de pedidos**, la guía y su factura son **un solo pedido**: la factura toma el envío,
  las series y el aviso que se hicieron en la guía. Una guía ya enviada al SII y sin factura muestra
  «Guía de despacho N · falta factura» y su siguiente acción es **«Facturar la guía»**.

## Pasos

1. **Envíos → «Realizar guía de despacho»** (o Ventas → Nueva venta → Guía de despacho).
2. Elige el cliente (el receptor se completa de su ficha), agrega los productos, elige el **Tipo
   Traslado** y completa el transporte si corresponde. Si el cliente mandó orden de compra, anótala
   en Referencias.
3. Guarda y pulsa **«Confirmar guía»**. Si el tipo mueve stock, sale de la bodega.
4. Anota las **series** de los equipos en la guía (tarjeta Series de la venta).
5. Pulsa **«Emitir en el SII»**: la ventana llega como «Guía de despacho» con su tipo de traslado.
   Revisa y pulsa «Timbrar y firmar» (envía al SII). Irreversible: confírmalo antes.
6. Crea el envío (Bluexpress u otro) desde la venta, como siempre.
7. Cuando el cliente recibe: en la guía pulsa **«Emitir factura de la guía»**. Escribe la orden de
   compra si la hay (folio y fecha), elige contado o crédito y pulsa «Crear factura».
8. NÚCLEO abre la factura nueva, ya confirmada, con la referencia a la guía (52, con su folio) y a la
   OC (801). Pulsa **«Emitir en el SII»** para timbrarla y enviarla. Guarda los PDF en la carpeta de
   facturas.

Una guía se factura una sola vez: después, en la guía aparece «Ver factura N°…».

**Si la factura se armó a mano** (Ventas → Nueva venta → Factura, con la guía en Referencias, tipo
52 y su folio), NÚCLEO la une sola a su guía al confirmarla: no vuelve a descontar stock, la guía
queda facturada y no se cuenta dos veces. Igual conviene usar «Emitir factura de la guía», que copia
todo sin volver a digitar.

**Facturas de guía hechas antes como venta suelta.** Al abrir el negocio, NÚCLEO busca las facturas
confirmadas que citan una guía de NÚCLEO del mismo cliente y no están unidas a ella; las une,
devuelve a bodega el stock que la factura descontó otra vez y deja la guía sin cobro propio. Queda
en la auditoría de ambas como «NÚCLEO (reparación)». No toca el SII ni los documentos emitidos. Si la
guía tenía pagos registrados, lo avisa en su historial para revisarlos.

## Permisos

Confirmar la guía: «Efectuar ventas». Emitir guía y factura al SII: «Marcar ventas como
documentadas» (Configuración → Usuarios y roles → Roles y permisos).

## Para el agente

- Crear la guía: `crear_venta_borrador` con `documento: "guia"` y `tipo_traslado`; luego
  `confirmar_venta` (la forma de pago se ignora en la guía).
- `emitir_venta_sii` sobre la guía arma la guía (52), no una factura.
- **Cobrar una guía: siempre `facturar_guia`** (con `guia` = el número de su venta o el folio de la
  guía, y la OC si no está en la guía). Crea la factura unida a la guía y confirmada; después,
  `emitir_venta_sii` con la factura. **No armes la factura de una guía con `crear_venta_borrador`.**
- La guía no es una venta: al contar ventas del mes, de un cliente o de un producto, la guía no
  suma; suma su factura.
- En la Mesa, `mesa_pedidos` con `paso="emitir"` muestra también las guías que esperan su factura
  («Facturar la guía»).
