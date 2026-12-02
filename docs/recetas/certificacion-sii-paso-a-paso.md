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
| 4 | Documentos impresos (PDF con timbre, máximo 20) | Claude arma y sube | «Muestras Impresas en revisión» y luego su historia |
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

## 4. Documentos impresos (enviados el 29-11-2026; en revisión del SII)

Texto del SII: enviar las muestras impresas **en PDF** por «Upload de Muestras Impresas»: **todos los
documentos del Set de Pruebas y una muestra de cada tipo de documento de la Simulación, con las copias
cedibles si corresponde**. Máximo 20 archivos.

- Dónde está: `https://www.sii.cl/servicios_online/1039-menu_certificacion-1184.html` → pestaña
  «Opciones para el postulante» → «Upload de muestras impresas» (abre `https://www4.sii.cl/pdfdteInternet/`).
  En la misma lista está «Manual para upload de muestras impresas».
- Para FAVOR: set de pruebas 33-9 a 12, 61-7 a 9 y 56-3; simulación 33-17, 61-4 y 56-4. Son 11
  documentos y 16 archivos (las 5 facturas llevan además su ejemplar cedible).
- Antes: anotar la «Unidad del SII» de la empresa en Facturación SII (va bajo el recuadro rojo; para
  una empresa de Providencia es «PROVIDENCIA»).

### Lo que exige el «Manual de muestras impresas» (versión 4.0, julio 2014), leído el 29-11-2026

| Exigencia del manual | Cómo lo cumple NÚCLEO |
|---|---|
| Solo PDF, **una hoja por archivo y un documento por hoja**, hasta 500 KB (ideal 100 KB) | Un archivo por ejemplar: `33-17.pdf` (tributario) y `33-17-cedible.pdf`; pesan unos 30 KB |
| Hoja entre 21,5 × 11 cm y 21,5 × 33 cm; 0,5 cm de borde sin letras | Carta (21,6 × 27,9 cm), márgenes de 1,3 cm |
| Recuadro arriba a la derecha, rojo o negro (no verde), de 1,5 × 5,5 a 4 × 8 cm, línea de 0,5 a 1 mm, letras de 10 o más en mayúscula y negrita; solo RUT del emisor (con puntos), nombre del documento y N° de folio | Recuadro rojo de 7,2 × 2,7 cm, línea de 0,9 mm, letra 12 negrita |
| Bajo el recuadro, la Dirección Regional o Unidad del SII | «S.I.I. - PROVIDENCIA» (campo «Unidad del SII») |
| Nombres exactos: FACTURA ELECTRÓNICA, FACTURA NO AFECTA O EXENTA ELECTRÓNICA, GUÍA DE DESPACHO ELECTRÓNICA, NOTA DE DÉBITO ELECTRÓNICA, NOTA DE CRÉDITO ELECTRÓNICA | Así salen |
| Arriba a la izquierda: razón social destacada, giro sin abreviar, dirección de la casa matriz con comuna | Así sale |
| Después: fecha de emisión; receptor con razón social, RUT, giro, dirección y comuna | Cuadro del receptor |
| Referencias: tipo de documento en palabras, folio, fecha y motivo | Tabla «Documento de referencia» |
| Descuentos por línea siempre en monto (el porcentaje es opcional); descuento global en monto o porcentaje | «4% · 22.672» por línea; «Descuento global 7%» con su monto |
| Totalizador «Monto exento» si hay ítems exentos; el IVA con su tasa | «Monto exento» e «I.V.A. 19%» |
| Timbre PDF417 **abajo, a 2 cm o más del borde izquierdo**, de 2 × 5 cm a 4 × 9 cm, con blanco alrededor; imagen PNG (lo ideal) o vectores | Vectores, a 2,5 cm del borde, hasta 8,6 × 3,8 cm; se comprobó que se lee de vuelta desde la hoja |
| Bajo el timbre: «Timbre Electrónico SII» (el programa del SII usa ese rótulo para ubicarlo), «Res. N de AAAA» y «Verifique documento: www.sii.cl», letra 6 o más | Así sale; en certificación la resolución es «Res. 0 de 2026» |
| Los datos del documento (RUT, folio, montos) no pueden ir como imagen | Todo es texto |
| **Ejemplar cedible** en facturas, facturas exentas, guías, facturas de compra y liquidaciones: con cuadro de acuse de recibo (Nombre, RUT, Fecha, Recinto, Firma, y el texto de la Ley 19.983) y la palabra «CEDIBLE» abajo a la derecha («CEDIBLE CON SU FACTURA» en guías). No llamarlo «Recibí conforme» | Archivo `-cedible`, con el acuse a la derecha del timbre |
| El acuse de recibo **no** va en el ejemplar tributario; las notas de crédito y débito no llevan acuse ni cedible | Así sale |
| Nota de crédito que corrige giro o texto: en el detalle, «Donde dice… debe decir…» | `guardar_pdf_sii` con `notas: {"61-7": "Donde dice: … Debe decir: …"}` |
| Sin textos de tratos comerciales ni convenios con el cliente | No se agregan |

Al subir, el SII valida en línea: lectura del timbre, que el documento esté recibido, el CAF y la
firma. Después una persona revisa el formato y las aprueba o las observa.

### Pasos en NÚCLEO (hechos con FAVOR el 29-11-2026)

1. Con la empresa abierta: `guardar_pdf_sii {documentos: [...], notas: {"61-7": "Donde dice: … Debe
   decir: …"}}`. Quedan en `Documentos\NUCLEO ERP Documentos SII`, un archivo por ejemplar.
2. En el Navegador de NÚCLEO entrar al SII con el certificado, con destino a la aplicación:
   `https://zeusr.sii.cl/AUT2000/InicioAutenticacion/IngresoRutClave.html?https://www4.sii.cl/pdfdteInternet/`
   → «Ingresar con Certificado Digital». El clic responde «la página no respondió» mientras Windows
   usa el certificado; a los 10 o 15 segundos la página ya es la aplicación.
3. Pestaña «Ingreso de Muestras Impresas». El RUT va **separado**: número en el campo «rut»
   (`78477921`) y dígito en «dv» (`1`); luego el botón «Rut». Aparece la razón social. Lo mismo para
   «Rut Proveedor» (el proveedor del software: con desarrollo propio es la misma empresa) y «Consultar».
4. «Crear» abre la revisión (estado INGRESO, número 1) y la aplicación lista lo que espera: para
   FAVOR, **12 del set de pruebas** (cada factura con TRIBUTARIA y CEDIBLE, las notas solo
   TRIBUTARIA) y **4 de la simulación** (factura tributaria y cedible, nota de crédito y nota de
   débito). Si se sale y se vuelve a entrar, el paso 3 recupera la revisión.
5. Los PDF se entregan en la zona «Arrastre Archivos Aquí» (no hay campo de archivo a la vista):
   `web_subir {zona: "Arrastre Archivos Aquí", archivos: [...], carpeta: "sii"}`. Conviene subir uno,
   leer la página y después el resto en tandas de 7 u 8. Cada archivo pasa de «Para Subir» a
   «100 · Procesado» en unos segundos y la aplicación le pone el identificador de su casilla: lee el
   timbre y sabe sola qué documento y qué ejemplar es (no hay que elegir nada).
6. Con los 16 procesados se activa «Enviar al SII». Al pulsarlo: «Muestra impresas enviadas al SII
   para su revisión». En la pestaña «Muestras Impresas en revisión» queda la fila de la empresa con
   la fecha y hora de envío. El resultado de la revisión se ve ahí y en «Historia Revisión de
   Muestras Impresas». (En esa pestaña hay un botón «Aprobar» que es del funcionario: no se toca.)

Resultado de FAVOR: revisión N° 1 **enviada el 29-11-2026 a las 15:31**, con los 16 archivos
procesados. Queda esperar la revisión del SII.

### Lo que costó y ya está resuelto en NÚCLEO

- **La aplicación quedaba en blanco.** No era el navegador «no reconocido»: la ventana de NÚCLEO
  trae un objeto propio llamado `ipc` y el código de esa aplicación declara una función con el mismo
  nombre («Identifier 'ipc' has already been declared»). NÚCLEO le cambia el nombre antes de que
  corra. Se ve en `web_leer {diagnostico: true}`: «3 bloques con «ipc» renombrado» y sin errores.
- **El primer arreglo no actuaba en el sitio real** porque esa aplicación crea un marco vacío y lo
  lleva de inmediato a su documento: el navegador reutiliza la ventana y el guion de NÚCLEO no
  vuelve a correr. La prueba ahora reproduce ese caso exacto.
- **No había forma de entregar archivos a una zona de arrastre**: `web_subir` ahora los suelta.
- El diagnóstico dice qué compilación de NÚCLEO está instalada: revisarlo antes de concluir que un
  arreglo «no funcionó».
- Las columnas «Timbre?», «Caf?», «Ted?» y «Validacion?» de la lista son íconos y la lectura de la
  página no los muestra. La señal de que el SII leyó cada timbre es que le asigna su casilla (y, en
  la simulación, que aparece el folio, que antes estaba vacío).

## 5. Declaración de cumplimiento (hecha el 30-11-2026)

El 30-11-2026 el SII informó en «Declarar Avance» que FAVOR SpA «ha finalizado con la certificación» (las
16 muestras impresas quedaron aprobadas) y el representante legal hizo la declaración ese mismo día.

Camino: `https://www.sii.cl/servicios_online/1039-menu_certificacion-1184.html` → «Opciones para el
postulante» → «Declarar cumplimiento de requisitos» (`https://maullin.sii.cl/cvc_cgi/dte/pe_avance7`) →
RUT y dígito → «Confirmar» → aviso para empresas Mipyme (deja el portal gratuito: ya no envía ni recibe
por ahí) → «Continuar con la Declaración» → ocho casillas, una por función declarada (folios, foliación,
respaldo, envío al SII, intercambio, cuadratura, contingencias) → «Confirmar Declaración». Las casillas y
la confirmación son de la persona. La página final dice que la empresa cumplió los requisitos «bajo lo
indicado en la Res. Ex SII N 80 de 2014» y que las casillas de correo y un usuario administrador pasan
solos a producción (FAVOR: contacto SII y administrador contacto@nucleoerp.cl; contacto empresas
facturas@favor.cl).

Antes de declarar: respaldar lo que la empresa tenga en el portal gratuito (FAVOR no tenía emitidos;
tres recibidos, respaldados en XML con el botón de respaldo de «Documentos recibidos»). Los
procedimientos que se declaran están escritos en `docs/PROCEDIMIENTOS_FACTURACION_ELECTRONICA.md`.

### Historia de este paso

La firma el representante legal en el menú de certificación («Declarar cumplimiento de requisitos»,
en «Opciones para el postulante»), cuando las muestras estén aprobadas.

## Segunda empresa: Data Logger Chile SpA (30-11-2026, todo en un día)

Con la receta ya escrita, la postulación, el set de pruebas, la simulación, el intercambio y el envío de
las muestras impresas se hicieron en una tarde. Lo que cambió respecto de FAVOR:

- **Con guías de despacho** la postulación suma dos sets: «Set guía de despacho» (tres casos: traslado
  interno sin precios, venta con despacho del emisor, venta que retira el cliente) y «Libro de guías»
  (caso 2 facturado en el período, caso 3 anulado). `crear_libro_sii` con operación «guia».
- La guía de traslado interno va **sin precios pero con cantidades**; sin cantidad el SII la deja con
  reparo y el formulario de avance no acepta envíos con reparos: se reemite con folio nuevo.
- El archivo del set de pruebas se baja al terminar la postulación («Bajar Set de Pruebas»); trae todos
  los números de atención.
- Los códigos de actividad económica se sacan de Mi SII de la empresa (Datos tributarios): el portal de
  facturación gratuito no los muestra.
- En las muestras impresas, «Rut Proveedor» es quien hizo el software (FAVOR SpA para NÚCLEO).
- La bitácora con los números de envío está en `docs/SII_FACTURACION_PROPIA.md`.

## Antes de declarar: respaldo del portal gratuito

Si la empresa venía emitiendo en el portal gratuito del SII, **antes** de la Declaración de Cumplimiento se
bajan todos sus XML (emitidos y recibidos), porque al declarar deja ese portal. Son tandas de 20 documentos
como máximo: emitidos por tramos de folios y recibidos por tramos de fechas, y al final se cuenta lo bajado
contra el total que muestra el portal. El detalle, con los tropiezos, está en
`docs/SII_FACTURACION_PROPIA.md` («Respaldo del portal gratuito del SII antes de declarar»). Data Logger
(01-12-2026): 569 emitidos y 636 recibidos, en `D:\Facturas\Respaldo portal SII Data Logger\`.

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
