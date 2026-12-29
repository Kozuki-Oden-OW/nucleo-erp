# Fase 0 — Mapa de capacidades

**Fecha:** 10-12-2026 · **Commit:** `3a15df7`

Este mapa cruza lo que pide NÚCLEO Agentic Engine con lo que ya existe. Sirve para no construir
dos veces lo mismo. «Existe» significa que está en el código y tiene pruebas.

## 1. Los 18 componentes del motor frente a lo que hay

| # | Componente | Qué existe hoy | Dónde | Qué falta |
|---|---|---|---|---|
| 1 | Agent Runtime | Ciclo modelo → herramientas → resultados, tope de 40 pasos, «Detener» | `assistant/loop.ts` | Vive en la interfaz. No corre sin ventana ni sobrevive a un cierre |
| 2 | Agent Registry | Nada. Hay un solo asistente con cara y personalidad | `assistant_ops.rs` (`Persona`) | Agentes con identidad, herramientas, presupuesto e interruptor |
| 3 | Mission Engine | Nada persistente. `run_id` agrupa el gasto de una tarea | `assistant_usage` | Tabla de misiones, pasos, estados y recuperación |
| 4 | Goal Manager | Una meta de ventas del mes | `digest_ops.rs` (`sales_goal`) | Objetivos con indicador, línea base, meta y revisión |
| 5 | Event Engine | Bandeja de salida solo para la sincronización | `sync_outbox`, `change_log` | Eventos del negocio (venta creada, stock bajo, factura vencida) |
| 6 | Tool Registry | 103 herramientas con esquema y nivel | `agent/tools.json` | Riesgo, permiso requerido, idempotencia y verificación por herramienta, en Rust |
| 7 | Policy Engine | Permisos del usuario en Rust; nivel del agente en la interfaz | `auth.rs`, `tools.ts` | Política única en Rust con denegación por defecto |
| 8 | Permission Broker | `Actor` y `act_as` (modo oficina) | `auth.rs` | Delegación al agente: subconjunto, límites y caducidad |
| 9 | Approval Engine | Diálogo nativo para firmar; confirmaciones de la interfaz | `browser.rs`, `groups.ts` | Aprobación persistente ligada a los datos exactos, con caducidad |
| 10 | Agent Memory | Recetas en archivos; lectores de página | `docs/recetas`, `browser_ops.rs` | Memoria del negocio en la base, con fuente, fecha y vigencia |
| 11 | Workflow Engine | Tres flujos deterministas programados | `auto_ops.rs` | Flujos con pasos, aprobación intermedia y verificación |
| 12 | Provider Gateway | Anthropic detrás del trait `AssistantHttp` | `assistant_ops.rs` | Interfaz de proveedor y proveedor simulado determinista |
| 13 | Budget Manager | Tope mensual y costo por llamada | `assistant_plan`, `assistant_record` | Reserva atómica; presupuesto por agente y por misión |
| 14 | Verification Engine | Cada herramienta responde con el estado real | `tools.ts` | Verificación posterior independiente del modelo |
| 15 | Agent Audit | Auditoría encadenada con «(Claude)» en 123 puntos | `audit_log`, `actor_name` | Registro de cada llamada; marca completa (faltan 43 puntos) |
| 16 | Recovery Manager | Correos programados sobreviven al cierre (hasta 24 h) | `mail_schedule.rs` | Retomar misiones; estado «resultado externo desconocido» |
| 17 | Scheduler | Temporizadores de la interfaz (5 y 2 minutos) | `AppShell.tsx` | Una cola persistente en el backend |
| 18 | Agent Control Center | Pantalla del asistente, gasto, Configuración → Claude | `screens/asistente`, `screens/config` | Misiones, aprobaciones, objetivos, actividad y pausa general |

## 2. Los agentes propuestos frente a los casos de uso que ya existen

Ningún agente parte de cero: casi todo el cálculo determinista ya está en `nucleo-app`.

| Agente | Casos de uso deterministas que ya existen | Herramientas ya expuestas | Brecha principal |
|---|---|---|---|
| Comercial | `list_quotes`, `set_quote_status`, `convert_quote`, `customer_insights`, `product_insights`, `product_trend` | `listar_cotizaciones`, `crear_cotizacion`, `emitir_cotizacion`, `enviar_correo` | No hay plantilla de seguimiento de cotización ni registro de respuesta |
| Financiero | `finance_ops` (flujo, cuentas, por cobrar y pagar), `alerts` | `resumen_negocio`, `informe_negocio`, `cuentas_dinero` | Escenarios y gasto anormal no existen |
| Cobranza | `collect_round`, `collect_plan`, `collect_finish`, ajustes de frecuencia y tope | `ronda_cobranza`, `enviar_cobranza` | La más completa. Faltan promesas de pago y disputas |
| Inventario | `inventory_overview`, `product_inventory`, reservas, `update_reorder_settings`, cobertura en `assistant_facts` | `buscar_productos`, `panorama_del_dia` | La cobertura no es una herramienta propia |
| Compras | `save_purchase_order`, `issue_purchase_order`, `receive_purchase_order`, `price_history` | `buscar_proveedores`, `crear_proveedor` | **No hay herramienta para preparar una orden de compra** |
| COMEX | `comex_ops` (costo puesto en bodega, etapas) con casos de referencia | Ninguna | Sin herramientas; reglas con fuente por cargar |
| Contable | `accounting_ops` (asientos, períodos, cierre) | Ninguna | Sin herramientas |
| Tributario | `f29_ops`, `f22_ops`, libros del SII | `crear_libro_sii`, `consultar_libro_sii` | F29 y F22 sin herramienta; cálculos en revisión por contador |
| Recursos humanos | `payroll_ops` con casos de referencia | Ninguna | Sin herramientas; datos muy sensibles |
| Logístico | `ship_ops`, `desk_ops` (mesa de pedidos), `dispatch_ops` | `mesa_pedidos`, `listar_envios`, `registrar_envio`, `aviso_pedido` | El seguimiento del courier se lee por navegador |
| E-commerce | `woo_ops`, `ml_ops` (pedidos, equivalencias, comparación) | 8 herramientas | Publicar precios y stock (`woo_push_plan`) no tiene herramienta propia |
| Marketing | `promo_ops`, clientes preferenciales | `enviar_correo` (tipo promoción) | Segmentos y medición no existen |
| Atención al cliente | `wsp_ops`, `mail_ops` | `whatsapp_chats`, `whatsapp_leer`, `whatsapp_enviar` | Clasificación de consultas no existe |
| Auditor | `verify_audit` (cadena), conciliación bancaria | Ninguna | No hay registro de llamadas que auditar (H-05) |

## 3. Los tres flujos prioritarios

| Flujo | Qué ya está | Qué hay que agregar | Tamaño |
|---|---|---|---|
| C — Cobranza supervisada | Ronda, exclusiones por frecuencia, tope por ronda, plantilla, envío, registro y modo «solo avisar» | Convertirlo en misión con aprobación persistente; disputas y promesas | Pequeño |
| A — Seguimiento comercial | Cotizaciones con estado y vigencia, correo de la empresa, firma por persona | Consulta de cotizaciones sin respuesta, plantilla de seguimiento, anotar el contacto | Mediano |
| B — Reposición inteligente | Cobertura a 30 y 60 días, reservas, órdenes de compra, historial de precios | Herramienta de cobertura, propuesta de orden de compra, chequeo de caja | Mediano |

Orden recomendado: C, A, B. La cobranza ya corre sola todos los días, así que permite probar
misiones, aprobaciones y verificación sin escribir lógica de negocio nueva.

## 4. Catálogo de herramientas con clase de riesgo propuesta

La clase de riesgo es una **propuesta** de esta auditoría para revisar en la Fase 1. Reparto:
32 en R0, 6 en R1, 17 en R2, 18 en R3, 27 en R4 y 3 en R5.

- R0 consulta · R1 análisis · R2 borrador reversible · R3 cambia la operación
- R4 sale del negocio o usa la pantalla o un sitio web · R5 irreversible

«Confirma hoy» indica si el asistente interno pide confirmación a la persona. Para Claude por
MCP, NÚCLEO no pide confirmación propia en ninguna.

| Herramienta | Nivel actual | Riesgo | Confirma hoy |
|---|---|---|---|
| `ver_pantalla` | ver | R0 | — |
| `ir_a` | ver | R0 | — |
| `desplazar` | ver | R0 | — |
| `buscar` | ver | R0 | — |
| `buscar_clientes` | ver | R0 | — |
| `buscar_productos` | ver | R0 | — |
| `buscar_proveedores` | ver | R0 | — |
| `listar_ventas` | ver | R0 | — |
| `ver_venta` | ver | R0 | — |
| `listar_gastos` | ver | R0 | — |
| `datos_de_apoyo` | ver | R0 | — |
| `listar_cotizaciones` | ver | R0 | — |
| `correos_enviados` | ver | R0 | — |
| `cobros_recurrentes` | ver | R0 | — |
| `reglas_banco` | ver | R0 | — |
| `buscar_series` | ver | R0 | — |
| `whatsapp_chats` | ver | R4 | — |
| `whatsapp_leer` | ver | R4 | — |
| `cuentas_dinero` | ver | R0 | — |
| `pedidos_mercadolibre` | ver | R0 | — |
| `pedidos_woocommerce` | ver | R0 | — |
| `equivalencias_woocommerce` | ver | R0 | — |
| `listar_accesos` | ver | R0 | — |
| `lectores_web` | ver | R0 | — |
| `listar_envios` | ver | R0 | — |
| `mesa_pedidos` | ver | R0 | — |
| `correos_programados` | ver | R0 | — |
| `firmas_correo` | ver | R0 | — |
| `listar_documentos_sii` | ver | R0 | — |
| `resumen_negocio` | ver | R1 | — |
| `ronda_cobranza` | ver | R1 | — |
| `informe_negocio` | ver | R1 | — |
| `conciliacion_banco` | ver | R1 | — |
| `comparar_woocommerce` | ver | R1 | — |
| `aviso_pedido` | ver | R1 | — |
| `crear_cliente` | borradores | R2 | — |
| `crear_proveedor` | borradores | R2 | — |
| `crear_producto` | borradores | R2 | — |
| `crear_venta_borrador` | borradores | R2 | — |
| `crear_cotizacion` | borradores | R2 | — |
| `emitir_cotizacion` | borradores | R2 | — |
| `registrar_series` | borradores | R2 | — |
| `guardar_equivalencias_woocommerce` | completo | R2 | — |
| `guardar_lector_web` | completo | R2 | — |
| `marcar_avisado` | borradores | R2 | — |
| `retira_en_bodega` | borradores | R2 | — |
| `cancelar_correo_programado` | completo | R2 | — |
| `guardar_firma_correo` | completo | R2 | — |
| `registrar_envio` | borradores | R2 | — |
| `guardar_pdf_sii` | borradores | R2 | — |
| `actualizar_cliente` | completo | R3 | — |
| `importar_clientes` | borradores | R3 | sí |
| `actualizar_productos` | completo | R3 | — |
| `registrar_gasto` | borradores | R3 | — |
| `guardar_regla_banco` | completo | R3 | — |
| `confirmar_venta` | completo | R3 | — |
| `corregir_venta` | completo | R3 | parámetro |
| `documentar_venta` | completo | R3 | — |
| `registrar_cobro` | completo | R3 | — |
| `importar_ventas_historicas` | completo | R3 | sí |
| `sincronizar_mercadolibre` | completo | R3 | — |
| `registrar_ventas_mercadolibre` | completo | R3 | sí |
| `registrar_movimientos_banco` | completo | R3 | — |
| `conciliar_movimiento_banco` | completo | R3 | — |
| `cargar_folios_sii` | completo | R3 | — |
| `crear_libro_sii` | completo | R3 | — |
| `clic` | completo | R4 | — |
| `escribir` | completo | R4 | — |
| `elegir` | completo | R4 | — |
| `tecla` | completo | R4 | — |
| `consultar_rut` | completo | R4 | — |
| `enviar_correo` | completo | R4 | sí |
| `enviar_cobranza` | completo | R4 | sí |
| `whatsapp_enviar` | completo | R4 | sí |
| `sincronizar_woocommerce` | completo | R4 | sí |
| `web_abrir` | ver | R4 | — |
| `web_leer` | ver | R4 | — |
| `web_clic` | completo | R4 | — |
| `web_escribir` | completo | R4 | — |
| `web_pasos` | completo | R4 | — |
| `web_guardar` | completo | R4 | — |
| `web_ingresar` | completo | R4 | — |
| `web_subir` | completo | R4 | sí |
| `avisar_pedido` | completo | R4 | — |
| `consultar_estado_sii` | ver | R4 | — |
| `enviar_xml_cliente` | completo | R4 | sí |
| `consultar_libro_sii` | ver | R4 | — |
| `responder_intercambio_sii` | completo | R4 | sí |
| `web_firmar` | completo | R5 | nativa |
| `emitir_documento_sii` | completo | R5 | sí |
| `emitir_venta_sii` | completo | R5 | sí |
| `enviar_documentos_sii` | completo | R5 | sí |
| `enviar_libro_sii` | completo | R5 | sí |

Lecturas de la tabla:

- Las herramientas de pantalla (`clic`, `escribir`, `elegir`, `tecla`) van en R4 porque pueden
  llegar a cualquier acción que tenga botón, incluidas las R5.
- Leer un sitio web (`web_abrir`, `web_leer`) va en R4 porque sale del computador y trae
  contenido no confiable.
- De las 16 herramientas R3, solo 3 piden confirmación hoy. De las 21 R4, 6 siempre; `web_clic` y
  `web_pasos` la piden solo si el rótulo del control parece comprometer algo o no se conoce.

## 5. Contratos entre interfaz y backend

- 343 comandos de Tauri. 254 se atienden también en el modo oficina; 89 son solo del
  computador central (`tools/gen_office_dispatch.py --check`).
- Tipos espejados a mano en `src/data/types.ts`. El contrato se prueba con el runtime simulado
  de Tauri (`ipc_tests.rs`, 19 pruebas) y con `tests/contrato_ipc.rs`.
- Las herramientas del agente no son comandos: son funciones de la interfaz que llaman a varios
  comandos. Por eso el backend no puede aplicarles política hoy (H-01).

## 6. Conexiones que salen del computador

Todas son opcionales y las activa la persona.

| Destino | Para qué | Qué sale | Módulo |
|---|---|---|---|
| `api.anthropic.com` | Asistente interno | Conversación, definiciones y resultados de herramientas (pueden incluir clientes, ventas y montos) | `assistant_ops.rs` |
| El servidor de IA de NÚCLEO (dirección que escribe la persona) | IA de NÚCLEO, apagada de fábrica | El texto a procesar y una ficha mínima (productos sin precios), con tarjetas y claves tapadas. El servidor no guarda contenido | `ia_ops.rs` |
| SII (`palena`, `maullin`, `api.sii.cl`, `eboleta.sii.cl`) | Emisión y consulta de documentos | XML firmado, RUT, estado | `sii_ops.rs`, `nucleo-dte` |
| Servidor de correo de la empresa | Avisos, cobranza, informe | Correos y adjuntos | `mail_ops.rs` |
| `api.mercadolibre.com` | Pedidos | Consultas con el token del vendedor | `ml_ops.rs` |
| Tienda WooCommerce del negocio | Pedidos, stock y precios | Consultas con la llave de la tienda | `woo_ops.rs` |
| WhatsApp Web (en el Navegador de NÚCLEO) | Leer y enviar mensajes | Lo que la persona vería y escribiría en la página | `whatsappWeb.ts`, `browser.rs`, `wsp_ops.rs` |
| Sitios permitidos del Navegador de NÚCLEO | SII, banco, courier | Lo que la persona o el agente escriben en la página | `browser.rs` |
| Red local | Celular y modo oficina | Datos cifrados entre equipos emparejados | `sync_net.rs`, `office.rs` |
| App de Claude por MCP | Acceso para Claude | Resultados de herramientas, hacia el modelo que use la persona | `agent.rs` |
