import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { clearOutputs, managedBeta } from "./managed-transport";

import { uploadLimit } from "./file-limits";
const count = z.number().int().min(1).max(5000);
const sum = z.number().int().min(0).max(50000);
const column = z.string().regex(/^(?:score|q(?:[1-9]|1[0-2]))$/u);
const group = z.string().regex(/^[A-Z]$/u);
const formats = {
  "summary.json": z.object({ rows: count, total: sum }).strict(),
  "survey.json": z
    .object({
      rows: count,
      questions: z
        .array(
          z
            .object({
              name: column,
              total: sum,
              high: z.number().int().min(0).max(5000),
            })
            .strict(),
        )
        .min(2)
        .max(12),
    })
    .strict(),
  "table.json": z
    .object({
      rows: count,
      groups: z
        .array(
          z
            .object({
              group,
              count,
            })
            .strict(),
        )
        .min(1)
        .max(26),
    })
    .strict(),
};
type FileName = keyof typeof formats;
export type Aggregate = z.infer<(typeof formats)[FileName]>;

// Only scores and anonymous aggregate codes are mounted. No free-form
// labels, extra cells, formulae, contact fields or filenames cross the boundary.
export function surveyFile(csv: string): Aggregate {
  if (Buffer.byteLength(csv) > uploadLimit) throw Error("file_size");
  const [header, ...lines] = csv
    .replace(/^\uFEFF/u, "")
    .replace(/\r?\n$/u, "")
    .split(/\r?\n/u);
  count.parse(lines.length);
  if (header === "group,count") {
    const unique = new Set<string>();
    const groups = lines.map((line) => {
      const [code, value, ...extra] = line.split(",");
      if (extra.length || !value || !/^[1-9]\d{0,3}$/u.test(value) || !code || unique.has(code))
        throw Error("invalid_group");
      unique.add(code);
      return { group: group.parse(code), count: count.parse(Number(value)) };
    });
    return formats["table.json"].parse({ rows: groups.reduce((n, row) => n + row.count, 0), groups });
  }
  const names = z.array(column).min(1).max(12).parse(header?.split(","));
  if (new Set(names).size !== names.length || (names.length === 1 && header !== "score"))
    throw Error("invalid_header");
  const questions = names.map((name) => ({ name, total: 0, high: 0 }));
  for (const line of lines) {
    const values = line.split(",");
    if (values.length !== names.length) throw Error("invalid_width");
    values.forEach((value, i) => {
      if (!/^(?:10|[0-9])$/u.test(value)) throw Error("invalid_scores");
      questions[i]!.total += Number(value);
      if (Number(value) >= 9) questions[i]!.high++;
    });
  }
  return names.length === 1
    ? { rows: lines.length, total: questions[0]!.total }
    : { rows: lines.length, questions };
}

export function aggregateText(data: Aggregate, es: boolean) {
  if ("groups" in data)
    return (
      (es ? "Total por grupo" : "Totals by group") +
      " · " +
      data.groups.map((g) => g.group + " " + g.count).join(" · ")
    );
  if ("questions" in data)
    return (
      (es ? "Promedio y respuestas de 9 o 10" : "Average and scores of 9 or 10") +
      " · " +
      data.questions
        .map((q) => q.name + " " + (q.total / data.rows).toFixed(2) + " (" + q.high + ")")
        .join(" · ")
    );
  return (es ? "Promedio de encuesta" : "Survey average") + " · " + (data.total / data.rows).toFixed(2);
}

// Free computation is restricted to isolated file sessions. Commands are
// never interpreted here, logged, persisted or executed on the Studio host.
export function sandboxPermission(name: string, input: unknown, attached: boolean) {
  return (
    attached &&
    name === "bash" &&
    z
      .object({
        command: z
          .string()
          .trim()
          .min(1)
          .max(32000)
          .refine((v) => !v.includes("\0")),
      })
      .strict()
      .safeParse(input).success
  );
}
export async function mountSurvey(client: Anthropic, csv: string) {
  surveyFile(csv);
  const upload = await client.beta.files.upload({
    file: new File([csv.replace(/^\uFEFF/u, "")], "survey.csv", { type: "text/csv" }),
  });
  return { type: "file" as const, file_id: upload.id, mount_path: "/survey.csv" };
}

export async function importSummary(
  client: Anthropic,
  id: string,
  input: unknown,
  csv: string,
): Promise<Aggregate> {
  try {
    return await readSummary(client,id,input,csv);
  } finally {
    // Preserve both the verified result and the original validation error.
    // Session deletion retries cleanup and refuses to delete while outputs remain.
    await clearOutputs(client,id).catch(() => console.warn("[sandbox] output cleanup pending"));
  }
}

async function readSummary(client: Anthropic, id: string, input: unknown, csv: string): Promise<Aggregate> {
  const expected = surveyFile(csv);
  const filename: FileName =
    "groups" in expected ? "table.json" : "questions" in expected ? "survey.json" : "summary.json";
  z.object({ archivo: z.literal(filename) })
    .strict()
    .parse(input);
  const limit = filename === "summary.json" ? 256 : 4096;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    let match = "",
      seen = 0;
    for await (const file of client.beta.files.list({ scope_id: id, betas: [managedBeta] })) {
      if (++seen > 32) throw Error("too_many_files");
      if (!file.downloadable || file.filename !== filename) continue;
      if (match || !Number.isSafeInteger(file.size_bytes) || file.size_bytes < 1 || file.size_bytes > limit)
        throw Error("invalid_output");
      match = file.id;
    }
    if (!match) continue;
    const response = await client.beta.files.download(match);
    const reader = response.body?.getReader();
    if (!response.ok || !reader) throw Error("missing_output");
    let data: Buffer = Buffer.alloc(0);
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (data.length + chunk.value.byteLength > limit) throw Error("file_size");
        data = Buffer.concat([data, chunk.value]);
      }
    } finally {
      await reader.cancel();
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
    // The closed grammar has no whitespace inside strings. Require a lossless
    // JSON round trip so duplicate keys and hidden values fail closed too.
    const raw: unknown = JSON.parse(text);
    if (
      JSON.stringify(raw) !== text.replace(/[ \r\n\t]/gu, "") ||
      !isDeepStrictEqual(formats[filename].parse(raw), expected)
    )
      throw Error("unverified_output");
    return expected;
  }
  throw Error("missing_output");
}
