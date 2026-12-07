#!/usr/bin/env python3
"""
check-corpus.py: falla si el corpus que se cobra no trae la versión total de cada búsqueda o si el
embudo no explica la diferencia por red (DATA.md §25).

    python3 builders/check-corpus.py <caso>/work/corpus.json [--deck <caso>/index.html]

La regla estaba escrita y no se aplicó: un V01 se entregó con 434 voces porque el país se filtró en
el texto propio y solo se exportó la versión con `rawText:`; la versión total tenía más de 30 mil.
Se rechazó. Una regla en prosa se pierde con la prisa; esta corre en cada build.

`corpus.json` lo escribe el ETL del caso (`templates/corpus.example.json` trae la forma):

    {
      "queries": [
        {"id": "categoria", "total": 30000, "analysis": 11000,
         "by_network": {"facebook": [11000, 1500], "tiktok": [8000, 400], "x": [2000, 1600]}}
      ],
      "exports": [{"query": "categoria", "version": "total", "rows": 30000}],
      "funnel": {"collected": 30000, "unique": 27500, "analysed": 2700},
      "network_note": "TikTok baja de 8.000 a 400 con el ancla en el texto propio: …"
    }

`total` es el contador de la versión sin `rawText:` y `analysis` el de la versión con `rawText:`;
`by_network` da, por red, [total, análisis]. Falla si:

1. una búsqueda no trae `total`, `analysis` o su reparto por red, o el análisis supera al total
   (más de 2% o de 5 menciones, que ya no es ruido del contador);
2. una búsqueda no tiene exportación en versión total, o sus filas se apartan más de 1% del
   contador (el ETL tiene que partir de la versión total, nunca solo de la de análisis). Tres
   formas más de sostener el total:
   - **Lectura por API** (`"total_source": "api"`, en la búsqueda o arriba): en vez de exportación,
     `api_reading` apunta a un JSON fechado (ruta relativa a corpus.json, o el objeto mismo)
     `{"read_at": "2026-12-01", "queries": {"categoria": 30000}}`; el total de la lectura tiene que
     coincidir con el contador (±1%) y la lectura tiene que traer fecha. La escribe
     `__sentione.read()` de `builders/sentione-api.js` (`SENTIONE.md` §4B). La lectura no vale si
     una entrada trae `error`, si declara `filters` sin `filter_moved`, si dice `"filter_moved":
     false` (el filtro no movió el total) o si trae `unknown_params` que la API ignora.
   - **YouTube aparte:** si la exportación no trae YouTube completo, `"youtube_rows": n` en la
     exportación hace que se comparen sin YouTube los dos lados: filas − n contra total − YouTube
     de `by_network`.
   - **Total compuesto** (`total_parts`, en la búsqueda): `[{"source": "export", "network":
     "facebook", "count": 11000, "file": "…"}, {"source": "api", "count": 19000, "reading":
     "…"}]`. Las partes suman el total (±1%) y cada una se sostiene: una de exportación con `file`
     o con una exportación de su red; una de API con una lectura fechada que dé su cifra (±1%),
     bajo el id de la búsqueda o bajo `key` (una lectura con varios mercados: `"key": "categoria_br"`);
3. `funnel.collected` no es la suma de los totales (±2%), o el embudo no baja: recolectadas ≥ únicas
   ≥ analizadas;
4. falta `network_note`, la línea que explica la diferencia por red;
5. con --deck, la cifra de recolectadas no aparece en el texto del deck, o aparece la de únicas o la
   de analizadas. **Varios mercados:** cada búsqueda (o cada parte de `total_parts`) lleva `market`,
   y el deck de un mercado se revisa con `--market BR`: tiene que mostrar la suma de lo de ese
   mercado, no las recolectadas de todo el estudio. El total va arriba con su etiqueta literal; la muestra no se muestra en ninguna
   slide y vive en el registro (`DATA.md` §25, decidido el 29 nov 2026).

Sale con 1 si algo falla. Solo biblioteca estándar.
"""
import argparse, html, json, os, re, sys


def count(v):
    return isinstance(v, int) and not isinstance(v, bool) and v >= 0


def over(analysis, total):
    """The analysis count may top the total by counter noise: two readings minutes apart gave a
    network 165 against 163. More than 2% (or 5 mentions) is crossed versions, not noise."""
    return analysis - total > max(5, 0.02 * total)


def forms(n):
    """Ways a deck may print n: 104486, 104.486, 104,486, 104 486, "104 mil", "104k", "0,1 M"."""
    s = f"{n:,}"
    out = {str(n), s, s.replace(",", "."), s.replace(",", " "), s.replace(",", " "), s.replace(",", " ")}
    if n >= 10_000:
        k = round(n / 1000)
        out |= {f"{k} mil", f"{k}k", f"{k} k", f"{k}K"}
    if n >= 1_000_000:
        m = f"{n / 1_000_000:.1f}"
        out |= {f"{m} M", f"{m}M", f"{m.replace('.', ',')} M", f"{m.replace('.', ',')} millones", f"{m} millones"}
    return out


def off(a, b, share=0.01):
    return abs(a - b) > share * max(b, 1)


def load_reading(ref, base):
    """An API reading: an inline object or a path to a JSON file, relative to corpus.json."""
    if isinstance(ref, dict):
        return ref, None
    if not isinstance(ref, str) or not ref:
        return None, "falta `api_reading`, la lectura fechada del contador"
    path = ref if os.path.isabs(ref) or base is None else os.path.join(base, ref)
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh), None
    except (OSError, ValueError) as e:
        return None, f"no se pudo leer la lectura {ref} ({e.__class__.__name__})"


def reading_entry(reading, key):
    """(total, entry) of one search in a reading; the entry is a dict when the reading carries more
    than the figure (by_network, filters, filter_moved)."""
    e = (reading.get("queries") or {}).get(key)
    v = e.get("total") if isinstance(e, dict) else e
    return (v if count(v) else None), (e if isinstance(e, dict) else {})


DATE = re.compile(r"^\d{4}-\d{2}-\d{2}")


def check_reading(ref, base, qid, expect, what, key=None):
    reading, err = load_reading(ref, base)
    if err:
        return [f"{qid}: {what}: {err}"]
    out = []
    if not DATE.match(str(reading.get("read_at", ""))):
        out.append(f"{qid}: {what}: la lectura no trae fecha (`read_at`, AAAA-MM-DD)")
    if reading.get("queries"):
        got, entry = reading_entry(reading, key or qid)
    else:
        got, entry = (reading.get("total") if count(reading.get("total")) else None), reading
    if got is None:
        out.append(f"{qid}: {what}: la lectura no trae la cifra de esta búsqueda"
                   + (f" (`{key}`)" if key and key != qid else ""))
    elif count(expect) and off(got, expect):
        out.append(f"{qid}: {what}: la lectura dice {got} y el corpus {expect}")
    if entry.get("error"):
        out.append(f"{qid}: {what}: la lectura trae un error ({entry['error']})")
    elif entry.get("filters") and entry.get("filter_moved") is not True and entry.get("filter_moved") is not False:
        out.append(f"{qid}: {what}: la lectura declara filtros sin probar que movieron el total (`filter_moved`)")
    if entry.get("unknown_params"):
        out.append(f"{qid}: {what}: la lectura pasó parámetros que la API no conoce {entry['unknown_params']}; "
                   f"la API los ignora sin error")
    if entry.get("filter_moved") is False:
        out.append(f"{qid}: {what}: el filtro {sorted((entry.get('filters') or {}).keys()) or ''} no movió el total; "
                   f"un parámetro mal escrito devuelve el total sin filtrar (SENTIONE.md §4B)")
    return out


def supported_total(q, corpus, exports, base):
    """Rule 2: the total rests on an export in total version, an API reading, or declared parts."""
    qid, total = q.get("id", "?"), q.get("total")
    parts = q.get("total_parts")
    if parts:
        out = []
        if not isinstance(parts, list) or not all(isinstance(p, dict) and count(p.get("count")) for p in parts):
            return [f"{qid}: `total_parts` es una lista de partes con `count` entero"]
        s = sum(p["count"] for p in parts)
        if count(total) and off(s, total):
            out.append(f"{qid}: las partes del total suman {s} y el contador dice {total}")
        for i, p in enumerate(parts, 1):
            name = f"parte {i} ({p.get('source', '?')}{', ' + p['network'] if p.get('network') else ''})"
            if p.get("source") == "api":
                out += check_reading(p.get("reading"), base, qid, p["count"], name, p.get("key"))
            elif p.get("source") == "export":
                match = [e for e in exports if e.get("query") == qid and e.get("version") == "total"
                         and (not p.get("network") or e.get("network") == p.get("network"))]
                if not p.get("file") and not match:
                    out.append(f"{qid}: {name}: no dice de qué exportación sale (`file`)")
                elif match and count(match[0].get("rows")) and off(match[0]["rows"], p["count"]):
                    out.append(f"{qid}: {name}: la exportación trae {match[0]['rows']} filas y la parte dice {p['count']}")
            else:
                out.append(f"{qid}: {name}: `source` es api o export")
        return out
    if (q.get("total_source") or corpus.get("total_source")) == "api":
        return check_reading(q.get("api_reading") or corpus.get("api_reading"), base, qid, total, "lectura por API")
    tot = [e for e in exports if e.get("query") == qid and e.get("version") == "total"]
    if not tot:
        return [f"{qid}: no hay exportación en versión total; el ETL no puede partir solo de la de análisis "
                f"(o declara `total_source: \"api\"` con su lectura, o `total_parts`)"]
    rows = tot[0].get("rows")
    if not count(rows):
        return [f"{qid}: la exportación total no dice cuántas filas trae (`rows`, un entero)"]
    if not (count(total) and total):
        return []
    yt = tot[0].get("youtube_rows")
    if count(yt):
        pair = (q.get("by_network") or {}).get("youtube")
        yt_total = pair[0] if isinstance(pair, list) and pair and count(pair[0]) else 0
        if off(rows - yt, total - yt_total):
            return [f"{qid}: sin YouTube, la exportación total trae {rows - yt} filas y el contador {total - yt_total}"]
        return []
    if off(rows, total):
        return [f"{qid}: la exportación total trae {rows} filas y el contador {total}"]
    return []


def market_total(corpus, market):
    """What a market's deck shows: its searches' totals plus its parts of composite totals."""
    n, found = 0, False
    for q in corpus.get("queries") or []:
        if q.get("market") == market and count(q.get("total")):
            n, found = n + q["total"], True
        elif q.get("market") is None:
            for p in q.get("total_parts") or []:
                if isinstance(p, dict) and p.get("market") == market and count(p.get("count")):
                    n, found = n + p["count"], True
    return n if found else None


def check(corpus, deck_text=None, base=None, market=None):
    fails = []
    queries = corpus.get("queries") or []
    if not queries:
        return ["no hay búsquedas en `queries`"]
    for q in queries:
        qid = q.get("id", "?")
        if not count(q.get("total")):
            fails.append(f"{qid}: falta `total`, el contador de la versión sin rawText:")
        if not count(q.get("analysis")):
            fails.append(f"{qid}: falta `analysis`, el contador de la versión con rawText:")
        if count(q.get("total")) and count(q.get("analysis")) and over(q["analysis"], q["total"]):
            fails.append(f"{qid}: el análisis ({q['analysis']}) supera al total ({q['total']}); ¿versiones cruzadas?")
        nets = q.get("by_network") or {}
        if not nets:
            fails.append(f"{qid}: falta `by_network`, el reparto por red de las dos versiones")
        for net, pair in nets.items():
            if not (isinstance(pair, list) and len(pair) == 2 and all(count(x) for x in pair)):
                fails.append(f"{qid}: `by_network.{net}` tiene que ser [total, análisis]")
            elif over(pair[1], pair[0]):
                fails.append(f"{qid}: en {net} el análisis ({pair[1]}) supera al total ({pair[0]})")

    exports = corpus.get("exports") or []
    for q in queries:
        fails += supported_total(q, corpus, exports, base)

    f = corpus.get("funnel") or {}
    c, u, a = f.get("collected"), f.get("unique"), f.get("analysed")
    if not all(count(x) for x in (c, u, a)):
        fails.append("falta el embudo: `funnel.collected`, `funnel.unique` y `funnel.analysed`")
    else:
        s = sum(q["total"] for q in queries if count(q.get("total")))
        if s and abs(c - s) > 0.02 * s:
            fails.append(f"recolectadas ({c}) no es la suma de los totales de las búsquedas ({s})")
        if not c >= u >= a:
            fails.append(f"el embudo no baja: recolectadas {c}, únicas {u}, analizadas {a}")
    note = (corpus.get("network_note") or "").strip()
    if len(note) < 40:
        fails.append("falta `network_note`: una línea que explique la diferencia por red entre las dos versiones")

    shown, what = c, "las recolectadas"
    if market is not None:
        shown, what = market_total(corpus, market), f"las recolectadas de {market}"
        if shown is None:
            fails.append(f"ninguna búsqueda ni parte de `total_parts` lleva `market: {market}`")
    if deck_text is not None and count(shown):
        if not any(form in deck_text for form in forms(shown)):
            fails.append(f"el deck no muestra {what} ({shown:,}); el total va arriba con su etiqueta literal")
        # Since 29 Nov 2026 the deck shows the total only: no funnel, no sample figure (DATA.md §25).
        for name, n in (("únicas", u), ("analizadas", a)):
            if count(n) and n >= 100 and n not in (c, shown) and shows(deck_text, n, shown):
                fails.append(f"el deck muestra las {name} ({n:,}); solo va la conversación total, la muestra vive en el registro")
    return fails


NUM = re.compile(r"(?<![\d.,])(\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+|\d+)([.,]\d+)?(?![\d])")
ABBR = re.compile(r"(?<![\d.,])(\d+(?:[.,]\d+)?)\s?(mil|k|K|millones|M)\b")


def numbers(text):
    """Every whole number written in text, read as a complete token: 29,000,000 is 29 million and
    never 29,000; 2,700.50 is a decimal and never 2,700."""
    for m in NUM.finditer(text):
        if m.group(2) and len(m.group(2)) != 4:      # a decimal tail (.5, ,50), not a thousands group
            continue
        yield int(re.sub(r"\D", "", m.group(0)))


def abbreviated(text):
    """Every abbreviated figure (29 mil, 2,7 mil, 12k, 1.4 M) as (value, scale)."""
    for m in ABBR.finditer(text):
        v = float(m.group(1).replace(",", "."))
        yield v, (1_000_000 if m.group(2) in ("millones", "M") else 1_000)


def same_abbr(n, v, scale):
    x = n / scale
    return round(x) == v or round(x, 1) == v


TOKEN = re.compile(r"(?<![\w.,])(\d+(?:[.,]\d+)*)(?:\s?(mil|k|K|M|millones))?(?![\w.,])")


def tick_value(num, unit):
    if not re.fullmatch(r"\d+(?:[.,]\d+)?|\d{1,3}(?:[.,]\d{3})+", num):
        return None
    if unit:
        return float(num.replace(",", ".")) * (1_000_000 if unit in ("M", "millones") else 1_000)
    if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", num):
        return float(re.sub(r"\D", "", num))
    return float(num.replace(",", "."))


def drop_axes(text):
    """A chart axis prints evenly spaced ticks (0 1.5 mil 3.0 mil 4.5 mil): a tick is not a figure.
    Three or more numbers in a row, separated by spaces only, with the same step, are blanked."""
    toks = [(m.start(), m.end(), tick_value(m.group(1), m.group(2))) for m in TOKEN.finditer(text)]
    toks = [t for t in toks if t[2] is not None]
    cut, i = [], 0
    while i < len(toks):
        j = i
        while j + 1 < len(toks) and not text[toks[j][1]:toks[j + 1][0]].strip():
            j += 1
        run = toks[i:j + 1]
        k = 0
        while k + 2 < len(run):
            step = run[k + 1][2] - run[k][2]
            e = k + 1
            while e + 1 < len(run) and step > 0 and abs((run[e + 1][2] - run[e][2]) - step) <= 0.01 * step:
                e += 1
            if step > 0 and e - k >= 2:
                cut.append((run[k][0], run[e][1]))
                k = e + 1
            else:
                k += 1
        i = j + 1
    for a, b in reversed(cut):
        text = text[:a] + " " + text[b:]
    return text


def shows(text, n, total=None):
    """True when the deck prints n, exactly (with any thousands separator) or abbreviated
    (29 mil, 2,7 mil, 12k, 1.4 M). An abbreviation that also fits the total is the total's.
    Chart axes (evenly spaced ticks) are not figures."""
    text = drop_axes(text)
    if any(x == n for x in numbers(text)):
        return True
    return any(same_abbr(n, v, sc) and not (total and same_abbr(total, v, sc)) for v, sc in abbreviated(text))


def deck_visible_text(path):
    with open(path, encoding="utf-8") as fh:
        src = fh.read()
    src = re.sub(r"<(script|style)\b.*?</\1>", " ", src, flags=re.S | re.I)
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", src)).split())


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("corpus")
    ap.add_argument("--deck")
    ap.add_argument("--market", help="el deck es de un mercado: muestra la suma de las búsquedas con ese `market`")
    a = ap.parse_args(argv)
    with open(a.corpus, encoding="utf-8") as fh:
        corpus = json.load(fh)
    fails = check(corpus, deck_visible_text(a.deck) if a.deck else None, os.path.dirname(os.path.abspath(a.corpus)), a.market)
    for msg in fails:
        print(f"check-corpus: {msg}")
    if not fails:
        q = corpus["queries"]
        print(f"check-corpus: limpio · {len(q)} búsqueda(s), {corpus['funnel']['collected']:,} recolectadas")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
