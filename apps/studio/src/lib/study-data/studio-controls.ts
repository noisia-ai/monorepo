import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";

export type Finding = { file:string; line:number; rule:string; value:string };

const raw = new Set(["input","select","textarea","button"]);
const designProperty = /^(?:\w*[Cc]olor|background|fontSize|margin\w*|padding\w*|fill|stroke)$/;
const color = /(?<![\w/&])(?:#[\da-f]{3}(?:[\da-f]{1}|[\da-f]{3}|[\da-f]{5})?\b|(?:rgba?|hsla?)\s*\()/ig;
const arbitrary = /(?:^|[\s:"'`])(!?(?:[\w-]+-)?\[[^\]]*(?:#[a-f0-9]{3,8}\b|(?:rgb|hsl|oklch)a?\(|-?(?:\d*\.)?\d+(?:r?em|px|pt|ch|ex|[dsl]?v[wh]|%|cm|mm|in|fr))[^\]]*\])/ig;

export function studioFindings(file:string, source:string):Finding[] {
  const tree=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const issues:Finding[]=[];
  const styled = new Set<ts.Node>();
  function report(node:ts.Node, rule:string, value:string) {
    if (rule === "style") {
      if (styled.has(node)) return;
      styled.add(node);
    }
    issues.push({file,line:tree.getLineAndCharacterOfPosition(node.getStart(tree)).line+1,rule,value});
  }
  // Check the possible values, not literals in the condition or token index.
  function literal(value:ts.Expression):boolean {
    if (ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isSatisfiesExpression(value) ||
        ts.isNonNullExpression(value) || ts.isTypeAssertionExpression(value)) return literal(value.expression);
    if (ts.isConditionalExpression(value)) return literal(value.whenTrue) || literal(value.whenFalse);
    if (ts.isBinaryExpression(value)) {
      if (value.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken) return literal(value.right);
      return literal(value.left) || literal(value.right);
    }
    if (ts.isNumericLiteral(value) || ts.isPrefixUnaryExpression(value) && ts.isNumericLiteral(value.operand)) return true;
    if (ts.isStringLiteralLike(value)) return !/^(?:var\(--ui-[a-z0-9-]+\)|inherit|currentColor)$/i.test(value.text);
    if (ts.isTemplateExpression(value))
      return value.head.text.trim()!=="" || value.templateSpans.some(span=>literal(span.expression) || span.literal.text.trim()!=="");
    return false;
  }
  const optionColors = new Set<ts.Node>();
  const bindings = new Map<string,ts.Expression>();
  function collect(node:ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      bindings.set(node.name.text, node.initializer);
    ts.forEachChild(node,collect);
  }
  if (file.endsWith(".tsx") && source.includes("style")) collect(tree);
  const inlineStyles = new Set<ts.Node>();
  function checkStyle(node:ts.Node) {
    inlineStyles.add(node);
    if(ts.isPropertyAssignment(node)){
      const key=ts.isComputedPropertyName(node.name)?node.name.expression:node.name;
      const name=ts.isIdentifier(key)||ts.isStringLiteralLike(key)?key.text:"";
      if(designProperty.test(name) && literal(node.initializer)) report(node,"style",node.getText(tree));
    }
    ts.forEachChild(node,checkStyle);
  }
  function isText(node:ts.Node):boolean {
    if (ts.isJsxText(node)) return true;
    const parent = node.parent;
    if (ts.isJsxExpression(parent) || ts.isArrayLiteralExpression(parent) || ts.isTemplateExpression(parent))
      return isText(parent);
    if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) return true;
    if (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent))
      return /^(?:href|anchor|tags?|title|label|text|content|description|children)$/i.test(parent.name.getText(tree));
    return false;
  }
  function visit(node:ts.Node) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const first = node.arguments[0];
      if ((ts.isIdentifier(callee) && callee.text === "createElement" ||
          ts.isPropertyAccessExpression(callee) && callee.name.text === "createElement") &&
          first && ts.isStringLiteralLike(first) && raw.has(first.text)) {
        report(node, "native", node.getText(tree).replace(/\s+/g," "));
      }
    }
    if (!inlineStyles.has(node) && ts.isPropertyAssignment(node)) {
      const key = ts.isComputedPropertyName(node.name) ? node.name.expression : node.name;
      const name = ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : "";
      const value = node.initializer;
      if (name === "fontSize" && literal(value)) report(node, "style", node.getText(tree));
      if (/^(?:color|[a-zA-Z]+Color|fill|stroke)$/.test(name)) {
        for (const part of ts.isArrayLiteralExpression(value) ? value.elements : [value]) {
          // ECharts resolves these link colors from its nodes.
          if (ts.isStringLiteralLike(part) && /^(source|target|gradient|none|transparent)$/.test(part.text)) continue;
          if (!literal(part)) continue;
          optionColors.add(part);
          report(part, "color", part.getText(tree));
        }
      }
    }
    if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
      const name=node.tagName.getText(tree);
      if(raw.has(name))report(node,"native",node.getText(tree).replace(/\s+/g," "));
    }
    if(ts.isJsxAttribute(node)){
      const name=node.name.getText(tree);
      if (name === "style" && node.initializer) {
        const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : undefined;
        const binding = value && ts.isIdentifier(value) ? bindings.get(value.text) : undefined;
        checkStyle(binding ?? node.initializer);
      }
      if(name==="data-ui-control" || name==="data-ui-heading")report(node,"marker",name);
    }
    if(ts.isStringLiteralLike(node)||ts.isTemplateHead(node)||ts.isTemplateMiddle(node)||ts.isTemplateTail(node)||ts.isJsxText(node)) {
      // Hash-only words in links, prose and tags are ambiguous. A color
      // property or utility still rejects them in a design context.
      for (const match of node.text.matchAll(color)) {
        if (optionColors.has(node) || (match[0].startsWith("#") && isText(node))) continue;
        report(node,"color",match[0]);
      }
      for(const match of node.text.matchAll(arbitrary))report(node,"utility",match[1]!);
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
  return issues;
}

// These outputs are email HTML, video frames and raster or vector artwork.
// They cannot inherit the Studio theme. Keep the list at file granularity.
const renderers = new Set(["lib/email.ts", "lib/study-preview/clip-render.ts",
  "lib/study-style/images.ts", "lib/study-style/logo.ts"]);

export function scanStudio(root:string) {
  const findings:Finding[]=[];
  function walk(dir:string) {
    for(const entry of readdirSync(dir,{withFileTypes:true})){
      const path=join(dir,entry.name), file=relative(root,path).split(sep).join("/");
      if(entry.isDirectory() && file!=="components/ui")walk(path);
      if (!entry.isFile() || !/\.tsx?$/.test(file) || /\.(test|spec|d)\.tsx?$/.test(file) || renderers.has(file)) continue;
      const source = readFileSync(path,"utf8");
      // Plain TS has no JSX. Skip parsing modules with no possible literal styles.
      if (file.endsWith(".ts") && !/#|rgb|hsl|color|fontSize|fill|stroke|createElement|\[/i.test(source)) continue;
      findings.push(...studioFindings(file,source));
    }
  }
  walk(root);
  return findings;
}
