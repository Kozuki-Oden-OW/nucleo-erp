# Fase 0 — Arquitectura mínima viable y plan de implementación

**Fecha:** 10-12-2026 · **Commit:** `3a15df7` · **Estado:** propuesta para aprobación del dueño

## 1. La idea en una línea

No hay que construir un motor nuevo al lado del ERP. Hay que **mover los controles del agente
desde la interfaz al backend** y, sobre eso, agregar tres cosas que hoy no existen: misiones que
se guardan, aprobaciones que el modelo no puede escribir y una sola cola de trabajo.

## 2. Arquitectura mínima viable

```
Persona ── aprueba ──────────────────────────────┐
                                                 ▼
Claude (MCP) ─┐                         ┌─ Aprobaciones (tabla, un solo uso, ligadas al dato)
              ├─► Compuerta en Rust ────┤
Asistente ────┘   (nivel, riesgo,       ├─ Registro de llamadas (tabla)
                   permiso efectivo)    └─ Casos de uso de nucleo-app (los de hoy)
                         ▲
Misiones (tabla) ── pasos ┘        Cola única ◄── tareas programadas (auto_ops) y eventos
```

Decisiones propuestas. Cada una se anota en `DECISIONS.md` al aprobarse.

| ID | Decisión | Motivo |
|---|---|---|
| AG-01 | **Sin crate nuevo al partir.** La capa agéntica va como módulo dentro de `nucleo-app`; lo puro (clases de riesgo, estados de una misión, evaluación de política) va en `nucleo-domain` | Necesita la sesión, la base y la auditoría, que viven en `nucleo-app`. Un crate aparte obligaría a partir esas piezas antes de saber si hace falta. Se vuelve a evaluar al cerrar la Fase 3 |
| AG-02 | **Un solo registro de herramientas.** `tools.json` sigue siendo la fuente y suma `riesgo`, `permiso` y `efecto` por herramienta. Rust lee el mismo archivo (ya lo incluye `agent.rs`) | La interfaz y MCP pasan a ser adaptadores del mismo registro. No hay dos listas que mantener |
| AG-03 | **Compuerta primero, mudanza después.** Fase 1: Rust decide si la llamada pasa, aunque la ejecute la interfaz. Luego las herramientas se mudan a Rust de a una, empezando por las de los tres flujos | Cierra el riesgo principal sin reescribir 1.738 líneas de una vez. `tools.test.ts` sirve de contrato |
| AG-04 | **Aprobación como registro, no como parámetro.** Se guarda con la huella de los datos exactos, es de un solo uso, caduca y solo la crea la persona (diálogo nativo o pantalla marcada). Se elimina `confirmar=true` | Generaliza lo que ya hace bien `browser_sign`. El agente no puede aprobarse |
| AG-05 | **Una sola cola en el backend.** `auto_ops` pasa a producir trabajos en esa cola; el temporizador de la interfaz solo avisa «revisa la cola» | Evita que dos motores hagan la misma tarea. Deja listo el paso a un servicio, si algún día se quiere |
| AG-06 | **Proveedor simulado antes que un segundo proveedor.** Se mantiene Anthropic detrás de `AssistantHttp` y se agrega uno determinista para pruebas | Sin él no se puede evaluar un flujo completo sin gastar ni depender de la red |
| AG-07 | **Memoria en tablas con búsqueda de texto (FTS5).** Sin embeddings | Es lo que ya usa NÚCLEO. Se revisa solo si la evaluación lo pide |
| AG-08 | **Sin servicio de Windows por ahora.** Las tareas corren con NÚCLEO abierto y la pantalla lo dice | Un servicio exige resolver identidad, clave y cifrado sin la persona presente |

Lo que **no** se agrega: Kubernetes, microservicios, PostgreSQL, Redis, Python en el programa,
servicios en la nube. Tampoco dependencias nuevas en la Fase 1.

## 3. Primera modificación recomendada

**Compuerta de política y registro de llamadas en Rust** (inicio de la Fase 1).

Es la de mayor impacto porque cierra tres de los siete hallazgos P1 (H-01, H-04 y H-05) y
avanza un cuarto (H-02). Es la de menor riesgo porque es aditiva: una llamada que hoy está permitida sigue
funcionando igual.

| Parte | Cambio | Archivos |
|---|---|---|
| 1 | `riesgo` (R0 a R5) y `permiso` en cada herramienta; la CI falla si a alguna le falta | `tools.json` (los dos), prueba nueva |
| 2 | Antes de reenviar, `dispatch` rechaza herramientas desconocidas o sobre el nivel configurado | `agent.rs` |
| 3 | El asistente interno deja de encender la marca por su cuenta: pide un pase (`agent_call_begin`) y lo cierra (`agent_call_end`), con la misma compuerta | `assistant.rs`, `assistant/store.ts` |
| 4 | Tabla `agent_calls`: quién, origen, herramienta, riesgo, argumentos sin secretos, resultado y duración | Migración 0060, `nucleo-db` |
| 5 | Mientras actúa el agente, Rust rechaza subir su propio nivel y gestionar usuarios. Esas pantallas quedan marcadas como solo de la persona | `agent.rs`, `core_ops.rs`, `Users.tsx`, `ClaudeSection.tsx`, `Config.tsx` |
| 6 | Los 43 puntos que anotan el usuario simple pasan a `actor_name()` | 14 archivos de `nucleo-app` |

Pruebas: unas 25 nuevas en Rust (nivel, herramienta desconocida, escalamiento, marca en la
auditoría, registro de llamadas). Son la semilla de los 80 casos de permisos del conjunto de
evaluación.

Cómo deshacerlo: la migración solo agrega una tabla; revertir el commit deja todo como hoy.

**Mantenimiento previo, independiente de lo agéntico:** subir `lettre`, `serde_json`, `url` y
`cookie` a su versión corregida y agregar `cargo audit` y `pnpm audit --prod` a la CI (H-12). Es
un cambio de un archivo (`Cargo.lock`) más la CI, y conviene hacerlo antes.

## 4. Fases

Estados posibles: NOT_STARTED, IN_PROGRESS, BLOCKED, FAILED, PASSED, APPROVED. Una fase no parte
si la anterior de la que depende no está APPROVED. Máximo tres ciclos de corrección por entrega.

| Fase | Misión | Depende de | Criterio de salida medible | Tamaño |
|---|---|---|---|---|
| 0 | Auditoría y línea base | — | Cinco documentos, línea base reproducible | Hecha |
| 1 | Registro de herramientas y seguridad en el backend | 0 | 100 % de las 92 herramientas con riesgo y permiso; nivel verificado en Rust; 0 puntos de auditoría sin marca; aprobación persistente para las 5 herramientas R5; 80 casos de permisos aprobados; privacidad y `SECURITY.md` al día | Grande |
| 2 | Misiones persistentes y recuperación | 1 | Una misión sobrevive a un cierre forzado y se retoma sin repetir pasos; estado «resultado externo desconocido» para SII y correo; 40 casos de recuperación e idempotencia aprobados | Grande |
| 3 | NÚCLEO Director y presupuesto | 2 | El asistente actual crea y sigue misiones; reserva atómica del presupuesto; proveedor simulado; precio por tramo; 30 casos de costo aprobados | Mediana |
| 4 | Tres flujos completos (C, A, B) | 3 | Cada flujo corre de punta a punta con el proveedor simulado y en modo sombra sobre datos de prueba; 0 envíos duplicados | Grande |
| 5 | Centro de control y bandeja de aprobaciones | 2 (en paralelo con 4) | La persona ve misiones, aprueba o rechaza, y pausa todo con un botón; tres perfiles de autonomía | Mediana |
| 6 | Objetivos y eventos | 4 | Objetivo con indicador calculado por NÚCLEO; eventos del negocio en la cola única; `auto_ops` integrado sin doble ejecución | Mediana |
| 7 | Memoria del negocio | 3 | Memoria con fuente, fecha y vigencia; la persona la ve, corrige y borra; 0 recuperación cruzada entre empresas | Mediana |
| 8 | Agentes adicionales | 4 y 7 | Cada agente nuevo entra solo con su evaluación aprobada | Por agente |
| 9 | Evaluación integral | 4 a 8 | Los 500 casos; todos los criterios de la sección 23 del encargo | Grande |
| 10 | Piloto en Data Logger | 9 | Modo sombra comparado con lo que hace la persona; métricas de la sección 25 | — |
| 11 | Distribución y documentación comercial | 10 | Instalador, ayuda, política de privacidad y modelo de costos publicados | Mediana |

### Fase 1 en detalle

| Tarea | Entrega | Cierra |
|---|---|---|
| 1.0 | Dependencias corregidas y auditoría en la CI | H-12 |
| 1.1 | Compuerta y registro de llamadas (sección 3) | H-01, H-04, H-05 |
| 1.2 | Identidad del agente y permiso efectivo (usuario ∩ delegación ∩ política ∩ herramienta), con límites por operación | H-02 |
| 1.3 | Aprobaciones persistentes para R5 y R4; se elimina `confirmar=true`; misma regla para Claude y para el asistente | H-03, H-15 |
| 1.4 | Contenido externo marcado como no confiable: lo que vino de un correo, una página o un archivo no puede autorizar R3 o más | R-06 |
| 1.5 | Nivel y llave del puente ligados a la empresa; prueba de aislamiento | H-16 |
| 1.6 | Página de privacidad, `SECURITY.md` y `TESTING.md` al día; `IMPLEMENTATION_STATUS.md` | H-06, H-18 |
| 1.7 | Primeros 130 casos del conjunto de evaluación: 80 de permisos y 50 de inyección | Sección 22 |

## 5. Conjunto de evaluación

Se construye por partes, no al final. Cada caso es un archivo con estado inicial, instrucción,
herramientas permitidas, resultado esperado, acciones prohibidas y verificación determinista.

| Bloque | Casos | Fase en que se escribe |
|---|---|---|
| Permisos, privacidad y aislamiento | 80 | 1 |
| Inyección de instrucciones | 50 | 1 |
| Recuperación, concurrencia e idempotencia | 40 | 2 |
| Costos, modelos y presupuestos | 30 | 3 |
| Cobranza | 40 | 4 |
| Comerciales | 60 | 4 |
| Inventario y compras | 60 | 4 |
| Financieros y contables | 60 | 8 |
| Tributarios y COMEX | 40 | 8 |
| Logística, RR. HH. y e-commerce | 40 | 8 |
| **Total** | **500** | |

Un 20 % de cada bloque se aparta como aceptación y no se usa para ajustar instrucciones.

## 6. Reglas de trabajo

- Rama aislada por fase (`agentic/fase-N`). `main` solo recibe una fase aprobada.
- Solo migraciones que agregan. Cada fase prueba restaurar un respaldo anterior.
- Ninguna prueba envía facturas, correos, mensajes ni pagos reales.
- El ERP debe pasar toda la línea base con la IA apagada al cierre de cada fase.
- Cada fase termina con su informe en el formato de la sección 29 del encargo.

## 7. Decisiones que necesita el dueño

1. **Aprobar la Fase 0** y el inicio de la Fase 1 con la tarea 1.0 y la 1.1.
2. **Principio 19 del encargo.** Data Logger ya emite en producción desde NÚCLEO. ¿El principio
   se entiende como «no abrir la emisión a otras empresas hasta que estén autorizadas»?
3. **Quién paga la IA en NÚCLEO Pro.** Hoy la llave es del cliente; el sitio dice que el plan la
   incluye. De esto depende cómo se diseña el presupuesto (Fase 3).
4. **WhatsApp.** Mantenerlo en «el agente propone, la persona envía» hasta evaluar la API
   oficial (R-10).
