import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

// Node 24 lets this loopback client supply the site's Origin and session
// cookies. Attach listeners before the upgrade can deliver the first frame.
function watch(origin, headers) {
  const ws = new WebSocket(origin.replace(/^http:/, "ws:") + "/private/events", {headers});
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
export async function checkWorker(config, row, desk, env) {
  const dir = mkdtempSync(join(tmpdir(), "plj-workerd-"));
  const secret = randomBytes(32).toString("base64url");
  let saved;
  try {
    saved = await run(config, row, desk, env, dir, secret);
    if (saved) await run(config, row, desk, env, dir, secret, saved);
    console.log("Local workerd passed", row.site);
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
}

async function run(config, row, desk, env, dir, secret, saved) {
  const args = ["node_modules/wrangler/bin/wrangler.js","dev","--config",config,"--local",
    "--ip","127.0.0.1","--port","0","--inspector-port","0","--local-upstream",row.host,
    "--upstream-protocol","https","--persist-to",dir];
  // This value exists only for the two local processes of this check.
  if (row.site !== "DESK") args.push("--var", "SPACE_SECRET:" + secret);
  const child = spawn(process.execPath,args,{env:{...env,NO_COLOR:"1"},stdio:["ignore","pipe","pipe"]});
  const exit = once(child,"exit");
  let output = "";
  child.stdout.on("data", chunk => { output = (output + chunk).slice(-16384); });
  child.stderr.resume();
  try {
    let origin;
    for (let i=0; i<200 && child.exitCode === null; ++i) {
      origin = output.match(/Ready on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (origin) break;
      await delay(100);
    }
    if (!origin) throw Error("LOCAL_WORKER_START_FAILED");
    async function probe(path, init = {}) {
      return fetch(origin + path,{redirect:"manual",signal:AbortSignal.timeout(5000),...init});
    }
    const open = async () => {
      const result = await probe("/private/session",{method:"POST", headers:{Origin:row.origin}});
      assert.equal(result.status,204,"local DO session");
      assert.equal(result.headers.get("x-demo-events"),"websocket");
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
    const lookup = async (view, expected, status = 200) => {
      const result = await probe("/mcp",{method:"POST",credentials:"omit",
        headers:{Origin:desk,"Content-Type":"application/json",...(view === undefined ? {} : {"X-Demo-View":view})},
        body:JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"get_post_public",arguments:location}})});
      assert.equal(result.status,status);
      assert.equal(result.headers.get("access-control-allow-origin"),desk);
      assert.equal(result.headers.get("cache-control"),"no-store");
      assert.ok(!result.headers.has("set-cookie") && !result.headers.has("access-control-allow-credentials"));
      if (status === 200) assert.equal((await result.json()).result.structuredContent.code,expected);
    };
    if (saved) {
      const {headers, neighbor, target, receipt, label, generation} = saved;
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
      assert.ok((await image.arrayBuffer()).byteLength > 100);
      assert.equal((await compare("image",{ticket})).status,403);
      await lookup("",null,403);
      const other = watch(origin,neighbor);
      await other.expect({epoch:1,revision:1});
      const first = watch(origin,headers);
      await first.expect({epoch:1,revision:1});
      const context = await probe("/private/work/protect-context",{headers});
      const protectedPost = await write("work/protect",{...headers,"If-Match":context.headers.get("etag")},
        {kind:"PROTECT",ref:"T1",requestId:"QP"});
      assert.equal((await protectedPost.json()).code,"RESOLVED");
      await first.expect({type:"registrations-changed"});
      assert.equal((await write("role",headers,{epoch:1,identity:"OPERATOR"})).status,200);
      await first.closed();
      await lookup(saved.personal,null,403);
      const tabs = [watch(origin,headers), watch(origin,headers)];
      for (const tab of tabs) await tab.expect({epoch:2,revision:1});
      assert.equal((await write("moderate",headers,{...location,version:video ? 1 : 2,epoch:2,operation:"PRIVATE"})).status,200);
      for (const tab of tabs) await tab.expect({epoch:2,revision:2});
      assert.equal((await write("role",headers,{epoch:2,identity:"VIEWER"})).status,200);
      for (const tab of tabs) await tab.closed();
      const current = watch(origin,headers);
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
    for (const path of ["/agent-manifest.json","/" + row.site.toLowerCase() + ".network.json"]) {
      const result = await probe(path);
      assert.equal(result.status,200);
      assert.equal(result.headers.get("access-control-allow-origin"),"*");
      assert.match(result.headers.get("content-type"),/^application\/json/);
      await result.json();
    }
    if (row.site === "DESK") {
      const missing = await probe("/missing.network.json");
      assert.equal(missing.status,404);
      assert.doesNotMatch(missing.headers.get("content-type") ?? "",/text\/html/i);
      assert.equal((await probe("/desk/chat/ui/main.js")).status,200);
      return;
    }
    for (const path of ["/missing.network.json","/_internal/media/harbour.jpg",
      "/_internal/compare/manifest.json","/%5finternal/media/harbour.jpg","//_internal/media/harbour.jpg",
      "/_internal%2fmedia/harbour.jpg","/private/play/VIDEO/51/1","/local/80/state"])
      for (const method of ["GET","HEAD"]) {
        const result = await probe(path,{method});
        assert.ok([400,403,404].includes(result.status),path + " " + result.status);
        await result.body?.cancel();
      }
    const post = video ? "/VIDEO/51" : "/PROFILE/17";
    assert.equal((await probe(post)).status,200);
    assert.equal((await probe("/private/session",{method:"POST",headers:{Origin:desk}})).status,403);
    const headers = await open(), neighbor = await open();
    assert.equal((await probe("/private/state",{headers})).status,200);
    const media = "/private/" + (video ? "play" : "preview") + post + (video ? "/1" : "/2");
    const bytes = await probe(media,{headers:{...headers,Range:"bytes=2-5"}});
    assert.equal(bytes.status,206);
    assert.match(bytes.headers.get("content-range"),/^bytes 2-5\/\d+$/);
    assert.equal((await bytes.arrayBuffer()).byteLength,4);
    const mcp = await probe("/mcp",{method:"POST",headers:{Origin:desk,"Content-Type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/list"})});
    assert.equal(mcp.headers.get("access-control-allow-origin"),desk);
    assert.ok((await mcp.json()).result.tools.some(t => t.name === "get_post_public"));
    const view = await probe("/private/work/context",{headers});
    const label = view.headers.get("x-local-session"), generation = view.headers.get("x-local-space");
    assert.ok(label && Number(generation) > 0);
    const {reportTag:target, postId, service} = (await view.json()).posts[0];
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
    return {headers,neighbor,target,receipt,label,generation,scope,personal:await grant(headers,1),other:await grant(neighbor,1)};
  } finally {
    if (child.exitCode === null) child.kill();
    await exit;
  }
}
