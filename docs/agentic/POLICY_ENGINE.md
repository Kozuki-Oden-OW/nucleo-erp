# Compuerta de política, registro de llamadas y aprobaciones

**Estado:** implementado en la Fase 1 (tareas 1.0, 1.1 y 1.3) · **Código:** `crates/nucleo-app/src/agentic.rs`,
`apps/desktop/src-tauri/src/agent.rs`, `assistant.rs`, `approval.rs`

## 1. Recorrido de una llamada

```
Claude (MCP)  ─► agent.rs: dispatch ─┐
                                     ├─► begin_call ─► ToolRegistry.check(herramienta, nivel)
Asistente ─► agent_call_begin ───────┘        │
                                              ├─ no pasa ─► queda «denegada» y vuelve el motivo
                                              └─ pasa ───► queda «en curso»; la sesión se marca
                                                           como del agente; la interfaz ejecuta
                                                           ─► agent_call_end: «ok» o «error» y duración
```

- **Denegación por defecto.** Una herramienta que no está en `tools.json` no pasa.
- **Nivel.** «ver» < «borradores» < «completo». Lo fija la persona en Configuración → Claude.
- **Sin negocio abierto** la compuerta rige igual, pero no hay dónde anotar.
- **Los permisos del usuario siguen verificándose** en cada caso de uso. La compuerta se suma.

## 2. Clases de riesgo

| Clase | Significado | Herramientas hoy |
|---|---|---|
| R0 | Consulta dentro de NÚCLEO | 29 |
| R1 | Análisis y recomendaciones | 6 |
| R2 | Borrador interno reversible | 15 |
| R3 | Cambia la operación del negocio | 18 |
| R4 | Sale del negocio, o usa la pantalla o un sitio web | 21 |
| R5 | Irreversible | 3: `enviar_documentos_sii`, `enviar_libro_sii`, `web_firmar` |

Reglas que las pruebas exigen: R5 solo con «Acceso completo»; R3 nunca con «Solo ver»; R0 y R1
siempre con «Solo ver»; las herramientas de pantalla y de sitios nunca por debajo de R4.

Timbrar un documento (`emitir_documento_sii`, `emitir_venta_sii`) es R3: consume un folio, pero no
sale nada al SII y la venta se puede corregir. El punto sin retorno es el envío.

## 3. Registro de llamadas (`agent_calls`)

Cada fila: fecha, origen (`claude` o `asistente`), usuario, herramienta, riesgo, nivel vigente,
argumentos sin secretos (recortados a 2.000 caracteres), huella SHA-256 de los argumentos completos,
resultado (`en_curso`, `ok`, `error`, `denegada`), detalle y duración.

- Las claves de los argumentos cuyo nombre contiene `clave`, `contrase`, `password`, `llave`,
  `token`, `secret` o `api_key` se guardan como `•••`.
- Una llamada que queda «en curso» más de 10 minutos (NÚCLEO se cerró) se da por cortada.
- Verla exige el permiso `auditoria.ver`.

## 4. Aprobaciones de lo irreversible (`agent_approvals`)

| Regla | Cómo se cumple |
|---|---|
| El agente no se aprueba a sí mismo | La aprobación solo se anota después del «sí» en un aviso nativo del sistema. Ningún comando de la interfaz la crea por sí solo, y las herramientas de pantalla no llegan a ese aviso |
| Ligada a los datos exactos | Huella de la lista de documentos (ordenada). Otra lista es otra huella |
| De un solo uso | Se marca usada al registrar el envío |
| Caduca | 5 minutos |
| Lo que se aprueba es lo que se envía | El texto del aviso lo arma el backend desde la base: tipo, folio, receptor, RUT y total |
| Revocable | `approvals_revoke_all` anula las pendientes. Solo la persona |
| Queda en la auditoría | «Aprobó lo que pidió el agente: …», a nombre de la persona |

Cuándo se pide: cuando el envío al SII ocurre durante una llamada del agente o en los 5 segundos
siguientes. Si lo hace la persona sin el agente actuando, no aparece ningún aviso nuevo.

## 5. Lo que el agente no puede hacer aunque tenga «Acceso completo»

Crear o cambiar usuarios, cambiar roles o sus permisos, cambiar contraseñas, cambiar la seguridad y
el bloqueo de pantalla, subir su propio nivel o encenderse. Rust lo rechaza (`person_only`,
`agent_update`) y las pantallas están marcadas como solo de la persona. Apagarlo («Detener») sí se
acepta siempre.

## 6. Límites conocidos

1. Las herramientas se ejecutan en la interfaz. La compuerta decide; la mudanza de la ejecución a
   Rust es de las fases siguientes (AG-03).
2. «Lo hace el agente» es una marca de la sesión. Un pedido de la persona en el mismo instante que
   una llamada del agente se trata como del agente: lo reservado se le rechaza y lo irreversible le
   muestra el aviso.
3. El agente usa los permisos del usuario de la sesión. La delegación con límites propios (montos,
   horarios, caducidad) es la tarea 1.2.
4. `responder_intercambio_sii`, correo, WhatsApp y cobranza siguen con la confirmación de la
   interfaz (asistente) o la de la app de Claude. Pasarlas a aprobación del backend es la tarea 1.3b.
5. Un programa que controle el escritorio completo (fuera de NÚCLEO) podría pulsar el aviso nativo.
   Eso lo gobierna quien da ese control, no NÚCLEO.
