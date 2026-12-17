// No models, embeddings or direction/target hints. Keep these equivalences
// small and legible. Ambiguity goes to the review table, never to a tie-break by label.
const aliases = [
  ["entrega", "envio", "shipping", "delivery", "arrival", "llegada", "despacho"],
  ["tiempo", "time", "rapidez", "speed", "plazo", "demora", "delay", "tardanza"],
  ["espera", "waiting", "wait"],
  ["atencion", "soporte", "help", "support", "asistencia", "servicio", "service"],
  ["precio", "precios", "costo", "coste", "cost", "costs", "price", "pricing", "tarifa"],
  ["calidad", "quality"],
  ["producto", "product"],
  ["pago", "pagos", "payment", "payments"],
  ["facilidad", "ease", "facil", "easy"],
  ["uso", "use"],
  ["confianza", "trust", "confiabilidad", "reliability"],
  ["seguridad", "security", "safety"],
  ["disponibilidad", "availability", "stock"],
  ["cobertura", "coverage"],
  ["red", "network"],
  ["senal", "signal"],
  ["devolucion", "devoluciones", "returns", "return"],
  ["descuento", "discount", "rebaja"],
  ["garantia", "warranty", "guarantee"],
];
const terms = new Map(aliases.flatMap(group => group.map(term => [term, group[0]])));
const stop = new Set("a al de del el la los las un una en con y por para que the and of to in for on with".split(" "));
function concepts(name) {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter(w => !stop.has(w)).map(w => terms.get(w) ?? w));
}

function similarity(left, right) {
  const shared = [...left].filter(token => right.has(token)).length;
  return shared ? 2 * shared / (left.size + right.size) : 0;
}

function check(ok, code) {
  if (!ok) throw Error(code);
}
const validText = s => typeof s === "string" && !!s.trim() && s.length <= 500 && !/\p{Cc}/u.test(s);
const directions = ["trigger", "barrier", "mixed"];
const layers = ["personal", "psychological", "social", "cultural"];
const targets = ["category", "own_brand", "competitor_brand", "alternative"];
const count = n => Number.isSafeInteger(n) && n >= 0;

function index(items, key, code) {
  check(Array.isArray(items) && items.length > 0 && items.length <= 1000, code);
  const map = new Map();
  for (const item of items) {
    check(validText(item?.[key]) && !map.has(item[key]), code);
    map.set(item[key], item);
  }
  return map;
}

function dominantTarget(counts) {
  if (counts == null) return null;
  check(typeof counts === "object" && !Array.isArray(counts), "measurement");
  const ranked = Object.entries(counts).sort((a,b) => b[1] - a[1]);
  check(ranked.every(([,n]) => count(n)), "measurement");
  if (!ranked.length || ranked[0][1] === 0 || ranked[0][1] === ranked[1]?.[1]) return null;
  return targets.includes(ranked[0][0]) ? ranked[0][0] : null;
}

function measured(m) {
  check(count(m.trigger) && count(m.barrier) && count(m.tension) && count(m.mentions)
    && m.trigger + m.barrier + m.tension === m.mentions && validText(m.layer), "measurement");
  if (!m.trigger && !m.barrier) return m.tension ? "mixed" : null;
  return m.trigger === m.barrier ? "mixed" : m.trigger > m.barrier ? "trigger" : "barrier";
}

// Require a unique best candidate in both directions. Never assign a leftover
// second choice just because another reference obtained the first choice.
function uniqueBest(pairs, field) {
  const best = new Map();
  for (const p of pairs) {
    const prior = best.get(p[field]);
    if (!prior || p.score > prior.score) best.set(p[field], { score: p.score, pair: p });
    else if (p.score === prior.score) prior.pair = null;
  }
  return best;
}

export function compare(reference, book, measurement, overrides = []) {
  const refs = index(reference, "clave", "reference");
  const entries = index(book, "key", "book");
  // The worker can set approved motives aside after its support or literal
  // check. Missing final rows must not turn a proposal into an observed hit.
  const metrics = Array.isArray(measurement) && measurement.length === 0
    ? new Map() : index(measurement, "key", "measurement");
  for (const key of metrics.keys()) check(entries.has(key), "measurement");
  const engine = new Map();
  for (const [key, m] of entries) {
    check(validText(m.name) && directions.includes(m.direction) && layers.includes(m.layer)
      && targets.includes(m.target), "book");
    const row = metrics.get(key);
    engine.set(key, { ...m, measured: row ? measured(row) : undefined, measuredLayer: row?.layer,
      dominant: dominantTarget(row?.byTarget), trigger: row?.trigger, barrier: row?.barrier, tension: row?.tension, words: concepts(m.name) });
  }
  const used = new Set(), assigned = new Map();
  check(Array.isArray(overrides), "matches");
  for (const correction of overrides) {
    const { clave, key } = correction ?? {};
    check(refs.has(clave) && !assigned.has(clave) &&
      (key === null || (engine.has(key) && !used.has(key))), "matches");
    assigned.set(clave, { key, rule: "manual" });
    if (key !== null) used.add(key);
  }
  const pairs = [];
  const rows = reference.map(({ clave, nombre, direccion, capa, objetivo }) => {
    check(validText(nombre) && directions.includes(direccion) && layers.includes(capa)
      && targets.includes(objetivo), "reference");
    const words = concepts(nombre);
    if (!assigned.has(clave)) for (const [key, m] of engine) {
      if (used.has(key)) continue;
      const score = similarity(words, m.words);
      if (score >= 0.8) pairs.push({ clave, key, score });
    }
    return { clave, nombre, direccion, capa, objetivo };
  });
  const forward = uniqueBest(pairs, "clave"), reverse = uniqueBest(pairs, "key");
  for (const row of rows) {
    const best = forward.get(row.clave);
    const match = best?.pair;
    if (match && reverse.get(match.key)?.pair === match) {
      assigned.set(row.clave, { key: match.key, rule: "Dice " + match.score.toFixed(3) });
      used.add(match.key);
    }
    const decision = assigned.get(row.clave);
    row.rule = decision?.rule ?? (best ? "ambigua" : "sin par");
    row.match = engine.get(decision?.key);
  }
  const matched = rows.filter(r => r.match);
  const rates = directions.map(direction => {
    const group = rows.filter(r => r.direccion === direction);
    const found = group.filter(r => r.match);
    const hits = found.filter(r => r.match.measured === direction).length;
    return { direction, total: group.length, found: found.length, hits,
      proposed: found.filter(r => r.match.direction === direction).length,
      pass: group.length ? hits * 5 >= group.length * 4 : null };
  });
  return { rows, rates, found: matched.length, retained: matched.filter(r => r.match.measured !== undefined).length,
    newMotives: [...engine.values()].filter(m => !used.has(m.key)),
    proposedLayers: matched.filter(r => r.match.layer === r.capa).length,
    layers: matched.filter(r => r.match.measuredLayer === r.capa).length,
    dominantTargets: matched.filter(r => r.match.dominant === r.objetivo).length,
    targets: matched.filter(r => r.match.target === r.objetivo).length };
}
