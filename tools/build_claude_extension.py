#!/usr/bin/env python3
"""Arma la extensión de NÚCLEO para la app de Claude (NucleoERP.mcpb).

Copia la lista de herramientas de la interfaz (apps/desktop/src/agent/tools.json), pone la versión de
package.json en el manifiesto y empaqueta la carpeta tools/claude-extension como .mcpb (un zip).

Uso: python3 tools/build_claude_extension.py [--version X] [--out carpeta]
     python3 tools/build_claude_extension.py --check

La aplicación lleva la extensión adentro (apps/desktop/src-tauri/resources/NucleoERP.mcpb): es lo
que instala el botón «Instalar en Claude». Por eso, después de cambiar una herramienta o la versión,
se arma con `--out apps/desktop/src-tauri/resources`. `--check` (lo corre la CI) falla si ese archivo
no coincide con las fuentes: sin esa revisión la aplicación siguió entregando la 0.29 tres versiones
después.
"""
import argparse
import json
import pathlib
import shutil
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXT = ROOT / "tools" / "claude-extension"
EMBEDDED = ROOT / "apps" / "desktop" / "src-tauri" / "resources" / "NucleoERP.mcpb"
FILES = ("manifest.json", "icon.png", "server/index.js", "server/tools.json")


def check() -> int:
    """La extensión que va dentro de la aplicación es la de las fuentes."""
    tools = (ROOT / "apps/desktop/src/agent/tools.json").read_bytes()
    problems = []
    if (EXT / "server" / "tools.json").read_bytes() != tools:
        problems.append("tools/claude-extension/server/tools.json no coincide con apps/desktop/src/agent/tools.json")
    if not EMBEDDED.exists():
        problems.append(f"falta {EMBEDDED.relative_to(ROOT)}")
    else:
        with zipfile.ZipFile(EMBEDDED) as z:
            names = set(z.namelist())
            for f in FILES:
                if f not in names:
                    problems.append(f"a la extensión empaquetada le falta {f}")
                elif z.read(f) != (EXT / f).read_bytes():
                    problems.append(f"{f} de la extensión empaquetada no coincide con tools/claude-extension/{f}")
    if problems:
        print("La extensión de Claude que lleva la aplicación está desactualizada:")
        for p in problems:
            print(f"  - {p}")
        print("Arréglalo con: python3 tools/build_claude_extension.py --version <X> --out apps/desktop/src-tauri/resources")
        return 1
    manifest = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
    print(f"OK: la aplicación lleva la extensión {manifest['version']} con {len(manifest['tools'])} herramientas.")
    return 0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "dist-extension"))
    ap.add_argument("--version", help="versión de la extensión (por defecto, la de package.json)")
    ap.add_argument("--check", action="store_true", help="revisa que la extensión empaquetada en la aplicación esté al día")
    args = ap.parse_args()
    if args.check:
        raise SystemExit(check())
    out = pathlib.Path(args.out)

    tools = json.loads((ROOT / "apps/desktop/src/agent/tools.json").read_text(encoding="utf-8"))
    version = args.version or json.loads((ROOT / "apps/desktop/package.json").read_text(encoding="utf-8"))["version"]
    shutil.copy(ROOT / "apps/desktop/src/agent/tools.json", EXT / "server" / "tools.json")
    shutil.copy(ROOT / "apps/desktop/src-tauri/icons/icon.png", EXT / "icon.png")

    manifest_path = EXT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["version"] = version
    manifest["tools"] = [{"name": t["name"], "description": t["description"][:200]} for t in tools]
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    out.mkdir(parents=True, exist_ok=True)
    target = out / "NucleoERP.mcpb"
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
        for f in FILES:
            z.write(EXT / f, f)
    print(f"Extensión {version} con {len(tools)} herramientas: {target}")


if __name__ == "__main__":
    main()
