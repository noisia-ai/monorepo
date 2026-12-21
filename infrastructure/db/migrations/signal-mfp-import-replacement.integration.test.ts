import assert from "node:assert/strict";
import test from "node:test";
import { RESOLVED_IMPORT_SQL } from "../signal-import-replacement";
import { signalMfpLegacyWorkspaceFixtureV1 } from "./signal-mfp-legacy-workspace.synthetic.fixture";

test("import receipt follows only a matching replacement within the same source and slot", {
  skip:process.env.NOISIA_MFP_PG_CI!=="true"
},async()=>{
  const f=await signalMfpLegacyWorkspaceFixtureV1();
  try {
    const rows=await f.query(`WITH import_batches AS (
      SELECT *, 'same.csv' AS source_file_name, NULL::uuid connector_run_id FROM (VALUES
        (1,1,1,1,'a',1,'failed',NULL),(2,1,1,1,'a',2,'completed',NULL),
        (3,1,1,1,'b',1,'failed',NULL),(4,1,1,1,'c',2,'completed',NULL),
        (5,1,1,1,NULL,1,'failed',NULL),(6,1,1,1,NULL,2,'failed',5),(7,1,1,1,NULL,3,'completed',6),
        (8,1,1,2,'a',1,'failed',NULL),(9,1,2,1,'a',1,'failed',NULL),(10,2,1,1,'a',1,'failed',NULL)
      ) v(id,workspace_id,data_source_id,acquisition_slot_id,source_file_hash,created_at,status,supersedes_import_batch_id)
    ) SELECT id,${RESOLVED_IMPORT_SQL} resolved FROM import_batches batch WHERE status='failed' ORDER BY id`);
    assert.deepEqual(rows.rows.map(r=>[r.id,r.resolved]),[[1,true],[3,false],[5,true],[6,true],[8,false],[9,false],[10,false]]);
  } finally {await f.cleanup();}
});
