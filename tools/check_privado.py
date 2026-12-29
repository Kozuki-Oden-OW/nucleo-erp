#!/usr/bin/env python3
"""Revisa que el repositorio (que es público) no lleve material privado.

Falla si entre los archivos versionados hay certificados o llaves, bases o respaldos, conjuntos de
prueba con datos reales, exportaciones de la bandeja de la IA o carpetas de trabajo de un negocio.
No reemplaza al cuidado al publicar: es la última red.

Uso:  python3 tools/check_privado.py            (revisa lo versionado; lo usa CI)
      python3 tools/check_privado.py a b c      (revisa esa lista de rutas)
      python3 tools/check_privado.py --contra lista.txt
          (busca en el contenido cada línea de esa lista: nombres, RUT, correos y teléfonos de clientes
          reales. La lista es de quien publica y nunca se versiona.)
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


def tracked() -> list:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    return [p for p in out.decode("utf-8", "replace").split("\0") if p]


def against(words_file: str) -> int:
    """Nombres y datos de clientes reales dentro de los archivos versionados."""
    words = [w.strip() for w in Path(words_file).read_text("utf-8").splitlines() if len(w.strip()) >= 4]
    if not words:
        print("La lista está vacía.")
        return 1
    rx = re.compile("|".join(re.escape(w) for w in sorted(set(words), key=len, reverse=True)), re.I)
    bad = 0
    for p in tracked():
        try:
            text = (ROOT / p).read_text("utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for n, line in enumerate(text.splitlines(), 1):
            m = rx.search(line)
            if m:
                bad += 1
                print(f"PRIVADO: {p}:{n} ({m.group(0)})")
    print(f"{bad} línea(s) con datos de la lista." if bad else f"OK: ninguno de los {len(words)} datos está en el repositorio.")
    return 1 if bad else 0


def main() -> int:
    if sys.argv[1:2] == ["--contra"] and len(sys.argv) == 3:
        return against(sys.argv[2])
    paths = sys.argv[1:]
    if not paths:
        paths = tracked()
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
