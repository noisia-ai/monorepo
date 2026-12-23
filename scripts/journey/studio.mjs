import { validateRuntime } from "../../infrastructure/db/runtime-environment.mjs";
import { createRequire } from "node:module";
import { resolve, join, relative } from "node:path";
import { access, readFile, readdir, cp, mkdir, writeFile, symlink } from "node:fs/promises";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID,randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export const signingBytes=randomBytes(32);
const studio = resolve("apps/studio");
const here = resolve("scripts/journey");
const next = createRequire(join(studio, "package.json")).resolve("next/dist/bin/next");

function command(dir, port, args, stories = false) {
  const origin = "http://127.0.0.1:" + port;
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH??join(process.env.HOME,".cache/ms-playwright"),
    NOISIA_STUDY_CAP_MICRO_USD:"1",
    NOISIA_STUDY_XL_CAP_MICRO_USD:"1",
    NOISIA_STUDY_XL_INPUT_USD_PER_MTOK:"5",
    NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK:"25",
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_SSL: "false",
    REDIS_URL: process.env.REDIS_URL,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: randomUUID(),
    NOISIA_QUERY_ENGINE_QUEUE_NAME: "journey-imports",
    NOISIA_CONVERSATIONAL_ONBOARDING: "true",
    NOISIA_AGENT_TOOLS_ENABLED: "true",
    NOISIA_STUDY_AGENT_ENABLED: String(stories),
    NOISIA_AGENT_STUDIES_ENABLED:"true",
    NOISIA_AGENT_WEBHOOK_ENABLED:"true",
    ANTHROPIC_WEBHOOK_SIGNING_KEY:"whsec_"+signingBytes.toString("base64"),
    NOISIA_AGENT_ENABLED: "true",
    NOISIA_AGENT_INSIGHTS_ENABLED: "true",
    NOISIA_AGENT_BRIEF_ENABLED: "true",
    NOISIA_AGENT_SOURCES_ENABLED: "true",
    NOISIA_DATA_OS_ENABLED: "true",
    NOISIA_DATA_OS_SERVING_ENABLED: "true",
    NOISIA_SIGNAL_WORKSPACE_API_ENABLED: "true",
    NOISIA_SIGNAL_LISTENING_ENABLED: "true",
    ...(process.env.JOURNEY_MODE!=="journey" && stories ? { NOISIA_STUDY_REVIEWER_CAP_MICRO_USD:"5000000" } : {}),
    NOISIA_CONNECTOR_TRAFFIC_ENABLED: String(["chromium","webkit"].includes(process.env.JOURNEY_MODE)),
    NOISIA_CONNECTORS_ENABLED: "true",
    NOISIA_AGENT_BUDGET_CENTS: "25",
    ...Object.fromEntries(["alta","brief","fuentes","analista","estudio","cliente","redactor"].flatMap(name=>[
      ["NOISIA_AGENT_"+name.toUpperCase()+"_ID","fixture-"+name],
      ["NOISIA_AGENT_"+name.toUpperCase()+"_VERSION","7"]
    ])),
    NOISIA_AGENT_ENVIRONMENT_ID: "local",

    ANTHROPIC_API_KEY: randomUUID(),
    KINDE_ISSUER_URL: "https://identity.example.invalid",
    KINDE_SITE_URL: origin,
    KINDE_CLIENT_ID: "local",
    KINDE_CLIENT_SECRET: randomUUID(),
    KINDE_POST_LOGIN_REDIRECT_URL: origin + "/auth/continue",
    KINDE_POST_LOGOUT_REDIRECT_URL: origin,
    KINDE_POST_LOGIN_ALLOWED_URL_REGEX: "^http://127[.]0[.]0[.]1:" + port + "/",
  };
  // Fail before the isolated build if a required synthetic setting is missing.
  validateRuntime("studio", env);
  return spawn(
    process.execPath,
    ["--max-old-space-size=6144", "--require", join(here, "offline.cjs"), next, ...args],
    { cwd: dir, env, stdio: "inherit" },
  );
}

export async function build(dir) {
  await mkdir(dir, { recursive: true });
  for (const file of [
    "src",
    "messages",
    "postcss.config.mjs",
    "tsconfig.json",
    "package.json",
    "next.config.mjs",
  ]) {
    await cp(join(studio, file), join(dir, file === "next.config.mjs" ? "app.config.mjs" : file), {
      recursive: true,
      filter(source) {
        // Keep production layouts, actions, readers and UI. Limit compilation to the route families exercised.
        const path = relative(join(studio, "src/app"), source);
        if (path.endsWith("/page.tsx"))
          return /^(?:\(app\)\/(?:new\/brand|brief-review|brands|settings\/noisia\/(?:usage\/)?page\.tsx$)|\(app-(?:brand|workspace)\)\/brands\/\[slug\]\/(?:page|boards|briefs|sources|studies|listening|settings\/(?:topics|operations)))/.test(
            path,
          );
        if(path==="messages/[locale]/route.ts")return true;
        if (path.endsWith("/route.ts"))
          return /^api\/(?:agents\/webhook\/|onboarding\/|brands\/\[id\]\/engagements\/|data-os\/signal\/\[workspaceId\]\/(?:labeling\/settings|labeling|topics|governed-views|brand-context\/processing-quote|memberships|topic-evaluation|study-stance|corpus|sources|releases|facets|triggers-barriers|admin-mentions|acquisition-plan|manual-import|workspace-imports|imports|topics-narratives|listening|engagements|studies|mentions|mention-attributes|brand-monitoring)\/)/.test(
            path,
          );
        return true;
      },
    });
  }
  // A missing clock or analysis route silently freezes the progress panel in the browser.
  for (const reader of ["topics/timings", "topics/analysis", "topics/analysis/incremental-quote", "labeling", "study-stance", "brand-context/processing-quote"])
    await access(join(dir, "src/app/api/data-os/signal/[workspaceId]", reader, "route.ts"));
  for (const file of ["node_modules", "public", "study-kit"])
    await symlink(join(studio, file), join(dir, file), "dir");
  const aliases = {
    "@kinde-oss/kinde-auth-nextjs/server$": join(here, "identity.mjs"),
    "@anthropic-ai/sdk$": join(here, "agent.mjs"),
  };
  await writeFile(
    join(dir, "next.config.mjs"),
    `import config from "./app.config.mjs";
    export default async function journeyConfig(phase, context){
    const app=typeof config==="function"?await config(phase,context):config;
    // The loopback server streams the RSC payload directly to both browsers.
    // Avoid an extra gzip buffer during the small status and draft refreshes.
    return {...app,compress:false,devIndicators:false,experimental:{...app.experimental,cpus:2,webpackBuildWorker:true,webpackMemoryOptimizations:true},
      typescript:{ignoreBuildErrors:true},eslint:{ignoreDuringBuilds:true},
      webpack(config,options){
        config=app.webpack?.(config,options)??config;
        Object.assign(config.resolve.alias,${JSON.stringify(aliases)});
        config.optimization.minimize=false;
        config.devtool=false;
        return config;
      }};
    }`,
  );
  const [code] = await once(command(dir, 3001, ["build"]), "exit");
  if(code===0){
    const chunks=join(dir,".next/static/chunks");
    const sentinels=new Set();
    function collect(node){
      if(typeof node==="string"){
        if(node.length>=48)sentinels.add(node);
      }else Object.values(node).forEach(collect);
    }
    for(const locale of ["en-US","es-MX"]){
      const dictionary=JSON.parse(await readFile(join(dir,"messages",locale+".json"),"utf8"));
      collect(dictionary.AdminWorkspace.topics.analysis);
      collect(dictionary.AdminWorkspace.data.acquisition.generation);
      collect(dictionary.StudyLabeling);
    }
    if(sentinels.size<40)throw Error("missing team sentinels");
    for(const path of await readdir(chunks,{recursive:true})){
      if(!path.endsWith(".js"))continue;
      const text=await readFile(join(chunks,path),"utf8");
      if([...sentinels].some(word=>text.includes(word)))throw Error("team catalog in public asset");
    }
  }
  if (code !== 0) throw Error("journey_studio_build_failed");
}

export async function start(dir, port, stories = false) {
  const proc = command(dir, port, ["start", "--hostname", "127.0.0.1", "--port", String(port)], stories);
  try {
    for (let i = 0; i < 120 && proc.exitCode === null; i++) {
      try {
        await fetch("http://127.0.0.1:" + port + "/favicon.ico");
        return proc;
      } catch {
        await delay(250);
      }
    }
    throw Error("journey_studio_start_failed");
  } catch (error) {
    proc.kill();
    throw error;
  }
}
