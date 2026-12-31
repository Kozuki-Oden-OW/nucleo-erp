# NÚCLEO Agentic Engine — Estado de la implementación

Archivo de estado para retomar el trabajo entre sesiones. Se actualiza al cerrar cada tarea.

**Última actualización:** 21-12-2026 · **Rama:** `agentic/pedidos` · **Base:** `fa0a9de` (ya unida a `main` como `8b0f09e`)

**Al 29-12-2026.** Desde la última actualización se sumaron: Kimi como tercer proveedor (D-ASIST-10),
la memoria entre días, el aprendizaje y la pasada completa del asistente (D-ASIST-11 a D-ASIST-13). La
pasada usa las mismas compuertas de esta capa, pero corre en la conversación, no como misión del
Director. Lo que falta está en «Pendientes al 29-12-2026», al final.

Estados: PASSED = hecho y probado aquí (pruebas automáticas); PARTIAL = hay una parte hecha y otra
que falta, dicha en la columna; NOT_STARTED = nada. Ninguna fase de esta rama está aprobada por el
dueño todavía: falta instalarla en Windows y verla funcionar (ver «Verificación manual pendiente»).

| Fase | Misión | Estado | Evidencia y lo que falta |
|---|---|---|---|
| 0 | Auditoría y línea base | APPROVED (dueño, 10-12-2026) | `00_AUDIT.md` a `04_IMPLEMENTATION_ROADMAP.md` |
| 1 | Registro de herramientas y seguridad en el backend | PASSED (8 de 8 tareas; 1.7 parcial) | Tabla de abajo |
| 2 | Misiones persistentes y recuperación | PASSED | `missions.rs`, `agent_effects`; `tests/misiones.rs` (corte a mitad de envío, reintento, idempotencia) |
| 3 | NÚCLEO Director y presupuesto | PASSED | `budget.rs` (reserva atómica), precio por tramo, `assistant_sim.rs`; `tests/presupuesto.rs` (17 casos de costo en tabla + reservas). El asistente crea y sigue misiones con herramientas |
| 4 | Tres flujos completos (cobranza, seguimiento, reposición) | PASSED en pruebas; **sin correr con datos reales** | `flows.rs`; de punta a punta con transporte simulado, sombra y sin duplicados |
| 5 | Centro de control y aprobaciones | PASSED en pruebas y demostración; **sin ver en Windows** | Pantalla «Agentes», bandeja, pausa general, tres perfiles, aviso nativo `approval_out` |
| 6 | Objetivos y eventos | PASSED | `director.rs`; lo programado no repite lo que lleva un especialista |
| 7 | Memoria del negocio | PASSED | `agent_memory.rs` (origen, vigencia, FTS5); el agente solo propone |
| 8 | Agentes adicionales | PASSED en pruebas (29-12-2026, ver «Equipo de NÚCLEO») | **Pedidos** operativo (21-12): OC por correo sin venta, pedidos en borrador y ventas detenidas; solo informa (`orders_watch.rs`, `tests/misiones.rs`). Correo, WhatsApp, despacho, caja e impuestos siguen «en preparación»: necesitan decidir qué IA redacta |
| 9 | Evaluación integral | PARTIAL | 489 casos deterministas nuevos (matrices) + las pruebas de flujo. **Ningún caso evalúa a un modelo de verdad** (inyección, calidad de redacción): eso necesita correr con llave y presupuesto |
| 10 | Piloto en Data Logger | NOT_STARTED | Es del dueño: instalar, encender en sombra y observar (ver `claude/pendientes-del-dueno.md` en el proyecto) |
| 11 | Distribución | PARTIAL | Receta `docs/recetas/misiones-y-agentes.md`, extensión 0.34.0 empaquetada. Falta publicar versión, instalador firmado y página de privacidad |

## Fase 1 por tarea

| Tarea | Entrega | Estado | Hallazgos |
|---|---|---|---|
| 1.0 | Dependencias corregidas y auditoría en la CI | PASSED | H-12: de 12 avisos a 2 exceptuados con motivo |
| 1.1 | Compuerta y registro de llamadas en Rust; guardas contra escalamiento; marca del agente en la auditoría; pantalla «Actividad del agente» | PASSED | H-01, H-04 y H-05 cerrados |
| 1.2 | Identidad del agente y delegación: permiso efectivo = usuario ∩ delegación ∩ nivel ∩ herramienta; topes por operación y vencimiento; tarjeta en Configuración → Claude | PASSED | H-02 cerrado (ver `POLICY_ENGINE.md` §6) |
| 1.3 | Aprobación del backend para enviar al SII (documentos y libros) | PASSED | H-03 cerrado para lo irreversible |
| 1.3b | Aprobación del backend para correo, WhatsApp, cobranza y compra, según la política del negocio (`agent_policy.rs`); aviso nativo `approval_out`; bandeja para las misiones | PASSED | H-15 cerrado para esos cuatro tipos. «Intercambio» (responder un DTE recibido) quedó fuera a propósito: sigue con la confirmación del asistente |
| 1.4 | Contenido externo: herramientas marcadas, encabezado fijo en sus respuestas y rastro de lo que se hace después de leerlo | PASSED | R-06: con el perfil «Prudente» todo lo que sale pide aprobación, venga o no de contenido externo. No se hizo una regla aparte «solo después de leer algo externo» |
| 1.5 | Permiso de Claude y nivel por negocio, leídos por el núcleo; herencia única al actualizar; nada pasa sin un negocio abierto; prueba de aislamiento por el camino del agente | PASSED | H-16 cerrado (`POLICY_ENGINE.md` §7). La llave del puente sigue siendo de la instalación, con su motivo |
| 1.6 | Privacidad, `SECURITY.md` y `TESTING.md` al día | PASSED (la página de privacidad espera la lectura del dueño) | H-06, H-18 |
| 1.7 | Primeros 130 casos del conjunto de evaluación | PARTIAL | Hechos los deterministas (`tests/evaluacion.rs`, `misiones.rs`, `presupuesto.rs`). El proveedor simulado ya existe (AG-06), pero los casos de inyección que evalúan **al modelo** siguen sin escribirse |

## Línea base vigente (rama `agentic/motor`, 19-12-2026)

| Comprobación | Antes de esta rama (`d4d5cab`) | Ahora |
|---|---|---|
| Pruebas Rust (`cargo test --workspace`, TZ=UTC) | 352 en app, db y domain | **489**, 0 fallas (todo el workspace) |
| Pruebas de la interfaz (Vitest) | 288 | **296**, 0 fallas |
| `cargo fmt`, `cargo clippy -D warnings`, `pnpm typecheck` | Aprobados | Aprobados |
| Despacho del modo oficina | 254 atendidos | 298 atendidos, 118 solo en el central |
| Valores normativos en el código | Sin hallazgos | Sin hallazgos (410 archivos) |
| Extensión de Claude | 0.33.0, 108 herramientas | 0.35.0, 113 herramientas |

**No comprobado aquí** (el taller es Linux, sin Windows ni red hacia servicios reales):
el instalador de Windows; los avisos nativos de aprobación; el Director corriendo solo durante horas;
un envío real por SMTP desde una misión; `cargo audit` y `pnpm audit` (no se corrieron en esta
rama); `pnpm build` de producción.

Las pruebas corren con `TZ=UTC`. Con la hora de Chile después de las 21:00,
`cobranza::la_ronda_parte_por_lo_mas_vencido` falla por una mezcla de fecha local y UTC que **ya
existía** antes de esta rama y no se corrigió.

## Verificación manual pendiente (dueño, en Windows)

1. Instalar la versión de esta rama y abrir Configuración → Claude: debe aparecer «Actividad del
   agente» con las llamadas.
2. Pedirle a Claude que envíe al SII un documento timbrado en **certificación**: debe aparecer el
   aviso del sistema con tipo, folio, cliente y total; «No aprobar» no envía nada.
3. Enviar uno a mano, sin Claude trabajando: no debe aparecer ningún aviso nuevo. **Hecho el
   10-12-2026** con las facturas 580 y 581 (enviadas por el dueño, sin aviso).
4. Delegación: en Configuración → Claude, poner un tope de venta bajo, pedirle a Claude que confirme
   una venta mayor y ver que NÚCLEO la rechaza con el motivo; la misma venta confirmada a mano pasa.
5. Acceso por negocio: tras actualizar, Data Logger y FAVOR deben seguir con el acceso que tenían
   (heredado). Apagarlo en uno no debe apagarlo en el otro. Un negocio nuevo parte apagado.

### De esta rama (`agentic/motor`)

6. Actualizar y abrir **Agentes** en el menú: deben verse las cinco pestañas. En Data Logger,
   «Permisos y horario» debe mostrar el aviso «NÚCLEO conservó cómo trabajabas con Claude».
7. Con el perfil «Prudente», pedirle a Claude que envíe un correo de prueba a una casilla propia:
   debe aparecer **un aviso de Windows** con destinatario, asunto y texto. «No aprobar» no envía.
8. Especialistas → Cobranza → «Propone» → Centro de control → «Empezar una misión» → Cobrar lo
   vencido: debe terminar con «Modo sombra» y **no** enviar nada (revisar el registro de correos).
9. Lo mismo con «Con tu aprobación»: debe aparecer en «Por aprobar»; al **rechazar**, no sale nada.
10. Fuera de 08:30–18:00, pedirle a Claude un correo: debe quedar **programado** para la apertura.
11. «Pausar todo» y pedirle algo a Claude: debe responder que los agentes están en pausa.

## Pendientes de dependencias

- `libsqlite3-sys` 0.38 (RUSTSEC-2026-0459): subir `rusqlite` y probar SQLCipher en Windows contra
  una base y un respaldo existentes. Exceptuado en `.cargo/audit.toml`.
- `curve25519-dalek` 4 (RUSTSEC-2026-0620): solo en `nucleo-tools`; no va en el instalador.

## Próxima tarea

Fase 10 (piloto): la hace el dueño en Data Logger, en sombra primero. En paralelo, lo que queda de
programa: casos de evaluación con modelo real, flujo propio para el siguiente especialista
(probablemente «pedidos»), programar respuestas conservando casilla e hilo, y las diez fallas de
operación anotadas en `claude/operacion-bitacora.md`.

## Decisiones pendientes del dueño

1. Leer y aprobar el texto nuevo de la página de privacidad (`apps/web/privacidad/index.html`).
2. Quién paga la IA en NÚCLEO Pro (define el presupuesto de la Fase 3).
3. Principio 19 del encargo: se asumió «no abrir la emisión a otras empresas sin autorización».
4. WhatsApp: se asumió «el agente propone, la persona envía».
5. Horario de envío de los agentes: se dejó 08:30 a 18:00 **todos los días**. ¿Solo de lunes a
   viernes? Se cambia en Agentes → Permisos y horario.
6. Data Logger quedó con la política heredada (no pregunta por correos ni WhatsApp de Claude).
   ¿Pasar a «Prudente»? Significa un aviso de Windows por cada correo que envíe el operador.

## Código productivo modificado

Fase 1: `nucleo-app` (`agentic.rs` nuevo; guardas y marca de auditoría en 12 módulos; envío al SII),
`nucleo-db` (migraciones 60 y 61), `src-tauri` (`agent.rs`, `assistant.rs`, `approval.rs` nuevo),
interfaz (`tools.json`, asistente, Configuración → Claude), `Cargo.lock`, CI y `.cargo/audit.toml`.

Tarea 1.2: `nucleo-app` (`delegation.rs` nuevo; `require` y `can` en `core_ops.rs`; topes en
`sales_ops.rs`, `sii_ops.rs`, `finance_ops.rs`, `purchase_ops.rs`, `comex_ops.rs`; vencimiento en
`agentic.rs`; `sync_ops.rs`), `nucleo-db` (migración 62), `src-tauri` (`assistant.rs`, `main.rs`,
despacho de oficina), interfaz (`DelegationCard.tsx`, datos y demostración).

Tarea 1.5: `nucleo-app` (`agentic.rs`: `agent_access`, `set_agent_access`, `inherit_agent_access`,
`agent_call`), `src-tauri` (`agent.rs`: el puente lee el acceso del negocio abierto; `assistant.rs`),
interfaz (`host.tsx`, `ClaudeSection.tsx`). Sin migración: usa `settings`.

Tarea 1.4 (primera parte): `tools.json` (`externo`), `agentic.rs` (rastro `after_external`),
`company.rs`, migración 63, `tools.ts` (encabezado), «Actividad del agente». Extensión 0.27.0.

Rama `agentic/motor` (fases 1.3b a 7): `nucleo-db` (migraciones 68 a 73), `nucleo-app`
(`agent_policy.rs`, `agents.rs`, `missions.rs`, `flows.rs`, `budget.rs`, `assistant_sim.rs`,
`director.rs`, `agent_memory.rs` nuevos; compuerta de salida en `mail_ops.rs`, `mail_schedule.rs`,
`wsp_ops.rs`, `collect_ops.rs`; reserva en `assistant_ops.rs`; `auto_ops.rs`; pausa en `agentic.rs`),
`src-tauri` (`agentes.rs` nuevo, `approval.rs`, `assistant.rs`, `mail.rs`, `wsp.rs`, `auto.rs`,
`commands.rs`, `main.rs`, despacho de oficina), interfaz (`screens/agentes/Agentes.tsx`,
`lib/agentes.ts`, `data/demo/agentic.ts`, `tools.json` y `tools.ts` con 5 herramientas nuevas,
`assistant/groups.ts`, `loop.ts`, `store.ts`, menú y avisos), extensión 0.34.0.

## Equipo de NÚCLEO (29-12-2026, rama `agentic/equipo`)

| Tarea | Estado | Evidencia y lo que falta |
|---|---|---|
| Asistente con Opus 5.6 y Sonnet 5.6: esfuerzo, espacio para pensar, conversaciones que no se cortan | PASSED en pruebas; **sin ver con la llave del dueño** | `tests/asistente.rs`, `loop.test.ts`; D-ASIST-14 |
| Correo y WhatsApp: qué ya se respondió, contexto del cliente, respuestas anteriores, revisión antes de enviar | PASSED en pruebas | `replies.ts`, `equipo.ts`, `style_ops.rs`; D-AG-21 |
| Caja y banco: cuadre explicado y conciliación por lote | PASSED en pruebas | `bank_square`, `conciliar_lote`; D-BANCO-09 |
| Pedidos e inventario: orden de compra del correo a la venta, órdenes a proveedores, recepción y ajustes | PASSED en pruebas | `equipo.ts`; receta `pedido-desde-una-orden-de-compra.md` |
| Clientes nuevos y oportunidades | PASSED en pruebas; la búsqueda en internet, **sin ver con la llave del dueño** | `growth_ops.rs`, pantalla «Clientes nuevos»; D-AG-22 |
| Turnos y autonomía ganada (fase 8: Correo, WhatsApp, Despacho, Caja, Impuestos, Inventario y Comercial) | PASSED en pruebas | `shift_ops.rs`, `runShift`; D-AG-24 |
| Recados y avisos nuevos del asistente (DUET) | PASSED en pruebas | `team_ops.rs`, `duet.ts`; D-AG-23 |
| Prueba de calidad con el modelo de verdad (fase 9) | PARTIAL | `evalua.ts` con catorce situaciones, calificadas con reglas. Falta **correrla** con la llave del dueño y ajustar según lo que falle |
| Respuestas automáticas de correo y WhatsApp, con la IA local primero | PASSED en pruebas (30-12-2026); **sin ver con mensajes reales** | `auto_reply_ops.rs`, `auto.ts`, `tests/respuestas.rs`, `auto.test.ts`; D-AG-26 a D-AG-28 |

## Pendientes después del equipo

1. Piloto con datos reales (fase 10): encender Correo «con aprobación» y mirar una semana.
2. Correr «Probar cómo responde» con el modelo y el esfuerzo elegidos.
3. El asistente en los otros computadores de la oficina: hoy trabaja solo en el central.
4. Instalador firmado y página de privacidad aprobada (fase 11).
5. Avatares humanos, voz propia con acento chileno y avatar a la medida de cada negocio.

## Pendientes al 29-12-2026 (antes del equipo; quedan como historia)

**NÚCLEO Agéntico**

1. Piloto con datos reales (fase 10), empezando por Cobranza en «Propone». Lo enciende el dueño.
2. Especialistas que faltan (fase 8): Correo, WhatsApp, Despacho, Caja e Impuestos. La pasada del
   asistente cubre hoy ese trabajo cuando se la piden; un especialista lo haría por su cuenta.
3. Evaluación con un modelo de verdad (fase 9): instrucciones escondidas en correos y páginas, calidad
   de las respuestas y qué modelo acierta más por lo que cuesta. Necesita llave y un presupuesto.
4. La pasada como misión programada: a una hora fija y sin que la persona la pida.
5. Distribución (fase 11): instalador firmado y página de privacidad aprobada.

**Asistente y NÚCLEO DUET**

6. Avisos de Windows con NÚCLEO minimizado (pide una dependencia nueva).
7. Pendientes del banco y de la cobranza entre los avisos.
8. Recordatorios para crecer y cuidar clientes: quién no compra hace tiempo, a quién escribirle.
9. Recados entre usuarios del negocio.
10. Asistente en los otros computadores de la oficina: hoy trabaja solo en el central.
11. Avatar: modelos humanos, voz propia con acento chileno y avatar a la medida de cada negocio.
