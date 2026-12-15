# NÚCLEO Avatar Engine — estado

| Fase | Estado | Fecha | Notas |
|---|---|---|---|
| 0 · Auditoría y plan | Aprobada por el dueño | 14-12-2026 | `00_AUDITORIA_Y_PLAN.md`. three.js solo, sin React Three Fiber |
| 1 · Motor gráfico y Core | **Hecha** | 15-12-2026 | `avatar/stage.ts`, `models/core.ts`. Comprobada en la demostración con gráficos por software |
| 2 · Estados, ojos, parpadeo, microanimaciones | **Hecha** | 15-12-2026 | `avatar/state.ts` con pruebas. Diez estados conectados al asistente real |
| 3 · Voz y boca | **Modo 1 hecho** | 15-12-2026 | Sigue los avisos de palabra de la voz del sistema; sin ellos, ritmo de sílabas. Modos 2 y 3 necesitan otro motor de voz |
| 4 · Executive y Professional | Sin empezar | | Necesita autorización (ver abajo) |
| 5 · Sentinel | **Primera versión** | 15-12-2026 | `models/sentinel.ts`. La cabeza quedó bien; el torso es más simple que la referencia |
| 6 · Personalización por piezas | Parcial | 15-12-2026 | Modelo y color de acento. Falta el **avatar a tu medida** (ver abajo), materiales y forma de los ojos |
| 7 · Modos mini, conversación y editor | Parcial | 15-12-2026 | Los tres tamaños existen (botón, conversación, editor con prueba de gestos). Falta mover, ocultar y cambiar el tamaño |
| 8 · Optimización y bajo consumo | Parcial | 15-12-2026 | Un solo motor, 30 cuadros por segundo, pausa con la ventana oculta, respaldo 2D. **Falta medir en un computador real** |
| 9–10 · Pruebas y distribución | Sin empezar | | |

## Requisito del dueño: un avatar que cada negocio arma (15-12-2026)

Además de Core y Sentinel, el dueño quiere **un avatar que el propio cliente pueda crear, con el
mismo estilo, modificando las partes de su cara**. Es el modelo «a tu medida»:

- Parte de lo que el editor ya guarda: piel, cejas, color de ojos, color y estilo de pelo, labios,
  nariz y barba (8 rasgos de 5 opciones). No se pierde nada de lo que un negocio ya eligió.
- Se suman, por piezas, anteojos, audífono con micrófono y vestimenta, como en las referencias.
- Dos caminos: una cabeza estilizada hecha por código, del mismo lenguaje que Core y Sentinel (no
  necesita autorización), o la cabeza realista de la Fase 4 con sus piezas (necesita Blender y la
  aprobación por capturas). Se parte por el primero y se le muestran capturas al dueño.

## Lo que se comprobó y lo que no

- Comprobado en la demostración (Chromium con gráficos por software): los dos modelos se dibujan, los
  gestos cambian, hay dos vistas a la vez (botón y resumen) con un solo motor, 30 cuadros por segundo
  a la vista y 0 con la ventana oculta, tema claro y oscuro, y la cara clásica como respaldo.
- **No comprobado:** el rendimiento y el aspecto en el computador del negocio (WebView2 y su gráfica),
  y si la voz de Windows instalada entrega los avisos de palabra.

## En la conversación (15-12-2026, D-AVATAR-02)

- En la pantalla del asistente el avatar mide 144 px y va abajo a la derecha del cuadro de respuestas.
  Al tocarlo abre «{nombre} te propone»: pendientes de hoy e ideas para el negocio.
- Voz: «Escuchar», «Detener voz» y tres tipos (mujer, hombre, robot) sobre las voces del sistema.
- **No comprobado:** qué voces en español tiene el computador del negocio. Si Windows no trae una
  chilena, se usa la latinoamericana más cercana y la pantalla lo dice. Un acento chileno garantizado
  pide el motor de voz propio (punto 3 de abajo).

## En todas las pantallas (15-12-2026, D-AVATAR-03)

- Avatar de 72 px abajo a la derecha en todo NÚCLEO; se arrastra, se recuerda dónde quedó y se
  cierra con una X (vuelve con la pestaña del borde derecho).
- Al tocarlo: ayuda de esa pantalla (encargos ya redactados), pendientes de hoy y un cuadro para
  pedirle algo; la respuesta llega al mismo panel.
- Comprobado en la demostración: cambia con la pantalla, responde sin salir de ella, el arrastre
  no abre el panel, el panel no se sale de la ventana, la última fila de una lista queda sobre el
  avatar, y ocultarlo o moverlo se recuerda al recargar.

## Espera la autorización o la decisión del dueño

1. **Probarlo en su computador** después de instalar: cómo se ve, si se siente fluido y si la boca
   acompaña la voz.
2. **Modelos humanos (Fase 4).** Autorizar que se instale Blender en el taller y se parta de una
   malla humana de licencia abierta (MakeHuman / MPFB). Se le muestran capturas antes de integrarlos.
3. **Voz con audio** para sincronía real de labios: pide un motor de voz nuevo (una dependencia más).
4. **Abrir la CSP** (`blob:` en imágenes y `'self'` en conexiones) cuando haya modelos en archivo GLB.

## Lo que sigue sin necesitar al dueño

Mover, ocultar y cambiar el tamaño del avatar; más opciones de Core y Sentinel (materiales, forma de
los ojos); mejorar el torso de Sentinel; modo de bajo consumo con menos cuadros.

## Recursos y licencias

| Recurso | Origen | Licencia |
|---|---|---|
| Geometría de Core y Sentinel | Hecha por código en este repositorio | La del proyecto |
| Entorno de reflejos y resplandores | Hechos por código | La del proyecto |
| `three` 0.187.0 | npm | MIT |
| Símbolo | `apps/desktop/src/assets/simbolo.png` | Del proyecto |
| Imágenes de referencia del dueño | No están en el repositorio | Solo referencia |
