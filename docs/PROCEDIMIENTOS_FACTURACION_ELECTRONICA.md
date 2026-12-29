# Procedimientos de facturación electrónica con NÚCLEO ERP

Para la empresa que emite documentos tributarios electrónicos (DTE) con NÚCLEO como software propio.
Son los siete procedimientos que el representante legal declara tener al pedir la autorización del SII
(«Declaración de cumplimiento de requisitos») y que el SII puede auditar.

Primera empresa autorizada con NÚCLEO: FAVOR SpA (78.477.921-1), declaración del 30-11-2026.
Versión 1 · 30-11-2026. Cada procedimiento dice quién lo hace, cómo se hace en NÚCLEO y qué queda como
evidencia. Lo marcado **«por completar»** todavía no está resuelto dentro del programa y se hace a mano.

## Responsables

| Rol | Quién | Qué hace |
|---|---|---|
| Representante legal | El dueño o quien la empresa designe | Autoriza usuarios en el SII, firma con su certificado, decide ante una contingencia |
| Usuario administrador | Al menos una persona de la empresa | Pide y carga folios, emite, envía, responde documentos recibidos, respalda |
| Asistente de NÚCLEO | La IA del programa | Prepara, revisa y avisa. No emite ni envía sin la confirmación de la persona |

## 1. Gestión de los códigos de autorización de folios (CAF)

- **Pedir folios**: el usuario administrador los solicita en el SII (Factura electrónica → Timbraje
  electrónico → Solicitar folios), con el certificado digital, por tipo de documento.
- **Cargar**: Configuración → Facturación SII → Folios → «Cargar folios», con el archivo que entrega el
  SII. NÚCLEO valida que el archivo sea de la empresa, del tipo indicado y que el rango no se cruce con
  otro ya cargado.
- **Almacenamiento y acceso**: el CAF queda dentro de la base de datos cifrada de la empresa, en el
  computador de la empresa. No se guarda en archivos sueltos ni sale del equipo. Solo lo usan los
  usuarios con permiso para emitir.
- **Control**: la misma pantalla muestra, por tipo de documento, rango cargado, folios usados y
  disponibles. Con pocos folios disponibles se pide un rango nuevo antes de que se agoten.
- **Anular folios** que no se van a usar: en el SII (Timbraje electrónico → Anulación de folios), y se
  anota el motivo.
- **Evidencia**: registro de auditoría de NÚCLEO (quién cargó qué rango y cuándo) y el comprobante del
  SII.

## 2. Foliación controlada

- NÚCLEO asigna el folio al emitir: toma el siguiente folio disponible del CAF de ese tipo de documento,
  dentro de la misma operación que crea el documento. Un folio no se entrega dos veces y no se puede
  escribir a mano.
- Si la emisión falla antes de firmar, el folio no se consume.
- Un documento emitido no se borra ni se edita: se corrige con nota de crédito o de débito.
- **Evidencia**: lista de documentos por tipo y folio (Facturación SII → Documentos), sin saltos sin
  explicación; cada folio no usado tiene su anulación en el SII.

## 3. Respaldo de los documentos y de la información

- **Qué se respalda**: la base de la empresa completa, que incluye el XML firmado de cada DTE emitido,
  los CAF, los envíos con su número de seguimiento, las respuestas del SII y los documentos recibidos.
- **Cómo**: Configuración → Respaldos. El respaldo sale cifrado; se abre con la clave de recuperación
  de la empresa, que guarda el representante legal fuera del computador.
- **Frecuencia mínima**: una vez al día en los días con emisión, y siempre antes de actualizar NÚCLEO.
- **Dónde**: al menos una copia fuera del computador (disco externo o nube de la empresa).
- **Prueba**: una vez al mes se restaura el último respaldo en otra carpeta o equipo y se comprueba que
  abre y que el último folio emitido está.
- **Plazo de conservación**: el que exige la normativa tributaria vigente para los documentos y libros.
- **PDF**: la representación impresa de cada documento se puede guardar aparte (Facturación SII →
  Documentos → «Guardar PDF»); el respaldo válido es el XML firmado.

## 4. Envío de documentos al SII

- Cada DTE se firma con el certificado digital de un usuario autorizado y se envía al SII desde NÚCLEO
  (Facturación SII → «Enviar al SII»). El SII responde con un número de envío (*track id*), que queda
  anotado en el documento.
- El documento se entrega al cliente después de enviado al SII.
- **Estado**: «Consultar estado» trae la respuesta del SII para ese envío: aceptado, aceptado con
  reparos o rechazado, con su detalle.
- **Un envío rechazado** no se reintenta igual: se lee el motivo, se corrige la causa y se emite el
  documento que corresponda. El folio rechazado se trata según indique el SII para ese rechazo.
- **Evidencia**: en cada documento, fecha y hora de envío, número de envío y estado informado por el SII.

## 5. Intercambio con otros contribuyentes

- **Enviar**: el cliente que es receptor electrónico recibe el XML del documento en su casilla de
  intercambio; NÚCLEO guarda la constancia del envío. Con la casilla anotada en la ficha del cliente sale
  solo apenas el SII acepta el documento; sin ella se envía desde Facturación SII → Documentos. NÚCLEO
  avisa los que faltan y los que el cliente reclamó en el SII
  (`docs/recetas/factura-xml-y-reclamos.md`).
- **Recibir**: los documentos de proveedores llegan a la casilla de intercambio de la empresa (la
  registrada en el SII como «Mail Contacto Empresas»). **Por completar:** la lectura automática de esa
  casilla; mientras tanto el XML recibido se carga en NÚCLEO.
- **Responder**: por cada documento recibido NÚCLEO genera las tres respuestas del intercambio —acuse
  de recibo del envío, aceptación o rechazo comercial y recibo de mercaderías o servicios (Ley
  19.983)— firmadas con el certificado. Aceptar o rechazar lo decide una persona.
- **Plazo**: la aceptación o el reclamo de un documento recibido se resuelve dentro del plazo legal
  vigente; pasado ese plazo el documento se entiende aceptado.
- **Evidencia**: en cada documento recibido, las respuestas enviadas con su fecha.

## 6. Cuadratura de envíos

- **Diaria**: al cierre del día, la lista de documentos emitidos de NÚCLEO debe mostrar todos con
  número de envío y estado del SII. Ninguno queda «sin enviar» ni «sin respuesta» de un día para otro.
- **Mensual**, antes de declarar el IVA: el total de documentos emitidos y recibidos del mes en NÚCLEO
  se compara con el Registro de Compras y Ventas del SII para ese período. Las diferencias se
  resuelven antes de declarar (documento no enviado, rechazado, recibido y no cargado, o reclamado).
- **Aceptados con reparos**: se revisa el reparo y se corrige la causa para los documentos siguientes.
- **Evidencia**: informe del mes con totales por tipo de documento en NÚCLEO y en el SII, y la nota de
  cada diferencia.

## 7. Administración de contingencias

| Qué falla | Qué se hace | Quién decide |
|---|---|---|
| Sin internet | Se sigue registrando la venta en NÚCLEO. El documento se emite y se envía al SII cuando vuelve la conexión, antes de entregarlo al cliente. Si el cliente no puede esperar, se usa otra conexión (por ejemplo, el celular) | Usuario administrador |
| El SII no responde | El documento queda firmado y pendiente de envío en NÚCLEO; se reintenta. No se emite el mismo documento por otra vía, para no duplicar | Usuario administrador |
| Se agotan los folios | No se emite. Se piden folios al SII y se cargan (procedimiento 1). Para evitarlo se vigila el saldo | Usuario administrador |
| Certificado digital vencido o revocado | No se firma. Se renueva el certificado y se carga en NÚCLEO. Conviene que haya dos usuarios autorizados con certificado vigente | Representante legal |
| Falla el computador o se pierde | Se instala NÚCLEO en otro equipo y se restaura el último respaldo con la clave de recuperación (procedimiento 3). Antes de emitir se revisa en el SII el último folio usado de cada tipo, para no repetir folios | Representante legal |
| Respaldo dañado o clave de recuperación perdida | Se usa la copia anterior. Sin clave de recuperación no hay forma de abrir un respaldo: por eso se guarda en dos lugares | Representante legal |
| Error en un documento ya emitido | No se modifica: nota de crédito o débito con referencia al documento | Usuario administrador |
| Falla de NÚCLEO que impide emitir | Se avisa al soporte de NÚCLEO y no se actualiza ni reinstala sin respaldo previo. La empresa no vuelve al portal gratuito del SII: su vía de emisión es el software autorizado | Representante legal |

Cada contingencia se anota: fecha y hora, qué pasó, qué documentos afectó y cómo se resolvió.

## 8. Paso a producción y primera factura real

Se hace una sola vez, cuando el SII ya recibió la declaración de cumplimiento. Así se hizo con FAVOR SpA
el 30-11-2026.

1. **Comprobar la autorización.** En el SII de producción, «Contribuyentes autorizados para emitir
   DTE» (`palena.sii.cl/cvc/dte/ee_empresas_dte.html`): se consulta el RUT y se anotan el **número y la
   fecha de resolución** y los tipos de documento autorizados.
2. **Pasar NÚCLEO a producción.** Configuración → Facturación SII → «Producción», con la fecha y el
   número de resolución del paso 1 → «Guardar datos». NÚCLEO no deja guardar producción sin esos dos
   datos. Los folios y documentos de certificación quedan aparte y no se mezclan.
3. **Pedir folios reales.** «Solicitud de Timbraje Electrónico» del SII de producción
   (`palena.sii.cl/cvc_cgi/dte/of_solicita_folios`): RUT de la empresa → tipo de documento → la página
   muestra el **rango máximo autorizado**, que en una empresa nueva es bajo → cantidad → «Solicitar
   Numeración» → «Confirmar Folio Inicial» → «Obtener Folios» → «AQUI» baja el archivo. La solicitud
   lleva una declaración de aceptar las condiciones del SII: la autoriza el representante legal. Se
   repite por cada tipo (factura, nota de crédito, nota de débito).
4. **Cargar los folios** en NÚCLEO («Cargar CAF») y comprobar que la pantalla diga «Listo para emitir»
   en producción.
5. **Emitir.** La venta se registra en NÚCLEO (cliente con RUT, giro, dirección, comuna y ciudad), se
   revisa el borrador de la factura, se timbra y se envía al SII. Un documento enviado no se borra.
6. **Comprobar el resultado.** «Estado» del documento: debe quedar «aceptado». El PDF se guarda con el
   logo del negocio (Configuración → Mi negocio → Logo).

Resultado con FAVOR SpA: resolución N° 80 del 22-08-2014; folios 33 del 1 al 20, 61 del 1 al 4 y 56 del
1 al 4; facturas N° 1 y N° 2 aceptadas por el SII el mismo día.

## Revisión

Estos procedimientos se revisan cuando cambia la normativa del SII, cuando NÚCLEO incorpora lo marcado
«por completar» y al menos una vez al año. Los plazos legales no se escriben aquí con número a
propósito: se toman de la normativa vigente.
