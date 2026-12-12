# IA local de NÚCLEO — Fase 1: auditoría y plan

**Fecha:** 12-12-2026 · **Código auditado:** rama `agentic/correo-casillas` (`8465f03`) · **Estado:** plan
aprobado por Kozuki el 12-12-2026 (sección 8). **Entregas 1 y 2 hechas** (ramas `ia/entrega-1` e `ia/entrega-2`); sigue la 3.

Responde al documento «Preparar NÚCLEO para su IA local». Decisión del dueño (12-12-2026): la IA corre en
**un servidor de FAVOR** (Ryzen 7 5700X, 32 GB, RTX 3060 de 12 GB, Ubuntu Server, vLLM, Tailscale) y
atiende a NÚCLEO y a los clientes que su capacidad alcance. NÚCLEO y esa IA se diseñan juntos.

## 1. Resumen

- NÚCLEO ya resuelve por código la mayor parte de los 19 procesos: 13 están en N0 hoy y no le piden
  nada a la IA. El trabajo no es mover procesos a código, es **quitarle al modelo la lectura y la
  decisión en los 6 que aún dependen de él**.
- Lo que falta en NÚCLEO es poco y concreto: el cliente de IA con su contrato, la bandeja de
  confirmación con memoria de correcciones, las fichas compactas, la ingesta del proceso 1, el
  registro de resultados y el conjunto de pruebas.
- El documento describe un servidor web con `tenant_id`. NÚCLEO es un programa de escritorio con una
  base cifrada por negocio. Eso cambia cuatro puntos del diseño (sección 5) sin cambiar el objetivo.
- No hay línea base del asistente interno: nunca se ha usado con una llave real. La única medición es
  la del 11-12-2026, operando desde Claude (sección 4).

## 2. Qué es NÚCLEO hoy

| Pieza | Cómo es |
|---|---|
| Programa | Escritorio (Tauri 2). Núcleo en Rust (`crates/nucleo-app`, 378 pruebas), interfaz React/TypeScript (241 pruebas) |
| Datos | Una base SQLite cifrada (SQLCipher) **por negocio**, en el computador del cliente. 65 migraciones |
| Empresas | Aisladas por archivo, no por columna. No existe `tenant_id` |
| Claves | En la base cifrada del negocio. No hay variables de entorno ni servidor propio |
| Red | NÚCLEO llama hacia afuera (SII, correo, tiendas, Anthropic). Nadie puede llamar a NÚCLEO desde internet |
| Herramientas del agente | 103, con esquema JSON, nivel de acceso y clase de riesgo (`apps/desktop/src/agent/tools.json`). Una compuerta en Rust decide cada llamada y la anota (`agentic.rs`, `agent_calls`) |
| IA de hoy | (a) Claude por la extensión, (b) asistente interno contra la API de Anthropic con la llave del negocio (`assistant_ops.rs`, detrás del trait `AssistantHttp`), con medidor de gasto (`assistant_usage`) |
| Tareas solas | `auto_ops.rs`: cobranza, informe y cobros recurrentes, una vez por día, mientras NÚCLEO está abierto |

## 3. Los 19 procesos en el código

«IA hoy» = qué parte hace hoy un modelo (Claude o el asistente). «Brecha» = lo que falta para llegar al
nivel objetivo.

| # | Proceso | Dónde vive | IA hoy | Objetivo | Irreversible | Brecha |
|---|---|---|---|---|---|---|
| 1 | Conocer el negocio | Solo documento (`AGENTE_MENTE_DEL_NEGOCIO.md`). Piezas: `inbox_ops.rs` (correos y adjuntos), `whatsappWeb.ts`, Navegador | Todo: lo lee Claude | N4+N5 de noche | No | Falta la ingesta completa, leer Excel y Word (hoy solo PDF con texto; no hay OCR), redes, y dónde guardar la ficha |
| 2 | Permisos del agente | `delegation.rs`, `agentic.rs`, migración 62 | Nada | N0 | — | **Ninguna.** Permisos, topes por venta, cobro y gasto, y vencimiento ya se validan en Rust |
| 3 | Pasada diaria | `pasada_del_dia` (`tools.ts`), `inbox.ts`, `mailBank.ts` | Decide el orden y lee los mensajes de clientes | N0 orquesta, N4 clasifica | Según paso | Falta el orquestador programado y enviar cada mensaje de cliente a clasificar |
| 4 | Mesa de pedidos | `desk_ops.rs` | Nada | N0 | — | Menor: no hay alerta propia de «pedido detenido hace N días» |
| 5 | Cierre diario | `ml_ops.rs`, `bank_ops.rs`, `bank_rules.rs` | Lee el portal de Mercado Libre y la cartola en el navegador | N0 | No | Mercado Libre no permite crear la aplicación: se lee el portal. Falta dejarlo como flujo y lector grabados |
| 6 | Cotizaciones | `sales_ops.rs`, `quote_doc_ops.rs`, `lib/quotePdf.ts` | Interpreta lo que pide el cliente | N0+N2, N4 extrae | Enviar | Falta `ia/extraer` (texto → líneas). Precios, numeración y PDF ya son de NÚCLEO |
| 7 | Responder WhatsApp | `whatsappWeb.ts`, `wsp_ops.rs`, respuestas en `library_ops.rs` | Lee y redacta | N1→N3→N5 | Enviar | Falta la bandeja de borradores y guardar la pregunta junto a la respuesta aprobada |
| 8 | Pedidos WooCommerce | `woo_ops.rs` (API) | Nada | N0 | — | Ninguna |
| 9 | Ventas Mercado Libre | `ml_ops.rs` + portal | Lee el portal | N0 | — | Igual que el 5 |
| 10 | Factura SII | `sii_ops.rs`, `sii_venta.rs`, `nucleo-dte` | Nada | N0 | **Sí** | Ninguna. La IA no participa |
| 11 | Boleta electrónica | `nucleo-dte` (39 y 41), e-Boleta por navegador | Nada | N0 | **Sí** | Ninguna |
| 12 | Guía y su factura | `guide_ops.rs` | Nada | N0 | **Sí** | Ninguna |
| 13 | Corregir venta | `sale_correct.rs` | Interpreta el cambio pedido | N0, N4 opcional | No | Opcional: `ia/extraer` tipo «corrección» |
| 14 | Certificación SII | Receta; libros y folios en `sii_ops.rs` | Sigue la receta | N0 | Sí | Falta un asistente con lista de pasos en pantalla. Es una vez por empresa: baja prioridad |
| 15 | Cobranza | `collect_ops.rs` | Nada | N0+N2 | Enviar | Ninguna |
| 16 | Cuadrar con el banco | `bank_ops.rs`, `bank_rules.rs` | Lee la cartola en el navegador; decide lo que no tiene regla | N0, N4 sugiere | Registra dinero | Falta bajar la cartola por flujo grabado y `ia/sugerir_conciliacion` para lo que queda sin regla |
| 17 | Recurrentes, informe, meta | `recurring_ops.rs`, `digest_ops.rs` | Nada | N0+N2 | Enviar | Ninguna. El comentario de 2–3 líneas es opcional |
| 18 | Series y certificados | `serial_ops.rs` | Nada | N0 | — | Ninguna |
| 19 | Envío Bluexpress | `webFlow.ts`, `ship_ops.rs` | Recorre el portal paso a paso | N0 | **Pago** | Bluexpress no tiene API. El flujo se graba en el próximo envío real; el pago sigue siendo de la persona |

**Cuenta:** 13 procesos sin brecha de IA (2, 4, 8, 10, 11, 12, 14, 15, 17, 18 y, con flujos grabados, 5, 9
y 19). Seis le piden algo a la IA: 1, 3, 6, 7, 16 y, opcional, 13.

## 4. Línea base

| Medida | Valor | De dónde sale |
|---|---|---|
| Llamadas del asistente interno | 0 | Nunca se conectó una llave: «Sin llamadas en 2026-12» |
| Operación de un tramo del 11-12 desde Claude | 66 pasos, 102 llamadas a herramientas, ~53.000 tokens leídos y ~28.000 escritos | Medición de la sesión |
| En qué se fue lo leído | Páginas web ~30 %, correos ~17 %, pantallas de configuración ~10 % | La misma medición |
| Definiciones de herramientas para la pasada | 29.000 caracteres (antes 52.000) | Medido en el código |
| Latencia p50 y p95 | Sin dato | No se registra hoy |

Lo honesto: la línea base real se obtiene con el registro de eventos (sección 6, entrega 2) corriendo
unos días. Hasta entonces, cualquier porcentaje de «resuelto sin IA» es una estimación.

## 5. Lo que cambia respecto del documento

| El documento pide | En NÚCLEO conviene | Por qué |
|---|---|---|
| `GET /ia/ficha/...` que la IA consulta | **NÚCLEO arma la ficha y la envía dentro de cada pedido** | La IA no puede llamar a un programa de escritorio detrás de la red del cliente. Así además el servidor no guarda datos de ningún negocio |
| `tenant_id` en todas las tablas | Identificador del negocio **solo en el contrato** y en el registro de uso | Cada negocio ya es una base aparte. Agregar la columna no aísla más y obliga a migrar todo |
| Credenciales en variables de entorno | Siguen en la base cifrada. La llave de la IA se escribe en Configuración, como la de Anthropic | No hay servidor de NÚCLEO donde poner variables |
| Procesos 5, 9 y 19 «por API» | Flujos y lectores grabados en el Navegador de NÚCLEO | Mercado Libre, el banco y Bluexpress no ofrecen API utilizable hoy |
| `catalogo_procesos.yaml` | El mismo catálogo en JSON, y cada proceso nombra las herramientas que usa de `tools.json` | Una sola lista de herramientas; el programa ya lee JSON y no suma una dependencia |
| Cola nocturna | Cola persistente en NÚCLEO que envía los lotes cuando está abierto; la noche la administra el servidor | NÚCLEO no corre con el computador apagado |

Puntos que el documento no cubre y hay que agregar al contrato:

- **Identidad y cupo.** Cada pedido lleva una llave por negocio; el servidor la usa para el cupo y el cobro.
- **Acceso.** Tailscale sirve para los equipos de FAVOR. Un cliente necesita una dirección https pública
  delante del servidor, o instalar Tailscale. Es decisión del equipo de la IA, pero define `IA_URL`.
- **Caída del servidor.** Es una sola máquina (un corte de luz la apaga). El modo sin IA no es un extra:
  es el estado normal al que NÚCLEO debe volver sin perder nada.
- **Privacidad.** Con la IA en un servidor de FAVOR, el texto de correos y WhatsApp de cada cliente sale
  de su computador. NÚCLEO promete lo contrario. Propuesta: apagado de fábrica, se activa por negocio
  con un texto claro, se envía solo el mensaje a clasificar y la ficha mínima, y el servidor no guarda
  contenido. Hay que actualizar la página de privacidad.

## 6. Qué ya existe de la Fase 2

| Punto | Estado | Detalle |
|---|---|---|
| 4.1 Catálogo de procesos | Parcial | Existen las 103 herramientas y 17 recetas. Falta el catálogo por proceso con frases de ejemplo |
| 4.2 Herramientas con permisos y topes | **Hecho** | Compuerta en Rust, delegación, topes, vencimiento |
| 4.3 Fichas IA | Falta | Hay consultas completas, no fichas compactas |
| 4.4 Plantillas | Parcial | Correo (envío, cobro, promoción), cotización en PDF, informe, respuestas guardadas. Faltan confirmación de pago y recordatorios |
| 4.5 Caché y aprendizaje | Parcial | Reglas de banco: hecho. Preguntas frecuentes: se guarda la respuesta, falta la pregunta original. Códigos arancelarios: sin revisar |
| 4.6 Bandeja de confirmación | Falta | Hoy son avisos sueltos; solo el envío al SII deja registro (`agent_approvals`) |
| 4.7 Cola de trabajos | Parcial | Tres tareas diarias y correos programados. Falta una cola general con prioridad |
| 4.8 Registro de eventos | Parcial | `agent_calls` y `assistant_usage`. Falta el resultado (aprobado, editado, rechazado) y la corrección |
| 4.9 Multiempresa | Hecho en datos | Falta la llave por negocio y el registro de uso para cobrar |
| 4.10 Modo sin IA | Principio vigente | Falta el cliente con modo `simulado`, `local` o `apagado` |

## 7. Plan priorizado

Cada entrega va en su rama, con pruebas, y no cambia lo que hoy funciona con la IA apagada.

| # | Entrega | Qué incluye | Cómo se mide |
|---|---|---|---|
| 1 ✔ | Contrato y cliente | `docs/ia/contrato_api.md` + OpenAPI; módulo `ia_cliente` en Rust con modo simulado, local y apagado; servidor simulado; negocio de prueba con datos ficticios | Las pruebas del contrato pasan contra el simulado; con el modo apagado no cambia ninguna prueba actual |
| 2 ✔ | Bandeja y registro | Propuestas (aprobar, editar, rechazar) con la corrección guardada; tabla `ia_eventos`; exportación | Cada propuesta deja un evento con su resultado |
| 3 | Clasificar y extraer | Mensajes de clientes de la pasada → `ia/clasificar`; solicitud de cotización → `ia/extraer` (nunca precios) | % de mensajes que no necesitaron modelo; aciertos contra el conjunto de pruebas |
| 4 | Preguntas frecuentes y borradores | Guardar pregunta + respuesta aprobada; bandeja de borradores de WhatsApp y correo | % de respuestas que salen de lo ya aprobado |
| 5 | Catálogo de procesos | Los 19 procesos con esquema, pasos y 15–30 frases cada uno | La IA arma su router solo con ese archivo |
| 6 | Fichas e ingesta | Fichas de empresa, cliente, producto y pedido; ingesta del proceso 1 con lectura de PDF, Excel y Word | Tamaño de cada ficha en tokens; una empresa de prueba completa |
| 7 | Conjunto de pruebas | Mensajes, cotizaciones, WhatsApp y banco reales de Data Logger, anonimizados en el computador de Kozuki. **No se sube al repositorio, que es público** (D-IA-06): queda en una carpeta de su computador y el verificador lo lee desde ahí | Cantidades pedidas en el documento |
| 8 | Cola y panel | Cola con prioridad vivo y lote; panel con % sin modelo, tokens, p95 y aprobación por proceso | El panel muestra datos reales |
| 9 | Flujos grabados | Bluexpress, cartola del banco y ventas de Mercado Libre como flujos y lectores | Llamadas por trámite antes y después |
| 10 | Llave, cupo y uso | Llave por negocio, cupo, registro de uso para cobrar | Un negocio sin cupo queda en modo sin IA |

NÚCLEO DUET (recordatorios de recompra, calibraciones, cotizaciones sin respuesta y posventa) entra
después de la entrega 2: sus acciones se calculan por reglas y salen como propuestas en la bandeja.

## 8. Decisiones de Kozuki (12-12-2026)

| Tema | Decisión | Dónde quedó |
|---|---|---|
| Servidor sin memoria | Sí: «que guarde lo menos posible, que todo se guarde en el computador de escritorio del cliente» | D-IA-02 |
| Asistente conversacional | «Todo saldrá de la IA local de NÚCLEO». La vía de Anthropic se retira cuando el camino propio cubra el chat | D-IA-03 |
| Privacidad | «Que la IA de NÚCLEO solo resuelva las respuestas y los procesos, que no guarde nada; la privacidad es lo más importante». Apagada de fábrica, se enciende por negocio con un aviso | D-IA-02 |
| Conjunto de pruebas real | Autorizado, anonimizando en su computador | Entrega 7 |
| Formato del catálogo | El más rápido para el trabajo conjunto: JSON | D-IA-04 |
| Se construyen | Bandeja de confirmación que guarda cada edición y rechazo; fichas compactas de empresa, cliente, producto y pedido; cliente con modo simulado, local o apagado y servidor de mentira; conjunto de pruebas anonimizado; cola nocturna | Entregas 1, 2, 6, 7 y 8 |

### Entrega 1 — qué quedó

| Pieza | Archivo |
|---|---|
| Contrato versión 1, OpenAPI y ejemplos generados | `docs/ia/contrato_api.md`, `openapi.json`, `ejemplos.json` |
| Cliente con los tres modos, validación de respuestas, tapado de secretos y topes | `crates/nucleo-app/src/ia_ops.rs` |
| IA simulada (reglas fijas) | `crates/nucleo-app/src/ia_sim.rs` |
| Servidor de mentira y verificador de un servidor real | `tools/nucleo-tools/src/bin/ia_simulada.rs` |
| Negocio inventado y 19 casos | `tools/ia/negocio_de_prueba.json`, `tools/ia/casos.json` |
| Pantalla | Configuración → Asistente → IA de NÚCLEO |

### Entrega 2 — qué quedó

| Pieza | Archivo |
|---|---|
| Tablas `ia_events` e `ia_proposals` | migración `0066_ia_bandeja.sql` |
| Pedir, registrar, listar, resolver, resumen, ficha compacta y exportación | `crates/nucleo-app/src/ia_box.rs` |
| Pantalla | Asistente → Bandeja de la IA (`IaBox.tsx`), con «Probar con un texto» |
| Decisión | D-IA-05 |

Cada propuesta deja su evento y su resultado (aprobada, corregida o rechazada con motivo). Aprobar no
ejecuta nada todavía, salvo la ficha del negocio, que pasa a acompañar los pedidos. Conectar la bandeja
con el correo, WhatsApp, las cotizaciones y el banco es el trabajo de las entregas 3 y 4.

Medición de la entrega 1: los 19 casos cumplen el contrato y aciertan contra la simulada, en el programa y por la red.
Con el modo apagado no cambió ninguna prueba anterior. No se agregó ninguna migración ni dependencia.

## 9. Lo que no se toca

La lógica tributaria del SII, los topes y permisos, el banco en solo lectura y la regla de que pagar,
firmar y aceptar lo decide la persona. La IA devuelve propuestas; NÚCLEO valida y pide confirmación.
