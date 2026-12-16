"""Offline T&B comparison. Reads two JSON files. Never emits source quotes or provider identifiers."""
import argparse
from difflib import SequenceMatcher
import json
from pathlib import Path
import random
import re
import unicodedata


def normalize(text):
    value = unicodedata.normalize("NFKD", text.casefold())
    return " ".join(re.findall("[a-z0-9]+", "".join(c for c in value if not unicodedata.combining(c))))


def rows(data):
    if isinstance(data, dict):
        data = data.get("output") or data
        data = data.get("motives", data.get("motivos"))
    if not isinstance(data, list) or not data:
        raise ValueError("missing motives")
    output = []
    aliases = {"impulso":"trigger", "freno":"barrier", "mixta":"mixed",
               "psicologica":"psychological", "psicologico":"psychological"}
    for entry in data:
        word = entry.get("wording", {})
        name = entry.get("nombre") or entry.get("name") or (word.get("es") or word["original"])["name"]
        direction = entry.get("direction") or entry.get("direccion") or entry.get("dirección")
        if not direction:
            a, b = entry["mentions_with_trigger_signal"], entry["mentions_with_barrier_signal"]
            direction = "trigger" if a > b else "barrier" if b > a else "mixed"
        layer = normalize(entry.get("capa") or entry["layer"])
        direction = normalize(direction)
        if not normalize(name):
            raise ValueError("missing name")
        output.append({"name":name, "direction":aliases.get(direction,direction), "layer":aliases.get(layer,layer)})
    return output


def compare(ref, study, seed, threshold=.58, overrides=None, redact=()):
    rng = random.Random(seed)
    scores = []
    for i, a in enumerate(ref):
        for j, b in enumerate(study):
            x, y = [normalize(row["name"]) for row in (a,b)]
            overlap = len(set(x.split()) & set(y.split())) / len(set(x.split()) | set(y.split()))
            score = max(overlap, SequenceMatcher(None,x,y).ratio())
            if score >= threshold:
                scores.append((score,i,j))
    pairs = {int(k):v for k,v in (overrides or {}).items()}
    indices = [j for j in pairs.values() if j is not None]
    if len(indices) != len(set(indices)) or any(i not in range(len(ref)) for i in pairs) or any(j not in range(len(study)) for j in indices):
        raise ValueError("invalid alignment")
    for score,i,j in sorted(scores,reverse=True):
        if i not in pairs and j not in pairs.values():
            pairs[i] = j
    found = [(i,j) for i,j in pairs.items() if j is not None]
    result = {"total":len(ref), "found":len(found), "coverage":len(found)/len(ref),
              "missing":[row["name"] for i,row in enumerate(ref) if pairs.get(i) is None],
              "pairs":pairs, "matched":{key:sum(ref[i][key]==study[j][key] for i,j in found) for key in ("direction","layer")}}
    def clean(row):
        name = re.sub(r"https?://\S+|@\w+|\S+@\S+|\d{6,}", "…", row["name"])
        for label in redact:
            if label.strip():
                name = re.sub(re.escape(label), "…", name, flags=re.I)
        return dict(row,name=name)
    keys, samples = {}, {}
    for reader in ("founder","judge-a","judge-b"):
        order = ["reference","study"]
        rng.shuffle(order)
        keys[reader] = order
        sides = {}
        for side,key in zip("AB",order):
            options = list(map(clean, ref if key == "reference" else study))
            rng.shuffle(options)
            sides[side] = options
        samples[reader] = {"choices":sides, "coverage":None, "direction":None, "layers":None, "preferred":None, "reason":""}
    return dict(result,answer_key=keys), samples


def main():
    parser = argparse.ArgumentParser()
    for key in ("reference","study","output"):
        parser.add_argument(key,type=Path)
    parser.add_argument("--seed", type=int)
    parser.add_argument("--overrides",type=Path)
    parser.add_argument("--redact",type=Path,required=True)
    args = parser.parse_args()
    load = lambda path: json.loads(path.read_text(encoding="utf-8"))
    report, samples = compare(rows(load(args.reference)),rows(load(args.study)),args.seed,
        overrides=load(args.overrides) if args.overrides else None, redact=args.redact.read_text().splitlines())
    args.output.mkdir(mode=0o700,parents=True,exist_ok=False)
    for key, value in dict(samples, private=report).items():
        (args.output/(key+".json")).write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding="utf-8")


if __name__ == "__main__":
    main()
