import type {PoolClient} from "pg";
import {massLabelingConfigurationV2,massLabelingFixedRequestCharactersV2,MASS_LABELING_ESTIMATE_V2,type MassLabelingConfigurationV2} from "@noisia/query-engine";
import {SignalLabelingError} from "./signal-labeling-runs";

/**
 * The same estimate is shown before admission and sealed on the run. It counts what a pass sends: for every mention
 * the fixed part of its request, and of the size kept for the map (text and whole packets of candidates) the share
 * that is sent. Both figures and the passes they were measured on are with `MASS_LABELING_ESTIMATE_V2`. `characters`
 * is the size kept for the map, as before.
 */
export function estimateMassLabelingProductV2(input:{roots:number;characters:number},configuration:MassLabelingConfigurationV2){
  const config=massLabelingConfigurationV2(configuration);
  if(!Number.isSafeInteger(input.roots)||input.roots<0||!Number.isSafeInteger(input.characters)||input.characters<0)
    throw new SignalLabelingError("mass_labeling_quote_invalid",409);
  const sent=input.roots*massLabelingFixedRequestCharactersV2(config)+input.characters*MASS_LABELING_ESTIMATE_V2.sent_share_of_kept_characters;
  return Math.ceil(sent/MASS_LABELING_ESTIMATE_V2.characters_per_token*.042);
}

/** How many mentions of the map have no result: what a pass would ask. Counted on the indexes, without opening a text. */
export async function countMassLabelingPendingV1(client:Pick<PoolClient,"query">,args:{workspace_id:string;map_id:string}){
  return (await client.query<{roots:number}>(`SELECT count(*)::int roots FROM signal_mass_labeling_items item
    WHERE item.workspace_id=$1 AND item.map_id=$2
      AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_results result WHERE result.map_id=item.map_id AND result.root_id=item.root_id)`,
    [args.workspace_id,args.map_id])).rows[0]!.roots;
}

/** What a pass would ask on this map today: the mentions that have no result, and the size of what is sent for them.
 * On a first map that nobody classified it is every mention. On a map that extends another it is what the load
 * brought, plus any mention whose earlier classification ended in an error.
 *
 * The size of a map's mentions is kept when they are written (of all of them on a first map, of the ones a load brought
 * on an extended one). While the mentions without a result are as many as that, it is their size, and it is read from
 * there: measuring it again opens the candidates of every one of them, more than a gigabyte for a real load, on every
 * read of the screen that shows the estimate. Only when the two differ (part of the map is classified, or a kept
 * mention is asked again) is it measured. */
export async function loadMassLabelingPendingInputV1(client:Pick<PoolClient,"query">,args:{workspace_id:string;map_id:string}){
  const roots=await countMassLabelingPendingV1(client,args);
  const kept=(await client.query<{roots:number;characters:string}>(`SELECT root_count roots,input_characters::text characters
    FROM signal_mass_labeling_product_estimates WHERE workspace_id=$1 AND map_id=$2`,[args.workspace_id,args.map_id])).rows[0];
  if(kept&&kept.roots===roots)return {roots,characters:Number(kept.characters)};
  if(roots===0)return {roots,characters:0};
  const row=(await client.query<{characters:string}>(`SELECT COALESCE(sum(length(item.text)+length(item.candidates::text)),0)::text characters
    FROM signal_mass_labeling_items item WHERE item.workspace_id=$1 AND item.map_id=$2
      AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_results result WHERE result.map_id=item.map_id AND result.root_id=item.root_id)`,
    [args.workspace_id,args.map_id])).rows[0]!;
  return {roots,characters:Number(row.characters)};
}

/** Inputs and candidate packets are immutable, so only their aggregate size is cached.
 * Active interests stay outside the cache and are recalculated for each configuration.
 * A map that extends another is not read from the cache: its estimate is of what is left to classify, which is what
 * a pass on it asks and pays for. */
export async function loadMassLabelingProductEstimateWithClientV2(client:Pick<PoolClient,"query">,args:{
  workspace_id:string;map_id:string;configuration:MassLabelingConfigurationV2;
}){
  // One read says both things: whether the map extends another, and the size kept for it. A quote of a first map that
  // has its size kept stays one statement.
  const read=`SELECT (map.extends_map_id IS NOT NULL) extended,cached.root_count roots,cached.input_characters::text characters
    FROM signal_mass_labeling_maps map LEFT JOIN signal_mass_labeling_product_estimates cached ON cached.workspace_id=map.workspace_id AND cached.map_id=map.id
    WHERE map.workspace_id=$1 AND map.id=$2`;
  type Kept={extended:boolean;roots:number|null;characters:string|null};
  let kept=(await client.query<Kept>(read,[args.workspace_id,args.map_id])).rows[0];
  if(!kept)throw new SignalLabelingError("mass_labeling_map_unavailable",404);
  if(kept.extended)return estimateMassLabelingProductV2(await loadMassLabelingPendingInputV1(client,args),args.configuration);
  if(kept.roots===null||kept.characters===null){
    await client.query(`INSERT INTO signal_mass_labeling_product_estimates(workspace_id,map_id,root_count,input_characters)
      SELECT map.workspace_id,map.id,map.root_count,COALESCE(sum(length(item.text)+length(item.candidates::text)),0)::bigint
      FROM signal_mass_labeling_maps map JOIN signal_mass_labeling_items item ON item.workspace_id=map.workspace_id AND item.map_id=map.id
      WHERE map.workspace_id=$1 AND map.id=$2 GROUP BY map.workspace_id,map.id,map.root_count ON CONFLICT DO NOTHING`,[args.workspace_id,args.map_id]);
    kept=(await client.query<Kept>(read,[args.workspace_id,args.map_id])).rows[0];
  }
  if(!kept||kept.roots===null||kept.characters===null)throw new SignalLabelingError("mass_labeling_map_unavailable",404);
  return estimateMassLabelingProductV2({roots:kept.roots,characters:Number(kept.characters)},args.configuration);
}
