import type {AbstractIntlMessages} from "next-intl";

// Keep processing, admissions, diagnostics and provider copy on the team side.
// Some shared forms carry optional internal actions, so also project leaves.
const shared=new Set([
  "ImportReceipts","TopicsV4","Controls","Unauthorized","Nav","Session","StudioHome","Brands",
  "BrandOs","BrandDetail","BrandEdit","CompetitorManager","KnowledgeBaseManager","SignalV2",
  "ClientBrandContextProcessing","ClientProcessing","ClientWorkspaceEntry","Mfp","StudyPages","Studies",
  "App","BriefReview","Briefs","BrandAccess","ConversationExport","StudyExample","BrandQuestions","UiSystem",
]);
const sharedAdmin=new Set(["a11y","actions","loading","topbar","navigation","context","feedback","states","brands","brandOs","topics","data","settings"]);
const internal=/^(?:analysis|clock|admission|processingPolicy|quality|usage|debug|diagnostics|pricing|internal|providerSettings|billing|coverage|quote|caps?)$|micro_?usd|(?:cost|budget|spending|ceiling|tokens|prompt|kappa|estimated|sampleSize|runId|executionId)/iu;
const sensitive=/\b(?:USD|Claude|Anthropic|Voyage|TypeSafe|JEV|tokens?|prompt|presupuesto|costos?|costes?|costs?|budget|pricing|spending|sample size|muestra interna|cobertura interna|internal coverage|run id|id de ejecución|funnel|embudo|kappa|procesad[oa]s? internamente)\b|κ/iu;

export function readerMessages(messages:AbstractIntlMessages):AbstractIntlMessages {
  function select(node:AbstractIntlMessages,depth:number):AbstractIntlMessages {
    const result:AbstractIntlMessages={};
    for(const [key,value] of Object.entries(node)){
      if(depth===0 && key==="AdminWorkspace"){
        if(typeof value!=="string")result[key]=select(value,1);
        continue;
      }
      if((depth===0 && !shared.has(key)) || (depth===1 && !sharedAdmin.has(key)) || internal.test(key))continue;
      if(typeof value==="string"){
        if(!sensitive.test(value))result[key]=value;
      }else result[key]=select(value,2);
    }
    return result;
  }
  return select(messages,0);
}
