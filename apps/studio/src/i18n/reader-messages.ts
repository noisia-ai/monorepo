import type {AbstractIntlMessages} from "next-intl";

// Keep processing, admissions, diagnostics and provider copy on the team side.
// Some shared forms carry optional internal actions, so also project leaves.
const shared=new Set([
  "ImportReceipts","TopicsV4","Controls","Unauthorized","Nav","Session","StudioHome","Brands",
  "BrandOs","BrandDetail","BrandEdit","CompetitorManager","KnowledgeBaseManager","SignalV2",
  "ClientWorkspaceEntry","Mfp","StudyPages","Studies",
  "App","BriefReview","Briefs","BrandAccess","ConversationExport","StudyExample","BrandQuestions","UiSystem",
]);
const sharedAdmin=new Set(["a11y","actions","loading","topbar","navigation","context","feedback","states","brands","brandOs","topics","data","settings"]);
const teamSections=new Set([
  "BrandOs.form.aiErrors","AdminWorkspace.brandOs.semanticContext","AdminWorkspace.brandOs.topicEvaluation",
  "AdminWorkspace.brandOs.fullEvidenceTopicEvaluation","AdminWorkspace.brandOs.fullEvidenceTopicCandidates",
  "AdminWorkspace.topics.preparation","AdminWorkspace.topics.definedInterestDecision","AdminWorkspace.topics.advanced",
  "AdminWorkspace.data.corpusPreparation","AdminWorkspace.data.acquisition.generation","AdminWorkspace.data.preparation",
  "AdminWorkspace.data.discoveryReview","SignalV2.topicsNarratives.partial","Studies.stopped","Mfp.exceptions",
  "SignalV2.workspaceTopics.pendingCoverage","SignalV2.workspaceTopics.unresolvedCoverage",
]);
const internal=/^(?:analysis|clock|admission|processingPolicy|quality|usage|debug|diagnostics|pricing|internal|providerSettings|consolidation|executionErrors|computation|semanticReview|governance|advancedPreparation|corpusEmbeddings|billing|coverage|quote|caps?)$|micro_?usd|(?:cost|budget|spending|ceiling|tokens|prompt|kappa|estimate|sampleSize|sampleMeta|runId|executionId|hard_?cap|priceMissing|provider_balance|teamBase|quoteLabel)/iu;
const sensitive=/\b(?:USD|Claude|Anthropic|Voyage|TypeSafe|JEV|tokens?|prompt|presupuesto|costos?|costes?|costs?|budget|pricing|spending|sample size|muestra interna|cobertura interna|internal coverage|run id|id de ejecución|funnel|embudo|kappa|procesad[oa]s? internamente)\b|κ|\{(?:processed|analyzed|eligible|classified|spent|reserved|sample|price)\b|\b(?:reservations?|reserva temporal|tope|topes|saldo diario|cap|provider|proveedor|quoted|cotización)\b/iu;

export function readerMessages(messages:AbstractIntlMessages):AbstractIntlMessages {
  function select(node:AbstractIntlMessages,depth:number,path=""):AbstractIntlMessages {
    const result:AbstractIntlMessages={};
    for(const [key,value] of Object.entries(node)){
      if(depth===0 && key==="Listening"){
        if(typeof value!=="string")result[key]=select({map:value.map!,metrics:value.metrics!},2,key);
        continue;
      }
      if(depth===0 && key==="AdminWorkspace"){
        if(typeof value!=="string")result[key]=select(value,1,key);
        continue;
      }
      // These labels describe the collection window and the consequences of
      // a bad decision in the brief. They carry no operational measures.
      const field=path?path+"."+key:key;
      const sharedLabel=["SignalV2.dataScope.coverage","SignalV2.triggersBarriers.dataScope.coverage",
        "SignalV2.coverage","Briefs.fields.cost_of_error"].includes(field);
      if(teamSections.has(field) || (depth===0 && !shared.has(key)) || (depth===1 && !sharedAdmin.has(key)) || (!sharedLabel && internal.test(key)))continue;
      if(typeof value==="string"){
        if(!sensitive.test(value))result[key]=value;
      }else result[key]=select(value,2,field);
    }
    return result;
  }
  return select(messages,0);
}
