import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// NextIntl serializes the dictionary even on pages that never use a label.
// Exempt only identical static key/value pairs, never a container of business data.
const labels = new Set();
function index(value) {
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === "string" && (privateField.test(normalize(key)) || key === "coverage"))
      labels.add(JSON.stringify(key) + ":" + JSON.stringify(v));
    else if (v && typeof v === "object") {
      if (privateField.test(normalize(key)) || key === "coverage")
        labels.add(JSON.stringify(key) + ":" + JSON.stringify(v));
      index(v);
    }
  }
}

const privateField =
  /(?:^|_)(?:sample(?:s|d|_size)?|kappa|κ|funnel|internal_coverage|source_coverage|interpretation_coverage|assigned_unique|membership_population|consumer_indicators|processed|analyzed|analysed|prompt|prompts|costs?|billing|prices?|budget|estimates?|estimated|ceiling|cap|hard_cap|micro_usd|input_tokens|output_tokens|run_id|run_ids|author_model|model_id|execution_id|job_id|processing_admission_id)(?:_|$)/i;
const normalize = (key) => key.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();

const readerKeys=JSON.parse(readFileSync("apps/studio/src/i18n/reader-keys.json","utf8"));
const copy=JSON.parse(readFileSync("apps/studio/src/i18n/reader-copy.json","utf8"));
for(const locale of ["en-US","es-MX"]){
  const messages=JSON.parse(readFileSync("apps/studio/messages/"+locale+".json","utf8"));
  const reader={};
  for(const key of readerKeys){
    const path=key.split(".");
    const value=path.reduce((node,name)=>node?.[name],messages);
    if(typeof value!=="string")continue;
    const leaf=path.pop();
    path.reduce((node,name)=>node[name]??={},reader)[leaf]=copy[key]?.[locale]??value;
  }
  // Only exact public translations in reader order are safe, including the
  // UI gallery's sample labels. A new sibling still fails the payload scan.
  index(reader);
}

export function inspectPayload(text, denied = []) {
  const chunks = [];
  const markup = text.replace(/<script[^>]*>self\.__next_f\.push\((\[1,.*?\])\)<\/script>/gs, (_, value) => {
    chunks.push(JSON.parse(value)[1]);
    return "";
  });
  // Read the declared byte count only. Adjacent Flight records can start
  // with base64 characters, and private values can be inside the dictionary.
  const data = (markup + "\n" + chunks.join("")).replace(/:T([0-9a-f]+),(?=H4sI)([A-Za-z0-9+/=]+)/gu,
    (_, size, frame) => {
      const length = parseInt(size, 16);
      assert.ok(frame.length >= length, "incomplete compressed hydration");
      const content = gunzipSync(Buffer.from(frame.slice(0,length),"base64"),{maxOutputLength:8*1024*1024});
      return content.toString("utf8") + frame.slice(length);
    });
  assert.ok(!/draft used figures that are not in the evidence|borrador usó cifras que no están en los datos|unsupported_number|unsupported_quote|draft included a monetary amount|borrador incluyó una cifra monetaria/iu.test(data),
    "writer diagnostic in client response or hydration");
  for (const id of denied) assert.ok(!data.includes(id), "private execution identifier");
  assert.ok(!/claude-(?:opus|sonnet|haiku)-[0-9]/i.test(data), "model name in client response");
  if(/"kind":"reader"/.test(data)) {
    assert.ok(!/"(?:manifest|revision_id|source_digest|pricing|model|receipt|usage|agent_plan|questions|private_notes)"\s*:/.test(data),"internal study payload");
  }
  const normalized = data.replace(/\\u0022/gi, '"').replace(/\\+"/g, '"');
  for(const match of normalized.matchAll(/"(?:text|error|prose)"\s*:\s*"([^"]*)"/gu)){
    const words=normalize(match[1].normalize("NFKC")).replace(/[_-]/gu," ");
    assert.ok(!/(?:\b(?:samples?|muestras?|kappa|funnel|embudo|internal coverage|cobertura interna|processed|analy[sz]ed|analizad[oa]s?|procesad[oa]s?|prompts?|costs?|costos?|estimate[ds]?|estimaci(?:[oó]n|ones)|estimad[oa]s?|presupuestos?|ceilings?|l[ií]mite de gasto|token counts?|topes?|caps?|budget|micro usd|(?:run|job|execution) ids?|id de corrida)\b|κ)/iu.test(words),"private conversation detail");
  }
  for (const m of normalized.matchAll(/"([a-zA-Z_κ][\wκ-]*)"\s*:\s*(?!\s*null\b)/g)) {
    const key = normalize(m[1]);
    if (!privateField.test(key) && key !== "coverage") continue;
    const tail = normalized.slice(m.index + m[0].length, m.index + m[0].length + 2000);
    if ([...labels].some((label) => label.startsWith('"' + m[1] + '":') && normalized.startsWith(label, m.index)))
      continue;
    if (key === "coverage") {
      // A public date range or an empty reader_cut is not classifier coverage.
      const object = tail.match(/^\{[^{}]*\}/)?.[0];
      if (
        object &&
        !Object.entries(JSON.parse(object)).some(
          ([k, v]) =>
            v !== null &&
            !["date_from", "date_through", "date_to", "mentions", "date_start", "date_end"].includes(k),
        )
      )
        continue;
    }
    if (key === "sample_size") {
      // Legacy chart buckets duplicate the visible total (signal-workspace-monitoring-native).
      // Reject an actual sample, including a smaller number or a freestanding field.
      const prefix = normalized.slice(Math.max(0, m.index - 240), m.index);
      const pair = prefix.match(/"value":(\d+),"denominator":\d+,$/);
      if (
        pair &&
        tail.startsWith(pair[1] + ',"state":') &&
        /"(?:period_start|key)":/.test(prefix.slice(prefix.lastIndexOf("{")))
      )
        continue;
    }
    assert.fail("private client field " + key);
  }
}

export async function checkScreen(page) {
  const text = await page.locator("body").innerText();
  assert.doesNotMatch(
    text,
    /cost of this question|USD\s*\d|internal coverage|processed mentions|analy[sz]ed mentions|[κ]|sample size|model prompt|run id|spending cap|funnel/i,
  );
}

// Check actual editorial text, including text extracted in Linux from the
// downloaded file. A safe JSON key does not make its value safe.
export function inspectStudy(text,denied=[]){
  for(const id of denied) assert.ok(!text.includes(id),"private study identifier");
  assert.ok(!/(?:\b(?:claude|sonnet|opus|haiku|kappa|samples?|muestras?|funnel|embudo|prompts?|costs?|costos?|estimates?|estimated|ceilings?|topes?|presupuesto|processed|procesad[ao]s?|analy[sz]ed|analizad[ao]s?|coverage|cobertura|usd|model|modelo)\b|κ|run[_ ]id|micro_usd|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b)/iu.test(text),"private study content");
}

// Compressed bytes hide XML entities and words split across formatted runs.
export function inspectPresentationPart(path, document, denied = []) {
  const check = value => {
    const text = value.normalize("NFKC");
    inspectStudy(text, denied);
    const words = normalize(text).replaceAll("_", " ");
    inspectStudy(words, denied);
    assert.ok(!/(?:\b(?:caps?|budget|billing|estimad[oa]s?|token counts?|job id|execution id|prices?)\b|id de corrida)/iu.test(words), "private presentation field");
  };
  check(decodeURIComponent(path));
  if (!document) return;
  const content=[];
  for (const node of Array.from(document.getElementsByTagName("*"))) {
    for (const child of Array.from(node.childNodes)) {
      if ([3,4,8].includes(child.nodeType) && child.data.trim()) {
        check(child.data);
        content.push(child.data);
      }
    }
    // Numeric drawing IDs, namespace URIs and fixed Office GUIDs are
    // structural. Inspect names, descriptions, links and custom properties.
    for (const attr of Array.from(node.attributes)) {
      if (/^(?:name|descr|title|tooltip|Target|author|initials|alt|label|subject)$/iu.test(attr.name)
        || (path.startsWith("docProps/") && !attr.name.startsWith("xmlns"))) check(attr.value);
    }
  }
  check(content.join(" "));
  check(content.join(""));
}

// Next sends long dictionary props as length-prefixed Flight text. Reassemble
// frames before inspecting their contents, including frames split across scripts.
export function inspectBilling(scripts) {
  const chunks = [];
  const plain = [];
  for (const script of scripts) {
    const record = script.match(/^self\.__next_f\.push\((\[1,.*\])\);?$/s);
    if (record) chunks.push(JSON.parse(record[1])[1]);
    else plain.push(script);
  }
  const data = chunks.join("").replace(/:T([0-9a-f]+),(H4sI[A-Za-z0-9+/=]*)/gu, (match, hex, encoded) => {
    const length = parseInt(hex, 16);
    assert.ok(length <= encoded.length, "incomplete compressed hydration");
    const bytes = Buffer.from(encoded.slice(0, length), "base64");
    return gunzipSync(bytes, {maxOutputLength: 8 * 1024 * 1024}).toString("utf8") + encoded.slice(length);
  });
  for (const script of [...plain, data]) {
    assert.ok(!/USD\s*\d|(?:budgetCents|sessionCents|sourceCents|questionCents|cost_micro_usd|estimated_micro_usd)\W{1,5}\d/u.test(script), "billing in hydration");
  }
}
