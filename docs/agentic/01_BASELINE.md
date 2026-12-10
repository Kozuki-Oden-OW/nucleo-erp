# Fase 0 — Línea base

**Fecha:** 10-12-2026 · **Commit:** `3a15df7` (`main` = `origin/main`)

Estos son los resultados medidos antes de tocar nada. Cada fase posterior se compara contra
ellos: ninguna puede bajar un número de «aprobadas» ni agregar una falla.

## 1. Entorno de la medición

| Elemento | Valor |
|---|---|
| Sistema | Linux x86_64 (contenedor de trabajo). No es Windows |
| Rust | rustc 1.97.0, cargo 1.97.0 (igual a `rust-toolchain.toml`) |
| Node y pnpm | Node 22.23.4, pnpm 10.28.0 |
| Variables | `CARGO_INCREMENTAL=0`, `TZ=UTC` |
| Dependencias | 536 crates en `Cargo.lock` |

## 2. Resultados

| Comprobación | Comando | Resultado |
|---|---|---|
| Formato | `cargo fmt --all --check` | Aprobado |
| Advertencias | `cargo clippy --workspace --all-targets -- -D warnings` | Aprobado, 0 advertencias |
| Pruebas Rust | `cargo test --workspace` | **339 aprobadas, 0 fallas, 0 ignoradas** |
| Tipos de la interfaz | `pnpm typecheck` | Aprobado |
| Pruebas de la interfaz | `pnpm vitest run` | **174 aprobadas** en 30 archivos |
| Compilación de la interfaz | `pnpm build` | Aprobado |
| Valores normativos en el código | `python3 tools/check_normativa.py` | Aprobado, 343 archivos |
| Modo oficina al día | `python3 tools/gen_office_dispatch.py --check` | Aprobado: 254 comandos atendidos, 89 solo en el central |
| Herramientas iguales en la extensión | `cmp` de los dos `tools.json` | Idénticos (92 herramientas) |
| Sitio web | `python3 tools/build_web.py` | Aprobado, 18 páginas |
| Dependencias de la interfaz | `pnpm audit --prod` | Sin vulnerabilidades |
| Dependencias de desarrollo | `pnpm audit` | 6 avisos, todos de Vite 8.3.2 |
| Dependencias Rust | `cargo audit` 0.23.0 | **12 avisos y 9 advertencias** (ver H-12) |

## 3. Pruebas Rust por crate

| Crate | Aprobadas |
|---|---|
| `nucleo-app` | 179 (55 unitarias y 124 de integración en 36 archivos) |
| `nucleo-domain` | 57 (50 unitarias y 7 de casos de referencia) |
| `nucleo-db` | 37 (30 unitarias y 7 de esquema) |
| `nucleo-dte` | 22 (9 unitarias y 13 de firma) |
| `nucleo-desktop` | 19 (contrato de IPC con el runtime simulado de Tauri) |
| `nucleo-io` | 14 |
| `nucleo-rules` | 10 |
| `nucleo-tools` | 1 |
| **Total** | **339** |

Pruebas que ya cubren lo agéntico:

| Archivo | Pruebas | Qué comprueba |
|---|---|---|
| `tests/asistente.rs` | 6 | La llave no vuelve y solo la guarda la persona; modelo y caché; gasto y tope; errores de la API; datos del día; personalidad |
| `tests/cobranza.rs` | 6 | Ronda, frecuencia, topes y envío |
| `tests/correo.rs` | 6 | Envío, registro y permiso del agente |
| `tests/whatsapp.rs` | 4 | Puente y permiso del agente |
| `tests/navegador.rs` | 5 | Sitios permitidos, accesos y lectores |
| `tests/accesos.rs` | 2 | Gestor de contraseñas |
| `agent/tools.test.ts` | 39 | Herramientas contra el backend de demostración |
| `assistant/loop.test.ts` | 11 | Ciclo del asistente, confirmaciones y tope de pasos |

## 4. Lo que no existe todavía como prueba

Esto es lo que el conjunto de evaluación de 500 casos tiene que cubrir, y hoy no tiene ninguna
prueba:

- Aislamiento entre empresas por el camino del agente.
- Nivel del agente verificado en el backend (hoy solo en la interfaz).
- Inyección de instrucciones desde correos, páginas o documentos.
- Recuperación de una tarea interrumpida.
- Idempotencia de operaciones externas tras una caída.
- Presupuesto con varias tareas a la vez.
- Flujo completo con un proveedor de IA simulado.

## 5. Lo que no se pudo medir

| Comprobación | Estado | Motivo |
|---|---|---|
| `pnpm tauri build` (instalador) | No ejecutada | Requiere Windows. La CI lo construye en cada subida |
| Pruebas en Windows con SQLCipher | No ejecutada aquí | Las corre la CI (`windows-latest`) |
| Rendimiento con volumen | No ejecutada | Existe `nucleo-tools bench`; se medirá en la Fase 9 |
| Costo real de IA | Sin datos | En Data Logger el asistente interno está sin conectar: 0 llamadas en 2026-12 |

## 6. Costo de IA de referencia

- Asistente interno: US$0 en 2026-12 (sin llave conectada).
- Claude por la extensión: se usa a diario, pero se paga en la suscripción de Claude del dueño y
  NÚCLEO no lo mide.
- Precios por defecto en el código, comprobados contra la documentación oficial de Anthropic
  el 10-12-2026: Haiku 5.5 a US$0,10 de entrada y US$0,50 de salida por millón de tokens; Sonnet
  5.5 a US$2 y US$10. Haiku 5.5 sube a US$0,50 y US$2,50 cuando el pedido supera 100.000 tokens,
  y eso el medidor no lo considera (H-13).

Fuentes: https://platform.claude.com/docs/en/models/overview y
https://platform.claude.com/docs/en/about-claude/pricing

## 7. Cómo repetir la medición

```
export CARGO_INCREMENTAL=0 TZ=UTC
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd apps/desktop && pnpm typecheck && pnpm vitest run && pnpm build && cd ../..
python3 tools/check_normativa.py
python3 tools/gen_office_dispatch.py --check
cmp apps/desktop/src/agent/tools.json tools/claude-extension/server/tools.json
cargo audit
cd apps/desktop && pnpm audit --prod
```

`TZ=UTC` importa: la CI corre en UTC y una prueba ya falló una vez por depender de la fecha local.
