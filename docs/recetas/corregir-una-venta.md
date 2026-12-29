# Receta: corregir una venta o factura que aún no se envía al SII

Para cuando una venta ya confirmada tiene un error (descripción, series, cantidad, precio, OC, forma de pago) y su factura todavía no llega al SII.

## Cuándo se puede

| Situación | ¿Se corrige con «Corregir»? |
|---|---|
| Venta confirmada, pendiente de documentación | Sí |
| Factura timbrada en NÚCLEO pero **no enviada** al SII | Sí: la factura se descarta y su folio se usa en la próxima |
| Venta al contado (cobro registrado al confirmar) | Sí: el cobro se anula y se registra otra vez al confirmar |
| Factura **ya enviada** al SII (enviada, aceptada o con reparos) | No: nota de crédito |
| Documentada con un documento emitido fuera de NÚCLEO | No: ese documento existe; nota de crédito |
| Venta a crédito con abonos registrados | No: primero anular los abonos |
| Cobro conciliado con el banco | No: primero desconciliar |
| Venta histórica (importada) | No |

## Si la factura ya está en el SII: nota de crédito

1. La nota se emite en el SII (en el portal, o desde NÚCLEO si facturas con NÚCLEO). Eso lo hace la persona.
2. En NÚCLEO se registra. Hay tres caminos:
   - Vender avisa «Hay N notas de crédito sin registrar» después de importar el Registro de Ventas del
     mes: **Revisar** → **Registrar** en cada una.
   - En la venta: **Anular** → anota el número y la fecha de la nota. Si corrige solo una parte, anota
     también su monto.
   - Con Claude: `notas_credito` muestra las que faltan con la llamada lista;
     `registrar_nota_credito {folio, fecha, factura}` (y `monto` si es por menos) después del «sí».
3. Por el total: la factura queda anulada con su historial, deja de deberse y vuelve a bodega lo que
   sacó. Por menos: bajan la venta y la deuda; si ya estaba pagada, la diferencia queda a favor del
   cliente. El IVA y las ventas bajan en el mes de la nota.

Una venta **sin** factura ni boleta que se registró por error se anula con `anular_venta {venta, motivo}`.

`notas_credito` lista también las emitidas con NÚCLEO, sin importar el Registro de Ventas. Mientras el
SII no la acepta, la nota aparece pero no se registra. Si la venta ya estaba anulada en NÚCLEO, la nota
se enlaza sola.

## Si la venta tenía cobros: qué pasa con ese dinero

Al anular una venta pagada (o al registrar una nota de crédito sobre ella), NÚCLEO pregunta. **Lo decide
la persona:** el agente se lo pregunta y no lo supone.

| Qué pasó | En la pantalla | Con Claude (`cobros`) |
|---|---|---|
| La venta se hizo de nuevo con otro número | «Paga otra venta» | `otra_venta` + `otra_venta: VEN-…` |
| El cliente lo usará en su próxima compra | «Queda a favor del cliente» | `a_favor` |
| Hay que devolvérselo | «Se lo voy a devolver» | `devolver` |
| El cobro se anotó y nunca llegó | «Ese dinero nunca llegó» | `anular` |

Lo que queda sin venta se ve en **Vender → Ver saldos** (Claude: `saldos_cliente`). Desde ahí:

- **Pagar una venta** con el saldo: `usar_saldo_cliente {venta, accion: "aplicar", otra_venta}`.
- **Anotar la devolución** cuando la persona ya transfirió: `usar_saldo_cliente {venta, accion:
  "devolver", fecha, cuenta}`. NÚCLEO la anota; nunca mueve el dinero.
- **Cambiar lo decidido**, o decidir por una venta anulada hace tiempo cuyo dinero sí llegó:
  `usar_saldo_cliente {venta, accion: "decidir", cobros}`. En la pantalla: la venta anulada →
  «Cambiar qué pasa con el dinero».

## Encontrar una venta anulada

Vender → pestaña **Anuladas**, o buscar su número exacto. Con Claude: `ver_venta` con el número, el
folio de la factura («603», «boleta 12») o el de la nota de crédito («NC 27»); `listar_ventas {vista:
"anuladas"}` para verlas todas.

## En la pantalla

1. Abrir la venta (Vender → la venta) y presionar **Corregir**.
2. Escribir qué se corrige (queda en la auditoría) → **Volver a borrador y corregir**.
3. Se abre el editor con la venta en borrador, con su mismo número. Cambiar lo necesario y guardar.
4. **Venta efectuada** para confirmarla otra vez (misma forma de pago). Queda pendiente de documentación.
5. **Emitir en el SII**.

Qué pasa por dentro: el stock vuelve a bodega con un movimiento de ajuste y sale otra vez al confirmar; las reservas por despachar se liberan; el vencimiento anterior queda anulado y se crea uno nuevo; series y envíos siguen en la venta. Nada se borra: todo queda en el historial de la venta.

## Con Claude

`corregir_venta` hace todo en una llamada y confirma otra vez igual que antes:

- `venta`: VEN-000032 (o el folio).
- `motivo`: qué se corrige.
- `detalles`: `[{linea: 1, detalle: ""}]` cambia solo la descripción extendida de esa línea. Vacío = sin descripción: al emitir, NÚCLEO pone las series de la venta.
- `lineas`, `referencias`, `notas`, `fecha`: reemplazan lo que había (lo que no se indica queda igual).
- `confirmar: false` la deja en borrador.

Emitir sigue siendo de la persona.

## Series en la descripción

NÚCLEO escribe las series anotadas en la venta así: la primera completa y la continuidad sin los primeros 8 caracteres ni ceros a la izquierda, de menor a mayor:

`N° de serie: EFX26A100201, 214, 233, 295, 303, …, 477, 479.`

Por eso conviene **no escribir las series a mano** en la descripción: se anotan con `registrar_series` (o en la ficha de la venta) y salen solas al emitir. Si la descripción ya nombra una serie completa, NÚCLEO no las repite.
