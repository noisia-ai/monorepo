import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { signalDisplayTextV1, signalKeyAsWordsV1 } from "../../components/signal-v2/signal-display-text";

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
  assert.match(shell, /<SignalListeningMetrics workspaceId=\{data\.workspace\.id\} topicNames=\{nativeTopicNames\} \/>/);
  assert.match(shell, /<p>\{signalDisplayTextV1\(item\.text\)\}<\/p>/);
  const metrics = await readFile(new URL("../../components/signal-v2/SignalListeningMetrics.tsx", import.meta.url), "utf8");
  // No option and no topic reaches the table as a bare key.
  assert.doesNotMatch(metrics, />\{row\.option\}<|>\{option\}<|replaceAll\("_", " "\)/);
  const mentions = await readFile(new URL("../../components/signal-v2/SignalV2Mentions.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(mentions, /\{record\.text_snippet \|\|/);
});
