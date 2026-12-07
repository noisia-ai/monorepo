#!/usr/bin/env python3
"""
qa-study.py: la QA estándar de un estudio en un solo comando. Corre las compuertas en orden y da un
resumen con una línea por compuerta.

    python3 builders/qa-study.py <caso>/<deck>/index.html [--pdf <deck>.pdf] [--case <caso>]
                                 [--config <caso>/work/qa.json] [--out <dir>] [--only a,b]

Compuertas, en este orden (cada una es un builder que también corre sola):

| compuerta     | builder                                               | necesita                    |
|---------------|-------------------------------------------------------|-----------------------------|
| check-styles  | `check-styles.py index.html`                          |                             |
| check-plan    | `check-plan.py PLAN.md`                               | `PLAN.md` en el caso        |
| check-corpus  | `check-corpus.py work/corpus.json --deck index.html`  | `work/corpus.json`          |
| leak-check    | `leak-check.py index.html [--corpus …] [--names …]`   |                             |
| check-quotes  | `check-quotes.py index.html --source …`               | `--source` en qa.json       |
| check-deck    | `check-deck.py index.html`                            |                             |
| qa-layout     | `qa-layout.py index.html --json <out>/qa_layout.json` | Chrome                      |
| check-pdf     | `check-pdf.py <pdf> --html index.html --layout …`     | `--pdf`, PyMuPDF            |

El caso es la primera carpeta con `PLAN.md` subiendo desde el deck (si no hay, la primera con
`work/corpus.json` y luego con `work/`; o `--case`).
`work/qa.json` da los argumentos de cada compuerta (rutas relativas al caso) y sus salidas:

    {"args": {"check-quotes": ["--source", "work/corpus.csv", "--handles", "work/handles.txt"],
              "leak-check": ["--names", "names.txt"],
              "qa-layout": ["--title-lines", "1"]},
     "skip": {"check-pdf": "el PDF se entrega mañana; se corre antes de enviarlo"}}

Una compuerta que no puede correr (falta su archivo o su configuración) cuenta como FALTA y el
resumen falla: el estudio no está terminado sin ella. `skip` con su motivo la apaga y el motivo
sale en el resumen. Nada se escribe en el caso: la medición va a `--out` (por omisión, una carpeta
temporal). Sale con 1 si una compuerta falla o falta.
"""
import argparse, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
GATES = ["check-styles", "check-plan", "check-corpus", "leak-check", "check-quotes", "check-deck", "qa-layout", "check-pdf"]


def find_case(deck_dir, levels=3):
    """The nearest folder above the deck with PLAN.md; failing that, the nearest with work/."""
    chain, d = [], os.path.abspath(deck_dir)
    for _ in range(levels + 1):
        chain.append(d)
        if os.path.dirname(d) == d:
            break
        d = os.path.dirname(d)
    for test in ("PLAN.md", os.path.join("work", "corpus.json"), "work"):
        for d in chain:
            if os.path.exists(os.path.join(d, test)):
                return d
    return chain[0]


def plan(index, case, cfg, pdf=None, out="."):
    """[(gate, argv or None, reason when it cannot run)]."""
    args = cfg.get("args", {})
    corpus = os.path.join(case, "work", "corpus.json")
    py = [sys.executable, "-X", "utf8"]
    tool = lambda name: py + [os.path.join(HERE, name)]
    steps = []
    for gate in GATES:
        extra = list(args.get(gate, []))
        cmd, why = None, ""
        if gate == "check-styles":
            cmd = tool("check-styles.py") + [index]
        elif gate == "check-plan":
            p = os.path.join(case, "PLAN.md")
            cmd, why = (tool("check-plan.py") + [p], "") if os.path.exists(p) else (None, "el caso no tiene PLAN.md")
        elif gate == "check-corpus":
            cmd, why = (tool("check-corpus.py") + [corpus, "--deck", index], "") if os.path.exists(corpus) \
                else (None, "falta work/corpus.json (DATA.md §25)")
        elif gate == "leak-check":
            cmd = tool("leak-check.py") + [index]
            if os.path.exists(corpus) and "--corpus" not in extra and "--collected" not in extra:
                cmd += ["--corpus", corpus]
            if os.path.exists(os.path.join(case, "names.txt")) and "--names" not in extra:
                cmd += ["--names", os.path.join(case, "names.txt")]
        elif gate == "check-quotes":
            cmd, why = (tool("check-quotes.py") + [index], "") if "--source" in extra \
                else (None, "qa.json no da `--source` para check-quotes (el corpus donde están las citas)")
        elif gate == "check-deck":
            cmd = tool("check-deck.py") + [index]
        elif gate == "qa-layout":
            cmd = tool("qa-layout.py") + [index, "--json", os.path.join(out, "qa_layout.json")]
        elif gate == "check-pdf":
            cmd, why = (tool("check-pdf.py") + [pdf, "--html", index, "--layout", os.path.join(out, "qa_layout.json")], "") \
                if pdf else (None, "sin --pdf; el PDF se revisa antes de entregarlo")
        steps.append((gate, cmd + extra if cmd else None, why))
    return steps


def last_line(text):
    """The verdict line of a tool: the last one that says clean, problems or matches."""
    lines = [l.strip() for l in text.strip().splitlines() if l.strip()]
    for l in reversed(lines):
        if re.search(r"limpio|problema|coincidencia|FUGA|falta|Error", l, re.I):
            return l[:140]
    return lines[-1][:140] if lines else ""


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("--pdf")
    ap.add_argument("--case", help="carpeta del caso (por omisión, la que tiene PLAN.md o work/ arriba del deck)")
    ap.add_argument("--config", help="qa.json (por omisión, <caso>/work/qa.json si existe)")
    ap.add_argument("--out", help="carpeta para la medición (por omisión, una temporal)")
    ap.add_argument("--only", default="", help="corre solo estas compuertas, separadas por comas")
    ap.add_argument("-q", "--quiet", action="store_true", help="solo el resumen")
    a = ap.parse_args(argv)
    index = os.path.abspath(a.index)
    case = os.path.abspath(a.case) if a.case else find_case(os.path.dirname(index))
    cfg_path = a.config or os.path.join(case, "work", "qa.json")
    cfg = {}
    if os.path.exists(cfg_path):
        with open(cfg_path, encoding="utf-8") as fh:
            cfg = json.load(fh)
    # The gates run with cwd=case: a relative --out has to mean the caller's folder for them too.
    out = os.path.abspath(a.out) if a.out else tempfile.mkdtemp(prefix="qa-study-")
    os.makedirs(out, exist_ok=True)
    only = {x.strip() for x in a.only.split(",") if x.strip()}
    skip = cfg.get("skip", {})
    rows, bad = [], 0
    for gate, cmd, why in plan(index, case, cfg, os.path.abspath(a.pdf) if a.pdf else None, out):
        if only and gate not in only:
            continue
        if gate in skip:
            rows.append((gate, "SALTA", skip[gate]))
            continue
        if cmd is None:
            rows.append((gate, "FALTA", why))
            bad += 1
            continue
        r = subprocess.run(cmd, cwd=case, capture_output=True, text=True)
        text = (r.stdout or "") + (r.stderr or "")
        if not a.quiet:
            print(f"\n── {gate} ──\n{text.rstrip()}")
        state = {0: "OK", 1: "FALLA"}.get(r.returncode, "NO CORRIÓ")
        bad += state != "OK"
        rows.append((gate, state, last_line(text)))
    print("\nqa-study · " + os.path.relpath(index, case))
    for gate, state, msg in rows:
        print(f"  {state:<9} {gate:<13} {msg}")
    print(f"qa-study: {bad} compuerta(s) sin pasar" if bad else "qa-study: todo pasa")
    print(f"qa-study: medición en {out}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
