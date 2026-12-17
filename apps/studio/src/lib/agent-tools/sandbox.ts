import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { managedBeta } from "./managed-transport";

export const probe = `python3 -I -c 'import sys,importlib.util;print(sys.version_info.major,importlib.util.find_spec("pandas") is not None)'`;
export const summarize = `python3 -I -c 'import csv,json;r=[int(x["score"]) for x in csv.DictReader(open("/mnt/session/uploads/survey.csv"))];json.dump({"rows":len(r),"total":sum(r)},open("/mnt/session/outputs/summary.json","w"))'`;
const aggregate = z
  .object({ rows: z.number().int().positive().max(5000), total: z.number().int().min(0).max(50000) })
  .strict();
export function surveyFile(csv: string) {
  if (Buffer.byteLength(csv) > 32000) throw Error("file_size");
  const [header, ...lines] = csv
    .replace(/^\uFEFF/u, "")
    .replace(/\r?\n$/u, "")
    .split(/\r?\n/u);
  if (
    header !== "score" ||
    !lines.length ||
    lines.length > 5000 ||
    lines.some((line) => !/^(?:10|[0-9])$/u.test(line))
  )
    throw Error("invalid_scores");
  return { rows: lines.length, total: lines.reduce((a, n) => a + Number(n), 0) };
}

export function sandboxPermission(name: string, input: unknown, attached: boolean) {
  const call = z.object({ command: z.string() }).strict().safeParse(input);
  return (
    name === "bash" &&
    call.success &&
    (call.data.command === probe || (attached && call.data.command === summarize))
  );
}

export async function mountSurvey(client: Anthropic, csv: string) {
  surveyFile(csv);
  const upload = await client.beta.files.upload({
    file: new File([csv.replace(/^\uFEFF/u, "")], "survey.csv", { type: "text/csv" }),
  });
  return { type: "file" as const, file_id: upload.id, mount_path: "/survey.csv" };
}
export async function importSummary(client: Anthropic, id: string, input: unknown, csv: string) {
  z.object({ archivo: z.literal("summary.json") })
    .strict()
    .parse(input);
  const expected = surveyFile(csv);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    const files = client.beta.files.list({ scope_id: id, betas: [managedBeta] });
    let match = "";
    for await (const file of files) {
      if (file.downloadable && file.filename === "summary.json") {
        if (match || file.size_bytes > 256) throw Error("invalid_output");
        match = file.id;
      }
    }
    if (!match) continue;
    const response = await client.beta.files.download(match);
    const reader = response.body?.getReader();
    if (!reader) throw Error("missing_output");
    let data: Buffer = Buffer.alloc(0);
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (data.length + chunk.value.byteLength > 256) throw Error("file_size");
        data = Buffer.concat([data, chunk.value]);
      }
    } finally {
      await reader.cancel();
    }
    const summary = aggregate.parse(JSON.parse(data.toString()));
    if (summary.rows !== expected.rows || summary.total !== expected.total) throw Error("unverified_output");
    return summary;
  }
  throw Error("missing_output");
}
