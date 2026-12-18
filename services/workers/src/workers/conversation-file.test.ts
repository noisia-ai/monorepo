import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import { unzipSync, strFromU8 } from "fflate";
import { conversationFile, columns } from "./conversation-file";

const expected =
  "kind,published_utc,text,topic,direction,network,country,focus,label_type,label,mentions,question,option,roots".split(
    ",",
  );
const row = {
  kind: "mention" as const,
  published: "2026-12-01",
  body: "\t=SUM(1,2)",
  topics: ["Time", "Distance"],
  direction: "trigger",
  platform: "Web",
  country: "MX",
  focus: "passing",
  costs: "secret",
  run_id: "private",
  sample: 50,
  prompt: "secret",
  processed: 141,
};
for (const role of ["team", "client_admin"] as const) {
  test(role + " uses a closed contract, literal text, counts and no internal fields", () => {
    const header = role === "team" ? expected : expected.filter((c) => c !== "direction");
    assert.deepEqual(columns[role], header);
    for (const format of ["csv", "xlsx"] as const) {
      const file = conversationFile(role, { locale: "en", format });
      file.emit(row);
      file.emit({ kind: "label", dimension: "topic", label: "Time", mentions: 80 });
      file.emit({ kind: "question", question: "Who?", option: "person", roots: 43 });
      file.emit({ kind: "label", dimension: "direction", label: "trigger", mentions: 12 });
      const bytes = file.finish();
      const sheet = XLSX.read(bytes, { type: "buffer", raw: true }).Sheets[format === "xlsx" ? "Data" : "Sheet1"]!;
      const cells = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as string[][];
      assert.deepEqual(cells[0], header);
      if (role === "client_admin") assert.doesNotMatch(JSON.stringify(cells), /trigger|direction/u);
      assert.equal(sheet.C2.f, undefined);
      assert.equal(sheet.C2.v, (format === "csv" ? "'" : "") + row.body);
      assert.equal(String(sheet[role === "team" ? "K3" : "J3"]!.v), "80");
      assert.equal(String(sheet[role === "team" ? "N4" : "M4"]!.v), "43");
      assert.equal(sheet.D2.v, "Time · Distance");
      assert.doesNotMatch(
        JSON.stringify(cells),
        /private|secret|prompt|sample|analysed|processed|kappa|κ|cost|estimate|coverage|run_id/iu,
      );
    }
  });
}
test("100,000 synthetic rows round-trip without a spreadsheet object per cell", () => {
  for (const format of ["csv", "xlsx"] as const) {
    const file = conversationFile("team", { format, locale: "es" });
    for (let i = 0; i < 100000; i++) file.emit({ ...row, body: "Fila <" + i + "> & ñ" });
    const bytes = file.finish();
    const text = format === "csv" ? bytes.toString() : strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]!);
    assert.equal(text.match(format === "csv" ? /\r\n/gu : /<row>/gu)?.length, 100001);
    assert.ok(text.includes(format === "csv" ? "Fila <99999> & ñ" : "Fila &lt;99999&gt; &amp; ñ"));
    assert.ok(text.includes("de paso"));
  }
});
