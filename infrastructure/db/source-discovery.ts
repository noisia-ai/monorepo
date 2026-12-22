import type { ConnectorMention } from "./signal-connector-contract";

export const catalog = {
  x: {
    content: "posts",
    dates: "daily",
    yield: "~180/query",
    primary: "EveryInfra",
    cost: "cheap",
    fallback: "Apify",
    fallbackCost: "expensive",
    comments: false,
  },
  instagram: {
    content: "hashtag",
    dates: "local",
    yield: "16–21/page",
    primary: "AnyAPI",
    cost: "medium",
    fallback: "EveryInfra",
    fallbackCost: "cheap",
    comments: true,
  },
  tiktok: {
    content: "videos",
    dates: "relative",
    yield: "110–180/query",
    primary: "ScrapeCreators",
    cost: "medium",
    fallback: "UnlimitedScrapers",
    fallbackCost: "medium",
    comments: true,
  },
  youtube: { content: "videos", dates: "local", yield: "20/page", primary: "Crawl4AI", cost: "cheap", comments: true },
  news: {
    content: "articles",
    dates: "weekly",
    yield: "20/page",
    primary: "EveryInfra",
    cost: "cheap",
    fallback: "LiteScrape",
    fallbackCost: "cheap",
    comments: false,
  },
  facebook: {
    content: "posts",
    dates: "weekly",
    yield: "20/page",
    primary: "AnyAPI",
    cost: "expensive",
    comments: true,
  },
  maps: { content: "reviews", dates: "local", yield: "100/place", primary: "Crawl4AI", cost: "cheap", comments: false },
} as const;
export type Network = keyof typeof catalog;
export type Probe = { fresh: number; relevant: number; texts: string[]; language?: string; country?: string };
type Version = { terms: string[]; backup: boolean; reason: string };
export type Channel = {
  network: Network;
  versions: Version[];
  tested: string[];
  pending: { term: string; reason: string }[];
};
type Comments = { topPosts: number; perPost: number };
export type Period = { from: string; until: string };
export type SourceStep = Period & {
  network: Network;
  version: number;
  term: string;
  backup: boolean;
  language: string;
  comments?: Comments;
  probe?: "initial" | "candidate";
  reason?: string;
};
export type Plan = { channels: Channel[]; windows: Period[]; language: string; comments?: Comments };
export const latest = (c: Channel) => c.versions.at(-1)!;
const fold = (term: string) => term.normalize("NFKC").toLowerCase().trim();
export function queryFor(network: Network, input: string) {
  const term = input.trim();
  if (!term || term.length > 120 || /[\u0000-\u001f]/u.test(term)) throw Error("invalid_term");
  if (network !== "instagram") return term;
  const tag = term.replace(/[^\p{L}\p{N}_]/gu, "");
  if (!tag) throw Error("invalid_hashtag");
  return "#" + tag;
}
// Temporary adapter until brief-chat (#842) exports briefCollection on develop.
export function collection(answers: Record<string, unknown>, name: string, locale: string) {
  const raw = answers.history_months ?? 3;
  const months = Number(Array.isArray(raw) ? String(raw[0]).replace(/^m/, "") : raw);
  const networks = answers.networks ?? Object.keys(catalog);
  const keywords = answers.keywords ?? "";
  const terms = (typeof keywords === "string" ? keywords.split(/[\n,]+/u) : Array.isArray(keywords) ? keywords : [])
    .map((t) => String(t).trim())
    .filter(Boolean);
  if (!terms.length) terms.push(name);
  if (![1, 3, 12, 24].includes(months) || !Array.isArray(networks) || !networks.length || terms.length > 100)
    throw Error("invalid_collection");
  const channels = [...new Set(networks.map((n) => (n === "google_maps" ? "maps" : String(n))))].map((n): Channel => {
    if (!Object.hasOwn(catalog, n)) throw Error("invalid_network");
    const network = n as Network;
    return {
      network,
      versions: [{ terms: [...new Set(terms.map((t) => queryFor(network, t)))], backup: false, reason: "brief" }],
      tested: [],
      pending: [],
    };
  });
  const settings = Array.isArray(answers.comments)
    ? answers.comments[0] === "yes"
      ? answers
      : null
    : answers.comments;
  let comments: Comments | undefined;
  if (settings && typeof settings === "object" && "top_posts" in settings && "comments_per_post" in settings) {
    comments = { topPosts: Number(settings.top_posts), perPost: Number(settings.comments_per_post) };
    if (
      !Number.isInteger(comments.topPosts) ||
      !Number.isInteger(comments.perPost) ||
      comments.topPosts < 1 ||
      comments.topPosts > 50 ||
      comments.perPost < 1 ||
      comments.perPost > 500
    )
      throw Error("invalid_comments");
  } else if (settings) throw Error("invalid_comments");
  const language = String(answers.language ?? locale)
    .toLowerCase()
    .split(/[-_]/)[0]!;
  return { months, channels, comments, language };
}
export function stepFor(
  plan: Plan,
  c: Channel,
  period: Period,
  term: string,
  probe?: SourceStep["probe"],
  reason?: string,
): SourceStep {
  return {
    ...period,
    network: c.network,
    term,
    version: c.versions.length,
    backup: latest(c).backup,
    language: plan.language,
    comments: catalog[c.network].comments ? plan.comments : undefined,
    probe,
    reason,
  };
}
export function changeRecipe(c: Channel, backup: boolean, reason: string) {
  if (backup && !("fallback" in catalog[c.network])) throw Error("missing_fallback");
  if (latest(c).backup !== backup) c.versions.push({ ...latest(c), backup, reason });
}
export function candidate(c: Channel, value: string, reason: string) {
  const term = queryFor(c.network, value);
  if (
    [...c.tested, ...c.versions.flatMap((v) => v.terms), ...c.pending.map((p) => p.term)].some(
      (t) => fold(t) === fold(term),
    )
  )
    return false;
  c.pending.push({ term, reason });
  return true;
}
export function decide(c: Channel, p: Probe, term?: string, reason = "cooccurrence") {
  const current = latest(c);
  if (term) {
    c.pending = c.pending.filter((item) => item.term !== term);
    c.tested.push(term);
    if (!p.fresh || p.relevant * 2 <= p.fresh) return "reject";
    c.versions.push({ ...current, terms: [...current.terms, term], reason });
  } else if (!p.fresh && !current.backup && "fallback" in catalog[c.network]) {
    changeRecipe(c, true, "low_yield");
    return "retry";
  }
  return "continue";
}
export function revert(c: Channel, version: number, expected: number) {
  const prior = c.versions[version - 1];
  if (!prior || expected !== c.versions.length || version >= expected) throw Error("stale_version");
  c.versions.push({ ...prior, reason: "revert " + version });
  c.pending = [];
}
type Evidence = { text: string; relevance?: string | null };
function anchored(row: Evidence, terms: string[]) {
  if (row.relevance && row.relevance !== "unknown") return row.relevance === "relevant";
  const words = " " + fold(row.text).replace(/[^\p{L}\p{N}_]+/gu, " ") + " ";
  return terms.some((t) =>
    words.includes(
      " " +
        fold(t)
          .replace(/[^\p{L}\p{N}_]+/gu, " ")
          .trim() +
        " ",
    ),
  );
}
function common(values: (string | undefined)[]) {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}
export function summarize(rows: (ConnectorMention & Evidence)[], terms: string[]): Probe {
  return {
    fresh: rows.length,
    relevant: rows.filter((row) => anchored(row, terms)).length,
    texts: rows.slice(0, 4).map((r) => r.text.slice(0, 160)),
    language: common(rows.map((r) => r.language)),
    country: common(rows.map((r) => r.country)),
  };
}
const stop = new Set(
  "para como esta pero sobre también tiene esto desde porque cuando entre este esto that with from this have your https http para todos donde solo".split(
    " ",
  ),
);
export function vocabulary(batch: Evidence[], background: Evidence[], terms: string[]) {
  const counts = new Map<string, number[]>(),
    known = new Set(terms.flatMap((t) => fold(t).split(/\s+/u)));
  const observe = (row: Evidence, index: number) => {
    for (const token of new Set(
      fold(row.text)
        .replace(/(?:https?:\/\/|@)\S+/gu, "")
        .match(/#?[\p{L}][\p{L}\p{N}_]{3,59}/gu),
    )) {
      if (stop.has(token) || known.has(token) || known.has(token.replace(/^#/, ""))) continue;
      const n = counts.get(token) ?? [0, 0, 0];
      n[index] = n[index]! + 1;
      counts.set(token, n);
    }
  };
  for (const row of batch) observe(row, anchored(row, terms) ? 0 : 1);
  for (const row of background) observe(row, 2);
  const ranked = [...counts]
    .map(([term, n]) => ({
      term,
      hits: n[0]!,
      noise: n[1]!,
      background: n[2]!,
      score:
        ((n[0]! + 1) / (batch.length + 2) / ((n[2]! + 1) / (background.length + 2))) * (term.startsWith("#") ? 2 : 1),
    }))
    .sort((a, b) => b.score - a.score || b.hits - a.hits);
  return {
    include: ranked.filter((x) => x.hits >= 2 && x.hits > x.noise && (!background.length || x.score > 1)).slice(0, 5),
    exclude: ranked.filter((x) => x.noise >= 2 && !x.hits).slice(0, 5),
  };
}

export type Capture = { id: string; status: string; reason: string | null; step: SourceStep; summary?: Probe | null };
const finished = (r: Capture) => ["accepted", "empty", "partial", "failed"].includes(r.status);
export function nextSteps(plan: Plan, runs: Capture[]) {
  const initial = runs.filter((r) => r.step.probe === "initial");
  const missing = plan.channels.filter(
    (c) => !initial.some((r) => r.step.network === c.network && r.step.backup === latest(c).backup),
  );
  if (missing.length) return missing.map((c) => stepFor(plan, c, plan.windows[0]!, latest(c).terms[0]!, "initial"));
  if (initial.some((r) => !finished(r) && r.reason === "sample_review")) return [];
  const free = plan.channels.filter((c) => !runs.some((r) => r.step.network === c.network && !finished(r)));
  const probes = free
    .filter((c) => c.pending.length)
    .map((c) => stepFor(plan, c, plan.windows[0]!, c.pending[0]!.term, "candidate", c.pending[0]!.reason));
  if (probes.length) return probes;
  for (const period of plan.windows) {
    const steps: SourceStep[] = [];
    for (const c of free) {
      const term = latest(c).terms.find(
        (t) =>
          !runs.some(
            (r) => r.step.network === c.network && r.step.from === period.from && fold(r.step.term) === fold(t),
          ),
      );
      if (term) steps.push(stepFor(plan, c, period, term));
    }
    if (steps.length || runs.some((r) => r.step.from === period.from && !finished(r))) return steps;
  }
  return [];
}
