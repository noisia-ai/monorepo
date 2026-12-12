import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { BRIEF_STANCE_KINDS } from "../engagements/brief-to-brand-os";
import { STUDY_STANCE_KINDS_V1, studyStanceInputSchemaV1, studyStanceNoteKeyV1 } from "./signal-study-stance-api";

const source = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("a person sends only the stance: who says it is never in the body", () => {
  assert.deepEqual(studyStanceInputSchemaV1.parse({ stance_kind: "position" }), { stance_kind: "position" });
  assert.deepEqual(studyStanceInputSchemaV1.parse({ stance_kind: "consumption" }), { stance_kind: "consumption" });
  for (const wrong of [{ stance_kind: "debate" }, {}, { stance_kind: "position", provenance: "agent" }, { stance_kind: "position", workspace_id: "x" }])
    assert.equal(studyStanceInputSchemaV1.safeParse(wrong).success, false);
  // The brief agent and the screen name the two kinds the same way.
  assert.deepEqual([...STUDY_STANCE_KINDS_V1], [...BRIEF_STANCE_KINDS]);
  assert.equal(studyStanceNoteKeyV1(null), "note.unset");
  assert.equal(studyStanceNoteKeyV1(undefined), "note.unset");
  assert.equal(studyStanceNoteKeyV1("agent"), "note.agent");
  assert.equal(studyStanceNoteKeyV1("human"), "note.human");
});

test("the screen writes as a person and the brief agent as an agent, and only the team reads or writes it", async () => {
  const route = await source("../../app/api/data-os/signal/[workspaceId]/study-stance/route.ts");
  // Both verbs are the team's: the check is before anything is read or written.
  assert.equal((route.match(/if \(!readsWholeListeningSetup\(loaded\.session\.appUser\)\) return topicResponse\(\{ error: "study_stance_forbidden" \}, 403\);/gu) ?? []).length, 2);
  assert.match(route, /stance_kind: input\.stance_kind, provenance: "human"/u);
  // The screen never writes in the name of an agent.
  assert.equal(/setSignalStudyStanceV1\([^;]*provenance: "agent"/u.test(route), false);
  // The id of who set it stays on the server.
  assert.equal(/set_by_user_id/u.test(route), false);
  const deps = await source("../engagements/brand-os-proposal-deps.ts");
  assert.match(deps, /saveStance: \(args\) => setSignalStudyStanceV1\(\{ database: pool, \.\.\.args, provenance: "agent" \}\)/u);
  const apply = await source("../../app/api/brands/[id]/engagements/[engagementId]/brand-os-proposal/apply/route.ts");
  assert.match(apply, /stance: selection\.stance === true/u);
});

test("the control sits beside the category, says who set it, and both languages have its words", async () => {
  const settings = await source("../../components/brands/LabelingStudySettings.tsx");
  assert.match(settings, /<StudyStance workspaceId=\{workspaceId\} disabled=\{!state\.can_edit\} onAccessDenied=\{onAccessDenied\} \/>/u);
  const control = await source("../../components/brands/StudyStance.tsx");
  assert.match(control, /mutation\.send\(\{ stance_kind \}, "PUT"\)/u);
  assert.match(control, /t\(studyStanceNoteKeyV1\(state\.provenance\)\)/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await source(`../../../messages/${locale}.json`));
    assert.deepEqual(Object.keys(messages.StudyStance).sort(), ["error", "help", "kind", "label", "note"]);
    assert.deepEqual(Object.keys(messages.StudyStance.kind).sort(), ["consumption", "position"]);
    assert.deepEqual(Object.keys(messages.StudyStance.note).sort(), ["agent", "human", "unset"]);
    // The brief panel names the two kinds with the same words as the settings.
    assert.deepEqual(messages.Engagements.proposal.stanceKind, messages.StudyStance.kind);
    for (const key of ["stance", "stanceHelp", "stanceApplied", "stanceKept", "stanceError"]) assert.equal(typeof messages.Engagements.proposal[key], "string", key);
    // The panel says, before anything is paid for, that the agent also proposes how the subject is talked about.
    assert.match(messages.Engagements.proposal.subtitle, locale === "es-MX" ? /cómo se habla del tema/u : /how people talk about the subject/u);
  }
});
