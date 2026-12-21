import { z } from "zod";
import { baseSchema } from "./base";
import { formatSchema } from "./format";
import { columnName, localKey, refIdSchema } from "./ref";

export const columnTypeSchema = z.enum(["string", "date", "month", "number", "integer", "ratio"]);
export type ColumnType = z.infer<typeof columnTypeSchema>;
export const unitSchema = z.enum(["mentions", "count", "percent", "pp", "times", "interactions", "views", "stars"]);
export type Unit = z.infer<typeof unitSchema>;
export const columnSchema = z.object({
  name: columnName, role: z.enum(["dimension", "measure"]), type: columnTypeSchema,
  unit: unitSchema.optional(), format: formatSchema,
}).strict();
export type Column = z.infer<typeof columnSchema>;
export const dimensionSchema = z.object({ k: localKey, l: z.string().min(1) }).strict();
export const flagsSchema = z.array(z.enum(["base_chica", "agrupado_otros"]));
export const rowSchema = z.record(columnName, z.union([dimensionSchema, z.number().finite(), z.null()]));
export type Row = z.infer<typeof rowSchema>;

export const datasetSchema = z.object({
  ref: refIdSchema, base: baseSchema, columns: z.array(columnSchema).min(1), rows: z.array(rowSchema).max(200),
  total_rows: z.number().int().nonnegative(), cursor: z.string().optional(),
  engagement_networks: z.array(z.string()).optional(), flags: flagsSchema.optional(),
}).strict().superRefine(({ columns, rows, total_rows }, ctx) => {
  if (new Set(columns.map(c => c.name)).size !== columns.length || total_rows < rows.length)
    ctx.addIssue({ code: "custom", message: "Duplicate column or inconsistent total" });
  rows.forEach((row, index) => {
    if (Object.keys(row).length !== columns.length || columns.some(({ name, role }) =>
      !Object.hasOwn(row, name) || (row[name] !== null && (typeof row[name] === "number") !== (role === "measure"))))
      ctx.addIssue({ code: "custom", path: ["rows", index], message: "Row does not match columns" });
  });
});
export type Dataset = z.infer<typeof datasetSchema>;
