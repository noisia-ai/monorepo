// Synthetic records only. Used by the ephemeral Next app, never by a Studio build.
const workspace = {id:"workspace",slug:"demo",name:"Demo",status:"active",timezone:"UTC",
  subject:{type:"brand",id:"brand"},corpora:[]};
const brand = {id:"brand",organizationId:"organization",slug:"demo",name:"Demo",workspace};
const session = {appUser:{id:"actor",primaryRole:"insights_manager",userType:"noisia_internal",email:"test@example.invalid"}};
export const requireBrandAccess = async () => {
  const {buildAppNavigation}=await import("../apps/studio/src/lib/navigation/app-navigation");
  return {brand,session,navigation:buildAppNavigation({brand,role:session.appUser.primaryRole})};
};
export const requireBrandSection = requireBrandAccess;
export const requirePortalUser = async () => session;
export const resolveSignalWorkspaceForUser = async () => workspace;
export const listSignalWorkspaceOptionsForUser = async () => [];
export const loadSignalStrategicReleasesV1 = async () => ({history:[]});
export const allowImportedSignalFallbackV1 = () => false;
export const pool = {};
export const ingestionTeam = (actor,organization) => actor.primaryRole==="insights_manager" && organization===brand.organizationId;
export const ingestionAlert = async (db,scope) => {
  if(db!==pool || scope.actor!==session.appUser.id || scope.brand!==brand.id || scope.organization!==brand.organizationId) unavailable();
  return false;
};
export class BrandEngagementError extends Error {}
export const listBrandEngagementsV1 = async () => [];
export const listeningBounds = async () => ({date_from:"2026-01-01",date_to:"2026-11-29"});
export const resolveSignalComparisonV1 = () => ({mode:"none",date_range:null});
export const setUserLocaleAction = async () => {};
export const loadNativeSignalTopicsPageV1 = async () => ({overview:{
  contract_version:"signal-workspace-topics-serving-v1",source:"workspace_computed",
  workspace_id:"workspace",scope_digest:"synthetic",is_current:true,filters:{date_from:"2026-08-31",date_to:"2026-11-29"},
  denominator:1,available_dates:await listeningBounds(),terms:[],series:[],limitations:[],coverage:{noise:null},
  population_segments:{}
}});
export const loadNativeSignalMentionsV1 = async () => ({
  contract_version:"signal-backend-v1",metric_key:"mention.volume",filters_hash:"scope",total_count:0,records:[],
  page:{limit:50,offset:0,next_cursor:null,next_offset:null},
  filter:{contract_version:"signal-backend-v1",date_range:{start:"2026-08-31",end:"2026-11-29"},
    timezone:"UTC",granularity:"day",dimensions:{}},comparison:resolveSignalComparisonV1(),
  native:{workspace_id:"workspace",generation_id:"generation",scope_digest:"scope",is_current:true,
    available_dates:await listeningBounds(),filters:{date_from:null,date_to:null,search_query:null,platforms:[]},
    sort_direction:"desc",metric_denominator:0}
});

// Fail visibly if a new reader reaches an unmodelled boundary.
function unavailable(){throw new Error("Unexpected data source in offline navigation test");}
export {
  unavailable as askBrand,
  unavailable as AgentContinuation,
  unavailable as SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY,
  unavailable as SignalBackendContractError,
  unavailable as buildSignalMentionReadPredicateV1,
  unavailable as buildSignalOperationalMentionReadPredicateV1,
  unavailable as buildSignalPopulationMentionReadPredicateV1,
  unavailable as canonicalSignalFilterQueryV1,
  unavailable as finalizeSignalModuleServingScopeV1,
  unavailable as getSignalOutputForUser,
  unavailable as loadClientBrandWorkspaceEntryV1,
  unavailable as loadInitialSignalMonitoringV1,
  unavailable as loadSignalBootstrapV1,
  unavailable as loadSignalBreakdownV1,
  unavailable as loadSignalClientEvidenceAccessV1,
  unavailable as loadSignalClientSettingsV1,
  unavailable as loadSignalMentionByIdV1,
  unavailable as loadSignalMentionsV1,
  unavailable as loadSignalSeriesV1,
  unavailable as loadSignalTopicsNarrativesOverviewV1,
  unavailable as loadSignalTriggersBarriersOverviewV2,
  unavailable as loadSignalWorkspaceHomeV1,
  unavailable as normalizeSignalClientGovernedViewKeyV1,
  unavailable as parseSignalAnalyticsQueryParamsV1,
  unavailable as requireSignalOperationalReadScopeV1,
  unavailable as resolveLegacyOutputSignalWorkspaceForUser,
  unavailable as resolveSignalClientEvidenceServingScopeV1,
  unavailable as resolveSignalModuleServingScopeV1,
  unavailable as resolveSignalTopicCatalogServingScopeV1,
  unavailable as signalFiltersHashV1,
  unavailable as signalMonthlyInsightCandidateHashV1,
  unavailable as signalOperationalReadMode,
  unavailable as validateSignalMonthlyInsightEditorialV1
};
