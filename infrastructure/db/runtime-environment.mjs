// Shared by Next's production-server phase and the worker entry point. Never
// include inputs, failed values or provider exceptions in this report.
export function runtimeRequirements(service, env, activeProviders=[]) {
  if (!["studio","worker"].includes(service)) throw Error("unknown_runtime_service");
  const groups=[];
  const on=(...keys)=>keys.every(key=>env[key]==="true");
  const requireGroup=(feature,...names)=>groups.push({feature,names});
  requireGroup("database","DATABASE_URL");
  requireGroup("queues","REDIS_URL");
  if (service==="studio") {
    requireGroup("identity","KINDE_CLIENT_ID","KINDE_CLIENT_SECRET","KINDE_ISSUER_URL","KINDE_SITE_URL",
      "KINDE_POST_LOGIN_REDIRECT_URL","KINDE_POST_LOGOUT_REDIRECT_URL");
    // Studio also supports creating the invitation without email.
    if (env.RESEND_API_KEY?.trim()) requireGroup("invitations","RESEND_API_KEY");
    if (on("NOISIA_AGENT_TOOLS_ENABLED","NOISIA_AGENT_ENABLED")) {
      requireGroup("managed-agent","ANTHROPIC_API_KEY","NOISIA_AGENT_ENVIRONMENT_ID","NOISIA_AGENT_BUDGET_CENTS");
      const profile=name=>requireGroup("agent-"+name,"NOISIA_AGENT_"+name+"_ID","NOISIA_AGENT_"+name+"_VERSION");
      profile("ALTA");
      if (on("NOISIA_AGENT_BRIEF_ENABLED")) profile("BRIEF");
      if (on("NOISIA_AGENT_INSIGHTS_ENABLED")) profile("ANALISTA");
      if (on("NOISIA_AGENT_STUDIES_ENABLED")) profile("ESTUDIO");
      if (on("NOISIA_AGENT_INSIGHTS_ENABLED") || on("NOISIA_AGENT_STUDIES_ENABLED")) profile("CLIENTE");
      if (on("NOISIA_AGENT_BRIEF_ENABLED","NOISIA_AGENT_SOURCES_ENABLED","NOISIA_CONNECTORS_ENABLED")) profile("FUENTES");
    }
    if (on("NOISIA_AGENT_TOOLS_ENABLED","NOISIA_AGENT_INSIGHTS_ENABLED"))
      requireGroup("brand-questions","ANTHROPIC_API_KEY");
  } else {
    if (on("NOISIA_CONNECTORS_ENABLED","NOISIA_CONNECTOR_TRAFFIC_ENABLED")) {
      requireGroup("connector-traffic","NOISIA_CONNECTOR_QUEUE_NAMESPACE",
        ...(activeProviders.includes("monid") ? ["MONID_API_KEY"] : []),
        ...(activeProviders.includes("sentione") ? ["SENTIONE_FREE_API_KEY"] : []));
    }
    if (on("NOISIA_ENGINE_RUNTIME_ENABLED","NOISIA_ENGINE_LLM_ENABLED") && !on("ENGINE_DISABLE_LLM_CODING"))
      requireGroup("engine","ANTHROPIC_API_KEY");
    if (on("NOISIA_WORKSPACE_INTERPRETATION_ENABLED"))
      requireGroup("interpretation",env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY?.trim()
        ? "NOISIA_MASS_LABELING_ANTHROPIC_API_KEY" : "ANTHROPIC_API_KEY");
    if (on("NOISIA_MONITORING_INSIGHTS_ENABLED"))
      requireGroup("monitoring","NOISIA_MONITORING_INSIGHTS_ANTHROPIC_API_KEY");
    if (on("NOISIA_JEV_PROVIDER_ENABLED"))
      requireGroup("classifier","TYPESAFE_API_KEY");
  }
  if (on("NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED"))
    requireGroup(service==="studio"?"semantic-search":"embeddings","VOYAGE_API_KEY");
  if (env.SUPABASE_URL || env.SUPABASE_SERVICE_ROLE_KEY)
    requireGroup("storage","SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY");
  return groups;
}

export function validateRuntime(service, env, activeProviders=[]) {
  const groups=runtimeRequirements(service,env,activeProviders);
  const errors=[];
  const required=new Set(groups.flatMap(group=>group.names));
  for (const {feature,names} of groups) {
    const missing=names.filter(name=>!env[name]?.trim());
    if (missing.length) errors.push(feature+" missing "+missing.join(", "));
  }
  if (required.has("NOISIA_AGENT_BUDGET_CENTS")) {
    const ids=["ALTA","BRIEF","ANALISTA","ESTUDIO","CLIENTE","FUENTES","REDACTOR"].map(name=>"NOISIA_AGENT_"+name+"_ID");
    for (const name of ids) {
      const id=env[name]?.trim();
      if (required.has(name) && id && ids.some(other=>other!==name && env[other]?.trim()===id))
        errors.push("managed-agent duplicate "+name);
    }
    // Same minimum as the intent reserve in study-intent.ts plus one cent.
    const minimum=required.has("NOISIA_AGENT_ESTUDIO_ID") || required.has("NOISIA_AGENT_ANALISTA_ID") ? 4 : 1;
    for (const name of required) {
      if (!name.endsWith("_VERSION") && name!=="NOISIA_AGENT_BUDGET_CENTS") continue;
      const n=Number(env[name]);
      if (env[name]?.trim() && (!Number.isSafeInteger(n) || n<1 || (name.endsWith("CENTS") && (n<minimum || n>10000))))
        errors.push("managed-agent invalid "+name);
    }
    if (env.NOISIA_AGENT_MODEL && env.NOISIA_AGENT_MODEL!=="claude-sonnet-5-5")
      errors.push("managed-agent invalid NOISIA_AGENT_MODEL");
  }
  if (service==="studio" && env.KINDE_POST_LOGIN_ALLOWED_URL_REGEX?.trim()) {
    try { new RegExp(env.KINDE_POST_LOGIN_ALLOWED_URL_REGEX); }
    catch { errors.push("identity invalid KINDE_POST_LOGIN_ALLOWED_URL_REGEX"); }
  }
  if (env.NOISIA_SIGNAL_LISTENING_ENABLED==="true") for (const name of ["NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK","NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK"]) {
    if (env[name]!==undefined && !(Number.isFinite(Number(env[name])) && Number(env[name])>0))
      errors.push("study-author invalid "+name);
  }
  if (errors.length) throw Error("Invalid "+service+" environment. "+errors.join(" | "));
  return groups;
}

export function checkStartup(service,env) {
  const groups=validateRuntime(service,env);
  console.info("Required settings for "+service,groups.map(({feature,names})=>feature+" ["+names.join(", ")+"]").join(" | "));
}

// After the static check and before any consumer starts. Only read provider
// names, never account identifiers, fingerprints, balances or credentials.
export async function checkConnectorStartup(env,database) {
  if (env.NOISIA_CONNECTORS_ENABLED!=="true" || env.NOISIA_CONNECTOR_TRAFFIC_ENABLED!=="true") return false;
  let providers;
  try {
    const result=await database.query(
      "SELECT DISTINCT provider FROM public.signal_connector_accounts WHERE active AND provider IN ('monid','sentione')");
    providers=result.rows.map(row=>row.provider);
  } catch {
    throw Error("Cannot check active connector providers");
  }
  const groups=validateRuntime("worker",env,providers);
  const names=groups.find(group=>group.feature==="connector-traffic").names;
  console.info("Required connector settings ["+names.join(", ")+"]");
  return providers.length>0 || Boolean(env.MONID_API_KEY?.trim() || env.SENTIONE_FREE_API_KEY?.trim());
}
