# Receta: del correo con la orden de compra a la venta

Para que ningún pedido se quede en la bandeja. Lo hace el asistente en la pasada (parte «Correos») o Claude
cuando se lo piden. La venta queda en **borrador** hasta que la persona la confirme.

1. **`contexto_cliente {correo: N}`.** Dice qué orden de compra trae y si **ya tiene su venta**. Si la tiene,
   no se crea otra: se sigue con esa.
2. **`correo_adjunto {correo: N}`.** Guarda el PDF y entrega su texto (también si viene escaneado). Lo leído
   por reconocimiento de imagen se comprueba: RUT, cantidades y totales.
3. **El cliente.** El RUT manda. Si no está, `consultar_rut` trae su razón social y giro, y `crear_cliente`
   lo crea con la dirección, comuna y ciudad de la orden. Si la orden trae una casilla para el XML de las
   facturas, va en `casilla_xml`.
4. **Los productos.** Cada línea se busca por su código o su nombre (`buscar_productos`). Los nombres del
   cliente casi nunca son los tuyos: si hay dos parecidos, se pregunta.
5. **El precio es el de la orden.** Si no es el de tu lista o el de su cotización, o si el total no suma, no
   se corrige por cuenta propia: se deja como pregunta con los dos valores.
6. **`crear_venta_borrador`** con el documento (casi siempre factura; guía si se despacha antes), las líneas,
   la orden en `referencias` (tipo 801, su número tal como viene y su fecha) y la forma de pago que dice la
   orden. Si salió de una cotización, con `cotizacion` se copia de ahí.
7. **La respuesta:** acusa recibo, confirma lo que va y cuándo sale **solo si NÚCLEO lo sabe**. Si falta un
   dato para despachar (dirección, teléfono, quién recibe), se pide en ese mismo correo.
8. Al confirmar la venta entra en la Mesa de pedidos y sigue su camino: cobrar o despachar, series, emitir,
   avisar.

Mercado Público: las órdenes del Estado se aceptan en su portal, y eso lo hace la persona. NÚCLEO solo
prepara la venta con su referencia (`1234-56-SE26`) y revisa que el cliente tenga su casilla para el XML.
