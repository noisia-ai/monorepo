#!/usr/bin/env python3
"""
check-plan.py: un estudio Triggers & Barriers sin eje de capa no pasa del plan.

    python3 builders/check-plan.py <caso>/PLAN.md [--codebook <archivo>…] [--allow-no-layer "<motivo>"]

T&B es dirección × capa (DATA.md, "Capa"; PROMPTS, bloque T&B). En un caso el plan decía T&B y el
codebook se escribió con dirección × factor: pasó el plan y el piloto, y la capa se tuvo que
recodificar después. Revisa:

1. **¿Es T&B?** El título del plan (el primer `# `) o una línea que declara el método (`Método`,
   `Metodología`, `Method`, `Familia`, `Entregable`, en tabla o con dos puntos), o un renglón que
   empieza con "Triggers & Barriers", dicen "Triggers & Barriers" o "T&B". Una mención de paso
   (por ejemplo, "no añade un estudio T&B") no cuenta. `--method tb|none` lo fija a mano.
2. **El eje de capa.** Si el caso ya tiene codebook (por omisión, cualquier archivo `codebook*` o
   `CODEBOOK*` `.md`, `.json`, `.yaml` o `.txt` bajo la carpeta del plan, fuera de `_archive/` y
   `entregables/`; o los que pases con `--codebook`), al menos uno nombra el eje (capa, layer o
   camada) y tres de las cuatro capas: psicológica, personal, social y cultural (en es, en o pt).
   Si todavía no hay codebook, el plan mismo tiene que declarar el eje ("cuatro capas", "dirección
   × capa", o la palabra capa con tres de las cuatro).

Salida de emergencia: `--allow-no-layer "<motivo>"`, cuando el método se cambió a propósito (el
motivo va al changelog del caso). Sale con 1 si falta el eje. Solo biblioteca estándar.
"""
import argparse, os, re, sys

TB = re.compile(r"triggers?\s*(?:&|&amp;|and|y|e)\s*barriers?|\bT&(?:amp;)?B\b", re.I)
DECL = re.compile(r"^\s*[|>*-]*\s*\**\s*(?:m[eé]todo|metodolog[ií]a|method(?:ology)?|familia|family|entregable|deliverable)\b"
                  r"\**\s*[|:]", re.I)
AXIS = re.compile(r"\b(?:capas?|layers?|camadas?)\b", re.I)
AXIS_DECL = re.compile(r"\b(?:cuatro|four|quatro|4)\s+(?:capas|layers|camadas)\b|"
                       r"(?:direcci[oó]n|direction|dire[cç][aã]o)\s*(?:×|x|por|by)\s*(?:capa|layer|camada)", re.I)
LAYERS = [re.compile(p, re.I) for p in (r"psicol[oó]gic|psycholog", r"\bpersonal\b|\bpessoal\b",
                                       r"\bsocial\b", r"\bcultural\b")]
CODEBOOK = re.compile(r"^codebook.*\.(?:md|json|ya?ml|txt)$", re.I)
SKIP_DIRS = {"node_modules", "_archive", "entregables", "deliverables", ".git"}


def is_tb(plan):
    lines = plan.splitlines()
    title = next((l for l in lines if l.startswith("# ")), "")
    if TB.search(title):
        return True
    for l in lines:
        if TB.search(l) and (DECL.search(l) or re.match(r"^\s*[-*]\s*\**\s*triggers?\s*(?:&|and|y)\s*barriers", l, re.I)):
            return True
    return False


def layer_names(text):
    return sum(1 for p in LAYERS if p.search(text))


def has_axis(text, plan=False):
    if plan and AXIS_DECL.search(text):
        return True
    return bool(AXIS.search(text)) and layer_names(text) >= 3


def find_codebooks(root, depth=5):
    out = []
    root = os.path.abspath(root)
    for d, dirs, files in os.walk(root):
        dirs[:] = [x for x in dirs if x not in SKIP_DIRS and not x.startswith(".")]
        if d[len(root):].count(os.sep) >= depth:
            dirs[:] = []
        out += [os.path.join(d, f) for f in files if CODEBOOK.match(f)]
    return sorted(out)


def check(plan_text, codebooks, method=None):
    """codebooks: {path: text}. Returns (fails, notes)."""
    tb = is_tb(plan_text) if method is None else method == "tb"
    if not tb:
        return [], ["el plan no declara Triggers & Barriers; no se revisa la capa"]
    if codebooks:
        good = [p for p, t in codebooks.items() if has_axis(t)]
        if good:
            return [], [f"capa en {os.path.basename(good[0])}"]
        names = ", ".join(os.path.basename(p) for p in codebooks)
        return [f"el plan es T&B y ningún codebook tiene el eje de capa (psicológica, personal, social, "
                f"cultural): {names}. T&B es dirección × capa"], []
    if has_axis(plan_text, plan=True):
        return [], ["todavía no hay codebook; el plan declara la capa"]
    return ["el plan es T&B y no declara el eje de capa (dirección × las cuatro capas); el codebook va a salir sin él"], []


def read(path):
    with open(path, encoding="utf-8", errors="replace") as fh:
        return fh.read()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("plan")
    ap.add_argument("--codebook", action="append", default=[], help="codebook a revisar (se puede repetir)")
    ap.add_argument("--method", choices=["tb", "none"], help="fija el método en vez de leerlo del plan")
    ap.add_argument("--allow-no-layer", metavar="MOTIVO", help="T&B sin capa a propósito, con su motivo")
    a = ap.parse_args(argv)
    plan = read(a.plan)
    paths = a.codebook or find_codebooks(os.path.dirname(os.path.abspath(a.plan)))
    books = {p: read(p) for p in paths}
    fails, notes = check(plan, books, a.method)
    if fails and a.allow_no_layer:
        notes.append(f"sin capa a propósito: {a.allow_no_layer}")
        fails = []
    for n in notes:
        print(f"check-plan: {n}")
    for f in fails:
        print(f"check-plan: {f}")
    print(f"check-plan: {len(fails)} problema(s)" if fails else "check-plan: limpio")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
