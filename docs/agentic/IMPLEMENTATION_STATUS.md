# NÚCLEO Agentic Engine — Estado de la implementación

Archivo de estado para retomar el trabajo entre sesiones. Se actualiza al cerrar cada tarea.

**Última actualización:** 10-12-2026 · **Rama:** `agentic/fase-1-negocio` · **Base:** `39f040f` (`main`)

| Fase | Misión | Estado | Evidencia |
|---|---|---|---|
| 0 | Auditoría y línea base | APPROVED (dueño, 10-12-2026) | `00_AUDIT.md` a `04_IMPLEMENTATION_ROADMAP.md` |
| 1 | Registro de herramientas y seguridad en el backend | IN_PROGRESS (6 de 8 tareas) | Tabla de abajo |
| 2 | Misiones persistentes y recuperación | NOT_STARTED | — |
| 3 | NÚCLEO Director y presupuesto | NOT_STARTED | — |
| 4 | Tres flujos completos | NOT_STARTED | — |
| 5 | Centro de control y aprobaciones | NOT_STARTED | — |
| 6 | Objetivos y eventos | NOT_STARTED | — |
| 7 | Memoria del negocio | NOT_STARTED | — |
| 8 | Agentes adicionales | NOT_STARTED | — |
| 9 | Evaluación integral | NOT_STARTED | — |
| 10 | Piloto en Data Logger | NOT_STARTED | — |
| 11 | Distribución | NOT_STARTED | — |

## Fase 1 por tarea

| Tarea | Entrega | Estado | Hallazgos |
|---|---|---|---|
| 1.0 | Dependencias corregidas y auditoría en la CI | PASSED | H-12: de 12 avisos a 2 exceptuados con motivo |
| 1.1 | Compuerta y registro de llamadas en Rust; guardas contra escalamiento; marca del agente en la auditoría; pantalla «Actividad del agente» | PASSED | H-01, H-04 y H-05 cerrados |
| 1.2 | Identidad del agente y delegación: permiso efectivo = usuario ∩ delegación ∩ nivel ∩ herramienta; topes por operación y vencimiento; tarjeta en Configuración → Claude | PASSED | H-02 cerrado (ver `POLICY_ENGINE.md` §6) |
| 1.3 | Aprobación del backend para enviar al SII (documentos y libros) | PASSED | H-03 cerrado para lo irreversible |
| 1.3b | Aprobación del backend para correo, WhatsApp, cobranza e intercambio | NOT_STARTED | H-15 sigue abierto |
| 1.4 | Contenido externo: herramientas marcadas, encabezado fijo en sus respuestas y rastro de lo que se hace después de leerlo | IN_PROGRESS | R-06: hecho lo que no depende del modelo y el rastro. Falta la aprobación opcional tras contenido externo (va con 1.3b) |
| 1.5 | Permiso de Claude y nivel por negocio, leídos por el núcleo; herencia única al actualizar; nada pasa sin un negocio abierto; prueba de aislamiento por el camino del agente | PASSED | H-16 cerrado (`POLICY_ENGINE.md` §7). La llave del puente sigue siendo de la instalación, con su motivo |
| 1.6 | Privacidad, `SECURITY.md` y `TESTING.md` al día | PASSED (la página de privacidad espera la lectura del dueño) | H-06, H-18 |
| 1.7 | Primeros 130 casos del conjunto de evaluación | IN_PROGRESS | 27 pruebas de permisos, delegación, aislamiento, aprobaciones y contenido externo; faltan los casos de inyección que evalúan al modelo (necesitan el proveedor simulado, AG-06) |

## Línea base vigente (rama `agentic/fase-1-negocio`)

| Comprobación | Fase 0 | Ahora |
|---|---|---|
| Pruebas Rust | 339 | **367**, 0 fallas |
| Pruebas de la interfaz | 174 | **180**, 0 fallas |
| Formato, clippy, tipos, compilación | Aprobados | Aprobados |
| Chequeos propios | Aprobados | Aprobados (254 comandos en modo oficina, 95 solo en el central) |
| `cargo audit` | 12 avisos, 9 advertencias | 0 avisos (2 exceptuados), 3 advertencias |
| `pnpm audit` | 6 avisos de desarrollo | 0 |

No comprobado aquí: instalador de Windows y el aviso nativo de aprobación en un Windows real (lo
construye y prueba la CI, y hay que verlo una vez a mano; ver «Verificación manual pendiente»).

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

## Pendientes de dependencias

- `libsqlite3-sys` 0.38 (RUSTSEC-2026-0459): subir `rusqlite` y probar SQLCipher en Windows contra
  una base y un respaldo existentes. Exceptuado en `.cargo/audit.toml`.
- `curve25519-dalek` 4 (RUSTSEC-2026-0620): solo en `nucleo-tools`; no va en el instalador.

## Próxima tarea

1.3b — aprobación del backend para correo, WhatsApp, cobranza e intercambio (cuando el dueño vea el aviso de aprobación funcionando en Windows). Después 1.4 y 1.5.

## Decisiones pendientes del dueño

1. Leer y aprobar el texto nuevo de la página de privacidad (`apps/web/privacidad/index.html`).
2. Quién paga la IA en NÚCLEO Pro (define el presupuesto de la Fase 3).
3. Principio 19 del encargo: se asumió «no abrir la emisión a otras empresas sin autorización».
4. WhatsApp: se asumió «el agente propone, la persona envía».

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
