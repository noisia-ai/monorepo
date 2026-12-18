import { openUnits, sealUnits } from "../api/operation-quote";
import { screenCommand, validWorkspaceTopicEditorialViewV1, type WorkspaceTopicEditorialViewV1 } from "./workspace-topic-editorial-contract";

export function editorialScreen(view: Omit<WorkspaceTopicEditorialViewV1,"status"> & {status:string}, actor: string) {
  const {workspace_id:workspace,numeric_execution_id:numeric,quote,execution}=view;
  // Validate the full ledger invariants before reducing to the browser contract.
  if(!validWorkspaceTopicEditorialViewV1(view,workspace,numeric)) throw Error("invalid_view");
  return {...view,
    quote: quote && {reference:quote.reference,expires_at:quote.expires_at,group_count:quote.group_count,
      screening_count:quote.screening_count,global_count:quote.global_count,
      limit_reference:sealUnits({actor,workspace,action:"editorial",basis:[numeric,quote.reference]},quote.maximum_micro_usd)},
    execution: execution && {execution_id:execution.execution_id,status:execution.status,
      completed_screening_count:execution.completed_screening_count,expected_screening_count:execution.expected_screening_count}
  };
}

export function editorialCommand(actor:string,workspace:string,input:unknown) {
  const command=screenCommand(input);
  if(command?.action!=="authorize_editorial")return command;
  const {limit_reference,...body}=command;
  return {...body,confirmed_maximum_micro_usd: openUnits({
    actor,workspace,action:"editorial",basis:[body.numeric_execution_id,body.quote_reference]
  },limit_reference)};
}
