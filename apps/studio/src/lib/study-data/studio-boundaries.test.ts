import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import legacy from "./legacy-pool-queries.json";

test("a profile with an organization resolves its own time zone without opening a connection", async () => {
  const source = readFileSync(new URL("../studio-time-zone.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /from ["']\.\/db["']|organizations|pool\.query/);
  const { profileTimeZone } = await import("../studio-time-zone");
  assert.equal(await profileTimeZone({ preferences: { timezone: "Asia/Tokyo" }, organizationId: "org" }), "Asia/Tokyo");
  assert.equal(await profileTimeZone({ preferences: { timezone: "invalid" }, organizationId: "org" }), "America/Mexico_City");
});

// Freeze the exact calls inherited from develop. No path has a general exemption.
// Removing a call is safe, editing or adding one requires moving it to @noisia/db.
function directQueries(file: string, source: string, baseline: readonly string[]) {
  if (!/\bpool\b/.test(source)) return [];
  const remaining = [...baseline];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const failures: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const direct = ts.isPropertyAccessExpression(callee) && callee.name.text === "query";
      const indexed = ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)
        && callee.argumentExpression.text === "query";
      if ((direct || indexed) && callee.expression.getText(ast) === "pool") {
        const key = createHash("sha256").update(node.getText(ast)).digest("hex").slice(0, 20);
        const index = remaining.indexOf(key);
        if (index < 0) failures.push(file + ":" + (ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1));
        else remaining.splice(index, 1);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return failures;
}

test("library and route SQL belongs in @noisia/db", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const inherited: Record<string, string[]> = legacy;
  const failures = ["lib", "app"].flatMap(folder =>
    readdirSync(root + folder, { recursive: true, encoding: "utf8" })
      .filter(name => /\.tsx?$/.test(name) && !/\.(?:test|spec)\.tsx?$/.test(name))
      .flatMap(name => {
        const file = folder + "/" + name;
        return directQueries(file, readFileSync(root + file, "utf8"), inherited[file] ?? []);
      }));
  assert.deepEqual(failures, []);
});

test("comments, whitespace and type parameters cannot mask pool calls", () => {
  const source = '// pool.query()\npool /* comment */ .query<Row>("query");\npool["query"]("query")';
  assert.deepEqual(directQueries("route.ts", source, []), ["route.ts:2", "route.ts:3"]);
});

test("study resolution stays independent of Studio components", () => {
  const source = readFileSync(new URL("./resolve.ts", import.meta.url), "utf8");
  const imports = ts.preProcessFile(source).importedFiles.map(file => file.fileName);
  assert.deepEqual(imports.filter(path => path.split("/").includes("components")), []);
});
