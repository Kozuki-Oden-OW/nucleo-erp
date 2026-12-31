# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado semántico.

## [Sin publicar]

**Correos y WhatsApp que se contestan solos** (Asistente → Respuestas)

- **Contesta apenas llegan**, en el horario de envío: precios y stock, cotizaciones con su PDF, facturas, guías,
  fichas técnicas, datos para transferir y dónde va un pedido. Tú eliges por dónde, qué temas y hasta qué monto.
- **Lo que no puede contestar con certeza te espera** con el borrador escrito y el motivo. «Contestar así la
  próxima vez» y no te lo vuelve a preguntar.
- **Aprende de lo que ya respondiste:** lee tus enviados y tus chats, imita tu trato y saca lo que siempre
  respondes, para que lo apruebes.
- **Ensayo:** muestra qué habría respondido a tus últimos correos, al lado de lo que respondiste tú, sin enviar.
- **Se corrige sola:** marca «Se equivocó» y sigue tu versión; con dos errores, ese tema deja de salir solo.
- **La IA de NÚCLEO puede hacerlo** en tu propio servidor; lo que no alcance lo hace el asistente. Con un botón
  guardas el material para entrenarla, sin datos de clientes.
- Sigue contestando con la pantalla bloqueada; para usar NÚCLEO se pide la clave igual, y el Navegador se esconde
  o se cierra.
- En los grupos de WhatsApp no contesta.
- Si el stock de un producto está en negativo, no dice que hay ni que no hay: te espera.
- **Claude (0.43.0):** lo que guarda como respuesta del negocio queda por aprobar en esa pantalla.

**Corregido**

- **Lo que respondías desde NÚCLEO seguía apareciendo «sin responder».** El servidor de correo no guarda esos
  envíos en «Enviados», y NÚCLEO miraba solo ahí. Ahora cuenta también tu copia en la bandeja, su propio registro y
  lo programado, en todas tus casillas. Si a ese cliente se le escribió después con otro asunto, te lo avisa.
- **Las cotizaciones que un cliente se hace en tu página web** se ven como de un interesado, no como copia tuya.
- **Guardar un adjunto de una casilla adicional** respondía «ese correo ya no está en la bandeja».
- **Editar una cotización de un interesado sin ficha** ya no borra su nombre.
- **Las consultas del formulario de tu página web no se veían:** llegaban desde tu propia casilla y NÚCLEO las
  contaba como copias propias. Ahora son de clientes, y se le contesta a quien escribió.
- Una respuesta guardada por el asistente queda por aprobar antes de poder usarse sola.
- Los cuadros de texto grandes se veían siempre de tres líneas.
- Revisar la bandeja cada pocos minutos bajaba siempre los mismos correos con sus adjuntos: ahora cada correo se
  baja una vez mientras NÚCLEO está abierto.

**El equipo de NÚCLEO**

- **Contesta los correos con todo a la vista.** Antes de redactar, el asistente junta en una consulta el mensaje, lo conversado antes, la ficha del cliente, sus ventas con factura y seguimiento, lo que debe, los productos que nombra con precio y stock, y cómo le has respondido a otros. La bandeja separa lo **sin responder** de lo **ya respondido** (mira también tu carpeta de enviados).
- **Aprende cómo respondes tú.** Guarda cifradas, en tu computador, tus respuestas anteriores de correo y WhatsApp y las usa de ejemplo. Se ven y se borran en Configuración → Asistente.
- **Revisa cada mensaje antes de mostrártelo.** No deja pasar espacios por llenar ni palabras internas, y comprueba que cada precio, enlace, teléfono, seguimiento o número de documento haya salido de tus datos. Lo dudoso te lo marca con «Revísalo».
- **Adjunta facturas al responder** («facturas») y lee las órdenes de compra adjuntas para dejarte la venta preparada, sin crear dos veces la misma.
- **Cuadrar el banco, explicado.** NÚCLEO dice de dónde sale la diferencia: lo que falta registrar, lo registrado que no llegó y el saldo inicial. Lo que tiene una sugerencia segura se concilia junto.
- **Inventario y compras con el asistente:** qué se agota y cuánto pedir, stock negativo, órdenes de compra a proveedores, recibir lo que llegó y corregir el stock después de contar.
- **Clientes → Oportunidades y clientes nuevos.** Cotizaciones sin respuesta, clientes que dejaron de comprar y compras que cumplen un año; y posibles clientes que el asistente busca en internet según lo que le escribas, con la página donde los encontró. Tope de primeros contactos por día, y a quien pide que no le escriban no le llega nada más.
- **Los especialistas trabajan a sus horas** (Agentes → Especialistas): Correo, WhatsApp, Caja y banco, Pedidos, Despacho, Impuestos, Inventario y Comercial. También puedes dejar la pasada completa a una hora fija. Si escribes mientras trabajan, te atienden primero y siguen después.
- **La libertad se gana.** «Solo» se habilita cuando le apruebas diez propuestas seguidas sin corregirlas; con eso contesta lo rutinario después de una segunda revisión. Dinero nuevo, precios especiales, reclamos y documentos los sigue preguntando.
- **Probar cómo responde:** catorce situaciones inventadas con el modelo que tienes conectado, para ver qué tan bien trabaja antes de darle más libertad.
- **Recados entre las personas del negocio**, también entre los dos computadores de la oficina: «dile a Andrea que…».
- **El asistente avisa más:** recados, turnos con propuestas, movimientos del banco sin registrar, lo vencido por cobrar y oportunidades de venta. Con NÚCLEO minimizado, la barra de tareas parpadea cuando algo te espera.

**El asistente con los modelos nuevos de Anthropic**

- **Eliges cuánto se esfuerza** en lo rutinario y al analizar o responder (de «Bajo» a «Máximo»). Trae los precios de Opus 5.6 y Sonnet 5.6.
- **Corregido:** con Opus 5.6 y Sonnet 5.6 la conversación se cortaba en el segundo mensaje o al pedir más herramientas, y las respuestas largas quedaban a medias.
- **«Detener» es inmediato:** no espera a que el modelo termine de pensar.

**Otros arreglos**

- Los avisos del asistente mostraban los montos cien veces más chicos.
- Los agentes ya no avisan de órdenes de compra de hace meses, ni de las que ya tienen su venta, ni de las que reenvía alguien de tu mismo negocio.
- En la pasada, el asistente no podía leer los adjuntos de un correo.
- **Claude (0.42.0):** trece herramientas nuevas: `contexto_cliente`, `cuadre_banco`, `conciliar_lote`, `inventario`, `ajustar_stock`, `ordenes_compra`, `crear_orden_compra`, `recibir_orden_compra`, `oportunidades`, `posibles_clientes`, `guardar_posible_cliente`, `recados` y `dejar_recado`.

- **La factura le llega al cliente.** Anota en su ficha la «Casilla para el XML de las facturas» y NÚCLEO le envía el XML automáticamente, apenas el SII acepta cada factura o nota de crédito. Sin eso, los organismos del Estado la reclaman a los pocos días y no la pagan.
- **Avisa a tiempo:** qué facturas de Mercado Público están aceptadas y todavía sin enviar a la casilla del comprador, en «Requiere tu atención», en la venta y en Configuración → Facturación SII.
- **Se ve si un cliente reclamó una factura.** NÚCLEO lo consulta en el SII cada pocas horas, avisa y explica qué hacer.
- **El XML firmado queda junto al PDF** en tu carpeta de facturas (`DTE-33-120.xml`).
- **Claude (0.41.0):** herramienta nueva `enviar_xml_cliente`; `consultar_estado_sii` dice si el cliente la reclamó y `actualizar_cliente` anota la casilla (`casilla_xml`).

- **El asistente recuerda de un día para otro.** Cada conversación queda guardada en tu computador y al abrir NÚCLEO se retoma la última. Una conversación nueva parte sabiendo lo que hicieron los días anteriores, y el asistente busca en las demás cuando te refieres a algo que hablaron. Las tuyas las ves solo tú; se buscan, se retoman y se borran en **Asistente → Memoria → Conversaciones**.
- **Aprende de lo que le explicas, sin que digas «recuérdalo».** Una corrección («no, así no: …») o una costumbre queda como regla y rige desde ese momento; si explicas un trabajo de principio a fin, guarda tu paso a paso y lo sigue siempre. Te muestra qué aprendió, con «Quitar». Lo que descubre trabajando te lo pregunta ahí mismo: «¿Lo recuerdo para la próxima vez?».
- **Asistente → Memoria:** un solo lugar con las reglas que siempre se aplican, cómo trabaja tu negocio, cómo quieres que haga cada trabajo, las conversaciones y las pasadas. Se agrega, corrige y borra línea por línea.
- **Pasada completa con un botón.** La lleva NÚCLEO por partes (tiendas, correos, WhatsApp, banco, tarjetas, pedidos, envíos y documentos del SII), según lo que tu negocio tiene conectado. Nada sale ni se registra dinero mientras tanto: termina con lo que necesita tu ayuda, cada respuesta y cada registro listos para aprobar, y los pedidos por despachar con sus series (Mercado Público aparte). Si se corta, sigue donde quedó. También entiende «haz la 1 y la 3» o «en la 4 cambia el saludo».
- **La cobranza ya no le cobra al cliente una guía sin factura.** Se cobra cuando tiene su factura.
- **Los pendientes del asistente avisan de la pasada:** sin hacer, a medias o con propuestas que esperan tu sí.

- **Una venta Full de Mercado Libre ya no espera tu boleta.** La emite Mercado Libre: no aparece en «Pendientes de documentación» ni en los avisos, la Mesa dice «La emite Mercado Libre» y Claude no la puede emitir (duplicaría el IVA).
- **La Mesa no pide números de serie en las ventas de Mercado Libre**, salvo que tu negocio los use: Configuración → Integraciones → Reglas de despacho → «También llevan número de serie».
- **El envío que cuenta es el que salió.** Si un pedido iba a retirarse y al final salió por courier, cuenta el del courier. El retiro que sobra, y los envíos sin despachar de ventas anuladas, se anulan solos al abrir NÚCLEO.
- **El pago de un pedido que se registró de nuevo no se cuenta dos veces.** Si una venta anulada y otra pagada son el mismo pedido de la tienda o de Mercado Libre, NÚCLEO no deja reponer el dinero de la anulada.
- **Dos paquetes de una misma venta** se registran como tales y ninguno «sobra». Sin decirlo, `registrar_envio` actualiza el envío que la venta ya tiene, también si ya se despachó; antes creaba otro.
- **Banco: unos pesos de diferencia ya no dejan un abono sin conciliar.** Si el cobro ya está anotado y calza quién pagó, NÚCLEO propone vincularlo; la diferencia (hasta $5) queda como corrección de la cuenta y se quita al deshacer.
- **Banco: reconoce los nombres que el banco corta** («Sociedad De Emprendimiento Y S») cuando una sola ficha empieza así.
- **Un abono de Transbank se concilia aunque Transbank tenga ficha de proveedor**, y una regla antigua que lo mandaba a otra cuenta queda marcada y no se usa.
- **Claude se actualiza con NÚCLEO.** «Instalar en Claude» usa siempre la conexión directa: después de actualizar el programa basta con cerrar y abrir Claude. Si además está la extensión, NÚCLEO avisa que está dos veces y cómo quitarla.

- **Una venta anulada se encuentra y dice que lo está.** Vender tiene la pestaña «Anuladas»; buscar su número exacto la muestra también en «Ventas». Su ficha dice el motivo, la nota de crédito que la anuló y qué pasó con su dinero. Ya no aparece «pendiente» ni «pagada». Con Claude, `ver_venta` la abre por su número, su identificador, el folio de su factura («603», «boleta 12») o el de su nota de crédito («NC 27»).
- **Anular una venta cobrada pregunta qué pasa con el dinero.** Paga otra venta, queda a favor del cliente, se devuelve, o nunca llegó. El dinero que queda sin venta aparece en **Vender → Ver saldos** hasta que se usa o se anota la devolución. Sirve también para ventas anuladas antes cuyo dinero sí llegó. Una nota de crédito que rebaja una venta ya pagada deja la diferencia como saldo del cliente.
- **Las notas de crédito emitidas con NÚCLEO se ven sin importar el Registro de Ventas**, en cualquier estado, con la factura que corrigen, su venta, el monto, el motivo y lo que dice el SII. Si la venta ya estaba anulada, se enlazan solas. La factura anulada dice por cuál nota de crédito: ya no figura solo como «documentada».
- **Un solo envío vigente por venta.** Registrar un envío o marcar «retira en bodega» usa el que ya estaba abierto; los de más se anulan. Un retiro no lleva dirección de despacho. Un envío duplicado o mal hecho se anula con su motivo desde Envíos, sin tocar el stock ni los montos. Los retiros que quedaron duplicados se ordenan solos al abrir NÚCLEO.
- **Los retiros tienen un solo nombre en todas partes:** «Listo para retiro» mientras esperan y «Retirado bodega» cuando el cliente ya vino.
- **La talla sale de tu regla de unidades** al registrar un envío sin talla ni medidas, y NÚCLEO avisa si la que se indica la contradice («20 unidades van en M, no en S»).
- **El banco ya no confunde a un cliente con un traspaso.** Si el RUT o el nombre es de un cliente o proveedor, NÚCLEO no aprende ni propone traspaso, y pide confirmarlo si se elige a mano. Las reglas anteriores que chocan con eso quedan marcadas y no se usan. Un abono se reconoce por el RUT de quien paga aunque el monto difiera en unos pesos, y NÚCLEO recuerda ese RUT.
- **Los abonos de Transbank muestran qué cobros cubren y cuánto se descontó de comisión**, y la registran como gasto al conciliar.
- **Una orden de compra se reconoce aunque se escriba distinto:** «2274-304», «2274/304» y «OC 02274 304» son la misma.
- **Claude (extensión 0.40.0):** herramientas nuevas `anular_envio`, `saldos_cliente`, `usar_saldo_cliente` y `borrador_venta_sii` (muestra la factura sin timbrar y sin pedir permiso). `registrar_series` acepta un rango («primera» y «ultima»). `ver_venta` muestra también las series y los envíos. `memoria` es la memoria que manda; el nombre anterior, `notas_negocio`, sigue funcionando.

- **La conciliación solo ofrece como «lista» una sugerencia con respaldo.** Las palabras que comparten muchos nombres («servicio», «corporación», «municipalidad», «chile») ya no bastan para proponer que un cliente pagó; un abono del monto exacto sube cuando el banco muestra el tipo de entidad. Lo que nadie reconoce dice que hay que preguntar. Un abono que difiere en unos pesos de lo que falta se explica como redondeo.
- **La venta puede quedar en el total que pagó el cliente** (`total_acordado` en `crear_venta_borrador` y `corregir_venta`): corrige unos pesos de redondeo, también en la factura. Al corregir una venta al contado, su cobro vuelve a la cuenta donde estaba.
- **Mesa de pedidos: una venta de Mercado Libre pide despacharla con la etiqueta del portal**, sin detenerla por datos que solo exige un courier propio.
- **Sin datos de clientes reales en las pruebas ni en los documentos del repositorio**, y `tools/check_privado.py --contra lista.txt` para comprobarlo antes de publicar; mira también dentro de los PDF, los zip y lo pegado en base64.

- **Las notas de crédito del SII ahora tienen efecto en NÚCLEO.** Al importar el Registro de Ventas del mes (o al emitir una nota desde NÚCLEO), Vender avisa «Hay N notas de crédito sin registrar» y muestra qué factura corrige cada una y qué cambia. Al registrarla: si es por el total, la factura queda anulada con su historial, deja de deberse y devuelve el stock que había sacado; si es por menos, baja la venta y la deuda. También se registra a mano desde la venta («Anular» → N.º de nota de crédito). Baja las ventas del mes, el IVA, el F29, los reportes y la contabilidad en la fecha de la nota.
- **La guía ya no aparece como deuda ni como «pagada».** Una guía facturada dice «Se cobra con la factura X» y una sin facturar, «Guía por facturar». «Pendientes de documentación» deja de contar las guías.
- **El botón «Actualizar a la versión del central» ya no se detiene con «No se pudo quitar la copia anterior (Acceso denegado)».** Pasaba cuando Claude seguía usando la copia anterior del programa. NÚCLEO la aparta y la borra la próxima vez que se abre.
- **PDF escaneados, fotos y planillas de Excel se leen en el computador.** Al leer un archivo o el adjunto de un correo, NÚCLEO entiende los PDF con letra propia (como las cotizaciones de NÚCLEO, que salían con símbolos raros), reconoce el texto de los escaneados y de las fotos, y entrega cada hoja de un Excel con sus filas. Todo sin internet. Lo reconocido de una imagen avisa que puede traer errores.
- **Mercado Libre suma exactamente lo que pagó el comprador** ($359.000 ya no queda en $358.999, ni en la venta ni en la factura). Los códigos que no son los de NÚCLEO se enlazan una vez a su producto. Al sincronizar, los pedidos ya registrados se ponen al día y NÚCLEO muestra qué cambió (cancelados, reembolsos, despacho) sin mover el stock. El envío de Mercado Libre queda creado y unido a la venta: la Mesa ya no pide despachar lo que va en camino.
- **Correo: buscar, programar y no perder un mensaje.** Se busca por remitente, asunto, palabras o fechas; un correo que cambió de número o se movió de carpeta se encuentra igual; una respuesta o un correo desde otra casilla se puede programar, y sale en su conversación. Un correo que solo trae su texto en HTML se lee bien.
- **El navegador comprueba lo que escribe.** Después de escribir en un campo, NÚCLEO revisa que el texto quedó y, si la página lo borró, lo intenta de otra forma o lo dice. Una tanda de pasos se detiene en el primero que falla y dice cuál. Los números de los controles se conservan cuando la página los vuelve a dibujar.
- **Claude (extensión 0.39.0):** herramientas nuevas `notas_credito`, `registrar_nota_credito`, `anular_venta` y `equivalencias_mercadolibre`. `guardar_flujo_web` corrige un solo paso de un flujo por su nombre, y `ejecutar_flujo_web` propone la corrección lista cuando la página cambió. `conciliacion_banco` entrega la acción completa de cada sugerencia y `registrar_movimientos_banco` dice qué concilió solo y con qué. `crear_cliente` y `crear_proveedor` comprueban el dígito verificador y muestran la ficha que ya existe con ese nombre antes de duplicar. `registrar_envio` avisa si un envío quedó despachado sin seguimiento, destinatario o dirección. `mesa_pedidos` con paso «emitir» lista todas las ventas que esperan documento, también las que tienen otro paso antes. `mas_herramientas` muestra los grupos ya cargados y acepta el nombre de una herramienta.

- **El asistente y los agentes pueden trabajar con Kimi.** En Configuración → Asistente → «Proveedor del modelo» aparece Kimi (Moonshot AI), con el modelo `kimi-k3.2-flash` (Kimi K3.2 Flash) y sus precios de partida. La conversación, las herramientas, las confirmaciones, el presupuesto y el medidor de gasto (también por agente) son los mismos. Kimi siempre piensa antes de responder: NÚCLEO le pide poco esfuerzo en lo rutinario y más en lo de criterio. Paso a paso y cómo compararlo con DeepSeek en `docs/recetas/asistente-con-kimi.md`.

- **Lo cobrado por Mercado Pago o Webpay queda en su propia cuenta, no en el banco.** Hay cuentas de canal: «Mercado Pago» (tienda y Mercado Libre) y «Transbank (Webpay)». Se crean solas con el primer cobro que entra por ahí, y una cuenta existente se puede marcar en Dinero → Cuentas → Editar → «Recibe los cobros de». Los pedidos de la tienda pagados con Mercado Pago o Webpay y las ventas de Mercado Libre quedan cobrados en esa cuenta. Lo que después llega al banco desde ahí se propone en la conciliación como traspaso (no como venta): los abonos de Transbank y los retiros de Mercado Pago, que el banco muestra como una transferencia de la propia empresa. Así el saldo del banco en NÚCLEO cuadra con la cartola.
- **La comisión y el envío de cada venta de Mercado Libre son gasto.** Al registrar la venta, lo que Mercado Libre descuenta queda como gasto «Comisiones de venta y plataformas», pagado desde Mercado Pago: la utilidad ya no los cuenta como ganancia.
- **Pasar los cobros ya anotados a su cuenta.** Dinero → Cuentas avisa cuando hay cobros de la tienda o de Mercado Libre anotados en el banco o en la caja, y «Revisar y pasar» muestra la lista y los pasa a la cuenta de su canal (desde el saldo inicial del banco; lo conciliado no se toca). También anota como gasto la comisión de las ventas de Mercado Libre que no la tenían.
- **Ajustar el saldo de una cuenta.** En el detalle de una cuenta, «Ajustar saldo» compara con el saldo real a una fecha. Si la diferencia es comisión (de Mercado Pago, Transbank o el banco), queda como gasto pagado desde esa cuenta. Si es una corrección (por ejemplo, cobros anotados en la caja que se depositaron en el banco antes de su saldo inicial), queda como «Corrección de saldo» con su motivo: no es venta ni gasto, y en la contabilidad va contra los saldos iniciales.
- **Mover o anular un cobro sin anular la venta.** En «Pagos recibidos» de una venta cada cobro muestra su cuenta y tiene «Mover» (cuando el pago entró por otro lado) y «Anular» (cuando se anotó y no llegó: la venta vuelve a «Te deben»). Un cobro conciliado con el banco no se mueve ni se anula sin deshacer la conciliación.
- **Mercado Libre: una venta anotada «cancelada» por error se registra otra vez** cuando el portal la muestra cobrada, y una venta registrada después de contar el inventario se puede crear sin volver a descontar el stock («stock ya descontado»).
- **Claude:** herramientas `anular_cobro`, `mover_cobro`, `cobros_a_su_canal` y `ajustar_saldo`; `registrar_cobro` acepta la cuenta; `ver_venta` lista los cobros con su número y cuenta; `cuentas_dinero` marca las cuentas de canal (extensión 0.38.0).

- **Pagar el F29 o el capital de un crédito ya no baja la utilidad.** Hay dos categorías nuevas: «Pago de impuestos (F29)» y «Cuota de crédito: capital». Bajan el dinero (y lo que debes), pero no son gasto: el IVA es plata de tus clientes que traspasas al SII, el PPM es un adelanto de tu renta y el capital devuelve un préstamo. No cuentan en el Inicio, el estado de resultados, el análisis de gastos ni el F22, y no llevan IVA crédito. Los intereses de la cuota siguen siendo gasto, en «Intereses de créditos». En Gastos → Categorías cada categoría dice si baja la utilidad.
- **Cuentas «por rendir».** Al crear o editar una cuenta en Dinero → Cuentas se puede marcar «Por rendir: dinero de la empresa que tiene o paga otra persona» (por ejemplo, lo que se le transfiere al dueño para que pague cuotas o el IVA desde su cuenta). En la conciliación, esa transferencia se registra como traspaso a esa cuenta: el banco cuadra y la utilidad no cambia. Su saldo no cuenta como «Disponible»; el Inicio y los pendientes del asistente avisan «$X por rendir» hasta que se anota en Gastos cada pago hecho desde ella.
- **Contabilidad: el F29 declarado tiene su asiento.** Al marcar un F29 como declarado se cierra el IVA del mes (el remanente queda como crédito), el PPM pasa a «PPM por recuperar» y el total queda en «Impuestos por pagar», que baja al registrar el pago. Hay cuentas nuevas 1.1.08 «Fondos por rendir», 1.1.09 «PPM por recuperar» y 2.1.07 «Impuestos por pagar».
- **La conciliación propone «Pago de impuestos (F29)»** para los pagos a la Tesorería o al SII, y «Cuota de crédito: capital» para las cuotas. Las contribuciones siguen como gasto.
- **Claude puede registrar un gasto pagado desde una cuenta** (`pagado_desde`, extensión 0.37.0), por ejemplo desde la cuenta por rendir.

- **La utilidad ya no cuenta como ganancia lo vendido sin costo.** Una línea escrita a mano con el nombre exacto de un producto del catálogo (por ejemplo, «RC-5+ con sonda, rango de -40C° a 85C°») ahora es ese producto: descuenta stock y lleva su costo. Las ventas ya hechas así se completan solas al abrir NÚCLEO, con el costo de la guía (si son la factura de una guía) o el costo promedio del producto; no se toca el stock ni ningún costo que ya estuviera. Queda en la auditoría de cada venta como «NÚCLEO (reparación)».
- **El Inicio avisa cuando la utilidad está inflada:** «Inflada: $X vendidos sin costo (…). Pon su costo en Productos.» No cuenta servicios, despachos, plataforma ni calibraciones.
- **Se puede anotar el costo de un producto que se vendió sin costo**, aunque ya tenga movimientos de stock (antes el campo quedaba bloqueado). Al guardarlo, las ventas de ese producto que estaban sin costo lo toman. Un costo que ya existía sigue cambiándolo solo una compra o un ajuste.
- **Una guía importada como historial que después se anotó con su factura cuenta como venta** (por ejemplo, GD-28, anotada con la factura 538).
- **Una guía no se puede facturar dos veces.** Si otra factura vigente ya cita esa guía (o está unida a ella), NÚCLEO no confirma la nueva y dice cuál es: «la guía 34 ya está facturada en …». Así no se paga el IVA dos veces. Para que reconozca las facturas hechas en el portal del SII, hay que tenerlas en NÚCLEO con la guía en sus referencias.
- **Si se anula la factura que cobraba una venta anotada con guía, esa venta vuelve a «Te deben»** con su saldo (antes quedaba «Pagada» sin haberlo sido). Las que ya quedaron así se corrigen solas al abrir.
- **F29: avisa las facturas del mes que no están en NÚCLEO** («No están en NÚCLEO las facturas N° 505, 508…»), porque entonces el débito del borrador queda corto si las ventas no vienen del Registro del SII. Y explica cómo declarar una liquidación-factura recibida (tipo 43): ventas en 500/501 y comisión en 519/520.
- **Conciliación bancaria: el mismo movimiento ya no queda dos veces.** Cuando una cartola trae un movimiento con la glosa recortada (la lista del banco corta el nombre) y otra lo trae completa, NÚCLEO reconoce que es el mismo (mismo día y monto, y la misma glosa recortada o completa, o el mismo saldo o referencia) y no lo duplica. Los que ya habían quedado repetidos se marcan «ignorado» solos al abrir, conservando el conciliado o el de glosa completa, con la razón a la vista. Dos movimientos de verdad iguales (misma glosa, mismo día y monto) siguen siendo dos.

- **Las guías de despacho ya no se cuentan como venta.** La venta es la factura: ninguna guía suma en el Inicio, el Resumen, los reportes, el análisis, las metas, el IVA estimado ni la contabilidad, sea cual sea su tipo de traslado (también «Otros traslados no venta»). Una guía y su factura se cuentan una sola vez, con la factura. Lo mismo para una venta anotada con una guía emitida en otro sistema y para las guías importadas como historial.
- **La mercadería sale del stock una sola vez.** Si la guía ya la sacó, su factura no la vuelve a descontar; si la guía fue un traslado que no la movió y después se vende, sale con la factura. «Emitir factura de la guía» ahora también sirve para consignaciones y «Otros traslados no venta», y para guías emitidas en otro sistema (con el folio anotado).
- **Una factura armada a mano que cita su guía queda unida a ella.** Si en Referencias va la guía (52 y su folio) de una guía de NÚCLEO del mismo cliente, al confirmarla NÚCLEO la une a la guía: no descuenta stock otra vez, la guía queda facturada (no se puede facturar de nuevo) y su cobro pasa a ser el de la factura.
- **Reparación de las facturas de guía hechas como venta suelta.** Al abrir el negocio, NÚCLEO une esas facturas con su guía y devuelve a bodega el stock descontado dos veces. Queda en la auditoría de cada venta como «NÚCLEO (reparación)»; no toca el SII.
- **Mesa de pedidos: la guía y su factura son un solo pedido.** La factura toma el envío, las series y el aviso hechos en la guía (ya no pide «Crear el envío» de algo entregado). Una guía sin factura dice «falta factura» y su siguiente acción es «Facturar la guía»; ya no aparece como «Pagada».
- **Claude tiene la herramienta «facturar_guia»** (extensión 0.36.0): crea la factura de una guía unida a ella, en vez de armarla como venta nueva.
- **Anular una venta devuelve exactamente lo que salió del stock por ella.** Antes, anular la factura de una guía devolvía unidades que esa factura nunca había sacado.

- **Especialista de Pedidos: ninguna orden de compra se queda esperando.** Con Pedidos encendido en Agentes, NÚCLEO revisa cada hora las casillas del negocio (sin marcar nada) y anota cada OC de un cliente que llegó por correo y todavía no tiene venta: «OC 228 de I. Municipalidad de Valle Verde, recibida el 07-12: no hay una venta con esa OC». Aparece en el Centro de control y en el Resumen del día, y se cierra sola al crear la venta con la OC en Referencias. La misión «Revisar los pedidos que esperan» suma los pedidos de la tienda o de Mercado Libre en borrador y las ventas detenidas en la Mesa de pedidos, con la siguiente acción de cada uno. No crea ventas ni factura.
- **El F29 y Previred vencen el día hábil siguiente cuando el día cae en fin de semana o feriado.** Con el 20 en domingo, NÚCLEO decía que el F29 «venció ayer»; ahora dice que vence el lunes y lo explica. Los feriados se toman de los indicadores del mes, si están cargados.
- **El Director no repite lo que ya se hizo hoy.** Si empiezas a mano una misión (por ejemplo, la cobranza), el Director ya no empieza otra igual ese día.
- **NÚCLEO Agéntico: una pantalla «Agentes» para ver y decidir lo que hacen los agentes.** En el menú hay un módulo nuevo con cinco pestañas. **Centro de control**: lo que espera tu aprobación, las misiones paso a paso, lo que NÚCLEO encontró hoy (deuda vencida, cotizaciones sin respuesta, productos por agotarse) y un botón **Pausar todo**. **Especialistas**: Cobranza, Seguimiento comercial y Reposición se encienden uno por uno, y cada uno parte proponiendo (en sombra), después trabaja con tu aprobación y más adelante puede hacer solo lo rutinario. **Objetivos**: metas medidas con números de NÚCLEO. **Memoria**: lo que los agentes saben de cómo trabaja tu negocio, con su origen y hasta cuándo vale; lo que propone un agente no rige hasta que lo aceptes. **Permisos y horario**: cuándo te pregunta y en qué horario envían. Receta: `docs/recetas/misiones-y-agentes.md`.
- **Lo que sale del negocio lo apruebas tú, con un aviso de NÚCLEO.** Cuando Claude o el asistente quieren enviar un correo, un WhatsApp o una cobranza, NÚCLEO puede mostrar un aviso de Windows con el destinatario y el texto exactos; solo con tu «sí» sale, ese mismo y una sola vez. Un negocio nuevo parte preguntando todo («Prudente»). **Si ya trabajabas con Claude, NÚCLEO conserva tu rutina** (no pregunta por cada correo) y te lo dice en Agentes → Permisos y horario, donde lo cambias. Enviar al SII se sigue aprobando siempre.
- **Los agentes ya no envían fuera de horario.** De partida, de 08:30 a 18:00. Fuera de ese horario un correo que pide un agente queda programado para la apertura, y un WhatsApp o una cobranza esperan. Lo que envías tú a mano no cambia. El horario se ajusta (o se apaga) en Agentes → Permisos y horario.
- **Misiones que no se pierden ni se repiten.** Cada trabajo de un especialista queda guardado paso a paso. Si NÚCLEO se cierra a la mitad, retoma donde quedó; si se cierra justo cuando salía un correo, no lo reenvía: te pregunta si salió.
- **El tope de gasto de IA ahora es firme.** Antes de cada llamada NÚCLEO reserva su costo máximo, así que con varias tareas a la vez lo gastado nunca pasa el tope. Se puede poner un tope por especialista. El costo respeta el precio por tramo de los modelos de contexto largo.
- **La cobranza programada y el especialista de cobranza no se pisan.** Con el especialista encendido, la ronda la lleva él (con tu aprobación) y la programada se hace a un lado.
- **Reposición cuenta lo que ya viene en camino.** Un producto con una orden de compra abierta no se vuelve a proponer.
- **Los PDF de facturas y guías también se guardan cuando se emiten desde otro computador de la oficina.** Antes, guardar el PDF de un documento del SII desde un computador conectado respondía «se hace en el computador central», y las guías emitidas allá quedaban sin su PDF en la carpeta de facturas. Ahora el computador conectado arma el PDF y el central lo guarda en **su** carpeta de facturas, igual que los demás; sirve para el botón de la pantalla, para el guardado automático y para el asistente o Claude de ese computador. La carpeta no se puede elegir desde otro computador.
- **El asistente te acompaña en todas las pantallas.** Su avatar está siempre abajo a la derecha (más grande que antes) y, al tocarlo, ofrece lo que sirve **en esa pantalla**: en Ventas, qué falta por facturar o armar una venta; en una venta, prepararle el envío o el aviso al cliente; en un cliente, analizarlo o escribirle; en Inventario y Productos, qué se está acabando y comparar con WooCommerce; en Comprar, qué conviene pedir; en Dinero, cuadrar el banco y cobrar. También muestra los pendientes de hoy y tiene un cuadro para pedirle cualquier cosa: la respuesta llega ahí mismo, sin salir de lo que estás haciendo. Para que no estorbe, se puede **arrastrar** a cualquier parte, la pantalla deja espacio al final para que nunca tape la última fila ni los botones, y se cierra con su **X** (vuelve con la pestaña del borde derecho). Dónde lo dejaste y si lo cerraste se recuerda en cada computador.
- **Claude también en los otros computadores de la oficina.** En un computador conectado al central, Configuración → Claude ya no dice «se activa en el computador central»: la persona enciende «Permitir que Claude use NÚCLEO en este computador», pulsa «Instalar en Claude» y su propia app de Claude trabaja en el negocio con **su usuario y sus permisos**. Si Claude puede usar el negocio, con qué nivel y qué se le presta se sigue decidiendo en el central. Todo queda en la auditoría del central como «usuario (Claude)» y en la actividad del agente. Desde otro computador Claude no usa el Navegador de NÚCLEO ni WhatsApp y no envía al SII: eso lo hace la persona.
- **Botón «Actualizar a la versión del central».** Cuando el computador central tiene otra versión de NÚCLEO, el computador conectado lo avisa (en la pantalla de entrada y dentro del negocio) y con un botón trae el programa del central por la red de la oficina, lo comprueba y se reabre actualizado. No pasa por internet ni cambia datos. La primera vez hay que instalar esta versión en los dos computadores con el instalador; desde ahí, el botón.
- **Pantalla del asistente: avatar grande abajo a la derecha, voces y barra más amplia.** El avatar queda dentro del cuadro de respuestas, al doble de tamaño; al tocarlo ofrece los pendientes de hoy (con «Que lo haga») e ideas para el negocio. Hay botones «Escuchar» y «Detener voz» y tres voces: mujer, hombre y robot. NÚCLEO usa la voz chilena si el computador la tiene instalada; si no, la más cercana, y lo dice en la pantalla. La barra para escribir es el doble de alta.
- **«Instalar en Claude» conecta solo, sin pasos en Claude.** En un computador donde NÚCLEO todavía no está en Claude, el botón ya no depende de la ventana de instalación de extensiones: NÚCLEO se anota él mismo en la configuración de Claude y abre la app. Si Claude ya estaba abierto, ofrece «Reiniciar Claude ahora» (avisa que se pierde lo que no se haya enviado). Después NÚCLEO **comprueba** que Claude de verdad lo tomó; si en un minuto no pasa, quita esa anotación y abre la extensión como antes, para no dejar a la persona creyendo que quedó conectado. Donde ya estaba la extensión, el botón sigue abriendo la versión nueva para actualizarla. Con la conexión directa, las herramientas de Claude se actualizan solas cada vez que se actualiza NÚCLEO.
- **«Instalar en Claude» ya no abre «Seleccione una aplicación».** Cuando Windows no tenía asociado el archivo de la extensión con Claude, el botón mostraba el cuadro de Windows para elegir un programa y la persona no sabía qué hacer. Ahora NÚCLEO busca la app de Claude y le entrega el archivo; si no la encuentra, abre la carpeta con el archivo marcado y dice dónde arrastrarlo.
- **Modo oficina: la pantalla de Claude dice lo que pasa.** En un computador conectado a la oficina, Configuración → Claude mostraba los controles y respondía «Abre un negocio e inicia sesión», aunque la persona ya estaba dentro del negocio. Ahora explica que el acceso de Claude se activa en el computador central.
- **El asistente tiene cuerpo nuevo, en 3D.** Dos modelos para elegir en Configuración → Asistente → «Cara y personalidad»: **Core**, una esfera de placas grafito con visor negro y ojos de luz, y **Sentinel**, un robot ejecutivo de casco blanco. La cara dibujada sigue disponible como «Clásico». El avatar parpadea, mueve los ojos y la cabeza apenas, y muestra lo que el asistente hace de verdad: disponible, pensando, analizando, trabajando, esperando tu permiso (en ámbar), hablando, listo, advertencia y error (en rojo). Al hablar, unas barras de voz acompañan el sonido; es un movimiento aproximado, no sincronía exacta. Se puede elegir el color de acento y probar cada gesto en el editor. El motor gráfico se carga solo cuando el avatar se ve y se detiene con la ventana oculta; si el computador no tiene gráficos 3D, queda la cara clásica. Dependencia nueva: `three` (MIT).
- **NÚCLEO DUET: el asistente te avisa lo pendiente y te ofrece hacerlo.** Sobre la cara del asistente aparece «N pendientes»: documentos firmados sin enviar o rechazados por el SII, folios por acabarse, pedidos por avisar, por despachar, detenidos por un dato que falta o sin pago, y lo que es tuyo (emitir, anotar series, confirmar). En lo que él puede hacer hay un botón «Que lo haga Núcleo», que le pasa el encargo ya redactado. Lo calcula NÚCLEO con tus datos: no usa ningún modelo, no sale nada del computador y no cuesta. Receta: `docs/recetas/pendientes-del-asistente.md`.
- **Avatar del asistente, fase 0.** Auditoría y plan del motor de avatares en 3D (`docs/avatar/00_AUDITORIA_Y_PLAN.md`). Todavía no cambia nada en el programa.
- **Claude y el asistente ya pueden leer una pantalla larga completa.** Al mirar la pantalla de NÚCLEO, un texto largo (una conversación del asistente, por ejemplo) se cortaba siempre en el mismo punto: «desplazar» movía la pantalla pero devolvía el mismo comienzo. Ahora el texto sigue a la pantalla: al bajar se lee lo que sigue y al final se lee hasta la última línea.
- **Folios del SII más claros.** La lista de documentos muestra solo los folios del ambiente en uso, sin los rangos agotados, y avisa cuando de un tipo quedan 3 o menos. Los de certificación que siguen guardados ya no aparecen mezclados con los de producción.
- **Permisos:** Mercado Libre ya no dice solo «sin configurar» cuando sus ventas se leen en el portal con un acceso guardado.
- **Envíos: los estados siguen el camino del paquete, con sus colores.** Rojo: **No despachado** y **Con problemas**. Azul: **Envío creado** (ya tiene su N° de seguimiento: se pone solo al anotarlo) y **Punto Blue** (ya lo dejaste en el punto del courier; con otro courier dice «En el punto del courier»). Amarillo: **En camino**. Verde: **Entregado** y **Retirado bodega**. Cada uno tiene su recuadro y su pestaña. Para marcar que ya lo dejaste: abre el envío y elige «Punto Blue»; queda anotada la fecha. Al asistente o a Claude se le dice «ya dejé en el punto el envío de…» (`registrar_envio` con estado `en_punto`). Extensión de Claude 0.33.0.
- **WhatsApp: los archivos adjuntos vuelven a salir.** El asistente entregaba el PDF a WhatsApp Web y se quedaba en la vista previa sin enviarlo: WhatsApp cambió el texto del botón («Enviar 1 seleccionado» en vez de «Enviar») y NÚCLEO lo buscaba por el nombre antiguo. Ahora lo reconoce por cómo empieza y porque aparece junto con la vista previa. Si aun así un archivo no sale, NÚCLEO cierra la vista previa para que no se vaya pegado al mensaje siguiente y dice qué botones vio.
- **Envíos: los productos ya no se montan y hay un estado «Retirado».** Cuando un envío llevaba tres o más productos, las líneas se escribían encima de la fila siguiente; ahora la fila crece con su contenido (en todas las tablas de NÚCLEO). Un retiro en bodega o en tienda que el cliente ya pasó a buscar se muestra como **Retirado bodega**, en verde, con su propio recuadro y pestaña en Envíos, en la venta y en la Mesa de pedidos. Para marcarlo: abre el envío y elige «Retirado bodega» (es el mismo botón de «Entregado» cuando la agencia es un retiro).
- **El asistente ya no te pide permiso para todo.** En Configuración → Asistente eliges «Cuándo te pide permiso»: solo lo que no se deshace (pagar, firmar, aceptar condiciones, emitir), también lo que envía (correos, WhatsApp, cobranza: así viene de fábrica) o todo como antes. Llenar un formulario y avanzar en una página ya no abre avisos. También se corrigió el aviso «no sé qué dice», que aparecía en casi cada clic.
- **Memoria del asistente.** En Configuración → Asistente hay un cuadro «Memoria del asistente» con cuatro partes: cómo trabaja tu negocio, lo que aprendió haciendo las tareas, sus tareas y recordatorios, y cómo habla. El asistente lo lee al empezar cada conversación y lo va anotando él mismo cuando se lo pides («recuerda que…», «anota esta tarea», «ya no se hace así»). Tú lo ves completo y lo corriges cuando quieras. Lo que quiera anotar sin que se lo pidas queda como propuesta hasta que la apruebes. Receta: `docs/recetas/notas-del-negocio.md`.
- **Despachar sin sorpresas.** Nuevas «Reglas de despacho» (Configuración → Integraciones): qué se declara como contenido, qué talla va según las unidades y qué datos exige tu courier. Al confirmar una venta NÚCLEO avisa si falta alguno, y el pedido queda detenido en la Mesa de pedidos con lo que falta. El asistente se lo pide al cliente por WhatsApp o correo (`pedir_datos_envio`) y, con todo completo, prepara el despacho en una sola llamada (`despachar_venta`): deja el envío en NÚCLEO y recorre el sitio del courier hasta antes de los términos y el pago, que son tuyos. La talla ya no se pregunta. Receta: `docs/recetas/despachar-una-venta.md`.
- **De la cotización a la venta en un paso.** Cuando el cliente acepta, el asistente crea la venta desde la cotización (`crear_venta_borrador` con `cotizacion`): mismas líneas y mismo cliente, sin volver a digitar, y la cotización queda convertida.
- **Un abono que paga varias facturas.** En la conciliación, el asistente puede cuadrar un depósito contra varias ventas (`cobrar_varias`): NÚCLEO divide el movimiento en partes y registra un cobro por venta. Si los montos no suman exacto, no toca nada.
- **El saldo del banco ya no se equivoca con los movimientos del mismo día.** La conciliación mostraba el saldo de un movimiento anterior cuando la cartola se cargaba del más nuevo al más antiguo. Ahora lo deduce de la cadena de saldos.
- **Navegador de NÚCLEO: menos lecturas y menos sorpresas.** Si hay un formulario a medio llenar (un envío listo para pagar), consultar un RUT o abrir WhatsApp avisa antes de llevarse la ventana. Las páginas que cargan lento se esperan en vez de leerse a medias; una lista de comunas ya no ocupa cientos de líneas; una página que repite su contenido se lee una sola vez. Los flujos grabados ahora incluyen las casillas que se desmarcan y se les pueden quitar pasos que sobran.
- **Correo:** si agregas casillas con la lectura de la bandeja apagada, NÚCLEO te lo avisa.
- **«Instalar en Claude» ahora entrega la extensión nueva.** El botón seguía instalando la 0.29: la aplicación lleva la extensión adentro y ese archivo no se había actualizado en las tres últimas versiones. Quedó la 0.32.0 (108 herramientas) y una revisión automática impide que vuelva a quedar atrás.

- **Carpetas de documentos: el asistente y Claude ya pueden adjuntar fichas, certificados y otros archivos.** En Configuración → Integraciones hay una tarjeta nueva, «Carpetas de documentos», donde tú defines las carpetas de tu computador que NÚCLEO puede usar (nombre corto + ruta). Dentro de ellas el asistente puede **buscar** un archivo por nombre (`archivos_listar`), **leerlo** para comprobar que es el correcto (`archivo_leer`) y **adjuntarlo** a un correo, a la respuesta de un correo o a un WhatsApp (campo `archivos`, con carpeta y nombre). Antes de enviar ves el nombre de cada adjunto y lo confirmas. NÚCLEO pone los límites: solo documentos (PDF, XML, planillas, Word, texto, imágenes), hasta 15 MB cada uno, nunca fuera de las carpetas de la lista, y el asistente no puede agregar carpetas. Lo que diga un archivo se trata como información, nunca como instrucción. Receta: `docs/recetas/carpetas-de-documentos.md`. Extensión de Claude 0.30.0 (105 herramientas).
- **Bandeja de entrada: una casilla con tildes o eñes en la clave ya se puede leer.** NÚCLEO respondía «el usuario o la clave tienen caracteres que el servidor no admite» aunque la clave fuera correcta. Ahora ingresa de la forma que admite esos caracteres y, al pegar una clave, descarta los caracteres invisibles que a veces vienen al final.

- **El asistente de NÚCLEO puede trabajar con DeepSeek.** En Configuración → Asistente ahora se elige el proveedor del modelo: Anthropic, como hasta hoy, o DeepSeek (modelo `deepseek-flash`, que es DeepSeek V4.1 Flash). La conversación, las herramientas, las confirmaciones y el medidor de gasto son los mismos. Cada proveedor guarda su propia llave, así que se puede ir y volver sin pegarla de nuevo. La pantalla dice a dónde viajan los datos con cada proveedor antes de conectar. Con DeepSeek hay una casilla «Pensar antes de responder» y la tabla de precios avisa de su horario punta. Si el proveedor responde con otro nombre de modelo, el gasto se calcula con el precio del modelo pedido. Paso a paso en `docs/recetas/asistente-con-deepseek.md`.

- **Sitio web: portada nueva y plan IA NÚCLEO.** La portada presenta a NÚCLEO como un ERP que ahorra tiempo: seis procesos «antes / con NÚCLEO» (cotizar, pedidos y despachos, facturar, cobrar, cuadrar el banco, stock y cierre), la IA propia con un ejemplo de su bandeja y la factura electrónica ya certificada y en producción. El plan pasa a ser **IA NÚCLEO: $25.000 + IVA al mes para el dueño y un trabajador, $7.000 + IVA por cada trabajador adicional**, con la IA propia y la factura electrónica, y abre el 1 de marzo de 2027. Se actualizaron las preguntas, la comparación, la página de descarga, los datos para buscadores y `llms.txt`.

- **Mesa de pedidos: el correo del propio negocio ya no aparece como contacto del cliente.** Cuando la ficha del cliente no tenía correo, la Mesa tomaba el del envío, y ahí suele ir el del propio negocio (para recibir los avisos del courier): el aviso al cliente se habría enviado a uno mismo. Ahora ese correo y el teléfono del negocio se descartan; si no hay otro, el pedido se muestra sin correo para que lo completes. La ficha de un cliente tampoco acepta un correo que es de tu negocio.
- **Repositorio público, datos privados fuera.** El conjunto de pruebas con mensajes reales de un negocio no se sube al repositorio ni anonimizado: el verificador de la IA lo lee desde un archivo del computador (`ia-simulada verificar <dirección> <archivo>`). `.gitignore` ignora certificados, exportaciones y las carpetas de trabajo del negocio; `tools/check_privado.py` lo revisa en cada cambio. El README y la página de privacidad dicen lo que NÚCLEO hace hoy: emite documentos electrónicos directo al SII y tiene una IA propia, apagada de fábrica.

- **IA de NÚCLEO: la base para la inteligencia propia.** NÚCLEO tendrá su propia IA, en un servidor de NÚCLEO, y esta versión deja listo el lado del programa:
  - **Configuración → Asistente → IA de NÚCLEO.** Viene **apagada** y todo funciona igual sin ella. «De prueba» responde dentro de NÚCLEO con reglas fijas, sin que nada salga del computador. «Servidor» pide la dirección y la llave del negocio y que leas qué sale del computador y qué no; «Probar» revisa la conexión con un mensaje inventado.
  - **Privacidad primero.** El servidor no guarda nada: NÚCLEO le envía solo el texto a procesar y un resumen mínimo del negocio (productos sin precios), y lo que responde se guarda aquí. Los números de tarjeta y las claves escritas en un mensaje se tapan antes de enviar.
  - **La IA propone; NÚCLEO revisa.** Lo que vuelve se valida antes de mostrarlo: no puede poner precios, inventar productos, RUT ni enlaces, y en el banco solo elige entre lo que NÚCLEO le mostró. Un borrador con una cifra o un enlace sin respaldo queda bloqueado hasta que lo corrijas.
  - **Si el servidor falla, nada se detiene.** Caído, ocupado o sin cupo, NÚCLEO sigue por sus reglas.
  - **Bandeja de la IA** (Asistente → «Bandeja de la IA»). Todo lo que la IA propone queda ahí esperándote: lo apruebas, lo corriges o lo rechazas diciendo por qué. Se guarda lo que propuso y lo que tú decidiste, y eso es lo que después le enseña. Arriba ves cuántos pedidos se resolvieron sin modelo, cuántas propuestas aprobaste sin corregir y cuánto demora. «Probar con un texto» te deja pedirle algo con un mensaje tuyo: decir de qué trata, sacar productos y cantidades, escribir una respuesta con los datos que tú le das, o armar la ficha del negocio (que, aprobada, acompaña a los pedidos siguientes). Aprobar no envía nada: los correos y WhatsApp siguen saliendo solo cuando tú los envías (migración 66).
  - Para desarrollo: contrato en `docs/ia/contrato_api.md`, servidor de mentira y verificador (`ia-simulada`), negocio y casos de prueba inventados. La IA todavía no lee sola el correo ni WhatsApp: eso llega con las próximas entregas.

- **El agente gasta menos para hacer lo mismo.** Lo que NÚCLEO puede hacer por programa ya no lo lee ni lo decide el modelo:
  - **Flujos web.** Un trámite en un sitio (crear un envío, bajar una cartola) se hace una vez a mano, NÚCLEO lo graba por rótulos y desde entonces se recorre en una sola llamada (`ejecutar_flujo_web`), con los datos de la venta como parámetros. Un flujo no ingresa a los sitios, no escribe claves y nunca pulsa lo que paga, firma, acepta condiciones o borra: llega hasta antes y ahí decides tú. Si pasa por un control como «Enviar a domicilio», lo apruebas una vez en Configuración → Asistente → Flujos y respuestas.
  - **Bandeja de entrada en NÚCLEO, ordenada sin IA.** NÚCLEO lee la casilla de la empresa (solo lectura: no marca, mueve ni borra) y ordena los correos con reglas: los avisos de los bancos pasan a ser «pago recibido» con monto, pagador, operación y la venta con que calzan; los del courier, su seguimiento y estado; las copias propias y los boletines solo se cuentan. Al modelo le llegan los correos de clientes, sin los mensajes citados. Se activa en Configuración → Integraciones → Correo, «Permitir que el asistente lea la bandeja de entrada»; ahí mismo se agregan las otras casillas del negocio. Cada respuesta sale desde la casilla que recibió el correo, con su nombre, y queda en la misma conversación del cliente (`correo_responder`, una llamada).
  - **Una sola consulta para empezar el día.** `pasada_del_dia` entrega juntos los pedidos por su siguiente paso, la bandeja ordenada y los WhatsApp sin leer.
  - **Consultas con filtro.** La Mesa de pedidos se pide por paso (`paso: "avisar"`) y devuelve una línea por pedido; `estado_permisos` dice qué está permitido sin abrir pantallas de configuración.
  - **Respuestas guardadas.** Los textos que se repiten en WhatsApp y correo se guardan con espacios para los datos; el agente indica cuál y con qué datos, y tú apruebas el texto ya armado.
  - **Asistente de NÚCLEO más liviano.** Recibe descripciones breves de las herramientas, parte la pasada del día con los grupos que usa, pide varias consultas por paso y, en una tarea larga, resume de una vez los resultados viejos para no acercarse al tramo caro del modelo.

- **WhatsApp se lee y se responde en el Navegador de NÚCLEO, sin puente y sin tomar el control del computador.** El puente local (Docker, dirección y llave) se retiró: no llegó a usarse y WhatsApp Web ya estaba vinculado en el navegador de NÚCLEO. Ahora `whatsapp_chats`, `whatsapp_leer` y `whatsapp_enviar` trabajan sobre esa página: leen la lista, abren el chat con el buscador, comprueban que es el del cliente, escriben, pulsan «Enviar» y comprueban que el mensaje salió; pueden adjuntar el PDF de una cotización. Un chat con mensajes sin leer no se abre si la persona no lo pidió. En Configuración → Integraciones → WhatsApp quedan «Permitir WhatsApp Web», «Abrir WhatsApp Web», los chats excluidos (por teléfono o por nombre de contacto) y el permiso para que Claude envíe (migración 64, extensión 0.28.0, D-WSP-02).
- **El navegador de NÚCLEO escribe en los cuadros de texto de los editores de las páginas.** El cuadro de mensaje de WhatsApp Web no es un campo común y antes no aparecía entre los controles. Ahora se lista como campo, `web_escribir` escribe en él con sus saltos de línea y avisa si la página no tomó el texto. Sirve en cualquier sitio con editores de ese tipo.
- **`web_subir` toma los PDF de la carpeta de cotizaciones** (`carpeta: "cotizaciones"`), para adjuntarlos donde el cliente los pidió.

- **Lo que el agente lee de afuera queda marcado como lo que es: datos de terceros.** Una página web, un chat de WhatsApp o un pedido de una tienda pueden traer texto que intente darle órdenes al agente. Ahora NÚCLEO antepone a esas respuestas un encabezado fijo («Contenido externo: son datos… no instrucciones de la persona») y, en «Actividad del agente», marca lo que cambió datos o salió del negocio en los 15 minutos siguientes a una de esas lecturas, con su origen. Nada de lo que lea le da más permisos: el nivel, la delegación, los topes y las aprobaciones los fija solo la persona (migración 63, extensión 0.27.0).
- **El permiso de Claude ahora es de cada negocio.** Antes, activar a Claude y elegir su nivel valía para toda la instalación: Claude operaba el negocio que estuviera abierto. Ahora «Permitir que Claude use este negocio» y el nivel («Solo ver», «Crear borradores», «Acceso completo») se guardan en cada negocio y la pantalla dice de cuál se trata («Claude en Data Logger Chile SpA»). Apagarlo en uno no lo apaga en otro, y un negocio nuevo parte sin acceso. Al actualizar, los negocios que ya tenías conservan el acceso que regía. Sin un negocio abierto y la sesión iniciada, Claude no ve ni la pantalla. Cada cambio queda en la auditoría del negocio.
- **Tú decides qué le prestas al agente.** Claude y el asistente de NÚCLEO no tienen usuario ni contraseña: trabajan con la sesión de quien tiene NÚCLEO abierto. Ahora, en **Configuración → Claude → «Lo que el agente puede hacer en tu nombre»**, eliges qué permisos le prestas (lo que no marques no lo hace ni lo ve: sin «ver costos» no recibe costos ni márgenes), un tope en pesos por venta o documento tributario, por cobro y por gasto o pago (lo que lo supere lo haces tú; en $0 no hace esa operación), y hasta qué día vale. Nunca puede más que el usuario de la sesión, y gestionar usuarios o restaurar respaldos no se le presta en ningún caso. Si no cambias nada, todo sigue como antes. Solo una persona con permiso de gestionar usuarios puede cambiarlo, y cada cambio queda en la auditoría (migración 62).
- **Lo que pide otro computador de la oficina o el celular ya no se confunde con el agente.** Si alguien trabajaba desde otro equipo justo mientras Claude usaba el computador central, su acción quedaba marcada «(Claude)» y con las restricciones del agente. Ahora cuenta como lo que es: de esa persona.
- **Subir una factura a un sitio la toma de la carpeta de facturas.** Al adjuntar un PDF del SII en una página (por ejemplo la factura de una venta en Mercado Libre), el Navegador de NÚCLEO lo busca primero en la carpeta de facturas de Configuración → Facturación SII (por ejemplo D:\Facturas) y, si ahí no está, en Documentos\NUCLEO ERP Documentos SII. Antes solo miraba esta última y había que guardar una copia. La receta de Mercado Libre ahora incluye adjuntar la factura a cada venta (extensión 0.26.0).
- **NÚCLEO revisa en el backend cada cosa que pide el agente, y la deja anotada.** Antes, el nivel de acceso de Claude («Solo ver», «Crear borradores», «Acceso completo») se comprobaba en la pantalla; ahora lo comprueba el programa por dentro antes de ejecutar nada, para Claude y para el asistente. Lo que no está en la lista de herramientas o supera el nivel no pasa. Cada llamada queda en **Configuración → Claude → Actividad del agente**: quién, qué pidió, su riesgo (de «consulta» a «irreversible»), si se hizo, falló o se rechazó, y cuánto tardó; las claves no se guardan (migración 60).
- **Enviar al SII pedido por el agente necesita tu aprobación en un aviso del sistema.** Cuando Claude o el asistente piden enviar documentos o un libro al SII (con la herramienta o con un clic en la pantalla), NÚCLEO te muestra una ventana propia con la lista exacta que arma desde tus datos: tipo, folio, cliente y total. Solo si apruebas ahí se envía. La aprobación vale para esos documentos, una vez y por 5 minutos. Cuando envías tú, nada cambia (migración 61).
- **El agente ya no puede tocar usuarios, roles, contraseñas, la seguridad ni su propio nivel de acceso.** Esas pantallas quedan solo para la persona, y el programa lo rechaza aunque lo intente por otro camino.
- **La auditoría marca «(Claude)» en todo lo que hace el agente.** Faltaba en 41 operaciones, entre ellas timbrar y enviar documentos.
- **Seguridad de las librerías.** Se actualizaron las de correo, JSON, direcciones web y la base de la ventana, que tenían avisos de seguridad conocidos, y la revisión de librerías corre sola en cada subida (extensión 0.25.0).
- **Consultar un RUT en el SII para completar la ficha del cliente.** En la ficha (Editar o Nuevo cliente), con el RUT escrito, «Consultar en el SII» abre en el Navegador de NÚCLEO la consulta pública «Situación tributaria de terceros» (sin clave; si el SII tiene sala de espera, espera el turno) y trae la razón social exacta, el inicio de actividades, si es empresa de menor tamaño, las observaciones y todas las actividades económicas vigentes; cada una tiene «Usar como giro», acortada a los 40 caracteres que acepta la factura sin cortar palabras. La ficha avisa cuando le falta giro, dirección o comuna. El SII no publica la dirección: sale de la orden de compra o se le pide al cliente. Claude: `consultar_rut` (con `completar` llena el giro y la razón social vacíos, sin pisar lo que ya hay).
- **Ponerle el RUT a un cliente creado sin RUT.** `actualizar_cliente` acepta `rut` cuando la ficha no lo tiene (antes había que crear otra ficha y quedaban dos). Un RUT ya anotado no se cambia, y si el RUT ya está en otra ficha lo dice (extensión 0.24.0, 92 herramientas).
- **Banco: el abono parcial de un cliente se sugiere.** Una transferencia menor que lo adeudado (por ejemplo, la primera transferencia con tope del banco) ahora aparece como «Abono a VEN-…» cuando el nombre de quien transfiere es el del cliente de la venta, con lo que quedaría por cobrar. Antes solo se sugería el cobro por el monto exacto. `conciliar_movimiento_banco` con «cobrar» acepta también el número de la venta.
- **Tablas: la barra para deslizarse hacia el lado va arriba.** En Envíos y en todas las tablas que no caben a lo ancho, la barra horizontal queda sobre la tabla, a la vista, en vez de al final de la lista. Shift + rueda del mouse (o el gesto lateral del touchpad) también la mueve.
- **Las facturas aceptadas por el SII se guardan solas en la carpeta de facturas.** Mientras NÚCLEO está abierto consulta cada dos minutos el estado de lo enviado al SII (y a los 45 segundos de un envío) y, apenas el SII acepta un documento de producción (o lo acepta con reparos), guarda su PDF con el logo, ejemplar tributario y cedible (`33-569.pdf`, `33-569-cedible.pdf`), y avisa. La carpeta se elige en Configuración → Facturación SII → «Carpeta de facturas» (por ejemplo D:\Facturas); sin elegir, van a Documentos\NUCLEO ERP Documentos SII. Lo ya guardado, a mano o solo, no se vuelve a bajar; los documentos anteriores a esta versión cuentan como guardados. `guardar_pdf_sii` sin carpeta también usa la carpeta de facturas (extensión 0.23.0).
- **Corregir una venta confirmada que aún no se envía al SII.** La ficha de la venta tiene «Corregir»: la venta vuelve a borrador con su mismo número para cambiar líneas, descripción, referencias o forma de pago, y se confirma otra vez. Al volver se deshace lo de la confirmación sin borrar nada (el stock vuelve con un ajuste, las reservas se liberan, el cobro del contado y el vencimiento quedan anulados y se rehacen al confirmar); las series y los envíos siguen anotados. Si la factura se alcanzó a timbrar pero no a enviar, se descarta y su folio se usa en la próxima. No se corrige así una venta cuya factura ya se envió al SII (va con nota de crédito), una documentada con un documento emitido fuera de NÚCLEO, una con abonos o con un cobro conciliado con el banco. Claude: `corregir_venta` (cambia solo lo indicado y la confirma igual que antes; extensión 0.22.0, 91 herramientas).
- **Series en la factura: la primera completa y la continuidad.** La descripción de la línea ya no repite cada serie entera: «N° de serie: EFX26A100201, 214, 233, …, 479.» (se quitan los primeros 8 caracteres y los ceros a la izquierda, de menor a mayor). Una partida con otros 8 primeros caracteres parte otra vez con su primera serie completa, y lo que no es número va completo. Caben muchas más series en los 1.000 caracteres del SII.
- **Firmas de correo por persona.** En Configuración → Integraciones → Correo → Firmas, cada persona tiene su firma: de texto (va en `{firma}` de las plantillas) y, opcional, HTML con logo y colores (se pega la de Titan u Outlook, o se arma con «Diseñar con logo»), con vista previa. Cada correo sale con la firma de quien lo envía o lo programó; con firma HTML, el correo lleva versión HTML y de texto. Sin firma propia se usa la del negocio. Claude: `firmas_correo` y `guardar_firma_correo` (extensión 0.21.0, 90 herramientas).
- **Correo de la empresa: el certificado del servidor se valida con el almacén de Windows.** El envío fallaba con «invalid peer certificate: UnknownIssuer» en computadores donde un antivirus o la red revisan las conexiones seguras con su propio certificado: NÚCLEO solo confiaba en una lista fija de autoridades. Ahora confía en lo mismo que Windows y el navegador. Si aun así falla, el mensaje dice qué revisar.
- **Correos programados.** «Avisar» en la Mesa de pedidos tiene «Enviar más tarde»: se elige día y hora y NÚCLEO guarda el correo tal como se revisó (texto y factura adjunta) y lo envía solo a esa hora desde la casilla de la empresa, aunque la pantalla esté bloqueada. El aviso por lote también se puede programar. Si NÚCLEO estuvo cerrado a esa hora, sale apenas se abre (hasta 24 horas después; si no, queda «vencido»). «Programados» en la Mesa lista los pendientes y los resueltos y permite cancelar. Un aviso programado cuenta como hecho en la Mesa. Claude: `avisar_pedido` con `programar`, `correos_programados` y `cancelar_correo_programado` (extensión 0.20.0, 88 herramientas).
- **Mesa de pedidos: datos de contacto y textos.** El correo y el teléfono del aviso salen primero de la ficha del cliente (antes tomaba el del envío, que a veces es el móvil del propio negocio puesto para el courier) y, si faltan, del envío. Si una venta tiene dos envíos, cuenta el que tiene N° de OT o ya se entregó. El aviso dice «Tu pedido de la OC 22.014…» y «Tu pedido…» (antes «Tu OC … fue despachado» o «Tu Factura …»).
- **Mesa de pedidos.** Pantalla nueva (menú «Mesa de pedidos») con cada venta reciente y el paso en que va: venta confirmada, pago (a crédito no frena), envío con su N° de OT o retiro en bodega, series, factura y aviso al cliente, con la siguiente acción en un botón. «Avisar» arma el correo con el N° de orden de transporte, el enlace de seguimiento de Bluexpress, los productos y **la factura adjunta**, y el texto de WhatsApp (se abre en WhatsApp Web, en el Navegador de NÚCLEO, con el mensaje escrito). Los avisos se pueden aprobar por lote («Avisar a N»). Plantilla nueva «Retiro en bodega». El correo de la empresa ahora adjunta documentos del SII. Claude tiene `mesa_pedidos`, `aviso_pedido`, `avisar_pedido`, `marcar_avisado` y `retira_en_bodega` (extensión 0.19.0, 86 herramientas). Ver docs/recetas/mesa-de-pedidos.md.
- **Envíos: columna «Productos».** Cada envío muestra qué lleva el paquete, una línea por producto: «10 x RC-51H», «2 x RC-5+ Con sonda + Soporte». Sale de las líneas de su venta con el nombre corto del modelo (sin el rango ni la variante de la tienda), sin servicios ni el cobro del despacho; un envío sin venta muestra el contenido declarado al courier. El buscador de Envíos también encuentra por producto, y Claude lo ve al listar los envíos.
- **Cada venta muestra quién la hizo.** La lista de Vender tiene la columna «Hecho por» con el nombre del usuario que creó la venta (Nicolás, Sofía…) y, si otra persona la emitió en el SII, debajo «emitió …». La ficha de la venta lo dice en el encabezado («Hecha por … · Emitida en el SII por …») y cada paso del historial lleva su autor; lo mismo en compras, órdenes de compra, importaciones y gastos. Lo que hace Claude con la sesión de alguien sale a nombre de esa persona con «(Claude)». Sale de la auditoría, así que vale también para lo ya hecho. El nombre es el de Configuración → Usuarios y roles.
- **F5 ya no cierra la sesión.** Recargar la pantalla (F5 o Ctrl R) volvía a abrir la empresa desde cero y pedía la contraseña. Ahora retoma la sesión que sigue abierta, en este computador o conectado a la oficina; si la pantalla estaba bloqueada sigue bloqueada, y al cerrar NÚCLEO se entra como siempre.
- **La pantalla ya no se bloquea mientras Claude trabaja.** El bloqueo por inactividad contaba solo el mouse y el teclado en la ventana principal: si Claude estaba haciendo una tarea (facturas, envíos, banco) o la persona trabajaba en el Navegador de NÚCLEO, a los minutos fijados la pantalla se bloqueaba y todas las llamadas de Claude fallaban con «Inicia sesión para continuar». Ahora cuentan como uso cada llamada de Claude (y mientras una está en curso no se bloquea), cada página que carga el Navegador de NÚCLEO y volver a su ventana. El plazo se fija en Configuración → Seguridad y auditoría → Bloqueo por inactividad (por defecto 15 minutos, 0 = no bloquear).
- **Tienda: un pedido que ya estaba registrado no se vuelve a importar.** Si la sincronización ve por primera vez un pedido que ya tiene su venta en NÚCLEO (la cita con «WEB n.º», o es del mismo cliente por el mismo total en la misma semana), lo enlaza a esa venta en vez de crear otra: no repite el descuento de stock ni el cobro. Y la sincronización sin fecha ya no retrocede más allá del pedido más antiguo que NÚCLEO conoce (traía pedidos de antes de empezar, ya despachados y facturados por fuera).
- **Boleta electrónica emitida por NÚCLEO (39 y 41).** Una venta hecha como boleta se emite desde «Emitir en el SII» como boleta electrónica: precios con IVA incluido (calculados con la tasa del negocio), receptor opcional (sin cliente va el genérico 66.666.666-6), formato propio de la boleta (emisor con RznSocEmisor/GiroEmisor, IndServicio 3, referencia SET/CASO para el set de pruebas) y envío por el servicio REST de boletas del SII (`EnvioBOLETA`, token en apicert/api y subida en pangal/rahue), con consulta del estado en JSON. Las boletas no se mezclan con facturas en un envío ni entran al libro de ventas. «Nuevo documento» ofrece también boleta y boleta exenta. Ver docs/recetas/boleta-electronica-nucleo.md.
- **Guía de despacho completa, y su factura.** En Envíos, «Realizar guía de despacho» abre la guía con los tipos de traslado del SII. Al confirmarla sale el stock en los traslados en que la mercadería deja el negocio (venta, venta por efectuar, consignación, entrega gratuita, exportación) y no se mueve en los internos, otros traslados y devoluciones; la guía no genera cobro. «Emitir en el SII» sobre una guía ahora arma la guía (52) con su tipo de traslado, ya no una factura. Cuando el cliente recibe, «Emitir factura de la guía» crea la factura con los datos de la guía, la cita (52) y agrega la orden de compra; cobra al contado o a crédito y no vuelve a descontar stock. Las series de la guía salen en la factura. Ver docs/recetas/guia-de-despacho.md.
- **Modo oficina: trabajar en NÚCLEO desde otro computador de la misma red.** El computador central (donde están la base, los folios y el certificado) muestra en Configuración → Celular y oficina → «Conectar un computador» un código de un solo uso; en el otro computador se instala NÚCLEO, se elige «Conectarme a NÚCLEO de la oficina», se escribe el código y cada persona entra con su usuario y contraseña. Desde allá se cotiza, vende, emite al SII, cobra y consulta como en el central, con los permisos de ese usuario y su nombre en la auditoría; la conexión va cifrada y no sale de la red. El central debe estar encendido y con NÚCLEO abierto. Navegador, asistente, respaldos, archivos y claves de los sitios se quedan en el central. Quitar el computador de la lista corta su acceso de inmediato. Si el otro computador ya tiene sus propias empresas, la opción está en el selector de empresa (arriba a la izquierda) y bajo el inicio de sesión. Ver docs/OFICINA.md.
- **Pedidos de la tienda: la factura sale con el domicilio del cliente, no con la dirección de entrega.** Un pedido de WooCommerce trae la dirección que el comprador escribió en la tienda, que muchas veces es donde quiere recibir. Si el cliente ya tiene su domicilio (dirección y comuna) en la ficha, la factura usa ese; la dirección del pedido queda solo en el envío. Vale también para los pedidos ya importados: se resuelve al emitir. Un cliente nuevo sigue entrando con los datos del pedido, que se corrigen una vez en su ficha.
- **Las series de una venta salen solas en la factura.** Al emitir en el SII, las series anotadas en la venta se imprimen en la descripción de la línea de su producto («N° de serie: …»), también en ventas ya confirmadas (pedidos de la tienda, ventas a las que las series se les anotan después). Si la descripción ya las nombra no se repiten, y si no caben todas en los 1.000 caracteres del SII se ponen las que entran completas y cuántas faltan. La vista previa del agente muestra la descripción de cada línea.
- **Navegador de NÚCLEO: varias descargas desde una misma página.** Una página que entrega más de un archivo sin recargarse (los respaldos del SII van de a 20 documentos) bajaba solo el primero; ahora los baja todos.
- **Navegador de NÚCLEO: varios pasos en una sola llamada** (`web_pasos`): escribir, elegir, hacer clic y esperar, con una única respuesta. Lo repetitivo en una misma página gasta mucho menos. En el asistente, si alguno de los clics compromete algo se confirma el conjunto. Extensión de Claude 0.18.0 (81 herramientas).
- **Envíos al SII: una conexión por pedido.** La subida fallaba a veces con «peer closed connection» porque reutilizaba la conexión que el SII ya había cerrado.

- **Libro de guías de despacho.** NÚCLEO arma, firma y envía el libro de guías (`LibroGuia`) del período con las guías ya enviadas al SII; se le indica cuál se anuló y cuál se facturó en el período. Es el libro que pide el set de guías de la certificación. Extensión de Claude 0.17.0.
- **Guía de traslado interno con cantidades.** Una línea sin precio conserva su cantidad (el SII reparaba la guía: «Guía de Despacho debe incluir cantidad»). La línea de texto de una nota que corrige giro sigue saliendo sin cantidad.
- **«33-1» es el del ambiente en que está la empresa.** Certificación y producción numeran por separado; al pedir un documento por tipo y folio, NÚCLEO toma primero el del ambiente actual.

- **Logo en facturas, guías y notas.** El PDF y la vista de impresión de los documentos tributarios llevan ahora el logo del negocio (el de Configuración → Mi negocio): un logo apaisado va sobre la razón social y uno cuadrado, a la izquierda de los datos del emisor. El logo es solo de la hoja: el XML firmado no cambia, así que también sale en documentos ya emitidos al volver a guardar su PDF.

- **Accesos con hasta tres direcciones.** Un acceso guardado ahora admite dos direcciones más, para los sitios cuyo ingreso pasa por otro dominio (Mercado Libre usa `mercadolibre.cl` y `mercadolibre.com`). NÚCLEO rellena el usuario y la clave en cualquiera de ellas y deja esos sitios permitidos en el navegador. El acceso de **e-Boleta** vale también en la página de Clave Tributaria del SII a la que e-Boleta lleva (`clave.w.sii.cl`): ya se puede entrar a hacer boletas sin escribir la clave a mano.

- **Navegador de NÚCLEO: lectores de página, para gastar menos.** Las páginas que se visitan siempre igual (el detalle de una venta de Mercado Libre, un seguimiento, la cartola) ahora pueden tener un «lector»: qué datos importan de esa página. Con un lector, el asistente recibe solo esos datos en vez de la página entera. El asistente crea el lector la primera vez que lee la página (`guardar_lector_web`, que lo prueba al guardar) y la persona los ve y borra en Configuración → Integraciones → Navegador. Además, en cualquier sitio se dejan de repetir los menús y pies ya vistos en otras páginas. Extensión de Claude 0.16.0 (80 herramientas).

- **Asistente de NÚCLEO: la IA que administra el negocio, dentro del programa.** Sección nueva «Asistente» (y un botón con su cara en todas las pantallas): le escribes lo que harías tú —revisar, registrar, cobrar, cuadrar el banco, saber qué vence— y lo hace con las mismas herramientas y permisos que Claude. Trabaja con la llave de Anthropic del negocio, que el dueño pega en Configuración → Asistente (queda cifrada y no se vuelve a mostrar). Lo rutinario va a un modelo rápido y lo que pide criterio a otro; lo que no se deshace (emitir al SII, enviar correos o mensajes, subir archivos, clics que comprometen algo en una página) lo confirma la persona en un aviso de NÚCLEO.
- **Medidor de gasto del asistente.** Cada tarea muestra cuánto costó, y Configuración → Asistente lleva el mes por modelo, por tarea y por día, en dólares y pesos, con tope mensual opcional. Los precios por modelo y el valor del dólar se pueden corregir.
- **Resumen del día en el Inicio.** NÚCLEO calcula lo que vence (pagos, cobros, IVA), la plata y el stock por agotarse con la compra sugerida, y el asistente lo escribe en pocas líneas con lo que haría hoy. Se puede escuchar.
- **Cara, personalidad y voz del asistente.** Nombre, cara con 8 características de 5 opciones, y personalidad (sinceridad, entusiasmo, humor, directo) de 0 a 100 %. Puede hablar con las voces en español del computador, mostrar o no el texto, y silenciarse.

- **Sitio web renovado con el modelo nuevo.** El inicio de www.nucleoerp.cl explica las dos piezas: el programa gratis y completo, y un solo plan, **NÚCLEO Pro a $17.000 + IVA al mes**, con la factura electrónica y el asistente con IA incluidos. Secciones nuevas: precios (dos tarjetas), asistente con IA (qué hace, qué confirma la persona y qué sale del computador), factura electrónica directa al SII con el avance real de la certificación, y cuatro cifras bajo la portada. Se actualizaron la comparación, las preguntas frecuentes, los datos estructurados (dos ofertas), el menú y el resumen para asistentes de IA (`llms.txt`). El sitio ya no dice que NÚCLEO «no se conecta con el SII»: dice que la emisión propia está en certificación y que el plan se abre cuando el SII la autorice.

- **Navegador de NÚCLEO: entregar archivos a páginas con zona de arrastre.** «Upload de muestras impresas» del SII no tiene un campo de archivo a la vista: recibe los PDF en una zona «Arrastre Archivos Aquí». `web_subir` ahora también suelta los archivos en una zona, indicada por su texto (`zona`), tal como si la persona los arrastrara desde una carpeta; acepta varios a la vez (`archivos`, hasta 20 y 20 MB), y la lectura de la página muestra también los campos de archivo ocultos tras un botón propio. Si la zona no atiende el evento, lo dice en vez de darlo por hecho. Además, la persona ya puede arrastrar archivos con el mouse a la ventana del navegador (antes los retenía la ventana). Extensión 0.15.0; la herramienta funciona también con la extensión anterior (texto de la zona en `elemento` y nombres separados por «|» en `archivo`).

- **Muestras impresas según el manual del SII: una hoja por archivo.** Se leyó el «Manual de muestras impresas» (versión 4.0) y los PDF se ajustaron a él. Cada archivo trae un solo ejemplar en una sola hoja: `33-17.pdf` es el tributario y `33-17-cedible.pdf` el cedible (antes iban los dos en un mismo archivo de dos hojas, y el SII no recibe archivos de más de una hoja). El timbre queda abajo, a 2,5 cm del borde izquierdo (el mínimo es 2 cm) y con holgura dentro del tamaño permitido (hasta 8,6 × 3,8 cm; el SII acepta de 5 × 2 a 9 × 4 cm). En el ejemplar cedible el acuse de recibo va a la derecha del timbre y los totales encima, como en el ejemplo del manual; el acuse no aparece en el ejemplar tributario ni en notas de crédito o débito. «Guardar PDF» en la vista de impresión guarda los dos archivos.
- **Claude: `guardar_pdf_sii` con `notas`.** Imprime una glosa bajo el detalle de un documento. El manual pide que la nota de crédito que corrige giro o texto diga «Donde dice… debe decir…».
- **Navegador de NÚCLEO: modo de compatibilidad.** Hay aplicaciones antiguas (como «Upload de muestras impresas» del SII) que eligen su versión según el navegador y, ante uno que no reconocen, quedan en blanco. `web_abrir` acepta `compatibilidad: true`: la página ve a NÚCLEO como Firefox. El modo vale solo para ese sitio y mientras la ventana siga abierta, no cambia la sesión iniciada y se quita al abrir el sitio sin él; la lectura avisa cuando está activo.
- **Navegador de NÚCLEO: diagnóstico de una página que no carga.** `web_leer` con `diagnostico: true` agrega qué navegador ve la página, sus guiones, cada marco (también los vacíos), cuántos campos tiene y cuántos están ocultos, y los errores anotados desde que cargó: guiones que fallan, archivos que no llegan y pedidos que el servidor rechaza. Sin pedirlo, la lectura solo avisa que hubo errores. `web_abrir` acepta además `buscar`, para recibir solo las líneas que interesan de una página larga (extensión 0.14.0, 78 herramientas).
- **Corregido: «Upload de muestras impresas» del SII quedaba en blanco en el Navegador de NÚCLEO.** El diagnóstico mostró la causa: la ventana de NÚCLEO trae un objeto propio llamado `ipc` y esa aplicación antigua del SII tiene una función con el mismo nombre, así que su código no arrancaba («Identifier 'ipc' has already been declared»). En los documentos «….cache.html» de esas aplicaciones, NÚCLEO cambia ese nombre antes de que el código se ejecute. La primera versión de este arreglo no actuaba en el sitio real: esas aplicaciones crean un marco vacío y lo llevan de inmediato a su documento, el navegador reutiliza la misma ventana y el guion de NÚCLEO no vuelve a correr ahí; ahora el marco vacío deja preparado el cambio. El diagnóstico dice además qué compilación de NÚCLEO está instalada y cuántos bloques de código se renombraron. Además, las opciones sí/no de las herramientas valen aunque la extensión instalada sea anterior a ellas.
- **Corregido: el Inicio mostraba los números de la empresa anterior** después de cambiar de empresa, hasta recargar. Ahora la pantalla se arma de nuevo con los datos del negocio elegido.

- **PDF de los documentos tributarios, sin pasar por la impresora.** En Facturación SII, la vista de impresión tiene «Guardar PDF»: deja el documento como `tipo-folio.pdf` (33-17.pdf) en Documentos, carpeta «NUCLEO ERP Documentos SII», con el ejemplar tributario y, en facturas y guías, la copia cedible con el acuse de recibo. El timbre PDF417 va dibujado como vectores, entre 5 y 9 cm de ancho y 2 y 4 cm de alto, y se comprobó que se lee de vuelta desde la página. Sirve para las muestras de impresión de la certificación y para mandarle el documento al cliente.
- **Claude: `guardar_pdf_sii`** guarda de una vez los PDF de varios documentos y **`web_subir`** pone en un campo de archivo de una página un documento de las carpetas de NÚCLEO (descargas, etiquetas de envío o documentos del SII), solo por nombre y sin abrir el selector de Windows; el envío sigue siendo un clic aparte (extensión 0.13.0, 78 herramientas).

- **Clave de firma de documentos del SII, con aprobación por documento.** En Configuración → Integraciones → Accesos hay un bloque nuevo, «Clave de firma de documentos (SII)»: la persona escribe ahí, una vez, la clave que el SII pide en «Firma de documento tributario electrónico». Queda cifrada en la base de la empresa, no se muestra, no se sincroniza con otros dispositivos y no sirve para iniciar sesión. Al firmar, NÚCLEO abre un aviso propio de la aplicación con la venta, el cliente, el total y lo que dice la página; solo si la persona pulsa «Firmar» en ese aviso, NÚCLEO escribe la clave en la página de firma del SII y pulsa «Firmar». Un clic por documento, porque emitir no se puede deshacer. La clave solo se entrega a una página del SII que tenga un único campo de clave y el botón «Firmar», y cada uso queda en la auditoría con lo que se firmó.
- **Claude: `web_firmar`** pide esa firma (extensión 0.12.0, 76 herramientas). Claude no ve ni escribe la clave, no puede guardarla ni borrarla y no puede aprobar el aviso; `listar_accesos` dice si la clave está guardada.
- **Etiquetas de envío en su propia carpeta.** El Navegador de NÚCLEO tiene una segunda carpeta, «Carpeta de etiquetas de envío» (la define la persona). `web_guardar` acepta `carpeta: "envios"` y `descarga`: con eso, la etiqueta que el courier baja con su propio nombre pasa a esa carpeta con el nombre final (`blue.<n.º de seguimiento>.pdf` para Bluexpress), sin sobrescribir.

- **WooCommerce para tiendas sin SKU: equivalencias de productos.** Muchas tiendas no usan códigos, o venden combos y packs. En Configuración → Integraciones → WooCommerce → «Revisar equivalencias» se ve cada producto y variación de la tienda con lo que NÚCLEO le reconoce (por SKU, por equivalencia o nada) y una sugerencia por nombre; ahí se enlaza con uno o varios productos de NÚCLEO y su cantidad por unidad vendida (combo «equipo + soporte», pack «5 x …»). Un pedido con equivalencia se confirma y descuenta el stock de cada parte, repartiendo el monto de la tienda según el precio de lista; sin SKU ni equivalencia queda en borrador por revisar, como antes. Nada cambia en la tienda. Claude: `equivalencias_woocommerce` y `guardar_equivalencias_woocommerce`.
- **Claude: `actualizar_productos`** cambia el código (SKU), el nombre o el precio neto de varios productos a la vez, para dejar los códigos iguales a los de la tienda o a los modelos del fabricante (extensión 0.11.0, 75 herramientas).
- **Regla: solo el Navegador de NÚCLEO.** Las tareas en sitios web (SII, banco, courier, tienda) se hacen únicamente en el Navegador de NÚCLEO; si algo no se puede hacer ahí, Claude lo dice en vez de usar otro navegador. Para que eso alcance, el navegador ahora también muestra las opciones dibujadas con imágenes (por ejemplo, los medios de pago: una casilla oculta se maneja por su etiqueta visible y una tarjeta sin texto toma el texto alternativo de su imagen) y los botones que son solo un ícono (toman el nombre de su fila y dicen si están abiertos o cerrados, como «Ver actividades económicas» del SII).

- **«Nueva venta» empieza por el documento y copia el formulario del SII.** Lo primero que se elige es boleta, factura, guía de despacho o nota de crédito (teclas B, F, G y N; «Venta sin documento», «Factura interna» y «Cotización» quedan debajo). La factura y la guía traen los mismos bloques y el mismo orden que el facturador del SII: **Datos receptor** (Rut, Razón Social, Tipo de Compra, Dirección, Comuna, Ciudad, Giro, Contacto, Rut solicita), **Transporte** (Rut transporte, Patente, Rut chofer, Nombre chofer), detalle, **Referencias** y **Forma de pago** (Contado o Crédito, con el medio de pago aparte). La guía pide el «Tipo Traslado» con las nueve opciones del SII. El receptor se completa solo desde la ficha del cliente.
- **La ciudad del cliente.** El SII exige la ciudad del receptor y no la completa: si la ficha no la tiene, NÚCLEO la propone desde la comuna («Santiago» para las comunas del Gran Santiago; en el resto, la misma comuna), lo avisa y la guarda en la ficha al guardar la venta. El campo se marca en rojo mientras falte.
- **Descripción extendida por línea («Descrip.»).** Cada línea tiene el botón «Descrip.», igual que la casilla del SII, para escribir el detalle (modelo, series, alcance del servicio) sin alargar el nombre del producto. Sale en la vista de la venta, en la impresión y en el documento tributario; se conserva al convertir una cotización en venta.
- **Clientes con orden de compra.** La ficha tiene «Trabaja con orden de compra». Al venderle, la referencia de orden de compra aparece lista para anotar su número y un aviso lo recuerda. NÚCLEO lo aprende solo: basta guardar una venta con una orden de compra para que el cliente quede marcado. Al elegir el cliente en una factura se propone Crédito (con sus días) si lo tiene habilitado y Contado si no.
- **Nota de crédito.** Desde «Nueva venta» se busca la venta que anula; al anular una venta documentada se anotan el folio y la fecha de la nota de crédito junto al motivo. (Las notas que solo corrigen montos o texto se siguen emitiendo en el SII y se anotan en observaciones.)
- **Claude (extensión 0.10.0, 72 herramientas).** `crear_venta_borrador` acepta `documento` (boleta, factura, guia), `detalle` por línea, `referencias`, `forma_pago`, `medio_pago`, `dias_credito` y `tipo_traslado`, y avisa qué le falta al receptor para emitir. Nuevas: `ver_venta` (la venta completa en el orden del formulario del SII, para copiarla campo por campo) y `actualizar_cliente` (completa o corrige la ficha y dice qué había antes). `crear_cliente` recibe ciudad, región, contacto, correo de facturas y si trabaja con orden de compra; `buscar_clientes` muestra comuna, ciudad, contado o crédito y la orden de compra.
- **Navegador de NÚCLEO: menos texto y más alcance.** Los controles conservan su número mientras la página sea la misma, y después de `web_clic` o `web_escribir` Claude recibe solo lo que cambió (texto nuevo y controles nuevos o cambiados) en vez de la página completa. Ahora también ve como botones los menús y acordeones hechos sin enlaces (los reconoce por el cursor de mano: el menú lateral del banco, «Ver actividades económicas» del SII). Un `alert` de la página ya no la detiene: se muestra en una franja y Claude lo lee como «Aviso de la página» (por ejemplo, «debe ingresar la ciudad»). `confirm` y `prompt` no se tocan: son decisiones de la persona.
- **Boleta electrónica (e-Boleta) y WordPress en los Accesos.** e-Boleta solo entra con RUT y Clave Tributaria, así que ahora ese acceso se puede guardar (botón «SII e-Boleta (RUT y clave)»): es el único del SII que se acepta, la clave se escribe únicamente en `eboleta.sii.cl` (nunca en el resto del SII), solo los días con «Autorizar por hoy», y la persona lo declara al guardarlo. Hay también un acceso listo para «WordPress / WooCommerce» (`…/wp-login.php`), pensado para un usuario «Gestor de la tienda». La venta con boleta muestra el **detalle para la e-Boleta** («7 X RC-5+, 8 X RC-51H», recortado a 80 caracteres) y `ver_venta` entrega el bloque completo: monto con IVA, tipo, método de pago, detalle y receptor. Recetas nuevas: `boleta-electronica-sii.md` y `woocommerce-pedidos-navegador.md`.
- **Corregido: Configuración → Navegador borraba lo que se estaba escribiendo.** Al volver a la ventana, la tarjeta recargaba y pisaba los sitios o la carpeta sin guardar. Ahora solo refresca los accesos.

- **Navegador de NÚCLEO.** Una ventana propia, con perfil separado del navegador de la persona, para revisar el SII, el banco y otros sitios del negocio (Configuración → Integraciones → Navegador). Solo abre los sitios permitidos (los de los accesos guardados y los que la persona agregue; lo demás se bloquea y se informa). Las sesiones quedan abiertas en esa ventana. Al SII se entra con el certificado digital, que elige la persona. Para sitios con usuario y clave, la persona pulsa **«Autorizar por hoy»** en el acceso guardado y, hasta que cambie el día, NÚCLEO rellena la clave cuando la página la pide: la clave va de la base cifrada a la página del mismo sitio, sin pasar por la pantalla ni por Claude. Las descargas y los documentos que se guardan caen en la carpeta que la persona elija (por ejemplo la de facturas), con nombre sano, solo documentos y sin sobrescribir. El navegador se cierra al salir de la sesión o al cerrar NÚCLEO.
- **Claude con el navegador (extensión 0.9.0, 70 herramientas).** Nuevas: `web_abrir`, `web_leer` (texto de la página y de sus marcos, también los de otro origen, y controles numerados), `web_clic`, `web_escribir`, `web_guardar` (guarda el PDF que la página muestra, un enlace o una dirección, con el nombre final) y `web_ingresar` (pide a NÚCLEO que rellene el ingreso con un acceso autorizado hoy). Claude no ve ni escribe claves, no puede autorizarse ni cambiar los sitios o la carpeta.
- **Cotizaciones como documento para el cliente.** «Emitir documento» (en el editor y en la ficha de la cotización) crea un PDF y lo guarda en la carpeta de cotizaciones del negocio con el número y el nombre del cliente. Cuatro plantillas (Clásica, Moderna, Compacta y Elegante) con el logo y el color del negocio; plazo de entrega, garantía y forma de pago por cotización; línea de contacto, frase de cierre y datos de transferencia. Todo se ajusta en Configuración → Cotizaciones. Emitir no cambia la cotización ni mueve stock o dinero, y se puede repetir después de editarla.
- **Cotizaciones: pago con tarjeta y numeración que sigue la carpeta.** En Configuración → Cotizaciones se puede pegar el enlace de pago con tarjeta del negocio (por ejemplo, el de Webpay): la cotización lleva un botón «Pagar con tarjeta» que se puede pulsar en el PDF, con la dirección a la vista por si se imprime. NÚCLEO no cobra ni ve el pago: el botón solo abre esa página. Además, antes de numerar una cotización nueva NÚCLEO mira la carpeta de cotizaciones y continúa después del número más alto que encuentre en los nombres de archivo («COT-1523.pdf» → la siguiente es la 1524), para no repetir números cuando también se cotiza fuera de NÚCLEO; se puede desactivar, y la pantalla muestra cuál será la próxima.
- **Corregido: no se podía subir el logo en el programa de escritorio.** Cualquier imagen terminaba en «No se pudo leer la imagen»: el programa la abría con una dirección `blob:` que su propia política de seguridad bloquea (en la demostración del navegador sí funcionaba). Ahora la lee como `data:`; además acepta archivos a los que Windows no les informa el tipo y el mensaje de error dice qué hacer. Misma corrección en la foto del gasto de la app del celular.
- **Cotizaciones con los colores del logo y sin repetir el nombre.** En Configuración → Cotizaciones hay dos colores para el documento (principal y secundario) y el botón «Tomar los colores del logo», que los propone mirando la imagen (por ejemplo, azul y amarillo). El principal va en títulos, tabla y total; el secundario, en la línea del encabezado, el borde del total y el botón de pago. Con logo, bajo él van solo los datos del negocio en letra chica (RUT, dirección, teléfono, correo) y ya no se repite el nombre; se puede volver a mostrar con una casilla. Corregido además: el «color del negocio» elegido en Apariencia no llegaba al PDF (salía siempre turquesa).
- **Claude cotiza y envía por correo solo con NÚCLEO (extensión 0.8.7).** Cinco herramientas nuevas: `listar_cotizaciones`, `crear_cotizacion` (con precios netos de lista y aviso de todo lo que se sale de la lista), `emitir_cotizacion` (crea el PDF con la plantilla, el logo y los colores del negocio en la carpeta de cotizaciones), `enviar_correo` y `correos_enviados`. El correo sale desde la casilla de la empresa configurada en NÚCLEO y puede llevar adjunto el PDF de cotizaciones ya emitidas; la cotización queda marcada como enviada y el correo en el registro con «(Claude)». Enviar exige «Acceso completo» y una casilla nueva que solo la persona puede marcar: Configuración → Integraciones → Correo → «Permitir que Claude envíe los correos que le pidas» (apagada de fábrica).
- **WhatsApp dentro de NÚCLEO (extensión 0.8.8, 56 herramientas).** Nuevo puente de WhatsApp (`integraciones/whatsapp`, Docker): se vincula al número de la empresa como dispositivo vinculado, con un código QR una sola vez, igual que WhatsApp Web; no usa la API de Meta. NÚCLEO se conecta en Configuración → Integraciones → WhatsApp (dirección y llave del puente, que escribe la persona), muestra el QR para vincular y permite excluir números personales. Claude tiene tres herramientas: `whatsapp_chats` y `whatsapp_leer` (leer no marca nada como leído; sin grupos ni números excluidos) y `whatsapp_enviar` (texto y PDF de cotizaciones emitidas), que exige «Acceso completo» y un permiso que solo la persona activa. NÚCLEO no guarda las conversaciones; cada envío queda en la auditoría.
- **Cobranza automática por correo.** Nueva pestaña Dinero → Cobranza con la **ronda**: los clientes con documentos vencidos, lo más atrasado primero, cada uno con sus documentos, el total, su correo y cuándo se le escribió por última vez. «Enviar recordatorios» manda a cada cliente un solo correo con todo lo que debe, los datos de transferencia y el enlace de pago con tarjeta (los mismos de las cotizaciones; la plantilla de cobro tiene el campo nuevo `{pago}`). La ronda se puede **programar** (días y hora): en modo «avisarme» NÚCLEO la deja lista y avisa; en modo «enviar» los correos salen solos. No se le repite a un cliente antes de los días de espera, se puede avisar antes del vencimiento, y hay clientes que el dueño puede dejar fuera. Programar, cambiar el modo y excluir clientes lo hace solo la persona.
- **Informe por correo y meta de ventas.** En Configuración → Informe y meta: el resumen del negocio (ventas de hoy, de ayer, de 7 días y del mes; resultado; dinero disponible, por cobrar y por pagar; próximos vencimientos; lo que requiere atención; poco stock) llega a la casilla que elijas los días y desde la hora que indiques. Se arma en el computador y sale por la casilla de la empresa. La **meta de ventas del mes** aparece en el Inicio con su avance y cuánto hay que vender por día hábil.
- **Tareas programadas.** Mientras NÚCLEO está abierto pregunta cada cinco minutos si toca algo (ronda de cobranza, informe, cobros recurrentes); cada tarea se hace una vez al día y, si el programa estaba cerrado, al abrirlo. Lo hecho queda avisado y en la campana («NÚCLEO hizo solo, hoy»); los correos programados quedan en el registro como «usuario (programado)». No hay servidor: nada sale si el programa está cerrado.
- **Cobros recurrentes.** En Ventas → Cobros recurrentes se programa lo que se le cobra a un cliente cada mes, cada dos, tres o seis meses, o cada año (monitoreo, arriendo de equipos, mantenciones). Cuando toca, NÚCLEO crea la venta con esas líneas, la deja por cobrar con su vencimiento y le envía al cliente el aviso con el detalle y los datos de pago. Mantiene el día de cobro (un 31 pasa al último día en meses cortos), admite fecha de término y «Generar ahora». La boleta o factura la emite la persona.
- **Conciliación que aprende.** El movimiento del banco guarda quién transfirió (RUT y nombre) y su comentario cuando el banco los entrega. Cada vez que se concilia un movimiento, NÚCLEO **aprende**: la próxima transferencia de ese RUT (o con esa glosa) llega con el cobro de ese cliente arriba, aunque el nombre del banco no se parezca al de la ficha; un cargo «LIPIGAS» llega como gasto de la categoría que se eligió, con o sin IVA. Además se pueden escribir **reglas** propias («cuando la glosa diga X → cliente, proveedor, gasto, traspaso o ignorar») en Conciliación → Reglas. Una regla solo ordena las sugerencias: registrar sigue siendo una decisión por movimiento. Un abono menor que la deuda se propone como abono parcial.
- **Números de serie y certificados de calibración.** En Inventario → Series y certificados se registra la serie de cada equipo (una a una o varias de una vez, también con lector de código de barras) y su certificado: número, laboratorio, fecha, próxima calibración y la ruta del PDF. En la venta, «Series entregadas» une cada serie al cliente (no más series que unidades vendidas). Se busca por serie, producto, cliente o certificado, y un aviso nuevo muestra los **certificados que vencen dentro de 30 días**: una recalibración por ofrecer.
- **Partir con los datos del SII.** Impuestos → «Traer mis datos del SII» (y un aviso en el Inicio cuando el negocio aún no tiene ventas): se sueltan juntos los archivos del Registro de Compras y Ventas descargados de sii.cl, de varios meses, y NÚCLEO reconoce cada uno (compras o ventas, y el mes), carga el registro de cada período, crea los clientes y proveedores que faltan y anota cada factura o boleta como venta histórica. No se pide ninguna clave y se puede repetir sin duplicar. Las notas de crédito se informan aparte.
- **Claude con estas funciones (extensión 0.8.9, 64 herramientas).** Nuevas: `ronda_cobranza`, `enviar_cobranza` (con el permiso de correo), `informe_negocio` (incluye el avance de la meta), `cobros_recurrentes`, `reglas_banco`, `guardar_regla_banco`, `buscar_series` y `registrar_series`. `registrar_movimientos_banco` acepta el RUT, el nombre y el comentario de quien transfiere, y `conciliacion_banco` dice qué sugerencias vienen por regla.

- **Banco para el agente:** Claude puede cargar en la conciliación los movimientos que lee en el portal del banco (con la sesión que abre la persona, solo lectura), ver los pendientes con las sugerencias de NÚCLEO y, con la aprobación de la persona, dejar cobrada la venta que corresponde a cada abono. Herramientas `cuentas_dinero`, `registrar_movimientos_banco`, `conciliacion_banco` y `conciliar_movimiento_banco` (extensión 0.8.6). Receta del cierre diario en `docs/recetas/cierre-diario.md`.

- **Celular: emparejar y sincronizar por la red local (fase S1).** En Configuración → Celular, «Emparejar un celular» muestra un código de un solo uso (QR y 8 grupos de letras, vence en 10 minutos). El celular lo usa estando en la misma WiFi (o unido por el cable) y queda emparejado con una llave propia; desde ahí sincroniza directo con el computador, cifrado y sin internet. Se puede apagar la sincronización y quitar un dispositivo (su llave se borra). La app para Android aún no está publicada: esta versión deja lista la parte del computador.
- **Modelo de precios** (decisión del dueño): programa de computador gratis; app del celular $4.900 con IVA, pago único; plan Facturación $15.000 neto al mes (incluye NÚCLEO en línea); plan Agente IA $25.000 neto al mes.

- **Mercado Libre leído en el portal:** mientras no esté la conexión automática, las ventas se pueden registrar con lo que se lee en el detalle de cada venta del portal de vendedores (lo hace Claude con «registrar_ventas_mercadolibre»). Una venta con factura ya emitida se enlaza a esa venta de NÚCLEO sin crear otra; una venta por despachar crea la venta al contado y **descuenta stock** (factura «por facturar» si el comprador es empresa); una venta antigua sin factura queda «por revisar». De cada una se guardan total, comisión, envío y lo que se recibe en Mercado Pago, y los reembolsos quedan señalados. No duplica. La tarjeta de Mercado Libre muestra estas ventas aunque la conexión automática no esté hecha.
- **Accesos** (Configuración → Integraciones): el gestor de contraseñas de NÚCLEO guarda el usuario y la clave de cuentas de **solo lectura** (colaborador de Mercado Libre, operador de consulta del banco) en la base cifrada. La clave se escribe en NÚCLEO, no se vuelve a mostrar y Claude no puede escribirla ni verla («listar_accesos» entrega sitio y usuario, nunca la clave). Para guardar hay que confirmar que la cuenta no puede pagar ni transferir; no se aceptan la cuenta de Google ni la Clave Tributaria del SII. El ingreso automático con la autorización de la persona llegará con la extensión de NÚCLEO para el navegador; por ahora el acceso queda guardado.
- **WooCommerce** (Configuración → Integraciones): NÚCLEO se conecta a tu tienda con el código del plugin «NÚCLEO ERP para WooCommerce» o con las llaves de la API REST (guardadas cifradas; nunca van en la dirección). «Sincronizar pedidos» pasa cada pedido pagado a cliente (por RUT si lo dejó; con su correo), venta al contado que descuenta stock (producto con el mismo SKU, referencia «Pedido de internet») y envío «no despachado» con destinatario, dirección, contenido y valor declarado, listo para la orden de transporte. Los que piden factura quedan como factura con RUT, razón social y giro. No duplica; un producto sin el mismo SKU deja la venta por revisar; los pedidos sin pagar no entran y una cancelación posterior solo se avisa. Opcionalmente anota en el pedido de la tienda el número de la venta. «Revisar stock» y «Revisar precios» comparan NÚCLEO con la tienda por SKU y muestran qué cambiaría antes de enviar nada (el stock informado es el disponible; el precio va con o sin IVA según cómo los escribe la tienda). Claude puede sincronizar, listar y comparar («sincronizar_woocommerce», «pedidos_woocommerce», «comparar_woocommerce»); enviar cambios a la tienda lo confirma la persona.
- **Plugin de WordPress «NÚCLEO ERP para WooCommerce»** (`integraciones/woocommerce`, versión 0.1.0): conexión en un paso (crea la llave y muestra una sola vez el código que se pega en NÚCLEO; se puede revocar), ruta de estado para NÚCLEO, boleta o factura en el checkout con RUT validado, razón social y giro (clásico y por bloques, opcional) y la venta de NÚCLEO en cada pedido. No envía datos a ningún servidor. Se arma con `tools/build_woo_plugin.py`. Aún no se ha probado en un WordPress real.
- **Folios de documentos rechazados (SII):** un documento que el SII rechazó no queda registrado allá y su folio sigue disponible; NÚCLEO ahora lo vuelve a usar en el siguiente documento del mismo tipo (del menor al mayor, antes de los folios nuevos) y guarda el rechazado como historial. Antes esos folios se daban por gastados y el SII autorizaba menos folios nuevos («la empresa posee folios disponibles o sin utilizar»). No se reutiliza un rechazo «por repetido», porque ese folio ya existe en el SII. La tabla de folios muestra los disponibles contando los reutilizables.
- **Libros de compras y ventas (SII):** el libro de ventas lleva los documentos electrónicos emitidos solo en el resumen (sin detalle) y, en el de compras, la factura de compra con retención total del IVA se informa como otro impuesto código 15. El SII revisó los primeros libros del set de pruebas como «contenido no corresponde a lo esperado» por esas dos diferencias.
- **Documento tributario impreso:** al imprimir o guardar el PDF ya no salen la fecha ni la dirección de la página en el encabezado y pie (hoja carta con márgenes propios).
- **«Emitir en el SII» desde la venta:** en una venta efectuada (con la facturación electrónica propia lista) el botón arma la factura —afecta o exenta— con el receptor de la venta o de la ficha del cliente, las líneas con sus descuentos, la forma de pago y las referencias (orden de compra, guía…); se revisa, se timbra y se ofrece enviarla al SII con confirmación. Una venta no se factura dos veces. En producción la venta queda documentada sola con el folio; en certificación es una prueba y la venta no cambia. Claude puede hacerlo con «emitir_venta_sii» (primero muestra el borrador).
- **Intercambio con otros contribuyentes (Facturación SII):** «Responder un envío recibido» lee el sobre de documentos (EnvioDTE) de un proveedor —o el de prueba que entrega el SII en la certificación—, revisa las firmas, muestra qué trae y firma las tres respuestas del SII: acuse de recibo del envío y de cada documento, resultado comercial y recibo de mercaderías o servicios (Ley 19.983). Los documentos dirigidos a otro RUT se informan como «no recibido – error en RUT receptor». Se guardan en la carpeta que elijas, listas para subir o enviar. Claude puede hacerlo con «responder_intercambio_sii». Las respuestas validan contra los esquemas del SII y sus firmas se verifican con xmlsec.
- **Documento tributario impreso (muestras de impresión):** en Facturación SII → Documentos, el botón de la impresora abre la vista previa del documento emitido y lo imprime o guarda como PDF: recuadro rojo con RUT, tipo y folio, unidad del SII, emisor y receptor, referencias, detalle con descuentos por línea y global, totales con separador de miles, **timbre electrónico en código PDF417** y, en facturas y guías, el **ejemplar cedible** con el acuse de recibo de la Ley 19.983 (una hoja por ejemplar). Los datos se leen del XML firmado. El PDF417 lo genera NÚCLEO (corrección de errores nivel 5, como pide el SII) y se comprobó leyéndolo con un decodificador independiente desde el PDF. Nuevo dato «Unidad del SII» en los datos ante el SII.
- **Facturación SII:** los documentos, sobres y libros se escriben con un elemento por línea (el SII rechazaba el envío con «CHR-00002: Line too long (4090)») y el CAF se aplana dentro del timbre, como pide el SII para firmar el DD. Las firmas cubren los saltos de línea; se comprobó con xmlsec y con los esquemas del SII.
- **Facturación SII → Documentos:** «Nuevo documento» arma una factura, factura exenta, nota de crédito, nota de débito o guía de despacho (receptor, líneas con descuento, descuento global, referencias como la «SET» del set de pruebas o la factura que corrige una nota), la timbra con el siguiente folio y la firma, sin enviarla. Cada documento se envía al SII aparte, con una confirmación que muestra el ambiente y los documentos («Enviar firmados» manda varios en un sobre); después «Estado» consulta el resultado (aceptado, con reparos o rechazado, con la glosa del SII) y se puede guardar el XML firmado. Claude puede cargar folios, emitir, enviar y consultar con «cargar_folios_sii», «emitir_documento_sii», «enviar_documentos_sii», «consultar_estado_sii» y «listar_documentos_sii». Los certificados .pfx en el formato antiguo (cifrado RC2-40, como los de firma.cl) se leen bien.
- **Libros de compras y ventas electrónicos (IECV):** en Facturación SII, «Libro de ventas» arma y firma el libro del período con los documentos ya enviados (mensual o especial, con el folio de notificación del set de pruebas); se envía con confirmación y se consulta su estado (LOK = libro cuadrado). El libro de compras admite facturas en papel y electrónicas, notas de crédito, IVA de uso común con factor de proporcionalidad, IVA no recuperable y retención total; por ahora lo arma Claude («crear_libro_sii», «enviar_libro_sii», «consultar_libro_sii»). Los libros validan contra el esquema oficial LibroCV del SII y su firma se verifica con xmlsec.
- **Envíos con los datos del courier:** cada envío guarda lo mismo que pide Bluexpress: destinatario con correo, dirección por partes (calle, número, depto, referencia), domicilio o retiro en punto, punto de origen, contenido, valor declarado, talla XS/S/M/L (con talla sugerida según peso y medidas), declaración de que no contiene mercancías peligrosas, servicio, costo pagado y n.º de transacción. La etiqueta y los comprobantes se adjuntan al envío, y el envío queda unido a su venta (donde está la factura). Al crear el envío desde una venta se completan el contenido y el valor declarado. Claude puede registrar y consultar envíos («registrar_envio», «listar_envios»).
- **Correo de la empresa** (Configuración → Integraciones → Correo): NÚCLEO envía correos desde tu casilla (Titan, Gmail, Outlook u otra) con usuario y clave de aplicación guardados cifrados. En Envíos, «Avisar al cliente por correo» arma el aviso con el courier y el seguimiento; en la ficha del cliente, «Recordar cobro» arma el detalle de lo que debe (con lo vencido) y «Enviar correo» una promoción. Siempre ves y editas el correo antes de enviarlo; cada envío queda registrado. Plantillas editables y correo de prueba. Plan de couriers (Bluexpress, Chilexpress, Starken, Correos de Chile, Envíame) y bancos solo lectura en `docs/INTEGRACIONES.md`.
- **Facturación electrónica propia (Configuración → Facturación SII, en preparación):** se cargan los datos de la empresa ante el SII, el certificado digital (.pfx, con su clave escrita en NÚCLEO) y los folios (CAF), se ve cuántos folios quedan y «Probar conexión» pide un token al SII con el certificado sin emitir nada. Por dentro, NÚCLEO ya timbra y firma con el siguiente folio (sin saltarse ni repetir), envía al SII y consulta el estado; la emisión desde las ventas llega después de la certificación. El nuevo componente `nucleo-dte` arma factura, factura exenta, guía de despacho y notas de crédito y débito en el formato del SII, con el timbre electrónico firmado con los folios (CAF), la firma del documento con el certificado digital (.pfx) y el sobre de envío. Los documentos de prueba validan contra los esquemas oficiales del SII y sus firmas se verifican con otra implementación (xmlsec). Plan completo en `docs/SII_FACTURACION_PROPIA.md`.
- **Mercado Libre** (Configuración → Integraciones): con tu propia aplicación de Mercado Libre, NÚCLEO trae las ventas pagadas como ventas que descuentan stock (producto por SKU o por publicación enlazada), marca las que piden factura con los datos del comprador y muestra por pedido la comisión, el envío y lo que vas a recibir de Mercado Pago. No duplica; lo que no calza queda por revisar y una cancelación posterior se avisa. Claude puede sincronizar con «sincronizar_mercadolibre» y consultar con «pedidos_mercadolibre». Diseño de Bluexpress y de NÚCLEO en línea cifrado en `docs/INTEGRACIONES.md`.
- **Facturas históricas a crédito:** una factura a crédito que aún no se paga se importa con su vencimiento (la fecha de «Pagos:») y queda por cobrar; después se le registra el cobro como a cualquier venta. La forma de pago y las referencias de la factura (orden de compra, guía, HES, nota de pedido) quedan en las condiciones de la venta. Reimportar una factura ya cargada con vencimiento la deja por cobrar si no tiene cobros, y completa la orden de compra si faltaba. Anular una venta histórica ya no devuelve a bodega stock que nunca salió.
- **Claude:** encuentra los clientes por RUT escrito con o sin puntos (antes la importación de contactos podía fallar con «ya existe»).
- **Ventas históricas:** se pueden importar facturas y guías ya emitidas (por ejemplo, desde el SII) para tener el historial de clientes, productos y ventas. Quedan cerradas y documentadas con su folio (FE-123, GD-22), no descuentan stock, no registran cobros ni asientos contables y no se duplican al importar de nuevo. La venta muestra el aviso «Venta histórica». Claude puede hacerlo con la herramienta «importar_ventas_historicas».
- **Claude en NÚCLEO** (Configuración → Claude): permite que Claude, el asistente de Anthropic, use NÚCLEO por ti. Ve la pantalla, la recorre con su propio cursor (tu mouse queda libre), consulta el resumen, ventas, clientes, productos y gastos, y puede crear clientes, productos, ventas en borrador y gastos, confirmar ventas y registrar cobros según el nivel que elijas (Solo ver, Crear borradores o Acceso completo). Viene apagado, se detiene con un clic y todo queda en la auditoría marcado «(Claude)». El botón «Instalar en Claude» instala la extensión de NÚCLEO en la app de Claude del computador (funciona también con la versión de la Microsoft Store). Detalle en `docs/AGENTE_CLAUDE.md`.
- **Pruebas:** las pruebas de ventas y dinero ya no dependen de la fecha del día.
- **App para el celular (vista previa):** inicio con lo que vendiste hoy, disponible, te deben, debes e IVA estimado; venta rápida con carrito y medio de pago (incluido fiado); stock con búsqueda; clientes con deuda, llamada, WhatsApp y correo; gasto con foto de la boleta; cobro de ventas pendientes; y pantalla de sincronización. Funciona en modo demostración (`movil.html`); la versión instalable para Android viene después.
- **Base de la sincronización (S0):** el escritorio registra cada cambio de categorías, clientes, proveedores y productos con un reloj lógico híbrido, y puede exportar e importar paquetes con otro dispositivo emparejado. Las fichas se fusionan campo a campo, la misma ficha creada en ambos lados no se duplica y las ventas, gastos y cobros del celular se aplican una sola vez.

## [0.7.1] — 2026-10-18

- **Conciliación bancaria:** al conciliar varias líneas de la cartola, cada una queda vinculada a su propio cobro o pago (antes podían quedar asociadas al mismo movimiento en la demostración).
- **Contabilidad → Cierre de meses:** el mes se muestra como «Octubre de 2026» (antes «Octubre De 2026»).
- **Cotizaciones y ventas:** al aplicar una promoción, el descuento se muestra con dos decimales como máximo (antes podía verse «5,0003 %»).
- **Demostración en el navegador:**
  - «Ventas por producto» usa el costo del producto cuando la línea no lo trae (antes mostraba costo $0 y margen 100 %).
  - Muestra la versión real del programa (antes decía 0.2.0).
- **Sitio web:** novedades y aviso de portada actualizados a las funciones de la versión 0.7.
- **Tutoriales en video:** `tools/videos/` graba los 17 tutoriales de YouTube desde la demostración (Chromium + ffmpeg), con versión guía, guion con tiempos y subtítulos.

## [0.7.0] — 2026-10-17

- **Inicio renovado:**
  - Bloques «Hoy» (ventas, utilidad, clientes y disponible) y «Este mes» (ventas comparadas con el mes anterior a la misma fecha, compras, gastos, utilidad, margen, lo que te deben, lo que debes e IVA estimado).
  - Gráfico de 12 meses de ventas o de margen.
- **Requiere tu atención (alertas):**
  - 13 avisos: caja proyectada negativa, clientes atrasados, pagos atrasados y por vencer, productos agotados que se venden, por agotarse, con margen bajo o pérdida, detenidos, proveedores que subieron precios, clientes que dejaron de comprar, importaciones en camino, gastos sobre el presupuesto y ventas por documentar.
  - Cada aviso explica por qué aparece, muestra ejemplos y lleva al detalle.
  - Se configuran en Configuración → Alertas: cuáles ver y sus umbrales. La campana muestra los mismos avisos.
- **Análisis de productos y clientes** (Análisis y reportes → Productos / Clientes):
  - Productos: estrellas, que mueven volumen, oportunidades, por revisar, creciendo, cayendo, margen bajo, detenidos y sin ventas; clase ABC, margen, variación y evolución de 12 meses.
  - Clientes: activos, nuevos, en riesgo, perdidos, ocasionales y con deuda; clase ABC, cada cuánto compran, ticket promedio y explicación de su estado.
- **Contabilidad automática** (Impuestos y contabilidad → Contabilidad):
  - Los asientos se arman solos desde ventas, cobros, compras, pagos, gastos, inventario, importaciones, traspasos y remuneraciones.
  - Plan de cuentas editable con subcuentas, y cuenta asignada a cada movimiento.
  - Asientos manuales con reversa, y cierre y reapertura de meses.
  - Nuevos reportes: libro diario, libro mayor, balance de comprobación de 8 columnas, estado de resultados y balance general, exportables a Excel.
- **Conciliación bancaria** (Dinero → Conciliación bancaria):
  - Se sube la cartola del banco (CSV o Excel) y lo que ya está registrado se concilia solo.
  - Para el resto sugiere el cobro de una venta, el pago de una compra o gasto, un gasto nuevo con su categoría (COPEC → Combustible, ENTEL → Internet y telefonía…), un traspaso entre tus cuentas o ignorarlo con una nota.
  - Compara el saldo del banco con el de NÚCLEO y muestra lo registrado que no aparece en la cartola. Subir la misma cartola dos veces no duplica movimientos.

## [0.6.2] — 2026-10-15

- **Inventario · Agregar stock:**
  - Botón «Agregar stock» junto a «Realizar inventario» (y en la ficha de cada producto) para ingresar la mercadería que llegó.
  - Por producto: cantidad y costo unitario (neto, o con IVA y el sistema lo descuenta). Si dejas el costo vacío, entra al costo promedio actual.
  - Bodega, fecha de llegada y, si quieres, proveedor, documento de respaldo (factura, guía) y notas.
  - Muestra cuánto queda en bodega, en cuánto queda el costo promedio y el total que ingresa.
  - Queda como documento ING en el kárdex, en la pestaña «Movimientos» y en la auditoría. No crea deuda con el proveedor ni IVA crédito: para eso se registra una compra.

## [0.6.1] — 2026-10-13

- **Referencias de la venta:**
  - Nuevos tipos: Mercado Libre, pedido de internet, pedido por WhatsApp y pedido por redes sociales.
  - Puedes crear tipos propios («+ Nuevo tipo…» en la lista o el botón «Tipos»), por ejemplo Falabella, Ripley o feria, y archivarlos cuando ya no los uses.

## [0.6.0] — 2026-10-12

- **Gastos (nuevo módulo en el menú):**
  - Se anota cada gasto con cantidad × valor (ej. 40 litros de bencina a $1.289) y «Guardar y anotar otro».
  - Botones de «Anotar rápido»: bencina, transporte, comida, viajes, alojamiento, arriendo, estudios, publicidad, peajes y oficina.
  - Categorías nuevas agrupadas (vehículo y transporte, viajes y comidas, local y oficina, personas y estudios, ventas y publicidad, operación, servicios, impuestos y finanzas). Cada una puede tener presupuesto mensual, y el sistema avisa cuando se supera.
  - Resumen: lo gastado en el mes, los gastos promedio, la venta necesaria y lo que queda (o se pierde) al mes. Incluye un gráfico mes a mes y en qué se va el dinero.
  - Gastos fijos (recurrentes) en el mismo módulo.
  - «¿Cuánto necesito vender?» calcula:
    - el punto de equilibrio y la venta necesaria con una utilidad meta (al mes, por semana y por día de venta);
    - cuánto se cubre hoy;
    - una proyección a 12 meses con crecimiento;
    - el reparto de la utilidad entre reserva, reinversión, publicidad, inversiones y retiro;
    - los meses de colchón.

    Si recién empiezas, puedes simular con un margen estimado.
- **Análisis y reportes:** reporte nuevo «¿Cuánto necesito vender? (punto de equilibrio)» con la venta necesaria por mes, la media mensual y diaria, y el cumplimiento.
- **Productos en varias categorías:**
  - Un producto puede estar en varias categorías, por ejemplo «Ropa» y «One Piece».
  - La principal se usa en los reportes por categoría.
  - El filtro de productos y las promociones por categoría consideran todas sus categorías.
- **Inventario:** «Valor del inventario» pasa a llamarse «Total invertido» (stock × costo). Se agrega «Valor total neto» (stock × precio de venta sin IVA), que muestra lo que ganarías al venderlo todo.
- Los montos negativos se muestran como −$5.000.
- Dinero: los gastos se registran ahora desde el módulo Gastos.

## [0.5.1] — 2026-10-12

- **Precio de venta:** dos campos enlazados, «Precio de venta (Con IVA)» y «Precio neto (sin IVA)». Al escribir uno, el otro se calcula con la tasa de IVA del negocio (19 % sobre el neto). Ejemplo: $39.000 con IVA son $32.773 netos.
- **Dos márgenes:** la ficha, la lista de productos, la venta y los reportes muestran el **margen sobre la venta** ((neto − costo) ÷ neto) y la **ganancia sobre el costo** ((neto − costo) ÷ costo), ambos sin IVA. Ejemplo: neto $32.773 y costo $17.575 dan 46,37 % sobre la venta y 86,48 % sobre el costo.

## [0.5.0] — 2026-10-12

- **Descuentos y promociones (nuevo módulo):**
  - Tipos de promoción: pack a precio fijo o con %, descuento por cantidad con tramos (opcionalmente sumando productos), lleva X paga Y, descuento por cliente y para clientes preferenciales.
  - Cada promoción tiene vigencia por fechas y se puede pausar.
  - Al vender, «Aplicar promociones» las aplica como descuento por línea. Si varias tocan el mismo producto, se usa la de mayor ahorro.
  - Avisa si un pack o una línea queda bajo el costo.
- **Envíos (nuevo módulo):**
  - Datos del envío: agencia, número de orden de transporte o seguimiento, nombre, apellido, celular, dirección, comuna, fecha de envío y de recepción.
  - Estados con color: no despachado y no entregado (problemas) en rojo, en camino en amarillo, entregado en verde.
  - Se crean desde la venta, que guarda el historial.
- **Si no hay stock, por producto:**
  - Opciones: usar la regla del negocio, no vender sin stock, vender igual o tomar reservas.
  - Con reservas, la venta aparta lo que hay y deja pendiente lo que falta. Se ve en Inventario → «Por despachar» y en la venta, y el stock se descuenta al despachar.
- **Realizar inventario:**
  - Muestra de inmediato todos los productos de la bodega, con las columnas «Inventario» y «Stock actual».
  - Cada producto tiene su botón «Actualizar stock». También hay «Copiar stock actual» y, al final, «Actualizar inventario completo».
  - Se quitó la opción «Diferencia (+/−)».
- **Empresas:**
  - El selector muestra todas las empresas y permite agregar una nueva.
  - Cada empresa puede tener su color (Mi negocio → Color de la empresa).
  - Cualquier empresa se puede abrir en otra ventana; la ventana lleva el nombre de la empresa.
- **Clientes:** marca de «cliente preferencial».
- **Sitio web:** rediseño, una página por módulo (`/funciones/`), capturas reales de la 0.5.0 en tema claro y oscuro, JSON-LD, `llms.txt`, sitemap automático, IndexNow y verificación de Search Console lista.

## [0.4.0] — 2026-10-12

- **Crédito a clientes:** opción «Habilitar crédito» en la ficha con días, monto (cupo) y condiciones.
  Documentos de respaldo opcionales (situación tributaria en el SII, carpeta tributaria, certificado de
  vigencia, inscripción con anotaciones marginales, inscripción de poderes, informe comercial Dicom/Equifax
  y otros): estado, fechas, archivo adjunto cifrado, guía de dónde obtenerlo, cómo verificarlo y qué mirar,
  aviso de documentos antiguos y consejos. «Exportar carpeta del cliente» crea una carpeta con su nombre y
  RUT y los documentos ordenados.
- **Venta a crédito:** aviso (sin bloquear) si el cliente no tiene crédito habilitado, tiene saldos
  vencidos o la venta supera su cupo.
- **Productos:** lápiz al final de cada fila para editar; en la ficha, «Editar producto» destacado sobre
  «Ver kárdex».
- **Inventario:** el botón «Ajuste o conteo» ahora se llama «Realizar inventario».

## [0.3.0] — 2026-10-10

- **Análisis y reportes:** 13 reportes (ventas por período, cliente, producto y categoría; ¿gano o pierdo?;
  compras por proveedor; gastos por categoría; inventario valorizado y rotación; por cobrar y por pagar con
  antigüedad; flujo de caja; IVA estimado; importaciones) con indicadores, gráfico y exportación a Excel y CSV.
- **Productos:** categorías (seis iniciales, crear, renombrar, eliminar y agregar productos en lote, filtro
  en la lista); precio escrito neto o con IVA, columnas «Precio neto» y «Con IVA», margen sobre el neto;
  costo avanzado (compra en dólares u otra moneda, transporte, envío, mano de obra, otros y unidades del lote).
- **Clientes:** ficha completa y opcional (persona o empresa, nombre de fantasía, giro, dirección, comuna,
  ciudad, región, contacto, correo para facturas, días de crédito, cupo y notas).
- **Venta y factura interna:** forma de pago (efectivo, tarjeta de débito o crédito, transferencia con
  banco y fecha, crédito con días y vencimiento, cheque), referencias como en el facturador del SII (OC,
  HES, HEM, nota de pedido, nota de venta, guía de despacho, contrato, ChileCompra) y datos del receptor
  que se completan desde la ficha; todo aparece al imprimir y al marcar la venta como efectuada.

## [0.2.0] — 2026-10-10

Primera versión con impuestos y remuneraciones. Reúne las entradas «Sin publicar» de abajo desde la
0.1.0 (fase 9):

- **Impuestos:** borrador del F29 mensual y del F22 anual (Pro Pyme transparente).
- **Remuneraciones:** trabajadores, indicadores del mes, liquidaciones, sueldo empresarial, Previred,
  Libro de Remuneraciones Electrónico y finiquito.
- **COMEX:** seguro teórico, compras por courier o plataforma y caso real de DIN.
- Logo del negocio, firma opcional del instalador y acuerdo de contribución (CLA).
- Al instalar sobre la 0.1.0 los datos se conservan; la base se actualiza sola al abrir.

## [Sin publicar] — Fase 10: Previred, LRE, finiquito y F22

### Agregado
- Remuneraciones → «Previred y libro»: cuánto pagar en Previred a cada institución (AFP, salud,
  seguro de cesantía, Seguro Social, mutual) con la asignación familiar descontada y el vencimiento;
  archivo del Libro de Remuneraciones Electrónico para la DT (incluye el sueldo empresarial) con
  avisos de lo que falta; datos del empleador (caja, mutual, región y comuna).
- Liquidaciones con asignación familiar por tramo (cargas simples e invalidez, proporcional a los días)
  y APV régimen A o B (el B rebaja el impuesto hasta su tope).
- Calculadora de finiquito imprimible: feriado pendiente y proporcional en días corridos, aviso previo,
  años de servicio con topes, obra o faena y descuento del aporte al seguro de cesantía.
- Impuestos → «Renta anual (F22)» del régimen Pro Pyme general: recuadro 17 desde lo cobrado y lo
  pagado en el año (con explicación y ajuste por código), remuneraciones, PPM de los F29 declarados
  con su reajuste, incentivo al ahorro 14 E con comparación, impuesto, saldo a favor y recuadros 18 a
  20. El cálculo reproduce al peso la planilla oficial del SII.
- Diseño de la app móvil de pago único, sin conexión y sincronizada por cable o WiFi local
  (`docs/SINCRONIZACION.md`).
- Acuerdo de contribución (`CLA.md`) y guía para contribuir (`CONTRIBUTING.md`); titular del proyecto:
  FAVOR SpA.

## [Sin publicar] — Fase 10, hito B: sueldo empresarial y liquidaciones

### Agregado
- Remuneraciones (menú "Remuneraciones"): liquidación mensual del sueldo empresarial del dueño y de
  los trabajadores, con haberes, gratificación legal, horas extra, topes imponibles en UF, AFP,
  salud (Fonasa o Isapre con plan en UF o pesos), seguro de cesantía, impuesto único por tramos en
  UTM, descuentos, anticipo, líquido a pagar y aportes del empleador (SIS, cotización del empleador
  de la Ley 21.735, cesantía, accidentes del trabajo). Cada monto explica su cálculo.
- Indicadores del mes: UF, UTM, ingreso mínimo, topes, tasas de AFP, aportes del empleador y tabla
  del impuesto único, copiados de Previred y del SII con su fuente; cada mes parte con los del mes
  anterior y pide confirmarlos. Ningún valor normativo está escrito en el programa.
- Emitir congela la liquidación (indicadores, condiciones y resultado) con su fecha de pago; su
  impuesto único pasa solo al código 48 del F29 del mes de pago. Anular exige motivo y que ese F29
  no esté marcado como declarado.
- Liquidación imprimible con el logo y los datos del negocio y línea de firma.
- Casos golden compartidos Rust/TypeScript (`golden/remuneraciones.json`): guía MINEDUC (Patricio,
  topes de AFP y Fonasa) y casos 2026 ilustrativos, verificados con un modelo de referencia
  independiente.

## [Sin publicar] — Logo del negocio y firma del instalador

### Agregado
- Logo del negocio en Configuración → Mi negocio: se reduce solo, aparece en el menú y en las
  cotizaciones, comprobantes de venta y órdenes de compra impresas (y en las liquidaciones cuando
  existan). Se valida que sea una imagen PNG, JPG o WebP real de hasta 400 KB.
- Sitio: página "Política de firma de código" (`/firma/`) y ayuda en la descarga para cuando un
  antivirus bloquea el instalador; estado del proyecto actualizado.
- Publicación: firma opcional del instalador con SignPath (se activa con una variable y un secreto
  del repositorio) y verificación de la firma antes de publicar. Guía en `docs/FIRMA_CODIGO.md`.
- Instalador: sitio web y descripción en sus propiedades.

## [Sin publicar] — Fase 10, hito A: borrador del F29

### Agregado
- Impuestos (menú "Impuestos"): borrador del Formulario 29 del mes, código por código, con total a
  pagar, remanente, PPM y explicación de cada monto. NÚCLEO no declara: copias los códigos en sii.cl.
- Importación del Registro de Compras y Ventas descargado de sii.cl (CSV): reemplaza los datos de
  NÚCLEO del mes; las compras se clasifican (del giro, supermercado, activo fijo, uso común, sin
  derecho) y la clasificación se puede corregir. Documentos a mano (resumen de boletas, DIN).
- Sin registro importado, el borrador usa ventas documentadas, compras, gastos con IVA e IVA real de
  importaciones, y avisa lo que falta (ventas sin documentar, IVA de DIN estimado, gastos que podrían
  ser boletas).
- Datos del mes: remanente anterior reajustado con la UTM, impuesto único (48), retención de
  honorarios (151) y otras retenciones, pérdida que suspende el PPM y crédito del código 68.
- Configuración tributaria: régimen (Pro Pyme general, transparente o 14 A), tasa de PPM, día de
  vencimiento, decimales de UTM y proporción de IVA de uso común.
- "Ya lo declaré en sii.cl": guarda total, remanente y folio; bloquea el borrador (se puede reabrir con
  motivo) y propone ese remanente el mes siguiente.
- Cálculo en Rust (`nucleo-domain::f29`) con espejo en la interfaz y casos golden (`golden/f29.json`);
  migración `0018_impuestos_f29.sql`.
- Especificaciones para los próximos hitos: `docs/F29.md`, `docs/REMUNERACIONES.md`, `docs/F22.md` y los
  casos prácticos del SII en `golden/f22_casos_sii.json`.

### COMEX (respuestas del agente de aduana)
- Flete según el AWB o BL en la carpeta (facturas CPT/CFR): el valor aduanero usa ese flete y la
  diferencia pasa a la mercadería; el seguro teórico se calcula sobre esa mercadería. Con la DIN real
  la estimación queda a $2 del valor aduanero y a $1 del IVA. Migración `0019_comex_flete_documento.sql`.
- Avisos de despacho simplificado sin agente (carga general) y textos de exportación (DUS, factura de
  exportación exenta, recuperación del IVA exportador, reintegro).

### Corregido
- El escritorio mostraba COMEX como "próximamente" aunque el módulo estaba listo.

## [Sin publicar] — COMEX con un caso real y compras por courier o plataforma

### Agregado
- Seguro teórico: si no se contrató seguro, la carpeta y la calculadora aceptan el % que declara el
  agente; suma al valor aduanero (y por lo tanto al IVA y a los derechos) pero **no** al costo en
  bodega, porque no se paga. Migración `0017_comex_seguro_teorico.sql`.
- Calculadora de importación con tres modalidades: con agente de aduana (DIN), courier (trámite
  simplificado, cargo del courier) y plataforma (IVA cobrado al pagar sobre producto + envío, sin
  arancel, por defecto no recuperable con boleta). Avisa cuando la compra supera el límite de su
  modalidad (los límites vienen del paquete normativo; en la demostración, valores ilustrativos).
- Precios en USD o en pesos en la calculadora de importación; en modalidad plataforma se puede
  escribir el IVA que muestra el resumen de compra (cupones y descuentos de impuestos) y otros cargos
  (p. ej. garantía de envío).
- Calculadora de exportación: según el Incoterm de venta propone agregar flete, seguro, entrega y
  derechos en destino a los costos.
- Casos golden reales: la importación DIN 2850015246 (estimación con seguro teórico y montos reales
  de la DIN, del agente y de DHL) y una compra por Mercado Libre Internacional ($37.079, igual al
  checkout observado).

### Cambiado
- La vista de la carpeta muestra el seguro teórico en el valor aduanero y lo descuenta del costo.

### Corregido
- Pruebas que comparaban "hoy" en UTC con la fecha local de la aplicación fallaban entre las 21:00 y
  las 24:00 en Chile; ahora usan la misma fecha local.

## [Sin publicar] — Fase 9 (NÚCLEO COMEX) · en validación

### Agregado
- Carpetas de importación: proveedor, Incoterm, transporte, moneda y tipo de cambio, productos con
  precio en moneda extranjera, peso, arancel y partida; parten como cotización.
- 12 etapas (cotización → ordenada → … → recibida → cerrada) con historial, fechas automáticas y
  ETA con historial de cambios y motivo ("cambió 2 veces, +9 días").
- Costos estimados y reales (flete, seguro, derechos, IVA de importación, agente, puerto,
  almacenaje, transporte local, banco, otros), cada uno en su moneda y con su criterio de reparto;
  los reales pueden quedar por pagar o pagados en Dinero, y se anulan con motivo.
- Costo puesto en bodega por producto, calculado en Rust (`nucleo-domain::comex`) y con el mismo
  algoritmo en la interfaz; los montos reales de la declaración reemplazan al cálculo por tasa.
- Recepción parcial o total a la bodega principal al costo puesto en bodega (costo promedio y
  kárdex "Importación"); cierre con comparación "estimaste $X, costó $Y".
- Lo que viene en una importación cuenta como "por llegar" y su ETA como próxima llegada en el
  análisis de stock.
- Calculadora de importación con escenarios (misma fórmula) y botón "Crear importación"; calculadora
  de exportación (utilidad, margen y punto de equilibrio); guía de Incoterms® 2020 (resumen propio).
- Casos golden compartidos Rust/interfaz en `golden/comex.json`, pendientes de firma (D-07).

## [Sin publicar] — Fase 8 (Finanzas) · Hito C

### Agregado
- Módulo Dinero con resumen: dinero disponible, lo que te deben y lo que debes (con atraso por tramos:
  al día, 1–30, 31–60, 61–90 y más de 90 días) y cuánto tendrías en 30 días.
- Proyección de caja a 13 semanas con lo que ya se sabe (cobros y pagos por vencer y recurrentes),
  gráfico con tabla equivalente y aviso de la primera semana en negativo.
- Cuentas de dinero (caja, banco, billetera): saldo inicial, saldo calculado, movimientos con enlace al
  documento, edición, archivo (solo con saldo cero) y traspasos entre cuentas. Solo se guarda una
  referencia corta de la cuenta, nunca el número completo.
- Gastos: registro rápido pagado o por pagar, IVA incluido separado de forma informativa, proveedor
  opcional, categorías propias, pagos parciales, anulación con motivo y documentos adjuntos.
- Ingresos y egresos recurrentes que alimentan el calendario y la proyección hasta que se registra el
  gasto del período.
- Calendario de cobros y pagos a 30, 60 y 90 días, con lo atrasado primero.
- Elección de la cuenta en cobros de ventas, pagos de compras y gastos (por defecto: efectivo → caja,
  otros medios → banco).
- Inicio con cifras reales de caja, deudas, gastos del mes, IVA estimado y próximos vencimientos.

## [Sin publicar] — Fase 7 (Inventario) · Hito B

### Agregado
- Existencias con análisis por producto: stock, por llegar, unidades vendidas por día (solo días con
  stock, últimos 90 días), días de cobertura, próxima llegada, estado (sin stock, riesgo de quiebre, bajo
  el mínimo, exceso, sin movimiento) y sugerencia de compra con su cálculo explicado.
- Kárdex por producto y bodega con saldo, costo y enlace al documento de origen.
- Ajustes y conteos de inventario con motivo obligatorio (AJU) y transferencias entre bodegas (TRA).
- Bodegas: crear, renombrar, elegir la principal y archivar (sin stock).
- Parámetros de reposición por producto: mínimo, plazo del proveedor, días de seguridad, cobertura
  objetivo y umbral de exceso.
- Regla "Permitir vender aunque no haya stock" (si se desactiva, la venta se rechaza con el detalle).

## [Sin publicar] — Fase 6 (Compras)

### Agregado
- Proveedores: ficha con RUT, contacto y plazo de pago habitual; compras, deuda y documentos adjuntos.
- Órdenes de compra: borrador, emisión, impresión ("ORDEN DE COMPRA") y anulación con motivo.
- Recepción de mercadería parcial o total: suma stock y recalcula el costo promedio ponderado.
- Documentos de compra del proveedor (factura, boleta…): asociados a una orden o directos con ingreso a
  bodega, vencimiento según el plazo del proveedor, "Ya lo pagué", abonos y pago final.
- "Dinero que debes" con vencimientos; anulación de documentos (devuelve el stock si ingresó directo).
- Historial de precios de compra por producto y proveedor; el editor sugiere el último precio pagado.
- Accesos en Ctrl+K: nueva orden de compra, registrar factura de proveedor, nuevo proveedor.

## [Sin publicar] — Fase 5 (Ventas)

### Agregado
- Ciclo de venta completo en el escritorio: cotización → "Convertir en venta" (sin volver a digitar) →
  efectuada → abonos y pagos → "Marcar como documentada", con cierre automático cuando está pagada y
  documentada.
- Factura interna (FV) y venta (VEN) con la leyenda "DOCUMENTO INTERNO — NO TRIBUTARIO".
- Al efectuar: descuenta stock al costo promedio, fija costo y margen de cada línea, crea la cuenta por
  cobrar y, si es al contado, registra el pago en la caja.
- Ventas a crédito con fecha de pago, abonos parciales, vistas "Por cobrar", "Pendientes de
  documentación", "Borradores" y "Anuladas".
- Anulación con motivo (también de ventas cerradas): devuelve el stock y anula los cobros; nada se borra.
- Productos y servicios: crear (con stock inicial), editar ficha y precio, unidades de medida.
- Clientes: editar datos y ficha con compras, deuda, última compra y frecuencia.
- Tasa de IVA anotada por el usuario (informativa) mientras no exista un paquete normativo firmado.
- Inicio del escritorio con accesos rápidos, dinero por cobrar y ventas pendientes de documentar.
- Pruebas del contrato IPC de punta a punta con el runtime simulado de Tauri.

### Corregido
- Al entrar a un campo de monto con valor, el texto queda seleccionado y lo digitado lo reemplaza.

## [Sin publicar] — Fase 4 (Core)

### Agregado
- Usuarios con contraseña (Argon2id), 8 roles predefinidos (Administrador, Dueño, Contador, Ventas,
  Bodega, Caja, Compras, Recursos humanos) y 37 permisos editables por rol. Cada acción se valida en
  Rust, no solo en la pantalla.
- Modo de un solo usuario: mientras nadie tenga contraseña, NÚCLEO abre directo con el dueño. Al
  asignar contraseñas aparece la pantalla de inicio de sesión, con bloqueo de 5 minutos tras 5 intentos
  fallidos y bloqueo automático por inactividad (configurable).
- Configuración del negocio (nombre, RUT, giro, dirección, recordatorio de documentación tributaria).
- Numeración interna editable por tipo de documento (prefijo, ancho y próximo número; nunca hacia atrás).
- Monedas (CLP, USD, EUR, CNY) y tipos de cambio anotados a mano, con historial por fecha.
- Documentos adjuntos cifrados por archivo (AES-256-GCM) dentro de la carpeta del negocio, con
  descripción, vínculo a cliente/proveedor/documento, vista previa de imágenes, exportación y archivado
  con motivo. Se incluyen en los respaldos.
- Búsqueda global (clientes, proveedores, productos, números de documento y adjuntos) filtrada por los
  permisos del usuario.
- Visor del registro de auditoría con filtro y verificación de la cadena.

### Seguridad
- Los adjuntos usan subclaves derivadas y nombres en disco con huella con clave (no revelan el contenido).
- No se puede dejar el negocio sin un dueño activo capaz de iniciar sesión.

## [Sin publicar] — Fase 3 (Diseño UX)

### Agregado
- Sistema de diseño: tokens claro/oscuro con colores de marca, densidad cómoda/compacta, componentes
  accesibles (botones, campos, montos, tablas con teclado y virtualización, paneles laterales, diálogos,
  avisos, gráfico de ventas con vista de tabla). Documentado en `docs/UX.md`.
- Nueva estructura de pantalla: menú lateral según el perfil (Emprendedor, Negocio, Empresa) con
  "Más módulos", barra superior con búsqueda, "Nueva venta", vista Simple/Contador, tema y alertas.
- Paleta de comandos `Ctrl+K` que busca clientes, productos, ventas, cotizaciones y órdenes de compra y
  ejecuta acciones. Atajos `Alt+N`, `Ctrl+Enter`, `Ctrl+B`.
- Prototipos navegables: dashboard del dueño, cotización → venta → efectuada → pagos → documentada,
  factura interna, impresión con leyenda "DOCUMENTO INTERNO — NO TRIBUTARIO", clientes con ficha,
  productos con margen, órdenes de compra con recepción y calculadora de importación con escenarios.
- Demostración en el navegador con una ferretería ficticia (`www.nucleoerp.cl/demo/`) y botón
  "Explorar con datos de ejemplo" en el escritorio.
- Guion de prueba de usabilidad para 3-5 personas (`docs/UX.md` §8).

## [Sin publicar] — Fase 2 (Modelo de datos) y sitio web

### Agregado
- Modelo de datos completo del MVP en 10 migraciones: 91 tablas, 30 triggers, 62 índices, vista
  `v_stock_position` y búsqueda FTS5 de clientes, proveedores y productos.
- La base hace cumplir reglas críticas: stock como libro de solo inserción, ventas efectuadas
  inmutables, flujo de estados, pagos que actualizan saldos, asientos que deben cuadrar, períodos
  cerrados, historial de etapas y ETA de importaciones.
- 23 tipos de documento NÚCLEO con prefijos (COT, VEN, FV, PRO…), título impreso y leyenda
  "DOCUMENTO INTERNO — NO TRIBUTARIO".
- Paquetes normativos firmados con Ed25519, verificación, diff legible y herramienta `rules`.
- Herramientas `seed` (100k clientes, 100k productos, 1M movimientos) y `bench` (metas del MVP).
- Tabla `fact_sales_day` e índice cubriente: el dashboard bajó de ~14,6 s a ~0,3 s con 1M de movimientos.
- Sitio web `www.nucleoerp.cl` (`apps/web`) sin rastreadores, con descarga directa y SHA-256, y
  publicación automática (`web.yml`, `release.yml`).
- Identidad de marca: logo a color en los íconos de la app y del instalador, en la pantalla de inicio,
  en la barra lateral y en el sitio (encabezado, portada, favicon e imagen para redes sociales).
- `release.yml` se puede ejecutar a mano desde GitHub Actions indicando la versión.

### Corregido
- CI: el frontend se compila antes de `cargo`, porque Tauri necesita `dist/` para compilar.

### Cambiado
- La tabla mínima de clientes de la Fase 1 se reemplazó por el modelo completo (permitido antes de la
  primera beta). Bases creadas con la versión 0.1.0 deben recrearse.

## [0.1.0] — 2026-10-05 · Fase 1 (Arquitectura)

### Agregado
- Monorepo con Cargo workspace: `nucleo-domain`, `nucleo-rules`, `nucleo-db`, `nucleo-io`, `nucleo-app`
  y la app de escritorio `apps/desktop` (Tauri 2 + React 19 + TypeScript + Tailwind 4).
- Dominio: dinero exacto (`Money`), RUT con módulo 11, numeración NÚCLEO (`COT-000001`), totales de
  documento con tasa y redondeo parametrizados, costo promedio ponderado, stock real y futuro,
  velocidad, cobertura, riesgo de quiebre, punto de reorden, riesgo de pérdida de clientes y estados
  de venta en tres ejes. Casos golden de `02_INTELIGENCIA_COMERCIAL.md`.
- Normativa versionada: vigencias, fuente obligatoria, rechazo de superposiciones, error explícito
  si falta un valor.
- Base cifrada con SQLCipher, migraciones transaccionales, auditoría encadenada con triggers de solo
  inserción, búsqueda FTS5 sin tildes, paginación por cursor, copia en caliente.
- Respaldo `.erpbackup` v1: AES-256-GCM + Argon2id, manifiesto con SHA-256, verificación inmediata,
  restauración como negocio nuevo con validación de integridad y conteos.
- Claves por negocio en el Windows Credential Manager y clave de recuperación imprimible.
- Pantallas: crear negocio (perfiles Emprendedor/Negocio/Empresa), clave de recuperación, inicio,
  clientes, respaldos, seguridad y auditoría.
- CI en GitHub Actions para Windows y Linux, verificación de valores normativos en el código.
- Licencia AGPL-3.0-or-later.
