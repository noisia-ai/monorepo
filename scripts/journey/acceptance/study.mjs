import { parseArgs } from "node:util";
import { createRequire } from "node:module";
import { destination, readJson, reference, save } from "./files.mjs";
import { compare } from "./motives.mjs";
import { markdown } from "./report.mjs";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu;
const { Client } = createRequire(new URL("../../../infrastructure/db/package.json", import.meta.url))("pg");

async function guided(workspace, study) {
  if (!process.env.DATABASE_URL) throw Error("connection");
  const db = new Client({
    connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000,
    ...(process.env.DATABASE_SSL === "true" ? { ssl: true } : {}),
  });
  try {
    await db.connect();
    await db.query("BEGIN READ ONLY");
    await db.query("SET LOCAL statement_timeout = '10s'");
    // Fetch both projections in one snapshot, without evidence, names of
    // respondents, dispatch records, model prompts or a join across studies.
    const { rows } = await db.query(`
      SELECT (SELECT jsonb_agg(jsonb_build_object(
                'key', b->'key', 'name', b->'name', 'direction', b->'direction',
                'layer', b->'layer', 'target', b->'target') ORDER BY b->>'key')
              FROM jsonb_array_elements(s.state#>'{agent_plan,motives}') AS b) AS book,
             CASE WHEN s.output->'motives'='[]'::jsonb THEN '[]'::jsonb
             ELSE (SELECT jsonb_agg(jsonb_build_object(
                'key', m->'motive_key', 'layer', m->'layer', 'mentions', m->'mentions',
                'byTarget', m->'by_target',
                'trigger', m->'mentions_with_trigger_signal', 'barrier', m->'mentions_with_barrier_signal',
                'tension', m->'mentions_with_tension'))
              FROM jsonb_array_elements(s.output->'motives') AS m) END AS measurement
        FROM public.signal_studies AS s
       WHERE s.workspace_id = $1 AND s.id = $2 AND s.methodology ? 'author'
         AND s.status = 'completed' AND s.step = 'published'`, [workspace, study]);
    if (rows.length !== 1) throw Error("study");
    return rows[0];
  } finally {
    try { await db.query("ROLLBACK"); } catch { /* Connection can already be closed. */ }
    await db.end();
  }
}

const messages = {
  arguments: "Uso: node scripts/journey/acceptance/study.mjs --workspace UUID --study UUID --reference archivo.json --out externo.md [--matches pares.json]",
  destination: "Usa un archivo Markdown nuevo en un directorio existente fuera de Git.",
  reference: "Revisa la referencia JSON o CSV, sus claves únicas y las etiquetas.",
  matches: "Revisa el JSON de pares. Usa claves existentes y únicas, o null para dejar sin par.",
  book: "El libro de motivos no está completo.",
  measurement: "Revisa la medición y su correspondencia con las claves del libro.",
  study: "No hay un estudio guiado terminado para ese par de espacio y estudio.",
  connection: "Revisa la conexión y los permisos de lectura de la base.",
};

let stage = "arguments";
try {
  const options = Object.fromEntries(["workspace", "study", "reference", "out", "matches"].map(k => [k, { type: "string" }]));
  const { values: args } = parseArgs({ options });
  if (!uuid.test(args.workspace) || !uuid.test(args.study) || !args.reference || !args.out) throw Error(stage);
  stage = "destination";
  const file = await destination(args.out);
  stage = "reference";
  const refs = await reference(args.reference);
  stage = "matches";
  const corrections = args.matches === undefined ? [] : await readJson(args.matches);
  stage = "connection";
  const { book, measurement } = await guided(args.workspace, args.study);
  const report = markdown(compare(refs, book, measurement, corrections));
  stage = "destination";
  await save(file, report);
  console.log("Informe privado escrito.");
} catch (e) {
  // Never echo input, paths, database errors or a connection string.
  console.error(messages[Object.hasOwn(messages, e.message) ? e.message : stage]);
  process.exitCode = 1;
}
