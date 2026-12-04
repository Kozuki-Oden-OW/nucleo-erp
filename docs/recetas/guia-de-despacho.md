# Receta: guía de despacho y su factura

> Para la persona del negocio y para el agente. D-GUIA-01 (04-12-2026).

## Cuándo se usa

Cuando la mercadería sale antes de facturar: el cliente recibe con la guía y la factura se emite
después (al recibir, al llegar la orden de compra o a fin de mes). También para traslados que no
son venta (entre bodegas, a calibración, devoluciones).

## Qué hace NÚCLEO con el stock y el cobro

| Tipo de traslado (como en el SII) | Stock al confirmar la guía | ¿Se factura después? |
|---|---|---|
| 1 Operación constituye venta | Sale | Sí |
| 2 Ventas por efectuar | Sale | Sí |
| 3 Consignaciones | Sale | No (no es venta) |
| 4 Entrega gratuita | Sale | No |
| 5 Traslados internos | No se mueve | No |
| 6 Otros traslados no venta | No se mueve | No |
| 7 Guía de devolución | No se mueve | No |
| 8 Traslado para exportación (no venta) | Sale | No |
| 9 Venta para exportación | Sale | Sí |

- La guía **no genera cobro**: no aparece en «Dinero que te deben».
- La factura de la guía **cobra** (contado o crédito) y **no vuelve a descontar stock**.
- Las series anotadas en la guía salen también en la factura.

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

## Permisos

Confirmar la guía: «Efectuar ventas». Emitir guía y factura al SII: «Marcar ventas como
documentadas» (Configuración → Usuarios y roles → Roles y permisos).

## Para el agente

- Crear la guía: `crear_venta_borrador` con `documento: "guia"` y `tipo_traslado`; luego
  `confirmar_venta` (la forma de pago se ignora en la guía).
- `emitir_venta_sii` sobre la guía arma la guía (52), no una factura.
- La factura de la guía se crea desde la pantalla de la guía («Emitir factura de la guía»); el
  timbre lo hace la persona con «Emitir en el SII».
