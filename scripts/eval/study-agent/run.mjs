import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { resolve } from "node:path";

export const microUsd = (value) => Math.round(Number(value) * 1_000_000);
async function main() {
  const { values } = parseArgs({
    strict: true,
    options: {
      simulated: { type: "boolean" },
      real: { type: "boolean" },
      study: { type: "string" },
      "cap-usd": { type: "string" },
    },
  });
  const cap = microUsd(values["cap-usd"]);
  if (
    values.real &&
    (values.simulated ||
      !values.study ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(values.study) ||
      !Number.isSafeInteger(cap) ||
      cap <= 0)
  )
    throw Error();
  if (!values.real && (values.study || values["cap-usd"])) throw Error();
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  process.chdir(resolve(root, "apps/studio"));
  // real() and the style store also use dynamic imports. The scoped CJS
  // loader alone resolves the simulation but misses those modules on Node 20.
  await import("tsx");
  const runner = createRequire(resolve(process.cwd(), "package.json"))("./src/lib/study-agent/eval.ts");
  const result = values.real ? await runner.real(root, values.study, cap) : await runner.simulated();
  console.log(JSON.stringify(result));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch(() => {
    console.error(
      "Evaluación detenida. Revisa el modo, el estudio, los permisos y el tope. Uso: --simulated o --real --study <id> --cap-usd <n>.",
    );
    process.exitCode = 1;
  });
