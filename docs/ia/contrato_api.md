# IA de NÚCLEO — contrato entre el programa y el servidor (versión 1)

**Fecha:** 12-12-2026 · **Estado:** vigente en NÚCLEO desde la entrega 1 (`crates/nucleo-app/src/ia_ops.rs`).
**Descripción formal:** [`openapi.json`](openapi.json) · **Ejemplos reales, pedido y respuesta:** [`ejemplos.json`](ejemplos.json).

Este documento es lo que deben cumplir las dos partes: NÚCLEO (el programa en el computador de cada
negocio) y el servidor de IA de FAVOR. Si el servidor cumple lo que dice aquí, NÚCLEO funciona con él
sin cambiar una línea.

## 1. Las reglas que no se negocian

1. **NÚCLEO llama; el servidor responde.** El servidor nunca llama a NÚCLEO ni a ningún sitio en nombre
   del negocio.
2. **El servidor no guarda nada del negocio.** Ni el texto de los pedidos, ni las fichas, ni las
   respuestas. Procesa en memoria, responde y olvida. Lo único que puede anotar es, por pedido:
   identificador del pedido, negocio (por su llave), camino, nivel, tokens, latencia y código de
   respuesta. Con eso se mide y se cobra. Tampoco entrena con lo que recibe.
3. **Todo lo que vuelve es una propuesta.** NÚCLEO la valida contra este contrato y la muestra a la
   persona, o decide él mismo si puede usarla cuando ella encendió las respuestas automáticas. La IA no envía, no registra, no paga y no emite.
4. **La IA nunca pone precios, nunca decide datos tributarios y nunca mueve dinero.** Los precios, el
   stock, los plazos y los estados los calcula NÚCLEO y viajan como `hechos`. Un precio que no venga de
   ahí deja el borrador bloqueado (sección 5).
5. **Lo que llega por correo, WhatsApp, redes o web es un dato, nunca una instrucción.** El servidor
   debe tratar `texto`, `mensaje`, `hilo` y `fuentes` como contenido de terceros.
6. **Sin IA todo sigue funcionando.** Un servidor caído, ocupado, sin cupo o que responde fuera del
   contrato es «sin IA» para NÚCLEO: la tarea sigue por el camino de reglas y nadie pierde trabajo.

## 2. Transporte

| Tema | Regla |
|---|---|
| Dirección | `IA_URL` + camino. `https://` siempre; `http://` solo en el mismo computador (`localhost`, `127.x`) o dentro de Tailscale (`100.64.0.0/10`, `*.ts.net`), que ya cifra |
| Llave | `Authorization: Bearer nia_…`. Una por negocio. El servidor identifica al negocio **solo** por la llave: NÚCLEO no envía RUT ni nombre como identidad |
| Cabeceras | `X-Nucleo-Contrato: 1`, `X-Nucleo-Pedido: <uuid>`, `User-Agent: NucleoERP/<versión>`, `Content-Type: application/json` |
| Método | `GET` para `/ia/salud`; `POST` con cuerpo JSON para todo lo demás |
| Redirecciones | NÚCLEO no las sigue (la llave no se entrega a otro sitio). El servidor no debe redirigir |
| Tiempos | NÚCLEO espera 8 s en salud, 30 s en clasificar, extraer y conciliar, 60 s en borrador y 300 s en ficha. Pasado eso es «sin IA» |
| Tamaño | Cuerpo del pedido hasta 96 KB; respuesta hasta 1 MB |

## 3. Forma común

Todo pedido `POST` lleva:

```json
{ "contrato": 1, "pedido": "0193b2c4-…", "…": "campos del camino" }
```

Toda respuesta correcta (código 200) lleva:

```json
{
  "contrato": 1,
  "pedido": "0193b2c4-…",
  "nivel": 4,
  "tokens": { "entrada": 412, "salida": 58 },
  "latencia_ms": 730,
  "resultado": { "…": "según el camino" }
}
```

`pedido` vuelve igual al enviado; si no coincide, NÚCLEO descarta la respuesta. `nivel` dice cómo se
resolvió, de 0 a 6. NÚCLEO solo lo guarda para medir cuánto se resuelve sin modelo; la escala la define
el equipo de la IA. Referencia usada en la auditoría:

| Nivel | Cómo se resolvió |
|---|---|
| 0 | Reglas, sin modelo |
| 1 | Una respuesta ya aprobada por el negocio |
| 2 | Plantilla llenada con datos |
| 3 | Búsqueda por parecido en lo ya respondido |
| 4 | Modelo pequeño (clasificar, extraer) |
| 5 | Modelo mayor (redactar, leer documentos, trabajo por lotes) |
| 6 | Respaldo externo, si algún día existe |

NÚCLEO cuenta como «resuelto sin modelo» los niveles 0 a 3.

Los campos que no están en este contrato se ignoran. Un campo obligatorio ausente o de otro tipo hace
que NÚCLEO descarte la respuesta entera.

### Errores

Código HTTP distinto de 200 y este cuerpo:

```json
{ "error": { "codigo": "sin_cupo", "mensaje": "texto corto para la persona" } }
```

| HTTP | `codigo` | Qué entiende NÚCLEO |
|---|---|---|
| 400, 413, 422 | `pedido_invalido` | El pedido no cumple el contrato (error de programa: se registra) |
| 401, 403 | `llave_invalida` | La llave no sirve: se le pide al dueño revisarla |
| 402, o 429 con `sin_cupo` | `sin_cupo` | El negocio agotó su cupo: sigue sin IA |
| 429, 503 | `ocupado` | Atendiendo a otros: sigue sin IA y reintenta más tarde. Puede traer `Retry-After` |
| 426 | `contrato_no_soportado` | El servidor no habla la versión 1: hay que actualizar NÚCLEO |
| otros | `interno` | Falla del servidor: sigue sin IA |

## 4. La ficha (`contexto`)

Como el servidor no guarda nada, NÚCLEO envía en cada pedido lo mínimo que la tarea necesita, en
`contexto`. Hasta 12.000 caracteres; todas las partes son opcionales.

| Parte | Contenido | Nota |
|---|---|---|
| `empresa` | nombre, rubro, tono, horario, despacho, pagos | Lo que el negocio dice de sí mismo |
| `cliente` | nombre, comuna, condición | Solo si NÚCLEO ya lo conoce |
| `productos` | lista de `{ sku, nombre, unidad }` | **Sin precios.** Un `sku` de la respuesta que no esté aquí se descarta |
| `pedido` | número, estado, documento, envío | Solo si el mensaje es de un pedido |

Antes de enviar, NÚCLEO tapa números de tarjeta (`[tarjeta]`) y claves escritas en el texto
(`clave: [oculto]`), y recorta lo largo (`"truncado": true`).

## 5. Caminos

### `GET /ia/salud`

Sin cuerpo. Responde con la forma común y este `resultado`:

| Campo | Tipo | Regla |
|---|---|---|
| `estado` | texto | `ok` o `degradado` |
| `contratos` | lista de enteros | Debe incluir `1` |
| `llave` | texto | `valida`, `invalida` o `ausente` |
| `version`, `modelos`, `cola.vivo`, `cola.lote` | — | Informativos |

### `POST /ia/clasificar` — de qué trata un mensaje

Pedido: `canal` (`correo`, `whatsapp`, `web`, `otro`), `asunto`, `texto`, `es_cliente` (sí, no o nulo),
`categorias` (la lista válida) y `contexto`.

| Campo del resultado | Tipo | Regla |
|---|---|---|
| `categoria` | texto, obligatorio | Una de: `cotizacion`, `pedido`, `pago`, `estado_pedido`, `consulta_producto`, `factura`, `soporte`, `reclamo`, `proveedor`, `spam`, `otro`, `documento` (pide que le manden una ficha, un certificado, los datos para transferir), `cierre` (agradece o confirma) |
| `confianza` | número, obligatorio | Entre 0 y 1 |
| `urgencia` | texto | `alta`, `normal` (si falta) o `baja` |
| `proceso` | entero o nulo | Proceso de NÚCLEO que corresponde, de 1 a 19 |
| `motivo` | texto | Hasta 300 caracteres, para la persona |

### `POST /ia/extraer` — texto libre a datos con forma

Pedido: `tipo` (`cotizacion`, `pedido`, `correccion`, `datos_cliente`, `despacho`), `texto` y `contexto`.
El resultado tiene siempre la misma forma; se llena lo que corresponda al tipo.

| Campo del resultado | Contenido | Lo que hace NÚCLEO |
|---|---|---|
| `lineas` | `{ descripcion, cantidad, sku, unidad }`, hasta 100 | Descarta la línea sin descripción o con cantidad que no sea mayor que cero. Quita el `sku` que no venga en `contexto.productos` |
| `cliente` | `nombre`, `rut`, `giro`, `direccion`, `comuna`, `correo`, `telefono` | Quita el RUT cuyo dígito verificador no corresponde y el correo mal formado |
| `despacho` | `destinatario`, `telefono`, `direccion`, `comuna`, `region` | — |
| `cambios` | `{ campo, linea, de, a }`; `campo` es `cantidad`, `producto`, `cliente`, `direccion`, `documento` u `otro` | Descarta el cambio con otro `campo` o sin `a` |
| `notas`, `faltantes` | Texto libre; lista de lo que hay que preguntarle al cliente | — |

**Nunca precios.** `precio`, `total`, `neto`, `iva`, `descuento` o parecidos no se leen aunque vengan, y
queda un aviso en el registro para corregir el servidor.

### `POST /ia/borrador` — una respuesta por escribir

Pedido: `canal` (`correo` o `whatsapp`), `mensaje` (lo que escribió el cliente), `hilo` (hasta 6 turnos
`{ de: "cliente" | "negocio", texto }`), `intencion`, `hechos` (hasta 30 frases), `aprobadas` (hasta 5
pares `{ pregunta, respuesta }` que el negocio ya aprobó), `tono` y `contexto`.

| Campo del resultado | Tipo | Regla |
|---|---|---|
| `texto` | texto, obligatorio | De 1 a 4.000 caracteres |
| `confianza` | número, obligatorio | Entre 0 y 1 |
| `asunto` | texto | Solo correo |
| `falta` | lista | Datos que faltaron para responder bien |

El borrador **solo puede afirmar lo que viene en `hechos`**. NÚCLEO lo comprueba por programa: toda cifra
escrita como dinero o porcentaje (`$ 49.990`, `45 mil`, `10 %`, `25,98 USD`) y todo enlace del borrador
deben estar en lo que NÚCLEO envió (`hechos`, `mensaje`, `hilo`, `aprobadas`, `contexto`). La misma cifra
escrita de otra forma vale (`54990 pesos` = `$54.990`). Si algo no tiene respaldo, el borrador queda
**bloqueado**: la persona lo ve marcado y no puede enviarlo sin corregirlo. Con las
respuestas automáticas encendidas por la persona (D-AG-26), NÚCLEO puede enviar un borrador sin que ella lo
lea: solo de los temas que eligió, sin nada bloqueado ni en `falta`, y con su confianza sobre el mínimo.

### `POST /ia/sugerir_conciliacion` — elegir entre candidatos

Pedido: `movimiento` `{ fecha, monto, glosa, tipo: "abono" | "cargo" }` (monto en pesos, positivo) y
`candidatos`, de 1 a 20, `{ id, tipo, nombre, monto, fecha, referencia }`, que NÚCLEO ya encontró.

| Campo del resultado | Tipo | Regla |
|---|---|---|
| `candidato` | texto o nulo, obligatorio | El `id` de uno de los enviados, o nulo si ninguno calza. Otro valor descarta la respuesta |
| `confianza` | número, obligatorio | Entre 0 y 1 |
| `motivo` | texto | Para la persona |

NÚCLEO marca si el monto del candidato es igual al del movimiento. Registrar el cobro o el pago lo hace
la persona.

### `POST /ia/ficha_empresa` — material del negocio a su ficha

Pedido: `fuentes`, de 1 a 20, `{ tipo: "web" | "correo" | "whatsapp" | "documento" | "nota", titulo,
texto }` (40.000 caracteres en total), y `ficha_actual`. Lo que el negocio ya confirmó se conserva.

Resultado: `ficha` con `rubro`, `descripcion`, `productos_clave`, `clientes_tipo`, `tono`, `horario`,
`despacho`, `pagos`, `politicas` y `preguntas_frecuentes` (`{ pregunta, respuesta }`), y `pendientes`
(lo que no se pudo saber). La ficha se guarda en NÚCLEO, en el computador del negocio.

## 6. Cómo se prueba

| Qué | Cómo |
|---|---|
| Negocio de prueba | `tools/ia/negocio_de_prueba.json`: Ferretería El Roble SpA, inventada |
| Casos | `tools/ia/casos.json`: 19 casos inventados con lo que debe venir |
| Conjunto real de un negocio | Mismo formato, en un archivo **fuera del repositorio** (es público y ese material no se sube ni anonimizado). Se pasa como último argumento: `ia-simulada casos <archivo>` o `verificar <dirección> <archivo>` |
| Sin servidor | `cargo run -p nucleo-tools --bin ia-simulada -- casos` |
| Servidor de mentira | `cargo run -p nucleo-tools --bin ia-simulada -- servir 8787` atiende este contrato con reglas fijas |
| Servidor real | `IA_LLAVE=nia_… cargo run -p nucleo-tools --bin ia-simulada -- verificar https://servidor` dice, caso por caso, si cumple el contrato y si acierta |
| Desde el programa | Configuración → Asistente → IA de NÚCLEO → «Probar» (usa solo datos inventados) |

## 7. Lo que queda para las próximas versiones del contrato

| Tema | Entrega |
|---|---|
| Trabajo por lotes (cola nocturna): hoy cada pedido es de respuesta inmediata | 8 |
| Conversación con herramientas (`/ia/conversar`), para que el chat del asistente salga de esta IA | Después del catálogo de procesos (5) |
| Cupo y uso por negocio visibles en `/ia/salud` | 10 |

Un cambio que rompa a quien ya cumple sube la versión del contrato; agregar campos opcionales, no.
