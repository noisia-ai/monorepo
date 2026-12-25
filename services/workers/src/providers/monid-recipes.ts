import { z } from "zod";
import type { ConnectorInput } from "@noisia/db";
import type { Parent, RecordData } from "./monid-normalize";

const count = z.number().int().positive().safe();
export const options = z
  .object({
    comments: z
      .object({ topPosts: count.max(50), perPost: count.max(500) })
      .strict()
      .optional(),
    location: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

type Context = {
  q: string;
  language?: string;
  proxyRegion?: string;
  start: string;
  end: string;
  last: string;
  location?: string;
  parent?: Parent;
  period: string;
};
type Route = {
  reserve: number;
  provider: string;
  endpoint: string;
  params: "body" | "queryParams";
  pagination: "cursor" | "page_token" | "single";
  build: (context: Context) => RecordData;
};
function route(
  reserve: number,
  provider: string,
  endpoint: string,
  pagination: Route["pagination"],
  build: Route["build"],
  params: Route["params"] = "body",
): Route {
  return { reserve, provider, endpoint, params, pagination, build };
}
type Recipe = { primary: Route; backup?: Route; days?: number; dryPages: number; backoff: readonly number[] };
function recipe(primary: Route, backup?: Route, days?: number): Recipe {
  return { primary, backup, days, dryPages: 2, backoff: [20, 25] };
}
const byUrl = ({ parent }: Context) => ({ url: parent!.url });
const hashtag = ({ q }: Context) => ({ hashtag: q.replace(/^#/, "") });
const news = ({ q, start, end }: Context) => q + " after:" + start + " before:" + end;
export const recipes: Record<string, { posts: Recipe; comments?: Recipe; reviews?: Recipe }> = {
  tiktok: {
    posts: recipe(
      route(
        7200,
        "scrapecreators",
        "/tiktok/search-keyword",
        "cursor",
        ({ q, period, proxyRegion }) => ({
          query: q, date_posted: period, trim: true, ...(proxyRegion && { region: proxyRegion }),
        }),
        "queryParams",
      ),
      route(
        5100,
        "unlimitedscrapers",
        "/tiktok/search-keyword",
        "cursor",
        ({ q, period }) => ({ query: q, date_posted: period, count: 30, fields: "clean" }),
        "queryParams",
      ),
    ),
    comments: recipe(
      route(400, "anyapi", "/tiktok.video_comments", "cursor", (c) => ({ ...byUrl(c), route: "baboon" })),
      route(560, "everyinfra", "/tiktok/comments", "page_token", (c) => ({ ...byUrl(c), limit: 20 })),
    ),
  },
  x: {
    posts: recipe(
      route(3960, "everyinfra", "/twitter/search", "page_token", ({ q, start, end, language }) => ({
        keyword: q + (language ? " lang:" + language : "") + " since:" + start + " until:" + end,
        sort: "latest",
        limit: 100,
      })),
      route(76000, "apify", "/apidojo/tweet-scraper", "single", ({ q, start, end, language }) => ({
        searchTerms: [q],
        ...(language && { tweetLanguage: language }),
        sort: "Latest",
        start,
        end,
        maxItems: 200,
      })),
      1,
    ),
  },
  instagram: {
    posts: recipe(
      route(2520, "anyapi", "/instagram.hashtag_recent_posts", "cursor", hashtag),
      route(560, "everyinfra", "/instagram/hashtag", "single", (c) => ({ ...hashtag(c), limit: 30 })),
    ),
    comments: recipe(route(500, "anyapi", "/instagram.post_comments", "cursor", byUrl)),
  },
  facebook: {
    posts: recipe(
      route(10600, "anyapi", "/facebook.search_posts", "single", ({ q, start, last }) => ({
        query: q,
        startDate: start,
        endDate: last,
        limit: 20,
      })),
      undefined,
      7,
    ),
    comments: recipe(
      route(1280, "anyapi", "/facebook.post_comments", "cursor", (c) => ({ ...byUrl(c), route: "scrapecreators" })),
    ),
  },
  youtube: {
    posts: recipe(route(280, "crawl4ai", "/youtube/search", "cursor", ({ q }) => ({ query: q, limit: 20 }))),
    comments: recipe(
      route(1400, "crawl4ai", "/youtube/comments", "cursor", ({ parent }) => ({ video: parent!.id, limit: 100 })),
    ),
  },
  news: {
    posts: recipe(
      route(800, "everyinfra", "/google_news/search", "single", (c) => ({
        keyword: news(c), limit: 20, ...(c.language && { language: c.language }),
      })),
      route(200, "litescrape", "/google/news", "single", (c) => ({
        q: news(c), limit: 100, ...(c.language && { hl: c.language }),
      }), "queryParams"),
      7,
    ),
  },
  maps: {
    posts: recipe(
      route(200, "crawl4ai", "/google/maps-places", "single", ({ q, location }) => ({ query: q, location, limit: 20 })),
    ),
    reviews: recipe(
      route(200, "crawl4ai", "/google/maps-reviews", "single", ({ parent }) => ({
        place: parent!.id,
        limit: 100,
        sort: "newest",
      })),
    ),
  },
};

export type Progress = {
  start: number;
  phase: "posts" | "comments" | "reviews";
  singleInterval?: boolean;
  token?: string | number;
  seen: string[];
  dry: number;
  parents: Parent[];
  taken: number;
  retry: number;
  backup: boolean;
};
export function initial(start: number): Progress {
  return { start, phase: "posts", seen: [], dry: 0, parents: [], taken: 0, retry: 0, backup: false };
}
const day = 86400000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export function prepareRequest(i: ConnectorInput) {
  const filters = options.parse(i.filters);
  const network = recipes[i.project]!;
  const state: Progress = i.cursor ? JSON.parse(i.cursor) : initial(Math.floor(Date.parse(i.from) / day) * day);
  if (!i.cursor && i.backup) state.backup = true;
  const plan = network[state.phase]!;
  const target = state.backup ? plan.backup! : plan.primary;
  const end = Math.min(Math.ceil(Date.parse(i.until) / day) * day, state.start + (plan.days ?? Infinity) * day);
  const age = (Date.parse(i.windowAnchor!) - Date.parse(i.from)) / day;
  const args = target.build({
    q: i.query.trim(),
    language: i.language,
    proxyRegion: i.proxyRegion,
    start: isoDay(state.start),
    end: isoDay(end),
    last: isoDay(end - 1),
    location: filters.location,
    parent: state.parents[0],
    period: age <= 90 ? "last-3-months" : "all-time",
  });
  // Only send limit on endpoints that support it. Other endpoints expose
  // fixed pages, so the normalizer enforces the same allowance locally.
  if (state.phase === "comments" && filters.comments && typeof args.limit === "number") {
    const remaining = filters.comments.perPost - state.taken;
    if (remaining <= 0) throw Error("comment_limit_reached");
    args.limit = Math.min(args.limit, remaining);
  }
  if (state.token !== undefined && target.pagination !== "single") args[target.pagination] = state.token;
  return {
    state,
    plan,
    target,
    end,
    filters,
    body: { provider: target.provider, endpoint: target.endpoint, input: { [target.params]: args } },
  };
}

// Server-side estimates in integer microUSD per POST, based on documented batch sizes.
// Include the most expensive fallback and all enabled phases before admitting a call.
export function reserveMicroUsd(input: ConnectorInput) {
  const network = recipes[input.project]!;
  const phases = [network.posts, network.reviews, input.filters.comments ? network.comments : undefined];
  return String(Math.max(...phases.map((phase) => Math.max(phase?.primary.reserve ?? 0, phase?.backup?.reserve ?? 0))));
}
