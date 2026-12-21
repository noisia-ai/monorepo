import test from "node:test";
import assert from "node:assert/strict";
import {publicImport,publicSummary} from "./import-receipt-projection";

test("only the internal team receives row outcomes for an import, a slot or the totals",()=>{
  const row={id:"file",data_source_id:"private",worker:{job_id:"private"},processing_metrics:{private:true},
    progress:{records_processed:12},final_counts:{record_count:14,included_count:10,duplicate_count:3,excluded_count:1}};
  const counters={records:14,included:10,duplicates:3,excluded:1,attempt_count:1,completed_count:1,
    failed_count:0,already_imported_count:0,uploading_count:0,processing_count:0,last_import_at:null};
  const summary={totals:counters,slots:[{...counters,slot_key:"one"}]};
  for(const actor of [{userType:"client",primaryRole:"client_admin"},{userType:"client",primaryRole:"noisia_admin"},
    {userType:"noisia_internal",primaryRole:"client_viewer"}]){
    const receipt=publicImport(row,actor),counts=publicSummary(summary,actor);
    assert.deepEqual(receipt.final_counts,{record_count:14});
    assert.equal(counts.slots[0]?.records,14);
    assert.doesNotMatch(JSON.stringify([receipt,counts]),/private|worker|processed|included|duplicate|excluded/);
  }
  const actor={userType:"noisia_internal",primaryRole:"noisia_admin"};
  assert.deepEqual(publicImport(row,actor).final_counts,row.final_counts);
  assert.equal(publicSummary(summary,actor),summary);
});
