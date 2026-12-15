# NÚCLEO ERP — Modo oficina: varios computadores en la misma red

> Estado: **disponible** desde el 04-12-2026 (D-OFICINA-01). Sin internet y sin servidor de NÚCLEO.

## 1. Qué es

Un negocio tiene **un computador central**: ahí está la base de datos cifrada, los folios del SII y
el certificado digital. Otros computadores de la **misma red de la oficina** (WiFi o cable) trabajan
**conectados al central**: ven y usan el mismo negocio, al mismo tiempo, cada persona con su usuario.

- Nada se copia ni se sincroniza: cada operación (crear una venta, emitir una factura, registrar un
  cobro) viaja cifrada al central, que la hace en su base y responde.
- Los folios nunca se duplican, porque solo el central numera y timbra.
- Cada persona opera con **sus permisos** y queda con **su nombre** en la auditoría.
- La conexión no sale de la red local. Ningún dato pasa por internet ni por NÚCLEO.

## 2. Qué se necesita

1. NÚCLEO instalado en el central y en el otro computador, **en la misma versión**.
2. Los dos computadores en la misma red de la oficina.
3. El negocio con **inicio de sesión activado**: cada persona con su usuario y contraseña
   (Configuración → Usuarios y roles). El dueño también debe tener contraseña.
4. El central **encendido y con NÚCLEO abierto** en el negocio mientras los demás trabajan.

## 3. Procedimiento

### En el computador central (una vez por cada computador nuevo)

1. Configuración → **Usuarios y roles** → «Nuevo usuario»: nombre, usuario, contraseña y rol (por
   ejemplo *Ventas*). Ponle contraseña también al dueño.
2. Configuración → **Celular y oficina** → **«Conectar un computador»**. Aparece un código de 8 grupos
   de 4 letras que vale 10 minutos y sirve una sola vez. No lo compartas por escrito con terceros:
   quien lo use queda conectado al negocio.
3. La primera vez, Windows pregunta si permite a NÚCLEO en **redes privadas**: acepta.

### En el otro computador

1. Instala NÚCLEO (el mismo instalador).
2. Elige **«Conectarme a NÚCLEO de la oficina»**:
   - si el computador no tiene negocios propios, está en la primera pantalla;
   - si ya tiene uno (por ejemplo otra empresa del dueño), abre el **selector de empresa** arriba a la
     izquierda (el nombre del negocio) y elige la opción al final del menú; si ese negocio pide
     contraseña, el enlace está también bajo el formulario de inicio de sesión.
3. Escribe el código del central y un nombre para este computador (por ejemplo «Computador de
   ventas») y pulsa **Conectar**. Queda recordado: no hay que repetirlo.
4. Cada vez: escribe tu **usuario y contraseña** y pulsa **Entrar**.

Para salir, usa «Cerrar sesión» como siempre. La pantalla también se bloquea sola por inactividad
si el negocio lo tiene configurado.

### Quitar un computador

En el central: Configuración → Celular y oficina → ícono de basurero en la fila del computador →
«Quitar dispositivo». Deja de poder trabajar **de inmediato** y su llave se borra. Para volver a
usarlo hay que conectarlo con un código nuevo.

## 4. Qué se hace solo en el central

Desde otro computador se puede cotizar, vender, emitir y enviar documentos al SII, cobrar, comprar,
manejar inventario, envíos, clientes, productos, reportes, impuestos y remuneraciones, según los
permisos de cada usuario. Se quedan **en el central**:

| Tarea | Por qué |
|---|---|
| Navegador de NÚCLEO (SII, banco, courier) y accesos con claves de sitios | Las sesiones y claves guardadas son del central |
| Asistente con IA y acceso de Claude | Usan la llave y la configuración del central |
| Respaldos y restauración | Los archivos quedan en el disco del central |
| Cargar certificado, folios (CAF) y otros archivos | Los archivos del otro computador no viajan a la oficina |
| Conectar correo, tienda, Mercado Libre, WhatsApp | Guardan claves en el central |
| Emparejar celulares y computadores | Lo autoriza el dueño en el central |

Si alguien intenta una de estas tareas desde otro computador, NÚCLEO responde «Esto se hace en el
computador central».

**Firma de documentos tributarios:** las facturas que se emiten desde otro computador las firma el
certificado cargado en el central. Si otra persona va a emitir con regularidad, lo recomendable es
que tenga su propio certificado digital y que el representante la registre en el SII como usuario
autorizado de la empresa para firmar.

## 5. Problemas frecuentes

| Mensaje | Qué hacer |
|---|---|
| «No se pudo conectar con el computador central» | Revisa que el central esté encendido, con NÚCLEO abierto en el negocio y en la misma red. Si cambió de red o de dirección, quita el computador y conéctalo de nuevo con un código |
| «La sesión con el computador central se cerró» | NÚCLEO se reinició en el central o te quitaron el acceso: entra de nuevo con tu usuario |
| «El computador central ya no reconoce a este computador» | Lo quitaron de la lista: conéctalo de nuevo con un código |
| «Para entrar desde otro computador, el negocio debe tener inicio de sesión» | En el central, pon contraseña a cada usuario |
| «No hay un emparejamiento abierto o el código venció» | Genera otro código en el central |
| En Configuración → Claude aparece «El acceso de Claude se activa en el computador central» | Es lo esperado en un computador conectado a la oficina: Claude solo se conecta en el central. Quien necesite trabajar con Claude lo hace ahí |

## 6. Cómo está hecho

- **Canal:** el mismo de los celulares (D-SYNC-06): código de un solo uso, llave de 32 bytes por
  equipo, X25519 + HKDF-SHA256 y ChaCha20-Poly1305 por mensaje. Modo `office` en `sync_net`:
  `Login` → `LoggedIn` (credencial de sesión en memoria del central) y `Call {cmd, args}` → `Done` o
  `Failed {code, message}`. Una conexión por operación, cada una en su hilo; espera hasta 3 minutos.
- **Central (`office.rs`, `OfficeHost`):** comprueba usuario y contraseña con
  `CompanySession::office_login` (mismos intentos fallidos y bloqueo que el inicio normal; la
  auditoría anota el computador). Cada operación relee el usuario (`office_actor`) y se ejecuta con
  `auth::act_as`, que fija quién opera **solo en ese hilo**: el central sigue con su propio usuario.
- **Despachador (`office_dispatch.rs`):** generado por `tools/gen_office_dispatch.py` desde la lista
  `generate_handler!`; llama a los mismos comandos de Tauri con los mismos datos (camelCase) que envía
  `src/data/tauri.ts`. La lista de lo que no se atiende está en el script; CI verifica que el archivo
  esté al día.
- **Otro computador (`OfficeClient`):** guarda la dirección del central en
  `%LOCALAPPDATA%\NucleoERP\oficina.json` y la llave en el almacén seguro de Windows. La interfaz,
  en modo oficina, pasa cada operación por `office_call`.
- **Pruebas:** `crates/nucleo-app/tests/oficina.rs` (servidor real en 127.0.0.1: emparejar, entrar,
  permisos, auditoría, quitar) y `ipc_tests::el_despachador_de_la_oficina_usa_los_mismos_comandos`.
