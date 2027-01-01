import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Site } from "../../platform/common.ts";
import { watchDesk } from "../../platform/web/session.mjs";
import { demoAccounts } from "../../platform/web/view.mjs";
import { createDemoConnections } from "./demo-connections.ts";
import { beginWithdrawal, finishDecision } from "../decision.ts";
import { siteOrigin } from "./public-lookup.ts";

const desk = "https://desk.example";
const view = "view_" + "a".repeat(43);
const scope = "cmp_" + "b".repeat(43);
const viewer = { role: "VIEWER", alias: "visitor", epoch: 7, site: "SOCIAL" };
const message = (data: unknown, origin: string, source: object, ports: MessagePort[] = []) =>
  Object.assign(new Event("message"), { origin, source, data, ports });

function setup(t: TestContext) {
  const opened: string[] = [];
  const makeWindow = () => Object.assign(new EventTarget(), {
    closed: false, postMessage: (_data: any, _origin: string, _ports: MessagePort[]) => {},
  });
  let target = makeWindow();
  const host = Object.assign(new EventTarget(), {
    open: (url: string, name: string) => {
      assert.equal(name, "_blank");
      opened.push(url);
      target = makeWindow();
      return target;
    },
    postMessage(data: unknown, origin: string) {
      assert.equal(origin, desk);
      host.dispatchEvent(message(data, new URL(opened.at(-1)!).origin, target));
    },
  });
  const links = createDemoConnections(host as unknown as Window);
  t.after(() => links.reset());
  const greet = (site: Site, source: object = target, origin = siteOrigin(site)) =>
    host.dispatchEvent(message({ type: "demo-ready", nonce: crypto.randomUUID(), epoch: 7, site }, origin, source));
  function next(site: Site, state: string) {
    return new Promise<void>(resolve => {
      const off = links.subscribe((peer, status) => {
        if (peer === site && status === state) { off(); resolve(); }
      });
    });
  }
  return { host, links, opened, greet, next, target: () => target };
}

test("112 both verified windows may close without retiring views or duplicating grants", { timeout: 3000 }, async t => {
  const { host, links, opened, greet, next, target } = setup(t);
  const windows = [];
  let accepted = 0;
  links.subscribe((_, state) => { if (state === "connected") accepted++; });
  assert.deepEqual([...opened], []);
  for (const site of ["SOCIAL", "VIDEO"] as const) {
    const connected = next(site, "connected");
    links.open(site, "lookup");
    let requests = 0;
    target().postMessage = (x, origin, [port]) => {
      requests++;
      assert.equal(origin, siteOrigin(site));
      assert.equal(x.type, "demo-connect");
      assert.equal(x.photo, false);
      const { id, nonce, epoch, purpose } = x;
      const reply = { type: "demo-connected", id, nonce, epoch, purpose, site, session: "stream.7",
        account: "U1", space: 9, view: { view, expiresAt: Date.now() + 10000 }, photo: null };
      port.postMessage(reply);
      port.postMessage(reply);
    };
    greet(site, target(), "https://wrong.example");
    greet(site, new EventTarget());
    assert.equal(requests, 0);
    greet(site);
    await connected;
    assert.equal(requests, 1);
    windows.push(target());
    assert.equal(links.siteWindow(site), target());
    assert.ok(!JSON.stringify(links.sessions.get(site)).includes(view));
    assert.equal(links.demoView(site)?.origin, siteOrigin(site));
  }
  assert.equal(links.sessions.get("VIDEO")!.tab, links.sessions.get("SOCIAL")!.tab);
  for (const popup of windows) popup.closed = true;
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(accepted, 2);
  for (const site of ["SOCIAL", "VIDEO"] as const) {
    assert.equal(links.siteWindow(site), null);
    assert.equal(links.demoView(site)?.view, view);
    assert.ok(links.sessions.has(site));
  }
  links.disconnect("VIDEO");
  assert.ok(links.sessions.has("SOCIAL"));
  assert.equal(links.sessions.has("VIDEO"), false);
  host.dispatchEvent(new Event("pagehide"));
  assert.equal(links.sessions.has("SOCIAL"), false);
  assert.deepEqual(opened, [siteOrigin("SOCIAL") + "/#connect", siteOrigin("VIDEO") + "/#connect"]);
});

test("reconnect rejects an old window, reused greeting, wrong reply, expired token and blocked popup", { timeout: 3000 }, async t => {
  const { host, links, greet, next, target } = setup(t);
  const ids = new Set<string>();
  links.open("VIDEO", "lookup");
  const stale = target();
  for (const patch of [{ site: "SOCIAL" }, { id: "old" }, { epoch: 8 }, { session: "stream.1" }, { purpose: "login" },
    { account: "OPERATOR" }, { space: 0 }, { extra: true }, { view: { view, expiresAt: Date.now() } },
    { photo: { scope, expiresAt: Date.now() + 10000 } }]) {
    links.open("VIDEO", "lookup");
    const ended = next("VIDEO", "ended");
    target().postMessage = (x, _, [port]) => {
      assert.ok(!ids.has(x.id));
      ids.add(x.id);
      port.postMessage({ ...x, type: "demo-connected", session: "stream.7", account: "U1", space: 9,
        view: { view, expiresAt: Date.now() + 10000 }, photo: null, ...patch });
    };
    greet("VIDEO", stale);
    assert.equal(links.state("VIDEO"), "waiting");
    greet("VIDEO");
    await ended;
    assert.ok(!links.sessions.has("VIDEO"));
  }
  links.open("VIDEO", "lookup");
  greet("VIDEO");
  greet("VIDEO");
  assert.equal(links.state("VIDEO"), "ended");
  t.mock.method(host, "open", () => null);
  links.open("VIDEO", "lookup");
  assert.equal(links.state("VIDEO"), "blocked");
});

function bridge(t: TestContext, purpose: "login" | "lookup", photo = false, network: Site = "SOCIAL", viewLifetime = 10000, paired=false, renewable=false, deferred=false) {
  const { host, links, target, next } = setup(t);
  // The pre-defer bridge remains supported while rolling out the two sites.
  if (!deferred) host.addEventListener("message",e=>{
    if ((e as MessageEvent).data.type==="demo-deferred-photo") e.stopImmediatePropagation();
  });
  const calls: string[] = [];
  const reserve: number[] = [];
  const viewDeadline=Date.now()+viewLifetime;
  links.open(network, purpose, photo, send => { reserve.push(1); send(); return true; });
  const peer = Object.assign(target(), { opener: host });
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = peer;
  globals.location = new URL(siteOrigin(network) + "/#connect");
  t.after(() => {
    peer.dispatchEvent(new Event("pagehide"));
    delete globals.window;
    delete globals.location;
  });
  let current = { ...viewer, site: network };
  let stream = "group";
  let acknowledge!: () => void;
  const accepted = new Promise<void>(resolve => { acknowledge = resolve; });
  const site = watchDesk(desk, network, () => current, () => stream, demoAccounts, () => {
    if (site.allowed()) acknowledge();
  });
  peer.postMessage = (data, origin, ports) => {
    assert.equal(origin, siteOrigin(network));
    if (data.type === "demo-disconnect" || data.type === "demo-focused") {
      peer.dispatchEvent(message(data, desk, host));
      return;
    }
    peer.dispatchEvent(message(data, "https://wrong.example", host, ports));
    peer.dispatchEvent(message(data, desk, {}, ports));
    assert.equal(calls.length, 0);
    peer.dispatchEvent(message(data, desk, host, ports));
    peer.dispatchEvent(message(data, desk, host, ports));
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url.startsWith("https://")) {
      assert.equal(init.credentials,"omit");
      if (renewable && url.endsWith("/compare/renew")) {
        assert.equal(new Headers(init.headers).get("x-photo-renewal"),"renew_"+"e".repeat(43));
        const body = JSON.parse(String(init.body));
        if (!body.close) {
          assert.deepEqual(body, deferred && body.start ? {consented:true,start:true} : {consented:true, previousExpiry:Date.now()});
          return Object.defineProperty(Response.json({scope:"cmp_"+"f".repeat(43),expiresAt:Date.now()+10000},{headers:{"Cache-Control":"no-store"}}),"url",{value:url});
        }
      }
      return Response.json(true);
    }
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    if (renewable && url.endsWith("/compare-scope"))
      assert.equal(new Headers(init.headers).get("x-photo-view"),view);
    const headers = { ...(renewable && url.endsWith("/compare-scope") && {"X-Photo-Renewal":"renew_"+"e".repeat(43)}),
      ...(paired && {"X-Case-Link":"case_"+"c".repeat(43)}), "X-Local-Space": "39", "X-Local-Session": "group.7", "X-Local-Account": "U1" };
    if (purpose === "login") {
      assert.equal(init.body, undefined);
      return Response.json(current, { headers });
    }
    assert.equal(init.method, "POST");
    if (deferred && url.endsWith("/compare-scope")) {
      assert.deepEqual(JSON.parse(String(init.body)),{epoch:7,consented:true,defer:true});
      return Response.json({deferred:true,expiresAt:viewDeadline},{headers});
    }
    assert.deepEqual(JSON.parse(String(init.body)), { epoch: 7, consented: true });
    return Response.json({ ...(url.endsWith("/demo-view") ? { view } : { scope }),
      expiresAt: url.endsWith("/demo-view") ? viewDeadline : Date.now()+10000 }, { headers });
  });
  return { host, links, calls, peer, next, reserve, site, accepted, start: () => site.update(current),
    replaceStream() { stream = "other"; },
    switchRole() { current = { ...current, role: "OPERATOR", epoch: 8 }; site.update(current); } };
}

test("closing the popup and a long model download do not consume the first photo grant",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const b=bridge(t,"lookup",true,"SOCIAL",3600000,true,true,true);
  b.start();
  await b.accepted;
  b.peer.closed=true;
  const control=new AbortController();
  b.links.bindPhoto("SOCIAL","original",control.signal);
  now+=1000000;
  assert.equal(b.links.photoState("SOCIAL"),"deferred");
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
  assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  assert.equal(await b.links.startPhoto("SOCIAL",AbortSignal.abort()),false);
  assert.equal(b.calls.length,2);
  const first=b.links.startPhoto("SOCIAL",control.signal);
  assert.equal(b.links.photoState("SOCIAL"),"starting");
  assert.equal(await b.links.startPhoto("SOCIAL",control.signal),false);
  assert.ok(await first);
  assert.equal(b.links.photoScope("SOCIAL")?.grant,"original");
  assert.equal(b.links.photoScope("SOCIAL")?.expiresAt,now+10000);
  now+=10000;
  beginWithdrawal();
  try {
    assert.ok(b.links.canRenewPhoto("SOCIAL"));
    assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  } finally { finishDecision(); }
  assert.equal(await b.links.startPhoto("SOCIAL",control.signal),false);
  assert.equal(b.calls.length,3);
  assert.ok(await b.links.renewPhoto("SOCIAL"));
  control.abort();
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
  assert.ok(b.links.demoView("SOCIAL"));
});

test("an unconfirmed first activation cannot be replayed or turn into a renewal",{timeout:3000},async t=>{
  const b=bridge(t,"lookup",true,"SOCIAL",3600000,true,true,true);
  b.start();
  await b.accepted;
  const control=new AbortController();
  b.links.bindPhoto("SOCIAL","original",control.signal);
  const sent:object[]=[];
  t.mock.method(globalThis,"fetch",async (_url:string,init:RequestInit)=>{
    sent.push(JSON.parse(String(init.body)));
    throw Error("lost response");
  });
  assert.equal(await b.links.startPhoto("SOCIAL",control.signal),false);
  assert.equal(await b.links.startPhoto("SOCIAL",control.signal),false);
  assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  assert.deepEqual(sent,[{start:true,consented:true},{close:true}]);
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
});

for (const mode of ["login", "public", "comparison"]) {
  test("site-window exchange uses only the authorized fixed paths for " + mode, { timeout: 3000 }, async t => {
    const b = bridge(t, mode === "login" ? "login" : "lookup", mode === "comparison");
    assert.deepEqual(b.calls, []);
    assert.equal(b.site.allowed(), false);
    const connected = b.next("SOCIAL", "connected");
    b.start();
    await connected;
    assert.equal(b.site.allowed(), false);
    await b.accepted;
    assert.equal(b.site.allowed(), true);
    assert.equal(b.links.sessions.get("SOCIAL")?.space, 39);
    assert.equal(b.links.demoView("SOCIAL")?.view, mode === "login" ? undefined : view);
    const lifetime = new AbortController();
    assert.equal(b.links.photoScope("SOCIAL"), undefined);
    b.links.bindPhoto("SOCIAL", "grant", lifetime.signal);
    b.links.bindPhoto("SOCIAL", "another", new AbortController().signal);
    assert.equal(b.links.photoScope("SOCIAL")?.scope, mode === "comparison" ? scope : undefined);
    if (mode === "comparison") assert.equal(b.links.photoScope("SOCIAL")?.grant, "grant");
    lifetime.abort();
    assert.equal(b.links.photoScope("SOCIAL"), undefined);
    assert.deepEqual(b.calls, mode === "login" ? ["/private/work/status-context"] : mode === "public"
      ? ["/private/demo-view"] : ["/private/demo-view", "/private/compare-scope"]);
    assert.equal(b.calls.length, b.reserve.length);
    const ended = b.next("SOCIAL", "ended");
    if (mode === "login") b.peer.dispatchEvent(new Event("hashchange"));
    else b.switchRole();
    await ended;
    assert.equal(b.site.allowed(), false);
    assert.equal(b.links.siteWindow("SOCIAL"), null);
    assert.equal(b.links.photoScope("SOCIAL"), undefined);
    assert.equal(b.links.demoView("SOCIAL"), undefined);
  });
}

test("a session change during view issuance discards the late reply before photo issuance", { timeout: 3000 }, async t => {
  const b = bridge(t, "lookup", true);
  const ended = b.next("SOCIAL", "ended");
  b.start();
  b.replaceStream();
  await ended;
  assert.deepEqual(b.calls, ["/private/demo-view"]);
  assert.equal(b.links.sessions.has("SOCIAL"), false);
});

test("expiry blocks a suspended tab synchronously before periodic cleanup, and logout never reuses the port",
  { timeout: 3000 }, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const b = bridge(t, "lookup", true);
    const connected = b.next("SOCIAL", "connected");
    b.start();
    await connected;
    b.links.bindPhoto("SOCIAL", "grant", new AbortController().signal);
    assert.ok(b.links.photoScope("SOCIAL"));
    now = b.links.sessions.get("SOCIAL")!.expires;
    assert.equal(b.links.sessions.has("SOCIAL"), false);
    assert.equal(b.links.demoView("SOCIAL"), undefined);
    assert.equal(b.links.photoScope("SOCIAL"), undefined);
    assert.equal(b.site.allowed(), false);
    const ended = b.next("SOCIAL", "ended");
    b.site.update(undefined);
    await ended;
    b.start();
    assert.equal(b.calls.length, 2);
  });

test("changing model retires pending windows, public and photo capabilities but preserves the verified viewer", async t => {
  const b = bridge(t, "lookup", true);
  const connected = b.next("SOCIAL", "connected");
  b.start();
  await connected;
  const login = b.links.sessions.get("SOCIAL");
  assert.ok(login);
  b.links.bindPhoto("SOCIAL", "old", new AbortController().signal);
  assert.ok(b.links.photoScope("SOCIAL"));
  b.links.open("VIDEO", "lookup");
  assert.equal(b.links.state("VIDEO"), "waiting");
  b.links.changeSettings();
  assert.equal(b.links.state("VIDEO"), "ended");
  assert.equal(b.links.sessions.get("SOCIAL"), login);
  assert.equal(b.links.demoView("SOCIAL"), undefined);
  b.links.bindPhoto("SOCIAL", "new", new AbortController().signal);
  assert.equal(b.links.photoScope("SOCIAL"), undefined);
  assert.equal(b.calls.length, 2);
  b.links.reset();
  assert.equal(b.links.sessions.get("SOCIAL"), undefined);
});

for (const site of ["SOCIAL", "VIDEO"] as const) {
  test("112 " + site + " close before confirmation rejects a delayed success", { timeout: 2000 }, async t => {
    const { links, greet, target, next } = setup(t);
    links.open(site, "lookup");
    const ended = next(site, "ended");
    target().postMessage = (x, _, [port]) => {
      target().closed = true;
      port.postMessage({ ...x, type: "demo-connected", session: "stream.7", account: "U1", space: 9,
        view: { view, expiresAt: Date.now() + 10000 }, photo: null });
    };
    greet(site);
    await ended;
    assert.equal(links.demoView(site), undefined);
    assert.equal(links.sessions.has(site), false);
  });
}

for (const network of ["SOCIAL", "VIDEO"] as const) for (const denied of ["none", "focus", "close", "delayed"]) {
  test("112 " + network + " original opener only, closure and manual fallback, denied=" + denied, { timeout: 2000 }, async t => {
    const b = bridge(t, "lookup", true, network);
    let focused = 0, closed = 0, observations = 0;
    Object.assign(b.host, { focus() { focused++; },
      document: { visibilityState: "visible", hasFocus: () => denied !== "focus" && (denied !== "delayed" || ++observations === 2) } });
    Object.assign(b.peer, { close() {
      closed++;
      if (denied === "close") return;
      b.peer.dispatchEvent(new Event("pagehide"));
      b.peer.closed = true;
    } });
    assert.equal(b.site.returnToDesk(), false);
    b.start();
    await b.accepted;
    const life = new AbortController();
    b.links.bindPhoto(network, "current", life.signal);
    assert.equal(await b.site.returnToDesk(), denied === "none" || denied === "delayed");
    assert.equal(focused, 1);
    assert.equal(closed, denied === "focus" ? 0 : 1);
    assert.ok(b.links.demoView(network));
    assert.equal(b.links.photoScope(network)?.grant, "current");
    b.links.disconnect(network);
    assert.equal(b.links.demoView(network), undefined);
    assert.equal(b.links.photoScope(network), undefined);
  });
}

for (const owner of [{ account: "U2", space: 9 }, { account: "U1", space: 10 }]) {
  test("112 wrong account or space cannot obtain comparison permission " + owner.account, { timeout: 2000 }, async t => {
    const { links, greet, target, next } = setup(t);
    let count = 0;
    links.open("VIDEO", "lookup", true, send => { count++; send(); return true; }, owner);
    target().postMessage = (x, _, [port]) => port.postMessage({
      type: "demo-photo-ready", id: x.id, session: "stream.7", account: "U1", space: 9 });
    const ended = next("VIDEO", "ended");
    greet("VIDEO");
    await ended;
    assert.equal(count, 1);
    assert.equal(links.demoView("VIDEO"), undefined);
    assert.equal(links.photoScope("VIDEO"), undefined);
  });
}

test("112 live popup invalidates only its own issuance after session replacement", { timeout: 2000 }, async t => {
  const b = bridge(t, "lookup", true);
  b.start();
  await b.accepted;
  b.host.dispatchEvent(message({ type: "demo-ended", id: "old" }, siteOrigin("SOCIAL"), b.peer));
  assert.ok(b.links.demoView("SOCIAL"));
  const ended = b.next("SOCIAL", "ended");
  b.replaceStream();
  b.site.update(viewer);
  await ended;
  assert.equal(b.links.sessions.has("SOCIAL"), false);
  assert.equal(b.site.allowed(), false);
});

test("112 closed popup still expires on its deadline without a renewal request", { timeout: 2000 }, async t => {
  const { links, target, next, greet, opened } = setup(t);
  const reasons: string[] = [];
  links.subscribe((_, state, __, reason) => { if (state === "ended") reasons.push(reason!); });
  const accepted = next("VIDEO", "connected"), ended = next("VIDEO", "ended");
  links.open("VIDEO", "lookup");
  target().postMessage = (x, _, [port]) => port.postMessage({
    ...x, type: "demo-connected", session: "stream.7", account: "U1", space: 9,
    view: { view, expiresAt: Date.now() + 100 }, photo: null });
  greet("VIDEO");
  await accepted;
  target().closed = true;
  assert.ok(links.demoView("VIDEO"));
  await ended;
  assert.equal(links.demoView("VIDEO"), undefined);
  assert.deepEqual(reasons, ["expired"]);
  assert.equal(opened.length, 1);
});

test("112 lookup follows the server beyond five minutes until case reset, without reviving photo access", {timeout:3000}, async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const b = bridge(t, "lookup", true, "SOCIAL", 900_000);
  const connected = b.next("SOCIAL", "connected");
  b.start();
  await connected;
  b.links.bindPhoto("SOCIAL", "grant", new AbortController().signal);
  assert.ok(b.links.photoScope("SOCIAL"));
  const until = now + 900_000;
  b.peer.closed = true;
  now += 300_001;
  assert.equal(b.links.sessions.get("SOCIAL")?.expires, until);
  assert.equal(b.links.demoView("SOCIAL")?.expiresAt, until);
  assert.equal(b.links.photoScope("SOCIAL"), undefined);
  assert.equal(b.calls.length, 2);
  b.links.reset();
  assert.equal(b.links.demoView("SOCIAL"), undefined);
  assert.equal(b.links.sessions.has("SOCIAL"), false);
});

for(const mode of ["late-focus","late-visible","revoked","no-focus","superseded","stale-ack"]) {
  test("113 return attestation " + mode,{timeout:3500}, async t=>{
    const network=mode==="late-visible"?"VIDEO":"SOCIAL";
    const b=bridge(t,"lookup",true,network);
    let focused=mode==="late-visible",closes=0,asks=0;
    const doc=Object.assign(new EventTarget(),{visibilityState:mode==="late-visible"?"hidden":"visible",hasFocus:()=>focused});
    Object.assign(b.host,{focus(){asks++},document:doc});
    Object.assign(b.peer,{close(){closes++; b.peer.closed=true;}});
    b.start();await b.accepted;
    const before=b.calls.slice(),sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
    const messages:unknown[]=[];
    const capture=b.peer.postMessage;
    if(mode==="stale-ack"){
      focused=true;
      b.peer.postMessage=(data,o,ports)=>{if(data.type==="demo-focused") messages.push(data);else capture(data,o,ports)};
    }
    const first=b.site.returnToDesk();
    assert.equal(b.site.returnToDesk(),first);
    await sleep(mode==="late-visible" ? 850 : 270);
    assert.equal(closes,0);
    if(mode==="revoked")b.links.disconnect(network);
    if(mode==="superseded")b.links.open(network,"lookup");
    if(mode==="stale-ack"){
      assert.equal(await first,false);
      assert.ok(messages.length);
      const second=b.site.returnToDesk();
      b.peer.dispatchEvent(message(messages[0],desk,b.host));
      await sleep(15);
      assert.equal(closes,0);
      b.peer.dispatchEvent(message(messages.at(-1),desk,b.host));
      assert.equal(await second,true);assert.equal(closes,1);return;
    }
    if(mode!=="no-focus")focused=true;
    doc.visibilityState="visible";
    if(mode==="late-visible")doc.dispatchEvent(new Event("visibilitychange"));
    else b.host.dispatchEvent(new Event("focus"));
    const expected=mode==="late-focus"||mode==="late-visible";
    const ok=await first;
    assert.equal(ok,expected);assert.equal(asks,1);assert.equal(closes,Number(expected));
    assert.deepEqual(b.calls,before);
    if(mode==="revoked"||mode==="superseded")assert.equal(b.links.demoView(network),undefined);
    else assert.ok(b.links.demoView(network));
    focused=true;doc.dispatchEvent(new Event("visibilitychange"));b.host.dispatchEvent(new Event("focus"));
    await sleep(10);assert.equal(closes,Number(expected));
  });
}

test("113 returning from a separate login keeps the preview or status window", async t => {
  const b = bridge(t,"login");
  Object.assign(b.host,{focus(){},document:{visibilityState:"visible",hasFocus:()=>true}});
  Object.assign(b.peer,{close(){assert.fail("login window was closed")}});
  b.start();
  await b.accepted;
  assert.equal(await b.site.returnToDesk(),true);
  assert.equal(b.links.siteWindow("SOCIAL"),b.peer);
});

for (const site of ["SOCIAL","VIDEO"] as const) test("113 case link survives popup close and ends on withdrawal "+site, async t=>{
  const b=bridge(t,"lookup",false,site,30000,true);
  b.start();
  await b.accepted;
  b.peer.closed=true;
  b.peer.dispatchEvent(new Event("pagehide"));
  assert.equal(b.links.siteWindow(site),null);
  assert.equal(b.links.demoView(site)?.view,view);
  const peer=b.links.reportPeer(site);
  assert.ok(peer && !peer.closed);
  assert.deepEqual(b.calls,["/private/demo-view"]);
  assert.doesNotMatch(JSON.stringify(b.links.sessions.get(site)),/case_|view_/);
  b.links.disconnect(site);
  assert.ok(peer.closed);
  assert.equal(b.links.reportPeer(site),undefined);
  assert.deepEqual(b.calls,["/private/demo-view",siteOrigin(site)+"/case-report/close"]);
});

test("113 popup-free preview, number and submission use the original grant and fail closed on a changed session",async t=>{
  const {readPreview}=await import("../drafting/preview.ts");
  const {reportChannel}=await import("../drafting/report-channel.ts");
  const b=bridge(t,"lookup",false,"SOCIAL",30000,true);
  b.start();
  await b.accepted;
  b.peer.closed=true;
  b.peer.dispatchEvent(new Event("pagehide"));
  const access=()=>b.links.reportPeer("SOCIAL") ?? null;
  const ops:string[]=[];
  let lost=false;
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    assert.equal(init.credentials,"omit");
    assert.equal(init.redirect,"error");
    assert.equal(new Headers(init.headers).get("X-Case-Link"),"case_"+"c".repeat(43));
    assert.equal(new Headers(init.headers).has("X-Demo-View"),false);
    const op=url.split("/").at(-1)!;
    ops.push(op);
    if (lost) return new Response("{}",{status:403});
    const value=op==="preview"?{previewRef:"/preview/PROFILE/17/2"}:
      op==="number"?{requestId:"RQ_test",expiresAt:Date.now()+120000}:op==="send"?{code:"PENDING"}:true;
    return Response.json(value);
  });
  const signal=new AbortController();
  t.after(()=>signal.abort());
  const where={site:"SOCIAL",service:"PROFILE",postId:"17",version:2} as const;
  const preview=await readPreview(access,where,signal.signal,signal.signal);
  assert.ok(preview);
  const channel=reportChannel(access);
  assert.equal(await channel.number(preview,signal.signal,()=>false,5000),undefined);
  assert.deepEqual(ops,["preview"]);
  const ticket=await channel.number(preview,signal.signal,()=>true,5000);
  assert.ok(ticket);
  const send=await channel.open(preview,ticket.requestId,signal.signal);
  assert.ok(send);
  assert.deepEqual(ops,["preview","number","ready"]);
  assert.deepEqual(await send({postId:"17",formId:"F1",category:"NCII",requestId:ticket.requestId}),{code:"PENDING"});
  assert.equal(await channel.open(preview,ticket.requestId,signal.signal),undefined);
  lost=true;
  assert.equal(await readPreview(access,where,signal.signal,signal.signal),undefined);
  assert.equal(access(),null);
  assert.deepEqual(ops,["preview","number","ready","send","preview","close"]);
});

test("ticket rejection before the local deadline drops only the photo scope",async t=>{
  const b=bridge(t,"lookup",true,"SOCIAL",60000,true,true);
  b.start();
  await b.accepted;
  b.links.bindPhoto("SOCIAL","original",new AbortController().signal);
  const original=b.links.photoScope("SOCIAL")!;
  const report=b.links.reportPeer("SOCIAL");
  const changes:Site[]=[];
  b.links.onPhotoChange(site=>changes.push(site));
  b.links.rejectPhoto("VIDEO");
  assert.equal(b.links.photoState("SOCIAL"),"active");
  b.links.rejectPhoto("SOCIAL");
  assert.deepEqual(changes,["SOCIAL"]);
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
  assert.equal(b.links.photoState("SOCIAL"),"expired");
  assert.equal(b.links.canRenewPhoto("SOCIAL"),true);
  assert.equal(b.links.demoView("SOCIAL")!.view,view);
  assert.equal(b.links.reportPeer("SOCIAL"),report);
  assert.equal(b.calls.some(url=>url.endsWith("/compare/renew")),false);
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(body.close) return Response.json(true);
    assert.equal(body.previousExpiry,original.expiresAt);
    return Object.defineProperty(Response.json({scope:"cmp_"+"f".repeat(43),expiresAt:original.expiresAt+10000},
      {headers:{"Cache-Control":"no-store"}}),"url",{value:url});
  });
  assert.equal(await b.links.renewPhoto("SOCIAL"),true);
  assert.equal(b.links.photoState("SOCIAL"),"active");
});

test("renewal tolerates a slow clock and keeps a transient failure retryable only by explicit request",async t=>{
  let now=Date.now();
  t.mock.method(Date,"now",()=>now);
  const b=bridge(t,"lookup",true,"SOCIAL",3600000,true,true);
  b.start();
  await b.accepted;
  b.links.bindPhoto("SOCIAL","original",new AbortController().signal);
  now=b.links.photoScope("SOCIAL")!.expiresAt;
  const original=now, serverExpiry=now+905000;
  const requests:number[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(body.close) return Response.json(true);
    requests.push(body.previousExpiry);
    if(requests.length===1) throw new TypeError("offline");
    if(requests.length===3) return new Response(null,{status:409});
    if(requests.length===4) return new Response(null,{status:403});
    return Object.defineProperty(Response.json({scope:"cmp_"+"f".repeat(43),expiresAt:serverExpiry},
      {headers:{"Cache-Control":"no-store"}}),"url",{value:url});
  });
  assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
  assert.equal(b.links.canRenewPhoto("SOCIAL"),true);
  assert.deepEqual(requests,[original]);
  assert.equal(await b.links.renewPhoto("SOCIAL"),true);
  assert.equal(b.links.photoScope("SOCIAL")?.expiresAt,original+900000);
  now+=900000;
  assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  assert.deepEqual(requests,[original,original,serverExpiry]);
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
  assert.equal(b.links.canRenewPhoto("SOCIAL"),true);
  now=serverExpiry;
  assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  assert.deepEqual(requests,[original,original,serverExpiry,serverExpiry]);
  assert.equal(b.links.canRenewPhoto("SOCIAL"),false);
});

test("photo-only renewal preserves the original view and report channel and ignores late or duplicate work",async t=>{
  let now = Date.now();
  t.mock.method(Date,"now",()=>now);
  const b=bridge(t,"lookup",true,"SOCIAL",60000,true,true);
  b.start();
  await b.accepted;
  const life = new AbortController();
  b.links.bindPhoto("SOCIAL","original",life.signal);
  const report = b.links.reportPeer("SOCIAL"), viewer = b.links.sessions.get("SOCIAL");
  assert.ok(report && viewer);
  assert.equal(b.links.canRenewPhoto("SOCIAL"),false);
  now = b.links.photoScope("SOCIAL")!.expiresAt;
  assert.equal(b.links.photoState("SOCIAL"),"expired");
  assert.equal(b.links.canRenewPhoto("SOCIAL"),true);
  assert.equal(b.links.canRenewPhoto("VIDEO"),false);
  const first = b.links.renewPhoto("SOCIAL");
  assert.equal(b.links.photoState("SOCIAL"),"renewing");
  assert.equal(await b.links.renewPhoto("SOCIAL"),false);
  assert.equal(await first,true);
  assert.equal(b.links.photoScope("SOCIAL")?.grant,"original");
  assert.equal(b.links.photoScope("SOCIAL")?.scope,"cmp_"+"f".repeat(43));
  now = b.links.photoScope("SOCIAL")!.expiresAt;
  const stale = b.links.renewPhoto("SOCIAL");
  life.abort();
  assert.equal(await stale,false);
  assert.equal(b.links.photoScope("SOCIAL"),undefined);
  assert.equal(b.links.canRenewPhoto("SOCIAL"),false);
  assert.equal(b.links.reportPeer("SOCIAL"),report);
  assert.equal(b.links.sessions.get("SOCIAL"),viewer);
  assert.equal(b.links.demoView("SOCIAL")?.view,view);
});
