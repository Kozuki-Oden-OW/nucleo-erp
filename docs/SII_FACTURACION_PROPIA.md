# NÚCLEO ERP — Facturación electrónica propia con el SII

> Estado: **plan aprobado el 2026-11-22** (decisión del dueño: integración propia con el SII, sin
> proveedor intermedio). Cambia la decisión D-F10-01 («NÚCLEO no emite documentos tributarios»): la
> emisión pasa a ser un **módulo opcional**; quien no lo active sigue igual que hoy.

## Por qué así

- Sin costo anual de proveedor: el SII no cobra por sus servicios ni por la certificación. Solo se
  paga el certificado digital (firma electrónica), que ya se usa para entrar al SII.
- Los documentos van directo del computador al SII: nadie más ve los datos («tu empresa, tus datos»).
- Más adelante, NÚCLEO puede inscribirse como software de mercado para otras pymes.

## Quién hace qué

- **FAVOR SpA** (giro servicios informáticos, titular del proyecto NÚCLEO) desarrolla la integración y
  es el **proveedor del software**. En la postulación o en el ambiente de certificación, el «Nombre del
  software» se informa como **NÚCLEO ERP — FAVOR SpA**.
- **Cada empresa emisora se certifica a su nombre** usando NÚCLEO: los sets de pruebas se emiten con el
  RUT de la empresa que va a facturar. La primera es **Data Logger Chile SpA** (ya emisora autorizada,
  no postula de nuevo). FAVOR puede certificarse también como emisora para facturar sus propios
  servicios con NÚCLEO.
- El SII publica una nómina **informativa** de empresas que ofrecen software de facturación («el SII no
  certifica el software de estas empresas»); FAVOR puede pedir aparecer ahí cuando NÚCLEO tenga
  clientes. La acreditación de **proveedor certificado / enrolador fast track** (incorporación
  expedita de clientes; Res. Ex. SII 45/2003, 81/2005 y 2/2007) es una etapa posterior y opcional.
  ([Proveedores y fast track](https://www.sii.cl/factura_electronica/factura_mercado/prov_enrol.htm),
  [nómina informativa](https://www.sii.cl/factura_electronica/factura_mercado/emp_prov_fe.htm))

## Lo que ya sabemos del SII

- **Corrección (22-11-2026, revisado en maullin):** Data Logger usa el **sistema gratuito del SII** y
  **no está inscrito en Postulación** («el contribuyente no está inscrito en Postulación»; pedir folios
  de certificación responde «no está autorizado»). La regla de «no postular de nuevo» del SII vale para
  quien ya postuló alguna vez (software propio o de mercado). Hay que **postular**: sii.cl → Factura
  electrónica → Sistema de facturación de mercado → Inscríbase aquí → Postule aquí
  (`maullin.sii.cl/cvc_cgi/dte/pe_ingrut`), como representante legal con certificado.
- **Aviso del SII al postular desde el sistema gratuito:** «al momento de autorizarse, perderá su calidad
  de usuario activo del Sistema de Facturación SII»; recomienda respaldar los documentos antes de terminar
  la certificación. Según ese texto, el sistema gratuito sigue activo durante las pruebas y el cambio ocurre
  con la autorización final (después de la declaración de cumplimiento). **Pendiente:** confirmarlo con la
  mesa de ayuda del SII antes de postular (el dueño no puede quedar sin facturar). No se envió la postulación.
- Antes de la autorización final: respaldo completo del sistema gratuito (PDF y XML; faltan FE 43–81, FE 519,
  NC 1–3, GD 7–9).
- Quien entra: el **representante legal con certificado digital**; el usuario administrador de DTE
  debe ser empleado de la empresa (el representante puede nombrarse a sí mismo).
- Documentos mínimos a certificar: **factura (33), nota de crédito (61) y nota de débito (56)**.
  Opcionales: guía de despacho (52) y factura exenta (34).
- Etapas: set de pruebas → set de simulación → intercambio de información → muestras de impresión →
  declaración de cumplimiento → registro como emisor con el software propio.
  ([Proceso de certificación](https://www.sii.cl/factura_electronica/factura_mercado/proceso_certificacion.htm))
- **Ojo:** el SII saca del ambiente de certificación a quien no registra actividad en 6 meses. Por eso
  el set de pruebas se pide cuando NÚCLEO ya sabe armar, firmar y enviar documentos (fase 2).
- Boletas electrónicas: certificación aparte, después (set pedido en
  `www4.sii.cl/certBolElectDteInternet/?SET=1`, revisión de 10 a 15 días hábiles, 5 envíos por correo
  y declaración de cumplimiento).

## Fases

| Fase | Qué se construye | Quién | Salida |
|---|---|---|---|
| F0 | Certificado digital vigente del representante (archivo .pfx/.p12 y su clave). Folios (CAF) de prueba descargados del ambiente de certificación | Kozuki | Certificado y CAF de prueba en el computador |
| F1 ✅ | Núcleo técnico en Rust: XML del DTE (encabezado, detalle, referencias, descuentos), timbre electrónico (TED) firmado con la llave del CAF, firma XML del documento y del sobre (EnvioDTE) con el certificado. *Hecho el 22-11-2026 en `crates/nucleo-dte`; el código PDF417 pasa a F5* | Claude | Factura, exenta, guía, NC y sobre validan contra los XSD del SII; firmas verificadas con xmlsec |
| F2 🟡 | Conexión con el SII: semilla → token con el certificado, envío del sobre al ambiente de certificación, consulta del estado (track id), control de folios. *Código listo el 22-11-2026 (`nucleo-app::sii_ops`, Configuración → Facturación SII), probado con un SII simulado. **22-11-2026: semilla → token aceptado por maullin con el certificado de Kozuki (firma XML validada por el SII).** Falta postular (ver arriba) para obtener CAF de certificación y hacer un envío de prueba* | Claude (+ Kozuki carga certificado y CAF) | Un documento de prueba aceptado en certificación |
| F3 🟡 | *22-11-2026: FAVOR SpA (78.477.921-1) postulada; CAF 33 (1–50), 61 (1–10), 56 (1–10). Set básico (atención 5198396) **aceptado por el SII**: envío 264310934 EPR sin reparos (33-9 a 12, 61-7 a 9, 56-3; receptor Data Logger); libro de ventas 264310986 y de compras 264310988 **LOK cuadrados**. Avance declarado el 22-11-2026: los tres «EN REVISIÓN». Antes: envío 264309500 rechazado por permisos (106) y 264309624 por líneas largas (ver «Lecciones»). 23-11-2026: libros corregidos (envíos 264313082 y 264313084). **28-11-2026: set de pruebas aprobado; el SII habilitó la etapa «Simulación».** Set de simulación enviado el 28-11-2026 en un solo envío, **264709396, EPR sin rechazos ni reparos**: 12 facturas (33-1 a 8 y 13 a 16), 3 notas de crédito (61-1 anula la 33-7, 61-2 corrige montos de la 33-3, 61-3 corrige texto de la 33-13) y 2 notas de débito (56-1 corrige montos de la 33-5, 56-2 anula la 61-1), por servicios de software, a Data Logger Chile SpA e Insumos Pardo Sociedad Limitada (receptores elegidos por el dueño). El SII pide «cierto número de documentos con datos representativos», sin mínimo publicado. **Ese envío no servía: el formulario de avance exige de 20 a 100 documentos en un mismo envío** (más: datos reales, todos los tipos certificados, sin reparos ni rechazos, enviado en el mes actual o el anterior). Segundo envío el mismo día, **264711136: 24 documentos (33-17 a 34, 61-4 a 6, 56-4 a 6), 24 aceptados, 0 reparos**, comprobado en «Consulta Estado de un Envío». Avance declarado el 28-11-2026 con ese número: **«SET DE SIMULACION REVISADO CONFORME»** (respuesta inmediata). El SII dejó a FAVOR en el paso **Intercambio de información** (`www4.sii.cl/pfeInternet/`). **29-11-2026: intercambio aprobado** (set `ENVIO_DTE_5209982.xml`; las tres respuestas de NÚCLEO validadas OK en línea). FAVOR quedó en el paso **Documentos impresos**. **29-11-2026, 15:31: muestras impresas enviadas** por «Upload de muestras impresas» (revisión N° 1): 16 PDF de una hoja, 12 del set de pruebas (33-9 a 12 con su cedible, 61-7 a 9, 56-3) y 4 de la simulación (33-17 con su cedible, 61-4, 56-4), todos «Procesado» y reconocidos por su timbre; en revisión del SII. Paso a paso en `docs/recetas/certificacion-sii-paso-a-paso.md`.* Luego: resultado de la revisión y declaración de cumplimiento | Kozuki pide el set, Claude lo emite | Sets aprobados por el SII |
| F4 🟡 | Intercambio: recibir y responder documentos de otro contribuyente (acuse de recibo, aceptación o reclamo). *22-11-2026: listo en código (`nucleo-dte::intercambio`, `nucleo-app::sii_intercambio`, Facturación SII → «Responder un envío recibido», herramienta `responder_intercambio_sii`): lee el EnvioDTE, verifica firmas y firma RecepcionEnvio, ResultadoDTE y EnvioRecibos; validado contra RespuestaEnvioDTE_v10.xsd y EnvioRecibos_v10.xsd. Falta hacerlo con el sobre real del SII cuando habilite la etapa* | Claude | Intercambio aprobado |
| F5 🟡 | PDF de la factura con el timbre (muestras impresas) y declaración de cumplimiento. *22-11-2026: representación impresa lista (`nucleo-dte::timbre` genera el PDF417 nivel 5; `nucleo-app::sii_print` lee el XML firmado; pantalla con ejemplar tributario y cedible). Falta anotar la «Unidad del SII» de FAVOR y subir las muestras cuando el SII habilite la etapa* | Claude arma, Kozuki declara | Autorización para emitir con NÚCLEO |
| F6 🟡 | En NÚCLEO: botón «Emitir en el SII» en cada venta (factura, nota de crédito al anular, guía), folios de producción, PDF guardado en el computador, envío del XML al cliente, venta documentada sola. *22-11-2026: listo el botón en la venta efectuada (`nucleo-app::sii_venta`: borrador desde la venta, no se factura dos veces, venta documentada sola en producción) y la herramienta `emitir_venta_sii`. Falta: nota de crédito al anular, guía desde el despacho, envío del XML y PDF al cliente por correo* | Claude | Emisión real desde NÚCLEO |
| F7 | Boletas electrónicas (certificación aparte) | Ambos | Boletas desde NÚCLEO |

Tiempo estimado: F1–F2 de 3 a 6 semanas de desarrollo; F3–F5 depende de las revisiones del SII
(1 a 3 meses en total).

## Lecciones del primer envío (22-11-2026, FAVOR)

1. **«106 Usuario sin permiso de envío»** (y «el RUT … no está autorizado por la empresa … para consultar»): el
   usuario administrador nombrado en la postulación parte solo con el perfil de administrador. Hay que darle
   los perfiles en **Mantención de usuarios** del ambiente de certificación
   (`www2c.sii.cl/sii-muyd-inter/`, «Actualización de datos del contribuyente», con certificado y verificación
   en dos pasos): Solicitar folios, Anular folios, Firmar documentos, Enviar documentos y Consulta y registro.
   En producción pasa lo mismo con cada empresa: revisarlo antes del primer envío.
2. **«RSC – Rechazado por Error en Schema: (ENV-3-0) CHR-00002: Line too long (4090)»**: el SII no acepta
   líneas de más de 4090 caracteres. NÚCLEO ahora escribe un elemento por línea (firmado así) y parte el
   base64 de la firma en líneas de 76. El detalle del rechazo llega al «mail contacto SII» como
   `DTEMAIL<track>.txt/.xml`.
3. **Libros «CONTENIDO NO CORRESPONDE A LO ESPERADO»** (revisión del avance, 23-11-2026; el set básico quedó
   «REVISADO CONFORME»): aunque la subida respondió «LOK – cuadrado», la revisión los rechazó. Diferencias
   con los ejemplos aceptados por el SII: en el **libro de ventas** los documentos electrónicos emitidos van
   solo en el resumen (sin `Detalle`); en el **libro de compras** la factura de compra con retención total
   lleva `MntIVA` y `OtrosImp` código 15 (y `TotOtrosImp` en el resumen), no `IVARetTotal`. Un libro ya
   enviado no se reenvía en el mismo período: el corregido va en otro período (en certificación sirve
   cualquiera).
4. Un documento ya enviado y **rechazado** no quedó registrado en el SII: su folio sigue disponible allá.
   NÚCLEO lo reutiliza en el siguiente documento del mismo tipo (D-SII-04) y guarda el rechazado como
   historial. Darlos por gastados fue un error del primer día: al pedir más folios de nota de crédito el
   SII autorizó solo 1, porque «la empresa posee folios disponibles o sin utilizar por un total de 7»
   (los 6 de los dos envíos rechazados más el último del CAF). No se reutiliza un rechazo por repetido.
5. La revisión del avance del set (libros) no es inmediata: quedó «EN REVISION» varias horas después de
   declarar. La sesión de maullin vence en poco rato y volver a entrar pide el certificado.

## Diseño técnico

- **Dónde vive:** crate `nucleo-dte` (armado del XML, timbre, firma, sobre y mensajes de los
  servicios del SII; sin red, probado con certificado y CAF generados en las pruebas),
  `nucleo-app::sii_ops` (folios, certificado, envío, estados, auditoría) y la pantalla de la venta.
- **Verificación de F1:** `cargo test -p nucleo-dte` escribe los XML de prueba en
  `target/tmp/dte/`; se revisaron con `xmllint --schema EnvioDTE_v10.xsd` (esquemas del SII de
  2011, copia pública) y con `xmlsec` (firma del documento, de cada DTE dentro del sobre y del sobre).
- **Firma:** RSA-SHA1 con el certificado (.pfx) según XMLDSig. NÚCLEO arma el XML como árbol y
  calcula él mismo la forma canónica (C14N 1.0 inclusiva): lo que se firma es exactamente lo que se
  escribe, sin depender de una biblioteca de canonicalización. El certificado y su
  clave se guardan cifrados en la base de la empresa; la clave también puede pedirse en cada sesión.
- **Folios:** cada CAF (rango autorizado) se guarda con su llave privada cifrada; NÚCLEO avisa cuando
  quedan pocos folios y nunca usa un folio dos veces (transacción con auditoría).
- **Ambientes:** certificación y producción separados; un documento de prueba nunca se mezcla con uno
  real.
- **Responsabilidad:** emitir es irreversible; NÚCLEO muestra el documento completo y pide confirmar
  antes de enviarlo. Una venta con documento emitido solo se corrige con nota de crédito.

## Próximo paso

F1 listo y F2 en código. Para cerrar F2 en maullin, Kozuki (con la nueva versión instalada):

1. Configuración → Mi negocio: RUT, razón social y dirección de Data Logger.
2. Configuración → Facturación SII: giro, actividades económicas, comuna, fecha de resolución (en
   certificación, la de la postulación; número 0).
3. Carga su certificado .pfx y escribe la clave ahí mismo.
4. Presiona «Probar conexión»: si el SII entrega el token, el certificado y la firma funcionan.
5. Descarga en maullin un CAF de prueba de factura (33) y lo carga.

Con eso Claude emite un documento de prueba y lo envía a certificación (cada envío se confirma antes).

## Certificación de Data Logger Chile SpA (77.334.963-0) — bitácora

- **30-11-2026 · Postulación aceptada** en el ambiente de certificación: factura, nota de crédito, nota de
  débito y **guía de despacho**. Administrador y contacto SII `contacto@datalogger.cl`; intercambio
  `ventas@datalogger.cl`; software «NUCLEO ERP». Resolución de certificación: N° 0 del 30-11-2026.
- **Permisos** del usuario 17.256.184-5 dados en `www2c.sii.cl/sii-muyd-inter/` (pide verificación en dos
  pasos, la hace el dueño): solicitar folios, anular folios, firmar, enviar, consulta y registro. En la fila
  del usuario hay dos botones sin texto: el **primero modifica** y el **segundo elimina**.
- **Datos en NÚCLEO**: giro «IMPORTACIÓN Y EXPORTACIÓN DE MATERIAS PRIMAS AGRÍCOLAS», actividad 479100,
  Guardia Vieja 202 of. 403, Providencia, Santiago; unidad SII PROVIDENCIA.
- **Folios de certificación**: 33 del 1 al 60, 61 del 1 al 15, 56 del 1 al 15, 52 del 1 al 20. Archivos y
  set en `D:\Facturas\Certificacion SII Data Logger`.
- **Set de pruebas** (archivo `SIISetDePruebas773349630.txt`): básico 5212372, libro de ventas 5212373,
  libro de compras 5212374, guías 5212375, libro de guías 5212376.
  - Set básico: envío **264879376**, 8 documentos aceptados (33-1 a 4, 61-1 a 3, 56-1).
  - Libro de ventas: envío **264879412**, LOK. Libro de compras: envío **264879424**, LOK.
  - Guías 52-1 a 3: envío **264879510**, procesado con 2 aceptadas y **1 con reparo**: la 52-1 (traslado
    interno) salió sin cantidades, «(DET -2-855) Guía de Despacho debe Incluir Cantidad». NÚCLEO quitaba
    la cantidad de toda línea sin precio; corregido. Se reenvían las tres con folios nuevos (4 a 6).
    El detalle de un reparo llega como adjunto `DTEMAIL<envío>.txt` al correo de contacto SII.
  - Libro de guías: programado el 30-11-2026 (`crear_libro_sii` con operación «guia»); en el set, el
    caso 2 va como facturado en el período y el caso 3 como guía anulada.
  - Guías reemitidas 52-4 a 6: envío **264888944**, 3 de 3 aceptadas, sin reparos.
  - Libro de guías (libro 3 en NÚCLEO): envío **264888978**, LOK. Guía 52-5 informada como facturada
    (factura 2 del 30-11-2026) y 52-6 como anulada.
  - **Avance declarado el 30-11-2026 a las 21:00** en `pe_avance1` con los cinco envíos (básico 264879376,
    guías 264888944, ventas 264879412, compras 264879424, libro de guías 264888978): los cinco quedaron
    «EN REVISION». El formulario exige envíos sin reparos ni rechazos.
  - **Set de pruebas «REVISADO CONFORME»** (los cinco) el mismo 30-11-2026, a menos de media hora de
    declarar. «Avanzar Siguiente Paso» deja a la empresa en SIMULACION.
- **Simulación (30-11-2026)**: envío **264890254** con 28 documentos de la operación real (equipos Elitech
  a precios de lista; receptores Insumos Pardo y FAVOR): 33-5 a 22, 61-4 a 6, 56-2 a 4 y 52-7 a 10.
  En la página del SII: 18 + 4 + 3 + 3 aceptados, 0 reparos. Avance declarado: **«SET DE SIMULACION
  REVISADO CONFORME»** de inmediato.
- **Intercambio (30-11-2026)**: set `ENVIO_DTE_5212830.xml`; las tres respuestas subidas con `web_subir`
  al campo de archivo de cada fila y validadas OK (1 → RecepcionEnvio, 2 → EnvioRecibos, 3 → ResultadoDTE).
- **Muestras impresas (30-11-2026, 21:35)**: revisión creada con **proveedor FAVOR SpA 78.477.921-1** (el
  dueño del software NÚCLEO). La aplicación pidió 17 archivos del set (33-1 a 4 tributaria y cedible; 61-1
  a 3; 56-1; 52-4 tributaria; 52-5 y 52-6 tributaria y cedible) y 5 de la simulación (33-5 tributaria y
  cedible, 61-4, 56-2, 52-7 tributaria). Los 22 PDF, con el logo de la empresa, quedaron «Procesado» y se
  enviaron al SII. Queda esperar la revisión del funcionario.
  Archivos en `D:\Facturas\Certificacion SII Data Logger\` (`muestras`, `intercambio`).
- El SII corta a veces la conexión al subir («peer closed connection»): se reintenta el mismo envío.
- La extensión de Claude reenvía los argumentos tal cual: una herramienta nueva de NÚCLEO funciona aunque
  Claude todavía muestre el esquema de la extensión anterior.
- **Certificación finalizada (01-12-2026)**: `pe_avance1` informa que DATA LOGGER CHILE SPA «ha finalizado
  con la certificación» y que el representante legal debe hacer la Declaración de Cumplimiento de
  Requisitos (`pe_avance7`). Las muestras impresas se aprobaron entre la noche del 30-11 y la mañana del
  01-12.
- **Descargas seguidas desde una misma página**: confirmado en su equipo con la versión 0083c71 (el permiso
  de «descargas automáticas» de WebView2 se concede en el Navegador de NÚCLEO).

## Respaldo del portal gratuito del SII antes de declarar (01-12-2026, Data Logger)

Al declarar, la empresa deja el portal gratuito («Facturación MIPYME») y sus documentos pueden dejar de
consultarse ahí. Antes se bajan todos los XML, emitidos y recibidos.

- **Dónde**: `https://www1.sii.cl/factura_sii/factura_sii.htm` → «Respaldo de DTE y/o IECV» → «Descargar
  información electrónica (DTE y/o IECV)» → RUT de la empresa → página `lista_documentos.cgi`.
- **Límite**: 20 documentos por respaldo. Con 0 resultados o con más de 20 no aparece «Respaldar» y en su
  lugar queda «Volver» (mismo número de control): siempre se lee el resultado de la búsqueda antes de
  pulsar.
- **Filtros**: origen (Emitidos | Recibidos), tipo, fechas y folios. No se pueden usar folios y fechas a la
  vez («Si ingresa rango de folios, no puede ingresar rango de fechas»). Sin fechas, la búsqueda cubre
  cerca del último año: para contar todo se pone desde 2020-01-01.
- **Emitidos**: por tipo y por tramos de 20 folios (factura 33, guía 52, nota de crédito 61; se comprueba
  que no haya 56 ni 34). Archivos `DTE_Emitidos_<rut>_Folios<a>a<b>_TpoDoc<tipo>_<fecha>.xml`.
- **Recibidos**: por fechas, ajustando cada tramo hasta que la cuenta quede en 20 o menos (los últimos
  meses, tramos de 7 a 12 días). Archivos `DTE_Recibidos_<rut>_FecDesde<a>_pszFecHasta<b>_<fecha>.xml`.
- **Con `web_pasos`**: cada llamada respalda el tramo ya revisado y deja buscado el siguiente
  (clic «Respaldar», esperar 6 s, escribir fechas, «Buscar documentos», esperar 5 s).
- **Comprobación**: se cuenta `<Documento ID=…>` dentro de los archivos y se compara con el «Número total
  de documentos» que da el portal para todo el período, sin duplicados.
- **Resultado Data Logger**: 569 emitidos (513 facturas folios 17–546, 33 guías folios 5–37, 23 notas de
  crédito folios 1–24) en 32 archivos, y 636 recibidos (565 facturas, 51 exentas, 12 notas de crédito,
  8 guías) en 38 archivos; ambos totales calzan con el portal. Carpeta
  `D:\Facturas\Respaldo portal SII Data Logger\` (`emitidos`, `recibidos`), 8 MB.

## Data Logger en producción (01-12-2026)

- **Declaración de Cumplimiento hecha por el representante legal el 01-12-2026** (`pe_avance7` → aviso
  Mipyme → casillas → «Confirmar Declaración»). Página final: «ha cumplido con los requisitos para ser
  emisor de documentos tributarios electrónicos bajo lo indicado en la Res. Ex SII N 80 de 2014»; casillas
  de correo contacto@datalogger.cl (administrador y contacto SII) y ventas@datalogger.cl (contacto
  empresas); el usuario 17256184-5 pasa a producción como administrador con Solicitar folios, Anular
  folios, Firmar y Enviar.
- **Consulta de emisor autorizado** (`palena.sii.cl/cvc/dte/ee_empresas_dte.html`), minutos después:
  Resolución 80 del 22-08-2014, Dirección Regional XV. Tipos autorizados: 33, 34, 52, 56 y 61 (desde
  30-03-2021), **39 boleta electrónica (desde 13-09-2021)** y 890 «Sist. SII de emisión de boletas
  electrónicas» (13-09-2021, sin fecha de desautorización); la 41 figura desautorizada el 14-10-2025.
  Que la 890 siga vigente apunta a que e-Boleta continúa disponible; falta comprobarlo emitiendo una.
- **NÚCLEO (empresa Data Logger spa)**: Configuración → Facturación SII → Producción, fecha de resolución
  2014-08-22, número 80. Queda «Ambiente: producción (palena)».
- **Folios reales** (`palena.sii.cl/cvc_cgi/dte/of_solicita_folios`, con el «sí» del dueño porque el
  formulario declara aceptar las condiciones de timbraje). El SII fija un «rango máximo autorizado» por
  tipo según lo emitido en los últimos 6 meses: 16 facturas, 3 notas de crédito, 3 notas de débito; las
  guías no muestran tope. La numeración **continúa la del portal gratuito**:

  | Tipo | Folios | Archivo |
  |---|---|---|
  | 33 Factura | 547–562 (16) | `FoliosSII77334963335472026121232.xml` |
  | 61 Nota de crédito | 25–27 (3) | `FoliosSII7733496361252026121234.xml` |
  | 56 Nota de débito | 1–3 (3; sin timbraje anterior, se confirma folio inicial 1) | `FoliosSII773349635612026121235.xml` |
  | 52 Guía de despacho | 38–57 (20) | `FoliosSII7733496352382026121236.xml` |

  Guardados en `D:\Facturas\Folios SII Data Logger produccion\` y cargados en NÚCLEO
  (`listar_documentos_sii`: «Listo para emitir», siguiente factura 547).
- Con 16 facturas por pedido hay que volver a pedir cuando queden pocas; el máximo sube con el uso.
- Pendiente: primera factura real desde NÚCLEO (con confirmación), y factura exenta (34) si se llega a
  necesitar: está autorizada en el SII pero no se certificó con NÚCLEO.
- **Primera factura real de Data Logger con NÚCLEO (02-12-2026): 33-547**, Tecnolotec SpA 77.410.387-2,
  20 × RC-4H PRO, neto $670.580, IVA $127.410, total $797.990, contado, referencia OC TEC-0212. Venta
  VEN-000012 (por cobrar), con las 20 series en la descripción de la línea (salen impresas bajo el
  detalle) y registradas con `registrar_series`. Envío **12762272478: EPR, aceptado**. PDF tributario y
  cedible en `D:\Facturas` (`33-547.pdf`, `33-547-cedible.pdf`). El dueño la timbró y envió con el botón
  de la venta; desde Claude en Cowork el control de la sesión no dejó timbrar documentos reales.
- La forma de pago del documento sale de la venta («contado»), aunque la venta se confirme «por cobrar»
  porque el cliente todavía no transfiere.
