import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

for (const file of ["schema.ts", "feed.ts"]) {
  test(file + " only depends on portable modules", () => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    function check(node: ts.Node | undefined) {
      assert.ok(node && ts.isStringLiteral(node) && ["react", "zod"].includes(node.text), "Unsupported story dependency");
    }
    function visit(node: ts.Node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) && node.moduleSpecifier) check(node.moduleSpecifier);
      if (ts.isExternalModuleReference(node)) check(node.expression);
      if (ts.isImportTypeNode(node)) check(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined);
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(ast) === "require"))
        check(node.arguments[0]);
      ts.forEachChild(node, visit);
    }
    visit(ast);
  });
}
