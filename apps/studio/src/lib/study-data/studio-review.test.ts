import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { canOpenAppBrandSection, appSessionAudience } from "../navigation/app-navigation";
import { readerMessages } from "../../i18n/reader-messages";
import { formatStudioDate } from "../studio-date";

const source = (path:string) => readFileSync(new URL("../../"+path, import.meta.url), "utf8");

test("topic evidence uses the workspace calendar even across midnight", () => {
  const text = source("components/brands/TopicsManager.tsx");
  assert.match(text, /formatStudioDate\(item\.published_at,\s*\{\s*locale,\s*timeZone:\s*data\.workspace\.timezone/s);
  assert.equal(formatStudioDate("2026-12-22T04:00:00Z",{locale:"es-MX",timeZone:"America/Mexico_City"}),"21 dic 2026");
});

test("mentions use one time zone for day filters, rows and detail", () => {
  const text = source("components/admin/AdminBrandMentionsManager.tsx");
  assert.match(text, /formatStudioDate\(r\.occurred_at,\s*\{\s*locale,\s*timeZone:\s*timezone/);
  assert.match(text, /<MentionExcerpt [^>]*timeZone=\{timezone\}/);
  assert.doesNotMatch(text, /Intl\.DateTimeFormat\(|\.toLocaleDateString\(/);
});

test("expanding the custom probability field leaves a single preset selector with that name", () => {
  const text = source("components/brands/LabelingStudySettings.tsx");
  assert.equal(text.match(/<Ui(?:SelectField|LabeledInput) label=\{t\("threshold"\)\}/g)?.length, 1);
  assert.match(text, /<UiLabeledInput label=\{t\("thresholdHelp"\)\}/);
});

test("neither client role mounts import configuration through the new or historical URL", () => {
  const legacy = source("app/signal/[outputId]/manage/data/page.tsx");
  const imports = source("app/(app-brand)/brands/[slug]/sources/imports/page.tsx");
  assert.match(imports, /requireBrandSection\(slug, "imports", searchParams\)[\s\S]*?<SelfServiceImportManager/);
  assert.match(legacy, /appSessionAudience\(session.appUser\) !== "team"\) notFound\(\)[\s\S]*?<ClientBrandWorkspaceData/);
  for (const role of ["client_admin","client_viewer"]) {
    assert.equal(appSessionAudience({userType:"client",primaryRole:role}), "client");
    assert.equal(canOpenAppBrandSection(role,"sources"), false);
    assert.equal(canOpenAppBrandSection(role,"imports"), false);
  }
  for (const role of ["noisia_admin","insights_manager"]) assert.ok(canOpenAppBrandSection(role,"imports"));
  for (const locale of ["es-MX","en-US"] as const) {
    const messages = readerMessages({AdminWorkspace:{data:{acquisition:{private:"team-only"}}}},locale);
    assert.ok(!JSON.stringify(messages).includes("team-only"));
  }
});
