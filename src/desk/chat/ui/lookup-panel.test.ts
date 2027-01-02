import { exclusion } from "./lookup-command.ts";
import assert from "node:assert/strict";
import test from "node:test";
import type { DemoConnections } from "../../executor/demo-connections.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { startInvestigation } from "../../investigation/investigation.ts";
import type { Site } from "../../investigation/intake.ts";
import { lookupPanel, reviewButton, reviewHoldReason } from "./lookup-panel.ts";

// The real lookup panel, grant, pause handle and ledger. Only the DOM,
// popup handshake and the two HTTP replies are simulated.
class Node {
  dataset: Record<string,string> = {};
  children: Node[] = [];
  textContent = "";
  value = "";
  isConnected = true;
  onclick?: () => void;
  querySelector(_selector:string) {
    return null; // No board rows or draft editor in these lookup fixtures.
  }
  get ownerDocument() { return document; }
  append(...nodes: Node[]) { this.children.push(...nodes.filter(n => n instanceof Node)); }
  replaceChildren(...nodes: Node[]) { this.children = nodes; }
  addEventListener(_: string, run: () => void) { this.onclick = run; }
  setAttribute() {}
  find(label: string): Node | undefined {
    if (this.textContent === label) return this;
    for (const child of this.children) {
      const found = child.find(label);
      if (found) return found;
    }
  }
}

for (const action of ["Pause investigation", "View current results"]) {
  test(action + " cancels pending connections and ignores late handshakes and photo completion", { timeout: 3000 }, async t => {
    const roots = new Map<string, Node>();
    const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
      createElement: () => new Node(),
      querySelector: (s: string) => {
        if (!roots.has(s)) roots.set(s, new Node());
        return roots.get(s);
      },
    } });
    let close: (() => void) | undefined;
    t.after(() => {
      close?.();
      if (saved) Object.defineProperty(globalThis, "document", saved);
      else Reflect.deleteProperty(globalThis, "document");
    });
    const find = (text: string) => roots.get("#site-access")?.find(text) ?? roots.get("#checks")?.find(text);
    const click = (text: string) => {
      const hit = find(text);
      assert.ok(hit?.onclick, text);
      hit.onclick();
    };
    const owner = { caseId: "case", person: "person" };
    const expires = Date.now() + 60_000;
    const login = (site: Site) => ({ ...owner, site, origin: siteOrigin(site), account: "U1",
      space: 1, session: "s", tab: "t", expires });
    const sessions = new Map<Site, ReturnType<typeof login>>([["SOCIAL", login("SOCIAL")]]);
    const desk = startInvestigation({ ...owner, type: "NCII", types: ["NCII"], subject: "SELF_ADULT",
      region: "US", intimate: true }, site => sessions.get(site));
    assert.ok("authorize" in desk);
    t.mock.method(desk, "eligibility", () => undefined); // Independent reference submission stays closed.
    const config = localLimits();
    const view = action === "View current results";
    if (view) config.limits.remote = 1;
    let reviewed=0;
    t.mock.method(desk,"offerDiscoveryReview",()=>Object.assign(
      ()=>{reviewed++;return true;},{targets:[]}));
    const ledger = createReadLedger(config);
    let listener!: Parameters<DemoConnections["subscribe"]>[0];
    let reserve!: NonNullable<Parameters<DemoConnections["open"]>[3]>;
    let waiting = false;
    const links: DemoConnections = {
      sessions, subscribe(run) { listener = run; return () => true; },
      state: site => waiting && site === "VIDEO" ? "waiting" : undefined,
      open(site, purpose, _, send) { reserve = send!; waiting = true; listener(site, "waiting", purpose); },
      disconnect(site) { waiting = false; sessions.delete(site); listener(site, "ended", "lookup"); },
      demoView: site => sessions.has(site) ? { site, origin: siteOrigin(site), expiresAt: expires, view: "view_" + "x".repeat(43) } : undefined,
      bindPhoto() {}, photoScope: () => undefined, siteWindow: () => null, reportPeer: () => undefined, reset() {}, changeSettings() {},
    };
    const consent = { scope: "LIST", explore: true, lookup: true } as const;
    const ui = lookupPanel(desk, new Map([["SOCIAL", consent], ["VIDEO", consent]]), () => {},
      () => assert.fail(), sessions, { links, ledger });
    close = ui.end;
    let started!: () => void, release!: () => void;
    const first = new Promise<void>(resolve => { started = resolve; });
    const reply = new Promise<void>(resolve => { release = resolve; });
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      calls.push(url);
      started();
      await reply;
      const body = { networks: [{ name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" }] };
      return Object.defineProperty(Response.json(body), "url", { value: url });
    });
    const work = ui.advance();
    await first;
    click("Connect Frame");
    assert.equal(waiting, true);
    if (view) { release(); await work; }
    assert.equal(find("Review possible alterations"),undefined);
    click(action);
    if (view) {
      assert.equal(roots.get("#checks")!.dataset.viewing,"true");
      click("Review possible alterations");
      assert.equal(reviewed,1);
      assert.equal(ledger.report().limits.remote,1);
    } else assert.equal(find("Review possible alterations"),undefined);
    assert.equal(waiting, false);
    assert.equal(find("Connect Frame"), undefined);
    assert.equal(find("Use only the connected site for now"), undefined);
    assert.ok(find("Withdraw Weave permission"));
    assert.equal(reserve(() => assert.fail("No dispatch while paused")), false);
    sessions.set("VIDEO", login("VIDEO"));
    listener("VIDEO", "connected", "lookup");
    assert.equal(desk.publicScope("VIDEO"), undefined);
    await ui.advance(); // A registration finishing after the click must not resume the lookup.
    release();
    await work;
    assert.equal(calls.length, 1);
    assert.equal(ledger.report().used.remote, 1);
    click(view ? "Continue" : "Resume investigation");
    await new Promise<void>(done => setImmediate(done));
    assert.deepEqual(calls, ["/agent-manifest.json", "/social.network.json"].map(path => siteOrigin("SOCIAL") + path));
    assert.equal(ledger.report().limits.remote, view ? 1 + config.add.remote : config.limits.remote);
    click("Withdraw Weave permission");
    assert.equal(desk.publicScope("SOCIAL"), undefined);
  });
}

test("17 single question offers private review and explains a hold without ranking",()=>{
  assert.match(reviewButton(1),/Review this question/);
  assert.doesNotMatch(reviewButton(1),/prioritiz/);
  assert.match(reviewButton(2),/prioritize groups/);
  assert.match(reviewHoldReason("GOAL"),/your request/);
  assert.match(reviewHoldReason("CONTEXT"),/public post/);
  assert.match(reviewHoldReason("FACT"),/only you can confirm/);
  for (const code of ["GOAL","CONTEXT","FACT",undefined]) {
    assert.match(reviewHoldReason(code),/on hold.*held posts.*another review.*Neither sends a report/);
    assert.doesNotMatch(reviewHoldReason(code),/No group selected|try again/i);
  }
});

test("30 finish notice and explicit resume control",async t=>{
  const ui=await import("./lookup-panel.ts");
  const saved=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>new Node()}});
  t.after(()=>{if(saved)Object.defineProperty(globalThis,"document",saved);else Reflect.deleteProperty(globalThis,"document")});
  let clicks=0;
  assert.match(ui.finishNotice(false,true),/Unchecked sources/);
  assert.match(ui.finishNotice(false,false),/discovery ended/);
  assert.equal(ui.discoveryControl(false,()=>clicks++),undefined);
  const control=ui.discoveryControl(true,()=>clicks++)!;
  assert.equal(control.textContent,"Resume investigation");
  (control as unknown as Node).onclick!();
  assert.equal(clicks,1);
});

for(const mode of ["frame","mixed","both","late"]) test("31 grant scope "+mode,async()=>{
  const {reviewGrants}=await import("./lookup-panel.ts");
  const {reviewQueue}=await import("./scoped-answers.ts");
  const queue=reviewQueue();
  const sites={VIDEO:new AbortController(),SOCIAL:new AbortController()};
  const access=(site:Site)=>sites[site].signal.aborted?undefined:sites[site].signal;
  const rows: {site:Site}[]=mode==="frame"?[{site:"VIDEO"}]:[{site:"VIDEO"},{site:"SOCIAL"}];
  let calls=0;
  function review(coverage:typeof rows) {
    const signals=reviewGrants(coverage,access);
    if(!signals.length)return;
    calls++;
    const owner=AbortSignal.any(signals);
    const proposal=queue.next([{ref:"V",target:"VIDEO/51",version:1,post:{service:"VIDEO"},matchedCopy:false}],()=>{}).proposal!;
    return {owner,apply:()=>proposal.apply(proposal.facts[0].ref,["SYNTHETIC"],owner)};
  }
  const first=review(rows)!;
  const advice=()=>queue.suggest("VIDEO/51",1,["SYNTHETIC"]);
  if(mode==="mixed"||mode==="both"){assert.ok(first.apply());assert.equal(advice(),"SYNTHETIC");}
  sites.SOCIAL.abort();
  if(mode==="both")sites.VIDEO.abort();
  if(mode==="frame"){
    assert.ok(!first.owner.aborted && first.apply());
    assert.equal(advice(),"SYNTHETIC");
  }else{
    assert.ok(first.owner.aborted);
    assert.equal(advice(),undefined);
    assert.equal(first.apply(),false);
    assert.equal(review(rows),undefined);
    const fresh=review([{site:"VIDEO"}]);
    if(mode==="both")assert.equal(fresh,undefined);
    else assert.ok(fresh?.apply());
  }
  assert.equal(calls,mode==="mixed"||mode==="late"?2:1);
});

test("112 expiry keeps one site's image choice, isolates details and requires fresh approval", async t => {
  const roots = new Map<string, Node>();
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => new Node(),
    querySelector(s: string) {
      if (!roots.has(s)) roots.set(s, new Node());
      return roots.get(s);
    },
  } });
  let close: (() => void) | undefined;
  t.after(() => {
    close?.();
    if (saved) Object.defineProperty(globalThis, "document", saved);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("no reference was registered"));
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const owner = { caseId: "case", person: "person" };
  const login = (site: Site, expires: number) => ({ ...owner, site, origin: siteOrigin(site), account: "U1",
    space: 1, session: "s", tab: "t", expires });
  const sessions = new Map<Site, ReturnType<typeof login>>([
    ["SOCIAL", login("SOCIAL", now + 10000)], ["VIDEO", login("VIDEO", now + 300000)],
  ]);
  const desk = startInvestigation({ ...owner, purpose: "FACE_DISCOVERY", type: null, types: [],
    subject: "SELF_ADULT", region: "US", intimate: null }, site => sessions.get(site));
  assert.ok("authorize" in desk);
  t.mock.method(desk, "eligibility", () => undefined);
  let listener!: Parameters<DemoConnections["subscribe"]>[0];
  const approvals: unknown[] = [];
  const grants = new Map<Site, string>();
  let expired=true, renewed=0;
  const links: DemoConnections = {
    sessions, subscribe(run) { listener = run; return () => true; },
    state: site => sessions.has(site) ? "connected" : "ended",
    open(site, _, images, _reserve, expected) { approvals.push([site, images, expected]); },
    disconnect(site, reason = "withdrawn") {
      sessions.delete(site);
      listener(site, "ended", "lookup", reason);
    },
    demoView(site) {
      const login = sessions.get(site);
      if (login && login.expires > now) return { site, origin: login.origin, expiresAt: login.expires, view: "view_" + "x".repeat(43) };
    },
    bindPhoto(site, grant, signal) {
      grants.set(site, grant);
      signal.addEventListener("abort", () => grants.delete(site), { once: true });
    },
    photoState:site=>site==="SOCIAL" && expired ? "expired" : "active",
    canRenewPhoto:site=>site==="SOCIAL" && expired,
    renewPhoto:async(site,signal)=>{
      assert.equal(site,"SOCIAL");
      assert.ok(!signal?.aborted);
      renewed++;
      expired=false;
      return true;
    },
    photoScope(site) {
      if(site==="SOCIAL" && expired) return;
      const login = sessions.get(site), grant = grants.get(site);
      if (login && login.expires > now && grant) return { ...login, grant, scope: "cmp_" + "x".repeat(43), expiresAt: login.expires };
    },
    siteWindow: () => null, reportPeer: () => undefined, reset() {}, changeSettings() {},
  };
  const consent = { scope: "LIST", explore: true, lookup: true } as const;
  const ui = lookupPanel(desk, new Map([["SOCIAL", consent], ["VIDEO", consent]]), () => {},
    () => assert.fail(), sessions, { links }, undefined, true);
  close = ui.end;
  const old = ui.reviewAccess("SOCIAL")!, other = ui.reviewAccess("VIDEO")!;
  assert.equal(ui.connectionStatus("SOCIAL")?.photoExpiresAt,undefined);
  assert.equal(ui.connectionStatus("VIDEO")?.photoExpiresAt,sessions.get("VIDEO")!.expires);
  ui.refreshStatement();
  const area=roots.get("#site-access")!;
  area.find("Renew photo access on Weave")!.onclick!();
  const stale=area.find("Allow renewed photo access on Weave")!;
  area.find("Not now")!.onclick!();
  stale.onclick!();
  assert.equal(renewed,0);
  area.find("Renew photo access on Weave")!.onclick!();
  const approve=area.find("Allow renewed photo access on Weave")!;
  const lateRegistration=new AbortController();
  approve.onclick!();approve.onclick!();
  assert.ok(ui.photosReady("SOCIAL",old.signal,lateRegistration.signal));
  await ui.advance();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(renewed,1);
  assert.equal(ui.connectionStatus("SOCIAL")?.photoExpiresAt,sessions.get("SOCIAL")!.expires);
  assert.ok(ui.reviewAccess("SOCIAL","photo")?.current());
  lateRegistration.abort();
  assert.ok(old.current() && other.current());
  assert.equal(approvals.length,0);
  const material = new AbortController();
  assert.equal(ui.reviewAccess("SOCIAL", "photo"), undefined);
  assert.ok(ui.photosReady("SOCIAL", old.signal, material.signal));
  assert.ok(ui.photosReady("VIDEO", other.signal, material.signal));
  const oldPhoto = ui.reviewAccess("SOCIAL", "photo")!;
  assert.ok(oldPhoto.current());
  const row = { ref: "fresh", version: 2, site: "SOCIAL" as const, service: "PHOTO", target: "PHOTO/1", listedOnly: true };
  const inventory = t.mock.method(desk, "candidateVersions", () => [row]);
  const candidate = t.mock.method(desk, "candidate", () => ({ candidate: row.ref, version: row.version,
    key: ["case", "SOCIAL", "PHOTO", "1"] }));
  let discard!: () => void;
  const listenerForRow = t.mock.method(desk, "onDiscard", (_ref: string, _version: number, revoke: () => void) => { discard = revoke; });
  assert.equal(ui.reviewCandidate("SOCIAL", row.ref, 2), undefined);
  row.listedOnly = false;
  assert.equal(ui.reviewCandidate("VIDEO", row.ref, 2), undefined);
  assert.equal(ui.reviewCandidate("SOCIAL", row.ref, 1), undefined);
  const detail = ui.reviewCandidate("SOCIAL", row.ref, 2, "photo")!;
  assert.ok(detail.current());
  discard();
  assert.ok(!detail.current() && detail.signal.aborted);
  inventory.mock.restore();
  candidate.mock.restore();
  listenerForRow.mock.restore();
  now += 10000;
  assert.equal(old.current(), false);
  assert.equal(oldPhoto.current(), false);
  links.disconnect("SOCIAL", "expired");
  assert.ok(oldPhoto.signal.aborted && old.signal.aborted);
  assert.ok(other.current() && ui.reviewAccess("VIDEO", "photo")?.current());
  assert.equal(ui.connectionStatus("SOCIAL")?.reason, "expired");
  assert.ok(ui.connectionStatus("SOCIAL")?.imagesSelected);
  assert.equal(ui.connectionStatus("SOCIAL")?.imagesAllowed, false);
  assert.equal(ui.connectionStatus("SOCIAL")?.photoExpiresAt,undefined);
  assert.equal(approvals.length, 0);
  ui.reconnect("SOCIAL");
  assert.deepEqual(approvals, [["SOCIAL", true, { account: "U1", space: 1 }]]);
  sessions.set("SOCIAL", login("SOCIAL", now + 300000));
  listener("SOCIAL", "connected", "lookup");
  assert.equal(ui.photosReady("SOCIAL", old.signal, material.signal), false);
  assert.equal(ui.reviewAccess("SOCIAL", "photo"), undefined);
  assert.ok(ui.connectionStatus("SOCIAL")?.needsPhotos);
  const fresh = ui.reviewAccess("SOCIAL")!;
  assert.ok(fresh.current() && !old.current());
  assert.equal(ui.photosReady("SOCIAL", fresh.signal, material.signal), false);
  const replacement = new AbortController();
  assert.ok(ui.photosReady("SOCIAL", fresh.signal, replacement.signal));
  const photo = ui.reviewAccess("SOCIAL", "photo")!;
  ui.withdrawImages("SOCIAL");
  assert.ok(photo.signal.aborted && !photo.current());
  assert.ok(fresh.current());
  links.disconnect("SOCIAL");
  ui.reconnect("SOCIAL");
  assert.deepEqual(approvals[1], ["SOCIAL", false, { account: "U1", space: 1 }]);
  sessions.set("SOCIAL", { ...login("SOCIAL", now + 300000), account: "U2" });
  listener("SOCIAL", "connected", "lookup");
  assert.equal(ui.reviewAccess("SOCIAL"), undefined);
  assert.equal(ui.connectionStatus("SOCIAL")?.reason, "mismatch");
  assert.ok(other.current());
  assert.equal(fetch.mock.callCount(), 0);
});
test("113 exclude one connected source, keep the grant, other work and explicit withdrawal", async t => {
  const roots = new Map<string, Node>();
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => new Node(),
    querySelector(s: string) {
      if (!roots.has(s)) roots.set(s, new Node());
      return roots.get(s);
    },
  } });
  let close: (() => void) | undefined;
  t.after(() => {
    close?.();
    if (saved) Object.defineProperty(globalThis, "document", saved);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("no reference was registered"));
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const owner = { caseId: "case", person: "person" };
  const login = (site: Site, expires: number) => ({ ...owner, site, origin: siteOrigin(site), account: "U1",
    space: 1, session: "s", tab: "t", expires });
  const sessions = new Map<Site, ReturnType<typeof login>>([
    ["SOCIAL", login("SOCIAL", now + 10000)], ["VIDEO", login("VIDEO", now + 300000)],
  ]);
  const desk = startInvestigation({ ...owner, purpose: "FACE_DISCOVERY", type: null, types: [],
    subject: "SELF_ADULT", region: "US", intimate: null }, site => sessions.get(site));
  assert.ok("authorize" in desk);
  t.mock.method(desk, "eligibility", () => undefined);
  let listener!: Parameters<DemoConnections["subscribe"]>[0];
  const approvals: unknown[] = [];
  const grants = new Map<Site, string>();
  const links: DemoConnections = {
    sessions, subscribe(run) { listener = run; return () => true; },
    state: site => sessions.has(site) ? "connected" : "ended",
    open(site, _, images, _reserve, expected) { approvals.push([site, images, expected]); },
    disconnect(site, reason = "withdrawn") {
      sessions.delete(site);
      listener(site, "ended", "lookup", reason);
    },
    demoView(site) {
      const login = sessions.get(site);
      if (login && login.expires > now) return { site, origin: login.origin, expiresAt: login.expires, view: "view_" + "x".repeat(43) };
    },
    bindPhoto(site, grant, signal) {
      grants.set(site, grant);
      signal.addEventListener("abort", () => grants.delete(site), { once: true });
    },
    photoScope(site) {
      const login = sessions.get(site), grant = grants.get(site);
      if (login && login.expires > now && grant) return { ...login, grant, scope: "cmp_" + "x".repeat(43), expiresAt: login.expires };
    },
    siteWindow: () => null, reportPeer: () => undefined, reset() {}, changeSettings() {},
  };
  const consent = { scope: "LIST", explore: true, lookup: true } as const;
  const ui = lookupPanel(desk, new Map([["SOCIAL", consent], ["VIDEO", consent]]), () => {},
    () => assert.fail(), sessions, { links }, undefined, true);
  close = ui.end;
  const old = ui.reviewAccess("SOCIAL")!, other = ui.reviewAccess("VIDEO")!;
  const material = new AbortController();
  assert.equal(ui.reviewAccess("SOCIAL", "photo"), undefined);
  assert.ok(ui.photosReady("SOCIAL", old.signal, material.signal));
  assert.ok(ui.photosReady("VIDEO", other.signal, material.signal));
  const oldPhoto = ui.reviewAccess("SOCIAL", "photo")!;
  assert.ok(oldPhoto.current());

  const signal=desk.access("SOCIAL")!.signal;
  const area=roots.get("#site-access")!;
  const proposal=exclusion(area as unknown as HTMLElement,"Weave");
  assert.ok(proposal);
  assert.equal(proposal(),true);
  assert.equal(proposal(),false);
  assert.equal(signal.aborted,false);
  assert.equal(desk.access("SOCIAL")?.signal,signal);
  assert.equal(old.current(),false);
  assert.equal(oldPhoto.current(),false);
  assert.equal(ui.reviewAccess("SOCIAL"),undefined);
  assert.ok(other.current() && ui.reviewAccess("VIDEO", "photo")?.current());
  ui.reconnect("SOCIAL");
  assert.equal(approvals.length,0);
  assert.equal(fetch.mock.callCount(),0);
  area.find("Withdraw Weave permission")!.onclick!();
  assert.equal(signal.aborted,true);
  assert.ok(other.current());
});

for(const consented of [true,false]) test("113 model permission at setup gates Planner dispatch "+consented,async t=>{
  const roots=new Map<string,Node>();
  const saved=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{
    createElement:()=>new Node(),
    querySelector(s:string){ if(!roots.has(s))roots.set(s,new Node());return roots.get(s); },
  }});
  t.after(()=>{if(saved)Object.defineProperty(globalThis,"document",saved);else Reflect.deleteProperty(globalThis,"document");});
  t.mock.method(globalThis,"fetch",()=>assert.fail("A hold must not reach any peer"));
  const owner={caseId:"example",person:"person"};
  const session={...owner,site:"SOCIAL" as const,origin:siteOrigin("SOCIAL"),account:"U1",space:1,session:"example",tab:"t",expires:Date.now()+60000};
  const desk=startInvestigation({...owner,type:"NCII",types:["NCII"],subject:"SELF_ADULT",region:"US",intimate:true,addresses:[siteOrigin("SOCIAL")+"/PHOTO/17"]},site=>site==="SOCIAL"?session:undefined);
  assert.ok("authorize" in desk);t.mock.method(desk,"eligibility",()=>undefined);
  let actions=0;
  const provider={choose:async(context:{clues:unknown[]})=>{actions++;assert.equal(context.clues.length,1);return {action:"stop"};}} as unknown as NonNullable<import("./lookup-panel.ts").Runtime["provider"]>;
  const ui=lookupPanel(desk,new Map([["SOCIAL",{scope:"TARGETS",lookup:true}]]),()=>{},()=>assert.fail(),new Map([["SOCIAL",session]]),{provider,useProvider:true,ready:()=>consented});
  try {
    assert.equal(actions,0);
    await ui.advance();
    assert.equal(actions,consented?1:0);
    const notice=roots.get("#lookup-error")?.textContent ?? "";
    if (consented) {
      assert.match(notice,/couldn’t verify the investigation plan/);
      assert.match(notice,/investigation paused/i);
      assert.ok(roots.get("#site-access")?.find("Resume investigation"));
      assert.ok(roots.get("#site-access")?.find("End investigation"));
    }
    else {
      assert.match(notice,/confirm access for this case/);
      assert.doesNotMatch(notice,/reconnect|connection failed|key/);
    }
    assert.equal(roots.get("#site-access")?.find("Allow model for this investigation"),undefined);
    ui.changeSettings();await ui.advance();
    assert.equal(actions,consented?1:0);
  } finally {ui.end();}
});

test("113 review retry requires an explicit click on a current review",async t=>{
 const {reviewRetry}=await import("./lookup-panel.ts");
 const saved=Object.getOwnPropertyDescriptor(globalThis,"document");
 Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>new Node()}});
 t.after(()=>{if(saved)Object.defineProperty(globalThis,"document",saved);else Reflect.deleteProperty(globalThis,"document");});
 let current=true,calls=0;
 const control=reviewRetry(1,()=>current,()=>calls++) as unknown as Node;
 assert.equal(calls,0);control.onclick!();assert.equal(calls,1);
 current=false;control.onclick!();assert.equal(calls,1);
});

test("113 a receipt for another post does not repeat the completed candidate review",async()=>{
  const {reviewCycle}=await import("./lookup-panel.ts");
  const {reviewDecision}=await import("./draft-panel.ts");
  const cycle=reviewCycle();
  const grant=new AbortController();
  const goal=["Review photos"];
  function group(sent:boolean,ref="a",revision=2,text="serum",request=goal) {
    const coverage=[[ref,"QUESTION"],["b",sent?"OCCUPIED":"READY"]];
    const list=sent ? [[ref,revision]] : [[ref,revision],["b",1]];
    const facts=[{ref:crypto.randomUUID(),publicText:text}];
    return {key:JSON.stringify([coverage,list]),decision:reviewDecision(
      [coverage,list],new Set([ref]),facts,()=>request)()};
  }
  const before=group(false), after=group(true);
  assert.notEqual(before.key,after.key); // Still invalidates a running review.
  let runs=0;
  for (const next of [before,group(false),after]) if (cycle.offer(next)) {
    runs++;
    cycle.complete(next,grant.signal);
  }
  assert.equal(runs,1);
  assert.ok(cycle.offer(group(true,"c")));
  assert.ok(cycle.offer(group(true,"a",3)));
  assert.ok(cycle.offer(group(true,"a",2,"updated")));
  assert.ok(cycle.offer(group(true,"a",2,"serum",["New request"])));
  assert.equal(cycle.offer(after),undefined);
  grant.abort();
  assert.ok(cycle.offer(after));
  cycle.complete(after,new AbortController().signal);
  cycle.reset();
  assert.ok(cycle.offer(after));
});

test("113 a confirmed priority changes before dispatch and survives the question redraw",async()=>{
  const {reviewCycle}=await import("./lookup-panel.ts");
  const {reviewDecision}=await import("./draft-panel.ts");
  const cycle=reviewCycle();
  const permission=new AbortController();
  let request=["Check photos"];
  const draw=()=>reviewDecision([[["a","QUESTION"]]],new Set(["a"]),
    [{ref:crypto.randomUUID()}],()=>request);
  const rendered=draw();
  const initial=rendered();
  cycle.complete({decision:initial},permission.signal);
  request=["Market photos first",...request];
  // Confirmation runs on the previous form, before the first new draw.
  const confirmed={decision:rendered()};
  assert.notEqual(confirmed.decision,initial);
  cycle.reset();
  assert.ok(cycle.offer(confirmed));
  cycle.complete(confirmed,permission.signal);
  assert.equal(cycle.offer({decision:draw()()}),undefined);
  request=["Updated goal"];
  assert.ok(cycle.offer({decision:rendered()}));
});
