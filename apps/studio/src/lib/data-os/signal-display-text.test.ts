import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { signalDisplayTextV1, signalKeyAsWordsV1, signalPlatformNameV1, signalPublishedDayV1 } from "../../components/signal-v2/signal-display-text";

test("the entities a provider leaves in a mention are read as their characters, once", () => {
  assert.equal(signalDisplayTextV1("&quot;La IA ha roto el cifrado&quot;. D&#233;jame"), "\"La IA ha roto el cifrado\". Déjame");
  assert.equal(signalDisplayTextV1("A &amp; B &lt;3 &gt; C&#39;s &apos;x&apos;&nbsp;y &#x1F4C9;"), "A & B <3 > C's 'x' y 📉");
  // One pass: a text that spoke of an entity keeps saying it.
  assert.equal(signalDisplayTextV1("escribe &amp;quot; para una comilla"), "escribe &quot; para una comilla");
  // What is not an entity it knows stays as it came.
  for (const text of ["AT&T; y R&D", "&desconocida; &#0; &#xD800; &#99999999;", "sin entidades", ""]) assert.equal(signalDisplayTextV1(text), text);
});

test("a stored key is read as words and keeps the case of what follows its first letter", () => {
  assert.equal(signalKeyAsWordsV1("gobierno_o_autoridad"), "Gobierno o autoridad");
  assert.equal(signalKeyAsWordsV1("empresa_u_operador", "es-MX"), "Empresa u operador");
  assert.equal(signalKeyAsWordsV1("telmex-customer_service"), "Telmex customer service");
  assert.equal(signalKeyAsWordsV1("energía_y_agua"), "Energía y agua");
  assert.equal(signalKeyAsWordsV1("México"), "México");
  assert.equal(signalKeyAsWordsV1("___"), "___");
});

test("Monitoring names a topic in the page's language and never re-cases a name a person wrote", async () => {
  const shell = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.match(shell, /localizedSignalTopic\(term, locale\)\.label/);
  assert.match(shell, /names\?\.\[topic\.key\] \?\? prettify\(topic\.label\)/);
  assert.match(shell, /<SignalListeningMetrics workspaceId=\{data\.workspace\.id\} topicNames=\{nativeTopicNames\} query=\{cut\.query\}/);
  assert.match(shell, /<p>\{signalDisplayTextV1\(item\.text\)\}<\/p>/);
  const metrics = await readFile(new URL("../../components/signal-v2/SignalListeningMetrics.tsx", import.meta.url), "utf8");
  // No option and no topic reaches the table as a bare key.
  assert.doesNotMatch(metrics, />\{row\.option\}<|>\{option\}<|replaceAll\("_", " "\)/);
  const mentions = await readFile(new URL("../../components/signal-v2/SignalV2Mentions.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(mentions, /\{record\.text_snippet \|\|/);
});

test("a quote of a study names its platform as it writes itself and its day as the reader's language writes a date", async () => {
  assert.equal(signalPlatformNameV1("facebook"), "Facebook");
  assert.equal(signalPlatformNameV1("x"), "X");
  assert.equal(signalPlatformNameV1("Twitter"), "X");
  assert.equal(signalPlatformNameV1("tiktok"), "TikTok");
  assert.equal(signalPlatformNameV1("youtube"), "YouTube");
  assert.equal(signalPlatformNameV1("audio_video"), "Audio Video");
  assert.equal(signalPlatformNameV1("forums"), "Forums");
  // "x" inside another name is not the platform X.
  assert.equal(signalPlatformNameV1("xing"), "Xing");
  assert.equal(signalPublishedDayV1("2026-09-22T03:10:00.000Z", "es-MX"), new Date("2026-09-22T12:00:00Z").toLocaleDateString("es-MX", { dateStyle: "medium", timeZone: "UTC" }));
  assert.match(signalPublishedDayV1("2026-09-22T03:10:00.000Z", "es-MX")!, /22.*sep.*2026/u);
  assert.match(signalPublishedDayV1("2026-09-22T23:50:00.000Z", "en-US")!, /Sep 22, 2026/u);
  assert.equal(signalPublishedDayV1("not a date", "es-MX"), null);
  const source = await readFile(new URL("../../components/signal-v2/SignalFinishedStudies.tsx", import.meta.url), "utf8");
  assert.match(source, /signalPlatformNameV1\(item\.platform\)/u);
  assert.match(source, /signalPublishedDayV1\(item\.published_at, locale\)/u);
  // The stored day and the stored name are no longer shown as they come.
  assert.doesNotMatch(source, /published_at\?\.slice\(0, 10\)/u);
});

test("an amount of a run is read with two decimals, and a cost below one cent is never shown as nothing", async () => {
  const { formatRunMicroUsd } = await import("./workspace-corpus-embeddings-ui");
  assert.equal(formatRunMicroUsd(18_888_835, "en-US"), "$18.89");
  assert.equal(formatRunMicroUsd("7961007", "en-US"), "$7.96");
  assert.equal(formatRunMicroUsd(10_000, "en-US"), "$0.01");
  assert.equal(formatRunMicroUsd(4_700, "en-US"), "$0.0047");
  assert.equal(formatRunMicroUsd(0, "en-US"), "$0.00");
  assert.equal(formatRunMicroUsd(null, "en-US"), "$0.00");
  assert.match(formatRunMicroUsd(18_888_835, "es-MX"), /18\.89/u);
  assert.throws(() => formatRunMicroUsd(-1, "en-US"));
  assert.throws(() => formatRunMicroUsd("abc", "en-US"));
  const controls = await readFile(new URL("../../components/brands/StudyLabelingControls.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(controls, /formatEmbeddingMicroUsd/u);
});

test("the labels a client reads in Spanish are in Spanish, and none names a version of the product", async () => {
  const es = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const en = JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8"));
  assert.equal(es.SignalV2.stateShort.fresh, "Al día");
  assert.equal(es.SignalV2.stateShort.partial, "Parcial");
  assert.equal(en.SignalV2.stateShort.partial, "Partial");
  assert.equal(es.SignalV2.cards.topics.columnShare, "Participación");
  assert.equal(es.SignalV2.cards.attention.views, "Vistas observadas");
  // "V2" is how the team calls a version of the screens; a reader of the report has no use for it.
  for (const messages of [es, en]) assert.doesNotMatch(messages.SignalV2.status.beta, /v\d/iu);
  const spanish = (values: Record<string, unknown>) => Object.values(values).filter((value): value is string => typeof value === "string");
  for (const text of [...spanish(es.SignalV2.stateShort), ...spanish(es.SignalV2.cards.attention), ...spanish(es.SignalV2.cards.topics)])
    assert.doesNotMatch(text, /\b(?:views?|share|live|engagement)\b/iu, text);
  // The team's topic screen is named in the language it is read in.
  for (const text of [es.AdminWorkspace.topics.title, es.AdminWorkspace.topics.eyebrow, es.AdminWorkspace.monitoringJourney.steps.topics,
    es.AdminWorkspace.brandOs.topics.title, es.AdminWorkspace.context.items.topics, es.AdminWorkspace.data.destinations.topicsTitle])
    assert.doesNotMatch(text, /\bTopics\b/u, text);
});

test("a date on the team's screens is written as the reader's language writes it", async () => {
  const cycle = await readFile(new URL("../../components/brands/ListeningCycle.tsx", import.meta.url), "utf8");
  assert.match(cycle, /date: signalPublishedDayV1\(latest\.completed_at \?\? latest\.created_at, locale\)/u);
  const studies = await readFile(new URL("../../components/brands/Studies.tsx", import.meta.url), "utf8");
  assert.match(studies, /<td>\{studyCreatedLabelV1\(study, list\.studies, signalPublishedDayV1\(study\.created_at, locale\)\)\}<\/td>/u);
  assert.match(studies, /signalPlatformNameV1\(item\.platform\)/u);
  assert.doesNotMatch(studies, /published_at\?\.slice\(0, 10\)/u);
});

test("the controls of a drawer form that carry no class take the admin look, and weigh nothing against a class", async () => {
  const css = await readFile(new URL("../../app/workspace-shell.css", import.meta.url), "utf8");
  const declarations = (selector: string) => {
    const at = css.indexOf(selector);
    assert.ok(at >= 0, selector);
    return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at)).split(";").map(item => item.trim()).filter(Boolean);
  };
  // Value for value what the admin fields and the admin table already use: no new size and no new colour.
  const admin = declarations(".admin-field input,");
  const bare = declarations(':where(.admin-drawer-form) :where(input:not([type="checkbox"]');
  assert.deepEqual(bare, admin);
  assert.deepEqual(declarations(':where(.admin-drawer-form) :where(table:not([class]) td)'), declarations(".admin-table td {"));
  assert.deepEqual(declarations(':where(.admin-drawer-form) :where(table:not([class]))'), declarations(".admin-table {"));
  // Every rule of the base is written inside :where(): a control with a class of its own keeps what it had.
  const base = css.slice(css.indexOf("The controls of a drawer form that carry no class"), css.indexOf(".admin-drawer-form__intro"))
    .replace(/^[^]*?\*\//u, "").replace(/\/\*[^]*?\*\//gu, "");
  const selectors = base.split("}").map(rule => rule.split("{")[0]!.trim()).filter(Boolean);
  assert.ok(selectors.length >= 7);
  for (const selector of selectors) assert.match(selector, /^:where\(\.admin-drawer-form\) :where\(.+\)$/u, selector);
  // A label is stacked, and its type is left alone: the control inherits it.
  const label = declarations(":where(.admin-drawer-form) :where(label:has(");
  assert.deepEqual(label, ["display: grid", "gap: 5px"]);
});
