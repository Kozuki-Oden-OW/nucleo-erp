# Asistente de NÚCLEO

La IA que administra el negocio desde dentro del programa. Decisiones: D-ASIST-01 a D-ASIST-07 en
`docs/DECISIONS.md`. Escrito el 29-11-2026.

## Qué es

Una conversación dentro de NÚCLEO («Asistente» en el menú, y un botón con su cara en todas las
pantallas). La persona pide algo y el asistente lo hace con las **mismas herramientas** que usa Claude
desde fuera (`apps/desktop/src/agent/tools.json`), con el mismo nivel de acceso de Configuración →
Claude. No hay una segunda lista de herramientas que mantener.

## Cómo se conecta

0. En Configuración → Asistente el dueño elige el **proveedor del modelo**: Anthropic o DeepSeek
   (D-ASIST-07). La pantalla dice a dónde viajan los datos con cada uno.
1. Crea una llave en el sitio del proveedor (platform.claude.com o platform.deepseek.com → API keys,
   con saldo cargado).
2. La pega en Configuración → Asistente y guarda. Nunca por chat ni por correo.
3. «Probar conexión» hace una llamada mínima a cada modelo y muestra el error exacto si algo falla
   (llave rechazada, sin saldo, modelo que no existe).

La llave queda en la base cifrada de la empresa (`integrations`, proveedor `asistente`). La interfaz
solo recibe sus últimos cuatro caracteres. No se sincroniza con el celular.

## Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Núcleo | `crates/nucleo-app/src/assistant_ops.rs` | Llave, modelos, precios, tope; arma la llamada con caché; anota el gasto; datos del día; resumen; cara y personalidad |
| Comandos | `apps/desktop/src-tauri/src/assistant.rs` | Llama al proveedor del modelo fuera de la sesión; `assistant_scope` marca lo que ejecuta la IA |
| Conversación | `apps/desktop/src/assistant/loop.ts` | Pregunta al modelo, ejecuta herramientas, confirma lo irreversible, corta por pasos o por «Detener» |
| Grupos | `apps/desktop/src/assistant/groups.ts` | Qué herramientas van en cada llamada, qué modelo, qué se confirma |
| Recetas | `apps/desktop/src/assistant/recipes.ts` | `docs/recetas/*.md` dentro del programa (menos la certificación) |
| Estado | `apps/desktop/src/assistant/store.ts` | La conversación vive fuera de las pantallas: sigue aunque el asistente navegue |
| Pantallas | `screens/asistente`, `screens/config/AssistantSection.tsx`, `assistant/Dock.tsx`, `assistant/BriefCard.tsx` | Chat, configuración y gasto, botón y confirmación, resumen del Inicio |

## Cómo se cuida el gasto

- **Modelo según la tarea**: rápido para buscar, registrar y seguir recetas; de criterio para analizar,
  recomendar y el resumen del día.
- **Herramientas por grupo**: base + lo que sugiere el pedido; el resto con `mas_herramientas`.
- **Caché** en herramientas, instrucciones y conversación.
- **NÚCLEO calcula, el modelo redacta**: `panorama_del_dia` no gasta tokens en calcular.
- **Recortes**: un resultado de más de 10.000 caracteres se recorta; los de pedidos anteriores se resumen, y
  de una conversación larga solo siguen los pedidos recientes (48.000 caracteres).
- **Menos llamadas** (D-AHORRO-01): cada paso relee todo lo anterior, así que lo que más ahorra es no dar
  el paso. `pasada_del_dia` trae en una respuesta lo que eran seis consultas; un flujo web guardado
  (`ejecutar_flujo_web`) reemplaza una docena de clics; las consultas independientes van juntas en un paso.
- **Descripciones breves**: el asistente recibe la versión corta (`breve`) de las herramientas largas; la
  pasada del día parte con sus grupos (base, pedidos, envíos, navegador, mensajes), unos 8.000 tokens de
  definiciones en vez de 14.500.
- **Correo ordenado sin IA** (D-CORREO-ENTRADA-01): avisos de banco, courier, copias y boletines los
  resuelve NÚCLEO con reglas; el modelo lee solo los correos de clientes, sin los mensajes citados.
- **Respuestas guardadas**: lo que se repite no se redacta de nuevo (escribir cuesta cinco veces leer).
- **Resumen por tandas**: si lo que el modelo relee pasa de 70.000 tokens, los resultados viejos de la
  tarea se resumen de una vez (no en cada paso: reescribir la caché también cuesta). Las recetas no se
  tocan. Así la conversación no llega al tramo sobre 100.000 tokens, que cuesta cinco veces más.
- **Lectores de página** (D-NAV-15): en las páginas que se visitan siempre igual, el navegador entrega solo los
  campos que importan; el asistente crea el lector la primera vez con `guardar_lector_web`.
- **Menús y pies repetidos** (D-NAV-16): no se vuelven a enviar los ya vistos en el mismo sitio.
- **Tope mensual** opcional: al llegar, no hay más llamadas ese mes.

Costo = tokens × precio del modelo. Precios en milésimas de dólar por millón de tokens (lo mismo que
nanodólares por token); el costo se guarda en nanodólares en `assistant_usage`.

## Lo que el asistente no decide solo

Se confirma con la persona, en un aviso de NÚCLEO cuyos botones ningún agente puede pulsar, según el
nivel que ella eligió (D-ASIST-09). Siempre: emitir un documento tributario y, en páginas web, pagar,
firmar, aceptar condiciones o borrar. De fábrica, además: correos, cobranza y WhatsApp. En el nivel
«todo», además: subir archivos, registrar ventas de Mercado Libre, importaciones y cualquier clic
que guarde o envíe algo. Enviar al SII tiene su propio aviso del sistema.

Además rige todo lo que ya rige para Claude: no escribe claves ni números de cuenta, el banco es solo
lectura, y lo reservado a la persona (`via_agent`) se rechaza en Rust.

## Memoria del asistente (D-ASIST-08)

`AssistantStatus.notes` trae la memoria y `systemPrompt` la pone al final de las instrucciones, bajo
«Tu memoria de este negocio». Cinco partes: reglas (va primero), negocio, aprendizaje, tareas e identidad. El asistente
la anota y la borra con `memoria {anotar, seccion, olvidar}` (grupo «memoria») cuando la persona se
lo pide o le explica cómo se hace: la conversación marca `_pedido` según el mensaje de la persona
(`taught` en `memory.ts`), y sin eso lo anotado queda como propuesta, que se pregunta en la misma
conversación. Rige desde el mensaje siguiente. Reglas en `notes_ops.rs`; receta en
`docs/recetas/notas-del-negocio.md`. La memoria va siempre a mano, sin pedir su grupo.

## Lo que recuerda y lo que aprende (D-ASIST-11 y D-ASIST-12)

- **Conversaciones** (`recall_ops.rs`, `assistant_chats` y `assistant_turns`): `store.ts` guarda cada
  pedido al terminar y retoma la última al abrir NÚCLEO. `assistant_recall` arma, sin modelo, lo de
  los últimos 14 días para las instrucciones de una conversación nueva; `conversaciones` busca en el
  resto. Son de cada usuario.
- **Aprender** (`memory.ts` y `learn` en `store.ts`): si `teaches(mensaje)`, una llamada al modelo
  rápido devuelve `{lineas, procedimiento}`; `readLearned` descarta lo que no esté en las palabras y
  cifras de la persona. Se guarda y se muestra con «Quitar».
- **Procedimientos** (`assistant_procedures`): `recipeBook` pone los del negocio sobre las recetas de
  NÚCLEO; con el mismo nombre, manda el del negocio.
- Todo se ve en **Asistente → Memoria** (`screens/asistente/Memoria.tsx`).

## La pasada completa (D-ASIST-13)

`wantsPass` (`groups.ts`) reconoce el pedido; el botón «Pasada completa» hace lo mismo. `runPass`
(`pass.ts`) recorre `PASS_PARTS`: por cada parte, lo que NÚCLEO consulta solo (`before`), el encargo
al modelo (`ask`) y qué tiene que haber usado (`must`). `passGate` decide qué corre; lo demás queda en
`proposals` y se ejecuta desde `PassCard.tsx` o con `resolver_propuesta`. Para agregar una parte basta
una entrada en `PASS_PARTS`. Una herramienta nueva de nivel «ver» corre en la pasada; cualquier otra
queda como propuesta mientras no se agregue a `RUNS`.

## Respuestas automáticas (D-AG-26)

`Clock.tsx` llama a `tickAuto` cada minuto en el central. `auto.ts`: `pendingMails` y `chatsToAnswer` dicen
qué falta contestar; `workOut` lee, junta los datos (`gather`, `agent/facts.ts`), redacta y revisa; `handle` pide
el permiso al backend y envía. `brain.ts` son los dos motores. Para agregar algo que se conteste solo: el tema en
`TOPICS` (Rust) y su parte en `gather`. Lo que no se resuelva se agrega a `blocks` y espera a la persona.
Aprender de lo ya respondido: `aprender.ts`. Pantalla: `screens/asistente/Respuestas.tsx`. Receta:
`docs/recetas/respuestas-automaticas.md`.

## Cuándo pide permiso (D-ASIST-09)

`AssistantStatus.confirm`: «minimo», «envios» (de fábrica) o «todo». `confirmTool` y `confirmClick`
(`groups.ts`) deciden; los rótulos de los controles se leen de la página en ese momento
(`pageLabels`). `web_pasos` no pulsa controles que comprometen.

## Despacho (D-ENVIO-01)

Grupo «envíos»: `despachar_venta` (revisa los datos del courier, deja el envío en NÚCLEO y recorre
el flujo hasta antes de términos y pago) y `pedir_datos_envio` (le pide al cliente lo que falta).
Las reglas las define la persona en Configuración → Integraciones → «Reglas de despacho».

## Archivos del computador (D-DOC-01)

El grupo «documentos» trae `archivos_listar` y `archivo_leer`: buscar y leer documentos dentro de las
carpetas que la persona autorizó en Configuración → Integraciones → «Carpetas de documentos». Para
adjuntar, `enviar_correo`, `correo_responder` y `whatsapp_enviar` reciben `archivos: [{carpeta,
archivo}]`. El asistente nunca maneja rutas, no puede agregar carpetas y la confirmación del envío
muestra cada adjunto con su carpeta. Tipos, tamaño y que nada salga de la lista los controla NÚCLEO
(`doc_ops.rs`). Receta: `docs/recetas/carpetas-de-documentos.md`.

## Cara, personalidad y voz

Configuración → Asistente → «Cara y personalidad»: nombre, 8 características de cara con 5 opciones y
4 rasgos de 0 a 100. El tono sale de `persona_tone` (Rust) / `personaTone` (interfaz): mismo texto.
La personalidad cambia el tono, nunca los datos. La voz usa `speechSynthesis` con las voces en español
del sistema. En la pantalla del asistente: «Escuchar» lee la última respuesta, «Detener voz» la corta
y «Voz» elige entre mujer, hombre y robot (`voice.ts::chooseVoice`: primero el tipo, después el
acento —Chile, América Latina, España—; sin una voz de ese tipo, cambia el tono de la que hay; el
robot es la voz más grave con el tono muy bajo). Debajo se lee qué voz se usa y si el computador no
tiene una chilena instalada. «Leer sola cada respuesta», «Mostrar texto» y el tipo de voz se guardan
en cada computador (D-AVATAR-02).

El avatar va abajo a la derecha del cuadro de respuestas; al tocarlo ofrece los pendientes de hoy
(NÚCLEO DUET) y seis ideas para el negocio que se le encargan con un clic.

**En el resto de NÚCLEO (D-AVATAR-03)** el avatar acompaña abajo a la derecha de cada pantalla. Al
tocarlo ofrece lo que sirve ahí (`assistant/context.ts`), los pendientes de hoy y un cuadro para
pedirle algo sin salir de la pantalla; la respuesta se lee en el mismo panel y el botón de ampliar
abre la conversación completa. Se arrastra para moverlo y se cierra con su X; vuelve con la pestaña
del borde derecho.

La cara es un dibujo 2D (`assistant/Face.tsx`). Cuando estén los modelos 3D de Meshy se reemplaza ese
componente; las opciones y los datos guardados son los mismos.

## Proveedor del modelo (D-ASIST-07)

El asistente habla un solo formato de mensajes (el de Anthropic). DeepSeek publica una dirección
compatible, así que cambiar de proveedor no cambia la conversación ni las herramientas.

| | Anthropic | DeepSeek |
|---|---|---|
| Dirección (fija en el programa) | `api.anthropic.com/v1/messages` | `api.deepseek.com/anthropic/v1/messages` |
| Modelos de partida | `claude-haiku-5-5` y `claude-sonnet-5-6` | `deepseek-flash` para los dos papeles |
| Llave | Empieza con `sk-ant-` | Propia de DeepSeek; una de Anthropic se rechaza |
| Caché | Tres puntos por llamada | No se marca: DeepSeek guarda en caché por su cuenta |
| Pensar antes de responder | Los modelos nuevos piensan siempre; la persona elige cuánto se esfuerzan en lo rutinario y al analizar (D-ASIST-14) | Encendido (poco en lo rutinario, más en lo de criterio); se puede apagar |
| Precios de partida | Los de D-ASIST-03 | Fuera de horario punta; en punta cobra el doble |

Con Anthropic, además, el modelo puede buscar en internet cuando el trabajo es encontrar clientes nuevos
(D-AG-22). La búsqueda la hace el proveedor, cuesta US$10 cada mil y se suma al gasto del asistente.

Reglas que no dependen del proveedor: la dirección no se escribe a mano (así la llave y los datos no
pueden salir hacia otro lado), cada proveedor guarda su propia llave, la llave no vuelve a la
interfaz, y lo que no se deshace lo confirma la persona. Cuando el modelo piensa, lo pensado no se
muestra pero vuelve tal cual en la llamada siguiente: la API de DeepSeek rechaza la llamada si falta. La
de Anthropic la rechaza al revés: si cambió algo anterior, lo pensado hasta ahí no puede ir (D-ASIST-14).
Si el proveedor responde con otro nombre de modelo (una versión con fecha), el gasto se calcula con
el precio del modelo pedido.

Paso a paso para conectarlo: `docs/recetas/asistente-con-deepseek.md` y, con Kimi, `docs/recetas/asistente-con-kimi.md`.

## IA de NÚCLEO (la IA propia)

Decisión del 12-12-2026 (D-IA-01 a D-IA-04): toda la IA de NÚCLEO saldrá de un servidor propio, y este
asistente con llave de un proveedor externo (Anthropic o DeepSeek) se retira cuando ese camino cubra
la conversación. Mientras tanto conviven: la vía externa no hace nada sin llave, y la IA propia viene
apagada.

| Pieza | Dónde |
|---|---|
| Cliente, validación de respuestas y privacidad | `crates/nucleo-app/src/ia_ops.rs` |
| Modo de prueba (reglas fijas, sin red) | `crates/nucleo-app/src/ia_sim.rs` |
| Configuración (modo, dirección, llave, aviso, prueba) | Configuración → Asistente → IA de NÚCLEO (`IaCard.tsx`) |
| Bandeja de propuestas, registro de pedidos, ficha compacta y exportación | `crates/nucleo-app/src/ia_box.rs`; pantalla Asistente → Bandeja de la IA (`screens/asistente/IaBox.tsx`) |
| Contrato con el servidor | `docs/ia/contrato_api.md`, `docs/ia/openapi.json`, `docs/ia/ejemplos.json` |
| Negocio y casos de prueba, servidor de mentira, verificador | `tools/ia/`, `cargo run -p nucleo-tools --bin ia-simulada` |
| Plan por entregas | `docs/ia/00_AUDITORIA_Y_PLAN.md` |
| Receta | `docs/recetas/ia-de-nucleo.md` |

Hoy (entrega 2) existen el cliente y la bandeja; se le pide a mano desde «Probar con un texto». Que
lea sola los mensajes de la pasada del día llega con la entrega 3 (clasificar y extraer).

## Pendiente

- Probar con una llave real (desde el entorno de desarrollo no se puede): conexión, nombres de modelo,
  caché y lectura del uso.
- Resumen del día por correo junto al informe programado, y avisos escritos por el asistente.
- Tareas fijas (banco, envíos) corridas por NÚCLEO, con el modelo solo para las excepciones.
- Modelos 3D de la cara.
