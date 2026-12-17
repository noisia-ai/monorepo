import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { profiles, cases } from "./conversaciones.mjs";
import { limit } from "./conversacion/ledger.mjs";

// Never inherit database, service, proxy, SDK logging or environment override settings.
try {
  const { values } = parseArgs({ options: { real: { type: "boolean" }, tope: { type: "string" } } });
  if (
    process.argv.slice(2).filter((x) => /^--tope(?:=|$)/u.test(x)).length > 1 ||
    (values.real && (!values.tope || !process.env.ANTHROPIC_API_KEY?.trim()))
  )
    throw Error();
  const max = limit(values.tope ?? "15");
  if (cases().length !== 10 * profiles.length) throw Error();
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("./conversacion/run.mjs", import.meta.url)),
      ...(values.real ? ["--real", "--tope", values.tope] : ["--tope", values.tope ?? "15"]),
    ],
    {
      cwd: fileURLToPath(new URL("../../apps/studio/", import.meta.url)),
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "test",
        NOISIA_AGENT_ENABLED: "true",
        NOISIA_AGENT_TOOLS_ENABLED: "true",
        NOISIA_AGENT_BRIEF_ENABLED: "true",
        NOISIA_AGENT_STUDIES_ENABLED: "true",
        NOISIA_AGENT_INSIGHTS_ENABLED: "true",
        ...(values.real ? { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } : {}),
        EVAL_MAX_MICRO: String(max),
      },
      stdio: "inherit",
    },
  );
  process.exitCode = result.status ?? 1;
} catch {
  console.error(
    "Uso: node scripts/eval/ejecutar-conversaciones.mjs [--tope 15] [--real --tope 15 con ANTHROPIC_API_KEY]",
  );
  process.exitCode = 2;
}
