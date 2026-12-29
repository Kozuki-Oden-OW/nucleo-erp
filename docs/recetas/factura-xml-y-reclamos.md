# Receta: que la factura le llegue al cliente, y qué hacer si la reclama

Enviar la factura al SII **no** se la entrega al cliente. Su sistema la recibe por correo, como XML, en
una casilla que tiene solo para eso (la «casilla de intercambio»). El PDF no la reemplaza.

Los organismos del Estado reciben con el gestor de documentos de DIPRES, que **reclama solo en el SII**
la factura que no llega a su casilla dentro de 72 horas desde que el SII la valida, la que no cita la
orden de compra (código 801, el número tal cual, sin espacios) y la de una orden no aceptada en Mercado
Público. Se factura a crédito, no al contado. Fuente: [instrucciones del SGDTE publicadas por
SENCE](https://sence.gob.cl/sites/default/files/noticias-files/instrucciones-generales-de-sgdte.pdf).
Una factura reclamada no se paga.

## 1. Anotar la casilla (una vez por cliente)

1. Buscarla en la orden de compra (viene en las observaciones o en los datos de facturación) o en los
   correos del cliente. Un servicio puede pedir dos: la suya y la central. No inventarla ni usar el
   correo de una persona.
2. `actualizar_cliente {cliente: RUT, casilla_xml: "a@casilla.cl, b@casilla.cl"}`. En pantalla: ficha del
   cliente → «Casilla para el XML de las facturas».

Desde ahí NÚCLEO envía automáticamente el XML de cada factura y nota, apenas el SII la acepta, dentro del horario de
envío del negocio. Tiene que estar abierto.

## 2. Revisar que haya llegado

- `listar_documentos_sii` dice por documento: «XML enviado el … a …», «FALTA enviar el XML» o
  «RECLAMADA por el cliente».
- `consultar_estado_sii {documento: "33-120"}` además pregunta al SII si el cliente la reclamó. NÚCLEO
  también lo revisa solo cada pocas horas y avisa.
- Si falta y no está reclamada: `enviar_xml_cliente {documentos: ["33-120"], para: "a@casilla.cl"}`. La
  casilla queda en la ficha. En pantalla: Configuración → Facturación SII → «Enviar el XML al cliente».
- Si el cliente dice que no la tiene, primero mirar si está reclamada. **Sin reclamo basta con enviar el
  XML: no hay que anular nada.**

## 3. Rehacer una factura reclamada

Todo con el «sí» de la persona: son dos documentos que no se deshacen.

1. **Antes de timbrar, dejar anotada la casilla** (§1). Si no, la factura nueva se reclama por lo mismo.
2. `ver_venta` de la factura: receptor, líneas, referencias, forma de pago y si nació de una guía.
   Revisar que la orden de compra esté citada como «801».
3. Mostrar a la persona la nota de crédito y la factura nueva completas, y esperar su «sí».
4. Nota de crédito: `emitir_documento_sii` tipo 61, con las mismas líneas y el mismo total, y la
   referencia a la factura (tipo 33, folio, fecha, código 1).
5. `enviar_documentos_sii` con la nota (la persona aprueba el aviso) y `consultar_estado_sii`.
6. Aceptada la nota: `registrar_nota_credito {factura, folio, fecha}`. La venta queda anulada. Si la
   mercadería salió con una guía, el stock no cambia y la guía queda libre para facturarse otra vez.
7. Factura nueva: si había guía, `facturar_guia {guia, forma_pago: "credito", dias_credito}` (copia
   cliente, líneas, series y orden de compra, y no descuenta stock). Si no, una venta nueva igual.
   Después `borrador_venta_sii`, comparar con la anterior, y `emitir_venta_sii` con `confirmar: true`.
8. `enviar_documentos_sii` y `consultar_estado_sii`. Al aceptarse, el PDF y el XML quedan en la carpeta
   de facturas, y el XML sale a la casilla. Comprobarlo en `listar_documentos_sii`.
9. Avisarle al cliente los folios nuevos con el PDF.

## Si algo no sale

- «el cliente no tiene casilla anotada»: §1.
- «todavía no está aceptada por el SII»: esperar unos minutos y consultar el estado.
- El correo falló: NÚCLEO reintenta solo a la media hora. Si sigue, revisar la casilla y el correo de la
  empresa.
- «no se pudo consultar si los clientes aceptaron o reclamaron»: el SII no respondió; se ve también en el
  Registro de Ventas del SII, columna «Fecha Reclamo».
