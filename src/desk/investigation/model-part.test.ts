import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { preparePublicModels, readModelPart, unpackTransfer } from "./public-models.ts";
import { models, wireSize } from "./model-versions.ts";

test("bounded gzip transport restores all lanes including short tails and rejects damaged data",async()=>{
  const signal=new AbortController().signal;
  const raw=Uint8Array.of(1,2,3,4,5,6,7,8,9,10,11);
  const body=gzipSync(Uint8Array.of(1,5,9,2,6,10,3,7,11,4,8));
  for(const declared of [false,true]) {
    const result=new Uint8Array(raw.length);
    let count=0;
    await unpackTransfer(new Response(body,{headers:declared?{"Content-Length":String(body.length)}:{}}),
      result,signal,n=>{count+=n;});
    assert.deepEqual(result,raw);
    assert.equal(count,body.length);
  }
  const bad=(response:Response)=>unpackTransfer(response,new Uint8Array(raw.length),signal,()=>{});
  await assert.rejects(bad(new Response(body.subarray(0,-1))));
  await assert.rejects(bad(new Response(gzipSync(new Uint8Array(100000)))));
  await assert.rejects(bad(new Response(gzipSync(raw.subarray(1)))));
  await assert.rejects(bad(new Response(body,{headers:{"content-length":String(body.length+1)}})));
  await assert.rejects(bad(new Response(body,{headers:{"content-length":String(wireSize+1)}})));
  await assert.rejects(bad(new Response(new Uint8Array(66000))));
  const controller=new AbortController();
  await assert.rejects(unpackTransfer(new Response(body),new Uint8Array(raw.length),controller.signal,()=>controller.abort()));
});

test("without a length header the signed-off model size is still an exact bound", async () => {
  const stream = () => new ReadableStream<Uint8Array>({ start(writer) {
    writer.enqueue(Uint8Array.of(1));
    writer.enqueue(Uint8Array.of(2, 3));
    writer.close();
  } });
  for (const headers of [undefined, { "content-length": "3" }])
    assert.deepEqual(new Uint8Array(await readModelPart(new Response(stream(), {headers}), 3)), Uint8Array.of(1, 2, 3));
  const chunks: number[] = [];
  await assert.rejects(readModelPart(new Response(stream()), 2, size => chunks.push(size)));
  assert.deepEqual(chunks, [1]);
  await assert.rejects(readModelPart(new Response(stream()), 4));
  await assert.rejects(readModelPart(new Response(stream(), {headers:{"content-length":"1"}}), 3));
});

for (const damaged of [false,true]) {
  test("network chunks never count as verified or include the cached detector, damaged=" + damaged, async t => {
    function stub(target: object, key: string, value: unknown) {
      const saved = Object.getOwnPropertyDescriptor(target,key);
      Object.defineProperty(target,key,{ configurable:true, value });
      t.after(() => {
        if (saved) Object.defineProperty(target,key,saved);
        else Reflect.deleteProperty(target,key);
      });
    }
    const data = { det: Uint8Array.of(1), auraface: Uint8Array.of(2,3,4), sface: Uint8Array.of(5,6) };
    for (const [name,chunk] of Object.entries(data)) {
      const id = Buffer.from(await crypto.subtle.digest("SHA-256",chunk)).toString("hex");
      stub(models,name,{size:chunk.byteLength,id,parts:[id]});
    }
    stub(globalThis,"location",{origin:"https://models.invalid"});
    const dir = {getFileHandle(key:string) {
      if (key !== models.det.id+"-0") throw Error("cache miss");
      return {getFile: () => new Blob([data.det])};
    }};
    stub(navigator,"storage",{getDirectory: () => ({getDirectoryHandle:()=>dir})});
    let received=0;
    stub(globalThis,"fetch",async (url:URL) => {
      const bytes = gzipSync(url.pathname.includes(models.auraface.id) ?
        (damaged ? Uint8Array.of(2,7,8) : data.auraface) : data.sface);
      received+=bytes.length;
      const response = new Response(new ReadableStream({start(writer) {
        writer.enqueue(bytes.slice(0,1));
        writer.enqueue(bytes.slice(1));
        writer.close();
      }}));
      Object.defineProperty(response,"url",{value:url.href});
      return response;
    });
    const loaded: string[] = [];
    const updates: unknown[] = [];
    const work = preparePublicModels({
      purpose:"FACE_PAST",ready:true,modelVersion:"v",installed:"v",current:()=>true,
      signal:new AbortController().signal,
      progress(phase,done,total,transfer) { updates.push([phase,done,total,transfer?.received]); },
    },async name => { loaded.push(name); });
    if (damaged) await assert.rejects(work,/Damaged model part/);
    else await work;
    assert.deepEqual(loaded,damaged?["det"]:["det","auraface","sface"]);
    assert.deepEqual(updates[0],["MODELS",1,6,undefined]);
    const network=updates.filter((row):row is [string,number,number,number]=>Array.isArray(row)&&row[0]==="DOWNLOAD");
    assert.deepEqual(network[0],["DOWNLOAD",1,6,0]);
    assert.ok(network.some(([,done,,bytes])=>done===1 && bytes>0 && bytes<received));
    assert.ok(network.every((row,i)=>!i || network[i-1][3]<=row[3]));
    if (damaged) assert.ok(network.every(([,done])=>done<=3));
    else {
      assert.equal(network.at(-1)?.[3],received);
      assert.deepEqual(updates.at(-1),["MODELS",6,6,undefined]);
    }
  });
}
