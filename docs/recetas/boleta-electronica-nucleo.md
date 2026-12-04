# Receta: boleta electrónica emitida por NÚCLEO (39 y 41)

> D-BOL-01 (04-12-2026). Reemplaza el uso de e-Boleta del SII (`boleta-electronica-sii.md`) cuando la
> empresa queda autorizada para emitir boletas con NÚCLEO. Mientras tanto, e-Boleta sigue sirviendo.

## Qué cambia respecto de la factura

| | Factura (33/34) | Boleta (39/41) |
|---|---|---|
| Precios de las líneas | Netos | **Con IVA incluido** (NÚCLEO los calcula con la tasa del negocio) |
| Receptor | Obligatorio, con giro y dirección | Opcional; sin cliente va el genérico **66.666.666-6** |
| Sobre | `EnvioDTE` (SOAP, `maullin`/`palena`) | `EnvioBOLETA` por el **servicio REST de boletas**: token en `apicert.sii.cl` / `api.sii.cl`, subida en `pangal.sii.cl` / `rahue.sii.cl` |
| Estado | `QueryEstUp` | `GET …/boleta.electronica.envio/{rut}-{dv}-{trackid}` (JSON) |
| Libro de ventas | Sí | No (el SII recibe cada boleta) |
| Resumen diario (RVD/RCOF) | — | No obligatorio desde el 01-08-2022 (Res. Ex. SII N° 53 de 2022) |
| Cedible | Sí | No |

Las boletas no se mezclan con facturas en un mismo envío: NÚCLEO lo impide.

## Requisitos

1. La empresa autorizada por el SII para emitir boletas electrónicas **con su propio sistema**. Data
   Logger tiene la 39 autorizada desde 2021 a través del sistema gratuito del SII (código 890); falta
   confirmar si el SII le exige el set de certificación de boletas para emitir con NÚCLEO (ver abajo).
2. Folios de boleta (CAF tipo 39, o 41 para exentas) pedidos en el SII y cargados en Configuración →
   Facturación SII → Folios.
3. Permiso «Marcar ventas como documentadas» para emitir.

## Pasos (venta en el local o por la tienda)

1. Ventas → Nueva venta → **Boleta** (o un pedido de la tienda con boleta). Cliente opcional.
2. Confirmar la venta (cobro y stock como siempre).
3. **«Emitir en el SII»**: la ventana llega como «Boleta electrónica» con los precios con IVA y, sin
   cliente, el receptor vacío (66.666.666-6). Revisar y «Timbrar y firmar»: NÚCLEO la timbra y la
   envía por el servicio de boletas. Irreversible.
4. Consultar el estado (Facturación SII → Documentos). Guardar el PDF y entregarlo al cliente.

## Certificación de boletas (si el SII la exige)

Según fuentes de terceros, el set de boletas es más liviano que el de facturas: un set de casos
(5 a 10 boletas en un solo envío, con la referencia `SET` / `CASO-n`), sin simulación ni intercambio,
y la declaración de cumplimiento del representante legal. Se hace en certificación (`maullin`):

1. Pedir folios de boleta (39) de certificación.
2. En NÚCLEO, Configuración → Facturación SII → Certificación, cargar el CAF de certificación.
3. Emitir cada caso con «Nuevo documento» → Boleta electrónica, con la referencia `SET` y razón
   `CASO-n`, y enviarlas juntas.
4. Revisar el estado y seguir las instrucciones del SII; luego volver a Producción.

Lo que el SII pida y no esté aquí se anota en esta receta la primera vez.
