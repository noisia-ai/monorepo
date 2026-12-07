#!/usr/bin/env python3
"""
leak-check.py — fail the build if anything from the briefing leaks into a client deck.

    python3 builders/leak-check.py <deck-dir>/index.html --names names.txt
    python3 builders/leak-check.py <deck-dir>/index.html --names names.txt --notes-only
    python3 builders/leak-check.py <deck-dir>/index.html --names names.txt --collected 104000
    python3 builders/leak-check.py <deck-dir>/index.html --corpus work/corpus.json

Reads the VISIBLE text of every slide AND the speaker notes (the notes travel inside the HTML
even though nobody sees them on screen), and looks for two things:

  · names that came from the briefing: the people who asked for things, suppliers, partners,
    restrictions said in private. One per line in names.txt, which lives in the CASE folder,
    never in this repo.
  · process vocabulary: words that only make sense to whoever built the deck.

And, as the figures reviewer (DATA.md §25, decided 7 Dec 2026), a third thing:

  · figures that are not the collected conversation. The deck shows one figure, the collected
    conversation; the count of analysed mentions, the sample and its size, unique mentions, κ
    and n per theme never appear, not even with their label, not on the method slide, not in a
    footer, not in the notes. Writing the total is easy; the hard part is that the analysed
    count does not slip in. It fails on:
      - a count tied to the analysis: "2.700 menciones analizadas", "analisamos 2,7 mil",
        "2,700 posts read", "lectura de 2.700", "n = 340";
      - sampling and hand-reading vocabulary, with or without a number: muestreo, tamaño de
        muestra, la muestra, amostra, sample, menciones únicas, unique mentions, leídas a mano,
        à mão, by hand, dos lectores, analistas que leyeron, human coders;
      - with --collected N (or --corpus work/corpus.json), any count of mentions, posts,
        comments, voices or reviews below --ratio × N (0.25 by default). A count that is a real
        cut of the collected conversation (a brand's query, a network, a monthly peak) passes
        with --allow-counts, or comes whitelisted from the query and network totals of
        corpus.json.
    To keep false positives low it does NOT flag the bare words the kit approves in prose
    ("menciones analizadas", "analizamos", "lectura" as interpretation), the verb "muestra"
    ("la gráfica muestra"), "una muestra de" without a number (Spanish for "a sign of"), or
    anything inside quotation marks: a verbatim about a product sample is evidence, not
    method. A count that matches the collected total (±2%) is the total and passes.

Exits 1 with every hit and its slide number, so it can sit in front of build-pdf.mjs.

Two separate cases asked for this. In one, the name of the person who proposed a hypothesis
and the name of the survey vendor made it into the slides and the notes; in the other, details
from a previous meeting did. Neither is visible in a render, which is why a gate is needed.
"""
import argparse, html, json, re, sys

# Words that betray the making of the deck rather than its content. Kept short on purpose:
# each one has produced a real leak. Extend per case with --extra, not here.
PROCESS_ES = ["brief", "alcance acordado", "lo que pediste", "nos pediste", "esta slide",
              "en esta lámina", "a continuación", "feedback", "pendiente de alcance",
              "la reunión pasada", "como comentaste", "el tablero",
              # sampling mechanics: the study is sold by corpus size, never by how much was read
              "muestra aleatoria", "leídos uno por uno", "codificado a mano", "posts leídos",
              # coding mechanics: they live in the record, not even on the method slide
              "κ", "kappa", "acuerdo entre codificadores", "cobertura de la codificación",
              # reading mechanics that slipped into a deck body as a count
              "voces leídas", "segunda lectura"]
# "búsquedas" / "searches" used to be here. A study with a search layer uses them legitimately
# (METHODOLOGY.md §4.7); pass them with --extra in a study that has none.
PROCESS_EN = ["this slide shows", "as requested", "you asked", "pending scope", "we added",
              "per your feedback", "as discussed", "the brief", "hand off to",
              "random sample", "read one by one", "coded by hand", "posts read",
              "coding agreement", "inter-coder", "coverage of the coding",
              "voices read", "second reading"]


def slide_texts(src):
    """Visible text per slide, numbered as the deck shows them."""
    secs = re.split(r'(?=<section\b[^>]*class="[^"]*\bslide\b)', src)[1:]
    out = []
    for s in secs:
        s = re.sub(r"<(script|style)\b.*?</\1>", " ", s, flags=re.S)
        s = re.sub(r"<!--.*?-->", " ", s, flags=re.S)
        t = html.unescape(re.sub(r"<[^>]+>", " ", s))
        out.append(re.sub(r"\s+", " ", t).strip())
    return out


def speaker_notes(src):
    m = re.search(r'<script[^>]*id="speaker-notes"[^>]*>(.*?)</script>', src, re.S)
    if not m:
        return []
    try:
        notes = json.loads(m.group(1))
        return [str(n) for n in notes] if isinstance(notes, list) else []
    except json.JSONDecodeError:
        return [m.group(1)]


def scan(label, texts, needles):
    hits = []
    for i, t in enumerate(texts, 1):
        low = t.lower()
        for n in needles:
            for m in re.finditer(r"(?<!\w)" + re.escape(n.lower()) + r"(?!\w)", low):
                a, b = max(0, m.start() - 45), min(len(t), m.end() + 45)
                hits.append((label, i, n, "…" + t[a:b] + "…"))
    return hits


# --- figures reviewer (DATA.md §25) ------------------------------------------------------------
NUM = r"\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?"
SCALE = r"(?:\s?(?:mil|k|K|millones|milhões|million|M)\b)?"
COUNT = rf"(?:{NUM}){SCALE}"
UNIT = (r"(?:menciones|menções|mentions|posts|publicaciones|publicações|comentarios|comentários|"
        r"comments|voces|vozes|voices|conversaciones|conversas|reseñas|resenhas|avaliações|reviews|"
        r"opiniones|opiniões|tweets|mensajes|mensagens|messages|casos|cases)")
PARTICIPLE = (r"(?:analizad[oa]s|analisad[oa]s|analy[sz]ed|leíd[oa]s|lid[oa]s|read|codificad[oa]s|"
              r"coded|revisad[oa]s|reviewed|etiquetad[oa]s|tagged|labell?ed|muestread[oa]s|amostrad[oa]s|sampled)")
VERB = (r"(?:analizamos|analisamos|we analy[sz]ed|leímos|lemos|we read|codificamos|revisamos|"
        r"se analizaron|se leyeron|se codificaron|foram analisad[oa]s|foram lid[oa]s|"
        r"were analy[sz]ed|were read|were coded)")
HAND = r"(?:a mano|à mão|by hand)"
NOT_PRODUCT = r"(?!\s+(?:gratis|gratuita|grátis|de producto|de produto|box|pack))"
# (label, pattern, carries a count that may be the collected total)
FIGURE_RULES = [
    ("conteo de análisis", rf"(?<![\w.,])({COUNT})\s+(?:{UNIT}\s+)?{PARTICIPLE}\b", True),
    # "2.700 únicas" is the funnel; "las 3 únicas marcas" is Spanish for "the only 3 brands"
    ("únicas", rf"(?<![\w.,])({COUNT})\s+(?:{UNIT}\s+)?(?:únic[oa]s|unique)\b(?!\s+[a-záéíóúñ])", True),
    ("conteo de análisis", rf"\b{VERB}\s+(?:(?:a|à|más de|mais de|over|cerca de|unas|about)\s+)?({COUNT})"
                           rf"(?=\s*(?:[.,;:)]|$)|\s+(?:\S+\s+){{0,2}}{UNIT}\b)", True),
    ("conteo de análisis", rf"\b(?:lecturas?|leituras?|readings?) (?:de|of|sobre|on) ({COUNT})", True),
    ("conteo de análisis", rf"(?<![\w.,])({COUNT})\s+(?:lecturas|leituras)\b", True),
    ("n por tema", r"(?<![\w])n\s?=\s?\d", False),
    ("muestra", r"\bmuestreo\b|\btamaño (?:de )?(?:la )?muestra\b|\bmuestras? (?:aleatoria|representativa|"
                r"estratificada|al azar)s?\b|\b(?:en|de|sobre) (?:la|una|esta|nuestra) muestra\b" + NOT_PRODUCT, False),
    ("muestra", rf"\bmuestras? de ({COUNT})", True),
    ("muestra", r"\bamostragem\b|\btamanho d[ae] amostra\b|\bamostras? (?:aleatória|representativa|estratificada)s?\b|"
                r"\b(?:a|na|da|uma|nossa|esta) amostra\b" + NOT_PRODUCT, False),
    ("muestra", r"\b(?:random|representative|stratified|the|our|this|a) sample\b" + NOT_PRODUCT +
                r"|\bsample size\b|\bsampled\b|\bsampling (?:frame|error|method)\b|\bin the sample\b", False),
    ("muestra", rf"\b(?:amostras?|samples?) (?:de|of) ({COUNT})", True),
    ("únicas", rf"\b{UNIT} únic[oa]s\b|\b(?:autores|usuarios|usuários) únic[oa]s\b|"
               r"\bunique (?:mentions|authors|users|voices|posts|comments)\b", False),
    ("lectura a mano", rf"\b(?:leíd|revisad|codificad|clasificad|etiquetad|analizad|lid|classificad|analisad)"
                       rf"[oa]s? (?:(?:uno por uno|una por una|um a um|uma a uma) )?{HAND}", False),
    ("lectura a mano", rf"\b(?:read|coded|reviewed|tagged|labell?ed|classified|analy[sz]ed) (?:one by one )?{HAND}|"
                       r"\bhand-?coded\b|\bmanually (?:coded|read|reviewed|tagged|labell?ed)\b|"
                       r"\b(?:lectura|leitura|codificación|codificação) (?:manual|humana)\b|"
                       r"\b(?:manual|human) (?:reading|coding|coders|readers)\b", False),
    ("lectores", r"\b(?:dos|tres|cuatro|dois|três|two|three|four|[2-4]) (?:lectores|leitores|codificadores|"
                 r"readers|coders)\b|\b(?:dos|dois|two|2) (?:jueces|juízes|judges) (?:ciegos|cegos|blind)\b|"
                 r"\bblind judges\b", False),
    ("analistas", r"\banalistas? (?:\w+ ){0,2}(?:leyeron|leen|leyó|revisaron|codificaron|leram|leu|revisaram|"
                  r"codificaram)\b|\banalysts? (?:\w+ ){0,2}(?:read|reviewed|coded)\b", False),
]
QUOTED = re.compile(r"“[^”]*”|\"[^\"]*\"|«[^»]*»")


def to_number(tok):
    """'2.700' -> 2700, '2,7 mil' -> 2700, '12k' -> 12000, '1.4 M' -> 1400000, '0,5' -> 0.5."""
    tok = tok.strip()
    m = re.match(r"(\d[\d.,\u00a0\u202f ]*?)\s?(mil|k|K|millones|milhões|million|M)?$", tok)
    if not m:
        return None
    body, scale = m.group(1).strip(), m.group(2)
    if re.fullmatch(r"\d{1,3}(?:[.,\u00a0\u202f ]\d{3})+", body):
        v = float(re.sub(r"\D", "", body))
    else:
        v = float(body.replace(",", ".").replace("\u00a0", "").replace("\u202f", "").replace(" ", ""))
    if scale in ("mil", "k", "K"):
        v *= 1_000
    elif scale:
        v *= 1_000_000
    return v


def is_total(v, collected):
    return bool(collected) and v is not None and v >= collected * 0.98


def is_year(tok):
    return re.fullmatch(r"(?:19|20)\d\d", tok.strip()) is not None


def figure_hits(label, texts, collected=None, ratio=0.25, allow_counts=(), allow=()):
    """The figures reviewer: hits of (label, index, rule, context, span) on texts with quotes blanked."""
    allowed = [float(x) for x in allow_counts]
    near = lambda v: any(abs(v - a) <= max(1, 0.01 * a) for a in allowed)
    hits = []
    for i, t in enumerate(texts, 1):
        clean = QUOTED.sub(lambda m: " " * len(m.group(0)), t)
        for rule, pat, counted in FIGURE_RULES:
            for m in re.finditer(pat, clean, flags=re.I):
                if m.group(0).lower().strip() in allow:
                    continue
                if counted and m.groups():
                    v = to_number(m.group(1))
                    # --allow-counts never excuses a count the phrase itself calls analysed or sampled
                    if is_year(m.group(1)) or is_total(v, collected):
                        continue
                a, b = max(0, m.start() - 45), min(len(t), m.end() + 45)
                hits.append((label, i, f"cifra: {rule}", "…" + t[a:b] + "…", m.span()))
        if collected:
            for m in re.finditer(rf"(?<![\w.,])({COUNT})\s+(?:\w+\s+)?{UNIT}\b", clean, flags=re.I):
                v = to_number(m.group(1))
                if v is None or is_year(m.group(1)) or v < 20 or v >= ratio * collected or near(v):
                    continue
                if any(h[1] == i and h[4][0] <= m.start() < h[4][1] for h in hits if h[0] == label):
                    continue
                a, b = max(0, m.start() - 45), min(len(t), m.end() + 45)
                hits.append((label, i, f"cifra: conteo muy por debajo de las {collected:,.0f} recolectadas",
                             "…" + t[a:b] + "…", m.span()))
    return hits


def corpus_figures(path):
    """(collected, whitelisted counts) from work/corpus.json: query and per-network totals."""
    with open(path, encoding="utf-8") as fh:
        c = json.load(fh)
    ok = []
    for q in c.get("queries") or []:
        if isinstance(q.get("total"), int):
            ok.append(q["total"])
        for pair in (q.get("by_network") or {}).values():
            if isinstance(pair, list) and pair and isinstance(pair[0], int):
                ok.append(pair[0])
    return (c.get("funnel") or {}).get("collected"), ok


def main(argv=None):
    ap = argparse.ArgumentParser(description="Fail if briefing context leaks into a deck.")
    ap.add_argument("html")
    ap.add_argument("--names", help="names.txt from the case folder, one name per line")
    ap.add_argument("--extra", help="extra process words for this case, comma-separated")
    ap.add_argument("--allow", help="process words that ARE legitimate in this deck, comma-separated "
                    "(a proposal may say 'brief'); record why in the changelog")
    ap.add_argument("--notes-only", action="store_true")
    ap.add_argument("--collected", type=float, help="the collected conversation shown in the deck; "
                    "turns on the check for mention counts far below it")
    ap.add_argument("--corpus", help="work/corpus.json: takes --collected from funnel.collected and "
                    "whitelists the query and per-network totals")
    ap.add_argument("--ratio", type=float, default=0.25, help="a mention count below ratio × collected "
                    "fails (0.25 by default)")
    ap.add_argument("--allow-counts", help="counts that are real cuts of the collected conversation "
                    "(a brand, a network, a monthly peak), separated by ';' or spaces; record why in the changelog")
    ap.add_argument("--no-figures", action="store_true", help="skip the figures reviewer (internal decks)")
    a = ap.parse_args(argv)

    with open(a.html, encoding="utf-8") as fh:
        src = fh.read()
    names = []
    if a.names:
        with open(a.names, encoding="utf-8") as fh:
            names = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    process = PROCESS_ES + PROCESS_EN + [w.strip() for w in (a.extra or "").split(",") if w.strip()]
    allow = {w.strip().lower() for w in (a.allow or "").split(",") if w.strip()}
    process = [w for w in process if w.lower() not in allow]

    collected = a.collected
    # "12,300;4.500 2700": separated by semicolons or spaces, since a comma may be a thousands mark
    counts = [to_number(c) for c in re.split(r"[;\s]+", a.allow_counts or "") if re.match(r"\d", c)]
    counts = [c for c in counts if c is not None]
    if a.corpus:
        col, ok = corpus_figures(a.corpus)
        collected = collected or col
        counts += ok

    hits = []
    texts = []
    if not a.notes_only:
        texts.append(("slide", slide_texts(src)))
    texts.append(("nota", speaker_notes(src)))
    for kind, tx in texts:
        hits += scan(kind, tx, names + process)
        if not a.no_figures:
            figs = figure_hits(kind, tx, collected, a.ratio, counts, allow)
            # a figure already caught as a process word is reported once
            hits += [f[:4] for f in figs if not any(h[0] == kind and h[1] == f[1] and h[2].lower() in f[3].lower()
                                                       and len(h[2]) > 6 for h in hits)]

    if not hits:
        extra = "" if a.no_figures else (" y cifras revisadas" + (f" contra {collected:,.0f} recolectadas" if collected else ""))
        print(f"limpio: {len(names)} nombres y {len(process)} palabras de proceso{extra}, sin coincidencias")
        return 0
    print(f"FUGA DE CONTEXTO: {len(hits)} coincidencias\n")
    for kind, n, needle, ctx in hits:
        print(f"  {kind} {n:02d}  «{needle}»  {ctx}")
    print("\nQuita cada una. Si una es legítima en este deck, pásala con --allow (o sácala de names.txt)"
          " y anota la razón en el changelog. Una cifra que sí es un corte de lo recolectado va con"
          " --allow-counts; la de analizadas o la de la muestra no va nunca (DATA.md §25).")
    return 1


if __name__ == "__main__":
    sys.exit(main())
