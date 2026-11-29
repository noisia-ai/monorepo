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
   contador (el ETL tiene que partir de la versión total, nunca solo de la de análisis);
3. `funnel.collected` no es la suma de los totales (±2%), o el embudo no baja: recolectadas ≥ únicas
   ≥ analizadas;
4. falta `network_note`, la línea que explica la diferencia por red;
5. con --deck, la cifra de recolectadas no aparece en el texto del deck, o aparece la de únicas o la
   de analizadas. El total va arriba con su etiqueta literal; la muestra no se muestra en ninguna
   slide y vive en el registro (`DATA.md` §25, decidido el 29 nov 2026).

Sale con 1 si algo falla. Solo biblioteca estándar.
"""
import argparse, html, json, re, sys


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


def check(corpus, deck_text=None):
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
        qid = q.get("id", "?")
        tot = [e for e in exports if e.get("query") == qid and e.get("version") == "total"]
        if not tot:
            fails.append(f"{qid}: no hay exportación en versión total; el ETL no puede partir solo de la de análisis")
        elif not count(tot[0].get("rows")):
            fails.append(f"{qid}: la exportación total no dice cuántas filas trae (`rows`, un entero)")
        elif count(q.get("total")) and q["total"] and abs(tot[0]["rows"] - q["total"]) > 0.01 * q["total"]:
            fails.append(f"{qid}: la exportación total trae {tot[0]['rows']} filas y el contador {q['total']}")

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

    if deck_text is not None and count(c):
        if not any(form in deck_text for form in forms(c)):
            fails.append(f"el deck no muestra las recolectadas ({c:,}); el total va arriba con su etiqueta literal")
        # Since 29 Nov 2026 the deck shows the total only: no funnel, no sample figure (DATA.md §25).
        for name, n in (("únicas", u), ("analizadas", a)):
            if count(n) and n >= 100 and n != c and shows(deck_text, n, c):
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


def shows(text, n, total=None):
    """True when the deck prints n, exactly (with any thousands separator) or abbreviated
    (29 mil, 2,7 mil, 12k, 1.4 M). An abbreviation that also fits the total is the total's."""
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
    a = ap.parse_args(argv)
    with open(a.corpus, encoding="utf-8") as fh:
        corpus = json.load(fh)
    fails = check(corpus, deck_visible_text(a.deck) if a.deck else None)
    for msg in fails:
        print(f"check-corpus: {msg}")
    if not fails:
        q = corpus["queries"]
        print(f"check-corpus: limpio · {len(q)} búsqueda(s), {corpus['funnel']['collected']:,} recolectadas")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
