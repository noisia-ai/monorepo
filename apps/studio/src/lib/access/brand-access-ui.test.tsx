import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import type { BrandAccessAuditEventV1, BrandClientAccessListV1 } from "@noisia/db";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import React from "react";
import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";

import { BrandAccessManager } from "../../components/access/BrandAccessManager";
import { brandEntryPath } from "./brand-entry";
import { postLoginPath } from "../auth/redirects";
import { APP_BRAND_SECTIONS } from "../navigation/app-navigation";

// The components are compiled with the classic JSX runtime here, which looks for React by name.
Object.assign(globalThis, { React });
const router = { back() {}, forward() {}, prefetch: async () => {}, push() {}, refresh() {}, replace() {} } as never;
const read = (relative: string) => readFileSync(path.resolve(import.meta.dirname, relative), "utf8");

// Invented people of an invented client. Nobody here is real.
const access: BrandClientAccessListV1 = {
  can_manage: true, organization: { id: "00000000-0000-4000-8000-000000000001", name: "Casa Ejemplo" },
  members: [
    { user_id: "00000000-0000-4000-8000-0000000000a1", email: "ana@casa-ejemplo.test", full_name: "Ana Ejemplo", role: "client_admin", status: "active",
      access_level: "comment", granted_at: "2026-12-01T15:00:00.000Z", last_login_at: "2026-12-03T18:30:00.000Z" },
    { user_id: "00000000-0000-4000-8000-0000000000a2", email: "luis@casa-ejemplo.test", full_name: null, role: "client_viewer", status: "suspended",
      access_level: "read", granted_at: "2026-12-01T15:00:00.000Z", last_login_at: null }
  ],
  invitations: [
    { invitation_id: "00000000-0000-4000-8000-0000000000b1", email: "nueva@casa-ejemplo.test", role: "client_viewer", access_level: "read",
      invited_at: "2026-12-02T15:00:00.000Z", expires_at: "2026-12-16T15:00:00.000Z", expired: false },
    { invitation_id: "00000000-0000-4000-8000-0000000000b2", email: "vieja@casa-ejemplo.test", role: "client_admin", access_level: "comment",
      invited_at: "2026-11-01T15:00:00.000Z", expires_at: "2026-11-15T15:00:00.000Z", expired: true }
  ]
};
const log: BrandAccessAuditEventV1[] = [
  { id: "1", event: "access_revoked", subject_email: "fue@casa-ejemplo.test", role: "client_viewer", access_level: "read", actor_email: "admin@example.test",
    actor_name: "Admin Sintético", created_at: "2026-12-03T19:00:00.000Z" },
  { id: "2", event: "invitation_accepted", subject_email: "ana@casa-ejemplo.test", role: "client_admin", access_level: "comment", actor_email: null,
    actor_name: null, created_at: "2026-12-01T15:00:00.000Z" },
  { id: "3", event: "invited", subject_email: "ana@casa-ejemplo.test", role: "client_admin", access_level: "comment", actor_email: "admin@example.test",
    actor_name: null, created_at: "2026-11-30T15:00:00.000Z" }
];

for (const locale of ["es-MX", "en-US"] as const) {
  const messages = JSON.parse(read(`../../../messages/${locale}.json`));
  // A text the screen asks for and the language does not have fails the test instead of showing a key.
  const render = (children: React.ReactNode) => renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages} onError={(error) => { throw error; }} timeZone="UTC">
      <AppRouterContext.Provider value={router}>{children}</AppRouterContext.Provider>
    </NextIntlClientProvider>);
  const t = messages.BrandAccess;

  test(`${locale}: an administrator sees who has access, who was invited, the form and the log`, () => {
    const html = render(<BrandAccessManager access={access} brandSlug="tienda-demo" brandId="00000000-0000-4000-8000-000000000009" log={log} />);
    for (const email of ["ana@casa-ejemplo.test", "luis@casa-ejemplo.test", "nueva@casa-ejemplo.test", "vieja@casa-ejemplo.test"]) assert.ok(html.includes(email), email);
    assert.ok(html.includes(t.roles.client_admin) && html.includes(t.roles.client_viewer));
    assert.ok(html.includes(t.members.neverLoggedIn) && html.includes(t.members.suspended) && html.includes(t.invitations.expired));
    // One way out per person and per invitation, and nothing is removed by a single click.
    assert.equal(html.split(`>${t.members.remove}<`).length - 1, 2);
    assert.equal(html.split(`>${t.invitations.remove}<`).length - 1, 2);
    assert.equal(html.includes(t.confirmRemove), false);
    // The sign-in link is offered for an invitation that can still be used, not for one that ran out.
    assert.equal(html.split(`>${t.copyLink}<`).length - 1, 1);
    assert.match(html, /<input[^>]*type="email"/u);
    const doc = new Window().document;
    doc.body.innerHTML = html;
    const roles = doc.querySelector('[role="radiogroup"]');
    assert.equal(roles?.getAttribute("aria-label"), t.invite.role);
    assert.equal(roles?.querySelectorAll('[role="radio"]').length, 2);
    assert.equal(roles?.querySelector('[role="radio"][aria-checked="true"]')?.textContent, t.roles.client_viewer);
    assert.equal(roles?.querySelector('input[name="role"][checked]')?.getAttribute("value"), "client_viewer");
    // The log says who did what; a first sign-in has no actor, and an actor without a name is shown by email.
    assert.ok(html.includes(t.log.events.access_revoked.replace("{actor}", "Admin Sintético").replace("{email}", "fue@casa-ejemplo.test")));
    assert.ok(html.includes(t.log.events.invitation_accepted.replace("{email}", "ana@casa-ejemplo.test")));
    assert.ok(html.includes(t.log.events.invited.replace("{actor}", "admin@example.test").replace("{email}", "ana@casa-ejemplo.test").replace("{role}", t.roles.client_admin)));
  });

  test(`${locale}: someone who cannot manage reads the same lists and is offered no way to change them`, () => {
    const html = render(<BrandAccessManager access={{ ...access, can_manage: false }} brandSlug="tienda-demo" brandId="00000000-0000-4000-8000-000000000009" log={[]} />);
    assert.ok(html.includes("ana@casa-ejemplo.test") && html.includes(t.invite.adminOnly) && html.includes(t.log.empty));
    for (const absent of [t.members.remove, t.invitations.remove, t.invite.submit]) assert.equal(html.includes(`>${absent}<`), false, absent);
    assert.doesNotMatch(html, /<form/u);
  });

  test(`${locale}: an empty brand says so`, () => {
    const html = render(<BrandAccessManager access={{ ...access, members: [], invitations: [] }} brandSlug="tienda-demo" brandId="00000000-0000-4000-8000-000000000009" log={[]} />);
    assert.ok(html.includes(t.members.emptyTitle) && html.includes(t.invitations.empty));
  });
}

test("every text of the screen exists in both languages, and every refusal it names has its words", () => {
  const es = JSON.parse(read("../../../messages/es-MX.json")), en = JSON.parse(read("../../../messages/en-US.json"));
  const keys = (value: Record<string, unknown>, prefix = ""): string[] => Object.entries(value).flatMap(([key, entry]) =>
    (entry && typeof entry === "object" ? keys(entry as Record<string, unknown>, `${prefix}${key}.`) : [`${prefix}${key}`])).sort();
  assert.deepEqual(keys(es.BrandAccess), keys(en.BrandAccess));
  const screen = read("../../components/access/BrandAccessManager.tsx");
  const known = /const KNOWN_ERRORS = \[([\s\S]*?)\];/u.exec(screen)![1]!.match(/"[a-z_]+"/gu)!.map((code) => code.slice(1, -1));
  assert.deepEqual([...known, "default"].sort(), Object.keys(es.BrandAccess.errors).sort());
  // Every kind of line the log can hold has its sentence.
  const kinds = /event text NOT NULL CHECK \(event IN \(([^)]+)\)\)/u.exec(read("../../../../../infrastructure/db/migrations/0303_brand_client_access.sql"))![1]!
    .match(/'[a-z_]+'/gu)!.map((kind) => kind.slice(1, -1));
  assert.deepEqual(kinds.sort(), Object.keys(es.BrandAccess.log.events).sort());
  // Every refusal the database can give for a change is one the screen has words for.
  const database = read("../../../../../infrastructure/db/brand-client-access.ts");
  const codes = [...new Set([...database.matchAll(/fail\("(access_[a-z_]+)"/gu)].map((match) => match[1]!))];
  for (const code of codes.filter((entry) => !["access_scope_invalid", "access_brand_not_found"].includes(entry))) assert.ok(known.includes(code), code);
  // The section has its name in the sidebar in both languages.
  assert.ok(APP_BRAND_SECTIONS.some((section) => section.key === "access" && section.path === "/settings/people" && section.audience === "team"));
  assert.deepEqual([es.App.nav.brand.access, en.App.nav.brand.access], ["Personas", "People"]);
});

const ROUTES = path.resolve(import.meta.dirname, "../../app/api/brands/[id]/access");
function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? routeFiles(file) : entry.name === "route.ts" ? [file] : [];
  });
}

test("every access route identifies a team member before it touches the database, and takes the brand and the actor from the guard", () => {
  const files = routeFiles(ROUTES);
  assert.equal(files.length, 3);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/u, file);
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\b/u).slice(1);
    assert.equal(handlers.length, 1, file);
    const handler = handlers[0]!;
    const guard = handler.indexOf("await engagementActor(context.params)"), refusal = handler.indexOf('if ("response" in access) return access.response;');
    const reach = handler.indexOf("database: pool");
    assert.ok(guard >= 0 && refusal > guard && reach > refusal, `${file}: the database is reached before the guard`);
    assert.ok(handler.includes("...access.actor"), file);
    assert.equal(/body\.(brand_id|actor_user_id|organization_id)/u.test(handler), false, file);
  }
  // An email goes out only for an invitation, and the answer says whether it did.
  const invite = readFileSync(path.join(ROUTES, "route.ts"), "utf8");
  assert.match(invite, /if \(result\.value\.outcome === "invited"\) \{/u);
  assert.match(invite, /email_sent = \(await sendEmail\(/u);
  assert.match(invite, /data: \{ \.\.\.result\.value, email_sent, email_configured \}/u);
  // The page reads the lists as the signed-in person, behind the section's own guard.
  const page = read("../../app/(app-brand)/brands/[slug]/settings/people/page.tsx");
  const guard = page.indexOf('requireBrandSection(slug, "access", searchParams)');
  assert.ok(guard >= 0 && guard < page.indexOf("listBrandClientAccessV1(scope)"));
  assert.match(page, /actor_user_id: session\.appUser\.id/u);
});

test("an invitation keeps the address private and continues to the authorized brand overview", () => {
  const origin = "https://studio.example.test";
  for (const account of ["invited", "granted"] as const) {
    const entry = new URL(brandEntryPath("tienda-demo", account), origin);
    assert.equal(entry.pathname, account === "invited" ? "/api/auth/register" : "/api/auth/login");
    assert.deepEqual([...entry.searchParams.keys()], ["post_login_redirect_url"]);
    const callback = new URL(entry.searchParams.get("post_login_redirect_url")!, origin);
    assert.equal(callback.origin, origin);
    assert.equal(callback.pathname, "/auth/continue");
    assert.deepEqual([...callback.searchParams], [["next", "/brands/tienda-demo/listening"]]);
    assert.equal(postLoginPath("client_viewer", callback.searchParams.get("next")), "/brands/tienda-demo/listening");
  }
  for (const slug of ["//outside.invalid", "..", "other?next=/team", "a/b"])
    assert.throws(() => brandEntryPath(slug, "invited"));
});

test("the two documented Kinde allowlists accept Studio continuations only", () => {
  const runbook = readFileSync(new URL("../../../../../docs/product/80_PRODUCTION_RESET_RUNBOOK.md", import.meta.url),"utf8");
  const patterns = [...runbook.matchAll(/^KINDE_POST_LOGIN_ALLOWED_URL_REGEX=(.+)$/gm)];
  assert.equal(patterns.length, 2);
  const hosts = ["studio-uat-uat.up.railway.app", "studio.noisia.ai"];
  for (const [index, match] of patterns.entries()) {
    const allowed = new RegExp(match[1]!);
    const site = `https://${hosts[index]}`;
    const relative = new URL(brandEntryPath("demo", "invited"), site).searchParams.get("post_login_redirect_url")!;
    for (const path of [relative, site + relative, "/auth/continue", site + "/auth/continue"])
      assert.ok(allowed.test(path));
    for (const origin of ["https://example.invalid", site+".invalid","//example.invalid", site+"@example.invalid", `https://${hosts[1-index]}`])
      assert.equal(allowed.test(origin + relative), false);
    assert.equal(allowed.test("/auth/continue/other"),false);
  }
});
