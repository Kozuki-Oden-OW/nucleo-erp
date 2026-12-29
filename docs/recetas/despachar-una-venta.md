# Receta: despachar una venta (del pedido al envío listo para pagar)

> Escrita el 14-12-2026 (D-ENVIO-01). La idea: que lo que el courier exige se sepa al confirmar la
> venta, que el envío se arme en una llamada y que la persona solo decida lo suyo (términos y pago).

## Una vez: las reglas de despacho (las define la persona)

**Configuración → Integraciones → «Reglas de despacho»:**

- **Contenido que se declara** (por ejemplo «Datalogger»). Vacío: los productos de la venta.
- **Talla según las unidades**: «hasta 16 → S», «hasta 60 → M». Con esto la talla no se pregunta.
- **Datos sin los que no se despacha**: quién recibe, teléfono, comuna, calle, número… lo que tu
  courier exige.
- **Courier** y **flujo del courier**: el flujo guardado con que se crea el envío en su sitio
  (ver `flujos-web-y-respuestas.md`).

## Cada venta

1. **Al confirmar la venta**, NÚCLEO revisa esos datos. Si falta alguno, `confirmar_venta` lo dice y
   el pedido queda detenido en la **Mesa de pedidos**, en «enviar», con lo que falta («Falta comuna,
   teléfono»).
2. **Si falta un dato, se le pide al cliente, no a la persona:** `pedir_datos_envio {venta}` le
   escribe por WhatsApp (si hay teléfono) o por correo, con la lista de lo que falta. Cuando
   responde, se completa su ficha con `actualizar_cliente`.
3. **Con todo completo:** `despachar_venta {venta}` hace en una llamada:
   - crea o actualiza el envío en NÚCLEO (destinatario, dirección, contenido, valor, talla, sin
     mercancías peligrosas);
   - recorre el flujo del courier y se detiene antes de aceptar los términos y de pagar.
4. **Lo que es de la persona:** se le muestra destinatario, dirección, talla y total. Con su «sí»,
   los dos clics (términos y pagar) van con `web_clic`; el asistente pide permiso solo en esos.
5. **Después de pagar:** guardar la etiqueta (`web_guardar` en la carpeta de envíos) y anotar el
   seguimiento y el costo con `registrar_envio`. Luego el aviso al cliente (`avisar_pedido`).
6. **Cuando la persona deja el paquete en el punto del courier:** `registrar_envio {envio, estado:
   "en_punto"}`. En Envíos queda en azul como «Punto Blue», con la fecha.

## Una venta, un envío

- `registrar_envio {venta}` actualiza el envío que la venta ya tiene (abierto o despachado); no crea
  otro. Para un segundo paquete de verdad: `otro_bulto: true`; desde ahí se indica `envio`.
- Cuenta el que salió: si iba a retirarse y se fue por courier, el retiro sobra y NÚCLEO lo anula al
  abrir.
- **Un envío duplicado o mal hecho se anula**, no se borra: Envíos → el envío → «Anular este envío» con el
  motivo (Claude: `anular_envio {envio, motivo}`). No cambia el stock ni los montos. Si ya se pagó en
  el courier, eso se gestiona allá.
- `listar_envios {venta}` dice cuál está vigente, cuál sobra y cuáles están anulados.
- **La talla sale de la regla del negocio** si no se indica talla ni medidas. Si la que se indica la
  contradice, NÚCLEO avisa antes de pagar: la persona decide.

## Los estados de un envío, en orden

| Color | Estado | Cuándo |
|---|---|---|
| Rojo | No despachado | Recién creado, sin N° de seguimiento |
| Azul | Listo para retiro | «Retiro en bodega» que el cliente todavía no pasa a buscar |
| Rojo | Con problemas | El courier no pudo entregar (`no_entregado`) |
| Azul | Envío creado | Ya tiene N° de seguimiento (etiqueta pagada). Se pone solo |
| Azul | Punto Blue | Ya se dejó en el punto del courier (`en_punto`) |
| Amarillo | En camino | El courier lo retiró y va en viaje (`en_camino`) |
| Verde | Entregado | Lo recibió el cliente (`entregado`) |
| Verde | Retirado bodega | Un retiro que el cliente ya pasó a buscar (`entregado` en un «Retiro en bodega») |

## De dónde sale cada dato

Primero lo anotado en el envío, después el receptor del documento y por último la ficha del
cliente. La talla: la anotada en el envío; si no, por peso y medidas; si no, por la regla de
unidades. Las unidades cuentan productos, no servicios (el despacho no cuenta).

## Si algo falla

- **«No se puede despachar todavía. Falta…»**: paso 2.
- **«Falta la talla… y el negocio no tiene regla»**: la persona define la regla una vez; por esa
  venta se indica `talla`.
- **«No hay un flujo del courier definido»**: el envío quedó en NÚCLEO; se crea en el sitio a mano
  y se guarda el flujo para la próxima.
- **El flujo se detiene en un paso**: el sitio cambió; se sigue a mano desde ahí y se corrige.
- **Retira en bodega**: `retira_en_bodega`; no hay nada que despachar. Usa el envío que ya estaba
  abierto, le quita la dirección y anula los que sobran. Cuando ya retiró, el envío se marca entregado (`registrar_envio {envio, estado: "entregado"}` o el botón «Retirado» del envío) y NÚCLEO lo muestra como **Retirado bodega**.
