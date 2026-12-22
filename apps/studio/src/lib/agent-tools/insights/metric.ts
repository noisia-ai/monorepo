import {runStudyDataTool} from "../../study-data/run";
import type {StudyDataContext} from "../../study-data/scope";
import {datasetSchema} from "../../study-spec/dataset";
import type {DataToolName} from "../../study-spec/tools";

export async function analystMetric(tool:DataToolName,input:unknown,ctx:StudyDataContext){
  const packet=await runStudyDataTool(tool,input,ctx);
  return datasetSchema.parse(packet);
}
