import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { scanStudio, studioFindings, type Finding } from "./studio-controls";

// 2026-12-23. Only pre-existing native controls. Each migration removes
// its exact entries here and its count in ui-system.frozen.json together.
const exceptions: Record<string, readonly string[]> = {
  "components/admin/GovernedViewsManager.tsx": [
    "0841ee711080d90d", "4476a144c59bc8f0", "1e48043b2f4d271a",
  ],
  "components/admin/WorkspaceSelect.tsx": [
    "3fddc99263616957", "196f18b127f45df7", "291efcf56a78bf76", "2880cc21add701cb",
  ],
  "components/brands/BrandOsForm.tsx": [
    "453478d071a473d6", "a7f9a2218d252fbf", "245d82f99e4f1639", "9b2721acc36f25a4",
    "506e94e723a8737d", "cec003de8e3131f0", "84ecd4fd548ed4b9", "309c844e6d7bcb4a",
    "99ba07833c2d839a", "3de4d161dff283df", "38a8114339571733", "24e06fbea6f07ace",
    "b7444aaa10246ebd", "38a8114339571733", "d5e863fe552adaea", "84686517f06b597b",
    "606dfccce7b638ac", "a1e141ef589e1025", "a7470a28d96377d3", "76ce4433cc8afd09",
    "958bde2ac2321189", "8fb957e3fa8bfa32", "2e3515d7d87ab7ec", "c00081bebdf4d146",
    "95e0c43e0768539b", "2a53c290d04943de", "aba5e91363c688ae", "90c3b682ea7601bc",
    "dc0772c64ffba893",
  ],
  "components/brands/ClientCorpusPreparationStep.tsx": [
    "8cfba91bb16c834f", "dc47fdceaa7a4f67",
  ],
  "components/brands/ClientProcessingJourney.tsx": [
    "1a73c1967b171ce5",
  ],
  "components/brands/MfpDiscoveryAdoption.tsx": [
    "2d109ddc7f4e951d", "63f29cd30450e66c", "99dfbed2ee35909c", "7119c26aac1a1ee6",
  ],
  "components/brands/MfpFacetWorkspace.tsx": [
    "25b45c1ecce61481", "f9d534f46c6303c1", "cec6d6293cc1f41e", "95fa925fdc845bc2",
    "fdc8d77dc4c2e332", "d8829b81443924b4", "538e471f9e2af767", "2b7d93e8436c76e3",
    "5f2dacec75e154a7", "c47f81a87ee2f806", "6ed6c3f98adfa764", "48289b8251bbdc9e",
    "46dfadacca11f252", "acffcaab0329cbc4", "6895b8b6158bd27e", "4c152e8320433bd1",
    "978d1bc418190226", "00595c79371ca660", "6cf7dafe4ff3c3ab", "a7857cff85bb3d6b",
    "e8f45ec851f6d4db", "327691976b2b8b70", "0e7d0be828f43064",
  ],
  "components/brands/MfpMembershipControls.tsx": [
    "040ebbe20a7267d7", "6d9fa69c175d1c06", "b167978817ca6321", "77b54c77236c4178",
    "4f18a2f578439d31", "8960046433896ba2", "80237bdebc889574", "e664b6c9b7b4bfa3",
    "a4ad09999bb08cfb", "8d193b8e53afa9bf", "5e53b47a70c8216b", "963a353fd0281dfe",
    "5b2a65bd015c4a7a", "2e8306564ea26aef", "4ab8e88c545a5174", "4688dc20a72f860f",
  ],
  "components/brands/SemanticContextReviewWorkbench.tsx": [
    "dcd8bbaf68cb689a",
  ],
  "components/brands/TopicCandidateEvidence.tsx": [
    "110a62b3c7223084", "80ef61c5de9bcbb5", "110a62b3c7223084",
  ],
  "components/brands/WorkspaceIncrementalEditorialControls.tsx": [
    "d7e9d8fd8c945d87", "7e64217e586137f0", "a0df329b3ee398e9", "1c1eb43fe0dd1f9e",
    "f19d9add7229393a", "f7a8358f8fe5dcc0",
  ],
  "components/brands/WorkspaceInterpretationAdmissionControls.tsx": [
    "8ecbedc691b45b1b", "370e70f683d699d7",
  ],
  "components/brands/WorkspaceTopicAtomicCensus.tsx": [
    "e0680fc5ff04076b", "aa589f3c6e4b318b", "1cd2aabecfd3484c", "a84dd08423e9fd5d",
    "4b4755fa1445b276",
  ],
  "components/brands/WorkspaceTopicAtomicMembers.tsx": [
    "e0680fc5ff04076b", "3d1c0e6abfc8bcb9", "20820ac97e40eb00",
  ],
  "components/brands/WorkspaceTopicEditorialCard.tsx": [
    "487406e09ba1ded4", "5eda4513a7a60f17", "536d829184075a9f", "8d8dee8b02b1339e",
    "1cc125dc81182710", "5ca3947bab4ffe0b", "3ece03cbbed0b6b5", "3e1cb0359252f104",
  ],
  "components/brands/WorkspaceTopicEditorialOutcomes.tsx": [
    "13fe8f80a522f78d", "32a9dc539b61d95b", "374ba9db2d9ba63f", "016e1e1d32518387",
    "2435506c58309574",
  ],
  "components/brands/WorkspaceTopicLegacyEditorialOutcomes.tsx": [
    "13fe8f80a522f78d", "32a9dc539b61d95b", "374ba9db2d9ba63f", "016e1e1d32518387",
    "2435506c58309574",
  ],
  "components/engagements/CallIntake.tsx": [
    "f8d2c96fbc5c267d", "8bdc2c9c3e511b34", "a738333cea1d73d0", "2ad39c96a80f6772",
    "1b92306d9bb33ab0", "91462ab4d5e0a79f", "75fa3d207b165afe", "f8f3ece25182700e",
    "bb52b74c12c8aeb0", "987b3ce4767ccf86", "54040ab7f8f0ba85",
  ],
  "components/mentions/MentionResourcePrimitives.tsx": [
    "8a47b2f3cfce2673", "e7f2348cb9c0e6e5", "0b5c129c4bc33e32", "d475d5bceadb6386",
    "480e45b12a8f5a64", "5aa7ba2d7ff799e5", "e7f2348cb9c0e6e5", "23d63addb7ff35e4",
    "ddb5edd1573fea5a", "a7f686b1cd3e2242", "b9d867b87f45d6f5", "0346613c8e0d3d19",
    "f2cc6236d2bdcfcc",
  ],
  "components/signal-v2/MonthlyInsightCarousel.tsx": [
    "6ae4561e1b12b1f8", "c97f3ca955b2ac29", "9175ae9def2a5d95",
  ],
  "components/signal-v2/NativeMonitoringInsightControls.tsx": [
    "da72c94626ef82fb", "998b1c593ffc65e8", "4a8e7ffa06d40431", "b84c3be5cf1f7732",
  ],
  "components/signal-v2/SignalAnalyticsFilter.tsx": [
    "bbe589b575118f98", "d43f0441474ec19a", "193b4f4892c05beb", "dc33919acfaa672b",
    "011cc4ba6f22b6eb", "6b32abdfbdd86daf", "0052a0184c6fd056", "5a72613680af88c4",
    "000aadd7c70db7f4", "af65cd067fe90bfa", "366888ca0b49c5cc", "58bd7fa3edc79750",
    "bf8f5c25b307c10a", "3fc916a11c2d9474", "342f8c9867685ba6",
  ],
  "components/signal-v2/SignalDataScopeFilter.tsx": [
    "f11c8576555945e9", "f3cbdeda436caf16",
  ],
  "components/signal-v2/SignalEvidenceDrawer.tsx": [
    "09edbbf14cb7e7ef", "3554953125ff45bf",
  ],
  "components/signal-v2/SignalFilterControls.tsx": [
    "d3e00ed2442fb4d3", "8bd19d9f149aaafd", "0b66e3b70aa749e6", "109eb5e4aff8f697",
    "c82c943d539fd7ae", "3515b471e45fccc0", "73d8f35ca49da866", "2407c07561f6f441",
  ],
  "components/signal-v2/SignalMentionAttributeFilters.tsx": [
    "f0ff7535c8c7c4ca", "b5db94958505d16d",
  ],
  "components/signal-v2/SignalMetricHelp.tsx": [
    "0c0ff6865d363d87",
  ],
  "components/signal-v2/SignalTopicsPrimitives.tsx": [
    "ba1bb7978d7e630e", "a44c54be7b990481",
  ],
  "components/signal-v2/SignalV2BrandMonitoring.tsx": [
    "9739824fb970bbd0", "9454f5ba7197d8ae", "2e5561c19e1575a3", "bcf666f71a253ed9",
    "746476610704e64a", "473fb0b3eb21e8c8", "868a085278329e7b", "c65c59282c35ee45",
  ],
  "components/signal-v2/SignalV2Mentions.tsx": [
    "9ebf3aca5b3214df", "020c9e691ad398c1", "9d21a682da5eb1a5", "40e6872c86f446ec",
    "da40be9368681f14", "1d26d3e7a0e529e6", "8b8b800d78620dd8", "436c6c0ba1888a54",
  ],
  "components/signal-v2/SignalV2RouteSkeleton.tsx": [
    "556a0031e9e31ebf", "9ebf3aca5b3214df", "55bb03dbe04efe28",
  ],
  "components/signal-v2/SignalV2TopicsNarratives.tsx": [
    "7aa8e3f8816b491e", "c4c47b43e4ddf176", "3bdb5689aa303947", "746476610704e64a",
    "80e883c3e1ebd82b", "d2ba5f2e5f5b1789", "7bda0454cb3beb91", "712345e05e24f896",
    "6416b9c963e9c4ac", "3e051a4b844ae868",
  ],
  "components/signal-v2/SignalV2TriggersBarriers.tsx": [
    "1dec694a154da833", "76f6685b421fc5ea", "576c1afdd0b6e938", "f2b166755338c6c8",
    "83b39899f6eed28d",
  ],
  "components/signal-v2/SignalV2WorkspaceTopics.tsx": [
    "be2fe6e624521a43", "7fb7c4cbe3da936a", "2cbf89d1b760441f", "7d1fee3422eb641b",
    "fc32fb2071b363d7", "e95b55025a1fe701", "5ddb316457c87728", "40fa1640f425d1f7",
    "1157fdb01a5909a2", "23a3734d718663d9",
  ],
  "components/signal-v2/SignalWorkspaceTopicDetail.tsx": [
    "cd059e926b8ca511", "6dbce3b17c76aada",
  ],
  "components/workspace/WorkspaceShell.tsx": [
    "544377b7e4543b27", "34dcf7a61695704f", "63c15368aaf836fb", "4eb03b1a5e1bb57f",
    "2706eb5f88aa7a8b", "dd9ada07e69c5cb6", "0e3a6ea373b299de", "64890ab49b413a28",
    "0e3a6ea373b299de", "9ebf3aca5b3214df",
  ],
};

const ceiling = 239;
function enforceCeiling(total: number, previous: number) {
  assert.ok(total <= previous, `The control inventory grew from ${previous} to ${total}`);
}

function outstanding(findings: Finding[], inventory = exceptions) {
  const remaining = new Map(Object.entries(inventory).map(([file, hashes]) => [file, [...hashes]]));
  const unexpected = findings.filter(({file,rule,value}) => {
    const allowed = remaining.get(file);
    if (!allowed) return true;
    const hash = createHash("sha256").update(rule + "\0" + value).digest("hex").slice(0,16);
    const index = allowed.indexOf(hash);
    if (index < 0) return true;
    allowed.splice(index,1);
    return false;
  });
  const unused = [...remaining].flatMap(([file, hashes]) => hashes.map(hash => file + " " + hash));
  return { unexpected, unused };
}

test("an existing exception cannot cover another use, rule or file", () => {
  const original={ file:"example.tsx", line:1, rule:"native", value:"<button>" };
  const duplicate={...original,line:2}, changed={...original,value:"<select>"};
  const other={...original,file:"app/page.tsx"};
  const hash = createHash("sha256").update("native\0<button>").digest("hex").slice(0,16);
  assert.deepEqual(outstanding([original,duplicate,changed,other], {"example.tsx":[hash]}).unexpected,[duplicate,changed,other]);
});

test("Studio rejects native fields, forged markers and literal styles, including multiline JSX",()=>{
  const findings=studioFindings("sample.tsx",`
    // <button> #aaa
    <div style={{ marginTop: -2, paddingInline:"13px", fontSize:15, color:"navy" }}
         data-ui-control className={ok ? "tw:text-[#abc]" : "tw:hover:p-[13px]"}>
      <input type="hidden" /><select></select><textarea /><button
      type="button">Click</button>
      <UiField label="Select" /><UiButton style={{color:"var(--ui-color-ink)"}} />
    </div>
    const theme=["#12345678","rgb(1,2,3)"];
  `);
  for(const [key,count] of Object.entries({native:4,marker:1,style:4,utility:2,color:3}))
    assert.equal(findings.filter(f=>f.rule===key).length,count,key);
});

test("Studio screens use shared controls and design tokens",()=>{
  const root = fileURLToPath(new URL("../../",import.meta.url));
  const { unexpected:items, unused } = outstanding(scanStudio(root));
  assert.equal(items.length,0,items.map(x=>x.file+":"+x.line+" "+x.rule+" "+x.value.slice(0,55)).join("\n"));
  assert.deepEqual(unused, [], "Remove stale exceptions: " + unused.join(", "));
  const counts = Object.fromEntries(Object.entries(exceptions).map(([file, hashes]) => [file, hashes.length]));
  const inventory = "components/ui/ui-system.frozen.json";
  const frozen = JSON.parse(readFileSync(join(root, inventory), "utf8"));
  assert.deepEqual(counts, frozen.raw_controls);
  const total = Object.values(counts).reduce((a,b)=>a+b,0);
  enforceCeiling(total, ceiling);
  assert.equal(total, ceiling, "Lower the ceiling with the inventory");
  // The full-history CI checkout lets us check a PR against its target
  // even if both local inventories and the numeric ceiling were raised.
  if (process.env.GITHUB_WORKFLOW === "ci" && process.env.GITHUB_EVENT_PATH) {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
    const base = event.pull_request?.base.sha ?? event.before;
    assert.match(base, /^[a-f0-9]{40}$/);
    const old = execFileSync("git", ["show", base + ":apps/studio/src/" + inventory], {cwd:root, encoding:"utf8"});
    const before: Record<string, number> = JSON.parse(old).raw_controls;
    enforceCeiling(total, Object.values(before).reduce((a,b)=>a+b,0));
    for (const [file,count] of Object.entries(counts)) enforceCeiling(count, before[file] ?? 0);
  }
});

test("conditional literals, assertions, computed keys and inline utilities cannot hide a style", () => {
  const sample = [
    '<UiButton style={{padding: ready ? 2 : null, color: open && "blue", ["fontSize"]: (13 as number),',
    '  margin: `12px ${gap}`, backgroundColor: "var(--ui-color-canvas, red)"}}',
    '  className="tw:[margin:13px] tw:hover:!text-[0.9rem]" />'
  ].join("\n");
  const found=studioFindings("sample.tsx",sample);
  assert.equal(found.filter(x=>x.rule==="style").length,5);
  assert.equal(found.filter(x=>x.rule==="utility").length,2);
  assert.deepEqual(studioFindings("good.tsx", `
    <UiButton style={{color: "var(--ui-color-canvas)", padding: tokens.space.medium,
      margin: compact ? tokens.space.sm : tokens.space.md}} />
    <span>&#039;</span>
  `),[]);
});

test("an unused fingerprint is a failure, including an extra copy", () => {
  const entry = {file:"sample.tsx", line:1, rule:"native", value:"<button>"};
  const fingerprint = createHash("sha256").update("native\0<button>").digest("hex").slice(0,16);
  const audit = outstanding([entry], {"sample.tsx":[fingerprint, fingerprint]});
  assert.deepEqual(audit.unused, ["sample.tsx " + fingerprint]);
});

test("the exception ceiling can only decrease", () => {
  assert.doesNotThrow(() => enforceCeiling(1, 2));
  assert.throws(() => enforceCeiling(2, 1));
});

test("scanStudio also reads TS chart options and skips tests and non-screen renderers", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-guard-"));
  try {
    for (const file of ["chart.ts","chart.test.ts","chart.spec.tsx","components/ui/input.tsx","lib/email.ts",
      "lib/study-preview/clip-render.ts","lib/study-style/images.ts","lib/study-style/logo.ts"]) {
      mkdirSync(dirname(join(root,file)), {recursive:true});
      writeFileSync(join(root,file), 'export const option = { color: "#123abc" };');
    }
    assert.deepEqual(scanStudio(root).map(item=>item.file), ["chart.ts"]);
  } finally { rmSync(root, {recursive:true,force:true}); }
});

test("TS chart options reject functional and named colors and literal sizes even without hex or arrays", () => {
  const root = mkdtempSync(join(tmpdir(), "studio-chart-"));
  try {
    writeFileSync(join(root,"chart.ts"), `
      const chart = { color: "rebeccapurple", lineStyle: { color: "hsl(0 90% 30%)" },
        axisLabel: { fontSize: 14 }, textStyle: { color: "navy" } };`);
    const findings = scanStudio(root);
    for (const literal of ["rebeccapurple","hsl(","14","navy"])
      assert.ok(findings.some(f => f.value.includes(literal)), literal);
  } finally { rmSync(root, {recursive:true,force:true}); }
});

test("text and anchors resembling hex remain text, but palette values are checked", () => {
  assert.deepEqual(studioFindings("heading.tsx", `
    const tags = ["#bad", "#feed", "#cafe"];
    <a href="#bad">#feed and #cafe</a>`), []);
  assert.deepEqual(studioFindings("labels.ts", 'const labels = { tipo_color: ["red", "blue"] };'), []);
  assert.ok(studioFindings("chart.ts", 'const option = { color: "#bad" };').length);
});

test("style bindings and React element factories cannot bypass the inventory", () => {
  // Local, direct style bindings are covered. Computed lookups and imports require type resolution.
  const results = studioFindings("screen.tsx", `
    const titleStyle = { fontSize: 17, padding: "12px" } as const;
    <h1 style={titleStyle}>Title</h1>;
    createElement("button", null); React.createElement("select", null);
    React.createElement(UiButton, null);`);
  assert.equal(results.filter(f => f.rule === "style").length, 2);
  assert.equal(results.filter(f => f.rule === "native").length, 2);
});

test("each fingerprint occurrence consumes exactly one exception in its own file", () => {
  const entry = {file:"sample.tsx", line:1, rule:"native", value:"<button>"};
  const hash = createHash("sha256").update("native\0<button>").digest("hex").slice(0,16);
  const audit = outstanding([entry, {...entry,line:3}, {...entry,line:7}], {"sample.tsx":[hash,hash]});
  assert.deepEqual(audit.unexpected, [{...entry,line:7}]);
  assert.deepEqual(audit.unused, []);
});
