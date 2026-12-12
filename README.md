# NÚCLEO ERP

> **Todo tu negocio. Un solo núcleo.**
> Privado. Local. Simple. — Desde tu primera venta hasta tu empresa.
> **Tu negocio. Tus datos. Tu computador.**

NÚCLEO ERP es un software de gestión **gratuito, de código abierto y local** para emprendedores,
personas con inicio de actividades y empresas chilenas. Funciona sin Internet y guarda todo cifrado
en el computador del usuario. Además de administrar el negocio (ventas, compras, inventario, dinero,
contabilidad, remuneraciones y comercio exterior), **emite documentos tributarios electrónicos
directo al SII** —facturas, boletas, notas de crédito y débito y guías de despacho— con el
certificado digital del contribuyente, que queda cifrado en su equipo. No hay un servidor de NÚCLEO
entre el negocio y el SII.

Todo lo que sale del computador es opcional y lo enciende la persona: la factura electrónica, el
correo de la empresa, las tiendas en línea, el asistente con IA y la sincronización con el celular.
El detalle está en [docs/SECURITY.md](docs/SECURITY.md) («Qué sale del computador») y, para el
público, en la página de privacidad del sitio.

| | |
|---|---|
| Estado | Versión 0.7.x, en uso diario. La facturación electrónica propia está certificada ante el SII y emite en producción; su apertura a otras empresas va por etapas. Ver [docs/ROADMAP.md](docs/ROADMAP.md) y [docs/CHANGELOG.md](docs/CHANGELOG.md). |
| Sitio | [www.nucleoerp.cl](https://www.nucleoerp.cl) (`apps/web`) |
| Plataforma | Windows 10/11 x64 (macOS y Linux más adelante) |
| Licencia | [AGPL-3.0-or-later](LICENSE) · © 2026 FAVOR SpA |
| Modelo | El programa de escritorio es gratis, sin licencias ni activación. Los servicios de pago (facturación electrónica e IA) y la app del celular se describen en el sitio. |
| Contribuir | [CONTRIBUTING.md](CONTRIBUTING.md) · requiere aceptar el [CLA](CLA.md) |

> **Este repositorio es público.** No se suben certificados, folios, bases, respaldos ni datos de
> ningún negocio, tampoco anonimizados. Los datos de prueba son inventados. `tools/check_privado.py`
> lo revisa en cada cambio.

## Documentos del proyecto

| Documento | Contenido |
|---|---|
| [docs/01_VISION_PRODUCTO.md](docs/01_VISION_PRODUCTO.md) | Visión oficial del producto (documento rector) |
| [docs/02_INTELIGENCIA_COMERCIAL.md](docs/02_INTELIGENCIA_COMERCIAL.md) | Especificación de inteligencia comercial |
| [docs/00_BLUEPRINT_MAESTRO.md](docs/00_BLUEPRINT_MAESTRO.md) | Blueprint Maestro v1.0 (aprobado) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Arquitectura y estructura del código |
| [docs/DATABASE.md](docs/DATABASE.md) | Base de datos, migraciones y reglas |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Registro de decisiones (ADR) y dependencias |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Fases y estado |
| [docs/SECURITY.md](docs/SECURITY.md) | Cifrado, claves, respaldos, auditoría y qué sale del computador |
| [docs/SII_FACTURACION_PROPIA.md](docs/SII_FACTURACION_PROPIA.md) | Facturación electrónica propia ante el SII |
| [docs/ASISTENTE.md](docs/ASISTENTE.md) · [docs/ia/contrato_api.md](docs/ia/contrato_api.md) | Asistente e IA de NÚCLEO: qué hace y contrato con su servidor |
| [docs/recetas/](docs/recetas) | Procedimientos paso a paso (facturar, cobrar, despachar, certificar) |
| [docs/TESTING.md](docs/TESTING.md) | Estrategia y cómo ejecutar las pruebas |
| [docs/TAX_RULES.md](docs/TAX_RULES.md) · [docs/COMEX_RULES.md](docs/COMEX_RULES.md) | Política de normativa versionada |
| [docs/WEB.md](docs/WEB.md) | Sitio web, DNS y publicación de descargas |
| [docs/CHANGELOG.md](docs/CHANGELOG.md) | Cambios por versión |

## Estructura

```
crates/nucleo-domain   cálculos puros: dinero, RUT, totales, inventario, estados de venta
crates/nucleo-rules    normativa versionada con vigencia y fuente obligatoria
crates/nucleo-db       SQLite + SQLCipher, migraciones, auditoría encadenada, búsqueda FTS5
crates/nucleo-io       formato de respaldo .erpbackup
crates/nucleo-dte      documentos tributarios electrónicos: armado, timbre y firma (sin red)
crates/nucleo-app      casos de uso: ventas, compras, inventario, dinero, SII, correo, agente e IA
apps/desktop           aplicación de escritorio (Tauri 2 + React + TypeScript)
apps/web               sitio www.nucleoerp.cl (estático, sin rastreadores)
tools/nucleo-tools     seed (datos masivos), bench (rendimiento), rules (firma de normativa),
                       ia-simulada (servidor de IA de mentira y verificador del contrato)
tools/ia               negocio inventado y casos de prueba de la IA
docs/                  documentación, decisiones y recetas
```

## Desarrollo

Requisitos en Windows: [Rust](https://rustup.rs) (la versión exacta la fija `rust-toolchain.toml`),
Node.js 22+, pnpm 10+, *Build Tools for Visual Studio* (C++) y Strawberry Perl (lo usa la compilación
de OpenSSL que incluye SQLCipher). WebView2 viene con Windows 11.

```bash
# Pruebas de toda la lógica (Rust)
cargo test --workspace

# Aplicación de escritorio en modo desarrollo
cd apps/desktop
pnpm install
pnpm tauri dev

# Instalador Windows (NSIS)
pnpm tauri build
```

La integración continua (`.github/workflows/ci.yml`) compila, prueba y genera `NucleoERPSetup.exe`
en Windows en cada cambio.

## Principios que el código debe respetar

1. Local primero: el negocio funciona completo sin Internet y con todas las conexiones apagadas.
2. Emitir ante el SII es irreversible: lo confirma la persona, documento por documento, y las pruebas
   no envían documentos, correos, mensajes ni pagos reales.
3. Ningún valor normativo (tasas, topes, tablas) escrito en el código: todo viene de `nucleo-rules` con fuente.
4. Dinero como enteros en unidad mínima y decimales exactos; nunca `f64`.
5. Todo cambio de datos ocurre en una transacción que incluye su registro de auditoría.
6. Cero telemetría. Toda conexión saliente es opcional, explícita y envía solo lo necesario.
7. Los secretos (certificado, claves, llaves) quedan cifrados en el equipo y no llegan a ningún modelo de IA.
8. La IA propone; NÚCLEO valida y la persona decide. La IA no pone precios, no decide datos
   tributarios y no mueve dinero.
