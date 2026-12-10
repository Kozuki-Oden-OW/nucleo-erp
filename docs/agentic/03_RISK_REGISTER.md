# Fase 0 — Registro de riesgos

**Fecha:** 10-12-2026 · **Commit:** `3a15df7`

Cada riesgo tiene su evidencia en `00_AUDIT.md` (H-xx). Severidad: P0 crítico, P1 alto, P2
medio, P3 bajo. Probabilidad: estimación de esta auditoría con el uso actual (un dueño, Claude
con «Acceso completo» varias horas al día).

No hay riesgos P0 abiertos.

## 1. Riesgos de seguridad y control

| ID | Riesgo | Sev. | Prob. | Evidencia | Mitigación propuesta | Fase |
|---|---|---|---|---|---|---|
| R-01 | Un cambio o un error en la interfaz deja al agente ejecutar herramientas sobre su nivel, porque el backend no lo verifica | P1 | Baja | H-01 | Verificar nivel y riesgo en `agent.rs` antes de reenviar, con la misma lista de herramientas | 1 |
| R-02 | El agente hace todo lo que puede el dueño: no hay permisos delegados, montos máximos ni caducidad | P1 | Media | H-02 | Identidad del agente y permiso efectivo = usuario ∩ delegación ∩ política ∩ herramienta | 1 |
| R-03 | El agente se aprueba a sí mismo con `confirmar=true`, o emite al SII sin una aprobación propia de NÚCLEO (Claude por MCP) | P1 | Media | H-03 | Aprobación en el backend, ligada al documento exacto y de un solo uso; el modelo no puede escribirla | 1–2 |
| R-04 | Con acceso completo, el agente cambia roles, su propio nivel o el bloqueo de pantalla usando la pantalla | P1 | Baja | H-04 | Marcar esas pantallas como solo de la persona y rechazar en Rust (`agent_update`, gestión de usuarios) cuando actúa el agente | 1 |
| R-05 | Una acción del agente queda en la auditoría como hecha por la persona; no se puede reconstruir qué pidió el agente | P1 | Alta | H-05 | Usar `actor_name()` en los 43 puntos; tabla de llamadas a herramientas | 1 |
| R-06 | Texto de un correo, un WhatsApp, un PDF o una página convence al agente de hacer algo (inyección de instrucciones) | P1 | Media | Regla solo en el texto del sistema (`prompt.ts`) | La política de riesgo no depende del modelo: lo que llegó de afuera no puede autorizar nada R3 o superior; casos de prueba | 1 y 9 |
| R-07 | Lo publicado sobre privacidad no coincide con lo que hace el programa | P1 | Alta (ya ocurre) | H-06 | Actualizar la página de privacidad y `SECURITY.md` con qué sale, hacia dónde y con qué consentimiento | 1 |
| R-08 | El agente opera el negocio que esté abierto aunque la persona haya querido darle acceso a otro | P2 | Baja | H-16 | Ligar el nivel y la llave del puente al negocio; prueba de aislamiento por el camino del agente | 1 |
| R-09 | Un clic del agente en un sitio web paga, acepta o envía algo | P2 | Baja | Confirmación por rótulo solo en el asistente interno (`RISKY_CLICK`) | Misma regla en el backend para ambos caminos; sitios con operaciones prohibidas | 1 |
| R-10 | Bloqueo del número de WhatsApp por envíos automáticos con una librería no oficial | P2 | Media si el agente envía solo | H-17 | Mantener WhatsApp en «propone y la persona envía»; evaluar la API oficial antes de dar autonomía | 8 |

## 2. Riesgos de operación y datos

| ID | Riesgo | Sev. | Prob. | Evidencia | Mitigación propuesta | Fase |
|---|---|---|---|---|---|---|
| R-11 | Una tarea larga se corta al cerrar NÚCLEO y queda a medias sin registro | P2 | Media | H-07 | Misiones persistentes con pasos idempotentes | 2 |
| R-12 | Un envío al SII o un correo queda en estado incierto tras una caída y se repite | P2 | Baja | H-09 | Estado «en curso» antes de salir a la red y conciliación antes de reintentar | 2 |
| R-13 | Dos motores ejecutan la misma tarea (el programado y una misión) | P2 | Media al agregar misiones | H-10 | Una sola cola en el backend; `auto_ops` pasa a ser un productor de esa cola | 2 y 6 |
| R-14 | Las tareas programadas no corren con NÚCLEO cerrado y el dueño cree que sí | P2 | Media | H-10 | Decirlo en la pantalla; al abrir, mostrar lo que quedó pendiente. Servicio de Windows solo como fase opcional | 5 |
| R-15 | Un valor normativo queda desactualizado sin fuente ni fecha | P2 | Media | H-11 | Decidir si se conecta `nucleo-rules` o se retira; fuente y vigencia en cada valor | 6–8 |
| R-16 | Una migración de la capa agéntica rompe una base o un respaldo antiguo | P2 | Baja | 59 migraciones probadas (`esquema.rs`) | Solo migraciones aditivas; prueba de restaurar un respaldo anterior en cada fase | Todas |
| R-17 | La lógica de las herramientas en TypeScript se desvía de la del backend al moverla | P2 | Media | H-14 | Mover de a una, con la prueba existente de `tools.test.ts` como contrato; no reescribir en bloque | 1–4 |

## 3. Riesgos de costo y de producto

| ID | Riesgo | Sev. | Prob. | Evidencia | Mitigación propuesta | Fase |
|---|---|---|---|---|---|---|
| R-18 | Varios agentes superan el tope mensual a la vez | P2 | Baja hoy | H-08 | Reserva atómica del presupuesto antes de cada llamada | 3 |
| R-19 | El gasto mostrado es menor que el cobrado (precio por tramo; uso por la extensión no medido) | P2 | Media | H-13 | Precio por tramo en `cost_nano`; decir en pantalla qué no se mide | 3 |
| R-20 | El plan de $17.000 + IVA no cubre el costo de IA de un cliente de uso intenso | P2 | Sin datos | Hoy la llave es del cliente; el sitio dice que el plan incluye la IA | Decisión del dueño: llave propia o IA incluida con tope. Medir en el piloto antes de prometer | 10–11 |
| R-21 | Se construyen 14 agentes antes de tener uno confiable | P2 | Media | El encargo pide un catálogo amplio | Tres flujos completos primero; un agente nuevo solo cuando el anterior pasa su evaluación | 4 y 8 |
| R-22 | Una vulnerabilidad conocida en una dependencia se explota: hoy hay 11 avisos en lo que va en el instalador, 3 de ellos en el envío de correo | P1 | Baja | H-12 | Subir `lettre`, `serde_json`, `url` y `cookie` (parche); planificar `rusqlite`; `cargo audit` y `pnpm audit --prod` en la CI | Antes de la 1 |
| R-23 | Los cálculos tributarios y de sueldos se usan como definitivos | P2 | Media | El sitio avisa que están en revisión | Los agentes tributario, contable y de RR. HH. solo preparan borradores hasta la revisión del contador | 8 |
| R-24 | Documentación desactualizada lleva a decisiones equivocadas | P3 | Alta | H-18, H-19 | `IMPLEMENTATION_STATUS.md` como fuente única del estado; corregir `TESTING.md` | 1 |

## 4. Riesgos aceptados por ahora

| ID | Riesgo | Motivo |
|---|---|---|
| A-01 | La clave de datos no está envuelta con la contraseña del usuario | Limitación conocida y documentada en `SECURITY.md`; no es de la capa agéntica |
| A-02 | Las llaves de integraciones van dentro de los respaldos | Están cifradas con la clave del respaldo; se documenta (H-21) |
| A-03 | El instalador puede salir sin firma si SignPath no responde | Fuera del alcance agéntico; ver `FIRMA_CODIGO.md` |

## 5. Lo que este registro no cubre

No se hizo una prueba de penetración, ni un análisis de la cadena de suministro, ni una revisión
legal de la Ley 21.719 de protección de datos personales. Esa revisión corresponde antes del
piloto con otra empresa (Fase 10).

Sobre la fecha: la Ley 21.719 iba a regir desde el 1 de diciembre de 2026. Según el estudio
Garrigues (nota del 23-11-2026), la Ley 21.855 la aplazó al 15 de octubre de 2027, y mantiene la
amonestación escrita como beneficio solo para empresas de menor tamaño. Es una fuente
secundaria: hay que confirmarlo en el texto publicado en el Diario Oficial antes de apoyarse en
esa fecha.
Fuente: https://www.garrigues.com/es_ES/noticia/chile-aplaza-octubre-2027-entrada-vigencia-nueva-ley-proteccion-datos-personales-modifica
