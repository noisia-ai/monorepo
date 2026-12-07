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
   y una fecha (un año de cuatro cifras, o día y mes; los meses en es, en y pt, abreviados o no:
   "12 out", "3 fev"). La liga va en un llamado sin URL (`.qcta`, "Ver publicación"): una URL
   visible en la card falla.
3. **Sin datos personales ni de creador en una cita.** En cada frase entre comillas y cada card de
   verbatim falla un correo, un teléfono, una @cuenta que no está en --handles (las cuentas de las
   marcas del estudio) y las marcas de creador: "link na bio", "link in bio", "link en bio",
   "cupom:", "cupón:", "publi", "inscreva", "contato.", "e-mail:", "respondendo a". Dos
   descripciones de creador pasaron el filtro del ETL con un Instagram personal y un correo.
4. **Mojibake en todo el texto visible:** `Ã¡`, `Ã£`, `Ã§`, `Ãª`, `Ã­`, `â€`, `ðŸ` y su familia.
   La fuente traía el mismo mojibake, así que la cita "estaba literal" y pasó.
5. **La fuente, antes que la cita.** Una --source con mojibake falla: se repara en el ETL con
   `builders/textfix.py` (texto, título y contexto), nunca en la cita. --allow-source-mojibake lo
   apaga para una fuente ajena que no se puede regenerar; el mojibake visible del deck sigue fallando.

Un término entre comillas que no es cita (el nombre de una búsqueda, una etiqueta) va en --allow,
una frase por línea. Una @cuenta legítima va en --handles (archivo, una por renglón, con o sin @).
--no-personal apaga la revisión 3 (un estudio público anonimizado ya la hizo en el ETL). Sale con 1
si algo falla. Solo biblioteca estándar.
"""
import argparse, html, json, os, re, sys, unicodedata

QUOTES = [r'"([^"<>]{2,400}?)"', r"“([^”<>]{2,400}?)”", r"«([^»<>]{2,400}?)»"]
CUT = re.compile(r"\s*(?:\[\s*(?:…|\.\.\.)\s*\]|\(\s*(?:…|\.\.\.)\s*\)|…|\.\.\.)\s*")
DATE = re.compile(r"\b(19|20)\d{2}\b|\b\d{1,2}\s*(?:de\s+)?(?:ene|feb|fev|mar|abr|may|mai|jun|jul|ago|sep|set|oct|out|nov|dic|dez|jan|apr|aug|dec)[a-z]*\.?(?![a-z])"
                  r"|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b", re.I)
EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# +55 11 91234-5678, (55) 1234-5678, 11 98765 4321: eight digits or more with phone grouping.
# A thousands-grouped figure (2.700.000, 104,486) is not a phone.
PHONE = re.compile(r"(?<![\w.,])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,3}\)[\s.-]?|\d{2,3}[\s.-])?\d{4,5}[\s.-]\d{4}(?![\w])")
HANDLE = re.compile(r"(?<![\w.@])@([A-Za-z0-9_](?:[A-Za-z0-9_.]{0,28}[A-Za-z0-9_])?)")
CREATOR = re.compile(r"link\s+(?:na|in|en|no)\s+(?:bio|perfil)|\bcupo[mn]\s*:|\bcupón\s*:|\bpubli\b|#publi\b|\binscreva|"
                     r"\bcontato\.|\be-?mail\s*:|\brespondendo a\b|\bsiga\s+@|\bfollow\s+@", re.I)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textfix  # noqa: E402  same signatures as the ETL repair (cp1252 and latin-1, upper case, emoji)
MOJIBAKE = textfix.SIGN
URL_TEXT = re.compile(r"https?://|www\.\w", re.I)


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


def personal(text, handles=()):
    """Personal or creator data inside a quote: [reason]."""
    out = []
    own = {h.lower().lstrip("@") for h in handles}
    for m in EMAIL.finditer(text):
        out.append(f"correo ({m.group(0)})")
    clean = EMAIL.sub(" ", text)
    for m in PHONE.finditer(clean):
        if not re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", m.group(0).strip()):
            out.append(f"teléfono ({m.group(0).strip()})")
    for m in HANDLE.finditer(clean):
        if m.group(1).lower() not in own:
            out.append(f"@{m.group(1)} no está en --handles")
    for m in CREATOR.finditer(text):
        out.append(f"marca de creador («{m.group(0)}»)")
    return out


def check(index, sources, allow=(), min_words=3, handles=(), check_personal=True, source_mojibake=False):
    with open(index, encoding="utf-8") as fh:
        src = visible(fh.read())
    texts = [(s, read_source(s)) for s in sources]
    fails = []
    if not source_mojibake:
        for path, text in texts:
            hits = list(MOJIBAKE.finditer(text))
            if hits:
                m = hits[0]
                fails.append(("fuente", f"{os.path.basename(path)} trae {len(hits)} tramo(s) con mojibake "
                                        f"(«{text[max(0, m.start() - 20):m.end() + 20].strip()}»): repáralo en el ETL "
                                        f"con builders/textfix.py, no en la cita"))
    corpus = norm("\n".join(t for _, t in texts))
    allowed = {norm(a) for a in allow if a.strip()}
    for label, frag in slides(src):
        where = f"slide {label}" if label else "deck"
        shown = " ".join(text_of(frag).split())
        for m in MOJIBAKE.finditer(shown):
            fails.append((where, f"mojibake «{shown[max(0, m.start() - 20):m.end() + 20]}»: la fuente se leyó con otra codificación"))
        seen = set()
        for q in quoted(text_of(frag)):
            if check_personal and q.strip() not in seen:
                seen.add(q.strip())
                why = list(dict.fromkeys(personal(q, handles)))
                if why:
                    fails.append((where, f"cita con {', '.join(why)}: «{q.strip()[:70]}»"))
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
            if URL_TEXT.search(t):
                fails.append((where, f"verbatim con la URL a la vista; la liga va en un llamado (.qcta): {t[:70]}"))
            if check_personal:
                why = [w for w in dict.fromkeys(personal(t, handles))
                       if not any(f[0] == where and w in f[1] for f in fails)]
                if why:
                    fails.append((where, f"verbatim con {', '.join(why)}: {t[:70]}"))
    return fails


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("--source", action="append", default=[], required=True,
                    help="archivo de donde salen las citas; se repite")
    ap.add_argument("--allow", help="frases entre comillas que no son citas, una por línea")
    ap.add_argument("--min-words", type=int, default=3)
    ap.add_argument("--handles", help="@cuentas de las marcas del estudio que sí pueden salir, una por renglón")
    ap.add_argument("--no-personal", action="store_true", help="no revisa correos, teléfonos, @ ni marcas de creador")
    ap.add_argument("--allow-source-mojibake", action="store_true",
                    help="no falla por mojibake en una fuente ajena que no se puede regenerar")
    a = ap.parse_args(argv)
    allow = []
    if a.allow:
        with open(a.allow, encoding="utf-8") as fh:
            allow = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    handles = []
    if a.handles:
        with open(a.handles, encoding="utf-8") as fh:
            handles = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    fails = check(a.index, a.source, allow, a.min_words, handles, not a.no_personal, a.allow_source_mojibake)
    for where, msg in fails:
        print(f"{where}: {msg}")
    print(f"check-quotes: {len(fails)} problema(s)" if fails else "check-quotes: limpio")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
