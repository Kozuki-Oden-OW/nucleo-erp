# Receta: otro computador de la oficina — actualizar la versión y usar Claude

> Para las personas (no es un flujo del asistente). Detalle técnico: `docs/OFICINA.md`,
> D-OFICINA-02 y D-OFICINA-03.

## Antes de empezar

- El **computador central** (el del dueño) encendido, con NÚCLEO abierto en el negocio.
- El otro computador ya conectado a la oficina (se hizo una vez, con el código del central).
- La primera vez que se usa esta receta, los dos computadores necesitan tener instalada una versión
  de NÚCLEO que ya traiga el botón de actualizar. Esa vez se instala con `NucleoERPSetup.exe` en
  ambos; desde ahí el otro computador se actualiza solo con el botón.

## A. Actualizar el otro computador cuando el dueño actualizó el suyo

1. El dueño instala la versión nueva en el central y abre NÚCLEO en el negocio.
2. En el otro computador abre NÚCLEO. Aparece **«El computador central tiene otra versión de
   NÚCLEO»** (en la pantalla de entrada o, ya dentro, abajo a la derecha).
3. Pulsa **«Actualizar a la versión del central»** y espera la barra (menos de un minuto).
4. Pulsa **«Reabrir NÚCLEO ahora»** y entra con tu usuario.

Si no aparece el aviso: revisa que el central esté encendido y con NÚCLEO abierto. Si dice que el
central «todavía no permite» esto, falta actualizar primero el central.

**Si dice «No se pudo quitar la copia anterior (Acceso denegado)»**: esa versión de NÚCLEO no puede
apartar la copia anterior mientras Claude la usa. Cierra Claude por completo (ícono junto al reloj →
Salir) o reinicia el computador, abre NÚCLEO y pulsa el botón otra vez. Pasa una sola vez: desde la
versión siguiente NÚCLEO lo resuelve solo.

## B. Conectar Claude en el otro computador

1. **En el central**, el dueño revisa Configuración → Claude: «Permitir que Claude use este negocio»
   activado y el nivel que quiere (Solo ver, Crear borradores o Acceso completo).
2. **En el otro computador**, con la app de Claude instalada y la sesión de la persona iniciada:
   Configuración → Claude → activa **«Permitir que Claude use NÚCLEO en este computador»**.
3. Pulsa **«Instalar en Claude»**. NÚCLEO se conecta solo; si Claude estaba abierto, pulsa
   «Reiniciar Claude ahora». Espera el aviso «Listo: Claude ya ve a NÚCLEO».
4. En Claude, pide algo: «En NÚCLEO, muéstrame el resumen de mi negocio».

**Al actualizar NÚCLEO** no hay que instalar nada en Claude: ciérralo por completo y ábrelo de nuevo.
Si la pantalla dice «NÚCLEO está dos veces en Claude», quita la extensión: en Claude, Configuración →
Extensiones → «NÚCLEO ERP» → Desinstalar.

## Qué puede y qué no puede hacer Claude desde el otro computador

- Puede lo que permita el nivel del negocio **y** los permisos del usuario que entró: ver, buscar,
  crear clientes, productos, cotizaciones y ventas, registrar cobros y gastos.
- Todo queda en la auditoría del central con el usuario y la marca «(Claude)».
- No usa el Navegador de NÚCLEO (SII, banco, Bluexpress) ni WhatsApp: eso está en el central.
- No envía documentos al SII: lo hace la persona con su clic.
- Para detenerlo: «Detener» en el aviso de arriba o apaga «Permitir que Claude use NÚCLEO en este
  computador». El dueño puede cortarlo para todos apagando el acceso del negocio en el central.
