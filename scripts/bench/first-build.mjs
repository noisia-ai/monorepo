import assert from "node:assert/strict";
import {appendFile} from "node:fs/promises";
import {model,table} from "./first-build-model.mjs";

assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
const target=new URL(process.env.DATABASE_URL);
assert.equal(target.hostname,"127.0.0.1");
assert.equal(target.pathname,"/noisia_mfp_ci");
const {syntheticFirstBuild}=await import("../../infrastructure/db/migrations/signal-first-build.synthetic.fixture.ts");
const {readListeningJevSettingsV1}=await import("../../services/workers/src/workers/signal-listening-job.ts");
const {openDatabase}=await import("../dev-corpus/guard.mjs");
const start=performance.now();
const rows=await syntheticFirstBuild(100000);
const fixture=(performance.now()-start)/1000;
// A duplicated handoff would be silently ignored by the model's first match.
assert.deepEqual(rows.map(row=>row.stage),["import","preparation","vectors","map","classification","listening","study"]);
for(const row of rows){
  assert.ok(Number.isFinite(row.seconds)&&row.seconds>=0,row.stage+" missing elapsed time");
  assert.ok(Number.isFinite(row.idle)&&row.idle>=0,row.stage+" missing wait time");
}
console.log("FIRST_BUILD_100K",JSON.stringify({fixture,rows}));
const pool=await openDatabase();
try {
  const started=performance.now();
  const cut=await pool.query("SELECT i%70 AS topic,count(*) AS mentions FROM generate_series(1,100000) i GROUP BY 1");
  rows.push({stage:"projection",seconds:(performance.now()-started)/1000,idle:0});
  assert.equal(cut.rows.reduce((total,row)=>total+Number(row.mentions),0),100000);
} finally {await pool.end();}
const limits=readListeningJevSettingsV1({});
const text=[
  "Tiempo del fixture completo en CI · "+fixture.toFixed(3)+" s. Los relojes SQL empiezan con el cierre de la carga.",
  "Simulación sin red. JEV · "+limits.input_tokens_per_second+" tokens/s y "+limits.requests_per_second+" solicitudes/s, 60 ms por raíz por pasada. "+
  "Voyage · 9 M tokens/min supuestos, 2.6 fragmentos por raíz, 107 por lote, 640 ms. Claude · 30–70 s por lote, ocho en paralelo.",
  "Referencia de la sección 3, con 110 mil para la medición a 100 mil. A 1 M se escala el tiempo local ×10 y se recalcula la cola de proveedores. "+
  "Se mide un borrador privado. Faltan la transferencia de archivos, el cálculo numérico real y la publicación externa. El total es un escenario, sin garantía de servicio.",
  ...[100000,1000000].map(n=>table(model(n,rows,limits)))
].join("\n\n")+"\n";
console.log("BENCHMARK_START\n"+text+"BENCHMARK_END");
if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,text);
