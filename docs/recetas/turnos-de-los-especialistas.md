# Receta: los especialistas trabajan a sus horas

En **Agentes → Especialistas**. Cada uno revisa su parte del negocio a las horas que le pones, con el
modelo del asistente, y deja sus propuestas numeradas en la conversación junto a las demás.

| Especialista | Qué revisa en su turno |
|---|---|
| Correo | Las casillas: qué está sin responder, con la respuesta lista. Para que se contesten solos apenas llegan, ver `respuestas-automaticas.md` |
| WhatsApp | Los chats que esperan. En su turno los abre (quedan como leídos en el teléfono) para contestar con toda la conversación a la vista |
| Caja y banco | El cuadre: de dónde sale la diferencia, lo que se concilia y lo que nadie identificó |
| Pedidos | Tiendas y Mesa de pedidos |
| Despacho | Envíos en camino |
| Impuestos | Documentos del SII: sin enviar, rechazados, reclamados, sin XML |
| Inventario | Lo que se agota, stock negativo y órdenes de compra |
| Comercial | Oportunidades y clientes nuevos |

Cobranza no tiene turno: actúa cuando algo se vence (ver `misiones-y-agentes.md`).

## Cómo se arma el día

- **Lo más simple:** «Pasada completa a su hora», por ejemplo 08:35. Cubre todo y no hace falta más.
- **Para que nada se enfríe:** además, Correo y WhatsApp a las 12:00 y 16:00, y Caja y banco a las 17:00.
- Cuesta lo que usa el modelo en cada turno: se ve en Configuración → Asistente, y cada especialista
  puede tener su propio tope al mes.

## Qué hace falta

- NÚCLEO abierto con el negocio en el **computador central**, y el asistente conectado. Si a esa hora
  estaba cerrado, el turno se hace al abrirlo, hasta tres horas después.
- De lunes a viernes. En pausa (Agentes → «Pausar todo») nadie trabaja.
- Banco, Transbank y courier siguen pidiendo «Autorizar por hoy»: sin eso, el turno trabaja con lo que ya
  está en NÚCLEO y lo dice.
- Si escribes mientras un especialista trabaja, te atiende primero y retoma después donde iba.

## Cuánta libertad

- **Propone** y **Con tu aprobación:** todo espera tu «sí».
- **Solo:** se habilita cuando le apruebas **diez propuestas seguidas sin corregirlas**; una corrección o un
  descarte vuelve la cuenta a cero. Con eso contesta a quien ya le escribió, avisa pedidos con la plantilla
  y calza movimientos con cobros que ya estaban registrados. Antes de enviar, una segunda lectura con los
  datos frescos revisa que conteste lo que preguntaron y que cada dato exista; si duda, te lo deja.
- Nunca solo: precios especiales, reclamos, primeros contactos, dinero nuevo, documentos del SII, pagos.

## Lo que NÚCLEO revisa en cada mensaje, siempre

Antes de mostrarte una respuesta comprueba que no tenga espacios por llenar («[nombre]»), palabras internas
ni formato raro, y que cada monto, enlace, teléfono, seguimiento o número de documento haya salido de algo
que consultó. Si el modelo insiste con un dato dudoso, lo ves marcado con «Revísalo».
