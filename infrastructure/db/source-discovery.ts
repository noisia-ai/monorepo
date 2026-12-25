import { samplingLanguage } from "./source-market";
import { briefCollection } from "./brief-collection";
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
export type Probe = {
  raw?: number;
  usedBackup?: boolean;
  fresh: number;
  relevant: number;
  texts: string[];
  language?: string;
  country?: string;
};
// Timestamps and deltas are optional for plans stored before the change log.
type Version = { terms: string[]; backup: boolean; reason: string; changedAt?: string; added?: string[] };
export type Channel = {
  network: Network;
  versions: Version[];
  tested: string[];
  pending: { term: string; reason: string; dailyGrant?: string }[];
};
type Comments = { topPosts: number; perPost: number };
export type Period = { from: string; until: string };
export type SourceStep = Period & {
  retry?: number;
  dailyGrant?: string;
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
export function collection(answers: Record<string, unknown>, name: string, locale: string) {
  const input = briefCollection(answers);
  const terms = input.keywords.length ? input.keywords : [name];
  const channels = input.networks.map((n): Channel => {
    const network = (n === "google_maps" ? "maps" : n) as Network;
    const initial = [...new Set(terms.map((t) => queryFor(network, t)))].slice(0, 30);
    return { network, versions: [{ terms: initial, backup: false, reason: "brief" }], tested: [], pending: [] };
  });
  const comments =
    typeof input.comments === "object"
      ? { topPosts: input.comments.top_posts, perPost: input.comments.comments_per_post }
      : undefined;
  return { months: input.history_months, channels, comments, language: samplingLanguage(answers.markets, locale) };
}
export function sourceWindows(approved: Date, months: number) {
  const end = approved.getTime() - 10 * 60_000,
    span = 30 * 86400000;
  return Array.from({ length: months }, (_, n) => ({
    from: new Date(end - (n + 1) * span).toISOString(),
    until: new Date(end - n * span).toISOString(),
  }));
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
function recordChange(c: Channel, terms: string[], backup: boolean, reason: string) {
  const previous = latest(c);
  const added = terms.filter(t => !previous.terms.includes(t));
  c.versions.push({ terms, backup, reason, added, changedAt: new Date().toISOString() });
}
export function changeRecipe(c: Channel, backup: boolean, reason: string) {
  if (backup && !("fallback" in catalog[c.network])) throw Error("missing_fallback");
  if (latest(c).backup !== backup) {
    c.pending = [];
    recordChange(c,latest(c).terms,backup,reason);
  }
}
export function candidate(c: Channel, value: string, reason: string, dailyGrant?: string) {
  if (latest(c).terms.length + c.pending.length >= c.versions[0]!.terms.length + 20) return false;
  const term = queryFor(c.network, value);
  if (
    [...c.tested, ...c.versions.flatMap((v) => v.terms), ...c.pending.map((p) => p.term)].some(
      (t) => fold(t) === fold(term),
    )
  )
    return false;
  c.pending.push({ term, reason, ...(dailyGrant ? {dailyGrant} : {}) });
  return true;
}
export function decide(c: Channel, p: Probe, term?: string, reason = "cooccurrence", expectedVersion?: number) {
  const current = latest(c);
  if (expectedVersion !== undefined && c.versions.length !== expectedVersion) return "reject";
  if (term) {
    c.pending = c.pending.filter((item) => item.term !== term);
    c.tested.push(term);
    if (p.fresh < 5 || p.relevant * 2 <= p.fresh || current.terms.length >= c.versions[0]!.terms.length + 20)
      return "reject";
    recordChange(c,[...current.terms, term],current.backup,reason);
  } else if (!(p.raw ?? p.fresh) && !p.usedBackup && !current.backup && "fallback" in catalog[c.network]) {
    changeRecipe(c, true, "low_yield");
    return "retry";
  }
  return "continue";
}
export function revert(c: Channel, version: number, expected: number) {
  const prior = c.versions[version - 1];
  if (!prior || expected !== c.versions.length || version >= expected) throw Error("stale_version");
  recordChange(c,prior.terms,prior.backup,"revert " + version);
  c.pending = [];
}
type Evidence = { text: string; relevance?: string | null; focus?:string|null; language?:string|null };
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
  "para como esta pero sobre también tiene esto desde porque cuando entre este esto that with from this have your https http para todos donde solo cosas cosa gente algo nada todo mucho siempre ahora gracias hola bien bueno buena mejor mismo misma dice hacer hace gran tener puede sabe aquí aqui muy mas más otro otra unas unos también tiempo día dias días today yesterday things people thing something good best time like when just very more other what only them than will joke logistics".split(
    " ",
  ),
);
type Admission={language:string;lexicon:string[]};
export function vocabulary(batch: Evidence[], background: Evidence[], terms: string[], admission?:Admission) {
  // Co-occurrence alone is not category evidence. Limit ordinary words to
  // the governed vocabulary. New compound tags must carry an approved stem.
  const lexicon=new Set(admission?.lexicon.map(fold));
  const stems=admission ? [...terms,...lexicon].map(term=>fold(term).replace(/[^\p{L}\p{N}]/gu,""))
    .filter(term=>term.length>=4 && !stop.has(term)) : [];
  if(admission) batch=batch.filter(row=>row.focus==="about" &&
    row.language?.trim().toLowerCase().split(/[-_]/u)[0]===admission.language);
  const counts = new Map<string, number[]>(),
    known = new Set(terms.flatMap((t) => fold(t).split(/\s+/u)));
  const observe = (row: Evidence, index: number) => {
    for (const token of new Set(
      fold(row.text)
        .replace(/(?:https?:\/\/|@)\S+/gu, "")
        .match(/#?[\p{L}][\p{L}\p{N}_]{3,59}/gu),
    )) {
      const bare=token.replace(/^#/,"");
      if (stop.has(bare) || known.has(token) || known.has(bare)) continue;
      if(admission && !lexicon.has(bare) &&
        !(token.startsWith("#") && stems.some(stem=>bare!==stem && (bare.startsWith(stem)||bare.endsWith(stem))))) continue;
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
    include: ranked.filter((x) => x.hits >= 2 && x.noise === 0 && (!background.length || x.score > 1)).slice(0, 5),
    exclude: ranked.filter((x) => x.noise >= 2).slice(0, 5),
  };
}

export type Capture = { id: string; status: string; reason: string | null; step: SourceStep; summary?: Probe | null };
const finished = (r: Capture) => ["accepted", "empty", "partial", "failed"].includes(r.status);
export function prioritizeTikTok(terms:string[], rows:{term:string;received:number;matches:number}[]) {
  const totals=new Map<string,{received:number;matches:number}>();
  for (const row of rows) {
    const key=fold(row.term);
    const total=totals.get(key) ?? {received:0,matches:0};
    total.received+=row.received;
    total.matches+=row.matches;
    totals.set(key,total);
  }
  function share(term:string) {
    const total=totals.get(fold(term));
    return total?.received ? total.matches/total.received : 0;
  }
  return [...terms].sort((a,b)=>share(b)-share(a));
}

export function nextSteps(plan: Plan, runs: Capture[], tikTokOrder?:string[]) {
  const closed = new Set(runs.filter((r) => r.reason === "closed").map((r) => r.step.network));
  if (closed.size) plan = { ...plan, channels: plan.channels.filter((c) => !closed.has(c.network)) };
  const retries = plan.channels.flatMap((c) => {
    const prior = runs.filter((r) => r.step.network === c.network).at(-1);
    if (
      prior?.status !== "failed" ||
      (prior.step.probe === "candidate" && (prior.step.version !== c.versions.length ||
        !c.pending.some(item => item.term === prior.step.term))) ||
      (prior.step.retry ?? 0) >= 3 ||
      prior.reason === "format_fault" ||
      prior.reason === "provider_exhausted" ||
      prior.reason === "authority" ||
      prior.reason === "closed" ||
      prior.reason === "superseded" ||
      prior.reason === "scope"
    )
      return [];
    return [{ ...prior.step, retry: (prior.step.retry ?? 0) + 1 }];
  });
  if (retries.length) return retries;
  const initial = runs.filter((r) => r.step.probe === "initial");
  const missing = plan.channels.filter(
    (c) => !initial.some((r) => r.step.network === c.network && r.step.backup === latest(c).backup),
  );
  if (missing.length) return missing.map((c) => stepFor(plan, c, plan.windows[0]!, latest(c).terms[0]!, "initial"));
  if (initial.some((r) => !finished(r) && r.reason === "sample_review")) return [];
  const free = plan.channels.filter((c) => !runs.some((r) => r.step.network === c.network && !finished(r)));
  const probes = free
    .filter((c) => c.pending.length)
    .map((c) => {
      const item = c.pending[0]!;
      return {...stepFor(plan, c, plan.windows[0]!, item.term, "candidate", item.reason), dailyGrant:item.dailyGrant};
    });
  if (probes.length) return probes;
  for (const period of plan.windows) {
    const steps: SourceStep[] = [];
    for (const c of free) {
      const terms = c.network==="tiktok" && tikTokOrder ? tikTokOrder : latest(c).terms;
      const term = terms.find(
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
