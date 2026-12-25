import { captureQuote } from "@noisia/db/study-book/data-capture";
import { canonical, digest, getRefs, putRef, type Entry } from "@noisia/db/study-book/data-refs";
import { authorizeStudyScope, requireMap } from "@noisia/db/study-book/data-scope";
import { revisionStore, transaction } from "@noisia/db/study-book/composition-revisions";
import { claimEdition, type EditionLease } from "@noisia/db/study-book/edition-update";
import { session, type StudyDataContext } from "../study-data/scope";
import { references } from "../study-data/refresh";
import { evaluate } from "../study-data/run";
import { paintQuote } from "../study-data/capture";
import { studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import { dataToolNameSchema, quoteSchema } from "../study-spec/tools";
import { evaluateAssertion, parsePointer, resolvePointer } from "../study-spec/ref";
import { quoteForRole } from "../study-data/project";
import { scope, sources } from "./compose";
import type { Sources } from "./gates";
import { resolveDocument } from "../study-data/resolve";
import { editionEditor, ids, reviseTexts, type Editor } from "./edition-editor";

function root(e: Entry) {
  return (e.internal[e.ref_id] as { root: string }).root;
}

export function selectQuote(old: Entry, entries: Entry[], used: Set<string>) {
  const prior = quoteSchema.parse(old.snapshot);
  const options = entries.filter((e) => {
    if (e.kind !== "cita" || used.has(root(e))) return false;
    const q = quoteSchema.parse(e.snapshot);
    return (
      q.verified &&
      q.direction === prior.direction &&
      q.motive === prior.motive &&
      (!prior.country || q.country === prior.country)
    );
  });
  return options.find((e) => root(e) === root(old)) ?? options[0];
}

export function replaceVoice(d: StudyDocument, old: Entry, next: Entry) {
  const before = quoteForRole(quoteSchema.parse(old.snapshot), "client");
  const after = quoteForRole(quoteSchema.parse(next.snapshot), "client");
  for (const story of d.stories?.stories ?? [])
    for (const scene of story.scenes) {
      if (
        (scene.type === "quote" || scene.type === "post") &&
        scene.text === before.text &&
        scene.platform === before.network
      ) {
        scene.text = after.text;
        scene.platform = after.network;
        if (scene.type === "post" && scene.url) scene.url = after.url;
        delete scene.meta;
        delete scene.translation;
      }
    }
}

// Preserve the variables and require a rewritten finding before accepting
// a reversal of its measured comparison.
function comparisons(before: StudyDocument, d: StudyDocument, entries: Entry[]) {
  const refs = references(entries, "team");
  d.findings.claims.forEach((claim, i) => {
    for (const assertion of claim.asserts) {
      const valid = () =>
        evaluateAssertion(assertion, (p) => {
          const data = refs[parsePointer(p).ref];
          if (!data || typeof data === "string" || !("rows" in data)) throw Error("referencia_cambiada");
          const v = resolvePointer(p, data);
          if (typeof v !== "number") throw Error("referencia_cambiada");
          return v;
        });
      if (valid()) continue;
      if (before.findings.claims[i]?.text === claim.text) throw Error("edition_invalid");
      const inverse: Record<string, string> = {
        "<": ">=",
        ">": "<=",
        "<=": ">",
        ">=": "<",
        "==": "!=",
        "!=": "==",
      };
      assertion.expr = assertion.expr.replace(/<=|>=|==|!=|<|>/, (op) => inverse[op]!);
      if (!valid()) throw Error("edition_invalid");
    }
  });
}

export async function finishEdition(
  ctx: StudyDataContext,
  lease: EditionLease,
  editor?: Editor,
  presentation?: (draft: StudyDocument) => Promise<Pick<Sources, "theme" | "photos" | "refs">>,
) {
  const s = scope(ctx),
    pool = ctx.database;
  const request = { ...ctx, update: lease.id };
  const current = { ...s, update: lease.id };
  const store = revisionStore(pool, s);
  const head = await store.read();
  if (!head || head.revision !== lease.base) throw Error("revision_cambio");
  const d = studyDocumentSchema.parse(head.document);
  const captures = await transaction(pool, s, async (db) => {
    const active = await db.query(
      `UPDATE study_edition_updates SET lease_until=now()+interval '5 minutes'
      WHERE workspace_id=$1 AND study_id=$2 AND measurement_id=$3 AND lease=$4 AND actor_id=$5
        AND state='editing' AND lease_until>now()`,
      [s.workspace, s.study, lease.id, lease.lease, s.actor],
    );
    if (!active.rowCount) throw Error("lease_changed");
    return (
      await db.query<{ key: string; quote: string }>(
        `SELECT key,metadata->>'capture' quote FROM study_style_assets
      WHERE study_id=$1 AND key=ANY($2::text[]) AND metadata ? 'capture'`,
        [s.study, JSON.stringify(d).match(/a_[0-9a-f]{12}/g) ?? []],
      )
    ).rows;
  });
  const { period } = await session(request);
  const saved = await getRefs(pool, s, ids([d, captures]));
  const reads = new Map<string, Entry[]>();
  const mapping = new Map<string, string>();
  const used = new Set<string>();
  const evidence: Record<string, unknown> = {};
  const fresh: Entry[] = [];
  for (const old of saved.sort((a, b) => a.ref_id.localeCompare(b.ref_id))) {
    if (old.tool_version !== 1) throw Error("referencia_cambiada");
    const input = { ...(old.params.input as Record<string, unknown>) };
    if (canonical(input.periodo) === canonical(d.edition.period)) input.periodo = period;
    async function read(params: Record<string, unknown>) {
      const key = canonical([old.tool, params]);
      const found = reads.get(key);
      if (found) return found;
      const { entries } = await evaluate(dataToolNameSchema.parse(old.tool), params, request);
      await putRef(pool, current, entries);
      reads.set(key, entries);
      return entries;
    }
    const options = await read(input);
    let next = options.find((e) => e.kind === "dato");
    if (old.kind === "cita") {
      next = selectQuote(old, options, used);
      if (!next || root(next) !== root(old)) {
        const direccion = quoteSchema.parse(old.snapshot).direction;
        const expanded = { ...input, n: 12, direccion };
        next =
          selectQuote(old, await read(expanded), used) ??
          next ??
          selectQuote(old, await read({ ...expanded, cortas: true }), used);
      }
      if (!next) throw Error("cita_no_capturable");
      used.add(root(next));
      if (
        root(old) !== root(next) ||
        quoteSchema.parse(old.snapshot).text !== quoteSchema.parse(next.snapshot).text
      ) {
        replaceVoice(d, old, next);
        evidence[next.ref_id] = {
          replacement: quoteForRole(quoteSchema.parse(next.snapshot), "client").text,
        };
      }
    } else if (next) {
      const rows = (e: Entry) => (e.snapshot as { rows?: unknown }).rows;
      if (canonical(rows(old)) !== canonical(rows(next)))
        evidence[next.ref_id] = { before: rows(old), after: rows(next) };
    }
    if (!next) throw Error("referencia_cambiada");
    mapping.set(old.ref_id, next.ref_id);
    fresh.push(next);
  }
  for (const card of captures) {
    const quote = mapping.get(card.quote)!;
    const locale = d.edition.language;
    const key = await captureQuote(pool, current, quote, (c) => paintQuote(c, locale), locale);
    mapping.set(card.key, key);
    if (card.key !== key) evidence[key] = { replacement: true };
  }
  for (const chapter of d.plan.chapters)
    for (const proof of chapter.proof)
      if (canonical(proof.params.periodo) === canonical(d.edition.period)) proof.params.periodo = period;
  d.edition.period = period;
  const draft: StudyDocument = JSON.parse(
    JSON.stringify(d).replace(/[qca]_[0-9a-f]{12}/g, (key) => mapping.get(key) ?? key),
  );
  const before = structuredClone(draft);
  const changes = await reviseTexts(draft, evidence, editor ?? editionEditor(ctx, lease.base), async () => {
    comparisons(before, draft, fresh);
    // Resolve the actual client version, including story literals, before
    // committing either the new measurement or the revision pointer.
    const document = studyDocumentSchema.parse(draft);
    const { theme, photos, refs } = await (presentation
      ? presentation(document)
      : sources(ctx, document, "client"));
    resolveDocument(document, refs, { theme, photos, locale: document.edition.language, role: "client" });
  });
  const document = studyDocumentSchema.parse(draft);
  return store.save(
    {
      base: lease.base,
      key: "unit:" + digest(["edition", lease.id]),
      origin: "turno",
      input: { id: lease.id },
      reason: d.edition.language === "es-MX" ? "Actualización del estudio" : "Study update",
      document,
      authorship: head.authorship,
      suggestions: head.suggestions,
    },
    async (db) => {
      await requireMap(db, current, await authorizeStudyScope(db, current));
      const ready = await db.query(
        `UPDATE study_edition_updates SET state='ready',changes=$5,lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND study_id=$2 AND measurement_id=$3 AND lease=$4 AND actor_id=$6 AND state='editing'`,
        [s.workspace, s.study, lease.id, lease.lease, JSON.stringify(changes), s.actor],
      );
      if (!ready.rowCount) throw Error("lease_changed");
    },
  );
}

export async function runEdition(ctx: StudyDataContext) {
  const s = scope(ctx);
  const lease = await claimEdition(ctx.database, s);
  if (!lease) return;
  try {
    await finishEdition(ctx, lease);
  } catch (error) {
    await transaction(ctx.database, s, (db) =>
      db.query(
        `UPDATE study_edition_updates SET state='failed',lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND study_id=$2 AND measurement_id=$3 AND lease=$4`,
        [s.workspace, s.study, lease.id, lease.lease],
      ),
    );
    throw error;
  }
}
