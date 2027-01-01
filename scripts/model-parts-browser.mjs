/** Optional local smoke test after build and build:models. The receiver verifies
 * transfer sizes and counts only. No user photo, inference or K05 decision. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

import { assembleParts } from "./build-models.ts";
import { models, wireSize } from "../src/desk/investigation/model-versions.ts";
import { fileURLToPath } from "node:url";

// A broken fixture must not masquerade as a browser cache or network regression.
try {
  assembleParts(models, fileURLToPath(new URL("../dist/desk/models", import.meta.url)));
} catch (cause) {
  throw new Error("Model fixture missing or invalid. Check the approved files from npm run build:models.", { cause });
}

const origin = "http://127.0.0.1:4397";
const server = spawn(process.execPath, ["scripts/desk.ts", "4397"], { stdio: ["ignore", "pipe", "inherit"] });
let browser;
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(() => { throw Error("desk unavailable"); })]);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  let parts = 0;
  let scenario = "";
  const external = [];
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname.startsWith("/models/")) {
      parts++;
      if (scenario === "missing") return route.fulfill({ status: 404 });
      if (scenario === "damaged") {
        const reply = await route.fetch();
        const bytes = await reply.body();
        bytes[0] ^= 255;
        return route.fulfill({ response: reply, body: bytes });
      }
    }
    return route.continue();
  });
  for (scenario of ["pdq", "expired", "missing", "damaged", "cancel", "failed", "memory", "cold", "warm", "recover"]) {
    await page.goto(origin);
    parts = 0;
    const result = await page.evaluate(async mode => {
      const { preparePublicModels } = await import("/desk/investigation/public-models.js");
      const { models, partSize, wireSize } = await import("/desk/investigation/model-versions.js");
      const parallel = ["memory", "cancel", "failed"].includes(mode);
      if (parallel) Object.defineProperty(navigator.storage, "getDirectory",
        { value: async () => { throw new Error("storage denied"); } });
      if (mode === "recover") {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("public-models");
        const file = await dir.getFileHandle(models.det.id + "-0");
        const writer = await file.createWritable();
        await writer.write(new Uint8Array(models.det.size));
        await writer.close();
      }
      const start = performance.now();
      const seen = [];
      const load = async (name, data) => seen.push([name, data.byteLength]);
      const controller = new AbortController();
      const progress = [];
      let bytes=0, faceBytes=0;
      const approval = { current: () => mode !== "expired", ready: true, installed: "test", modelVersion: "test",
        signal: controller.signal, progress: (phase, done, total, transfer) => {
          if (transfer) bytes=transfer.received;
          if (progress.at(-1)?.[1]!==done || progress.at(-1)?.[0]!==phase) progress.push([phase,done,total]);
        } };
      const requests = [], released = [];
      let peak = 0, active = 0;
      if (parallel) {
        const send = window.fetch.bind(window);
        const gates = Array.from({length:5},()=>Promise.withResolvers());
        window.fetch = async (url, init) => {
          const path=url.pathname.split("/");
          const index=partSize/wireSize*Number(path.at(-2))+Number(path.at(-1).split(".")[0]);
          requests.push(index);
          peak = Math.max(peak, ++active);
          try {
            if (index < gates.length) {
              init.signal.addEventListener("abort", () => gates[index].reject(init.signal.reason), {once:true});
              await gates[index].promise;
            }
            if (mode === "cancel") {
              controller.abort();
              init.signal.throwIfAborted();
            }
            if (mode === "failed") throw Error("part failed");
            // Each replacement worker releases one earlier request, forcing
            // the first six packets to arrive in reverse order across parts.
            if (index > gates.length && index <= 2*gates.length) {
              gates[2*gates.length-index].resolve();
              await gates[0].promise;
            }
            released.push(index);
            return await send(url, init);
          } finally { active--; }
        };
      }
      let error = false;
      const timer = parallel ? setTimeout(() => controller.abort(), 15000) : undefined;
      try {
        if (mode !== "pdq" && !parallel) await preparePublicModels({ ...approval, purpose: "FACE_PAST" }, load);
        faceBytes=bytes;
        bytes=0;
        await preparePublicModels({ ...approval, purpose: "COPY", needSSCD: mode !== "pdq" }, load);
      } catch { error = true; }
      finally { clearTimeout(timer); }
      return { seen, error, faceBytes, copyBytes:bytes, ms: Math.round(performance.now() - start),
        ...(parallel && {requests,released,peak,active,progress,cancelled:controller.signal.aborted}) };
    }, scenario);
    const packets = model=>Math.ceil(model.size/wireSize);
    const expected = { pdq: 0, expired: 0, missing: 1, damaged: 1, cancel: 0, failed: 0,
      memory: packets(models.sscd), cold: Object.values(models).reduce((n,m)=>n+packets(m),0), warm: 0, recover: 1 };
    console.log(scenario, parts, result);
    assert.equal(parts, expected[scenario]);
    assert.equal(result.error, ["expired", "missing", "damaged", "cancel", "failed"].includes(scenario));
    if (result.requests) {
      assert.equal(result.peak, 6);
      assert.equal(result.active, 0);
      assert.equal(result.cancelled, scenario === "cancel");
      assert.deepEqual(result.requests, Array.from({length:scenario==="memory" ? expected.memory : 6},(_,i)=>i));
      assert.deepEqual(result.released.filter(i=>i<6), scenario === "memory" ? [5,4,3,2,1,0] : []);
      assert.ok(result.progress.every(([phase,done,total]) => phase === (done<total ? "DOWNLOAD" : "MODELS")));
    }
    assert.deepEqual(result.seen.map(x => x[0]), ["cold", "warm", "recover"].includes(scenario)
      ? ["det", "auraface", "sface", "sscd"] : scenario === "memory" ? ["sscd"] : []);
    if (scenario === "cold") {
      assert.equal(result.seen.reduce((sum, x) => sum + x[1], 0), 397775835);
      assert.ok(result.faceBytes>0 && result.faceBytes<299623093 * .90);
      assert.ok(result.copyBytes>0 && result.copyBytes<98152742);
    }
    if (scenario === "warm") assert.equal(result.faceBytes+result.copyBytes,0);
  }
  // Break the transfer after three non-adjacent packets were durably
  // verified. No complete part, let alone a model, was available to load.
  scenario="interrupt";
  const resume=await page.evaluate(async()=>{
    const { preparePublicModels, savedModels }=await import("/desk/investigation/public-models.js");
    const { models, wireSize }=await import("/desk/investigation/model-versions.js");
    const dir=await (await navigator.storage.getDirectory()).getDirectoryHandle("public-models");
    const write=async (name,bytes)=>{
      const writer=await (await dir.getFileHandle(name,{create:true})).createWritable();
      await writer.write(bytes);
      await writer.close();
    };
    // Seed one legacy entry with its original bytes from the prior load.
    const id=models.sscd.id, legacy=id+"-1";
    const old=[];
    for(let p=0;p<4;p++) old.push(await (await dir.getFileHandle(legacy+"-"+p)).getFile());
    const original=await new Blob(old).arrayBuffer();
    await (await savedModels()).remove();
    const send=window.fetch.bind(window), stop=new AbortController();
    const permit={purpose:"COPY",needSSCD:true,current:()=>true,ready:true,installed:"test",modelVersion:"test"};
    const loaded=[], load=async name=>loaded.push(name);
    let interrupted=false;
    window.fetch=async (url,opts)=>{
      if (/\/0\/[013]\.bin$/.test(url.pathname)) return send(url,opts);
      return new Promise((_,reject)=>opts.signal.addEventListener("abort",()=>reject(opts.signal.reason),{once:true}));
    };
    const timer=setTimeout(()=>stop.abort(),15000);
    try {
      await preparePublicModels({...permit,signal:stop.signal,progress:(_,done)=>{
        if (done===3*wireSize) stop.abort();
      }},load);
    } catch { interrupted=stop.signal.aborted && !loaded.length; }
    finally { clearTimeout(timer); }
    const {count,bytes}=await savedModels();
    await write(legacy,original);
    await write(id+"-0-1",new Uint8Array(wireSize));
    const requests=[];
    window.fetch=async (url,opts)=>{ requests.push(url.pathname.split("/").slice(-2).join("/")); return send(url,opts); };
    await preparePublicModels({...permit,signal:new AbortController().signal},load);
    const combined=await savedModels();
    await combined.remove();
    return {interrupted,count,bytes,requests,loaded,combined:combined.bytes,after:(await savedModels()).count};
  });
  assert.ok(resume.interrupted);
  assert.equal(resume.count,3);
  assert.equal(resume.bytes,3*wireSize);
  assert.equal(resume.requests.length,Math.ceil(models.sscd.size/wireSize)-6);
  assert.deepEqual(resume.requests.filter(path=>/^[01]\//.test(path)).sort(),["0/1.bin","0/2.bin"]);
  assert.deepEqual(resume.loaded,["sscd"]);
  assert.equal(resume.combined,models.sscd.size);
  assert.equal(resume.after,0);
  console.log("verified interrupted cache, damaged packet, legacy part, removal",resume);
  assert.deepEqual(external, []);
} finally {
  await browser?.close();
  server.kill();
}
