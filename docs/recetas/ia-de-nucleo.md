# Receta: la IA de NÚCLEO — encenderla, probarla y qué sale del computador

> Regla (12-12-2026, D-IA-01 a D-IA-04): la IA de NÚCLEO es un servidor propio que **propone** y no
> guarda nada. Viene apagada. Con la IA apagada, caída o sin cupo, NÚCLEO funciona igual.

## Los tres modos

| Modo | Qué hace | Qué sale del computador |
|---|---|---|
| **Apagada** (de fábrica) | NÚCLEO trabaja con sus reglas | Nada |
| **De prueba** | Responde NÚCLEO mismo con reglas fijas, para ver cómo funciona | Nada |
| **Servidor** | NÚCLEO le pide al servidor de IA que lea un mensaje o proponga una respuesta | Solo el texto a procesar y un resumen mínimo del negocio |

## Encenderla (lo hace la persona, no el agente)

1. Configuración → Asistente → **IA de NÚCLEO**.
2. Elegir **Servidor**.
3. Escribir la **dirección del servidor** y la **llave de este negocio** (empieza con `nia_`). Las dos
   las entrega NÚCLEO. La llave se escribe ahí: nunca por chat ni por correo.
4. Leer el aviso «Qué sale de este computador y qué no» y marcar la casilla.
5. **Guardar** y luego **Probar**. La prueba usa un mensaje inventado: no sale ningún dato real.

Si después cambia la dirección del servidor, el aviso se acepta de nuevo. «Quitar la llave» la borra y
deja la IA apagada.

## Qué sale y qué no

| Sale, solo mientras se procesa | No sale nunca |
|---|---|
| El mensaje que hay que leer o responder | La base del negocio: clientes, ventas, documentos, banco |
| Un resumen mínimo: nombre y rubro del negocio, tono, horario; productos **sin precios** | Precios y costos (salvo el precio que NÚCLEO decide informar en una respuesta) |
| Los hechos que NÚCLEO calculó para esa respuesta (precio, stock, plazo) | Claves, certificado, llaves de sitios |
| | Números de tarjeta y claves escritas en un mensaje: se tapan antes de enviar |

El servidor procesa, responde y no guarda nada. Lo que la IA devuelve se guarda, si la persona lo
aprueba, en el computador del negocio.

## Lo que la IA no puede hacer aunque quiera

| Regla | Cómo lo impide NÚCLEO |
|---|---|
| No pone precios | Lo que se lee de la IA no tiene campo de precio. En un borrador, una cifra de dinero o un porcentaje que NÚCLEO no entregó deja el borrador bloqueado |
| No inventa productos | Un código que no venía en la ficha enviada se quita |
| No inventa enlaces | Un enlace que NÚCLEO no entregó deja el borrador bloqueado |
| No inventa RUT | El dígito verificador se comprueba; si no calza, se quita |
| No mueve dinero | En el banco solo elige entre los candidatos que NÚCLEO le mostró; registrar lo hace la persona |
| No envía nada | Todo es propuesta: correos y WhatsApp salen con la aprobación de la persona |

## Si la prueba falla

| Mensaje | Qué hacer |
|---|---|
| «no reconoce la llave de este negocio» | Volver a escribir la llave completa |
| «no se pudo hablar con el servidor de IA» | Revisar internet y la dirección; NÚCLEO sigue sin IA mientras tanto |
| «agotó su cupo de IA por ahora» | Esperar o ampliar el cupo; NÚCLEO sigue sin IA |
| «está ocupado» | Reintentar más tarde |
| «no habla esta versión del contrato» | Actualizar NÚCLEO |

## Para quien desarrolla o monta el servidor

- Contrato: `docs/ia/contrato_api.md` y `docs/ia/openapi.json`. Ejemplos reales: `docs/ia/ejemplos.json`.
- Casos sin servidor: `cargo run -p nucleo-tools --bin ia-simulada -- casos`.
- Servidor de mentira: `cargo run -p nucleo-tools --bin ia-simulada -- servir 8787` y, en NÚCLEO,
  dirección `http://127.0.0.1:8787` con cualquier llave `nia_…`.
- Verificar un servidor real: `IA_LLAVE=nia_… cargo run -p nucleo-tools --bin ia-simulada -- verificar https://servidor`.
