#!/usr/bin/env python3
"""Revisa que el repositorio (que es público) no lleve material privado.

Falla si entre los archivos versionados hay certificados o llaves, bases o respaldos, conjuntos de
prueba con datos reales, exportaciones de la bandeja de la IA o carpetas de trabajo de un negocio.
No reemplaza al cuidado al publicar: es la última red.

Uso:  python3 tools/check_privado.py            (revisa lo versionado; lo usa CI)
      python3 tools/check_privado.py a b c      (revisa esa lista de rutas)
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Extensiones que nunca se versionan.
EXTENSIONS = (".pfx", ".p12", ".jsonl", ".erpbackup", ".db", ".db-wal", ".db-shm", ".privkey")
# Carpetas (en la raíz) que nunca se versionan.
FOLDERS = ("privado", "agente mp", "folios", "certificado", "errores", "muestras", "claude outputs")
# Nombres que delatan un conjunto con datos reales.
NAMES = re.compile(r"(conjunto[_-]?(real|dorado)|golden[_-]?set|contactos_clientes)", re.I)


def problem(path: str):
    low = path.replace("\\", "/").lower()
    if low.endswith(EXTENSIONS):
        return "extensión que no se versiona"
    if low.split("/", 1)[0] in FOLDERS:
        return "carpeta privada"
    if NAMES.search(low):
        return "parece un conjunto con datos reales"
    return None


def main() -> int:
    paths = sys.argv[1:]
    if not paths:
        out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
        paths = [p for p in out.decode("utf-8", "replace").split("\0") if p]
    bad = [(p, why) for p in paths if (why := problem(p))]
    for p, why in bad:
        print(f"PRIVADO: {p} ({why})")
    if bad:
        print(f"{len(bad)} archivo(s) que no deben estar en un repositorio público.")
        return 1
    print(f"OK: {len(paths)} archivos revisados, sin material privado.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
