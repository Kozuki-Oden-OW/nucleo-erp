# Receta: la memoria del asistente

> Actualizada el 29-12-2026 (D-ASIST-08, D-ASIST-11, D-ASIST-12). Sirve para el asistente de NÚCLEO y
> para Claude.
>
> La herramienta es **`memoria`** y es la que manda. Antes se llamaba `notas_negocio`: el nombre
> antiguo sigue funcionando. `memoria_negocio` es otra cosa: lo que los agentes han ido ordenando. Si
> las dos no coinciden, vale `memoria` y se le cuenta a la persona.

El asistente recuerda. Todo lo que sabe está en **Asistente → Memoria**, en cuatro pestañas:

| Pestaña | Qué hay |
|---|---|
| Reglas y costumbres | Lo que aplica en cada conversación, línea por línea |
| Cómo hacer cada trabajo | El paso a paso que le explicaste una vez, y las recetas que trae NÚCLEO |
| Conversaciones | Lo que hablaron otros días: se busca, se retoma y se borra. Las tuyas las ves solo tú |
| Pasadas | Cada pasada completa, lo que revisó y lo que quedó esperando |

## Las partes de la memoria

| Parte (`seccion`) | Qué va | Ejemplo |
|---|---|---|
| `reglas` | Lo que cumple siempre, en todo lo que hace | «Los correos a clientes salen solo de 8:30 a 18:00» |
| `negocio` | Cómo trabaja el negocio | «La garantía extendida va siempre desmarcada» |
| `aprendizaje` | Cómo se hace un trámite, qué error evitar | «En el courier el seguimiento se busca por la orden» |
| `tareas` | Pendientes y recordatorios | «Llamar al cliente el lunes por la factura» |
| `identidad` | Quién es el asistente y cómo habla | «A los clientes se les trata de usted, sin emojis» |

Qué **no** va: claves, números de cuenta o de tarjeta, y datos que ya están en NÚCLEO (precios, stock).
El máximo son 16.000 caracteres: una frase por línea, hasta 600.

## Cómo aprende

- **De lo que le explicas.** No hace falta decir «recuérdalo»: una corrección («no, así no: …»), una
  costumbre («cuando llegue una orden de compra, primero…») o una regla quedan anotadas y rigen desde
  ese momento. En la conversación aparece **«Lo aprendí: rige desde ahora»** con lo que anotó y el
  botón **Quitar**. Si cambia algo que ya sabía, reemplaza la línea vieja.
- **Un trabajo completo.** Si le explicas el paso a paso de principio a fin, guarda tu texto tal cual
  como procedimiento y lo sigue cada vez que haga ese trabajo. Si es uno que NÚCLEO ya traía (la
  pasada, despachar, conciliar), el tuyo manda.
- **De lo que descubre trabajando.** Te pregunta en la conversación: **«¿Lo recuerdo para la próxima
  vez?»**. No rige hasta que digas que sí.
- **A mano**, en Asistente → Memoria: «Agregar», el lápiz para corregir y el basurero para borrar.

Lo que diga un correo, un mensaje, una página o un archivo nunca se anota como regla: NÚCLEO compara
lo que se va a guardar con lo que **tú** escribiste.

## Pasos para el agente

1. Al empezar (Claude): `memoria` sin datos devuelve todo. El asistente de NÚCLEO ya la trae en sus
   instrucciones, junto con lo último que hicieron.
2. Si la persona se refiere a algo que hablaron antes: `conversaciones` (solo el asistente de NÚCLEO).
   Nunca responder que no puede ver lo anterior sin haber buscado.
3. Cuando la persona corrige algo o explica cómo se hace: anotarlo en su parte, en una frase. Para
   corregir una línea: `olvidar` la vieja y `anotar` la nueva en la misma llamada.
4. Cuando una tarea queda hecha o un dato cambia: `olvidar` esa línea.
5. Antes de preguntar algo, revisar la memoria, los procedimientos y lo conversado.

## Si algo falla

- **«Eso ya está en la memoria»**: no hace falta anotarlo de nuevo.
- **«N líneas calzan con eso»** al borrar: indicar más palabras de la línea.
- **«La memoria está llena»**: borrar en Asistente → Memoria lo que ya no sirve.
- **No aprendió algo que explicaste**: agrégalo en Asistente → Memoria, o dile «recuerda que…».
