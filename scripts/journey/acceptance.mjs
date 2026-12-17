import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export async function checkAcceptance(db) {
  // The guided screen and managed conversation must independently produce
  // a complete book and measurement. Neither may silently reuse the other.
  const { rows } = await db.query(`SELECT id, workspace_id,subject->>'name' AS subject FROM signal_studies
    WHERE status='completed' AND step='published' AND methodology ? 'author'`);
  assert.deepEqual(rows.map(row => row.subject).sort(), ["Delivery services", "Parcel delivery"]);
  for (const row of rows) await checkBook(row);
}

async function checkBook({id, workspace_id}) {
  const dir = await mkdtemp(join(tmpdir(), "acceptance-"));
  const ref = join(dir, "synthetic.json");
  const fixes = join(dir, "corrections.json");
  const run = (workspace, name, ...args) => promisify(execFile)(process.execPath, [
    "--require", "./scripts/journey/offline.cjs", "scripts/journey/acceptance/study.mjs",
    "--workspace", workspace, "--study", id, "--reference", ref, "--out", join(dir, name), ...args,
  ]);
  try {
    await writeFile(ref, JSON.stringify([
      { clave:"A", nombre:"Tiempo de entrega", direccion:"trigger", capa:"personal", objetivo:"category", nota:"PRIVATE_NOTE" },
      { clave:"B", nombre:"Espera de soporte", direccion:"barrier", capa:"psychological", objetivo:"category", cita:"PRIVATE_QUOTE" },
    ]));
    await assert.rejects(run(randomUUID(), "forbidden.md"), e => /No hay un estudio guiado/.test(e.stderr));
    assert.deepEqual(await readdir(dir), ["synthetic.json"]);
    const {stdout, stderr} = await run(workspace_id, "first.md");
    assert.equal(stderr, "");
    assert.equal(stdout.trim(), "Informe privado escrito.");
    const report = await readFile(join(dir,"first.md"),"utf8");
    assert.match(report, /\*\*Cumple\*\*/);
    assert.match(report, /14 \/ 6 \/ 0/);
    assert.match(report, /6 \/ 14 \/ 0/);
    assert.match(report, /Cobertura de la referencia manual · 2\/2/);
    assert.doesNotMatch(report, /PRIVATE_|https?:|verbatims/);
    const pairs = JSON.parse(report.split("```json")[1].split("```")[0]);
    assert.deepEqual(pairs,[{clave:"A",key:"delivery"},{clave:"B",key:"service"}]);
    pairs[0].key = null;
    await writeFile(fixes, JSON.stringify(pairs));
    await run(workspace_id, "second.md", "--matches", fixes);
    const corrected = await readFile(join(dir,"second.md"),"utf8");
    assert.match(corrected, /\*\*No cumple\*\*/);
    assert.match(corrected, /Motivos nuevos del motor \(1\)/);
    console.log("Acceptance CLI passed: guided study, both directions, corrections and workspace isolation");
  } finally {
    await rm(dir, {recursive:true,force:true});
  }
}
