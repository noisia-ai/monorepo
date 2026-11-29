#!/usr/bin/env python3
"""
check-quotes.py: falla si una frase entre comillas del deck no está literal en su fuente, o si un
verbatim sale sin liga o sin fecha.

    python3 builders/check-quotes.py <deck-dir>/index.html --source corpus.csv \
        [--source anuncios.jsonl …] [--allow frases.txt] [--min-words 3]

COPY_RULES §2.7 y CANON §5.6 piden citas reales, sin corregir y verificables en su fuente. Revisarlo a
mano no alcanzó: en un caso este assert atrapó tres paráfrasis en tablas y notas y una cifra tecleada
en el glosario, y extendido a « » atrapó dos textos de anuncio recortados y una pregunta parafraseada.
Revisa el texto visible del deck (sin <script>, <style> ni comentarios):

1. **Literal en la fuente.** Cada frase entre "…", “…” o «…» de --min-words palabras o más (3 por
   omisión) tiene que aparecer en alguna --source, sin distinguir mayúsculas, espacios ni comillas
   curvas. Una cita recortada con "…", "..." o "[…]" se revisa por tramos: cada tramo de 12
   caracteres o más tiene que estar. Las fuentes son el corpus del caso y lo demás que se cita:
   anuncios, búsquedas, respuestas de asistentes. CSV, TXT y MD se leen como texto; JSON y JSONL,
   por sus valores de texto.
2. **Verbatim con liga y fecha.** Cada card de verbatim (`.vq`, `.vqe`) lleva un `<a href="http…">`
   y una fecha (un año de cuatro cifras, o día y mes).

Un término entre comillas que no es cita (el nombre de una búsqueda, una etiqueta) va en --allow,
una frase por línea. Sale con 1 si algo falla. Solo biblioteca estándar.
"""
import argparse, html, json, os, re, sys, unicodedata

QUOTES = [r'"([^"<>]{2,400}?)"', r"“([^”<>]{2,400}?)”", r"«([^»<>]{2,400}?)»"]
CUT = re.compile(r"\s*(?:\[\s*(?:…|\.\.\.)\s*\]|\(\s*(?:…|\.\.\.)\s*\)|…|\.\.\.)\s*")
DATE = re.compile(r"\b(19|20)\d{2}\b|\b\d{1,2}\s*(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic|jan|apr|aug|dec)[a-z]*\.?\b"
                  r"|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b", re.I)


def norm(t):
    t = unicodedata.normalize("NFC", t).lower()
    t = t.translate(str.maketrans({"“": '"', "”": '"', "«": '"', "»": '"', "‘": "'", "’": "'", " ": " "}))
    return " ".join(t.split())


def strings(obj):
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from strings(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from strings(v)


def read_source(path):
    """Text of a source file. HTML entities are decoded: exports often carry `&quot;` and `&amp;`."""
    with open(path, encoding="utf-8-sig", errors="replace") as fh:
        raw = fh.read()
    return html.unescape(_read_source(raw, path))


def _read_source(raw, path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".json":
        try:
            return "\n".join(strings(json.loads(raw)))
        except ValueError:
            return raw
    if ext == ".jsonl":
        parts = []
        for line in raw.splitlines():
            try:
                parts += strings(json.loads(line))
            except ValueError:
                parts.append(line)
        return "\n".join(parts)
    return raw.replace('""', '"') if ext == ".csv" else raw


def visible(src):
    src = re.sub(r"<!--.*?-->", " ", src, flags=re.S)
    src = re.sub(r"<(script|style)\b.*?</\1>", " ", src, flags=re.S | re.I)
    return src


def text_of(fragment):
    return html.unescape(re.sub(r"<[^>]+>", " ", fragment))


def slides(src):
    """(label, html) per <section>, or the whole page when there are none."""
    found = []
    for i, m in enumerate(re.finditer(r"<section\b([^>]*)>(.*?)</section>", src, flags=re.S | re.I)):
        label = re.search(r'data-label="([^"]*)"', m.group(1))
        found.append((label.group(1) if label else str(i + 1), m.group(2)))
    return found or [("", src)]


def quoted(text):
    for pat in QUOTES:
        for m in re.finditer(pat, text):
            yield m.group(1)


def verbatim_cards(fragment):
    """HTML of each element whose class list has vq or vqe, up to its matching close tag."""
    for m in re.finditer(r'<(div|blockquote|figure|article)\b[^>]*class="[^"]*\b(?:vq|vqe)\b[^"]*"[^>]*>', fragment, flags=re.I):
        tag, depth, pos = m.group(1).lower(), 1, m.end()
        for t in re.finditer(rf"<(/?){tag}\b[^>]*>", fragment[pos:], flags=re.I):
            depth += -1 if t.group(1) else 1
            if depth == 0:
                yield fragment[m.start():pos + t.end()]
                break


def check(index, sources, allow=(), min_words=3):
    with open(index, encoding="utf-8") as fh:
        src = visible(fh.read())
    corpus = norm("\n".join(read_source(s) for s in sources))
    allowed = {norm(a) for a in allow if a.strip()}
    fails = []
    for label, frag in slides(src):
        where = f"slide {label}" if label else "deck"
        for q in quoted(text_of(frag)):
            phrase = norm(q).strip(" ¿¡?!.,;:")
            if len(phrase.split()) < min_words or phrase in allowed:
                continue
            pieces = [p.strip(" ¿¡?!.,;:") for p in CUT.split(phrase)]
            pieces = [p for p in pieces if len(p) >= 12] or [phrase]
            missing = [p for p in pieces if p not in corpus]
            if missing:
                fails.append((where, f"no está literal en la fuente: «{q.strip()}»"))
        for card in verbatim_cards(frag):
            t = " ".join(text_of(card).split())
            if not re.search(r'<a\b[^>]*href="https?://', card, flags=re.I):
                fails.append((where, f"verbatim sin liga: {t[:70]}"))
            if not DATE.search(t):
                fails.append((where, f"verbatim sin fecha: {t[:70]}"))
    return fails


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("--source", action="append", default=[], required=True,
                    help="archivo de donde salen las citas; se repite")
    ap.add_argument("--allow", help="frases entre comillas que no son citas, una por línea")
    ap.add_argument("--min-words", type=int, default=3)
    a = ap.parse_args(argv)
    allow = []
    if a.allow:
        with open(a.allow, encoding="utf-8") as fh:
            allow = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    fails = check(a.index, a.source, allow, a.min_words)
    for where, msg in fails:
        print(f"{where}: {msg}")
    print(f"check-quotes: {len(fails)} problema(s)" if fails else "check-quotes: limpio")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
