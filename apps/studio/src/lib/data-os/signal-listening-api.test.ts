import test from "node:test";
import assert from "node:assert/strict";
import { mfpIntent } from "./mfp-ui-state";
import type { SignalListeningStateV1 } from "@noisia/db";
import { signalListeningAttributesV1 } from "./signal-listening-api";
import { clientListeningStateV1, isSignalListeningEnabled, listeningKeyFromLabelV1, listeningMapEditSchemaV1, listeningRunInputSchemaV1, listeningSaveInputSchemaV1,
  readsWholeListeningSetup } from "./signal-listening-api";
import { studyCreateInputSchemaV1, studyNamesFromTextV1, studyPromotionInputSchemaV1 } from "./signal-study-api";

test("keys come from the text, stay ASCII and never collide", () => {
  assert.equal(listeningKeyFromLabelV1("¿Qué tipo de comentario es?", new Set()), "que_tipo_de_comentario_es");
  assert.equal(listeningKeyFromLabelV1("Queja", new Set(["queja"])), "queja_2");
  assert.equal(listeningKeyFromLabelV1("2 por 1", new Set()), "q_2_por_1");
  assert.equal(listeningKeyFromLabelV1("¡¡!!", new Set()), "question");
  assert.match(listeningKeyFromLabelV1("x".repeat(200), new Set()), /^[a-z][a-z0-9_]{0,63}$/u);
});

test("a saved question needs text, a scope and at least two defined options", () => {
  const question = { key: "comment_type", text: "What kind of comment is this?", scope: "consumer_category", active: true,
    options: [{ key: "praise", definition: "Praises." }, { key: "complaint", definition: "Complains." }] };
  assert.equal(listeningSaveInputSchemaV1.safeParse({ expected_revision: 0, questions: [question] }).success, true);
  assert.equal(listeningSaveInputSchemaV1.safeParse({ expected_revision: 0, questions: [{ ...question, options: question.options.slice(0, 1) }] }).success, false);
  assert.equal(listeningSaveInputSchemaV1.safeParse({ expected_revision: 0, questions: [{ ...question, scope: "everyone" }] }).success, false);
  assert.equal(listeningSaveInputSchemaV1.safeParse({ expected_revision: 0, questions: [{ ...question, wire: {} }] }).success, false);
  assert.equal(listeningSaveInputSchemaV1.safeParse({ expected_revision: -1, questions: [] }).success, false);
});

test("a run always carries a bounded spending cap and the feature is off by default", () => {
  const idempotency_key = "00000000-0000-4000-8000-000000000001";
  assert.equal(listeningRunInputSchemaV1.safeParse({ cap_micro_usd: 500_000, idempotency_key }).success, true);
  assert.equal(listeningRunInputSchemaV1.safeParse({ cap_micro_usd: 500_000 }).success, false, "a run without a request key could be queued twice");
  assert.equal(listeningRunInputSchemaV1.safeParse({ idempotency_key }).success, true, "nobody types a ceiling: the server sets it");
  assert.equal(listeningRunInputSchemaV1.safeParse({ cap_micro_usd: 1, idempotency_key }).success, true, "no least amount");
  assert.equal(listeningRunInputSchemaV1.safeParse({ cap_micro_usd: 0, idempotency_key }).success, false);
  assert.equal(listeningRunInputSchemaV1.safeParse({ cap_micro_usd: 900_000_000, idempotency_key }).success, false);
  // The same body the Studio mutation hook sends.
  assert.equal(listeningRunInputSchemaV1.safeParse(mfpIntent({ cap_micro_usd: 500_000 }, "POST", idempotency_key).body).success, true);
  assert.equal(isSignalListeningEnabled({}), false);
  assert.equal(isSignalListeningEnabled({ NOISIA_SIGNAL_LISTENING_ENABLED: "true" }), true);
});

test("a correction of the map is one of three operations, with or without the retry key of the mutation hook", () => {
  const root_id = "00000000-0000-4000-8000-000000000002", key = "00000000-0000-4000-8000-000000000001";
  assert.equal(listeningMapEditSchemaV1.safeParse(mfpIntent({ operation: "remove_label", topic_key: "price", root_id }, "POST", key).body).success, true);
  assert.equal(listeningMapEditSchemaV1.safeParse({ operation: "move_label", root_id, from_topic_key: "price", to_topic_key: "taste" }).success, true);
  assert.equal(listeningMapEditSchemaV1.safeParse({ operation: "merge_topics", source_topic_key: "price", target_topic_key: "taste" }).success, true);
  assert.equal(listeningMapEditSchemaV1.safeParse({ operation: "merge_topics", source_topic_key: "Price", target_topic_key: "taste" }).success, false);
  assert.equal(listeningMapEditSchemaV1.safeParse({ operation: "remove_label", topic_key: "price", root_id: "not-a-uuid" }).success, false);
  assert.equal(listeningMapEditSchemaV1.safeParse({ operation: "rename_topic", topic_key: "price" }).success, false, "renaming keeps its own door");
  assert.equal(listeningMapEditSchemaV1.safeParse({ operation: "remove_label", topic_key: "price", root_id, extra: 1 }).success, false);
});

test("a study is created with its subject; its ceiling is the server's to set", () => {
  const subject = { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: ["Brand Two"], alternatives: [] };
  const key = "00000000-0000-4000-8000-000000000001";
  assert.equal(studyCreateInputSchemaV1.safeParse(mfpIntent({ name: "T&B", subject, cap_micro_usd: 6_000_000 }, "POST", key).body).success, true);
  assert.equal(studyCreateInputSchemaV1.safeParse({ name: "T&B", subject, cap_micro_usd: 6_000_000 }).success, false, "a study without a request key could be created twice");
  // The form sends no ceiling, and there is no least amount for a caller that names one.
  assert.equal(studyCreateInputSchemaV1.safeParse(mfpIntent({ name: "T&B", subject }, "POST", key).body).success, true);
  assert.equal(studyCreateInputSchemaV1.safeParse({ name: "T&B", subject, cap_micro_usd: 5_999_999, idempotency_key: key }).success, true);
  assert.equal(studyCreateInputSchemaV1.safeParse({ name: "T&B", subject: { ...subject, kind: "other" }, cap_micro_usd: 6_000_000, idempotency_key: key }).success, false);
  // Studio does not name the countries of a study: they are the brand's, so a market that is not the brand's still stops it.
  // Naming them is an operator's choice; a form that filled the field would switch that stop off without anyone choosing it.
  assert.equal(studyCreateInputSchemaV1.safeParse({ name: "T&B", subject, cap_micro_usd: 6_000_000, idempotency_key: key, countries: ["NZ"] }).success, false);
  assert.deepEqual(studyNamesFromTextV1(" Brand Two\nBrand Three, Brand Two;\n\n"), ["Brand Two", "Brand Three"]);
  assert.equal(studyPromotionInputSchemaV1.safeParse(mfpIntent({ motive_keys: ["price"] }, "POST", key).body).success, true);
  assert.equal(studyPromotionInputSchemaV1.safeParse({ motive_keys: [] }).success, false);
});

// An invented brand: a bakery chain whose brief keeps a company's name to itself.
const wholeState = {
  contract_version: "signal-listening-state-v1", workspace_id: "00000000-0000-4000-8000-000000000001", revision: 3,
  unsaved_settings: false, can_edit: false, can_run: false, population: { map_id: "00000000-0000-4000-8000-000000000002", roots: 1200 },
  run: { id: "00000000-0000-4000-8000-000000000003", status: "completed", roots_done: 1200, roots_failed: 0, spent_micro_usd: 4_200_000,
    cap_micro_usd: 9_000_000, created_at: "2026-12-01T00:00:00.000Z", completed_at: "2026-12-01T01:00:00.000Z", error_code: null },
  configuration: {
    contract_version: "signal-listening-config-v1", model: "jev-1.13.0", category: "Panaderías de barrio", candidate_language: "es",
    lexicon_terms: ["pan dulce", "Horno Azul"], base: ["voice", "promotion"], discovered: { candidates_per_root: 4 },
    defined_topics: [
      { key: "price", name: "Precio", definition: "Menciones del precio del pan.", active: true, origin: "brand_os", human_locked: false },
      { key: "leader", name: "El líder", definition: "Menciones que comparan a Horno Azul con las demás.", active: false, origin: "brand_os", human_locked: false }
    ],
    questions: [
      { key: "stance", text: "¿A favor o en contra de comprar en panaderías de barrio?", scope: "all", active: true, origin: "agent", human_locked: false,
        options: [{ key: "for", definition: "A favor." }, { key: "against", definition: "En contra, o prefiere a Horno Azul." }] },
      { key: "preference", text: "¿Prefiere a Horno Azul?", scope: "consumer_category", active: false, origin: "agent", human_locked: false,
        options: [{ key: "yes", definition: "Sí." }, { key: "no", definition: "No." }] }
    ]
  }
} as unknown as SignalListeningStateV1;

test("only the team reads the whole listening setup; a role and a kind of user that do not agree read nothing more than a client", () => {
  assert.equal(readsWholeListeningSetup({ primaryRole: "noisia_admin", userType: "noisia_internal" }), true);
  assert.equal(readsWholeListeningSetup({ primaryRole: "analyst", userType: "noisia_internal" }), true);
  assert.equal(readsWholeListeningSetup({ primaryRole: "client_viewer", userType: "client" }), false);
  assert.equal(readsWholeListeningSetup({ primaryRole: "client_admin", userType: "client" }), false);
  assert.equal(readsWholeListeningSetup({ primaryRole: "noisia_admin", userType: "client" }), false);
  assert.equal(readsWholeListeningSetup({ primaryRole: "client_admin", userType: "noisia_internal" }), false);
});

test("a person of the client is sent the active questions as their screen paints them, and nothing else of the setup", () => {
  const sent = clientListeningStateV1(wholeState);
  assert.deepEqual(sent, {
    contract_version: "signal-listening-state-v1",
    configuration: { questions: [{ key: "stance", text: "¿A favor o en contra de comprar en panaderías de barrio?", scope: "all", active: true,
      options: [{ key: "for" }, { key: "against" }] }] }
  });
  // Nothing the brand's setup keeps is in what travels: not the category, the words, the topics, an inactive question,
  // the definition of an option, what was spent or its cap. The name the brief keeps to itself was in four of those.
  const travels = JSON.stringify(sent);
  for (const kept of ["Horno Azul", "Panaderías de barrio\"", "lexicon_terms", "defined_topics", "definition", "spent_micro_usd", "cap_micro_usd", "preference", "population", "can_edit"]) {
    assert.equal(travels.includes(kept), false, kept);
  }
  // The team's own answer is the state as it is.
  assert.ok(JSON.stringify(wholeState).includes("Horno Azul"));
});

test("leaving a topic or a theme outside the subject, and bringing it back, are corrections the API takes", () => {
  const key = "00000000-0000-4000-8000-000000000001";
  for (const edit of [
    { operation: "set_topic_scope", topic_key: "price", outside: true },
    { operation: "set_topic_scope", topic_key: "price", outside: false },
    { operation: "set_topic_scope", topic_key: "price", outside: true, reason: "The brief leaves it out" },
    { operation: "set_theme_scope", theme_key: "markets", outside: true, reason: "The brief leaves it out" },
    { operation: "set_theme_scope", theme_key: "markets", outside: false },
  ]) {
    assert.equal(listeningMapEditSchemaV1.safeParse(edit).success, true, JSON.stringify(edit));
    // The same body the Studio mutation hook sends, with its retry key.
    assert.equal(listeningMapEditSchemaV1.safeParse(mfpIntent(edit, "POST", key).body).success, true);
  }
  for (const refused of [
    { operation: "set_topic_scope", topic_key: "price" },
    { operation: "set_topic_scope", topic_key: "price", outside: "true" },
    { operation: "set_topic_scope", topic_key: "Price!", outside: true },
    { operation: "set_topic_scope", theme_key: "markets", outside: true },
    { operation: "set_theme_scope", theme_key: "markets", outside: true, reason: "   " },
    { operation: "set_theme_scope", theme_key: "markets", outside: true, reason: "x".repeat(401) },
    { operation: "set_theme_scope", theme_key: "markets", outside: true, workspace_id: "injected" },
  ]) assert.equal(listeningMapEditSchemaV1.safeParse(refused).success, false, JSON.stringify(refused));
});

test("the topic map takes the country and the relevance a page's control writes, and by default passes nothing", () => {
  const read = (text: string) => signalListeningAttributesV1(new URLSearchParams(text));
  // Without `focus` the readers apply their own default: everything but what is in passing or in another sense.
  assert.deepEqual(read(""), {});
  assert.deepEqual(read("start=2026-09-01&segment=conversation"), {});
  // «Everything» names the four labels, which hides nothing.
  assert.deepEqual(read("focus=all"), { category_focus: ["about", "passing", "other_sense", "undetermined"] });
  assert.deepEqual(read("focus=passing"), { category_focus: ["passing"] });
  assert.deepEqual(read("country=mx"), { countries: ["MX"] });
  assert.deepEqual(read("country=none&focus=undetermined"), { countries: [""], category_focus: ["undetermined"] });
  for (const bad of ["country=", "country=M", "country=MEXICO", "country=M1", "country=MX&country=CL", "focus=", "focus=todo", "focus=about&focus=passing"])
    assert.equal(read(bad), null, bad);
});

test("team operations reject client audiences before reading the body or calling the store", async () => {
  const { readFile } = await import("node:fs/promises");
  const routes = {"listening": ["PUT", "POST"], "listening/map/edits": ["POST"], "listening/metrics": ["GET"]};
  for (const [path, verbs] of Object.entries(routes)) {
    const source = await readFile(new URL(`../../app/api/data-os/signal/[workspaceId]/${path}/route.ts`, import.meta.url), "utf8");
    for (const verb of verbs) {
      const handler = source.split(`export async function ${verb}(`)[1]!.split("export async function")[0]!;
      const guard = handler.search(/if \(!(?:readsWholeListeningSetup\(loaded.session.appUser\)|resolved.whole)\) return topicResponse\(.*403/u);
      assert.ok(guard >= 0 && guard < handler.indexOf("try {"), `${verb} ${path}`);
    }
  }
});
