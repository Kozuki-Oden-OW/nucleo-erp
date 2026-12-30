#!/usr/bin/env python3
"""Genera apps/desktop/src-tauri/src/office_dispatch.rs: el despachador del modo oficina.

El computador central atiende las operaciones que le pide otro computador de la red llamando a los
mismos comandos de Tauri que usa su propia interfaz (lista de `generate_handler!` en main.rs). Este
script lee esa lista y la firma de cada comando y escribe un `match` por nombre. Así ningún comando
se queda atrás ni se atiende uno que no debe: los que manejan ventanas, archivos del computador,
claves de sitios, el navegador, el asistente, los respaldos o la propia conexión quedan fuera y
responden «se hace en el computador central».

Uso:  python3 tools/gen_office_dispatch.py          (escribe el archivo)
      python3 tools/gen_office_dispatch.py --check  (falla si el archivo no está al día; lo usa CI)
"""
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "apps/desktop/src-tauri/src"
OUT = SRC / "office_dispatch.rs"

# Comandos que no se atienden desde otro computador, con el motivo (prefijos terminan en «_»).
EXCLUDED = {
    # La conexión, la ventana y el negocio abierto los maneja cada computador.
    "launch_company": "ventana", "open_new_window": "ventana", "set_window_title": "ventana", "window_attention": "ventana",
    "app_info": "ventana", "create_company": "negocio", "open_company": "negocio",
    "recover_key": "negocio", "login": "sesion", "logout": "sesion",
    "sync_": "conexion",
    # Respaldos y archivos del computador central.
    "create_backup": "central", "restore_backup": "central", "backup_": "central",
    # Carpetas de documentos: son archivos del disco del computador central.
    "doc_": "central",
    # Navegador, accesos con claves de sitios, asistente y tareas programadas.
    "browser_": "central", "access_": "central", "assistant_": "central", "agent_": "central", "shift_": "central",
    # IA de NÚCLEO: la llave, la conexión y la exportación quedan en el central; la bandeja se
    # atiende desde cualquier computador de la oficina.
    "ia_status": "central", "ia_save": "central", "ia_disconnect": "central", "ia_test": "central",
    "ia_ask": "central", "ia_run": "central", "auto_reply_": "central", "training_": "central", "ia_export_file": "central",
    "auto_run": "central", "signing_key_": "central",
    # Aprobaciones de lo irreversible: el aviso se muestra en el computador central.
    "approval_": "central", "approvals_": "central",
    # Conexiones con servicios que guardan claves en el central.
    "mail_setup": "central", "mail_test": "central", "woo_connect": "central",
    "wsp_": "central", "ml_connect": "central", "ml_wait": "central", "ml_finish": "central",
    "ml_disconnect": "central", "woo_disconnect": "central", "sii_save_setup": "central",
    "save_access": "central", "save_signing_key": "central", "delete_signing_key": "central",
    "office_": "conexion", "mail_save": "central", "mail_disconnect": "central", "ml_save_app": "central",
}

STATE_RE = re.compile(r"^State<'_,\s*(?:crate::commands::)?AppState>$")


def excluded(name: str):
    for k, why in EXCLUDED.items():
        if (k.endswith("_") and name.startswith(k)) or name == k:
            return why
    return None


def handler_list():
    main = (SRC / "main.rs").read_text(encoding="utf-8")
    body = re.search(r"generate_handler!\[(.*?)\]\)", main, re.S).group(1)
    return [p.strip() for p in body.replace("\n", " ").split(",") if p.strip()]


def split_params(s: str):
    out, depth, cur = [], 0, ""
    for ch in s:
        if ch in "<([":
            depth += 1
        elif ch in ">)]":
            depth -= 1
        if ch == "," and depth == 0:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    return out


def signature(module: str, name: str):
    text = (SRC / f"{module}.rs").read_text(encoding="utf-8")
    m = re.search(
        r"#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*|///[^\n]*\n\s*)*pub\s+(async\s+)?fn\s+" + re.escape(name)
        + r"\s*(<[^>]*>)?\s*\((.*?)\)\s*(->\s*([^{]+?))?\s*(\{|where)", text, re.S)
    if not m:
        raise SystemExit(f"no encontré la firma de {module}::{name}")
    is_async, generics, params, ret = bool(m.group(1)), m.group(2), m.group(3), (m.group(5) or "()").strip()
    return is_async, generics, split_params(params), ret


def camel(s: str) -> str:
    head, *rest = s.split("_")
    return head + "".join(w[:1].upper() + w[1:] for w in rest)


def main():
    arms, skipped = [], []
    for path in handler_list():
        module, name = path.split("::")
        why = excluded(name)
        is_async, generics, params, ret = signature(module, name)
        call_args = []
        for p in params:
            pname, ptype = [x.strip() for x in p.split(":", 1)]
            pname = pname.removeprefix("mut ")
            if STATE_RE.match(ptype):
                call_args.append("app.state::<crate::commands::AppState>()")
            elif "path" in pname:
                why = why or "archivo"
            elif "State<" in ptype or "AppHandle" in ptype or "Window" in ptype or generics:
                why = why or "central"
            else:
                call_args.append(f'arg(&args, "{camel(pname)}")?')
        if why:
            skipped.append((name, why))
            continue
        call = f"crate::{module}::{name}({', '.join(call_args)})"
        if is_async:
            call = f"tauri::async_runtime::block_on({call})"
        returns_result = ret.startswith("CmdResult") or ret.startswith("Result")
        value = f"{call}?" if returns_result else call
        if ret == "()":
            arms.append(f'        "{name}" => {{\n            {value};\n            Ok(Value::Null)\n        }}')
        else:
            arms.append(f'        "{name}" => reply({value}),')
    skipped_rs = "\n".join(f'        "{n}" => "{w}",' for n, w in skipped)
    code = f'''// ARCHIVO GENERADO por tools/gen_office_dispatch.py: no se edita a mano.
// Modo oficina: el computador central atiende con sus propios comandos las operaciones que le pide
// otro computador de la red, con el usuario que entró desde allá (ver office.rs).

use crate::commands::CommandError;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tauri::{{AppHandle, Manager, Runtime}};

fn arg<T: DeserializeOwned>(args: &Value, name: &str) -> Result<T, CommandError> {{
    serde_json::from_value(args.get(name).cloned().unwrap_or(Value::Null))
        .map_err(|e| crate::commands::CommandError::validation(format!("dato «{{name}}» inválido: {{e}}")))
}}

fn reply<T: Serialize>(v: T) -> Result<Value, CommandError> {{
    serde_json::to_value(v).map_err(|e| crate::commands::CommandError::validation(e.to_string()))
}}

/// Por qué un comando no se atiende desde otro computador (`None` = sí se atiende).
pub fn not_served(cmd: &str) -> Option<&'static str> {{
    Some(match cmd {{
{skipped_rs}
        _ => return None,
    }})
}}

/// Ejecuta el comando `cmd` con sus datos (los mismos que envía la interfaz).
pub fn dispatch<R: Runtime>(app: &AppHandle<R>, cmd: &str, args: Value) -> Result<Value, CommandError> {{
    match cmd {{
{chr(10).join(arms)}
        _ => Err(crate::commands::CommandError::validation(format!("operación desconocida: {{cmd}}"))),
    }}
}}
'''
    # Igual que lo deja `cargo fmt`, para que --check compare con el archivo tal como queda.
    code = subprocess.run(["rustfmt", "--edition", "2024", "--emit", "stdout"], input=code,
                          capture_output=True, text=True, check=True, cwd=ROOT,
                          env={**os.environ, "RUSTUP_TOOLCHAIN": os.environ.get("RUSTUP_TOOLCHAIN", "stable")}).stdout
    if "--check" in sys.argv:
        current = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        if current.strip() != code.strip():
            print("office_dispatch.rs no está al día: corre python3 tools/gen_office_dispatch.py y luego cargo fmt")
            sys.exit(1)
        print(f"OK: {len(arms)} comandos atendidos, {len(skipped)} solo en el central.")
        return
    OUT.write_text(code, encoding="utf-8")
    print(f"escrito {OUT.relative_to(ROOT)}: {len(arms)} comandos atendidos, {len(skipped)} solo en el central.")


if __name__ == "__main__":
    main()
