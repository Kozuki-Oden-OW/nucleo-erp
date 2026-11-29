# Asistente de NÚCLEO

La IA que administra el negocio desde dentro del programa. Decisiones: D-ASIST-01 a D-ASIST-06 en
`docs/DECISIONS.md`. Escrito el 29-11-2026.

## Qué es

Una conversación dentro de NÚCLEO («Asistente» en el menú, y un botón con su cara en todas las
pantallas). La persona pide algo y el asistente lo hace con las **mismas herramientas** que usa Claude
desde fuera (`apps/desktop/src/agent/tools.json`), con el mismo nivel de acceso de Configuración →
Claude. No hay una segunda lista de herramientas que mantener.

## Cómo se conecta

1. El dueño crea una llave en platform.claude.com → API keys (con saldo cargado en Billing).
2. La pega en Configuración → Asistente y guarda. Nunca por chat ni por correo.
3. «Probar conexión» hace una llamada mínima a cada modelo y muestra el error exacto si algo falla
   (llave rechazada, sin saldo, modelo que no existe).

La llave queda en la base cifrada de la empresa (`integrations`, proveedor `asistente`). La interfaz
solo recibe sus últimos cuatro caracteres. No se sincroniza con el celular.

## Piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| Núcleo | `crates/nucleo-app/src/assistant_ops.rs` | Llave, modelos, precios, tope; arma la llamada con caché; anota el gasto; datos del día; resumen; cara y personalidad |
| Comandos | `apps/desktop/src-tauri/src/assistant.rs` | Llama a Anthropic fuera de la sesión; `assistant_scope` marca lo que ejecuta la IA |
| Conversación | `apps/desktop/src/assistant/loop.ts` | Pregunta al modelo, ejecuta herramientas, confirma lo irreversible, corta por pasos o por «Detener» |
| Grupos | `apps/desktop/src/assistant/groups.ts` | Qué herramientas van en cada llamada, qué modelo, qué se confirma |
| Recetas | `apps/desktop/src/assistant/recipes.ts` | `docs/recetas/*.md` dentro del programa (menos la certificación) |
| Estado | `apps/desktop/src/assistant/store.ts` | La conversación vive fuera de las pantallas: sigue aunque el asistente navegue |
| Pantallas | `screens/asistente`, `screens/config/AssistantSection.tsx`, `assistant/Dock.tsx`, `assistant/BriefCard.tsx` | Chat, configuración y gasto, botón y confirmación, resumen del Inicio |

## Cómo se cuida el gasto

- **Modelo según la tarea**: rápido para buscar, registrar y seguir recetas; de criterio para analizar,
  recomendar y el resumen del día.
- **Herramientas por grupo**: base + lo que sugiere el pedido; el resto con `mas_herramientas`.
- **Caché** en herramientas, instrucciones y conversación.
- **NÚCLEO calcula, el modelo redacta**: `panorama_del_dia` no gasta tokens en calcular.
- **Recortes**: un resultado de más de 14.000 caracteres se recorta; los de pedidos anteriores se resumen.
- **Lectores de página** (D-NAV-15): en las páginas que se visitan siempre igual, el navegador entrega solo los
  campos que importan; el asistente crea el lector la primera vez con `guardar_lector_web`.
- **Menús y pies repetidos** (D-NAV-16): no se vuelven a enviar los ya vistos en el mismo sitio.
- **Tope mensual** opcional: al llegar, no hay más llamadas ese mes.

Costo = tokens × precio del modelo. Precios en milésimas de dólar por millón de tokens (lo mismo que
nanodólares por token); el costo se guarda en nanodólares en `assistant_usage`.

## Lo que el asistente no decide solo

Se confirma con la persona, en un aviso de NÚCLEO cuyos botones ningún agente puede pulsar:
emitir o enviar al SII, correos, cobranza, WhatsApp, subir archivos a un sitio, registrar ventas de
Mercado Libre, importaciones en bloque, y en páginas web cualquier clic cuyo rótulo comprometa algo
(pagar, enviar, aceptar, firmar, guardar…) o que no se conozca.

Además rige todo lo que ya rige para Claude: no escribe claves ni números de cuenta, el banco es solo
lectura, y lo reservado a la persona (`via_agent`) se rechaza en Rust.

## Cara, personalidad y voz

Configuración → Asistente → «Cara y personalidad»: nombre, 8 características de cara con 5 opciones y
4 rasgos de 0 a 100. El tono sale de `persona_tone` (Rust) / `personaTone` (interfaz): mismo texto.
La personalidad cambia el tono, nunca los datos. La voz usa `speechSynthesis` con las voces en español
del sistema; «Hablar», «Mostrar texto» y «Silenciar» se guardan en cada computador.

La cara es un dibujo 2D (`assistant/Face.tsx`). Cuando estén los modelos 3D de Meshy se reemplaza ese
componente; las opciones y los datos guardados son los mismos.

## Pendiente

- Probar con una llave real (desde el entorno de desarrollo no se puede): conexión, nombres de modelo,
  caché y lectura del uso.
- Resumen del día por correo junto al informe programado, y avisos escritos por el asistente.
- Tareas fijas (banco, envíos) corridas por NÚCLEO, con el modelo solo para las excepciones.
- Modelos 3D de la cara.
