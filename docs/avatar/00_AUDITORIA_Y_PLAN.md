# NÚCLEO Avatar Engine — Fase 0: auditoría y plan

> Escrito el 14-12-2026 a partir del «Master prompt — NÚCLEO Avatar Engine v1.0» y de las cuatro
> imágenes de referencia del dueño. **En esta fase no se cambió código del programa.** Lo que sigue
> es lo que hay hoy, lo que se puede construir, con qué, y lo que el dueño tiene que decidir.

## 1. Lo que hay hoy (comprobado en el código)

| Tema | Dónde | Qué hace |
|---|---|---|
| Cara del asistente | `apps/desktop/src/assistant/Face.tsx` | Dibujo 2D (SVG de 120×120) con 8 rasgos de 5 opciones. Parpadea con un ciclo fijo y mueve la boca con una animación repetida mientras habla |
| Dónde aparece | `Dock.tsx` (botón de 36 px abajo a la derecha), `screens/asistente/Asistente.tsx`, `BriefCard.tsx` (Inicio) y el editor | No se puede mover, ocultar ni cambiar de tamaño |
| Editor | Configuración → Asistente → «Cara y personalidad» (`AssistantSection.tsx`, opciones en `persona.ts`) | Piel, cejas, ojos, pelo (color y estilo), labios, nariz, barba; sinceridad, entusiasmo, humor y directo de 0 a 100 |
| Dónde se guarda | `assistant_ops.rs`, estructura `Persona`, dentro de la configuración del asistente de cada negocio (base cifrada) | Los campos nuevos pueden agregarse con valor por omisión: no hace falta migración de la base |
| Preferencias de voz | `voice.ts`, en el almacenamiento del computador (`nucleo.asistente.voz`) | Hablar, mostrar texto, silenciar |
| Voz | `voice.ts`: la síntesis de voz del sistema (las voces de Windows), sin red y sin costo | Elige es-CL si está instalada; si no, otra de América Latina |
| Qué entrega la voz | Solo avisos de «empezó» y «terminó» por frase | **No hay acceso al audio.** Tampoco entrega visemas |
| Estado del asistente | `assistant/store.ts` | `busy`, `doing` («pensando», «analizando», el nombre de la herramienta, «esperando tu confirmación»), `speaking`, `confirm` y el resultado de cada herramienta (ok, error, rechazada) |
| Tecnología | React 19.3, Vite 8, TypeScript 7, Tailwind 4, Tauri 2 | Ninguna dependencia 3D. El guion principal pesa 2,0 MB |
| Seguridad de la ventana (CSP) | `tauri.conf.json` | `default-src 'self'`; imágenes solo propias o `data:`; conexiones solo a NÚCLEO |
| Logotipo oficial | `apps/desktop/src/assets/simbolo.png` | Es el único que se usará; los de las imágenes son conceptuales |

### Lo que esto implica

1. **Movimiento de labios.** Con la voz actual solo es posible el modo 1 del prompt (boca aproximada
   mientras suena la voz). Se puede afinar con el aviso de «límite de palabra» que dan algunas voces
   de Windows; hay que probarlo en un computador real. Los modos 2 (según el volumen del audio) y 3
   (visemas exactos) piden otro motor de voz que entregue el audio: se evalúa en la Fase 3, sin
   volverlo obligatorio.
2. **Estados.** Los eventos que ya existen alcanzan para: sin conexión, en reposo, pensando,
   analizando, ejecutando, esperando aprobación, hablando, advertencia, error y silenciado. «Escuchando»
   no aplica: NÚCLEO no usa micrófono, y no se va a activar para animar.
3. **CSP.** Un modelo en archivo GLB con texturas necesita permitir `blob:` en imágenes y `'self'` en
   conexiones. Los descompresores Draco, Meshopt y KTX2 usan WebAssembly y obligarían a abrir
   `'wasm-unsafe-eval'`: **se evitan**; los modelos irán sin esa compresión. Core y Sentinel se
   pueden construir por código y no necesitan ningún cambio de CSP.
4. **WebView2.** Trae WebGL 2 y funciona con la gráfica integrada. Si WebGL falla, queda la cara 2D
   actual como respaldo.

## 2. Qué muestran las imágenes de referencia

Común a las cuatro: fondo azul noche, paneles de vidrio oscuro, acento cian, luz de contorno cian y
pin con el símbolo en la solapa o el pecho. Los controles que aparecen (pestañas Rostro, Pelo, Ojos,
Estilo y Accesorios; barras de Sinceridad 70 %, Entusiasmo 50 %, Humor 20 % y Directo 70 %) calzan
con el editor y con los valores de fábrica que NÚCLEO ya tiene.

| Modelo | Especificación visual |
|---|---|
| **A · Executive** | Hombre de unos 35 años. Pelo oscuro ondulado, largo medio, peinado hacia atrás. Barba corta completa. Piel trigueña clara, ojos café. Traje azul marino de raya fina, camisa blanca sin corbata, pin cian. Media sonrisa tranquila. Busto: cabeza, cuello, hombros y pecho |
| **B · Professional** | Mujer de unos 30 años. Pelo oscuro tomado en moño bajo con mechones sueltos. Ojos café. Blazer azul marino sobre cuello alto oscuro, pin cian. Accesorios: cintillo con micrófono de aro cian, aros. Sonrisa cerrada, cercana |
| **C · Sentinel** | Robot de placas blancas de aspecto cerámico y uniones grafito. Cara: visor negro brillante con dos barras cian horizontales como ojos. Discos laterales con aro cian. Símbolo en el pecho. Líneas de luz cian finas. Se usa solo el busto |
| **D · Core** | Esfera de placas grafito segmentadas, con juntas marcadas y líneas cian. Visor ancho de vidrio negro con dos ojos cian de esquinas redondeadas, que se inclinan para dar expresión. Símbolo abajo al frente. Flota con un resplandor tenue debajo |

**Advertencia de calidad.** Las figuras humanas de las imágenes son renders, no gráficos en tiempo
real. Dentro de la ventana de NÚCLEO, con 15.000 a 40.000 triángulos, se llega a un personaje
estilizado de buena calidad, no a ese nivel de piel y pelo. Core y Sentinel sí se pueden acercar
mucho a la referencia, porque son superficies duras.

## 3. Con qué se construye

| Pieza | Decisión propuesta | Por qué |
|---|---|---|
| Motor gráfico | **three.js** (licencia MIT, versión 0.187) cargado solo cuando el avatar se muestra | Es la única dependencia imprescindible. No frena el arranque del ERP |
| React Three Fiber | Compatible (pide React 19 a 19.3 y three ≥ 0.156), **pero no se propone para la primera versión** | Hay un solo lienzo y el motor va separado de React de todos modos; una dependencia menos que mantener. Si el dueño lo prefiere, se usa |
| Formato | GLB para los humanos; Core y Sentinel por código | Evita archivos y cambios de CSP en las primeras fases |
| VRM | Se evalúa recién en la Fase 4 | Solo sirve si los humanos se arman con ese estándar |
| Blender | No está instalado en el taller. Existe como módulo de Python (`bpy` 5.3.1, 428 MB) y como paquete del sistema (4.0) | Se puede usar sin pantalla, con guiones reproducibles, para preparar y exportar modelos |
| Voz | La actual, detrás de una interfaz `VoiceAdapter` | No pide llaves nuevas |

### Cómo se hacen los modelos

- **Core y Sentinel: geometría original hecha por código** (ruta A). Sin licencias de terceros.
- **Executive y Professional: malla humana base con licencia abierta, modificada** (ruta B). La
  candidata es la de MakeHuman / MPFB, cuyos modelos exportados son de dominio público; hay que
  comprobar en la Fase 4 que trae o admite los controles de cara (boca, párpados, cejas).
- **Imagen a 3D** (ruta C, por ejemplo Meshy): entrega una malla estática, sin ojos ni boca
  animables. Sirve como referencia de forma, no como personaje.

Si los humanos no alcanzan la calidad pedida, **no se entregan como terminados**: se muestran las
capturas al dueño antes de integrarlos y, mientras tanto, queda la cara 2D.

## 4. Arquitectura propuesta

```
apps/desktop/src/avatar/
  engine/     AvatarStateMachine · ExpressionEngine · AnimationEngine · LipSyncEngine · VoiceAdapter
  models/     core (por código) · sentinel (por código) · carga de GLB · manifiesto de modelos
  components/ AvatarView (mini, conversación, editor) · respaldo 2D (la cara actual)
  config/     apariencia y preferencias gráficas
```

- La máquina de estados es TypeScript puro: se prueba sin WebGL.
- El dibujo no decide nada: recibe el estado del asistente y lo muestra. No toca permisos ni datos.
- `Persona` gana un campo `model` (`clasico`, `core`, `sentinel`, `executive`, `professional`) y las
  opciones de cada modelo. La cara 2D de hoy queda como modelo «clásico» y como respaldo.
- Posición, tamaño y calidad gráfica son de cada computador; modelo, nombre y apariencia, del negocio.

## 5. Metas de rendimiento (por medir, no demostradas)

30 cuadros por segundo; el dibujo se detiene cuando el avatar no se ve o la ventana está minimizada;
densidad de pantalla limitada; un solo motor gráfico compartido; modo de bajo consumo y respaldo 2D.
Se mide en el computador del negocio (sin tarjeta gráfica dedicada) al cerrar cada fase.

## 6. Fases

| Fase | Entrega | Necesita del dueño |
|---|---|---|
| 0 | Este documento | Aprobar |
| 1 | Motor gráfico y modelo **Core** por código, en el Asistente | Ver capturas |
| 2 | Máquina de estados, ojos, parpadeo y microanimaciones | — |
| 3 | Voz actual + movimiento de boca (modo 1); evaluar un motor de voz con audio | Probar en su computador |
| 4 | **Executive** y **Professional** | Aprobar la calidad con capturas |
| 5 | **Sentinel** | — |
| 6 | Personalización por piezas | — |
| 7 | Modos mini, conversación y editor (mover, ocultar, tamaño) | — |
| 8 | Optimización y bajo consumo | Medición en su computador |
| 9–10 | Pruebas, licencias y preparación para distribuir | — |

## 7. Riesgos

| Riesgo | Cómo se trata |
|---|---|
| Humanos de calidad mediocre | Puerta de aprobación con capturas; respaldo 2D |
| Boca que no calza con la voz | Se declara «aproximada»; no se promete sincronía hasta tener audio o visemas |
| Peso y consumo | Carga diferida, pausa cuando no se ve, medición por fase |
| Abrir la CSP | Solo `blob:` y `'self'`, y recién cuando haya modelos en archivo; nada de WebAssembly |
| Licencias de modelos | Inventario en `AVATAR_LICENSES.md` antes de incluir cualquier recurso de terceros |

## 8. Lo que decide el dueño

1. ¿Se aprueba la Fase 1 (motor y Core)?
2. ¿three.js solo, o con React Three Fiber?
3. Para los humanos (se puede decidir al llegar a la Fase 4): malla abierta modificada, o encargar o
   comprar modelos con licencia comercial.
