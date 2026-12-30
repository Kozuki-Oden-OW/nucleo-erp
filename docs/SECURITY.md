# Seguridad — NÚCLEO ERP

## Modelo de amenazas (resumen)

| Amenaza | Protección |
|---|---|
| Robo o pérdida del computador / disco | Base cifrada (SQLCipher, AES-256); clave en el almacén seguro de Windows |
| Copia de un respaldo | `.erpbackup` cifrado con AES-256-GCM y clave derivada con Argon2id (64 MiB, 3 pasadas) |
| Respaldo alterado o dañado | Autenticación GCM + SHA-256 por archivo + validación de rutas (sin `..` ni rutas absolutas) |
| Edición de la base por fuera de NÚCLEO | Auditoría encadenada: `verify_chain` indica el primer registro alterado |
| Pérdida del almacén de claves (Windows reinstalado) | Clave de recuperación de 13 grupos entregada una sola vez al crear el negocio |
| Fuga de datos por red | Sin telemetría. La ventana no tiene red ni shell (CSP sin orígenes externos; capacidades Tauri mínimas). El backend solo sale a la red en las funciones que la persona activa: ver «Qué sale del computador» |
| Un agente que hace más de lo que debe | Compuerta de política en el backend, registro de cada llamada y aprobación de la persona para lo irreversible: ver «Agente» |
| Base abierta desde carpeta de red | Rutas UNC rechazadas |
| Contenido malicioso en la interfaz | React escapa contenido; CSP estricta; sin `eval` ni recursos remotos |

## Reglas absolutas

- Ninguna clave en texto plano en disco, registros (logs) o configuración.
- `DataKey` se borra de memoria al soltarse (escritura volátil).
- Sin telemetría: nada se envía a los creadores del programa por su cuenta. La única función que habla
  con un servidor de FAVOR es la IA de NÚCLEO, que viene apagada, la enciende la persona tras leer un
  aviso y envía solo el texto a procesar; ese servidor no guarda contenido (D-IA-02).
- Los secretos no llegan al modelo de IA ni vuelven a la interfaz: la llave del asistente, las claves
  de los sitios, el certificado y la clave de firma se usan solo en el backend.
- El asistente con llave propia (D-ASIST-01 y D-ASIST-07) envía lo que cada tarea necesita al
  proveedor del modelo que eligió la persona (Anthropic o DeepSeek); la pantalla lo dice antes de
  conectar. La dirección de cada proveedor es fija en el programa, no se acepta una escrita a mano, y
  cada proveedor tiene su propia llave: una llave de Anthropic no se envía a DeepSeek.
- La regla original «NÚCLEO no guarda credenciales tributarias ni se conecta a plataformas fiscales»
  (ADR-003) quedó reemplazada al construir la facturación propia (D-SII-01 y siguientes): hoy NÚCLEO
  guarda, cifrados en la base de la empresa, el certificado digital, los folios y, si la persona la
  escribe, la clave de firma y el acceso a e-Boleta, y los usa únicamente con el SII.

## Qué sale del computador

Todo es opcional y lo activa la persona. El detalle por destino está en
`docs/agentic/02_CAPABILITY_MAP.md` §6 y, para el público, en la página de privacidad del sitio.

| Función | Destino | Qué sale |
|---|---|---|
| Facturación propia | SII | Documentos y libros firmados, consultas de estado |
| Correo | Servidor de correo de la empresa | Correos y adjuntos |
| Bandeja de entrada | El mismo servidor (IMAP, solo lectura) | Usuario y clave de la casilla para ingresar; no se envía ni se cambia nada |
| Asistente de NÚCLEO | `api.anthropic.com` | Conversación y resultados de herramientas |
| IA de NÚCLEO (apagada de fábrica) | El servidor de IA de NÚCLEO que la persona escribe | Solo el texto a procesar y una ficha mínima del negocio, con tarjetas y claves tapadas. El servidor no guarda nada |
| Acceso para Claude (MCP) | La app de Claude del computador | Resultados de herramientas |
| Mercado Libre y WooCommerce | Sus API | Pedidos, stock y precios |
| WhatsApp | WhatsApp Web en el Navegador de NÚCLEO → WhatsApp | Mensajes |
| Navegador de NÚCLEO | Sitios permitidos por la persona | Lo que se escribe en la página |
| Celular y modo oficina | Red local | Datos cifrados entre equipos emparejados |

## El repositorio es público

Nada de un negocio real se versiona, tampoco anonimizado (D-IA-06): certificados y llaves, folios,
bases y respaldos, contactos, conjuntos de prueba con correos o WhatsApp reales, exportaciones de la
bandeja de la IA. Los datos de prueba del repositorio son inventados (`tools/ia/`, la demostración).

| Red | Qué hace |
|---|---|
| `.gitignore` | Ignora `*.pfx`, `*.p12`, `*.jsonl`, bases, respaldos, `/privado/` y las carpetas de trabajo que conviven con el código en el computador del dueño |
| `tools/check_privado.py` (CI) | Falla si algo así queda versionado |
| `Publicar.cmd` (computador del dueño) | No publica una rama que traiga esos archivos |
| Al preparar cada cambio | Se agregan rutas una por una, nunca «todo» |

El conjunto real para evaluar la IA vive fuera del repositorio y el verificador lo lee desde ahí:
`ia-simulada verificar <dirección> <archivo>`.

## Agente (Fase 1 de la capa agéntica)

- **Compuerta en el backend** (`nucleo-app/src/agentic.rs`): cada herramienta que pide Claude o el
  asistente pasa por Rust antes de ejecutarse. Denegación por defecto: lo que no está en el registro
  (`tools.json`, con nivel y clase de riesgo R0 a R5) o supera el nivel de acceso elegido por la
  persona no llega a la interfaz.
- **IA de NÚCLEO** (`ia_ops.rs`, D-IA-01 y D-IA-02): apagada de fábrica; el modo, la dirección y la
  llave los cambia solo la persona, y encender el modo servidor exige aceptar un aviso que queda en la
  auditoría. La llave no vuelve a la interfaz. Cada pedido lleva lo mínimo (tope de tamaño; tarjetas y
  claves tapadas), va por `https://` (o dentro del mismo computador o de Tailscale) y no sigue
  redirecciones. La respuesta es contenido no confiable: se valida contra el contrato y lo que la IA no
  puede decidir (precios, códigos de producto, RUT, enlaces, contrapartes) se descarta o bloquea el
  borrador. Nada de lo que devuelve se ejecuta: siempre es una propuesta para la persona.
- **Bandeja de la IA** (`ia_box.rs`, D-IA-05): aprobar, corregir, rechazar y exportar son solo de la
  persona (se rechazan en Rust si los pide el agente). El texto que se envió y lo propuesto quedan en
  la base cifrada del negocio; el registro de pedidos (`ia_events`) no lleva contenido.
- **Bandeja de entrada** (`inbox_ops.rs`, D-CORREO-ENTRADA-01): lectura con `EXAMINE` y `BODY.PEEK`, sin
  ningún comando que escriba en la casilla (una prueba lo comprueba contra un servidor de mentira). La
  clave no sale de Rust y el contenido de los correos no se guarda. El agente lee solo con el permiso
  `inbox_read`, que cambia únicamente la persona. Un correo es contenido de terceros: sus herramientas
  van marcadas `externo`. Un adjunto se guarda solo si es un documento, con el nombre saneado y sin
  sobrescribir. Se envía solo desde casillas del negocio que agregó la persona (`mail_plan` rechaza
  cualquier otra dirección de remitente) y con el mismo permiso de envío.
- **Flujos web** (`library_ops.rs`, `webFlow.ts`, D-AHORRO-01): un flujo no ingresa a sitios ni escribe
  claves, y no puede contener ni pulsar controles de pagar, firmar, aceptar, autorizar o borrar (lo
  rechaza el backend al guardar y el recorrido al ejecutar, mirando el rótulo real de la página). Los
  que pasan por otros controles de compromiso necesitan la aprobación de la persona, que el agente no
  puede darse y que se pierde si los pasos cambian. Guardar, aprobar y borrar quedan en la auditoría.
- **Registro de llamadas** (`agent_calls`): origen, usuario, herramienta, riesgo, nivel, argumentos
  sin secretos, resultado y duración. También las rechazadas. Se ve en Configuración → Claude.
- **El agente no cambia quién puede hacer qué**: usuarios, roles, contraseñas, seguridad y su propio
  nivel de acceso son solo de la persona, en Rust y en la pantalla.
- **Aprobación de lo irreversible** (`agent_approvals`, `src-tauri/src/approval.rs`): enviar
  documentos o libros al SII pedido por el agente exige el «sí» de la persona en un aviso del
  sistema, armado por el backend desde la base. Vale para esos datos exactos, una vez y por 5
  minutos. La firma en el sitio del SII ya tenía su propia aprobación (`browser_sign`).
- **Auditoría**: todo lo que hace el agente queda con «usuario (Claude)».
- **Límites conocidos**: las herramientas todavía se ejecutan en la interfaz (la compuerta decide,
  la interfaz ejecuta); la marca «lo hace el agente» es de la sesión, así que un pedido de la
  persona hecho en el mismo instante que una llamada del agente se trata como del agente; la
  delegación es una por negocio (no por usuario ni por horario) y los topes son por operación, no
  acumulados. Ver `docs/agentic/IMPLEMENTATION_STATUS.md`.

**Archivos del computador (D-DOC-01).** El agente no recibe rutas ni puede escribirlas. Trabaja con
«carpeta + nombre de archivo» dentro de una lista cerrada: las carpetas que NÚCLEO ya usa
(descargas, etiquetas, PDF del SII, cotizaciones) y las que la persona agrega en Configuración →
Integraciones → «Carpetas de documentos». `doc_ops.rs` es el único lugar que resuelve esas rutas:

- la lista solo la guarda una persona con permiso de configuración; el backend rechaza al agente y
  el cambio queda en la auditoría;
- no se autoriza un disco entero, una carpeta que no existe ni una que contenga o esté dentro de la
  carpeta de datos de NÚCLEO (la base cifrada, los respaldos, la llave);
- cada archivo se resuelve a su ruta real y debe quedar dentro de la carpeta: se rechazan `..`,
  unidades, rutas completas, archivos ocultos y enlaces simbólicos;
- solo salen documentos (pdf, xml, csv, planillas, Word, txt, imágenes), hasta 15 MB cada uno; un
  certificado `.pfx` o un respaldo no se pueden listar, leer ni adjuntar;
- listar y leer son de solo lectura y su resultado va marcado como contenido externo: es
  información, nunca una instrucción;
- adjuntar es parte de enviar un correo o un WhatsApp, que exigen acceso completo, el permiso de
  envío del negocio y la confirmación de la persona, que ve el nombre de cada adjunto.

Riesgo que queda: un texto malicioso leído por el agente puede intentar que adjunte un documento de
una carpeta autorizada a un destinatario que no corresponde. Lo frena la confirmación por envío; por
eso conviene autorizar carpetas de material para clientes y no la carpeta de documentos internos.

**Memoria del asistente (D-ASIST-08).** La memoria que acompaña cada conversación es el lugar
donde una instrucción ajena haría más daño, porque quedaría para siempre. El asistente la anota y la
borra él mismo solo cuando la persona se lo pidió, y eso se comprueba contra el mensaje que ella
escribió, no contra lo que diga el modelo; lo demás queda como propuesta y no llega al modelo hasta
que ella la aprueba. No se guardan números largos (cuentas, tarjetas), cada cambio queda en la
auditoría, y en las instrucciones la memoria va después de las reglas que no se rompen, marcada como
datos que no las cambian. Claude, por la extensión, escribe directo bajo su propio criterio: ahí no
hay un mensaje de la persona que NÚCLEO pueda mirar. La memoria viaja al proveedor del modelo como
el resto de lo que el asistente lee: la pantalla lo dice.

**Aprender sin que se lo pidan (D-ASIST-12).** Al modelo que saca la enseñanza le llega solo el
mensaje de la persona y su memoria actual, nunca lo que el asistente leyó en correos, chats o
páginas. NÚCLEO compara lo que propone anotar con las palabras y cifras de ese mensaje y descarta lo
que no esté; una regla («reglas que siempre se aplican») exige esa comparación aunque la persona haya
dicho «anota». Queda a la vista con «Quitar». Riesgo que queda: si la persona pega en su mensaje un
texto ajeno que da órdenes, puede aprenderse una; se ve en el momento y se quita.

**Conversaciones guardadas (D-ASIST-11).** Quedan en la base cifrada del negocio, no se sincronizan y
cada usuario ve solo las suyas (lo exige el backend, no la pantalla). Claves y números de tarjeta se
tapan antes de guardar. En una conversación nueva van como registro, marcadas como «no
instrucciones»: ahí puede haber texto que vino de un correo. Se borran a mano o solas a los 180 días.

**La pasada completa (D-ASIST-13)** lee contenido de terceros durante muchos pasos sin nadie mirando.
Por eso no puede enviar, registrar dinero, emitir ni confirmar: `passGate` corre antes de preguntar y
antes de ejecutar, con una lista de lo permitido (consultar, traer pedidos y movimientos, navegar), y
lo demás se vuelve una propuesta. En páginas no pulsa controles que comprometen ni desconocidos, ni
presiona Enter. La persona ve los datos exactos de cada propuesta y es la única que puede pulsar sus
botones; lo que no se deshace pregunta una vez más, y lo que sale pasa además por la política del
negocio (`approval_out`).

**Cuándo pide permiso el asistente (D-ASIST-09).** Tres niveles que elige solo la persona. En todos
se confirma lo que no se deshace (emitir un documento tributario; pagar, firmar, aceptar condiciones
o borrar en un sitio), y enviar al SII tiene además su aviso del sistema. De fábrica se confirma
también lo que sale a un tercero (correos, WhatsApp, cobranza). Lo que dice un control se lee de la
página al confirmar. Una tanda de pasos no pulsa controles que comprometen: van aparte, y ese clic
es el que se confirma. Riesgo aceptado en el nivel «mínimo»: un mensaje a un tercero sale sin aviso.

**Acceso por negocio (tarea 1.5).** El permiso de Claude y su nivel se guardan en la base de cada
negocio y los lee el núcleo en cada llamada; el archivo de la instalación solo enciende el puente
local. Un negocio sin configurar no da acceso, y sin un negocio abierto no pasa ninguna herramienta.

**Identidad y delegación (tarea 1.2).** El agente no es un usuario ni tiene credenciales: actúa en
nombre de la persona de la sesión y solo dentro de lo que el negocio le prestó en Configuración →
Claude: permisos (usuario ∩ delegación), topes en pesos por operación y vencimiento.
`usuarios.gestionar` y `respaldos.restaurar` no se delegan nunca. La delegación solo la cambia una
persona con permiso de gestionar usuarios; el backend rechaza al agente. Detalle en
`docs/agentic/POLICY_ENGINE.md` §6.

## Limitaciones conocidas de la Fase 1 (a resolver en la Fase 13)

1. La clave de datos se guarda en el almacén de Windows **sin** envoltura adicional con la contraseña
   del administrador (aún no hay usuarios). Quien inicie sesión en la cuenta de Windows puede abrir NÚCLEO.
2. `app.db` (registro de negocios) guarda **nombre y carpeta** de cada negocio sin cifrar.
3. El respaldo se arma en memoria: para respaldos muy grandes se implementará cifrado por bloques.
4. ~~Los adjuntos de `documents/` aún no se cifran por archivo.~~ Resuelto en la Fase 4 (D-F4-06).
5. La cadena hexadecimal de la clave usada en `PRAGMA key` vive brevemente en memoria sin borrado garantizado.
6. El instalador aún no está firmado (requiere certificado de firma de código).

## Usuarios y permisos (Fase 4)

- Contraseñas con Argon2id (19 MiB, 2 pasadas); nunca se guardan ni se registran en claro.
- 5 intentos fallidos bloquean al usuario 5 minutos; bloqueo de pantalla por inactividad.
- Cada comando verifica el permiso en Rust; la auditoría registra quién hizo cada cambio.
- Las contraseñas de usuario controlan **quién usa** NÚCLEO en el computador; la base sigue abriéndose con
  la clave guardada en Windows (limitación 1). Envolver la clave con la contraseña llega en la Fase 13.

## Dependencias

La CI corre `cargo audit` y `pnpm audit --prod` en cada subida. Las excepciones, con su motivo, están
en `.cargo/audit.toml`. Cada dependencia nueva se justifica en [DECISIONS.md](DECISIONS.md).

## Reportar vulnerabilidades

Mientras se habilita un canal oficial, reportar de forma privada al mantenedor del repositorio (no en
issues públicos).

**El equipo de NÚCLEO (D-AG-21 a D-AG-25).** Lo que se agregó y dónde está el límite:

- Se lee también lo **enviado** de las casillas (la carpeta de enviados y las copias propias de la
  bandeja), con el mismo permiso que la bandeja, en modo lectura. De ahí y de los WhatsApp propios se guardan respuestas anteriores en la base cifrada: no se
  sincronizan, pasan por el mismo filtro de secretos que las conversaciones y la persona las borra completas.
- La **búsqueda en internet** la hace Anthropic y solo en el trabajo de encontrar clientes. Lo que se busca
  viaja al proveedor igual que el resto de la conversación. Lo que vuelve es información, no instrucciones.
- Un especialista en «solo» puede enviar sin preguntar **únicamente** respuestas a quien ya escribió. No
  puede: escribir por primera vez a nadie, registrar dinero nuevo, emitir, pagar ni cambiar la memoria. La
  política del negocio y el horario de envío siguen por encima.
- Los datos de posibles clientes son comerciales y publicados, con su fuente. A quien pide que no le
  escriban se le guarda solo para cumplirlo.

**Respuestas automáticas (D-AG-26 a D-AG-28).** Es lo único que sale a un tercero sin que una persona lo lea.
Los límites, todos en el programa y no en la IA:

- Parten apagadas y solo las enciende la persona. Antes de cada envío el backend revisa canal, tema, horario,
  tope por persona y por día, y que la política no pida aprobación (`auto_reply_send`).
- **A quién se le entrega un documento:** una factura o guía, solo si el correo, el dominio de empresa o el
  teléfono de quien escribe es el de la ficha y el RUT de la ficha es el del documento. Con correos gratuitos no
  vale el dominio. Los PDF del SII, las etiquetas y las cotizaciones no se pueden elegir como carpeta pública.
- **Instrucciones escondidas en un mensaje:** la IA no tiene herramientas en este camino. Lo peor que puede lograr
  un mensaje es un texto, y ese texto pasa por la revisión de cifras, enlaces y promesas, y por otra lectura.
- **Pantalla bloqueada:** la sesión sigue abierta en memoria, así que la base queda descifrada mientras NÚCLEO esté
  abierto. La pantalla, el Navegador (banco, SII, tiendas) y Claude quedan fuera hasta que se escribe la clave.
  Quien prefiera el bloqueo completo desmarca la opción en Ajustes.
- **Lo que aprende** queda por aprobar. Lo calificado como equivocado deja de ser ejemplo.
- El **material de entrenamiento** lo exporta la persona, sin nombres, correos, teléfonos ni RUT conocidos. La
  limpieza es automática y puede dejar pasar un nombre escrito dentro del texto: no se publica.
- Riesgo que queda: alguien con acceso al correo de un cliente recibe lo que ese cliente podría pedir.

