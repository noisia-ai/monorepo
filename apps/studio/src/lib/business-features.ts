import {businessFeature,type Feature} from "@noisia/db/noisia-features";

export function deployed(env:Record<string,string|undefined> = process.env) {
  const tools=env.NOISIA_AGENT_TOOLS_ENABLED==="true";
  return {
    onboarding:tools && env.NOISIA_AGENT_ENABLED==="true" && env.NOISIA_CONVERSATIONAL_ONBOARDING==="true",
    questions:tools && env.NOISIA_AGENT_INSIGHTS_ENABLED==="true",
    studies:env.NOISIA_SIGNAL_LISTENING_ENABLED==="true",
    search:env.NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED==="true" && Boolean(env.VOYAGE_API_KEY?.trim()),
    connectors:env.NOISIA_CONNECTORS_ENABLED==="true"
  };
}

export async function featureEnabled(feature:Feature, organization:string|null,
  read=async (key:Feature,org:string|null)=>businessFeature((await import("./db")).pool,key,org),
  env:Record<string,string|undefined>=process.env) {
  return deployed(env)[feature] && await read(feature,organization);
}

export function canConfigure(user:{primaryRole:string;userType:string;status:string}) {
  return user.status==="active" && user.userType==="noisia_internal" && user.primaryRole==="noisia_admin";
}
