// Only scalars can cross a leaf. Never copy an open object, even in an array.
export const leaf = "scalar";
export type ReaderShape = typeof leaf | { kind: "list"; item: ReaderShape }
  | { kind: "record"; properties: ReadonlyMap<string, ReaderShape> };
export function list(item: ReaderShape): ReaderShape { return { kind: "list", item }; }
export function fields(names: string, nested: Record<string, ReaderShape> = {}): ReaderShape {
  const properties = new Map<string, ReaderShape>(Object.entries(nested));
  for (const key of names.split(" ")) if (key) properties.set(key, leaf);
  return { kind: "record", properties };
}

function omitted(path?: string) {
  if (path && (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test")) {
    console.warn("Omitted client field", path);
  }
  return undefined;
}

export function pickReaderFields(shape: ReaderShape, input: unknown, path?: string): unknown {
  if (input == null) return input;
  if (shape === leaf) {
    if (input instanceof Date) return input.toISOString();
    return ["number", "string", "boolean"].includes(typeof input) ? input : omitted(path);
  }
  if (shape.kind === "list") return Array.isArray(input)
    ? input.map(row => pickReaderFields(shape.item, row, path && path + "[]")).filter(row => row !== undefined) : omitted(path);
  if (typeof input !== "object" || Array.isArray(input)) return omitted(path);
  if (path && (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test")) {
    for (const key of Object.keys(input)) if (!shape.properties.has(key)) omitted(path + "." + key);
  }
  const output: Record<string, unknown> = {};
  for (const [key, child] of shape.properties) {
    if (!Object.hasOwn(input, key)) continue;
    const value = pickReaderFields(child, (input as Record<string, unknown>)[key], path && path + "." + key);
    if (value !== undefined) output[key] = value;
  }
  return output;
}
