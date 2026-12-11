# Fase 0 — Auditoría del ERP

**Proyecto:** NÚCLEO ERP · **Fecha:** 10-12-2026 · **Commit auditado:** `3a15df7` (rama `main`, igual a `origin/main`)
**Estado de la fase:** PASSED (pendiente de aprobación del dueño para pasar a APPROVED)

Esta auditoría se hizo leyendo el código y corriendo las pruebas. No es una prueba de penetración.
Cada hallazgo cita el archivo donde se comprueba. Lo que no se pudo comprobar se dice.

## 1. Resumen

NÚCLEO ya es un ERP con un agente funcionando: 92 herramientas, un asistente interno con medidor
de gasto, acceso para Claude por MCP, tareas programadas, recetas y una auditoría encadenada. La
base es sólida: 339 pruebas en Rust y 174 en la interfaz pasan, sin advertencias.

Lo que falta para ser un ERP agéntico confiable no es más inteligencia, es **dónde viven los
controles**. Hoy el nivel de acceso del agente, la lista de acciones que se confirman y el motor
que ejecuta las herramientas están en la interfaz (TypeScript). El backend en Rust conoce los
permisos del usuario, pero no sabe qué herramienta pidió el agente ni con qué nivel. Esa es la
primera cosa que hay que cambiar, y es de bajo riesgo porque se agrega sin quitar nada.

No se encontró ningún hallazgo P0. Hay 7 hallazgos P1, 10 P2 y 4 P3. Uno de los P1 no es de la
capa agéntica y se arregla rápido: 11 avisos de seguridad conocidos en dependencias que van en el
instalador (H-12).

## 2. Arquitectura real comprobada

| Pieza | Lo que hay | Tamaño |
|---|---|---|
| Espacio de trabajo | 8 miembros, versión 0.7.1, edición 2024, Rust 1.97.0, AGPL-3.0-or-later, autor FAVOR SpA | `Cargo.toml` |
| `nucleo-domain` | Cálculo puro (dinero, precios, remuneraciones, COMEX). Sin entrada ni salida | 4.782 líneas, 57 pruebas |
| `nucleo-rules` | Paquetes normativos firmados (ed25519). **No lo usa la aplicación** (ver H-11) | 584 líneas, 10 pruebas |
| `nucleo-db` | SQLite con SQLCipher, 59 migraciones, 141 sentencias `CREATE TABLE` (incluye reconstrucciones), 46 disparadores | 9.816 líneas, 37 pruebas |
| `nucleo-io` | Respaldos `.erpbackup` cifrados | 1.419 líneas, 14 pruebas |
| `nucleo-dte` | Documentos tributarios: XML, firma, timbre, intercambio | 3.366 líneas, 22 pruebas |
| `nucleo-app` | Casos de uso: 55 módulos, 314 verificaciones de permiso | 40.845 líneas, 179 pruebas |
| `src-tauri` | Capa Tauri 2: 343 comandos, puente del agente, navegador, modo oficina | 9.232 líneas, 19 pruebas |
| Interfaz | React 19 + TypeScript 7 + Vite 8 + Tailwind 4 | 39.429 líneas, 174 pruebas |
| `apps/web` | Sitio estático www.nucleoerp.cl (18 páginas) | — |
| `integraciones` | Puente de WhatsApp (Node + Docker) y plugin de WooCommerce | — |

Reglas que el código cumple:

- Un negocio abierto a la vez, con su propia base cifrada y su propia clave (almacén de Windows).
- Una conexión por negocio, protegida por un `Mutex` (`commands.rs`, `AppState`).
- Cada caso de uso que escribe lo hace en una transacción junto con su registro de auditoría.
- La auditoría es de solo inserción y encadenada con hash (`0001_nucleo_base.sql`).
- Las llamadas a la red siguen el patrón **preparar → llamar → registrar**: no se retiene la
  sesión mientras se espera a Anthropic, al SII, al correo, a Mercado Libre, a WooCommerce ni a
  WhatsApp (`assistant.rs`, `sii.rs`, `woo.rs`, `ml.rs`, `wsp.rs`, `auto.rs`).
- La ventana no tiene red ni shell: la CSP solo permite `self` e IPC, y las capacidades de Tauri
  son `core:default` más los diálogos de abrir y guardar.

## 3. Lo agéntico: qué existe, qué está solo en documentos y qué falta

### 3.1 Implementado y probado

| Capacidad | Dónde | Notas |
|---|---|---|
| Catálogo de 92 herramientas | `apps/desktop/src/agent/tools.json` | 39 de nivel «ver», 13 «borradores», 40 «completo». Idéntico al de la extensión (lo exige la CI) |
| Motor de herramientas | `apps/desktop/src/agent/tools.ts` (1.738 líneas) | 83 llaman al backend; 9 operan la pantalla o el navegador |
| Acceso para Claude (MCP) | `src-tauri/src/agent.rs` | Servidor en 127.0.0.1, puerto y llave al azar por sesión, apagado por defecto |
| Asistente interno | `assistant_ops.rs`, `assistant/loop.ts` | Dos modelos (rápido y de criterio), herramientas por grupo, tope de 40 pasos, botón «Detener» |
| Medidor de gasto | `assistant_usage` (migración 53) | Por llamada: tarea, modelo, tokens, costo en nanodólares, usuario. Tope mensual |
| Datos del día calculados por NÚCLEO | `assistant_facts` | El modelo redacta; no calcula |
| Tareas programadas | `auto_ops.rs`, `collect_ops.rs`, `digest_ops.rs`, `recurring_ops.rs`, `mail_schedule.rs` | Cobranza, informe, cobros recurrentes y correos programados. Una vez por día |
| Recetas | `docs/recetas` (14) | El asistente las lee con la herramienta `receta` |
| Zonas solo para la persona | `agent/dom.ts` | `data-agent-human` (31 usos en 14 archivos) y `data-agent-secret` (4) |
| Aprobación nativa de firma | `browser.rs`, `browser_sign` | La única aprobación que vive en el backend: diálogo del sistema, una por documento |
| Guardas «solo la persona» en Rust | 16 puntos con `via_agent` | Llave del asistente, clave de firma, envío por correo y WhatsApp, cobranza, recurrentes |

### 3.2 Solo en documentos

| Capacidad | Documento | Estado en el código |
|---|---|---|
| Memoria del negocio | `AGENTE_MENTE_DEL_NEGOCIO.md` | No existe tabla ni herramienta. El propio documento dice «por construir» |
| Autonomía por tarea que crece con la evidencia | Mismo documento | No existe |
| Paquetes normativos firmados en uso | `ARCHITECTURE.md`, `TAX_RULES.md` | El crate existe; la aplicación no lo usa y `rules/` está vacía |
| `cargo audit` y `pnpm audit` en la CI | `SECURITY.md` | No están en `ci.yml` |

### 3.3 No existe

Misiones persistentes, objetivos con indicador, registro de agentes, identidad propia del agente,
política de riesgo en Rust, aprobaciones ligadas a los datos exactos, motor de eventos con
bandeja de salida para las operaciones del negocio, reserva de presupuesto, proveedor de IA
intercambiable, proveedor simulado para pruebas de extremo a extremo, registro persistente de
llamadas a herramientas y centro de control.

## 4. Hallazgos

### P1 — alto

**H-01. El nivel de acceso del agente se verifica solo en la interfaz.**
`agent.rs` (`dispatch`) reenvía cada llamada a la ventana sin mirar el nivel. La verificación
está en `tools.ts` (`allowed`). Rust nunca sabe qué herramienta se pidió. Contradice la regla de
`ARCHITECTURE.md` §2 («la UI nunca decide permisos»). Fue una decisión registrada (D-AGENT-02),
razonable para partir; ahora es el límite principal.

**H-02. «Lo hace el agente» es una marca que se enciende desde afuera, no una identidad.**
`CompanySession.via_agent` es un booleano. Para Claude lo enciende `agent.rs` (`mark_session`);
para el asistente interno lo enciende la interfaz con el comando `assistant_scope`. El agente
actúa con todos los permisos del usuario de la sesión: no hay un subconjunto delegado, ni
límites de monto, ni caducidad.

**H-03. Las aprobaciones de lo irreversible viven en la interfaz o en el propio modelo.**
- La lista de acciones que se confirman es `CONFIRM` en `assistant/groups.ts` y solo rige para
  el asistente interno.
- `emitir_venta_sii` y `corregir_venta` usan un parámetro `confirmar` que escribe el mismo
  modelo: el agente puede aprobarse a sí mismo.
- Para Claude por MCP, NÚCLEO no pide ninguna aprobación propia al timbrar (`sii_issue`) ni al
  enviar al SII (`sii_send_apply`); depende de la aprobación de la app de Claude.
- Ninguna aprobación queda ligada a los datos exactos, ni caduca, ni se invalida si la venta
  cambia después.

**H-04. Con «Acceso completo», las herramientas de pantalla llegan a pantallas de control.**
`clic` y `escribir` operan cualquier pantalla que no esté marcada. No tienen marca
`Users.tsx` (usuarios y roles), `ClaudeSection.tsx` (el propio nivel de acceso del agente) ni
las de seguridad y numeración. En Rust, `agent_update` no revisa la sesión y la gestión de
usuarios (`core_ops.rs`) no tiene guarda `via_agent`. Un agente con acceso completo podría
cambiar roles o su propio nivel. No se observó que ocurra; el camino existe.

**H-05. La auditoría no siempre dice que fue el agente, y no hay registro de llamadas.**
43 casos de uso anotan el nombre de usuario simple en vez de `actor_name()`, entre ellos
`sii_issue`, `sii_send_apply`, la gestión de usuarios, las series y las reglas del banco. Lo que
el agente haga ahí queda como hecho por la persona. Además, las llamadas a herramientas solo se
cuentan en memoria (`calls`, `last_call` en `agent.rs`): no queda qué se pidió, con qué
argumentos ni qué respondió.

**H-06. La política de privacidad y `SECURITY.md` contradicen al código.**
La página de privacidad (12-10-2026) dice que los datos «nunca se envían a terceros» y que «no
se solicitan, guardan ni transmiten credenciales tributarias». Hoy el código guarda el
certificado digital, la clave de firma y el acceso a e-Boleta; emite directo al SII; y, si el
dueño lo activa, envía datos del negocio a Anthropic, al servidor de correo, a Mercado Libre y a
WooCommerce. Todo es opcional y lo activa la persona, pero el texto publicado no lo dice.
`SECURITY.md` conserva la misma regla (ADR-003) y afirma «sin HTTP».

**H-12. Hay avisos de seguridad conocidos en dependencias y la CI no los revisa.**
`cargo audit` (base RustSec del 10-12-2026, 536 dependencias) reporta 12 avisos en 6 crates y 9
advertencias. 11 de los 12 llegan al instalador:

| Crate | Versión | Avisos | Corregido en | Llega por |
|---|---|---|---|---|
| `lettre` | 0.11.24 | 5: inyección de comandos SMTP por saltos de línea, inyección de cabeceras, denegación de servicio y dos que no aplican al uso de NÚCLEO (transporte a archivo y `wasm32`) | 0.11.26 | Correo de la empresa |
| `serde_json` | 1.0.151 | 3: desborde de pila al leer JSON no confiable y dos de validación | 1.0.157 | Todas las respuestas de servicios externos |
| `libsqlite3-sys` | 0.38.2 | 1 (medio, 6,8): CVE de SQLite | 0.39.0 | `rusqlite` 0.40 |
| `url` | 2.5.8 | 1: desborde de pila en `Url::origin()` | 2.5.9 | `lettre`, Tauri |
| `cookie` | 0.18.2 | 1 (medio, 6,5): nonces repetidos en procesos que se bifurcan | 0.18.3 | Tauri |
| `curve25519-dalek` | 4.1.3 | 1: error aritmético en AVX-512 | 5.1.0 | Solo `nucleo-tools`; no va en el instalador |

Ninguno tiene puntaje crítico. `lettre`, `serde_json`, `url` y `cookie` se corrigen subiendo la
versión de parche. SQLite exige subir `rusqlite`, que hay que probar con SQLCipher.
En la interfaz, `pnpm audit --prod` no reporta nada; el `pnpm audit` completo da 6 avisos (1 alto,
4 medios, 1 bajo), todos del servidor de desarrollo de Vite 8.3.2 (corregidos en 8.3.3), que no
va en el instalador. `SECURITY.md` prometía estas revisiones en la CI y no están en `ci.yml`.

### P2 — medio

**H-07. Una tarea interrumpida se pierde.** La conversación del asistente vive en memoria
(`assistant/store.ts`). Si NÚCLEO se cierra a mitad de una tarea, no queda plan, ni pasos
hechos, ni cómo retomarla.

**H-08. El tope de gasto se revisa antes de llamar, sin reserva.** `assistant_plan` compara lo
gastado con el tope y deja pasar. Con varias tareas a la vez se podría superar. Hoy las
llamadas van de a una, así que el riesgo actual es bajo; con agentes en paralelo deja de serlo.

**H-09. Operaciones externas sin estado «en curso».** `sii_send_plan` y el plan de correo no
escriben nada antes de salir a la red. Si NÚCLEO se cae entre el envío y el registro, el
documento queda «firmado» aquí y recibido allá. El SII rechaza un folio repetido, así que el
daño está acotado; un correo sí se duplicaría.

**H-10. El programador de tareas es un temporizador de la interfaz.** `AppShell.tsx` llama a
`auto_run` cada 5 minutos y al estado del SII cada 2. Sin ventana no corre nada, y hay dos
temporizadores distintos sin una cola común.

**H-11. `nucleo-rules` no está conectado.** Ningún `Cargo.toml` de la aplicación depende de él;
solo lo usa `tools/nucleo-tools`. Los valores normativos viven en las tablas `rule_sets` y
`rule_values` (`core_ops.rs`). `tools/check_normativa.py` sí impide valores en el código.

**H-13. El costo se subestima en pedidos largos.** Los identificadores `claude-haiku-5-5` y
`claude-sonnet-5-5` y sus precios por defecto coinciden con la documentación oficial al
10-12-2026. Pero Haiku 5.5 cobra cinco veces más cuando el pedido supera 100.000 tokens, y
`cost_nano` usa un solo precio. El uso de Claude por la extensión no se mide en NÚCLEO.

**H-14. La lógica de las herramientas vive en TypeScript.** Flujos como `corregir_venta`,
`consultar_rut` o `emitir_venta_sii` se componen en la interfaz. No se pueden usar desde el
modo oficina, desde el celular ni desde un futuro servicio sin ventana.

**H-15. La lista de confirmaciones no cubre todo lo que tiene efecto.** No están
`confirmar_venta`, `registrar_cobro`, `conciliar_movimiento_banco`, `actualizar_productos`
(precios), `cargar_folios_sii`, `crear_libro_sii`, `web_ingresar` ni `clic`.

**H-16. El puente del agente no está ligado a una empresa.** Atiende al negocio que esté
abierto. La configuración del nivel (`claude.json`) es de la instalación, no del negocio. El
aislamiento entre empresas es fuerte (base y clave separadas), pero no hay una prueba que lo
compruebe por el camino del agente.

**H-17. El puente de WhatsApp usa una librería no oficial.** `integraciones/whatsapp` usa
`whatsapp-web.js`. Su propio README advierte que no es la API de Meta. Sirve para atención
normal; un agente que envíe solo aumenta el riesgo de bloqueo del número.
*Cerrado el 11-12-2026 (D-WSP-02): el puente se retiró; WhatsApp se usa en WhatsApp Web dentro del
Navegador de NÚCLEO, sin librería de terceros.*

### P3 — bajo

- **H-18.** `TESTING.md` dice 85 pruebas en Rust y 3 en la interfaz; son 339 y 174.
- **H-19.** Comentarios y decisiones hablan de «78 herramientas»; son 92.
- **H-20.** `now_local` en `agent.rs` devuelve hora UTC pese al nombre.
- **H-21.** Las llaves de las integraciones viven en `integrations.config_json`, dentro de la
  base cifrada. Es una decisión registrada; conviene decir en la ayuda que los respaldos las
  incluyen.

## 5. Diferencias entre el encargo y lo que hay

| El encargo supone | Lo comprobado |
|---|---|
| Normativa versionada en `nucleo-rules` | El crate existe, pero la aplicación no lo usa (H-11) |
| No habilitar emisión tributaria productiva antes de las autorizaciones | Data Logger ya emite en producción desde NÚCLEO (ambiente `palena`, 79 documentos, folios 563–662). El sitio dice que el plan se abre «cuando el SII autorice». Hay que precisar si el principio 19 se refiere a empresas nuevas |
| Sin Node.js adicional | Cumplido desde el 11-12-2026: el puente de WhatsApp (Node en Docker) se retiró (D-WSP-02) |
| Automatizaciones en `auto_ops.rs` | Sí, pero las dispara la interfaz (H-10) |
| Herramientas disponibles para agentes | Sí, 92, ejecutadas en la interfaz (H-01, H-14) |
| Medición de consumo de IA | Sí para el asistente interno. En Data Logger está sin conectar: 0 llamadas en 2026-12. Todo el trabajo agéntico actual pasa por la extensión de Claude y no se mide |

## 6. Estado real de la integración tributaria

- Emisión propia de factura (33 y 34), guía (52), notas (56 y 61) y boleta (39 y 41), con
  firma, timbre, envío, consulta de estado, libros e intercambio. 13 pruebas de integración y
  13 de firma.
- En producción para Data Logger Chile SpA. Emitir sigue siendo decisión de la persona.
- F29 y F22 son borradores para preparar, con casos de referencia (`golden/`). El sitio avisa
  que los cálculos tributarios y de sueldos están en revisión por un contador.

## 7. Fortalezas que se conservan

1. Permisos verificados en Rust en cada caso de uso (314 puntos).
2. Auditoría encadenada de solo inserción, con verificación.
3. Patrón preparar → llamar → registrar en toda la red.
4. El modelo no calcula: NÚCLEO calcula y el modelo redacta (D-ASIST-05).
5. La llave de IA no vuelve a la interfaz ni la ve el modelo; probado.
6. Herramientas por grupo y caché: una tarea rutinaria cuesta poco (D-ASIST-02).
7. Sin telemetría. El ERP funciona completo con la IA apagada.
8. Una aprobación nativa bien hecha (`browser_sign`) que sirve de modelo.

## 8. Lo que no se comprobó

- `pnpm tauri build` (instalador de Windows): no corre en Linux. Lo construye la CI.
- Comportamiento en Windows real, rendimiento con volumen y recuperación ante apagado: no se
  probaron en esta fase.
- Costo real facturado por Anthropic: NÚCLEO solo estima.
