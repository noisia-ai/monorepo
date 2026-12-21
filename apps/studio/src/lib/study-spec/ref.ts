import { z } from "zod";
import { formatSchema, type Format } from "./format";
import type { Dataset } from "./dataset";

export const refIdSchema = z.string().regex(/^q_[0-9a-f]{12}$/);
export const quoteIdSchema = z.string().regex(/^c_[0-9a-f]{12}$/);
export const assetIdSchema = z.string().regex(/^a_[0-9a-f]{12}$/);
export type RefId = z.infer<typeof refIdSchema>;
export type QuoteId = z.infer<typeof quoteIdSchema>;
export type AssetId = z.infer<typeof assetIdSchema>;
export const columnName = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/).max(64);
export const localKey = z.string().regex(/^[a-zA-Z0-9_-]+$/).max(80)
  .refine(s => !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s));
const syntax = /^(q_[0-9a-f]{12})\.([A-Za-z]\w*)(?:\[([^\]]+)\])?$/;
export function parsePointer(input: string) {
  const match = syntax.exec(input);
  if (!match || input.length > 512) throw Error("Invalid pointer");
  const selector: Record<string, string> = {};
  for (const part of match[3]?.split(",") ?? []) {
    const [key, value, extra] = part.split("=");
    if (!key || extra !== undefined || Object.hasOwn(selector, key)) throw Error("Invalid selector");
    selector[columnName.parse(key)] = localKey.parse(value);
  }
  return { ref: refIdSchema.parse(match[1]), column: columnName.parse(match[2]), selector };
}
export const pointerSchema = z.string().refine(s => {
  try { parsePointer(s); return true; } catch { return false; }
}, "Invalid pointer");
export type Pointer = z.infer<typeof pointerSchema>;
export function printPointer({ ref, column, selector }: ReturnType<typeof parsePointer>): Pointer {
  const filter = Object.entries(selector).map(([k, v]) => columnName.parse(k) + "=" + localKey.parse(v)).join(",");
  return pointerSchema.parse(refIdSchema.parse(ref) + "." + columnName.parse(column) + (filter ? "[" + filter + "]" : ""));
}
export function toPointer({ ref, field }: { ref: string; field: string }): Pointer {
  // An agent often writes the whole pointer as the ref. It is the same value when the
  // field names the pointer's own column.
  if (syntax.test(ref)) {
    const p = parsePointer(ref);
    if (p.column !== columnName.parse(field)) throw Error("Invalid reference");
    return printPointer(p);
  }
  const start = ref.indexOf("[");
  return pointerSchema.parse((start < 0 ? ref : ref.slice(0, start)) + "." + columnName.parse(field) + (start < 0 ? "" : ref.slice(start)));
}
export const refValueSchema = z.object({ ref: z.string(), field: columnName }).strict()
  .refine(v => { try { toPointer(v); return true; } catch { return false; } }, "Invalid reference");
export type RefValue = z.infer<typeof refValueSchema>;

export function resolvePointer(pointer: Pointer, data: Dataset) {
  const { ref, column, selector } = parsePointer(pointer);
  if (data.ref !== ref || !data.columns.some(c => c.name === column)) throw Error("Unknown reference or column");
  for (const key of Object.keys(selector)) {
    if (!data.columns.some(c => c.name === key && c.role === "dimension")) throw Error("Expected a dimension");
  }
  const matches = data.rows.filter(row => Object.entries(selector).every(([key, value]) => {
    const cell = row[key];
    return cell && typeof cell === "object" && cell.k === value;
  }));
  if (matches.length !== 1) throw Error("Expected exactly one row");
  return matches[0]![column]!;
}

export function markers(text: string) {
  const found: { raw: string; pointer: Pointer; format?: Format }[] = [];
  const rest = text.replace(/\{\{ref:([^{}|]+)(?:\|([^{}|]+))?\}\}/g, (raw, pointer, format) => {
    found.push({ raw, pointer: pointerSchema.parse(pointer), format: formatSchema.optional().parse(format) });
    return " ";
  });
  if (/\{\{|\}\}/.test(rest)) throw Error("Invalid marker");
  return found;
}
export function strayDigits(text: string, literals: string[]) {
  for (const { raw } of markers(text)) text = text.replace(raw, " ");
  for (const literal of literals.filter(Boolean).sort((a, b) => b.length - a.length)) {
    const escaped = literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp("(?<![\\p{L}\\p{N}])" + escaped + "(?![\\p{L}\\p{N}])", "gu"), " ");
  }
  // A calendar month or day (2026-09, 2026-09-14) names a moment, not a figure.
  text = text.replace(/(?<![\p{L}\p{N}])\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?(?![\p{L}\p{N}])/gu, " ");
  return text.match(/\p{Nd}+/gu) ?? [];
}

// Each recursive call consumes a token. A bounded expression has a single comparison.
export function parseAssertion(expr: string) {
  const invalid = (): never => { throw Error("Invalid assertion"); };
  if (!expr.trim() || expr.length > 512) invalid();
  const tokens = expr.match(/\d+(?:\.\d+)?|[A-Za-z]\w*|>=|<=|==|!=|\S/g) ?? [];
  let i = 0;
  type Numeric = (vars: Record<string, number>) => number;
  const names = new Set<string>();
  function atom(): Numeric {
    const token = tokens[i++] ?? invalid();
    if (token === "(") {
      const value = sum();
      if (tokens[i++] !== ")") invalid();
      return value;
    }
    if (token === "-" || token === "+") {
      const value = atom();
      return vars => token === "-" ? -value(vars) : value(vars);
    }
    if (/^\d/.test(token) && Number.isFinite(Number(token))) return () => Number(token);
    if (!/^[A-Za-z]/.test(token)) invalid();
    names.add(token);
    return vars => Object.hasOwn(vars, token) && Number.isFinite(vars[token]) ? vars[token]! : invalid();
  }
  function operation(left: Numeric, op: string, right: Numeric): Numeric {
    return vars => {
      const a = left(vars), b = right(vars);
      const result = op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : a / b;
      return Number.isFinite(result) ? result : invalid();
    };
  }
  function product() {
    let value = atom();
    while (tokens[i] === "*" || tokens[i] === "/") value = operation(value, tokens[i++]!, atom());
    return value;
  }
  function sum(): Numeric {
    let value = product();
    while (tokens[i] === "+" || tokens[i] === "-") value = operation(value, tokens[i++]!, product());
    return value;
  }
  const left = sum(), op = tokens[i++] ?? invalid(), right = sum();
  if (!["<", ">", ">=", "<=", "==", "!="].includes(op) || i !== tokens.length) invalid();
  return { names: [...names], evaluate(vars: Record<string, number>) {
    const a = left(vars), b = right(vars);
    return op === ">" ? a > b : op === "<" ? a < b : op === ">=" ? a >= b : op === "<=" ? a <= b : op === "==" ? a === b : a !== b;
  } };
}
export const assertionSchema = z.object({ expr: z.string(), vars: z.record(columnName, pointerSchema) }).strict().refine(a => {
  try { return parseAssertion(a.expr).names.every(k => Object.hasOwn(a.vars, k)); } catch { return false; }
}, "Invalid assertion");
export type Assertion = z.infer<typeof assertionSchema>;
export function evaluateAssertion(assertion: Assertion, resolve: (pointer: Pointer) => number) {
  return parseAssertion(assertion.expr).evaluate(Object.fromEntries(Object.entries(assertion.vars).map(([k, pointer]) => [k, resolve(pointer)])));
}
