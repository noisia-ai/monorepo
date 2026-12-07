#!/usr/bin/env python3
"""
check-deck.py: falla si el deck apunta a slides que no tiene, o si sus slides de plantilla
(portada, índice, subportadas, cierre) no salen de los fragmentos de `slides/`.

    python3 builders/check-deck.py <deck-dir>/index.html [--allow-handmade "Portada,Cierre"]
                                   [--allow-refs refs.txt] [--skip refs,procedencia]

Lee el HTML, sin Chrome. Dos revisiones:

1. **Referencias a slides que no están en la pieza.** Una compacta o un resumen se arma desde la XL
   y arrastra sus "p. 42": remapear la liga no basta si la etiqueta visible sigue diciendo la página
   de la XL. Falla si:
   - el texto visible dice "p. NN", "pág. NN", "página NN", "page NN" o "slide NN" con NN mayor que
     el número de slides de la pieza (también "páginas 15 y 16");
   - un `<a href="#pNN">` o `href="#NN"` apunta a una slide que no existe, o un `href="#id"` a un
     id que no está en el deck;
   - aparece "ver ficha", "ver capítulo", "see profile", "see chapter", "ver perfil" o "veja o
     capítulo" fuera de una liga interna que resuelva.
2. **Procedencia de las slides de plantilla.** La portada (primera slide, o `data-kind="cover"`) y
   el cierre (`data-kind="closing"`, o una última slide que se llama cierre/closing/fechamento) se
   comparan contra los fragmentos de `slides/` de su tipo (`catalog.json`, `provenance`): la slide
   tiene que llevar al menos el 60% de las clases del fragmento (las variantes aprobadas, como la
   portada con `cover-fade` o el cierre claro, quedan arriba de 60%). Una portada hecha a mano, con
   sus propias clases, falla; las clases propias que no son del engine ni de un fragmento se avisan.
   El índice (`data-kind="index"`, o la slide que se llama Índice/Contents) y las subportadas
   (`data-kind="subcover"`) se revisan igual contra slides/index y slides/subcover. El cierre puede
   salir de closing, closing-light, conclusions o next-phase.

Salidas de emergencia, con motivo en el changelog: `--allow-handmade` recibe los `data-label` de las
slides de plantilla hechas a propósito a mano; `--allow-refs` un archivo con frases que no son
referencias (una por renglón); `--skip refs` o `--skip procedencia` apaga una revisión entera.
Sale con 1 si encuentra algo. Solo biblioteca estándar.
"""
import argparse, html, json, os, re, sys

KIT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SLIDES = os.path.join(KIT, "slides")
# Template kinds and the catalog categories/ids a slide of that kind may come from.
KINDS = {
    "cover": {"ids": ["cover", "cover-study"]},
    "closing": {"ids": ["closing", "closing-light", "conclusions", "next-phase"]},
    "index": {"ids": ["index"]},
    "subcover": {"ids": ["subcover"]},
}
LABELS = {
    "closing": re.compile(r"^(cierre|closing|fechamento|encerramento|contraportada|conclusiones|conclusions|conclusões)\b", re.I),
    "index": re.compile(r"^(índice|indice|contents|sumário|sumario|agenda|index)\b", re.I),
    "subcover": re.compile(r"subportada|sub-cover|subcover|chapter cover|capa de capítulo", re.I),
}
PAGE = re.compile(r"(?<![\w.])(?:p\.|pp\.|pág\.?|págs\.?|página|páginas|paginas|page|pages|slide|slides|lámina|láminas)"
                  r"\s?(\d{1,3})((?:\s?(?:,|y|e|and|a|to|–|-)\s?\d{1,3})*)", re.I)
POINTERS = re.compile(r"\b(?:ver ficha|ver fichas|ver capítulo|ver capitulo|ver perfil|veja o capítulo|veja a ficha|"
                      r"see profile|see chapter|see the profile|see the chapter)\b", re.I)


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def sections(src):
    """[(attrs, html)] for every <section class="slide">, in order."""
    out = []
    for m in re.finditer(r"<section\b([^>]*)>(.*?)</section>", src, flags=re.S | re.I):
        if re.search(r'class="[^"]*\bslide\b', m.group(1)):
            out.append((m.group(1), m.group(2)))
    return out


def attr(attrs, name):
    m = re.search(rf'{name}="([^"]*)"', attrs)
    return m.group(1) if m else ""


def visible_text(fragment):
    fragment = re.sub(r"<!--.*?-->", " ", fragment, flags=re.S)
    fragment = re.sub(r"<(script|style|svg)\b.*?</\1>", " ", fragment, flags=re.S | re.I)
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def classes(fragment):
    out = set()
    for c in re.findall(r'class="([^"]*)"', fragment):
        out |= {x for x in c.split() if "{{" not in x}
    return out


def refs(src, allow=()):
    secs = sections(src)
    n = len(secs)
    ids = set(re.findall(r'\bid="([^"]+)"', src))
    allowed = [a.lower() for a in allow]
    fails = []
    for i, (attrs, body) in enumerate(secs, 1):
        label = attr(attrs, "data-label") or str(i)
        # internal links that resolve, so a pointer phrase inside one is fine
        resolved = []
        for m in re.finditer(r'<a\b[^>]*href="#([^"]*)"[^>]*>(.*?)</a>', body, flags=re.S | re.I):
            target = m.group(1)
            num = re.fullmatch(r"p?(\d{1,3})", target)
            ok = (target in ids) or (num and 1 <= int(num.group(1)) <= n and (target in ids or not target.startswith("p")))
            if not ok:
                fails.append((label, f"liga a #{target}, que no está en esta pieza de {n} slides"))
            else:
                resolved.append(m.span())
        text_all = visible_text(body)
        body_wo = body
        for a, b in reversed(resolved):
            body_wo = body_wo[:a] + " " + body_wo[b:]
        text = visible_text(body_wo)
        for m in PAGE.finditer(text_all):
            if any(a in m.group(0).lower() for a in allowed):
                continue
            nums = [int(m.group(1))] + [int(x) for x in re.findall(r"\d{1,3}", m.group(2) or "")]
            over = [x for x in nums if x > n]
            if over:
                fails.append((label, f"«{m.group(0)}» apunta más allá de las {n} slides de esta pieza"))
        for m in POINTERS.finditer(text):
            ctx = text[max(0, m.start() - 30):m.end() + 30]
            if not any(a in ctx.lower() for a in allowed):
                fails.append((label, f"«{m.group(0)}» no lleva a ninguna slide de esta pieza: …{ctx}…"))
    return fails


def fragments(catalog_path=os.path.join(SLIDES, "catalog.json")):
    """{kind: [(id, classes)]} from catalog entries with `provenance`, plus the defaults in KINDS."""
    out = {k: [] for k in KINDS}
    try:
        cat = json.loads(read(catalog_path))
    except (OSError, ValueError):
        return out
    for s in cat.get("slides", []):
        kind = s.get("provenance") or next((k for k, v in KINDS.items() if s["id"] in v["ids"]), None)
        if not kind:
            continue
        path = os.path.join(KIT, s["file"])
        if os.path.exists(path):
            frag = re.sub(r"<!--.*?-->", " ", read(path), flags=re.S)   # usage notes are not classes
            secs = sections(frag)
            body = secs[0][1] if secs else frag
            out[kind].append((s["id"], classes((secs[0][0] if secs else "") + body)))
    return out


def kind_of(i, n, attrs):
    k = attr(attrs, "data-kind").lower()
    if k:
        return k if k in KINDS else None
    label = attr(attrs, "data-label")
    if i == 1 and (re.search(r"cover|portada|\bcapa\b", label + " " + attr(attrs, "class"), re.I) or not label):
        return "cover"
    for kind in ("subcover", "index"):
        if LABELS[kind].search(label):
            return kind
    if i == n and LABELS["closing"].search(label):
        return "closing"
    return None


def provenance(src, allow=(), frags=None, threshold=0.6, engine=None):
    frags = fragments() if frags is None else frags
    secs = sections(src)
    fails, notes = [], []
    for i, (attrs, body) in enumerate(secs, 1):
        kind = kind_of(i, len(secs), attrs)
        if not kind:
            continue
        label = attr(attrs, "data-label") or str(i)
        if label in allow:
            continue
        cands = frags.get(kind) or []
        if not cands:
            fails.append((label, f"{kind}: no hay fragmento de su tipo en slides/catalog.json (provenance); "
                                 "la slide de plantilla sale de un fragmento"))
            continue
        mine = classes(attrs + body)
        best = max(((len(c & mine) / max(1, len(c)), fid) for fid, c in cands), default=(0, ""))
        if engine is not None:
            known = set(engine).union(*[c for v in frags.values() for _, c in v]) if frags else set(engine)
            own = sorted(mine - known)
            if own:
                notes.append((label, f"{kind} con clases propias ({', '.join(own[:6])}); si es un componente nuevo, va a slides/"))
        if best[0] < threshold:
            missing = sorted(dict(cands)[best[1]] - mine)[:8]
            fails.append((label, f"{kind} hecha a mano: lleva el {best[0]:.0%} de las clases de slides/{best[1]} "
                                 f"(faltan {', '.join(missing)}); sale del fragmento, sin reescribirlo"))
    return fails, notes


def engine_classes():
    """Every class the engine styles (deck.css, deck-components.css)."""
    out = set()
    for name in ("deck.css", "deck-components.css"):
        path = os.path.join(KIT, "engine", name)
        if os.path.exists(path):
            out |= set(re.findall(r"\.([a-zA-Z][\w-]*)", re.sub(r"/\*.*?\*/", " ", read(path), flags=re.S)))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("--allow-handmade", default="", help="data-label de slides de plantilla hechas a mano a propósito, separados por comas")
    ap.add_argument("--allow-refs", help="frases que no son referencias, una por renglón")
    ap.add_argument("--skip", default="", help="refs, procedencia")
    a = ap.parse_args(argv)
    src = read(a.index)
    skip = {s.strip() for s in a.skip.split(",") if s.strip()}
    allow_refs = []
    if a.allow_refs:
        allow_refs = [l.strip() for l in read(a.allow_refs).splitlines() if l.strip() and not l.startswith("#")]
    fails, notes = [], []
    if "refs" not in skip:
        fails += refs(src, allow_refs)
    if "procedencia" not in skip:
        f, notes = provenance(src, {x.strip() for x in a.allow_handmade.split(",") if x.strip()}, engine=engine_classes())
        fails += f
    for label, msg in fails:
        print(f"slide {label}: {msg}")
    for label, msg in notes:
        print(f"aviso · slide {label}: {msg}")
    print(f"check-deck: {len(fails)} problema(s)" if fails else "check-deck: limpio")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
