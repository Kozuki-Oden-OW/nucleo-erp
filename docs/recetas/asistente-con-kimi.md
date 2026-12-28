# Receta: conectar el asistente de NÚCLEO con Kimi

> Escrita el 28-12-2026 (D-ASIST-10). Es un trámite de una vez, no un flujo del día. Lo hace la
> persona: la llave no se escribe en un chat, no se envía por correo y el agente no la toca.

El asistente y los agentes de NÚCLEO trabajan con el modelo del proveedor elegido en
**Configuración → Asistente → «Proveedor del modelo»**: Anthropic, DeepSeek o Kimi. Con Kimi el
modelo de partida es `kimi-k3.2-flash` (Kimi K3.2 Flash, de Moonshot AI, publicado el 22-12-2026).

## Antes de conectar: a dónde viajan los datos

Lo que el asistente lee para responder (una venta, un cliente, un correo) viaja a los servidores de
Moonshot AI, una empresa con sede en Beijing, China, y queda sujeto a su política de privacidad. La
base de datos del negocio no se copia: se envía lo que cada tarea necesita.

## Sacar la llave (en platform.kimi.ai)

1. Entrar a `platform.kimi.ai`, crear la cuenta o ingresar. Al hacerlo se aceptan los términos y la
   política de privacidad de Moonshot AI: es una decisión del dueño.
2. **Cargar saldo** (mínimo 1 dólar). La API es prepagada: con saldo cero las llamadas fallan y
   NÚCLEO avisa «la cuenta de Kimi no tiene saldo».
3. **Console → API keys → crear una llave** con un nombre que la identifique (por ejemplo `NUCLEO`).
   Copiarla en ese momento.

## Conectar en NÚCLEO

1. Configuración → Asistente → «Proveedor del modelo» → **Kimi**. NÚCLEO propone `kimi-k3.2-flash`
   para lo rutinario y para lo de criterio, y agrega su precio a la tabla.
2. Pegar la llave y pulsar **«Conectar»**. Queda cifrada en la base del negocio.
3. **«Probar conexión»**. Si dice que no reconoce el modelo, la cuenta todavía no tiene acceso a
   K3.2 Flash: revisarlo en platform.kimi.ai (al lanzarlo, algunas cuentas debían pedirlo).
4. Opcional: **tope de gasto al mes**. Al llegar, el asistente y los agentes dejan de llamar.

Cada proveedor guarda su propia llave: volver a DeepSeek o Anthropic es elegirlo y pulsar «Usar…».

## Cómo trabaja

- **Siempre piensa antes de responder**: Kimi K3.2 Flash no permite apagarlo. NÚCLEO le pide poco
  esfuerzo en lo rutinario y más en lo que pide criterio. Lo pensado se cobra como salida.
- NÚCLEO le habla por su API de «chat completions» y traduce la conversación, las herramientas y lo
  pensado: el asistente, las recetas, las confirmaciones y el medidor son los mismos que con los
  otros proveedores.
- Su caché es automática: lo que se repite entre llamadas (instrucciones, herramientas, la
  conversación hasta ahí) se cobra al precio de caché.

## Precios y medidor (diciembre de 2026)

- Entrada 0,30 dólares por millón de tokens, salida 1,20, entrada leída de caché 0,006. Escribir en
  caché se cobra aparte (de partida, 0,30). Sin tramos ni horario punta.
- Comparado con DeepSeek V4.1 Flash fuera de punta (0,15 / 0,60 / 0,003), Kimi cuesta el doble por
  token. Lo que decide es el gasto por tarea: cuántas vueltas y cuánto piensa cada modelo.
- Si Moonshot cambia sus precios, se corrigen en la tabla «Precios por modelo».

## Cómo comparar con DeepSeek

1. Elegir unas tareas de siempre: «haz la pasada del día», una misión de cobranza en sombra, «¿qué
   vence esta semana?», una cotización.
2. Hacerlas con DeepSeek y anotar en **«Gasto del asistente»** el costo por tarea y por agente.
3. Cambiar a Kimi, hacer las mismas tareas el mismo día y comparar costo, llamadas por tarea y si se
   equivocó (herramienta mal elegida, pasos de más, datos inventados).

Lo que no se deshace (emitir, enviar, pagar) lo sigue confirmando la persona, con cualquier
proveedor (D-ASIST-04).
