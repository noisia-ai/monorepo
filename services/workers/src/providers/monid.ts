import { monidCountry, monidLanguage } from "@noisia/db/monid-labels";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { ConnectorAdapter, ConnectorInput, ConnectorPage } from "@noisia/db";
import { ProviderFailure, type CaptureFailureCode } from "./mention-connectors";
import { field, normalizeMonid, object, type RecordData } from "./monid-normalize";
import { initial, options, prepareRequest, recipes, reserveMicroUsd } from "./monid-recipes";

import type { WorkspaceEngineStorageV1 } from "../workers/signal-workspace-engine-storage";
import { persistOutput, recoverOutput } from "./monid-storage";

type Transport = {
  storage?: WorkspaceEngineStorageV1;
  send: (request: { url: URL; init: RequestInit }) => Promise<Response>;
  sleep: (ms: number) => Promise<unknown>;
};
const network: Transport = { send: ({ url, init }) => fetch(url, init), sleep };
const maxBytes = 32 * 1024 * 1024;
const maxRows = 500;

function cost(data: RecordData) {
  const value = object(data.cost).value;
  if (typeof value !== "number" && typeof value !== "string") return;
  const parts = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!parts) return;
  const digits = parts[1]! + (parts[2] ?? "");
  const point = parts[1]!.length + 6 + Number(parts[3] ?? 0);
  if (point > 19) return;
  const whole = BigInt(digits.slice(0, Math.max(0, point)).padEnd(point, "0") || "0");
  const units = whole + (/[1-9]/.test(digits.slice(Math.max(0, point))) ? 1n : 0n);
  return units <= 9223372036854775807n ? String(units) : undefined;
}

function unpack(output: unknown) {
  const root = object(output);
  const inner = object(root.data);
  const fields = { ...root, ...inner };
  const list = Array.isArray(output)
    ? output
    : [
        "results",
        "items",
        "videos",
        "search_item_list",
        "item_list",
        "posts",
        "comments",
        "places",
        "reviews",
        "articles",
        "data",
      ]
        .map((k) => fields[k])
        .find(Array.isArray);
  // A provider can rename its envelope. Walk containers only, leaving the
  // contents of a row (authors, media, etc.) to the network normalizer.
  const candidates: unknown[] = [];
  if (!list && !fields.noResults) {
    const pending = [root];
    while (pending.length) {
      const row = pending.pop()!;
      if (!Object.values(row).some(Array.isArray) && Object.keys(row).some((k) => /(^|_)id$|Id$|^url$/u.test(k))) {
        candidates.push(row);
        continue;
      }
      for (const child of Object.values(row)) {
        if (Array.isArray(child)) {
          for (const item of child) candidates.push(item);
        } else if (child && typeof child === "object") pending.push(object(child));
      }
    }
    if (!candidates.length) throw new Error("invalid_monid_output");
  }
  const items = (list ?? candidates).map(object).filter((r) => !r.noResults);

  const nested = items
    .slice()
    .reverse()
    .find((r) => r.next_page_token)?.next_page_token;
  const token = fields.nextCursor ?? fields.next_cursor ?? fields.next_page_token ?? nested ?? fields.cursor;
  const more = fields.has_more ?? fields.hasMore;
  const next = more === false || more === 0 || !token ? undefined : token;
  if (
    next !== undefined &&
    !((typeof next === "string" && next.length <= 4096) || (typeof next === "number" && Number.isSafeInteger(next)))
  )
    return { items, next: undefined };
  return { items, next };
}

type Prepared = ReturnType<typeof prepareRequest>;
function advance(i: ConnectorInput, p: Prepared, output: unknown) {
  const { state, filters, plan, target, end } = p;
  const { items, next } = i.replay ? { items: [], next: i.replay.next } : unpack(output);
  const archive: NonNullable<ConnectorPage["archive"]> | undefined =
    i.cacheable && !i.replay ? { rows: [], next } : undefined;
  const delivered = items.length;
  let skipped = 0;
  const finish = (cursor: string | null) => {
    if (delivered && skipped === delivered) throw Error("invalid_monid_output");
    return { rows, ...(state.backup ? { usedBackup: true } : {}), delivered: i.replay ? rows.length : delivered, cursor, skipped, ...(archive ? {archive} : {}) };
  };
  const rows: ConnectorPage["rows"] = [];
  if (i.project === "maps" && state.phase === "posts") {
    const countries = new Map(i.replay?.placeCountries);
    const contexts = new Map(i.replay?.placeContexts);
    const places = new Set<string>(i.replay?.places);
    for (const item of items) {
      const id = field(item, "place_id", "placeId", "id");
      if (!id) { skipped++; continue; }
      places.add(id);
      const context = [field(item,"name","title","place_name","placeName"),
        field(item,"category","categoryName","category_name","type"),
        field(item,"city","address","formatted_address","formattedAddress")]
        .filter(Boolean).map(value=>value!.replace(/\s+/gu," ").trim().slice(0,240)).join(" · ");
      if (context) contexts.set(id,context);
      const country = monidCountry(item);
      if (country) countries.set(id, country);
    }
    if (archive && contexts.size) archive.placeContexts = [...contexts];
    if (archive) archive.places = [...places];
    if (archive && countries.size) archive.placeCountries = [...countries];
    const parents = Array.from(places, (id) => ({ id, activity: 0, country: countries.get(id), context: contexts.get(id) }));
    return finish(parents.length ? JSON.stringify({ ...initial(state.start), phase: "reviews", parents }) : null);
  }
  const place = state.phase === "reviews" ? state.parents[0] : undefined;
  const parent = state.phase === "comments" ? state.parents[0] : undefined;
  const seen = new Set(state.seen);
  const current = new Set<string>();
  let newIds = 0;
  const from = Date.parse(i.from),
    until = Date.parse(i.until);
  const anchor = Date.parse(i.windowAnchor!);
  let latest = -Infinity;
  const normalized = i.replay?.rows ?? archive?.rows ?? [];
  for (const item of items) {
    let row;
    try {
      row = normalizeMonid(item, i.project, anchor, parent);
    } catch {
      skipped++;
      continue;
    }
    if (!row) {
      skipped++;
      continue;
    }
    normalized.push(row);
  }
  for (const row of normalized) {
    if (place) {
      row.type="review";
      row.thread=place.id;
      row.context=place.context ?? row.context;
      row.title=row.context ?? row.title;
    } else if (parent && parent.context) row.context=parent.context;
    const time = Date.parse(row.published);
    latest = Math.max(latest, time);
    current.add(row.id);
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    newIds++;
    if (time < from || time >= until) continue;
    const labels = i.replay
      ? { language: monidLanguage(row, row.text), country: monidCountry(row) }
      : row;
    const country = labels.country ?? (state.phase === "reviews" ? state.parents[0]?.country : undefined);
    rows.push({ ...row, language: labels.language, country });
    if (parent && ++state.taken >= filters.comments!.perPost) break;
    if (state.phase === "posts" && filters.comments && (row.url || i.project === "youtube")) {
      if (state.parents.some((p) => p.id === row.id)) continue;
      state.parents.push({
        id: row.id,
        url: row.url,
        context: row.text.trim().slice(0,4000) || row.title?.slice(0,4000),
        activity: (row.comments ?? 0) + (row.likes ?? 0) + (row.shares ?? 0),
      });
    }
  }
  if (state.phase === "posts" && filters.comments) {
    state.parents.sort((a, b) => b.activity - a.activity || a.id.localeCompare(b.id));
    state.parents = state.parents.slice(0, filters.comments.topPosts);
  }
  state.seen = [...current];
  state.dry = newIds ? 0 : state.dry + 1;
  state.retry = 0;
  if (
    target.pagination !== "single" &&
    next !== undefined &&
    state.dry < plan.dryPages &&
    !(
      latest !== -Infinity &&
      latest < from &&
      ["instagram", "youtube"].includes(i.project) &&
      state.phase === "posts"
    ) &&
    !(parent && state.taken >= filters.comments!.perPost)
  ) {
    state.token = next;
    return finish(JSON.stringify(state));
  }
  if (state.phase === "posts" && !state.singleInterval && end < until) {
    return finish(JSON.stringify({ ...initial(end), backup: !!i.backup, parents: state.parents, seen: state.seen }));
  }
  if (state.phase !== "posts") state.parents.shift();
  return finish(
    state.parents.length
      ? JSON.stringify({
          ...initial(state.start),
          parents: state.parents,
          phase: state.phase === "reviews" ? "reviews" : "comments",
        })
      : null,
  );
}

// One charged POST per committed reservation. GETs only resolve that purchase.
// Backoff is persisted by the dispatcher so a restart cannot bypass a fresh reservation.
export function monidConnector(key: string, io: Transport = network) {
  const fingerprint = createHash("sha256").update(key).digest("hex");
  function supports(i: ConnectorInput) {
    const parsed = options.safeParse(i.filters);
    return (
      !!key &&
      i.fingerprint === fingerprint &&
      i.provider === "monid" &&
      i.syntax === "keyword-v1" &&
      i.format === "monid-v1" &&
      i.axis === "publishedAt" &&
      Object.hasOwn(recipes, i.project) &&
      parsed.success &&
      (i.language === undefined || /^[a-z]{2}$/u.test(i.language)) &&
      (!i.backup || !!recipes[i.project]?.posts.backup) &&
      (!parsed.data.comments || !!recipes[i.project]?.comments) &&
      (i.project === "maps" ? !!parsed.data.location : !parsed.data.location) &&
      (i.project !== "instagram" || /^#?[\p{L}\p{N}_]+$/u.test(i.query.trim())) &&
      !!i.query.trim() &&
      i.query.length <= 500 &&
      !i.query.includes("\0") &&
      Date.parse(i.publishedFrom) <= Date.parse(i.from) &&
      Date.parse(i.from) < Date.parse(i.until) &&
      Date.parse(i.until) <= Date.parse(i.publishedUntil) &&
      Date.parse(i.until) <= Date.parse(i.windowAnchor!)
    );
  }
  function prepare(i: ConnectorInput) {
    if (!supports(i)) throw new ProviderFailure("rejected");
    return prepareRequest(i);
  }
  const capabilities = {
    provider: "monid",
    format: "monid-v1",
    syntax: "keyword-v1",
    adapter: "monid-run-v1",
    days: null,
    parallel: 2,
    maxRows,
    maxBytes,
    count: false,
    leaseSeconds: 420,
    reserveMicroUsd,
    splitCursor(input: ConnectorInput) {
      const original=prepare(input);
      const {state}=original;
      // The forward pass owns the other parents and intervals.
      const deferred=JSON.stringify({...state,singleInterval:true,
        parents:state.phase==="posts"?[]:state.parents.slice(0,1)});
      return {deferred,next:advance(input,original,[]).cursor};
    },
    backupCursor(input: ConnectorInput) {
      const { state, plan } = prepare(input);
      if (state.backup || !plan.backup) return null;
      delete state.token;
      return JSON.stringify({ ...state, backup: true, retry: 0, dry: 0 });
    },
    requestKey: (input: ConnectorInput) =>
      createHash("sha256").update(JSON.stringify(prepare(input).body)).digest("hex"),
  } as const;
  async function fetchPage(i: ConnectorInput): Promise<ConnectorPage> {
    const p = prepare(i);
    if (i.recoveryExhausted) throw new ProviderFailure("uncertain", undefined, i.recovery?.microUsd, "storage");
    if (i.replay) return { ...advance(i,p,null), bytes:0, microUsd:"0" };
    const signal = AbortSignal.timeout(360000);
    let stage: CaptureFailureCode = "download";
    let completed = false;
    async function checkpoint(cursor: NonNullable<ConnectorInput["recovery"]>) {
      stage = "storage";
      await i.checkpoint?.(cursor);
      stage = "format";
    }
    let bytes = 0,
      microUsd: string | undefined;
    async function read(url: URL, body?: unknown, download = false) {
      const headers = new Headers();
      if (!download) headers.set("Authorization", "Bearer " + key);
      if (body) headers.set("Content-Type", "application/json");
      stage = "download";
      const response = await io.send({
        url,
        init: {
          headers,
          method: body ? "POST" : "GET",
          body: body ? JSON.stringify(body) : undefined,
          signal,
          redirect: "error",
        },
      });
      if (response.redirected) throw new Error("unexpected_redirect");
      const reader = response.body?.getReader();
      let text = "";
      const decoder = new TextDecoder("utf8", { fatal: true });
      if (reader)
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > maxBytes) throw new ProviderFailure("uncertain", undefined, microUsd, "size", completed);
            text += decoder.decode(value, { stream: true });
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
      stage = "format";
      let data: unknown;
      try {
        data = JSON.parse(text + decoder.decode());
      } catch {
        if (response.ok) throw new Error("invalid_monid_response");
      }
      return { status: response.status, data };
    }
    try {
      const api = "https://api.monid.ai/v1/";
      const saved = i.recovery;
      if (saved?.stored) bytes = saved.stored.size_bytes;
      // Never fall through to POST when an attempt is already checkpointed.
      if (saved && !(saved.runId || saved.download || saved.stored)) throw new ProviderFailure("uncertain", undefined, undefined, "format");
      if (saved?.stored) stage = "storage";
      const first = saved
        ? {
            status: 200,
            data: saved.runId
              ? { runId: saved.runId, status: "PENDING" }
              : {
                  output: saved.download
                    ? { data: { download_link: saved.download } }
                    : await recoverOutput(i, io.storage),
                },
          }
        : await read(new URL(api + "run"), p.body);
      stage = "format";
      let data = object(first.data);
      const runId = field(data, "runId");
      if (runId && !/^[a-zA-Z0-9_-]{1,200}$/.test(runId)) throw new Error("invalid_run");
      microUsd = saved?.microUsd ?? cost(data);
      if (runId && !saved) await checkpoint({ runId, microUsd });
      if (first.status === 401 || first.status === 403)
        throw new ProviderFailure("service", undefined, runId ? microUsd : microUsd ?? "0");
      if (first.status >= 500 && (runId || first.status !== 503 || microUsd !== "0"))
        throw new ProviderFailure("uncertain", undefined, microUsd, "download");
      if (![200, 202, 429, 503].includes(first.status)) {
        if ([400, 404, 422].includes(first.status))
          throw new ProviderFailure("rejected", undefined, microUsd ?? "0");
        throw new Error("unknown_response");
      }
      if (first.status === 202 || ["QUEUED", "RUNNING", "PENDING"].includes(String(data.status))) {
        if (!runId) throw new Error("missing_run_id");
        let elapsed = 0;
        let delay = saved ? 0 : 1000;
        for (;;) {
          if ((elapsed += delay) > 330000 || signal.aborted) throw new ProviderFailure("uncertain", undefined, microUsd, "timeout");
          if (delay) await io.sleep(delay);
          const poll = await read(new URL(api + "runs/" + runId));
          if ([404, 410].includes(poll.status)) throw new ProviderFailure("missing_run", undefined, microUsd, "download");
          if ([429, 503].includes(poll.status)) {
            delay = 20000;
            continue;
          }
          delay = Math.min(delay * 2 || 1000, 15000);
          if (poll.status !== 200 && poll.status !== 202) throw new Error("invalid_poll");
          data = object(poll.data);
          if (data.runId !== undefined && data.runId !== runId) throw new Error("wrong_run");
          if (data.status === "COMPLETED" || data.status === "FAILED") break;
          if (poll.status !== 202 && !["QUEUED", "RUNNING", "PENDING"].includes(String(data.status)))
            throw new Error("unexpected_poll_status");
        }
      }
      const providerError = object(data.error);
      const upstream = ["COMPLETED", "FAILED"].includes(String(data.status)) ? Number(object(data.providerResponse).httpStatus) : NaN;
      const status = upstream >= 400 && upstream < 600 ? upstream :
        data.status === "FAILED" && first.status < 400
          ? Number(providerError.statusCode ?? providerError.status)
          : first.status;
      microUsd = cost(data) ?? microUsd;
      if (runId && microUsd !== undefined) await checkpoint({ runId, microUsd });
      if (status === 401 || status === 403)
        throw new ProviderFailure("service", undefined, microUsd);
      if (runId && status >= 500 && microUsd === undefined) throw new ProviderFailure("uncertain", undefined, undefined, "format");
      if (upstream >= 400 && (microUsd === undefined || (microUsd === "0" && cost(data) === undefined))) throw new ProviderFailure("uncertain", undefined, undefined, "format");
      if ((status === 429 || (status >= 500 && status < 600)) && (microUsd ?? "0") === "0") {
        const { state, plan } = p;
        const delay = plan.backoff[state.retry++];
        microUsd ??= "0";
        if (!delay || (state.retry === plan.backoff.length && (state.backup || !plan.backup)))
          throw new ProviderFailure("exhausted", undefined, microUsd);
        if (state.retry === plan.backoff.length) {
          state.retry = 0;
          state.backup = true;
          delete state.token;
        }
        return {
          rows: [],
          delivered: 0,
          bytes,
          microUsd,
          cursor: JSON.stringify(state),
          outcome: status === 429 ? "rate" : "server",
          retryAfterSeconds: delay,
        };
      }
      if (upstream >= 500 || upstream === 429)
        throw new ProviderFailure("uncertain", undefined, microUsd, "download", true);
      if (upstream >= 400) throw new ProviderFailure("rejected", undefined, microUsd);
      if (data.status === "FAILED" && (microUsd ?? "0") === "0") throw new ProviderFailure("rejected", undefined, "0");
      if (data.status && data.status !== "COMPLETED") throw new Error("unexpected_status");
      if (microUsd === undefined) throw new Error("missing_cost");
      completed = true;
      let output = data.output;
      const end = object(output);
      if (i.project === "instagram" && data.status === "COMPLETED" && microUsd === "0" &&
          end.found === false && end.data === null && end.reason === "not_found") output = [];
      const link = field(object(object(output).data), "download_link");
      if (!runId && !saved && i.checkpoint) {
        if (link && link.length > 8192) throw Error("invalid_download");
        stage = "storage";
        await checkpoint(
          link ? { download: link, microUsd } : { stored: await persistOutput(i, output, io.storage), microUsd },
        );
      }
      if (link) {
        stage = "download";
        const url = new URL(link);
        if (url.origin !== "https://sfs.monid.ai" || url.username || url.password) throw new Error("invalid_download");
        const download = await read(url, undefined, true);
        if (download.status !== 200) throw new ProviderFailure("uncertain", undefined, microUsd, "download");
        output = download.data;
      }
      stage = "format";
      return { ...advance(i, p, output), bytes, microUsd };
    } catch (err) {
      if (err instanceof ProviderFailure) throw err;
      const code = signal.aborted || (err instanceof Error && ["TimeoutError","AbortError"].includes(err.name))
        ? "timeout" : stage;
      throw new ProviderFailure("uncertain", undefined, microUsd, code, completed && code === "format");
    }
  }
  const adapter: ConnectorAdapter = { ...capabilities, supports, fetch: fetchPage };
  return { ...adapter, capabilities, prepare };
}
