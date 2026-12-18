import assert from "node:assert/strict";
import test from "node:test";
import {gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {uploadedCsv} from "./workspace-gzip";

test("both passes verify stored gzip bytes, even across multipart boundaries",async()=>{
  const csv="date,text\\n2026-12-01,Example\\n";
  const data=gzipSync(csv);
  for(let pass=0;pass<2;pass++){
    const input=uploadedCsv(new ReadableStream({start(c){
      for(const byte of data)c.enqueue(Uint8Array.of(byte));
      c.close();
    }}),"test.CSV.GZ");
    assert.equal(await new Response(input.stream).text(),csv);
    assert.equal(input.storedBytes?.(),data.length);
    assert.equal(input.digest?.(),createHash("sha256").update(data).digest("hex"));
  }
});
test("reject a compression bomb, a truncated member and an empty file",async()=>{
  const bomb=gzipSync("x".repeat(1024*1024));
  assert.ok(bomb.length<4096);
  for(const bytes of [bomb,bomb.subarray(0,12),gzipSync("")]){
    const csv=uploadedCsv(new Blob([bytes]).stream(),"test.csv.gz",4096);
    await assert.rejects(new Response(csv.stream).text());
  }
});
