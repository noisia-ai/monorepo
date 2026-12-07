#!/usr/bin/env python3
"""
textfix.py: repara el mojibake de un export, UTF-8 leído como cp1252 o latin-1 (`vocÃªs`, `â€”`,
`ðŸ˜€`, `Ð¿Ñ€Ð¸`), por tramos y sin tocar el texto que ya está bien (DATA.md §4).

    # en el ETL, sobre texto, título y contexto, antes de todo lo demás
    sys.path.insert(0, "<repo>/packages/pitch-kit/builders"); from textfix import fix

    python3 builders/textfix.py export.csv                  # cuenta filas con mojibake por columna
    python3 builders/textfix.py export.csv --fix limpio.csv [--cols Text,Title,Context]

Una red trajo texto doblemente codificado en una fracción chica de las menciones de un estudio, y
`check-quotes.py` no lo vio porque la fuente traía el mismo mojibake: la cita "estaba literal". Se
repara en la fuente, nunca en la cita, y el export crudo no se toca: `--fix` escribe otro archivo, y
en el ETL la versión reparada es un campo derivado (DATA.md §10).

Cómo decide: solo entra a un texto que trae una firma inequívoca (`Ã©`, `â€`, `ðŸ`, `Ð¿`…). Ahí
toma cada tramo de dos o más caracteres del rango latin-1/cp1252, lo vuelve bytes y decodifica como
UTF-8 solo las secuencias válidas; lo demás queda igual. Repite una vez más para el doble
codificado. Sale con 1 si el archivo trae mojibake (sin --fix). Solo biblioteca estándar.
"""
import argparse, csv, os, re, sys

CP1252 = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"
CONT = "\u0080-\u00bf" + CP1252          # what a UTF-8 continuation byte looks like once misread
SIGN = re.compile(f"[\u00c2\u00c3\u00e2][{CONT}]|\u00f0\u0178|\u00f0[\u0080-\u009f]|\u00d0[\u00a0-\u00bf]|\u00d1[{CONT}]")  # Ã© â€ ðŸ ð+C1 (emoji leído como latin-1) Ð¿ Ñ€
RUN = re.compile(f"[\u0080-\u00ff{CP1252}]{{2,}}")


def _byte(ch):
    try:
        return ch.encode("cp1252")[0]
    except UnicodeEncodeError:
        return ord(ch)                    # latin-1, C1 controls included (0x81, 0x8d, 0x90…)


def _width(lead):
    return 2 if 0xC2 <= lead <= 0xDF else 3 if 0xE0 <= lead <= 0xEF else 4 if 0xF0 <= lead <= 0xF4 else 0


def _repair(run):
    """Decode the valid UTF-8 sequences of a misread run; keep every other character as it was."""
    b = [_byte(c) for c in run]
    out, i = [], 0
    while i < len(b):
        n = _width(b[i])
        if n and i + n <= len(b) and all(0x80 <= x <= 0xBF for x in b[i + 1:i + n]):
            try:
                out.append(bytes(b[i:i + n]).decode("utf-8"))
                i += n
                continue
            except UnicodeDecodeError:
                pass
        out.append(run[i])
        i += 1
    return "".join(out)


def count(text):
    """How many mojibake signatures a text carries."""
    return len(SIGN.findall(text)) if isinstance(text, str) else 0


def fix(text):
    """The text with its mojibake repaired; text without a signature comes back untouched."""
    if not isinstance(text, str):
        return text
    for _ in range(3):                    # double encoding needs a second pass
        if not SIGN.search(text):
            break
        new = RUN.sub(lambda m: _repair(m.group(0)), text)
        if new == text:
            break
        text = new
    return text


def fix_row(row, fields=None):
    """A copy of a dict row with `fields` (all string fields by default) repaired."""
    return {k: (fix(v) if fields is None or k in fields else v) for k, v in row.items()}


def _dialect(path):
    with open(path, encoding="utf-8-sig", newline="") as fh:
        head = fh.readline()
    return ";" if head.count(";") > head.count(",") else ","


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("csv")
    ap.add_argument("--fix", metavar="SALIDA", help="escribe una copia reparada; el original no se toca")
    ap.add_argument("--cols", help="columnas a reparar, separadas por coma (por omisión, todas)")
    a = ap.parse_args(argv)
    csv.field_size_limit(10 ** 9)
    cols = {c.strip() for c in a.cols.split(",")} if a.cols else None
    if a.fix and os.path.abspath(a.fix) == os.path.abspath(a.csv):
        print("textfix: --fix no puede escribir sobre el export crudo")
        return 2
    delim = _dialect(a.csv)
    hits, rows = {}, 0
    with open(a.csv, encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh, delimiter=delim)
        out = writer = None
        if a.fix:
            out = open(a.fix, "w", encoding="utf-8", newline="")
            writer = csv.DictWriter(out, fieldnames=reader.fieldnames, delimiter=delim)
            writer.writeheader()
        try:
            for row in reader:
                rows += 1
                for k, v in row.items():
                    if (cols is None or k in cols) and count(v):
                        hits[k] = hits.get(k, 0) + 1
                if writer:
                    writer.writerow(fix_row(row, cols))
        finally:
            if out:
                out.close()
    for k, n in sorted(hits.items(), key=lambda x: -x[1]):
        print(f"textfix: {k}: {n} de {rows} filas con mojibake")
    if a.fix:
        print(f"textfix: {rows} filas escritas en {a.fix}")
        return 0
    print("textfix: limpio" if not hits else "textfix: repara en el ETL con fix() o con --fix")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
