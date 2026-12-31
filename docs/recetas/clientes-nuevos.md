# Receta: vender más (oportunidades y clientes nuevos)

Está en **Clientes → Oportunidades y clientes nuevos**. Con las herramientas: `oportunidades`,
`posibles_clientes` y `guardar_posible_cliente`.

## 1. Primero, los que ya te conocen

`oportunidades` entrega, calculado por NÚCLEO y sin gastar en el modelo:

| Qué | Por qué conviene | Qué escribir |
|---|---|---|
| Cotizaciones sin respuesta (3 a 60 días) | Ya pidieron el precio | Una pregunta: ¿la revisaron?, ¿hay que ajustar algo? Si venció, se ofrece renovarla |
| Clientes que dejaron de comprar | Compraban cada cierto tiempo y pasó más del doble | Mencionar lo que compraban y preguntar si lo necesitan otra vez |
| Compras que cumplen un año | Lo que se renueva, se calibra o se repone una vez al año | Recordar qué compraron y cuándo, y ofrecer renovar, calibrar o reponer |

Quedan fuera quienes recibieron un correo hace menos de los días configurados, quienes pidieron que no
les escriban y quienes compran por Mercado Público (esas compras van por su portal).

- Un correo por cliente, corto, sobre **lo suyo** y con una sola pregunta al final.
- Los cinco mejores valen más que cincuenta iguales. Nada de listas de precios sin que las pidan.
- Antes de redactar, `contexto_cliente` con el cliente: puede haber una conversación en curso.

## 2. Después, los que todavía no

1. La persona escribe **a quién buscar** (rubros, zona, tamaño) en la pestaña del mismo nombre. Si no lo
   ha escrito, se deduce de lo que más se vende y de quién lo compra, y se le propone.
2. El asistente busca en internet. La búsqueda la hace Anthropic y cuesta aparte (US$10 cada mil); con
   DeepSeek o Kimi no hay búsqueda, y los posibles clientes se anotan a mano o con el Navegador.
3. Se anotan con `guardar_posible_cliente` (varios de una vez en `lista`), siempre con la **página donde
   aparecen** y por qué les serviría lo que vende el negocio. Solo empresas y sus contactos comerciales
   publicados: nunca datos de particulares ni algo que no se vio en una página.
4. NÚCLEO no repite, y si la empresa ya es cliente (por RUT, correo, dominio o teléfono) lo dice.

## 3. El primer correo

- Quién es el negocio, por qué se les escribe **a ellos** y una pregunta. Diez líneas como máximo.
- Termina con la frase para no recibir más correos (la muestra `posibles_clientes`). Sin esa frase, NÚCLEO
  no lo deja salir.
- Cada primer contacto lo aprueba la persona. Un especialista en «solo» tampoco los envía sin preguntar.
- Tope por día: el que puso la persona (10 al partir). Lo que pase queda para mañana.

## 4. En qué va cada uno

| Pasa | Estado |
|---|---|
| Salió el correo | `contactado` (lo pone NÚCLEO) |
| Contestó | `respondio` (lo pone NÚCLEO al leer la bandeja) |
| Se le cotizó | `cotizado` |
| Compró | `cliente` |
| No le interesa | `descartado` |
| Pidió que no le escriban | `no_contactar`: no le llega nada más, y solo la persona lo puede cambiar |

Una semana sin respuesta: un segundo correo y último. Después, `descartado`.
