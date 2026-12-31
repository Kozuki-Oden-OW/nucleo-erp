# Receta: cobranza y cuadrar el banco

Para el agente de NÚCLEO. Todo se hace con las herramientas de NÚCLEO; el dinero no se mueve nunca
(el banco es de solo lectura) y cada registro de dinero en NÚCLEO lo confirma la persona.

## Cobranza

1. `ronda_cobranza`: quién debe, cuánto, desde cuándo y el estado de cada cliente.
   - «listo»: le saldría el recordatorio. «reciente»: ya se le escribió hace poco. «sin_correo»: falta
     el correo en su ficha (pedírselo al dueño). «excluido»: el dueño pidió no escribirle; no insistir.
2. Mostrar al dueño la lista (cliente, total, días de atraso) y preguntar si se envía.
3. Con su «sí»: `enviar_cobranza` (todos los listos) o `enviar_cobranza {clientes: [...]}` (solo esos;
   sirve para insistir a uno «reciente»). Requiere «Acceso completo» y el permiso de correo.
4. El correo lleva todos los documentos del cliente, los datos de transferencia y el enlace de pago.
   No redactar otro texto ni prometer plazos: si el dueño quiere un mensaje distinto, usar
   `enviar_correo` con el texto que él apruebe.
5. La ronda programada (días, hora, «avisar» o «enviar sola») la configura el dueño en Dinero →
   Cobranza. Claude no la programa ni cambia a quién se excluye.

## Cuadrar las ventas con el banco

1. El dueño abre el portal del banco con su usuario de consulta. Leer los últimos movimientos y, en el
   detalle de cada transferencia recibida, **quién transfirió (RUT y nombre) y su comentario**.
2. `registrar_movimientos_banco` con cada movimiento tal cual: fecha, glosa completa, número de
   operación, monto (positivo abono, negativo cargo), saldo, y `rut`, `nombre`, `comentario` cuando
   aparezcan. Repetir la lectura no duplica: completa lo que faltaba.
3. `cuadre_banco`: de dónde sale la diferencia entre el banco y NÚCLEO (sin registrar, registrado que no
   llegó, saldo inicial), qué movimientos tienen una sugerencia segura y cuáles nadie ha identificado.
   Los seguros se muestran juntos y, con el «sí» del dueño, `conciliar_lote` los resuelve de una vez
   (con `solo: "registrados"` calza lo que ya estaba registrado, sin dinero nuevo).
   Para el resto, `conciliacion_banco`: para cada pendiente, NÚCLEO propone qué es. Las sugerencias «por regla»
   vienen de lo ya conciliado antes (aprendidas) o de reglas del dueño.
4. Mostrar al dueño «este abono de $X del día D, de N, es el pago de la venta V de C» y, con su «sí»,
   `conciliar_movimiento_banco` (la primera sugerencia trae la llamada completa: se confirma y se copia). Un abono menor que la deuda es un
   abono parcial: decirlo antes de registrarlo.
   **Un abono que paga varias ventas** (el cliente transfirió tres facturas juntas): acción
   `cobrar_varias` con `ventas: [{venta, monto}, …]`. Los montos tienen que sumar exactamente el
   abono; NÚCLEO divide el movimiento en partes («parte 1 de 3») y registra un cobro por venta. Si
   algo no calza (no suma, una venta no tiene ese saldo), no toca nada y dice qué falló. La última
   venta puede quedar con un abono parcial: decirlo antes.
5. Lo que no se reconoce se pregunta, no se adivina. Cuando el dueño explica un movimiento que se
   repite («eso siempre es de tal cliente», «eso es combustible»), dejarlo en `guardar_regla_banco`.
   **Un cliente o proveedor no es un traspaso** (D-BANCO-08). Si el RUT o el nombre de la
   contraparte es de una ficha, NÚCLEO lo dice («el RUT es de tu cliente…», con lo que debe y sus
   borradores) y no propone traspaso. Si de verdad lo es, la persona lo confirma (`es_traspaso:
   true`). En `reglas_banco`, una regla anterior que choca con una ficha aparece marcada y no se usa:
   cambiarla o borrarla.
   **Un abono que difiere en unos pesos** es redondeo. Si el cobro ya está anotado, se vincula
   (`vincular`) y la diferencia queda como corrección de la cuenta. Si la venta todavía no tiene su
   factura, se corrige con `total_acordado` y luego se concilia.
6. Cerrar con: saldo según el banco contra saldo según NÚCLEO, y lo que quedó pendiente. El saldo
   del banco es el del último movimiento del día más reciente; NÚCLEO lo deduce de la cadena de
   saldos, así que da igual si los movimientos se cargaron del más nuevo al más antiguo o al revés,
   siempre que cada uno lleve su `saldo`.

## Lo que no es gasto: F29, cuotas y lo que paga el dueño (D-BANCO-05)

No todo cargo del banco es un gasto. Elegir bien la categoría cambia la utilidad del mes.

| En la cartola | Cómo se concilia | ¿Baja la utilidad? |
|---|---|---|
| Pago a la Tesorería o al SII (F29: IVA, PPM, retenciones) | `gasto` con categoría «Pago de impuestos (F29)» | No |
| Cuota de un crédito | `gasto` «Cuota de crédito: capital» por el capital; los intereses, aparte, en «Intereses de créditos» | Solo los intereses |
| Contribuciones de bienes raíces | `gasto` «Impuestos y contribuciones» | Sí |
| Transferencia al dueño (o a otra persona) para que pague cosas de la empresa desde su cuenta | `traspaso` a la cuenta **por rendir** de esa persona (Dinero → Cuentas, marcada «Por rendir») | No, hasta que se rinde |
| Retiro del dueño para él (no para la empresa) | Preguntar al dueño; por ahora `ignorar` con la nota «retiro del dueño» | No |

**Rendir una cuenta por rendir.** Su saldo es lo que falta anotar. Por cada pago que el dueño hizo
con esa plata, preguntarle qué fue y cuánto (nunca inventar montos), y registrarlo con
`registrar_gasto` con `pagado_con` y `pagado_desde` = esa cuenta, en su categoría: el IVA pagado en
«Pago de impuestos (F29)», la cuota separando capital e intereses (el detalle de la cuota lo da el
banco del crédito), y lo demás en su gasto. Cuando el saldo llega a cero, quedó rendida. Si el dueño
dice que parte fue para él, eso es un retiro: dejarlo anotado y avisarle.

Data Logger (24-12-2026): las transferencias de BCI a Nicolás Mariangel son gastos del negocio
pagados desde su cuenta (cuotas, IVA, etc.), no retiros. Van como traspaso a «Pagos de Nicolás por
la empresa» (por rendir). Desde que llegue la tarjeta de débito de la empresa, los pagos saldrán
directo del BCI con el nombre del comercio.

## Mercado Pago, Webpay y Mercado Libre: el dinero que no llega directo al banco (D-BANCO-06)

Por dónde entra el dinero de cada venta:

| Cómo pagó el cliente | Dónde queda el cobro en NÚCLEO | Cómo llega al banco | Cómo se concilia en el banco |
|---|---|---|---|
| Transferencia o depósito | Banco | Directo | `cobrar` la venta |
| Tienda con Mercado Pago, o venta de Mercado Libre | Cuenta «Mercado Pago» (se crea sola) | Cuando se retira de Mercado Pago: el banco lo muestra como transferencia de la propia empresa (su razón social, a veces recortada) | `traspaso` desde Mercado Pago (NÚCLEO lo propone) |
| Tienda con Webpay, o link de pago Webpay | Cuenta «Transbank (Webpay)» (se crea sola) | Transbank abona en lotes, descontada su comisión; en cuotas «comercio», una parte por mes | `traspaso` desde Transbank (NÚCLEO lo propone) |

- **El abono de Transbank y su comisión:** `conciliacion_banco` dice qué cobros por Webpay cubre y
  cuánto se descontó. Con el «sí» del dueño, `conciliar_movimiento_banco` con el `traspaso` y la
  `comision` que propone: la comisión queda como gasto y la cuenta Transbank cuadra.
- **Verificar que un pedido está pagado:** Mercado Libre → Central de vendedores → la venta → «Cobro
  aprobado» y el total neto. La tienda → el pedido en WooCommerce «procesando» o «completado» (NÚCLEO
  solo importa los pagados). No se busca en el banco.
- **La comisión y el envío de Mercado Libre** quedan solos como gasto al registrar la venta. Los de
  Mercado Pago (tienda) y Webpay se ven al **ajustar el saldo** de su cuenta: Dinero → Cuentas → la
  cuenta → «Ajustar saldo» con el saldo que muestra el portal y «Comisión» (con Claude:
  `ajustar_saldo` tipo `comision`). Nunca se inventa el saldo: lo dice el portal o el dueño.
- **Cobros ya anotados en el banco o la caja** (antes de esta versión): Dinero → Cuentas → «Revisar y
  pasar» (Claude: `cobros_a_su_canal`, primero sin `aplicar`, se muestra la lista al dueño y con su
  «sí» `aplicar: true`). Solo toma ventas enlazadas a un pedido de la tienda o de Mercado Libre, desde
  el saldo inicial del banco. Un pago por Webpay de una venta hecha a mano (link de pago) se pasa uno
  por uno con «Mover» en la venta (Claude: `mover_cobro`).
- **Un cobro que se anotó y no llegó:** «Anular» en «Pagos recibidos» de la venta (Claude:
  `anular_cobro` con el motivo y el «sí» del dueño). La venta sigue y vuelve a «Te deben».
- **Una caja con cobros que no existen** (cobros anotados ahí que se depositaron en el banco antes
  de su saldo inicial): «Ajustar saldo» → «Corrección», con el motivo. No es gasto.

## BCI Pyme: cómo se lee (aprendido el 26-11-2026)

- Entrada: `https://www.bci.cl/corporativo/banco-en-linea/pyme`. El dueño inicia sesión (clave y código
  son suyos); el agente solo lee.
- Inicio → «Mis Movimientos». Abajo, «Filas por página» → 100, para ver todo el rango de una vez.
- El contenido vive en un marco de otro origen: no se puede leer como texto ni con JavaScript. Se lee
  por capturas, bajando de a una pantalla, y se comprueba la cadena de saldos (saldo anterior ± monto
  = saldo de la fila) antes de registrar: si no calza, falta una fila.
- No tocar «Transferir», «Descargar» ni «Imprimir». La sesión avisa antes de caducar.
- La cuenta en NÚCLEO parte con el saldo del banco al cierre del día anterior al primer movimiento
  registrado (saldo inicial + fecha): así «según NÚCLEO» y «según el banco» difieren solo en lo
  pendiente de conciliar.
- Un abono mayor que la factura con devolución posterior (cliente que pagó de más): se cobra la factura
  por su total y los dos movimientos del banco se dejan «ignorados» con una nota que explique el neto.
- Un pago anterior a la fecha de inicio de la cuenta bancaria en NÚCLEO no se registra en esa cuenta
  (descuadraría el banco).

## Cobros recurrentes, informe y meta

- `cobros_recurrentes`: qué se cobra solo, a quién y cuándo toca. Si uno dice «TOCA GENERARLO»,
  NÚCLEO lo hace en su próxima vuelta mientras esté abierto; el dueño también puede pulsar «Generar
  ahora». La boleta o factura de esa venta la emite el dueño (confirmación por documento).
- `informe_negocio`: cómo va el día, el mes y la meta («faltan $X: $Y por día hábil»). Es el mismo
  texto del informe que le llega por correo.

## Series y certificados

- Al recibir equipos: `registrar_series {producto, series[]}`. Con el certificado a la vista:
  `certificado {numero, laboratorio, fecha, proxima_calibracion, archivo}` (una llamada por serie si los
  certificados son distintos).
- Al vender: `registrar_series {producto, series[], venta}` deja las series en esa venta.
- «¿A quién le vendimos la serie X?» → `buscar_series {buscar}`. «¿Qué calibraciones vencen?» →
  `buscar_series {vencen_en_dias: 30}`: es la lista para ofrecer recalibración.
