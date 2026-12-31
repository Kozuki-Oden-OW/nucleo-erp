# Receta: agentes, misiones y aprobaciones

Cómo se usa NÚCLEO Agéntico día a día: qué hace cada cosa de la pantalla **Agentes**, cómo se
enciende un especialista, qué significa cada estado y qué hacer cuando algo queda esperando.

Vale para cualquier negocio que use NÚCLEO. Lo específico de Data Logger está en
`operador-diario-datalogger.md`.

## La idea en cuatro líneas

1. **Un especialista** es un agente con un trabajo acotado (cobrar lo vencido, seguir cotizaciones,
   reponer stock). No improvisa: sigue un flujo fijo de pasos.
2. **Una misión** es una vuelta completa de ese trabajo: revisar → preparar → **pedir tu aprobación**
   → hacer → comprobar. Queda guardada paso a paso.
3. **El Director** revisa el negocio cada cinco minutos (sin gastar IA: lee lo que NÚCLEO ya
   calcula) y, si un especialista está encendido, le entrega el trabajo que encontró.
4. **Tú decides** en «Por aprobar». Mientras no apruebes, nada sale del negocio.

Además de las misiones, los especialistas pueden trabajar **a sus horas** con el modelo del asistente (leer y
contestar correos y WhatsApp, cuadrar el banco, revisar inventario…): ver `turnos-de-los-especialistas.md`.

## Pantalla Agentes

| Pestaña | Para qué |
|---|---|
| Centro de control | Lo que espera tu aprobación, envíos por resolver, lo que NÚCLEO encontró hoy y las misiones |
| Especialistas | Encender o apagar cada uno, cuánta libertad tiene y su tope de gasto de IA |
| Objetivos | Metas del negocio medidas con números de NÚCLEO |
| Memoria | Lo que los agentes saben de cómo trabaja tu negocio |
| Permisos y horario | Cuándo NÚCLEO te pregunta y en qué horario envían los agentes |

Arriba a la derecha: **Revisar ahora** (una vuelta del Director al tiro) y **Pausar todo**.

## Empezar: la primera semana

1. **Permisos y horario.** Deja «Prudente» (pregunta todo) y el horario 08:30 a 18:00. Guarda.
2. **Especialistas → Cobranza → «Propone».** Enciéndelo en sombra. Durante unos días solo anota lo
   que haría («habría enviado 3 recordatorios por $480.000») sin enviar nada.
3. Cuando lo que propone te parezca bien, pásalo a **«Con tu aprobación»**. Desde ahí cada ronda
   llega a «Por aprobar» con el detalle: a quién, cuánto y con qué texto.
4. Después de varias aprobaciones seguidas sin rechazar nada, NÚCLEO te sugiere pasarlo a **«Solo»**.
   Eso además requiere que en «Permisos y horario» no esté marcado «Preguntar antes de enviar la
   cobranza» (perfil «Equilibrado»).
5. Repite con **Seguimiento comercial** y **Reposición**.

## Empezar una misión a mano

Centro de control → «Empezar una misión» → elige la plantilla → **Empezar**. También se la puedes
pedir al asistente o a Claude («empieza una misión de cobranza»).

| Plantilla | Qué hace | Qué te pide aprobar |
|---|---|---|
| Cobrar lo vencido | Un recordatorio por cliente con deuda vencida, con la plantilla de cobranza. No le escribe dos veces el mismo día ni antes del plazo de espera | La lista de clientes y montos |
| Seguir cotizaciones | Un correo a quien recibió una cotización hace 3 días o más y no respondió. Como máximo cada 7 días por cotización | La lista de cotizaciones y el texto |
| Reponer lo que se agota | Calcula qué productos tienen menos de 30 días de venta en stock (contando lo que ya viene en camino), revisa la caja y arma órdenes de compra **en borrador**, una por proveedor | Las órdenes, con cantidades y costo estimado |

| Revisar los pedidos que esperan | Junta las órdenes de compra que llegaron por correo y no tienen venta, los pedidos de la tienda o de Mercado Libre que quedaron en borrador y las ventas de la Mesa de pedidos detenidas hace más de 2 días. Entrega la siguiente acción de cada uno | Nada: no crea ventas, no factura ni envía |

Si no hay nada que hacer, la misión termina diciéndolo y no molesta.

## Especialista de Pedidos: que ninguna OC se quede esperando

Con **Pedidos** encendido, el Director lee cada hora las casillas del negocio (solo lectura: no
marca ni mueve nada) y anota cada orden de compra de un tercero que llegó por correo —por el asunto
o por el nombre del adjunto— y que **todavía no tiene una venta** con esa OC en sus Referencias.

- Aparece en «Lo que NÚCLEO encontró hoy» como «OC 228 de I. Municipalidad de Valle Verde, recibida
  el 07-12: no hay una venta con esa OC», y en el Resumen del día.
- Se cierra sola cuando creas la venta **con la OC anotada en Referencias** (tipo «Orden de
  compra», folio 228). Por eso conviene anotarla siempre.
- Una OC se anota una sola vez aunque lleguen varios correos sobre ella. No vence con el día:
  sigue a la vista hasta que tenga su venta o la descartes.
- No se anotan las copias propias, los envíos automáticos ni los correos de un proveedor (esos
  son de nuestras compras). Las de Mercado Público salen marcadas «Mercado Público».
- También se anota cuando cualquiera lee la bandeja desde NÚCLEO (Claude o el asistente), aunque
  el especialista esté apagado.

Pedidos no crea la venta: leer una OC escaneada necesita IA. La venta la armas tú, Claude o el
asistente, y la factura sigue siendo tu decisión.

## Estados de una misión

| Estado | Qué significa | Qué haces |
|---|---|---|
| En curso | Está trabajando o espera el horario de envío | Nada; «Continuar» si quieres empujarla |
| Espera tu aprobación | Preparó todo y te lo dejó en «Por aprobar» | Aprobar o rechazar |
| En pausa | La pausaste tú, o hay un envío por resolver | Resolver el envío y «Reanudar» |
| Terminada | Hizo lo suyo y comprobó que cuadra | Leer el resumen |
| Falló | No pudo hacer nada (por ejemplo, el correo no está conectado) | Leer el motivo, arreglar y empezar otra |
| Cancelada | La cancelaste o rechazaste su solicitud | — |

## Aprobar o rechazar

En «Por aprobar» cada solicitud muestra **lo que arma NÚCLEO desde los datos**, no lo que dice el
agente. Aprobar vale para eso mismo: si entre que pidió y aprobaste cambió un monto o un
destinatario, la misión vuelve a pedirte permiso con los datos nuevos.

Una solicitud que nadie responde vence a los 7 días y la misión se cancela.

Cuando el que envía es Claude o el asistente (no una misión), el permiso llega como **un aviso de
Windows** con el destinatario, el asunto y el texto. «No aprobar» no envía nada.

## «Envíos por resolver»

Si NÚCLEO se cierra o se corta la conexión justo cuando salía un correo, no se sabe si salió. NÚCLEO
**no lo reenvía**: lo deja aquí y pone la misión en pausa.

1. Abre la bandeja de enviados de tu correo y busca ese correo.
2. Si está: **Sí salió**. Si no está: **No salió** (la misión lo reintenta).

## Horario de envío

Fuera del horario, un correo que pide un agente **queda programado** para la próxima apertura (se ve
en Mesa de pedidos → Programados) y un WhatsApp o una cobranza esperan. Una misión ya aprobada sale
sola cuando abre. Lo que envías tú a mano no tiene horario.

Una respuesta a un correo o un envío desde otra casilla no se pueden programar todavía: fuera de
horario, el agente te avisa que quedó pendiente.

## Objetivos

Objetivos → «Nuevo objetivo». Eliges qué se mide (plata vencida por cobrar, cotizaciones sin
respuesta, productos por agotarse, ventas del mes), la meta y una fecha. El punto de partida es el
valor de hoy. Las misiones que ayudan a ese número quedan enlazadas al objetivo, y cuando se alcanza
la meta NÚCLEO lo marca como logrado.

## Memoria

Anota aquí cómo trabaja tu negocio, una idea por recuerdo: «los pedidos con verificación de puntos
no se despachan hasta verificar». Cada recuerdo dice de dónde salió y hasta cuándo vale.

- Lo que anotas **tú** rige al tiro.
- Lo que propone **un agente** queda como «Propuesta» y no rige hasta que lo aceptes.
- «Corregir» retira lo anterior y deja lo nuevo, enlazado.
- «Vale hasta» sirve para lo temporal («Bluexpress con retraso por el paro»): pasada la fecha deja
  de llegar a los agentes.

La memoria no guarda claves ni números de cuenta o tarjeta.

## Pausar todo

**Pausar todo** detiene a Claude, al asistente y a todas las misiones. Lo aprobado queda esperando.
Pausar lo puede hacer cualquiera con permiso de configuración; **reanudar** solo lo hace una persona
(el agente no puede quitarse la pausa).

## Gasto de IA

Los tres flujos de hoy no llaman a ningún modelo: usan plantillas y cálculos de NÚCLEO, así que
cuestan cero. El tope del mes (Configuración → Asistente) y el tope por especialista rigen para lo
que sí usa IA. Antes de cada llamada NÚCLEO **reserva** su costo máximo: con varias tareas a la vez,
lo gastado más lo reservado nunca pasa el tope.

Lo que haces con Claude (la extensión) corre por tu plan de Claude y no se mide en NÚCLEO.

## Si algo no funciona

| Qué ves | Qué es |
|---|---|
| «los agentes están en pausa» | Alguien pulsó «Pausar todo». Agentes → Reanudar |
| «hace falta la aprobación de la persona en el aviso de NÚCLEO» | El agente intentó enviar sin tu sí. Mira si hay un aviso de Windows detrás de la ventana |
| «fuera del horario en que los agentes envían» | Es de noche o fin de semana según tu horario. Sale a la apertura |
| «ya hay una misión igual en curso» | Termina o cancela la anterior |
| Una misión «en curso» que no avanza | Mira su nota: suele esperar el horario. «Continuar» la empuja |
| «todavía no tiene su evaluación aprobada» | Ese especialista aún no puede trabajar solo |
