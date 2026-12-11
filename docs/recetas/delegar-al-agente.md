# Receta: decidir qué puede hacer el agente en tu nombre

> Estado: disponible desde la versión con la migración 62 (10-12-2026). Aplica a Claude (por la
> extensión) y al asistente de NÚCLEO por igual.

**Idea central:** el agente no tiene usuario ni contraseña. Trabaja con la sesión de quien tiene
NÚCLEO abierto, y solo dentro de lo que el negocio le prestó. Nunca puede más que esa persona.

```
lo que puede el agente = lo que puede tu usuario ∩ lo que le prestas ∩ el nivel de acceso ∩ la herramienta
```

## Primero: a qué negocio

El permiso de Claude y su nivel son **de cada negocio**. Se fijan con ese negocio abierto, en
Configuración → Claude (la tarjeta dice «Claude en <nombre del negocio>»). Darle acceso en Data Logger
no se lo da en otro negocio del mismo computador, y un negocio nuevo parte sin acceso.

## Dónde

**Configuración → Claude → «Lo que el agente puede hacer en tu nombre».** La cambia un usuario con
permiso de gestionar usuarios (Dueño o Administrador). El agente no puede tocarla: la pantalla está
reservada a la persona y el programa lo rechaza aunque lo intente.

## Qué se decide

| Parte | Para qué sirve | Si no la tocas |
|---|---|---|
| **Vale hasta** | Prestarle el acceso por un tiempo (un reemplazo, una prueba). Ese día todavía vale; al siguiente el agente no puede hacer nada hasta que una persona la renueve | Sin vencimiento |
| **Tope por venta o documento tributario** | Lo máximo, en pesos, que el agente puede confirmar como venta o timbrar (factura, boleta, guía o nota). Lo que lo supere lo haces tú | Sin tope |
| **Tope por cobro** | Lo máximo que puede registrar como pago recibido, también al conciliar el banco | Sin tope |
| **Tope por gasto o pago** | Lo máximo que puede registrar como gasto, o como pago de un gasto, una compra o un costo de importación | Sin tope |
| **Permisos que se le prestan** | «Todo lo que puede el usuario» o «Solo lo que marque». Lo que no marques, el agente no lo hace **ni lo ve** | Todo lo del usuario |

- Un tope en **$0** significa «el agente no hace esa operación».
- **Los topes y la lista no te limitan a ti**: solo rigen cuando lo pide el agente.
- **Gestionar usuarios** y **restaurar respaldos** no se prestan nunca.

## Ejemplos

| Quiero que… | Cómo |
|---|---|
| Claude prepare todo pero yo confirme las ventas grandes | Tope por venta: por ejemplo $1.000.000 |
| Claude no vea costos ni márgenes | «Solo lo que marque» y desmarcar **Ver costos, márgenes y utilidad** |
| Claude no registre cobros | Tope por cobro en $0, o desmarcar **Registrar cobros y abonos** |
| Prestarle el acceso solo esta semana | «Vale hasta»: el viernes |
| Cortarle todo de inmediato | Apagar «Permitir que Claude use este negocio» (arriba en la misma pantalla) o «Detener» en el aviso |

## Qué pasa cuando el agente topa con un límite

NÚCLEO no ejecuta la operación y le responde el motivo: «el agente no tiene delegado…», «supera el
tope delegado al agente para ventas y documentos tributarios ($1.000.000 por operación; esta es de
$1.664.209)» o «la delegación al agente venció el …». El agente te lo dice y esa operación la haces
tú en NÚCLEO, o cambias la delegación. El intento queda en **Actividad del agente** (los vencimientos,
como «Denegada»).

## Qué queda anotado

- Cada cambio de la delegación, en la auditoría (Configuración → Seguridad y auditoría), con quién
  lo hizo y el antes y el después.
- Cada cosa que hace el agente, con tu usuario y la marca «(Claude)».

## Límites de hoy

- La delegación es una por negocio: rige igual para todos los usuarios y para Claude y el asistente.
- Los topes son por operación; no hay todavía un tope acumulado por día.
- Si tú haces algo en NÚCLEO en el mismo instante en que el agente está ejecutando una herramienta,
  NÚCLEO puede tratarlo como del agente. Vuelve a intentarlo.
