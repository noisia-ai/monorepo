import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compare } from "./motives.mjs";
import { markdown } from "./report.mjs";
import { destination, reference, save } from "./files.mjs";

const ref = { clave: "A", nombre: "Tiempo de entrega", direccion: "trigger", capa: "personal", objetivo: "category" };
const entry = { key: "arrival", name: "Arrival time", direction: "trigger", layer: "personal", target: "category" };
const metric = { key: "arrival", trigger: 8, barrier: 1, tension: 1, mentions: 10, layer: "personal" };

test("meaning survives translation and reversed labels cannot help alignment", () => {
  const r = compare([{...ref, cita:"SECRET", nota:"NOTES"}],
    [{...entry, direction:"barrier", layer:"cultural", target:"own_brand"}], [metric]);
  assert.equal(r.found, 1);
  assert.equal(r.rates[0].hits, 1);
  assert.equal(r.rates[0].proposed, 0);
  assert.equal(r.layers, 1);
  assert.equal(r.proposedLayers, 0);
  assert.equal(r.targets, 0);
  assert.match(markdown(r), /Sin base suficiente/);
  assert.doesNotMatch(markdown(r), /SECRET|NOTES/);
});

test("independent 80% boundaries include misses and never average the two directions", () => {
  const keys = ["uno","dos","tres","cuatro","cinco","seis"];
  const refs = keys.map((k,i) => ({...ref, clave:k, nombre:k, direccion:i===5?"barrier":"trigger"}));
  const book = keys.map(k => ({...entry, key:k, name:k}));
  const rows = keys.map(k => ({...metric, key:k}));
  const matches = [{clave:"uno",key:null}];
  const r = compare(refs,book,rows,matches);
  assert.deepEqual(r.rates.map(v=>v.pass),[true,false,null]);
  assert.equal(r.rates[0].hits,4);
  assert.match(markdown(r),/No cumple/);
  assert.equal(r.newMotives[0].key,"uno");
  rows[5].trigger = 0;
  rows[5].barrier = 9;
  assert.match(markdown(compare(refs,book,rows,matches)),/\*\*Cumple\*\*/);
  rows[2].trigger = 0;
  rows[2].barrier = 9;
  assert.equal(compare(refs,book,rows,matches).rates[0].pass,false);
});

test("mixed and empty signals cannot inflate either direction", () => {
  for (const [trigger,barrier,tension,expected] of [[1,1,0,"mixed"],[0,0,2,"mixed"],[0,0,0,null]]) {
    const r = compare([ref],[entry],[{...metric,trigger,barrier,tension,mentions:trigger+barrier+tension}]);
    assert.equal(r.rows[0].match.measured,expected);
    assert.equal(r.rates[0].hits,0);
  }
});

test("ties remain unpaired from either side and corrections are one-to-one", () => {
  const refs = [ref,{...ref,clave:"B"}];
  const book = [entry,{...entry,key:"other"}];
  const metrics = [metric,{...metric,key:"other"}];
  assert.equal(compare(refs,[entry],[metric]).found,0);
  assert.equal(compare([ref],book,metrics).found,0);
  const fix = {clave:"B",key:"arrival"};
  const resolved = compare(refs,book,metrics,[fix]);
  assert.equal(resolved.rows[1].match.key,"arrival");
  assert.equal(resolved.rows[0].match.key,"other");
  for (const bad of [[fix,fix],[fix,{clave:"A",key:"arrival"}],[{clave:"B",key:"absent"}],[{clave:"Z",key:null}]])
    assert.throws(()=>compare(refs,book,metrics,bad),/matches/);
});

test("a shared noun is insufficient and untrusted labels cannot embed raw HTML", () => {
  const r = compare([{...ref,nombre:"Costo de envío <img>|"}],[entry],[metric]);
  assert.equal(r.found,0);
  assert.doesNotMatch(markdown(r),/<img>/);
  assert.match(markdown(r),/\\\|/);
});

test("reject duplicate reference keys, unknown labels and broken measurements", () => {
  assert.throws(()=>compare([ref,ref],[entry],[metric]),/reference/);
  assert.throws(()=>compare([{...ref,direccion:"other"}],[entry],[metric]),/reference/);
  assert.throws(()=>compare([ref],[entry],[{...metric,trigger:100}]),/measurement/);
  assert.throws(()=>compare([ref],[entry],[{...metric,key:"different"}]),/measurement/);
});

async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(),"comparison-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test("private Markdown cannot overwrite an existing file or follow links into Git", async t => {
  const dir = await scratch(t), file = join(dir,"report.md");
  await save(file,"one");
  assert.equal((await stat(file)).mode & 0o777,0o600);
  await assert.rejects(save(file,"two"));
  assert.equal(await readFile(file,"utf8"),"one");
  await symlink(process.cwd(),join(dir,"repo"));
  await assert.rejects(destination(join(dir,"repo","report.md")),/destination/);
  await symlink(join(process.cwd(),"report.md"),join(dir,"link.md"));
  await assert.rejects(save(join(dir,"link.md"),"two"),{code:"EEXIST"});
});

test("CSV references support escaped quotes, accents, quoted commas and multiline notes", async t => {
  const file = join(await scratch(t),"ref.csv");
  await writeFile(file,'\uFEFFclave,nombre,direccion,capa,objetivo,marca,lamina,cita,fuente,nota\r\nA,"Envío, ""rápido""",trigger,personal,category,,1,,,"uno\ndos"\r\n');
  const rows = await reference(file);
  assert.equal(rows.length,1);
  assert.equal(rows[0].nombre,'Envío, "rápido"');
  assert.equal(rows[0].nota,"uno\ndos");
});

test("an approved motive set aside by the worker has book coverage but no measured hit", () => {
  const service = {...entry,key:"service",name:"Waiting for help",direction:"barrier"};
  const refs = [ref,{...ref,clave:"B",nombre:"Espera de soporte",direccion:"barrier"}];
  const report = compare(refs,[entry,service],[metric]);
  assert.equal(report.found,2);
  assert.equal(report.retained,1);
  assert.equal(report.rates[1].proposed,1);
  assert.equal(report.rates[1].hits,0);
  assert.equal(report.rates[1].pass,false);
  assert.match(markdown(report),/sin medición/);
  assert.equal(compare([ref],[entry],[]).retained,0);
  assert.throws(()=>compare([ref],[entry],null),/measurement/);
});

test("the stated target and the observed leader can differ or lack a unique winner", () => {
  for(const [byTarget,expected] of [
    [{category:3,own_brand:2},1], [{category:2,own_brand:2},0],
    [{category:2,competitor_brand:3},0], [{category:0},0], [{},0]
  ]){
    const r = compare([ref],[entry],[{...metric,byTarget}]);
    assert.equal(r.targets,1);
    assert.equal(r.dominantTargets,expected);
  }
});
