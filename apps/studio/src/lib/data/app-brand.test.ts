import assert from "node:assert/strict";
import test from "node:test";

import { loadAppBrandWithStore, type AppBrandRow, type AppBrandStore } from "./app-brand";

const ORG_A = "11111111-1111-4111-8111-111111111111";
const ORG_B = "22222222-2222-4222-8222-222222222222";
const BRAND_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKSPACE_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const brandA: AppBrandRow = {
  id: BRAND_A,
  slug: "air-fryer",
  name: "Air Fryer",
  organizationId: ORG_A,
  organizationSlug: "kitchen-co",
  organizationName: "Kitchen Co",
  workspaceId: WORKSPACE_A
};

const team = { id: "team-user", userType: "noisia_internal", organizationId: null };
const clientA = { id: "client-a", userType: "client", organizationId: ORG_A };
const clientB = { id: "client-b", userType: "client", organizationId: ORG_B };

function store(options: {
  brand?: AppBrandRow | null;
  /** Users whose grant on the brand is alive. The team never needs one. */
  granted?: string[];
  workspaceStatus?: string;
} = {}) {
  const calls = { brand: 0, workspace: 0 };
  const brand = options.brand === undefined ? brandA : options.brand;
  const value: AppBrandStore = {
    async loadBrandBySlug(slug) {
      calls.brand += 1;
      return brand && brand.slug === slug ? brand : null;
    },
    async resolveWorkspace(user, workspaceId) {
      calls.workspace += 1;
      const allowed = user.userType === "noisia_internal" || (options.granted ?? []).includes(user.id);
      if (!brand || workspaceId !== brand.workspaceId || !allowed) return null;
      return {
        id: workspaceId,
        slug: "air-fryer",
        timezone: "Asia/Tokyo",
        status: options.workspaceStatus ?? "active",
        organizationId: brand.organizationId,
        subject: { type: "brand", id: brand.id }
      };
    }
  };
  return { calls, value };
}

test("a client with a live grant sees its brand", async () => {
  const brand = await loadAppBrandWithStore(store({ granted: ["client-a"] }).value, clientA, "air-fryer");
  assert.equal(brand?.id, BRAND_A);
  assert.deepEqual(brand?.workspace, { id: WORKSPACE_A, slug: "air-fryer", timezone: "Asia/Tokyo", status: "active" });
});

test("a client of another organization gets nothing, even with a grant row", async () => {
  const fake = store({ granted: ["client-b"] });
  assert.equal(await loadAppBrandWithStore(fake.value, clientB, "air-fryer"), null);
  assert.equal(fake.calls.workspace, 0);
});

test("a client without a grant, or whose grant was revoked, gets nothing", async () => {
  assert.equal(await loadAppBrandWithStore(store({ granted: [] }).value, clientA, "air-fryer"), null);
});

test("a brand that does not exist and a brand the client may not see answer the same", async () => {
  const missing = await loadAppBrandWithStore(store({ brand: null }).value, clientA, "air-fryer");
  const forbidden = await loadAppBrandWithStore(store({ granted: [] }).value, clientA, "air-fryer");
  assert.equal(missing, null);
  assert.equal(forbidden, null);
});

test("a client does not see a brand whose workspace is not active or is missing", async () => {
  assert.equal(
    await loadAppBrandWithStore(store({ granted: ["client-a"], workspaceStatus: "paused" }).value, clientA, "air-fryer"),
    null
  );
  assert.equal(
    await loadAppBrandWithStore(store({ brand: { ...brandA, workspaceId: null }, granted: ["client-a"] }).value, clientA, "air-fryer"),
    null
  );
});

test("a client without an organization gets nothing", async () => {
  const orphan = { id: "client-a", userType: "client", organizationId: null };
  assert.equal(await loadAppBrandWithStore(store({ granted: ["client-a"] }).value, orphan, "air-fryer"), null);
});

test("the team sees a brand of any organization, with or without a workspace", async () => {
  assert.equal((await loadAppBrandWithStore(store().value, team, "air-fryer"))?.id, BRAND_A);
  const noWorkspace = await loadAppBrandWithStore(store({ brand: { ...brandA, workspaceId: null } }).value, team, "air-fryer");
  assert.equal(noWorkspace?.id, BRAND_A);
  assert.equal(noWorkspace?.workspace, null);
});

test("a workspace that belongs to another brand or organization is not attached", async () => {
  const fake = store();
  const mismatched: AppBrandStore = {
    loadBrandBySlug: fake.value.loadBrandBySlug,
    async resolveWorkspace(_user, workspaceId) {
      return { id: workspaceId, slug: "other", timezone: "UTC", status: "active", organizationId: ORG_B, subject: { type: "brand", id: BRAND_A } };
    }
  };
  assert.equal((await loadAppBrandWithStore(mismatched, team, "air-fryer"))?.workspace, null);
  assert.equal(await loadAppBrandWithStore(mismatched, clientA, "air-fryer"), null);
});

test("an address that is not a brand slug never reaches the database", async () => {
  const fake = store();
  for (const slug of ["", "Air Fryer", "air_fryer", "../studio", "air-fryer/extra", "%2e%2e"]) {
    assert.equal(await loadAppBrandWithStore(fake.value, team, slug), null, slug);
  }
  assert.equal(fake.calls.brand, 0);
});
