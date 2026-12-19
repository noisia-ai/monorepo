-- A page of classification answers fills in the topic probabilities without a join the planner can get wrong.
--
-- When a page of results is written, this trigger copies each answer to the rows Signal reads: the promotion
-- probability of the mention, and for each of its candidate topics the position it was asked in and its probability.
-- To know the position, it built the list of topics every call of the page had asked about, and joined the candidate
-- rows of the page to that list. Nothing told the planner how long the list was. It took it for a short one and
-- compared every candidate row with every entry: eight thousand rows against four thousand entries for a page of a
-- thousand mentions. Measured on PostgreSQL 17 with synthetic data, that one statement was 5.2 of the 5.4 seconds a
-- page took to insert.
--
-- Each result now carries the topics its own call asked about, as one object read by the call's key, and each candidate
-- row looks its position up in it. Nothing is joined but the page to its own candidate rows, by their key. What is
-- written is the same: a candidate that was not asked about keeps no position and no probability.
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.materialize_signal_mass_labeling_serving_results_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
BEGIN
 UPDATE signal_mass_labeling_root_segments segment SET promotion_probability=(outcome.probabilities#>>'{promotion,noul}')::double precision
 FROM serving_results outcome WHERE segment.map_id=outcome.map_id AND segment.root_id=outcome.root_id AND segment.workspace_id=outcome.workspace_id;
 WITH asked AS MATERIALIZED (
  SELECT result.map_id,result.root_id,result.status,result.probabilities,
   (SELECT jsonb_object_agg(candidate.value->>'topic_key',candidate.ordinality-1) FILTER (WHERE candidate.value->>'topic_key' IS NOT NULL)
    FROM signal_labeling_calls receipt
    CROSS JOIN LATERAL jsonb_array_elements(receipt.inputs->0->'candidates') WITH ORDINALITY candidate(value,ordinality)
    WHERE receipt.id=result.call_id AND receipt.workspace_id=result.workspace_id) positions
  FROM serving_results result
 ) UPDATE signal_mass_labeling_topic_probabilities pair SET candidate_ordinal=(asked.positions->>pair.concept_key)::bigint,
   probability=CASE WHEN asked.status IN('labeled','abstained') THEN
    (asked.probabilities->('topic_'||(asked.positions->>pair.concept_key))->>'noul')::double precision END
 FROM asked WHERE pair.map_id=asked.map_id AND pair.root_id=asked.root_id;
 RETURN NULL;
END $$;

RESET lock_timeout;
