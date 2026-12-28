import assert from "node:assert/strict";
import pg from "pg";

// Temporary tables belong to the reader, but a post-checkpoint change must
// carry a different transaction's xid. The reader's own xid can be visible
// to its saved snapshot, depending on concurrent commits on the CI server.
export async function laterWriterXid() {
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  const url=new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname,"127.0.0.1");
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const writer=new pg.Client({connectionString:url.href});
  await writer.connect();
  try {
    const xid=(await writer.query("SELECT pg_current_xact_id()::text xid")).rows[0].xid;
    assert.match(xid,/^[0-9]+$/);
    return xid as string;
  } finally {await writer.end();}
}
