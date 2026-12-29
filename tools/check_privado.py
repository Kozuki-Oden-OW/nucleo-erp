#!/usr/bin/env python3
"""Revisa que el repositorio (que es público) no lleve material privado.

Falla si entre los archivos versionados hay certificados o llaves, bases o respaldos, conjuntos de
prueba con datos reales, exportaciones de la bandeja de la IA o carpetas de trabajo de un negocio.
No reemplaza al cuidado al publicar: es la última red.

Uso:  python3 tools/check_privado.py            (revisa lo versionado; lo usa CI)
      python3 tools/check_privado.py a b c      (revisa esa lista de rutas)
      python3 tools/check_privado.py --contra lista.txt
          (busca en el contenido cada línea de esa lista: nombres, RUT, correos y teléfonos de clientes
          reales. La lista es de quien publica y nunca se versiona. También mira dentro de los PDF,
          los zip y lo pegado en base64.)
"""
import base64
import io
import re
import subprocess
import sys
import zipfile
import zlib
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


# Un archivo pegado en base64 dentro del código (un PDF de muestra, por ejemplo).
BLOB = re.compile(r"[A-Za-z0-9+/]{200,}={0,2}")


def inside(data: bytes) -> str:
    """El texto que lleva dentro un archivo: las páginas de un PDF o lo comprimido en un zip (xlsx,
    docx, la extensión de Claude). Lo que no se entiende se devuelve tal cual."""
    if data[:4] == b"%PDF":
        out = [data]
        for m in re.finditer(rb"stream\r?\n(.*?)endstream", data, re.S):
            raw = m.group(1)
            if b"ASCII85Decode" in data[max(0, m.start() - 200):m.start()]:
                try:
                    raw = base64.a85decode(raw.strip().removesuffix(b"~>"))
                except ValueError:
                    continue
            try:
                out.append(zlib.decompressobj().decompress(raw))
            except zlib.error:
                continue
        return "\n".join(x.decode("latin-1") for x in out)
    if data[:2] == b"PK":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                return "\n".join(z.read(n).decode("utf-8", "replace") for n in z.namelist())
        except zipfile.BadZipFile:
            return ""
    return data.decode("utf-8", "replace")


def contents(path: Path) -> list:
    """(línea, texto) de un archivo, con lo que lleve codificado o comprimido dentro."""
    data = path.read_bytes()
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return [(1, line) for line in inside(data).splitlines()]
    out = list(enumerate(text.splitlines(), 1))
    for n, line in list(out):
        for m in BLOB.finditer(line):
            blob = m.group(0).rstrip("=")
            try:
                raw = base64.b64decode(blob + "=" * (-len(blob) % 4))
            except ValueError:
                continue
            if raw[:4] == b"%PDF" or raw[:2] == b"PK":
                out += [(n, x) for x in inside(raw).splitlines()]
    return out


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
            lines = contents(ROOT / p)
        except OSError:
            continue
        for n, line in lines:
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
