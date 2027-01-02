import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { Agent, fetch, WebSocket } from "undici";
import { digest } from "../src/platform/compare/manifest.ts";
import { platformPolicy } from "../src/platform/worker/transport.ts";
import { verifyNotices } from "./deploy-notices.mjs";
import { festival } from "../src/platform/fixtures/festival.ts";
import { settings } from "./sites.ts";
import { deskPolicy } from "./deploy-files.mjs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

// Reuse the same credential-free preflight locally and between deployments.
// An older Worker lacks this route. Stop before Desk starts depending on it.
async function verifyPhotoRoute(probe, desk) {
  const required = ["cache-control","content-type","x-compare-scope"];
  const response = await probe("/compare/fetch", {method:"OPTIONS",redirect:"error",credentials:"omit",
    headers:{Origin:desk,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":required.join(",")}});
  assert.equal(response.status,204);
  assert.equal(response.headers.get("access-control-allow-origin"),desk);
  const allowed = response.headers.get("access-control-allow-headers")?.toLowerCase().split(",").map(s=>s.trim());
  assert.ok(required.every(name=>allowed?.includes(name)));
}

if (import.meta.main && process.argv[2] === "--published-photos") {
  const {DESK,SOCIAL,VIDEO} = settings("production");
  await Promise.all([SOCIAL,VIDEO].map(async site=>{
    await verifyPhotoRoute((path,init)=>fetch(site.origin+path,init),DESK.origin);
    console.log("Checked photo route",site.site);
  }));
}

// Node 24 lets this loopback client supply the site's Origin and session
// cookies. Attach listeners before the upgrade can deliver the first frame.
function watch(origin, headers, dispatcher) {
  const ws = new WebSocket(origin.replace(/^https:/, "wss:") + "/private/events", {headers,dispatcher});
  const messages = [];
  ws.onmessage = event => messages.push(event.data);
  async function until(test, description) {
    for (let i = 0; i < 250 && !test(); ++i) await delay(20);
    assert.ok(test(), description);
  }
  return {
    async expect(value) {
      await until(() => messages.length || ws.readyState === WebSocket.CLOSED, "missing change frame");
      assert.ok(messages.length, "event stream closed early");
      assert.deepEqual(JSON.parse(messages.shift()),value);
    },
    async closed() {
      // A remote close frame enters CLOSING before the local dev proxy releases TCP.
      await until(() => ws.readyState >= WebSocket.CLOSING, "old event stream still connected");
      assert.equal(messages.length,0);
    },
  };
}

// Run the generated asset routing table and real SQLite DO in local workerd.
// --local-upstream sets the origin seen by the Worker. All probes use loopback.
export async function checkWorker(config, row, desk, env, files, end, edition, notices) {
  // Fail before starting Wrangler in environments that cannot open loopback.
  const server = createServer();
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  server.close();
  const dir = mkdtempSync(join(env.HOME, "workerd-"));
  const key = join(dir,"local.key"), cert = join(dir,"local.pem");
  let dispatcher;
  try {
    execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1",
      "-subj","/CN=127.0.0.1","-addext","subjectAltName=IP:127.0.0.1",
      "-keyout",key,"-out",cert],{stdio:"pipe"});
    // Trust this one certificate for these requests only. No global TLS override.
    dispatcher = new Agent({connect:{ca:readFileSync(cert)}});
    const local = {config,row,desk,env,files,end,edition,notices,dir,key,cert,dispatcher,secret:randomBytes(32).toString("base64url")};
    const saved = await run(local);
    if (saved) await run(local,saved);
    console.log("Local workerd passed", row.site);
  } finally {
    await dispatcher?.destroy();
    rmSync(dir, {recursive:true, force:true});
  }
}

export async function verifyWasm(bytes) {
  // The pinned Tesseract LSTM distribution embeds its module in the JS file.
  const source = Buffer.from(bytes).toString("utf8");
  const start = source.indexOf("AGFzbQE");
  const stop = source.indexOf('"',start);
  assert.ok(start > 0 && stop > start, "missing OCR WASM");
  await WebAssembly.compile(Buffer.from(source.slice(start,stop),"base64"));
}

async function publicAssets(probe,row,files,notices) {
  const desk = row.site === "DESK";
  const seen = new Set();
  const get = async path => {
    let response = await probe(path);
    // Workers Assets canonicalizes the standalone guide to its extensionless URL.
    if (desk && path === "/how-it-works.html" && response.status === 307) {
      const location = response.headers.get("location");
      assert.ok(location);
      assert.equal(new URL(location,response.url).href,new URL("/how-it-works",response.url).href);
      await response.body?.cancel();
      response = await probe("/how-it-works");
    }
    if (path === "/how-it-works.html") assert.match(response.headers.get("content-type"),/^text\/html/);
    assert.equal(response.status,200,path);
    const data = Buffer.from(await response.arrayBuffer());
    const entry = files.find(f => f.path === "public" + (path === "/" ? "/index.html" : path));
    seen.add(entry.path);
    assert.equal(data.length,entry.bytes,path);
    assert.equal(digest(data),entry.sha256,path);
    return {data, headers:response.headers};
  };
  const page = await get("/");
  const policy = desk ? deskPolicy(page.data.toString("utf8")) : platformPolicy(row.origin);
  for (const [key,value] of Object.entries(policy)) {
    assert.equal(page.headers.get(key),value);
  }
  assert.equal(page.headers.get("referrer-policy"),"no-referrer");
  assert.equal(page.headers.get("x-content-type-options"),"nosniff");
  for (const path of ["/agent-manifest.json","/" + row.site.toLowerCase() + ".network.json"]) {
    const {data,headers} = await get(path);
    assert.equal(headers.get("access-control-allow-origin"),"*");
    assert.match(headers.get("content-type"),/^application\/json/);
    assert.equal(headers.get("set-cookie"),null);
    JSON.parse(data);
  }
  for (const path of ["/wrangler.json","/worker.mjs","/build.json","/_headers","/missing.network.json"])
    for (const method of ["GET","HEAD"]) {
      const result = await probe(path,{method});
      assert.equal(result.status,404,path);
      if (desk && path === "/missing.network.json") assert.doesNotMatch(result.headers.get("content-type") ?? "",/text\/html/i);
      await result.body?.cancel();
    }
  if (desk) {
    if (notices) {
      verifyNotices(files,page.data.toString("utf8"));
      const model = await get("/model-notices.txt");
      assert.match(model.headers.get("content-type"), /^text\/plain/);
    }
    await get("/desk/chat/ui/main.js");
    await get("/ocr/worker.min.js");
    const licenses = ["worker.min.js.LICENSE.txt","tesseract.min.js.LICENSE.txt"];
    if (notices) licenses.push("THIRD_PARTY_NOTICES.txt");
    for (const file of licenses) {
      const {data,headers} = await get("/ocr/" + file);
      assert.match(headers.get("content-type"), /^text\/plain/);
      assert.ok(data.length > 100);
    }
    for (const suffix of ["","-simd","-relaxedsimd"]) {
      const {data,headers} = await get("/ocr/tesseract-core" + suffix + "-lstm.wasm.js");
      assert.match(headers.get("content-type"),/javascript/);
      await verifyWasm(data);
    }
    const parts = files.filter(f => f.path.startsWith("public/models/"));
    assert.ok(parts.length);
    for (const part of parts) {
      const {headers} = await get(part.path.slice("public".length));
      assert.match(headers.get("cache-control"),/immutable/);
      assert.equal(headers.get("access-control-allow-origin"),null);
    }
  }
  // Verify every remaining browser asset, including the language data, modules
  // and style sheets. _headers is consumed by Wrangler. Internal media and
  // derivatives are only served via authorized application routes.
  for (const file of files) {
    if (seen.has(file.path) || !file.path.startsWith("public/") ||
        file.path.startsWith("public/_internal/") || file.path === "public/_headers") continue;
    await get(file.path.slice("public".length));
  }
}

async function run({config,row,desk,env,dir,key,cert,dispatcher,secret,files,end,edition,notices}, saved) {
  const args = [resolve("node_modules/wrangler/bin/wrangler.js"),"dev","--config",resolve(config),"--local",
    "--ip","127.0.0.1","--port","0","--inspector-port","0","--local-upstream",row.host,
    "--local-protocol","https","--https-key-path",key,"--https-cert-path",cert,
    "--upstream-protocol","https","--persist-to",join(dir,"data")];
  if (row.site !== "DESK") args.push("--var", "SPACE_SECRET:" + secret);
  const child = spawn(process.execPath,args,{cwd:dir,env:{...env,NO_COLOR:"1"},stdio:["ignore","ignore","ignore","ipc"]});
  const exit = once(child,"exit");
  let origin;
  child.on("message", message => {
    const event = typeof message === "string" ? JSON.parse(message) : message;
    if (event?.event === "DEV_SERVER_READY" && event.ip === "127.0.0.1" &&
        Number.isInteger(event.port) && event.port > 0 && event.port <= 65535)
      origin = "https://127.0.0.1:" + event.port;
  });
  try {
    for (let i=0; i<200 && child.exitCode === null && !origin; ++i) await delay(100);
    if (!origin) throw Error("LOCAL_WORKER_START_FAILED " + row.site);
    async function probe(path, init = {}) {
      return fetch(origin + path,{dispatcher,redirect:"manual",signal:AbortSignal.timeout(15000),...init});
    }
    const open = async () => {
      const result = await probe("/private/session",{method:"POST", headers:{Origin:row.origin}});
      assert.equal(result.status,204,"local DO session");
      assert.equal(result.headers.get("x-demo-events"),"websocket");
      assert.equal(result.headers.get("x-demo-end"),String(Date.parse(end)));
      const cookies = result.headers.getSetCookie();
      assert.equal(cookies.length,2);
      for (const cookie of cookies) assert.match(cookie,/; Path=\/private\/; HttpOnly; Secure; SameSite=Strict/);
      return {Origin:row.origin,Cookie:cookies.map(c => c.split(";")[0]).join("; ")};
    };
    const write = (path, headers, data) => probe("/private/" + path, {
      method:"POST", headers:{...headers, "Content-Type":"application/json"}, body:JSON.stringify(data),
    });
    const status = async (headers, requestId) => {
      const ctx = await probe("/private/work/status-context",{headers});
      assert.equal(ctx.status,200);
      const result = await write("work/status",{...headers,"If-Match":ctx.headers.get("etag")},{requestId});
      assert.equal(result.status,200);
      return result.json();
    };
    const video = row.site === "VIDEO";
    const location = video ? {service:"VIDEO",postId:"51"} : {service:"PROFILE",postId:"17"};
    const extra = festival.find(item => item.postId === (video ? "2002" : "1080"));
    const additional = {service:extra.service,postId:extra.postId};
    const grant = async (headers, epoch) => {
      const result = await write("demo-view",headers,{epoch,consented:true});
      assert.equal(result.status,200);
      assert.equal(result.headers.get("x-local-account"),"U1");
      assert.ok(Number(result.headers.get("x-local-space")) > 0);
      assert.ok(result.headers.get("x-local-session")?.endsWith("." + epoch));
      const permit = await result.json();
      assert.ok(/^view_[\w-]{43}$/.test(permit.view) && permit.expiresAt > Date.now());
      return permit.view;
    };
    const lookup = async (view, expected, status = 200, item = location) => {
      const result = await probe("/mcp",{method:"POST",credentials:"omit",
        headers:{Origin:desk,"Content-Type":"application/json",...(view === undefined ? {} : {"X-Demo-View":view})},
        body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"get_post_public",arguments:item}})});
      assert.equal(result.status,status);
      assert.equal(result.headers.get("access-control-allow-origin"),desk);
      assert.equal(result.headers.get("cache-control"),"no-store");
      assert.ok(!result.headers.has("set-cookie") && !result.headers.has("access-control-allow-credentials"));
      if (status === 200) assert.equal((await result.json()).result.structuredContent.code,expected);
    };
    const linked = (link,op,data) => probe("/case-report/"+op,{
      method:"POST",headers:{Origin:desk,"Content-Type":"application/json","X-Case-Link":link},
      body:JSON.stringify(data),
    });
    if (saved) {
      const {headers, neighbor, target, receipt, label, generation} = saved;
      // Rebuild the original connection after a real process restart. No
      // popup or cookie is available to Desk, and closing must be final.
      const number = await linked(saved.link,"number",saved.item);
      assert.equal(number.status,200);
      await number.body?.cancel();
      assert.equal((await linked(saved.link,"close",{})).status,200);
      assert.equal((await linked(saved.link,"preview",saved.item)).status,403);
      const view = await probe("/private/work/context",{headers});
      assert.equal(view.headers.get("x-local-session"),label);
      assert.equal(view.headers.get("x-local-space"),generation);
      assert.equal((await view.json()).posts[0].reportTag,target);
      assert.deepEqual(await status(headers, receipt.requestId),receipt);
      assert.equal((await status(neighbor, receipt.requestId)).code,"NOT_FOUND");
      await lookup(saved.personal,"MATCH");
      const compare = (path, data) => probe("/compare/" + path,{method:"POST",credentials:"omit",
        headers:{Origin:desk,"Content-Type":"application/json","X-Compare-Scope":saved.scope},body:JSON.stringify(data)});
      const issued = await compare("ticket",{...location,version:video ? 1 : 2,purpose:"COMPARE",quality:"SMALL"});
      assert.equal(issued.status,200);
      const {ticket} = await issued.json();
      const image = await compare("image",{ticket});
      assert.equal(image.headers.get("content-type"),"image/jpeg");
      const small = Buffer.from(await image.arrayBuffer());
      assert.ok(small.length > 100);
      assert.ok(files.some(f => f.path === "public/_internal/compare/" + digest(small) + ".jpg"));
      assert.equal((await compare("image",{ticket})).status,403);
      const direct = await compare("fetch",{...location,version:video ? 1 : 2,purpose:"COMPARE",quality:"SMALL"});
      assert.equal(direct.status,200);
      assert.equal(direct.headers.get("content-type"),"image/jpeg");
      assert.equal(direct.headers.get("cache-control"),"no-store");
      assert.deepEqual(Buffer.from(await direct.arrayBuffer()),small);
      assert.equal((await compare("fetch",{...location,version:99,purpose:"COMPARE",quality:"SMALL"})).status,409);
      if (edition === "festival") {
        const manifest = JSON.parse(readFileSync(join(dirname(config),"public/_internal/compare/manifest.json"),"utf8"));
        const issued = await compare("ticket",{...additional,version:extra.version,purpose:"COMPARE",quality:"SMALL"});
        assert.equal(issued.status,200);
        const {ticket} = await issued.json();
        const image = await compare("image",{ticket});
        assert.equal(image.status,200);
        assert.equal(digest(Buffer.from(await image.arrayBuffer())),manifest[extra.media + ".SMALL"].id);
      }
      await lookup("",null,403);
      const other = watch(origin,neighbor,dispatcher);
      await other.expect({epoch:1,revision:1});
      const first = watch(origin,headers,dispatcher);
      await first.expect({epoch:1,revision:1});
      const context = await probe("/private/work/protect-context",{headers});
      const protectedPost = await write("work/protect",{...headers,"If-Match":context.headers.get("etag")},
        {kind:"PROTECT",ref:"T1",requestId:"QP"});
      assert.equal((await protectedPost.json()).code,"RESOLVED");
      await first.expect({type:"registrations-changed"});
      assert.equal((await write("role",headers,{epoch:1,identity:"OPERATOR"})).status,200);
      await first.closed();
      await lookup(saved.personal,null,403);
      const tabs = [watch(origin,headers,dispatcher), watch(origin,headers,dispatcher)];
      for (const tab of tabs) await tab.expect({epoch:2,revision:1});
      assert.equal((await write("moderate",headers,{...location,version:video ? 1 : 2,epoch:2,operation:"PRIVATE"})).status,200);
      for (const tab of tabs) await tab.expect({epoch:2,revision:2});
      assert.equal((await write("role",headers,{epoch:2,identity:"VIEWER"})).status,200);
      for (const tab of tabs) await tab.closed();
      const current = watch(origin,headers,dispatcher);
      await current.expect({epoch:3,revision:2});
      const personal = await grant(headers,3);
      await lookup(personal,"EMPTY");
      await lookup(saved.other,"MATCH");
      await lookup(undefined,"MATCH");
      assert.equal((await write("reset",headers,{epoch:3})).status,204);
      await current.closed();
      await lookup(personal,null,410);
      await lookup(saved.other,"MATCH");
      assert.equal((await probe("/private/state",{headers:neighbor})).status,200);
      assert.equal((await write("logout",neighbor,{epoch:1})).status,204);
      await other.closed();
      assert.equal((await write("session",headers)).status,410);
      return;
    }
    await publicAssets(probe,row,files,notices);
    if (row.site === "DESK") return;
    for (const path of ["/missing.network.json","/_internal/media/harbour.jpg",
      "/_internal/compare/manifest.json","/%5finternal/media/harbour.jpg","//_internal/media/harbour.jpg",
      "/_internal%2fmedia/harbour.jpg","/private/play/VIDEO/51/1","/local/80/state"])
      for (const method of ["GET","HEAD"]) {
        const result = await probe(path,{method});
        assert.ok([400,403,404].includes(result.status),path + " " + result.status);
        await result.body?.cancel();
      }
    const post = video ? "/VIDEO/51" : "/PROFILE/17";
    const share = await probe(post);
    assert.equal(share.status,200);
    for (const [key,value] of Object.entries(platformPolicy(row.origin))) assert.equal(share.headers.get(key),value);
    await share.body?.cancel();
    await verifyPhotoRoute(probe,desk);
    for (const path of ["/mcp","/compare/image","/compare/ticket","/compare/fetch"]) {
      for (const allowed of [true,false]) {
        const res = await probe(path,{method:"OPTIONS",headers:{Origin:allowed ? desk : row.origin,
          "Access-Control-Request-Method":"POST","Access-Control-Request-Headers":path === "/mcp" ? "X-Demo-View" : "X-Compare-Scope"}});
        assert.equal(res.status,allowed ? 204 : 403);
        assert.equal(res.headers.get("access-control-allow-origin"),allowed ? desk : null);
        assert.equal(res.headers.get("access-control-allow-credentials"),null);
      }
    }
    assert.equal((await probe("/private/session",{method:"POST",headers:{Origin:desk}})).status,403);
    const headers = await open(), neighbor = await open();
    assert.equal((await probe("/guided/session",{method:"POST",headers:{Origin:row.origin}})).status,404);
    assert.equal((await probe("/private/state",{headers})).status,200);
    if (edition === "festival") {
      await lookup(undefined,"MATCH",200,additional);
      const path = "/private/" + (video ? "play/" : "preview/") + extra.service + "/" + extra.postId + "/" + extra.version;
      const response = await probe(path,{headers});
      assert.equal(response.status,200,path);
      const source = files.find(f => f.path === "public/_internal/media/" + extra.media + (video ? ".mp4" : ".jpg"));
      assert.equal(digest(Buffer.from(await response.arrayBuffer())),source.sha256);
    }
    const media = "/private/" + (video ? "play" : "preview") + post + (video ? "/1" : "/2");
    const bytes = await probe(media,{headers:{...headers,Range:"bytes=2-5"}});
    assert.equal(bytes.status,206);
    assert.match(bytes.headers.get("content-range"),/^bytes 2-5\/\d+$/);
    const full = await probe(media,{headers});
    assert.equal(full.status,200);
    assert.equal(full.headers.get("content-type"),video ? "video/mp4" : "image/jpeg");
    const data = Buffer.from(await full.arrayBuffer());
    const mediaHash = digest(data);
    assert.ok(files.some(f => f.path.startsWith("public/_internal/media/") && f.sha256 === mediaHash));
    assert.deepEqual(Buffer.from(await bytes.arrayBuffer()),data.subarray(2,6));
    const invalid = await probe(media,{headers:{...headers,Range:"bytes=" + data.length + "-"}});
    assert.equal(invalid.status,416);
    assert.equal(invalid.headers.get("content-range"),"bytes */" + data.length);
    const mcp = await probe("/mcp",{method:"POST",headers:{Origin:desk,"Content-Type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})});
    assert.equal(mcp.headers.get("access-control-allow-origin"),desk);
    assert.ok((await mcp.json()).result.tools.some(t => t.name === "get_post_public"));
    const view = await probe("/private/work/context",{headers});
    const label = view.headers.get("x-local-session"), generation = view.headers.get("x-local-space");
    assert.ok(label && Number(generation) > 0);
    const {reportTag:target, postId, service, version} = (await view.json()).posts[0];
    const tagged = {...headers,"If-Match":target};
    const issued = await write("work/report-number",tagged,{});
    assert.equal(issued.status,200);
    const {requestId} = await issued.json();
    const formId = {VIDEO:"Y1",PHOTO:"I1",PROFILE:"F1"}[service];
    const sent = await write("work/report",tagged,{postId,requestId,formId,category:"NCII"});
    assert.equal(sent.status,200);
    const receipt = await sent.json();
    assert.equal(receipt.code,"PENDING");
    const preflight = await probe("/mcp",{method:"OPTIONS",headers:{Origin:desk,
      "Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"Content-Type, X-Demo-View"}});
    assert.equal(preflight.status,204);
    assert.match(preflight.headers.get("access-control-allow-headers"),/x-demo-view/i);
    const comparison = await write("compare-scope",headers,{epoch:1,consented:true});
    assert.equal(comparison.headers.get("x-local-session"),label);
    assert.equal(comparison.headers.get("x-local-space"),generation);
    assert.equal(comparison.headers.get("x-local-account"),"U1");
    const {scope} = await comparison.json();
    const connected = await write("demo-view",{...headers,"X-Case-Connect":"1"},{epoch:1,consented:true});
    const link = connected.headers.get("x-case-link");
    assert.ok(link && /^case_[\w-]{43}$/.test(link),"missing private case connection");
    const item = {service,postId,version};
    const preview = await linked(link,"preview",item);
    assert.equal(preview.status,200);
    assert.equal(preview.headers.get("access-control-allow-origin"),desk);
    assert.deepEqual(await preview.json(),{previewRef:"/preview/"+service+"/"+postId+"/"+version});
    return {headers,neighbor,target,receipt,label,generation,scope,link,item,personal:await grant(headers,1),other:await grant(neighbor,1)};
  } finally {
    if (child.exitCode === null) child.kill();
    await exit;
  }
}
