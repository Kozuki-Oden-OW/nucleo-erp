# Receta: certificar una empresa como emisora electrónica con NÚCLEO (SII, paso a paso)

Lo que se hizo con **FAVOR SpA (78.477.921-1)** entre el 22 y el 28-11-2026, anotado para repetirlo con
**Data Logger Chile SpA** y con cualquier otra empresa. Plan general y diseño técnico en
`docs/SII_FACTURACION_PROPIA.md`. Todo lo que es sitio web se hace en el **Navegador de NÚCLEO**.

## Antes de empezar

- En NÚCLEO tiene que estar abierta **la empresa que se certifica** (menú «Empresa activa»). Las
  herramientas del SII trabajan sobre la empresa abierta: revisar con `listar_documentos_sii` que diga
  «emisor <empresa>» y «Ambiente: certificación (maullin)» antes de timbrar nada. Al terminar, volver a
  dejar la empresa de trabajo diario.
- Entrar al SII con el certificado digital (lo hace la persona si Windows pide elegirlo). El ambiente de
  certificación es `maullin.sii.cl`; su menú está en
  `https://maullin.sii.cl/cvc/dte/certificacion_dte.html`.
- En Configuración → Facturación SII de esa empresa: giro, actividad económica, dirección y comuna,
  fecha de resolución (en certificación, la de la postulación; número 0), certificado .pfx cargado por
  la persona y folios (CAF) de certificación de cada tipo: 33, 61 y 56.

## Las etapas, en orden

| # | Etapa | Quién | Cómo se sabe que pasó |
|---|---|---|---|
| 0 | Postulación (`maullin.sii.cl/cvc_cgi/dte/pe_ingrut`) y permisos del usuario | Persona | Deja pedir folios y enviar |
| 1 | Set de pruebas (set básico + libros de ventas y compras) | Claude emite, se declara el avance | «REVISADO CONFORME» en cada set |
| 2 | Set de simulación | Claude emite y declara | «SET DE SIMULACION REVISADO CONFORME» |
| 3 | Intercambio de información | Claude baja el set, arma las respuestas y las sube | «Validación archivo … OK» por cada archivo |
| 4 | Documentos impresos (PDF con timbre, máximo 20) | Claude arma y sube | Revisión del SII |
| 5 | Declaración de cumplimiento | Persona (representante legal) | Autorización para emitir |

Ver en qué etapa está la empresa: menú de certificación → «Ver Avance de la Postulación», o «Declarar
Avance de la Postulación» (`https://maullin.sii.cl/cvc_cgi/dte/pe_avance1`) → RUT de la empresa →
«Informar Avance»: la página dice el paso actual y lo que pide.

## 0. Postulación y permisos (lo que falló la primera vez)

- El usuario administrador parte **sin permiso para enviar**: el primer envío volvió «106 Usuario sin
  permiso de envío». En «Mantención de Usuarios» del ambiente de certificación hay que darle: Solicitar
  folios, Anular folios, Firmar documentos, Enviar documentos y Consulta y registro.
- Una empresa que usa el **sistema gratuito del SII** (Data Logger) recibe este aviso al postular: al
  autorizarse «perderá su calidad de usuario activo del Sistema de Facturación SII». Antes de la
  declaración de cumplimiento: respaldar todos los documentos del sistema gratuito (PDF y XML) y tener
  NÚCLEO listo para emitir en producción, porque la empresa no puede quedar sin facturar.
- El SII saca del ambiente de certificación a quien no registra actividad en 6 meses.

## 1. Set de pruebas

1. La persona pide el set en el menú de certificación («Generación de Nuevo Set de Pruebas») y pasa
   los casos.
2. Claude timbra cada caso con `emitir_documento_sii` (referencia tipo `SET` con la razón «CASO
   n-m») y los envía en un sobre con `enviar_documentos_sii`.
3. Libros de ventas y de compras del set: `crear_libro_sii` y `enviar_libro_sii`.
4. Declarar el avance con el número de envío de los documentos y de cada libro.

Errores que ya no hay que repetir:

- **Líneas largas**: el SII rechaza un XML con líneas de más de 4090 caracteres («RSC … Line too
  long»). NÚCLEO ya escribe un elemento por línea.
- **Libros**: que la subida diga «LOK – cuadrado» no basta; la revisión mira el contenido. En el libro
  de ventas los documentos electrónicos van solo en el resumen; en el de compras la factura de compra
  con retención total lleva `MntIVA` y `OtrosImp` código 15. Un libro corregido se manda en **otro
  período**.
- Un documento **rechazado** no quedó registrado en el SII: su folio se reutiliza (NÚCLEO lo hace
  solo). La revisión del set básico tardó varias horas.

## 2. Set de simulación (hecho el 28-11-2026)

**Lo que exige el SII** (texto del formulario de avance; la página pública solo dice «cierto número de
documentos»):

1. Datos de la operación real del contribuyente.
2. **Todos los tipos de documento** que se certifican (33, 61 y 56).
3. Sin documentos con reparos ni rechazos.
4. **Entre 20 y 100 documentos en un mismo envío.**
5. Enviado en el mes actual o el anterior.

**Error cometido:** el primer envío (264709396) tenía 17 documentos; estaba aceptado, pero no cumplía
el mínimo de 20 y no servía. Antes de armar un lote, leer las condiciones en «Declarar Avance».

**Pasos:**

1. `listar_documentos_sii`: confirmar empresa, ambiente y **folios que quedan** de cada tipo. Si no
   alcanzan, pedir más en «Solicitud de Timbraje Electrónico» y cargarlos.
2. Acordar con el dueño los receptores y el tipo de productos o servicios (para FAVOR: servicios de
   software, a Data Logger Chile SpA e Insumos Pardo Sociedad Limitada). Los datos del receptor (RUT,
   razón social, giro de hasta 40 caracteres, dirección, comuna, ciudad) se sacan de una factura real.
3. Timbrar con `emitir_documento_sii` un lote de 24: **18 facturas, 3 notas de crédito y 3 de
   débito**. Variar: una y dos líneas, cantidades y unidades, descuento por línea, descuento global,
   una a crédito con vencimiento, una con referencia a orden de compra (tipo 801).
   - Notas de crédito: una **anula** una factura (código 1, mismas líneas), una **corrige montos**
     (código 3, devuelve una línea) y una **corrige texto** (código 2, una línea sin precio, total $0).
   - Notas de débito: una **anula una nota de crédito** (código 1, referencia tipo 61) y dos
     **corrigen montos** de una factura (código 3: intereses, ajuste de precio).
   - Cada nota referencia el folio y la fecha del documento que corrige, del mismo lote.
4. Enviar **todo en un solo sobre** con `enviar_documentos_sii` (lista completa de «tipo-folio»).
5. Esperar un par de minutos (al principio la consulta responde «-11»: todavía no está procesado) y
   revisar **en la página del SII**, no solo en NÚCLEO: menú de certificación → «Consulta Estado de un
   Envío» → RUT de la empresa e identificador de envío. Tiene que decir «Envío Procesado [EPR]» y, por
   cada tipo, Informados = Aceptados, con **0 rechazados y 0 aceptados con reparo**.
6. Declarar el avance: `https://maullin.sii.cl/cvc_cgi/dte/pe_avance1` → RUT y dígito → «Informar
   Avance» → «N° Envío» y «Fecha Envío» (dd-mm-aaaa, la fecha de Chile) → «Confirmar Revisión».
   La respuesta fue inmediata: **«SET DE SIMULACION REVISADO CONFORME»**.

Resultado de FAVOR: envío **264711136**, 24 informados y 24 aceptados (33: 18, 61: 3, 56: 3), avance
declarado y conforme el 28-11-2026.

## 3. Intercambio de información (hecho el 29-11-2026)

Página: `https://www4.sii.cl/pfeInternet/` (se llega desde «Declarar Avance» → «ETAPA DE INTERCAMBIO»).
La revisión es **automática y en línea**: cada archivo responde «Validación archivo … OK» al subirlo.

1. «Bajar archivo XML de envio de DTE» → RUT de la empresa con guion (`78477921-1`) → «Confirmar
   Empresa» → «Solicitar Archivo XML» → enlace «Archivo de XML». Baja `ENVIO_DTE_<número>.xml` a la
   carpeta de descargas del navegador de **esa empresa** (FAVOR no tenía carpeta propia: quedó en
   `Documentos\NUCLEO ERP Descargas`).
2. `responder_intercambio_sii {ruta}` (sin carpeta) muestra qué trae: un sobre de «EMPRESA DE PRUEBA»
   88.888.888-8 con **2 facturas**, una dirigida a la empresa y otra a **otro RUT**. Respuesta
   correcta: envío recibido conforme; la primera «DTE Recibido OK»; la segunda «DTE No Recibido -
   Error en RUT Receptor». Las firmas de esos documentos de prueba salen como no válidas: es normal.
3. `responder_intercambio_sii {ruta, carpeta, recinto}` firma y guarda tres archivos:
   `1_RecepcionEnvio_…`, `2_ResultadoDTE_…` y `3_EnvioRecibos_…` (recinto usado: «Casa matriz FAVOR
   SPA»).
4. «Subir archivos XML de respuesta de Intercambio» → RUT → «Confirmar Empresa». **El orden de la
   página no es el de los nombres:**
   - Archivo 1, Respuesta de Intercambio → `1_RecepcionEnvio_…`
   - Archivo 2, Recibo de Mercaderías → `3_EnvioRecibos_…`
   - Archivo 3, Resultado Aprobación Comercial → `2_ResultadoDTE_…`
   En cada uno: «Elegir archivo», escribir la ruta completa en el selector de Windows y «Subir».
5. Los tres respondieron OK y el SII pasó a FAVOR al paso **Documentos impresos**.

Lo que costó: el Navegador de NÚCLEO no tiene herramienta para elegir un archivo en una página; se hizo
manejando la ventana y el selector de Windows (control del computador, con permiso del dueño para
NÚCLEO y para su componente WebView2, que es el dueño del selector). Mientras tanto se ocultan las
otras ventanas del computador. **Desde la extensión 0.13.0** se usa `web_subir {elemento, archivo,
carpeta}`, que pone el archivo en el campo sin abrir el selector, y luego `web_clic` en «Subir». Además, si hay dos ventanas de NÚCLEO
abiertas (una por empresa), las herramientas de Claude hablan con la última que se abrió.

## 4. Documentos impresos (etapa actual de FAVOR; pendiente)

Texto del SII: enviar las muestras impresas **en PDF** por «Upload de Muestras Impresas» (www.sii.cl →
Factura Electrónica → Ambiente de certificación y prueba): **todos los documentos del Set de Pruebas y
una muestra de cada tipo de documento de la Simulación**. Antes, leer el «Manual de Muestras Impresas»
(www.sii.cl → Factura Electrónica → Ayudas). Máximo 20 documentos.

- Para FAVOR: set de pruebas 33-9 a 12, 61-7 a 9 y 56-3; simulación 33-17, 61-4 y 56-4.
- Antes: anotar la «Unidad del SII» de la empresa en Facturación SII (va bajo el recuadro rojo; para
  una empresa de Providencia es «PROVIDENCIA», como sale en las facturas del sistema del SII).
- `guardar_pdf_sii {documentos: [...]}` (extensión 0.13.0) deja un PDF por documento en
  `Documentos\NUCLEO ERP Documentos SII` con el nombre `tipo-folio.pdf`: ejemplar tributario y, en
  las facturas, la copia cedible. En la vista de impresión hay un botón «Guardar PDF» que hace lo mismo.
- Subirlos con `web_subir {carpeta: "sii"}` en «Upload de Muestras Impresas» y comparar antes la hoja
  con el manual del SII (pendiente de leer: recuadro, leyendas del timbre, cedible).

## 5. Declaración de cumplimiento (pendiente)

La firma el representante legal en el menú de certificación, cuando las muestras estén aprobadas.

## Lista corta para repetirlo con Data Logger

1. Leer el aviso del sistema gratuito (sección 0) y respaldar antes de la etapa 5.
2. Abrir Data Logger en NÚCLEO y completar Facturación SII (giro, actividad, dirección, resolución,
   certificado).
3. Postular; dar los cinco permisos al usuario; pedir folios de certificación 33, 61 y 56 (al menos
   50, 10 y 10).
4. Set de pruebas y libros; declarar; esperar «REVISADO CONFORME».
5. Simulación: un envío de 20 a 100 documentos con los tres tipos; revisar 0 reparos en la página del
   SII; declarar.
6. Intercambio, muestras y declaración de cumplimiento.
7. En cada envío: confirmar con el dueño, comprobar el estado en el SII y anotar el número de envío en
   `docs/SII_FACTURACION_PROPIA.md`.
