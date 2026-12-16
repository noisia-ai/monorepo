// Shared by Next's production-server phase and the worker entry point. Never
// include inputs, failed values or provider exceptions in this report.
export function runtimeRequirements(service, env) {
  if (!["studio","worker"].includes(service)) throw Error("unknown_runtime_service");
  const groups=[];
  const on=(...keys)=>keys.every(key=>env[key]==="true");
  const requireGroup=(feature,...names)=>groups.push({feature,names});
  requireGroup("database","DATABASE_URL");
  requireGroup("queues","REDIS_URL");
  if (service==="studio") {
    requireGroup("identity","KINDE_CLIENT_ID","KINDE_CLIENT_SECRET","KINDE_ISSUER_URL","KINDE_SITE_URL",
      "KINDE_POST_LOGIN_ALLOWED_URL_REGEX","KINDE_POST_LOGIN_REDIRECT_URL","KINDE_POST_LOGOUT_REDIRECT_URL");
    // Studio also supports creating the invitation without email.
    if (env.RESEND_API_KEY?.trim()) requireGroup("invitations","RESEND_API_KEY");
    if (on("NOISIA_AGENT_TOOLS_ENABLED","NOISIA_AGENT_ENABLED")) {
      requireGroup("managed-agent","ANTHROPIC_API_KEY","NOISIA_AGENT_ID","NOISIA_AGENT_ENVIRONMENT_ID",
        "NOISIA_AGENT_VERSION","NOISIA_AGENT_BUDGET_CENTS");
    }
    if (on("NOISIA_AGENT_TOOLS_ENABLED","NOISIA_AGENT_INSIGHTS_ENABLED"))
      requireGroup("brand-questions","ANTHROPIC_API_KEY");
  } else {
    if (on("NOISIA_CONNECTORS_ENABLED","NOISIA_CONNECTOR_TRAFFIC_ENABLED"))
      requireGroup("connector-traffic","NOISIA_CONNECTOR_QUEUE_NAMESPACE","SENTIONE_FREE_API_KEY");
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

export function validateRuntime(service, env) {
  const groups=runtimeRequirements(service,env);
  const errors=[];
  const required=new Set(groups.flatMap(group=>group.names));
  for (const {feature,names} of groups) {
    const missing=names.filter(name=>!env[name]?.trim());
    if (missing.length) errors.push(feature+" missing "+missing.join(", "));
  }
  if (required.has("NOISIA_AGENT_VERSION")) {
    for (const name of ["NOISIA_AGENT_VERSION","NOISIA_AGENT_BUDGET_CENTS"]) {
      const n=Number(env[name]);
      if (env[name]?.trim() && (!Number.isSafeInteger(n) || n<1 || (name.endsWith("CENTS") && n>10000)))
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
