import assert from "node:assert/strict";
import test from "node:test";

import { appListPage, appListPaging, byListName } from "./app-list-paging";

test("the page of a list address is a positive whole number, or the first page", () => {
  assert.equal(appListPage(undefined), 1);
  assert.equal(appListPage("3"), 3);
  assert.equal(appListPage(["2", "9"]), 2);
  for (const value of ["0", "-1", "1.5", "abc", "", "1e3", "9999999", " 2"]) assert.equal(appListPage(value), 1, value);
});

test("a list that fits in one page shows no paging", () => {
  assert.equal(appListPaging({ basePath: "/brands", page: 1, total: 0 }), null);
  assert.equal(appListPaging({ basePath: "/brands", page: 1, total: 50 }), null);
});

test("every brand past the first page is reachable", () => {
  assert.deepEqual(appListPaging({ basePath: "/brands", page: 1, total: 51 }),
    { page: 1, totalPages: 2, previousHref: null, nextHref: "/brands?page=2" });
  assert.deepEqual(appListPaging({ basePath: "/brands", page: 2, total: 120 }),
    { page: 2, totalPages: 3, previousHref: "/brands", nextHref: "/brands?page=3" });
  assert.deepEqual(appListPaging({ basePath: "/clients/kitchen-co", page: 3, total: 120 }),
    { page: 3, totalPages: 3, previousHref: "/clients/kitchen-co?page=2", nextHref: null });
});

test("a page past the end still leads back to the last one", () => {
  assert.deepEqual(appListPaging({ basePath: "/brands", page: 9, total: 120 }),
    { page: 9, totalPages: 3, previousHref: "/brands?page=3", nextHref: null });
  assert.deepEqual(appListPaging({ basePath: "/brands", page: 4, total: 10 }),
    { page: 4, totalPages: 1, previousHref: "/brands", nextHref: null });
});

test("a list a person reads is ordered by the name they see, and never ties", () => {
  const rows = [
    { name: "Zeta", slug: "zeta" }, { name: "Árbol Norte", slug: "arbol" }, { name: "alfa", slug: "alfa-2" },
    { name: "Alfa", slug: "alfa-1" }, { name: "Marca 10", slug: "m10" }, { name: "Marca 2", slug: "m2" }
  ];
  const sorted = [...rows].sort(byListName(row => row.name, row => row.slug)).map(row => row.slug);
  assert.deepEqual(sorted, ["alfa-1", "alfa-2", "arbol", "m2", "m10", "zeta"]);
  // The same rows in another order give the same pages.
  assert.deepEqual([...rows].reverse().sort(byListName(row => row.name, row => row.slug)).map(row => row.slug), sorted);
});
