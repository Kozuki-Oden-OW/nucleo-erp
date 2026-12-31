# Base de datos — NÚCLEO ERP

Modelo de datos del MVP, diseñado en la **Fase 2** a partir del Blueprint §5 y de
`02_INTELIGENCIA_COMERCIAL.md` §19. Cada negocio tiene su propio archivo `company.db` cifrado con
SQLCipher (ADR-001, ADR-005).

**Tamaño:** 94 tablas · 32 triggers · 74 índices · 1 vista · 3 índices de búsqueda FTS5 · 16 migraciones.

## 1. Convenciones

| Convención | Significado | Ejemplo |
|---|---|---|
| `*_minor` | Dinero en unidad mínima de la moneda | CLP 49.990 → `49990`; USD 5,13 → `513` |
| `*_e4` | Valor unitario con 4 decimales extra (costos promedio) | $1.300,25 → `13002500` |
| `qty_milli` | Cantidades en milésimas (1 unidad = 1000) | 2,5 kg → `2500` |
| `*_ppm` | Proporciones en partes por millón | 12,5 % → `125000` |
| `rate_e6` | Tasa de cambio: CLP por 1 unidad × 1.000.000 | 950,123456 → `950123456` |
| Fechas de negocio | `TEXT` `'AAAA-MM-DD'`, validadas con `CHECK (date(x) IS x)` | `'2026-10-05'` |
| Marcas de tiempo | `TEXT` RFC 3339 en UTC | `'2026-10-05T12:00:00Z'` |
| Identificadores | `id INTEGER PRIMARY KEY` + `uid` UUIDv7 en entidades principales | — |
| Numeración NÚCLEO | Prefijo + correlativo de 6 dígitos | `COT-000147`, `FV-000001` |
| Tablas | Todas `STRICT`; `foreign_keys = ON` | — |

Todo es entero: las sumas y los reportes se hacen en SQL sin perder exactitud y sin `REAL`.

## 2. Migraciones

| # | Archivo | Contenido |
|---|---|---|
| 1 | `0001_nucleo_base.sql` | `app_meta`, `settings`, `audit_log` (encadenada, solo inserción) |
| 2 | `0002_seguridad_configuracion.sql` | Usuarios, roles, permisos, sucursales, monedas, tasas de cambio, normativa (`rule_sets`, `rule_values`), **23 tipos de documento NÚCLEO**, numeración, `document_links`, etiquetas, adjuntos, `insights`, `alert_rules` |
| 3 | `0003_maestros.sql` | Clientes, proveedores, contactos, direcciones, notas; FTS5 de clientes y proveedores |
| 4 | `0004_productos_inventario.sql` | Unidades, categorías, marcas, productos, kits, proveedor por producto, listas de precios, bodegas, lotes, series, **libro de movimientos**, saldos, reservas, foto diaria, parámetros de reorden; FTS5 de productos |
| 5 | `0005_ventas.sql` | Cotizaciones (COT/PRE/PRO), notas de venta (NV/PED), despachos, ventas (VEN/FV/SRV/DEV), líneas, descuentos por origen, referencia tributaria externa |
| 6 | `0006_compras.sql` | Solicitudes, cotizaciones de proveedor, órdenes de compra, recepciones, compras |
| 7 | `0007_dinero.sql` | Cajas y bancos, cobros y pagos, CxC, CxP, aplicaciones de pago, categorías de gasto, gastos, recurrentes |
| 8 | `0008_contabilidad_impuestos.sql` | Plan de cuentas, centros de costo, períodos, asientos, reglas de contabilización, códigos de impuesto, IVA estimado mensual |
| 9 | `0009_comex.sql` | Incoterms versionados, importaciones (12 etapas, ETA, escenarios), ítems, costos, historial de etapas y ETA, exportaciones |
| 10 | `0010_analitica.sql` | `fact_sales_daily`, `fact_sales_day`, `fact_customer_monthly`, vista `v_stock_position` |
| 11 | `0011_core.sql` | Fase 4: 37 permisos y 8 roles con su plantilla, bloqueo de usuarios (`failed_attempts`, `locked_until`), dueño inicial sin contraseña, monedas CLP/USD/EUR/CNY, adjuntos con descripción y archivado |
| 12 | `0012_ventas.sql` | Fase 5: descuento porcentual por línea de venta, anulación de ventas cerradas, índices por número de documento |
| 13 | `0013_compras.sql` | Fase 6: monto exento y motivo de anulación en órdenes de compra, bloqueo de montos de órdenes emitidas, índices de compras |
| 14 | `0014_inventario.sql` | Fase 7: encabezados de ajustes y conteos (`stock_adjustments`) y de transferencias (`stock_transfers`), índice del kárdex |
| 15 | `0015_finanzas.sql` | Fase 8: traspasos entre cuentas (`money_transfers`, inmutables), motivo y notas de gastos, fecha de creación de recurrentes, índices de cuentas por cobrar y por pagar |
| 16 | `0016_comex.sql` | Fase 9: tasa de IVA de importación ingresada, foto del costo estimado, costos anulables con documento y fecha, Incoterms® 2020 (resumen propio), permiso de COMEX para el rol Compras |
| 17 | `0017_comex_seguro_teorico.sql` | Seguro teórico de la carpeta (`imports.notional_insurance_ppm`): solo valor aduanero, no es costo |
| 18 | `0018_impuestos_f29.sql` | Registro de compras y ventas del período (`tax_documents`, `tax_import_batches`) y borradores del F29 (`f29_periods`, con lo declarado) |
| 19 | `0019_comex_flete_documento.sql` | Flete según el documento de transporte (`imports.transport_freight_minor`), solo para el valor aduanero |
| 20 | `0020_remuneraciones.sql` | Personas (`workers`, condiciones en `terms_json`), indicadores del mes (`payroll_indicators`), liquidaciones (`payslips`, foto congelada al emitir, una vigente por persona y mes) y permiso `remuneraciones.editar` |
| 21 | `0021_renta_f22.sql` | Datos del borrador del F22 por año comercial (`f22_years.inputs_json`: tasa, 14 E, saldos del F22 anterior, ajustes por código, factores de reajuste de los PPM) |
| 22 | `0022_categorias_costo.sql` | `categories.uid` y `created_at`, nombre único entre las activas, conjunto inicial de seis categorías (solo si no hay ninguna) y `products.cost_sheet_json` (hoja del costo avanzado) |
| 23 | `0023_ficha_cliente_condiciones_venta.sql` | `customers.region`, `contact_name`, `invoice_email` y `sales.terms_json` (forma de pago, referencias y receptor del documento) |
| 24 | `0024_credito_clientes.sql` | `customers.credit_enabled` (se activa en quienes ya tenían días de crédito) y `credit_conditions`; tabla `customer_credit_docs` (respaldos del crédito por tipo, con estado, fechas, nota y adjunto) |
| 25 | `0025_stock_reservas_despachos.sql` | `products.stock_policy` (general, bloquear, vender, reservar), `stock_reservations.dispatched_milli` y `v_stock_position` con lo reservado pendiente |
| 26 | `0026_promociones_envios.sql` | `customers.preferred`, tabla `promotions` (tipo, regla JSON, vigencia, activa) y `shipments` (agencia, seguimiento, destinatario, fechas y estado) con numeración ENV |
| 27 | `0027_gastos.sql` | `expenses.quantity_milli` y `unit_minor` (cantidad × valor), `expense_categories.group_name` y `monthly_budget_minor`; categorías nuevas (combustible, viajes, alojamiento, comidas, estudios…) y «Marketing» pasa a «Publicidad y marketing» |
| 28 | `0028_producto_varias_categorias.sql` | Tabla `product_extra_categories`: otras categorías de un producto además de la principal (`products.category_id`) |
| 29 | `0029_tipos_referencia.sql` | Tabla `reference_kinds`: tipos de referencia propios del negocio (se guardan en el documento como `C:<nombre>`) |
| 30 | `0030_ingresos_stock.sql` | Tipo de documento `ING` y tabla `stock_entries` («Agregar stock»): encabezado del ingreso con bodega, fecha, proveedor y documento de respaldo opcionales; los movimientos van a `stock_movements` como `entrada` con origen `ING` |
| 31 | `0031_plan_de_cuentas.sql` | Plan de cuentas base (activo, pasivo, patrimonio, ingresos, costos y gastos; nombre contable y nombre Simple) para la contabilidad automática; índice de asientos por estado y fecha |
| 32 | `0032_conciliacion_bancaria.sql` | Tablas `bank_statements` (cartolas subidas) y `bank_statement_lines` (movimientos con huella única por cuenta, estado pendiente/conciliado/ignorado y vínculo a un cobro/pago o traspaso) |
| 33 | `0033_sincronizacion.sql` | Registro de cambios y estado de sincronización entre dispositivos (ver `docs/SINCRONIZACION.md`) |
| 34 | `0034_ventas_historicas.sql` | `sales.historical`: ventas importadas como historial (documentos ya emitidos) |
| 35 | `0035_historial_por_cobrar.sql` | Una venta histórica cerrada puede volver a efectuada para quedar por cobrar |
| 36 | `0036_integraciones.sql` | `integrations` (configuración y tokens por proveedor), `ml_orders` (pedido de Mercado Libre → venta, estado, total, comisión, envío, facturación, aviso) y `ml_item_links` (publicación y variación → producto) |
| 37 | `0037_sii_dte.sql` | `sii_config` (ambiente, datos del emisor ante el SII, resolución, certificado .pfx con su clave), `sii_cafs` (rangos de folios con el XML del CAF y el siguiente folio) y `sii_documents` (documentos timbrados y firmados, XML enviado, estado y número de seguimiento del SII) |
| 38 | `0038_conexiones_correo.sql` | `integrations` acepta cualquier proveedor (correo, couriers, bancos, WooCommerce) y `email_log` (cada correo enviado desde NÚCLEO: tipo, destinatario, asunto, cliente, referencia, enviado o fallido, usuario y fecha) |
| 39 | `0039_envios_courier.sql` | `shipments` con los datos que pide el courier: correo, calle, número, depto, referencia, tipo de entrega (domicilio o punto), punto de origen, servicio, contenido, valor declarado, talla (XS/S/M/L), peso y medidas, declaración «no contiene mercancías peligrosas», costo pagado y n.º de transacción. Los envíos admiten adjuntos (etiqueta, comprobantes) |
| 40 | `0040_sii_libros.sql` | `sii_libros`: libros de compras y ventas electrónicos (IECV) enviados al SII — operación, período, tipo de libro (mensual, especial, rectifica), folio de notificación, XML firmado, estado y número de seguimiento |
| 41 | `0041_sii_folios_reutilizados.sql` | `sii_documents_reemplazados`: documentos que el SII rechazó y cuyo folio se volvió a usar; salen de `sii_documents` (folio único) y quedan aquí como historial, con el XML tal como se envió, su seguimiento y la glosa del rechazo |
| 42 | `0042_woocommerce.sql` | `woo_orders`: pedidos de la tienda WooCommerce ya vistos — número, venta y envío enlazados, comprador y correo, estado en la tienda y en NÚCLEO (importada, por revisar, cancelada), total, envío, medio de pago, método de envío, si pide factura y el aviso por revisar. La conexión (dirección y llaves) va en `integrations` (proveedor `woocommerce`) |
| 43 | `0043_accesos.sql` | `site_accesses`: accesos de solo lectura a sitios web (gestor de contraseñas) — nombre, dirección de ingreso, usuario, clave (en la base cifrada; nunca vuelve a la interfaz) y tipo (lectura u operador sin pagos) |
| 44 | `0044_sync_transporte.sql` | `sync_peers.secret` (llave de 32 bytes de cada dispositivo emparejado; se borra al quitarlo) y `sync_peers.address` (en el celular, dirección del computador en la red local) |
| 45 | `0045_cotizacion_documento.sql` | `quotes.terms_json`: condiciones de cada cotización (plazo de entrega, garantía y forma de pago); si es nulo se usan las habituales del negocio (ajuste «cotizaciones») |
| 46 | `0046_correo_informes.sql` | `email_log.kind` acepta «informe» (el informe periódico al dueño). La tabla se reconstruye para cambiar la restricción |
| 47 | `0047_cobros_recurrentes.sql` | `recurring_sales`: venta que se repite (cliente, líneas en JSON, frecuencia, día de cobro, próxima fecha, término, días de plazo, si queda por cobrar, si avisa por correo, última venta generada) |
| 48 | `0048_reglas_conciliacion.sql` | `bank_statement_lines.counterparty_rut`, `counterparty_name` y `comment`; tabla `bank_rules` (texto o RUT → cliente, proveedor, gasto, traspaso o ignorar; origen manual o aprendida; aciertos) |
| 49 | `0049_series.sql` | `product_serials`: serie por unidad (única por producto), estado, venta y cliente, y certificado de calibración (número, fecha, próxima calibración, laboratorio, ruta del PDF) |
| 50 | `0050_documento_venta.sql` | `sale_items.detail` y `quote_items.detail` (descripción extendida por línea, como la casilla «Descrip.» del SII) y `customers.requires_po` (el cliente trabaja con orden de compra) |
| 51 | `0051_woo_equivalencias.sql` | `woo_product_map`: equivalencias entre un producto o variación de la tienda WooCommerce y uno o varios productos de NÚCLEO con su cantidad (tiendas sin SKU, combos y packs) |
| 52 | `0052_clave_firma.sql` | `sii_signing_key`: una sola fila con la clave de firma de documentos del SII (en la base cifrada; no se sincroniza, no vuelve a la interfaz ni al asistente; NÚCLEO la usa solo en la página de firma, con la aprobación de la persona por documento) |
| 56 | `0056_modo_oficina.sql` | `sync_peers.role` admite «computador»: otros computadores de la oficina emparejados con el central (D-OFICINA-01) |
| 57 | `0057_correos_programados.sql` | `scheduled_mails` y `scheduled_mail_files`: correos ya revisados que salen solos a la hora indicada (avisos de despacho con su factura), con sus adjuntos guardados en la base cifrada |
| 58 | `0058_corregir_venta.sql` | `sales_state_flow` permite volver de efectuada/cerrada a borrador (no historial): corregir una venta que aún no se envía al SII |
| 59 | `0059_pdf_sii_archivado.sql` | `sii_documents.pdf_saved_at`: PDF ya guardado en la carpeta de facturas (archivo automático de los documentos aceptados por el SII) |
| 60 | `0060_agentic_llamadas.sql` | `agent_calls`: registro de cada llamada del agente a una herramienta (origen, usuario, herramienta, riesgo, nivel, argumentos sin secretos, resultado y duración); lo escribe la compuerta de política del backend |
| 61 | `0061_agentic_aprobaciones.sql` | `agent_approvals`: aprobaciones de la persona para lo irreversible que pide el agente (enviar documentos o libros al SII); ligadas a la huella de los datos exactos, de un solo uso y con vencimiento |
| 62 | `0062_agentic_delegacion.sql` | `agent_delegation` (una fila por negocio): lo que se le presta al agente — lista de permisos (vacío = todos los del usuario), topes por venta, cobro y gasto, y día de vencimiento. Sin fila rige la delegación por defecto. Solo la cambia una persona |
| 63 | `0063_agentic_contenido_externo.sql` | `agent_calls.after_external`: herramienta con que el agente leyó contenido de terceros poco antes de una llamada que cambia datos o sale del negocio |
| 64 | `0064_whatsapp_sin_puente.sql` | Borra de `integrations` («whatsapp») la dirección y la llave del puente local, que ya no existe; conserva el permiso de envío y los chats excluidos |
| 65 | `0065_correo_remitente.sql` | `email_log.from_addr`: desde qué casilla del negocio salió cada correo |
| 66 | `0066_ia_bandeja.sql` | IA de NÚCLEO: `ia_events` (un renglón por pedido a la IA, sin contenido: camino, modo, resultado o clase de falla, nivel, tokens y demora) e `ia_proposals` (la bandeja: lo que se envió, lo propuesto ya validado, lo que NÚCLEO descartó, el estado y lo que decidió la persona, con la corrección o el motivo del rechazo) |
| 67 | `0067_envios_punto.sql` | `shipments.dropped_on`: cuándo se dejó el paquete en el punto del courier (D-ENVIO-03). El estado guardado no cambia |
| 74 | `0074_costo_de_lo_vendido.sql` | El costo de una línea vendida sin costo se puede completar una vez, sin tocar el stock (D-COSTO-01) |
| 75 | `0075_reabrir_cobro.sql` | Una venta cerrada puede volver a efectuada para quedar por cobrar (D-GUIA-03) |
| 76 | `0076_egresos_y_por_rendir.sql` | `expense_categories.nature` (gasto, impuestos, deuda), categorías «Pago de impuestos (F29)» y «Cuota de crédito: capital», `money_accounts.por_rendir` y las cuentas contables 1.1.08, 1.1.09 y 2.1.07 (D-BANCO-05) |
| 77 | `0077_canales_de_cobro.sql` | `money_accounts.channel` (mercadopago, transbank; una cuenta activa por canal), `money_adjustments` (corrección de saldo con motivo, entra en el saldo de la cuenta) y `ml_orders.fee_expense_id` (gasto con la comisión y el envío de la venta) (D-BANCO-06) |
| 78 | `0078_notas_de_credito.sql` | `credit_notes` (folio, fecha, venta, si anula o descuenta, monto y lo aplicado a la deuda), vista `sales_net` (ventas menos las notas que descuentan, en la fecha de cada nota), `tax_documents.ref_type` y `ref_folio`, `ml_orders.ship_status`, `ship_tracking` y `ship_mode`, `scheduled_mails.from_addr` e `in_reply_to` (D-NC-01, D-ML-05, D-CORREO-ENTRADA-03) |
| 79 | `0079_envio_vigente_y_saldos.sql` | `shipments.voided_at` y `void_reason` (envío anulado con su motivo), `customer_credits` (dinero de un cliente que quedó sin venta: de qué cobro y venta viene, cuánto se usó, si se devuelve o queda a favor) y `customer_credit_moves` (aplicado, devuelto o repuesto). Las ventas ya anuladas quedan sin saldo ni pago (D-ENVIO-04, D-SALDO-01) |
| 80 | `0080_otro_bulto_y_redondeo.sql` | `shipments.extra` (otro paquete de la misma venta, dicho por la persona) y `money_adjustments.bank_line_id` (corrección por redondeo al conciliar, unida a su movimiento) (D-ENVIO-04, D-BANCO-08) |
| 81 | `0081_memoria_del_asistente.sql` | `assistant_chats` y `assistant_turns` (conversaciones de cada persona con el asistente, pedido por pedido), `assistant_procedures` (el paso a paso que explicó la persona) y `assistant_passes` (la pasada completa: partes, propuestas e informe). No se sincronizan; conversaciones y pasadas se borran a los 180 días (D-ASIST-11, D-ASIST-12, D-ASIST-13) |
| 82 | `0082_xml_al_cliente.sql` | `customers.dte_email` (casilla de intercambio, sincronizada), `sii_documents.xml_sent_at/xml_sent_to` (entrega al cliente), `claim_code/claim_text/claim_at/claim_checked_at` (lo que el cliente registró en el SII) y `scheduled_mails.sii_xmls` |
| 83 | `0083_equipo.sql` | `reply_examples` con índice de texto (respuestas del negocio y la pregunta que las motivó; no se sincroniza), `prospects` (posibles clientes: de dónde salieron, por qué y en qué van), `team_notes` y `team_note_reads` (recados entre personas), `assistant_passes.agent` (turno de un especialista) y `agent_profiles.hours` (sus horas) |
| 84 | `0084_respuestas_solas.sql` | `auto_replies`: cada mensaje que tomaron las respuestas automáticas (qué era, qué se contestó y con qué datos, por qué espera, qué opinó la persona). Único por canal e identificador; no se sincroniza |

Las migraciones son transaccionales y versionadas con `PRAGMA user_version`. **Pre-1.0:** se pueden
reescribir (en la Fase 2 se reemplazó la tabla mínima de clientes de la Fase 1); desde la primera beta
pública son inmutables.

## 3. Mapa por dominio

```
NÚCLEO          users · roles · permissions · branches · currencies · exchange_rates · rule_sets/rule_values
                document_types · numbering_sequences · document_links · tags · attachments · insights · audit_log
MAESTROS        customers · suppliers · contacts · addresses · party_notes
PRODUCTOS       units · categories · brands · products · product_components · product_suppliers · price_lists
INVENTARIO      warehouses · lots · serials · stock_movements → stock_balances · stock_reservations
                stock_daily_snapshot · reorder_settings
VENTAS          quotes → sales_orders → deliveries → sales (+ sale_items, sale_item_adjustments, external_doc_refs)
COMPRAS         purchase_requests → supplier_quotes → purchase_orders → receipts → purchases
DINERO          money_accounts · money_transfers · payments → payment_allocations → receivables / payables · expenses · recurring_schedules
CONTABILIDAD    accounting_accounts · cost_centers · fiscal_periods · journal_entries/lines · posting_rules
INDICADORES     tax_codes · tax_periods (IVA estimado informativo)
COMEX           incoterm_definitions · imports (+ items, costs, stage_history, eta_changes) · exports (+ items, costs)
ANALÍTICA       fact_sales_daily · fact_sales_day · fact_customer_monthly · v_stock_position
```

Las conversiones entre documentos (COT-000147 → VEN-000089 → PAG-000340) quedan en `document_links`.

## 4. Reglas que hace cumplir la propia base

Aunque la aplicación tenga un error, estas reglas no se pueden romper:

| Regla | Mecanismo |
|---|---|
| El stock no se edita: se corrige con movimientos | Triggers de solo inserción en `stock_movements` |
| El saldo de stock siempre cuadra con el libro | Trigger `stock_movements_balance` actualiza `stock_balances` y el costo del producto |
| Una salida no puede tener cantidad positiva (y viceversa) | `CHECK` por tipo de movimiento |
| Venta efectuada, cerrada o anulada: montos y líneas inmutables | `sales_lock_amounts`, `sale_items_lock_*` |
| Estados comerciales solo avanzan (borrador → … → cerrada / anulada) | `sales_state_flow` |
| Anular exige motivo | `CHECK (… void_reason IS NOT NULL)` |
| Los pagos actualizan saldos de CxC/CxP y cambian a "pagada" | Triggers en `payment_allocations` |
| Lo pagado nunca supera lo adeudado | `CHECK (paid_minor <= amount_minor)` |
| Un asiento solo se contabiliza si el debe es igual al haber | `journal_entry_balanced` |
| Un período cerrado bloquea asientos | `journal_entry_period_open` |
| Un asiento contabilizado no se edita: se reversa | `journal_lines_locked*` |
| Cambios de etapa y de ETA de importaciones quedan registrados | `imports_stage_log`, `imports_eta_log` |
| Normativa siempre con fuente y vigencia válida | `CHECK` en `rule_values` |
| Un servicio no lleva stock | `CHECK` en `products` |
| Auditoría inalterable | Triggers de solo inserción + hash encadenado |

## 5. Stock real (`v_stock_position`)

| Columna | Definición |
|---|---|
| `on_hand_milli` | Suma de `stock_balances` (disponible físico) |
| `reserved_milli` | Reservas activas de notas de venta / pedidos |
| `in_purchase_milli` | Pendiente de órdenes de compra **nacionales** abiertas |
| `in_import_milli` | Pendiente de importaciones reales (no escenarios) entre ORDENADA y TRANSPORTE LOCAL |
| `in_transit_milli` | Subconjunto de lo anterior en EMBARCADA o EN TRÁNSITO |
| `in_receiving_milli` | Recibido en recepciones pendientes de confirmar |

**Regla para no contar dos veces:** al registrar una recepción *pendiente* se actualiza `received_milli`
de la orden o importación; el movimiento de stock se crea recién al *confirmar* la recepción.

Las fórmulas derivadas (disponible real, stock futuro, cobertura, quiebre, reorden) están en
`nucleo-domain::inventory` y probadas con los casos golden.

**Costo promedio:** se lleva **por producto** (global, no por bodega), más simple para una pyme.

## 6. Capa analítica (ADR-018)

| Tabla | Grano | Uso |
|---|---|---|
| `fact_sales_day` | día × sucursal | Ventas de hoy, del mes, serie de 12 meses del dashboard |
| `fact_sales_daily` | producto × día × sucursal | Top productos, evolución, matriz, detenidos, velocidad |
| `fact_customer_monthly` | cliente × mes | Ficha inteligente, frecuencia, riesgo de pérdida |
| `stock_daily_snapshot` | producto × bodega × día | Días con stock (velocidad), evolución del stock |

Se actualizan en la misma transacción de cada venta y se pueden reconstruir desde las tablas de origen.

## 7. Rendimiento medido (Fase 2)

Base generada con `cargo run --release -p nucleo-tools --bin seed -- <ruta> 1.0`:
**100.000 clientes · 100.000 productos · 300.000 ventas · 900.000 líneas · 1.000.000 de movimientos**,
cifrada, 436 MB. Equipo de medición: contenedor Linux de 2 núcleos (Xeon 2,1 GHz), más lento que el
equipo de referencia del MVP. Resultados de `bench` (25 ejecuciones por consulta):

| Consulta | p95 | Meta |
|---|---|---|
| Búsqueda global de clientes ("perez") | 63 ms | 300 ms |
| Búsqueda de clientes por RUT parcial | 3 ms | 300 ms |
| Búsqueda de productos ("taladro mak") | 17 ms | 300 ms |
| Lista de clientes, página 1.000 | 0,1 ms | 500 ms |
| Lista de productos con stock | 0,1 ms | 500 ms |
| Kárdex de un producto | < 0,1 ms | 500 ms |
| Stock real de 50 productos | 0,1 ms | 500 ms |
| **Dashboard del dueño** (10 consultas) | **318 ms** | 1.000 ms |
| Evolución 12 meses de un producto | < 0,1 ms | 500 ms |
| Ficha inteligente de un cliente | < 0,1 ms | 300 ms |
| Inventario detenido > 90 días valorizado (10.455 productos) | 307 ms | 1.000 ms |
| Ventas pendientes de documentación | < 0,1 ms | 300 ms |

**Hallazgo corregido:** la serie de 12 meses del dashboard tardaba **~14 s** leyendo `fact_sales_daily`.
Se agregó `fact_sales_day` (totales por día) y un índice cubriente; el dashboard completo bajó a ~0,3 s.

**Pendiente (Fase 12):** con la caché del disco fría, la primera apertura del dashboard tomó ~1,3 s en
este equipo. El dashboard se cargará por bloques (primero "Hoy" y "Este mes") y los contadores de
"Atención" se precalcularán en `insights`.

## 8. Pendientes del modelo

- Plantilla base del plan de cuentas y de `posting_rules` (Fase 10, con el contador colaborador).
- Tablas de promociones, segmentos y fidelidad (V1.1 y V1.2): `sale_item_adjustments` ya registra el
  origen de cada descuento para que la analítica tenga historia desde el primer día.
- Remuneraciones y activos fijos (V2).

## 9. Capa agéntica (migraciones 68 a 73)

Todas son aditivas: tablas nuevas y dos columnas nuevas en `assistant_usage`.

| Migración | Tablas | Para qué |
|---|---|---|
| 68 `agentic_bandeja` | `agent_approval_requests` | Bandeja de aprobaciones de las misiones. Además deja la política heredada (ajuste `agente.politica`) en los negocios donde Claude ya había trabajado |
| 69 `agentic_misiones` | `agent_missions`, `agent_mission_steps`, `agent_effects`, `agent_followups` | Misiones con sus pasos; libro de efectos externos con llave de idempotencia escrita **antes** de enviar; seguimientos de cotización ya hechos |
| 70 `agentic_presupuesto` | `agent_budget_holds`; `assistant_usage.agent`, `.mission_id` | Reservas de presupuesto de IA y a quién se carga cada llamada |
| 71 `agentic_eventos_objetivos` | `agent_events`, `agent_goals` | Lo que el Director encontró (llave única por tipo y día) y las metas del negocio |
| 72 `agentic_memoria` | `agent_memory`, `agent_memory_fts` | Memoria del negocio con origen, autor y vigencia; índice FTS5 sin tildes mantenido por disparadores |
| 73 `agentic_agentes` | `agent_profiles` | Encendido, autonomía y tope de cada especialista |

Reglas que el esquema hace cumplir: los estados van por `CHECK`; `agent_effects.idem_key` y
`agent_events.dedupe_key` son únicos (nada sale ni se anota dos veces); `(mission_id, seq)` es único.
