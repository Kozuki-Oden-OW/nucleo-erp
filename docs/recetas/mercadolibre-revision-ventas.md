# Receta: revisar las ventas de Mercado Libre (portal de vendedores)

> Estado: recorrida a mano con la sesión del colaborador de solo lectura el 23-11-2026 (Data Logger).
> Es la base de la receta del robot / extensión de Chrome (docs/INTEGRACIONES.md I7, docs/AGENTE_CLAUDE.md §7).

**Regla del dueño:** el listado no basta. Hay que abrir el **detalle de cada venta**: ahí están los datos
del cliente, si pide factura y la factura que ya se subió al portal.

**Regla del dueño (21-12-2026): ventas Full = nada que hacer.** Solo se facturan y se envían las ventas
normales (las que despacha Data Logger). Si la venta dice «envío FULL» / «Procesando en la bodega», la
maneja Mercado Libre: no se registra en NÚCLEO, no se factura, no se despacha y no va en los pendientes.
Si una quedó registrada, NÚCLEO la reconoce (envío «Mercado Libre Full») y no pide su boleta ni sus series.
Una compra por Mercado Libre es siempre una venta aparte de cualquier orden de compra que el mismo
cliente mande por correo.

## Dónde

| Qué | Dirección |
|---|---|
| Listado (últimos 2 meses, sin el filtro «Envíos de hoy») | `https://vendedores.mercadolibre.cl/ventas/omni/listado?filters=&subFilters=&search=&limit=50&offset=0&startPeriod=WITH_DATE_CLOSED_2M_OLD` |
| Detalle de una venta | `https://www.mercadolibre.cl/ventas/<n.º de venta>/detalle` |

El listado parte filtrado en «Envíos de hoy»: sin quitar ese filtro solo se ven las ventas por despachar.
Algunas filas del listado dicen «No pudimos mostrar la información de esta venta»; el detalle sí la trae.

## Qué leer en el detalle

| Sección | Dato | Para qué |
|---|---|---|
| Encabezado | N.º de venta, n.º de envío, fecha y hora, reputación | Identificar la venta (referencia «ML» en NÚCLEO) |
| Comprador | Nombre, apodo, RUT, «Negocio» si es empresa, mensajes nuevos | Cliente; avisar si hay mensajes sin leer |
| Estado | Por despachar (con hora límite), en camino, entregado y fecha; reclamo o mediación y cómo terminó | Qué despachar hoy; qué ventas tienen reembolso |
| Productos | Título, SKU, precio, unidades (una venta puede traer varios paquetes o productos) | Líneas de la venta; el SKU calza con el producto de NÚCLEO |
| Datos del envío | Tipo de envío, dirección, referencia, comuna, región, código de seguimiento | Envío en NÚCLEO |
| Datos para su recibo de cobro | Persona: nombre completo, RUT, dirección. Empresa: **razón social, RUT, dirección y giro comercial** | Receptor de la factura |
| Facturas | Archivo subido y fecha (p. ej. `514-dl.pdf` = factura N° 514), o «Adjuntar factura» si no hay ninguna. Si la sección no aparece, la venta va con boleta | Saber si ya se facturó y con qué folio |
| Cobro | N.º de cobro, precio, cargos por venta, envíos, anulaciones, total; si el dinero ya está disponible | Cuadrar el depósito de Mercado Pago |

El RUT viene sin puntos ni guion (`702222265` = 70.222.226-5).

## Mensajes de la venta

`https://vendedores.mercadolibre.cl/ventas/nueva/mensajeria/<n.º de venta>` (o «Ver mensajes» en el detalle).
Se leen **todos** los de las ventas con mensajes, no solo los nuevos: ahí el comprador pide boleta o
factura, entrega otros datos de facturación (otra razón social o RUT que los del portal) o reclama.

- Abrir la conversación la marca como leída. Después de leer se presiona **«Marcar como no leído»** para
  que el dueño conserve el aviso.
- No se responde ningún mensaje sin que el dueño lo pida. La factura sí se adjunta (ver «Adjuntar la factura»).
- Lo aprendido el 23-11-2026: las facturas que se suben tarde terminan en reclamo y «reputación afectada»
  (dos casos). Conviene facturar y adjuntar el mismo día de la venta.

## Lo que deja cada venta

Con los montos de la sección «Cobro» (pesos con IVA):

```
recibido en Mercado Pago = precio − cargos por venta − envíos − anulaciones
IVA de la venta          = precio × tasa ÷ (1 + tasa)        (tasa de IVA de la empresa en NÚCLEO)
queda antes del costo    = recibido − IVA de la venta
ganancia                 = queda antes del costo − costo de los productos (costo en NÚCLEO)
```

- Los cargos y envíos que cobra Mercado Libre traen su propia factura: su IVA es crédito fiscal y baja el
  IVA a pagar. Se confirma en «Facturación» del portal antes de contarlo.
- El envío se cobra **por unidad** en los productos bajo cierto precio (40 unidades = 40 envíos): en
  ventas de muchas unidades es el cargo que más pesa. Revisarlo siempre.
- Una venta con reembolso parcial trae «Anulaciones»: se informa aparte.

## Qué informar

1. **Por despachar hoy**, con la hora límite y si la etiqueta ya está impresa.
2. **Con factura subida:** folio, cliente, RUT, producto y total (se cruza con la factura en NÚCLEO).
3. **Empresas sin factura subida** (traen razón social y giro): candidatas a facturar.
4. **Personas con «Adjuntar factura» sin archivo** y ventas con boleta.
5. Reclamos, reembolsos (monto anulado) y **qué pide cada comprador en los mensajes** (factura o boleta
   pendiente, datos de facturación distintos a los del portal).
6. Lo que deja cada venta y el total del período: precio, comisión, envío, recibido, IVA y lo que queda;
   con el costo de NÚCLEO, la ganancia.
7. Cruce con NÚCLEO: qué ventas ya están (por la referencia ML o el folio de la factura) y cuáles faltan.

## Registrar en NÚCLEO

Con la herramienta `registrar_ventas_mercadolibre` (una llamada con todas las ventas leídas):

| Venta | Cómo se registra |
|---|---|
| Con factura subida (`514-dl.pdf`) | `factura: "514"`: se enlaza a la venta FE-514 que ya está en NÚCLEO. No crea otra venta |
| Por despachar o despachada después del último conteo de stock, sin factura | `descontar_stock: true`: venta al contado que descuenta stock; con razón social queda «por facturar» |
| Antigua, sin factura | Sin `factura` ni `descontar_stock`: queda «por revisar» (falta su boleta o factura) |

- **Despacho.** En cada venta va `despacho: {estado, full, seguimiento, comuna}` con lo que muestra el
  portal (`por_despachar`, `en_camino`, `entregado`, `no_entregado`). El envío queda creado y unido a la
  venta, y la Mesa no pide despachar lo que ya salió. Repetir una venta registrada solo actualiza esto.
- **Código que NÚCLEO no conoce.** La venta queda «por revisar». `equivalencias_mercadolibre` muestra cuál
  falta; con `guardar: [{codigo, producto}]` queda enlazado para siempre y la venta se registra otra vez.
- **Total.** La venta suma exactamente lo que pagó el comprador.
- **Canceladas.** NÚCLEO avisa y no toca el stock: si el producto no salió, se anula la venta.

Decisiones del dueño (Data Logger, 23-11-2026): se descuenta stock **solo de lo despachado desde el
23-11-2026** (el stock de NÚCLEO ya refleja lo anterior) y el «RC-5+» de Mercado Libre (SKU
EFI255100000, con o sin sonda) es el producto **P-00004** de NÚCLEO. Los demás: Tlog-10E = P-00001,
RC-51H = P-00011, GSP-6 Pro = P-00003, RCW-800 THE = P-00007.

## Adjuntar la factura a la venta

Decisión del dueño (Data Logger, 10-12-2026): toda factura de una venta de Mercado Libre **se adjunta a su
venta en el portal** apenas el SII la acepta. No hace falta volver a preguntarlo.

1. La factura tiene que estar **aceptada** por el SII (`listar_documentos_sii`).
2. `web_subir` con `carpeta: "sii"` toma el PDF de la carpeta de facturas de Configuración → Facturación
   SII (donde NÚCLEO guarda solo lo que el SII acepta). Se adjunta solo el ejemplar tributario,
   `33-<folio>.pdf`, no el cedible.
3. Detalle de la venta → **«Más acciones»** → Facturas → **«Adjuntar factura»**. Al abrir «Más acciones»
   aparecen también los «Datos para su recibo de cobro» cuando el detalle los mostraba vacíos.
4. La página «Adjunta el comprobante» muestra otro número de venta (el del paquete): se confirma por
   **nombre, RUT, unidades y monto total bruto**, que tienen que calzar con la factura.
5. `web_subir` en el campo «Seleccionar archivos» (1 archivo .pdf o .xml, máximo 1 MB), comprobar que la
   página muestra el nombre del archivo y pulsar **«Adjuntar factura»**.
6. Queda hecho cuando la página dice **«¡Factura informada con éxito!»**. El comprador la descarga desde
   el detalle de su compra: no hace falta escribirle.

## Límites

- Sesión de **colaborador**: se usa para leer y para adjuntar facturas. No se responde mensajes, no se imprime ni se cambia nada (salvo
  volver a marcar como no leído lo que se abrió y adjuntar la factura de cada venta) ni se aceptan cookies opcionales sin que el dueño lo pida.
- La clave del colaborador no la escribe el asistente: la sesión la inicia la persona o NÚCLEO con su
  autorización (Configuración → Integraciones → Accesos).
