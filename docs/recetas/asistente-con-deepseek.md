# Receta: conectar el asistente de NÚCLEO con DeepSeek

> Escrita el 13-12-2026 (D-ASIST-07). Es un trámite de una vez, no un flujo del día. Lo hace la
> persona: la llave no se escribe en un chat, no se envía por correo y el agente no la toca.

El asistente de NÚCLEO trabaja con el modelo de un proveedor externo, con la llave del negocio. Se
elige en **Configuración → Asistente → «Proveedor del modelo»**: Anthropic o DeepSeek. Con DeepSeek
el modelo de partida es `deepseek-flash` (a diciembre de 2026, DeepSeek V4.1 Flash).

## Antes de conectar: a dónde viajan los datos

Lo que el asistente lee para responder (una venta, un cliente, un correo) viaja a los servidores del
proveedor elegido y queda sujeto a su política de privacidad. DeepSeek es una empresa con sede en
China. La base de datos del negocio no se copia: se envía lo que cada tarea necesita. Si el negocio
no quiere que eso salga, el asistente se deja sin llave y NÚCLEO funciona igual.

## Sacar la llave (en platform.deepseek.com)

1. Entrar a `platform.deepseek.com` y crear la cuenta o ingresar. Al hacerlo se aceptan los términos
   y la política de privacidad de DeepSeek: es una decisión del dueño.
2. **Cargar saldo** («Top up»). La API es prepagada: con saldo cero las llamadas fallan y NÚCLEO
   avisa «la cuenta de DeepSeek no tiene saldo». Para probar bastan unos pocos dólares.
3. **«API keys» → «Create new API key»**, con un nombre que la identifique (por ejemplo `NUCLEO`).
   Copiarla en ese momento y guardarla donde el negocio guarda sus claves.

## Conectar en NÚCLEO

1. Configuración → Asistente → «Proveedor del modelo» → **DeepSeek**. NÚCLEO propone los modelos
   (`deepseek-flash` para lo rutinario y para lo de criterio) y agrega su precio a la tabla.
2. Pegar la llave en «Llave de DeepSeek» y pulsar **«Conectar»**. Queda cifrada en la base del
   negocio; la pantalla solo muestra sus últimos cuatro caracteres.
3. **«Probar conexión»**: hace una llamada mínima a cada modelo. Si algo falla dice qué (llave
   rechazada, sin saldo, modelo que no existe).
4. Opcional: **tope de gasto al mes** en dólares. Al llegar, el asistente deja de llamar.

Cada proveedor guarda su propia llave. Volver a Anthropic es elegirlo y pulsar «Usar Anthropic»: su
llave sigue guardada. «Quitar la llave» quita solo la del proveedor en uso.

## Pensar antes de responder

Con DeepSeek aparece la casilla **«Pensar antes de responder»** (viene marcada). El modelo razona
antes de actuar: tarda más y gasta más tokens de salida, y se equivoca menos en tareas de varios
pasos. NÚCLEO le pide pensar poco en lo rutinario y más en lo que pide criterio. Desmarcarla sirve
para comparar costo y acierto.

## Precios y medidor

- La tabla «Precios por modelo» parte con los valores fuera de horario punta: 0,15 dólares por millón
  de tokens de entrada, 0,60 de salida y 0,003 de entrada leída de caché (diciembre de 2026).
- **DeepSeek cobra el doble en su horario punta**: de 01:00 a 04:00 y de 06:00 a 10:00 UTC, de lunes
  a viernes (en Chile, la noche y la madrugada). El horario de trabajo en Chile queda fuera de punta.
- Si DeepSeek cambia sus precios, se corrigen en esa tabla: el medidor de «Gasto del asistente» es
  una estimación con esos valores y el cobro real lo hace DeepSeek.
- DeepSeek guarda en caché por su cuenta lo que se repite entre llamadas; NÚCLEO no tiene que marcar
  nada.

## Qué mirar en la prueba

1. Pedirle lo mismo que se le pide a diario («haz la pasada del día», «¿qué vence esta semana?»,
   «prepara la cotización de…») y revisar si sigue la receta y si pide confirmación donde debe.
2. En «Gasto del asistente»: costo por tarea, llamadas por tarea y tokens leídos.
3. Anotar dónde se equivoca (herramienta mal elegida, pasos de más, datos inventados): eso decide si
   el modelo sirve para el asistente o solo para tareas cortas.

Lo que no se deshace (emitir, enviar, pagar) lo sigue confirmando la persona en la pantalla, con
cualquier proveedor (D-ASIST-04).
