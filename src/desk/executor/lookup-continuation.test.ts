import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { pageRejected, pageSchema, pageTool, type PageRequest } from "../../platform/public-page.ts";
import { publishResults, canReviewMatches, matchSite, summaryText } from "../chat/ui/conversation-results.ts";
import { lookupControls, showListCoverage } from "../chat/ui/lookup-controls.ts";
import { Device, type DeviceModule } from "../investigation/device.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import { createPublicLookup, siteOrigin } from "./public-lookup.ts";
import { localLimits } from "./read-ledger.ts";

const site = "SOCIAL";
const origin = siteOrigin(site);
const consent = { lookup: true, scope: "LIST", explore: true } as const;
const copy = { consented: true, source: "COPY", material: "material" } as const;
const face = { consented: true, source: "SELF", material: "photos", direct: true } as const;
const post = (postId: string, version = 1) => ({ service: "PHOTO", postId, version });
const page = (posts: ReturnType<typeof post>[], nextCursor: string | null = null) =>
  ({ site, posts, nextCursor, code: posts.length ? "MATCH" : "EMPTY" });
const file = JSON.parse(readFileSync(new URL("../../platform/social-agent/social.network.json", import.meta.url), "utf8"));
file.tools[0].tools[0].url = origin + "/mcp";
const { service, postId } = file.tools[0].function.parameters.properties;
const annotations = { readOnlyHint: true };
const tools = [
  { name: pageTool, annotations, inputSchema: pageSchema },
  { name: "get_post_public", annotations, inputSchema: { type: "object", additionalProperties: false,
    properties: { service, postId }, required: ["service", "postId"] } },
];
// Just the framing and dimensions the desk validates. No decoder or real media.
const jpeg = () => Uint8Array.of(255, 216, 255, 192, 0, 11, 8, 0, 1, 0, 1, 1, 1, 1, 1,
  255, 218, 0, 8, 1, 1, 0, 0, 63, 0, 1, 255, 217);

type Deferred = {
  registered?: AbortSignal; state?: "starting" | "active" | "ended"; wait?: () => Promise<void>;
};

function scene(t: TestContext, config = localLimits(), addresses: string[] = [], type:"NCII"|"IMPERSONATION"="NCII",
  deferred?: Deferred) {
  const owner = { caseId: "case", person: "person" };
  const session = { ...owner, site, origin, session: "session", tab: "tab", account: "account",
    space: 1, expires: Date.now() + 300_000 };
  const buffers: Uint8Array[] = [];
  const device: DeviceModule = {
    current: scope => ({ scope, revision: 1, expiresAt: session.expires,
      evaluation: { module: "HASH", modelVersion: "v", ready: true },
      reference: { ref: "local-only", module: "HASH", modelVersion: "v", installed: "v", ready: true,
        purpose: "HASH", source: "COPY", consented: true, released: true, allowed: true } }),
    destroy() {},
    compare: async () => assert.fail("must use the metered photo path"),
    photos: { compareCopy: async bytes => {
      buffers.push(bytes);
      return transport.matched ? { verdict: "MATCH", basis: "sscd", performed: ["pdq", "sscd"] } :
        { verdict: "NO_MATCH", performed: ["pdq", "sscd"] };
    } },
  };
  const faces: DeviceModule = {
    ...device,
    current: scope => ({ scope, revision: 1, expiresAt: session.expires,
      evaluation: { module: "FACE", modelVersion: "v", ready: true },
      reference: { ref: "local-only", module: "FACE", modelVersion: "v", installed: "v", ready: true,
        purpose: "FACE_PAST", source: "SELF", consented: true, released: true, allowed: true, faces: 1,
        case_id: "1234567890abcdef", from_records: 2, expires_in: 60 } }),
    photos: { compareFaces: async (bytes, _receipt, _signal, quality) => {
      buffers.push(bytes);
      transport.before("compare " + quality);
      if (transport.lowQuality) return { verdict: "NO_MATCH", performed: ["face"], retry: "LOW_QUALITY" };
      return transport.matched ? { verdict: "MATCH", performed: ["face"], basis: "face", crossChecked: true } :
        { verdict: "NO_MATCH", performed: ["face"] };
    } },
  };
  const desk = startInvestigation({ ...owner, subject: "SELF_ADULT", region: "US", intimate: true,
    type, types: [type], addresses }, () => session, undefined, new Device({ COPY: device, FACE_PAST: faces }));
  assert.ok("authorize" in desk);
  const transport = {
    before: (_: string) => {},
    limited: false, limitedPage: false, denied: "",
    photo: true, matched: false, photoUntil: Infinity, lowQuality: false,
    pages: [] as (ReturnType<typeof page> | "expired" | "invalid")[],
    versions: new Map<string, number>(),
    view: "view_" + "v".repeat(43),
  };
  const activated = () => !deferred || deferred.state === "active";
  const reads = createPublicLookup(desk, {
    config, propose: async () => assert.fail("no model needed"),
    onViewRejected: site => desk.withdraw(site),
    onPhotoRejected: () => {transport.photo=false;},
    initialPhoto: source => source===site && !deferred?.state ? deferred?.registered : undefined,
    startPhoto: deferred ? async (source,signal) => {
      assert.equal(source,site);
      assert.ok(deferred.registered && !deferred.state && !signal.aborted);
      calls.push("start photo");
      deferred.state="starting";
      await deferred.wait?.();
      deferred.state=signal.aborted ? "ended" : "active";
      transport.photoUntil=Date.now()+30_000;
      return !signal.aborted;
    } : undefined,
    canRenewPhoto: source => source===site && activated() && (!transport.photo || Date.now()>=transport.photoUntil),
    renewPhoto: async (source,signal) => {
      assert.equal(source,site);
      assert.ok(!signal.aborted);
      calls.push("/compare/renew");
      transport.photo=true;
      transport.photoUntil=session.expires;
      return true;
    },
    demoView: () => ({ site, origin, expiresAt: session.expires, view: transport.view }),
    photoScope: () => activated() && transport.photo && Date.now() < transport.photoUntil ? ({ ...session, site,
      expiresAt: Math.min(session.expires, transport.photoUntil), scope: "cmp_" + (calls.includes("/compare/renew") ? "n" : "s").repeat(43),
      grant: desk.access(site)?.grant.grant ?? "" }) : undefined,
  });
  const requests: PageRequest[] = [];
  const calls: string[] = [];
  const transfers: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).origin, origin);
    const path = new URL(url).pathname;
    const { id, method, params, ...args } = JSON.parse(String(init.body ?? "{}"));
    const name = params?.name ?? method ?? path;
    calls.push(name);
    transport.before(name);
    const send = (response: Response) => Object.defineProperty(response, "url", { value: url });
    const json = (data: unknown) => send(Response.json(data, { headers: { "cache-control": "no-store" } }));
    const rpc = (result: unknown) => json({ jsonrpc: "2.0", id, result });
    const reply = (structuredContent: unknown) => rpc({ isError: false, structuredContent });
    if (transport.denied === name) return send(new Response(null, { status: 403 }));
    switch (name) {
      case "/agent-manifest.json":
        return json({ networks: [{ name: site, front_man: "SocialAgent", hocon: "social.network.json" }] });
      case "/social.network.json": return json(file);
      case "initialize": return rpc({ protocolVersion: "2025-11-25", capabilities: { tools: {} },
        serverInfo: { name: "Weave-public" } });
      case "notifications/initialized": return send(new Response(null, { status: 202 }));
      case "tools/list": return rpc({ tools });
      case pageTool: {
        requests.push(params.arguments);
        if (transport.limitedPage) return send(new Response(null, { status: 429, headers: { "Retry-After":"20" } }));
        const next = transport.pages.shift();
        assert.ok(next, "unexpected list request");
        if (next === "expired" || next === "invalid") {
          return json({ jsonrpc: "2.0", id: next === "expired" ? id : "wrong-id", error: pageRejected });
        }
        return reply(next);
      }
      case "/compare/fetch":
        if (transport.limited) return send(new Response(null, { status: 429, headers: { "Retry-After":"20" } }));
        transfers.push(args.postId + "/" + args.version);
        return send(new Response(jpeg(), { headers: { "cache-control": "no-store", "content-type": "image/jpeg" } }));
      case "get_post_public": {
        const key = params.arguments.postId;
        return reply({ site, code: "MATCH", ...post(key, transport.versions.get(key)) });
      }
      default: assert.fail("unexpected request " + name);
    }
  });
  const allow = () => reads.approve(site, origin, consent);
  assert.ok(allow());
  t.after(() => {
    assert.equal(reads.report().used.remote, calls.length);
    assert.ok(buffers.every(bytes => bytes.every(b => !b)));
    assert.doesNotMatch(JSON.stringify([reads.report(), reads.progress(), reads.view()]), /cmp_|img_|view_|local-only/);
    desk.close();
  });
  const receipt = device.current;
  const registerCopy = async (byte = 1) => {
    // Like the UI, use a fresh ID even if the same file was picked twice.
    let prepared = false;
    const expiresAt = session.expires + 600_000;
    device.current = scope => prepared ? { ...receipt(scope)!, expiresAt } : undefined;
    device.prepareCopy = async () => prepared = true;
    assert.ok(desk.request("COPY", { ...copy, material: crypto.randomUUID() }));
    assert.ok(await desk.prepareCopy(Uint8Array.of(byte)));
  };
  const faceReceipt = faces.current;
  const registerFaces = async (second = 2) => {
    let prepared = false;
    faces.current = scope => prepared ? faceReceipt(scope) : undefined;
    faces.prepareFaces = async () => prepared = true;
    assert.ok(desk.request("FACE_PAST", { ...face, material: crypto.randomUUID() }));
    assert.ok(await desk.prepareFaces([Uint8Array.of(1), Uint8Array.of(second)]));
  };
  return { reads, desk, allow, session, calls, requests, transfers, transport, buffers, registerCopy, registerFaces };
}

test("pause between pages retains the same live grant and cursor, with no extra authority", async t => {
  const { reads, desk, calls, requests, transport } = scene(t);
  const cursor = crypto.randomUUID();
  transport.pages.push(page([post("1")], cursor), page([post("2")]));
  const grant = desk.access(site)!;
  assert.equal((await reads.list(site, 1)).state, "MATCH");
  const paused = reads.pause()!;
  assert.ok(paused);
  assert.equal(reads.progress().state, "PAUSED");
  assert.equal(reads.nextList(), undefined);
  assert.equal(reads.continuation(), undefined);
  assert.equal((await reads.list(site)).state, "STOP");
  await reads.step(async () => assert.fail());
  assert.equal(reads.resumePaused({ ...paused }), false);
  assert.equal(reads.resumePaused(paused), true);
  assert.equal(reads.resumePaused(paused), false);
  assert.equal(calls.length, 6);
  assert.equal(desk.access(site)!.signal, grant.signal);
  assert.equal(desk.access(site)!.grant.grant, grant.grant.grant);
  assert.equal((await reads.step()).state, "MATCH");
  assert.deepEqual(requests, [{ cursor: null, limit: 1 }, { cursor, limit: 1 }]);
  assert.equal(reads.report().used.agent, 0);
  assert.equal(reads.report().limits.remote, 1000);
});

for (const phase of ["/agent-manifest.json", "initialize", pageTool, "/compare/fetch", "get_post_public"]) {
  test("pause during " + phase + " accepts the in-flight result once and gates the next dispatch", async t => {
    const { reads, desk, calls, transfers, buffers, transport } = scene(t);
    desk.request("COPY", copy);
    transport.pages.push(page([post("1")]));
    transport.before = name => {
      if (name !== phase) return;
      const paused = reads.pause()!;
      assert.ok(paused);
      assert.equal(reads.resumePaused(paused), false);
    };
    await reads.step();
    if (!reads.paused()) await reads.step();
    assert.equal(calls.at(-1), phase);
    assert.equal(reads.progress().state, "PAUSED");
    const before = calls.length;
    await reads.step();
    await reads.match({ candidateRef: reads.view().publicRefs[0], kind: "COPY" });
    assert.equal(reads.continuation(), undefined);
    assert.equal(reads.resumePaused(reads.paused()!), true);
    assert.equal(calls.length, before);
    if (reads.nextList()) await reads.step();
    if (reads.hasPhotoCheck()) await reads.step();
    assert.equal(reads.progress().state, "CHECKED");
    assert.deepEqual(transfers, ["1/1"]);
    assert.equal(buffers.length, 1);
    assert.equal(calls.length, 8);
  });
}

test("a complete rescan retains unchanged checks and replaces a changed revision exactly once", async t => {
  const { reads, desk, requests, transfers, transport } = scene(t);
  const stale = crypto.randomUUID(), next = crypto.randomUUID();
  transport.pages.push(page([post("1"), post("2")], stale), "expired",
    page([post("1"), post("2", 2)], next), page([post("1"), post("3")]));
  desk.request("COPY", copy);
  await reads.list(site, 2);
  for (let i = 0; i < 3; i++) await reads.step();
  assert.equal(reads.progress().coverage[0].cursorRejected, true);
  assert.equal(reads.restartList(reads.listRestart(site)!, consent), true);
  transport.versions.set("2", 2);
  for (let i = 0; i < 4; i++) await reads.step();
  assert.deepEqual(requests.map(p => p.cursor), [null, stale, null, next]);
  assert.deepEqual(transfers, ["1/1", "2/1", "2/2", "3/1"]);
  assert.deepEqual(reads.progress().coverage, [{ site, known: 3, checked: 3, held: 0, unchecked: 0,
    missing: 0, moreUnknown: false, cursorRejected: false }]);
  assert.equal(reads.progress().state, "CHECKED");
});

test("expired cursor requires a fresh decision, revalidates revisions and counts a disappeared post", async t => {
  const { reads, desk, calls, requests, transfers, transport } = scene(t);
  const cursor = crypto.randomUUID(), next = crypto.randomUUID();
  transport.pages.push(page([post("1"), post("2"), post("3")], cursor), "expired",
    page([post("1"), post("2", 2)], next), page([post("1"), post("4")]));
  desk.request("COPY", copy);
  await reads.list(site, 3);
  for (let i = 0; i < 3; i++) await reads.step();
  const old = reads.view().publicRefs;
  const invalidated: string[] = [];
  for (const ref of old) desk.onDiscard(ref, 1, () => invalidated.push(ref));
  assert.equal(reads.progress().coverage[0].checked, 3);
  await reads.step();
  assert.equal(desk.pageState(site), "HOLD");
  assert.deepEqual(invalidated, old);
  assert.deepEqual(reads.view().publicRefs, []);
  assert.deepEqual(desk.formRefs(), []);
  assert.equal(reads.progress().coverage[0].missing, 3);
  assert.deepEqual(reads.progress().unchecked, [{site,reason:"LIST_REJECTED"}]);
  const item = reads.listRestart(site)!;
  assert.ok(item);
  assert.equal(reads.restartList({ ...item }, consent), false);
  assert.equal(reads.restartList(item, { ...consent, explore: false }), false);
  assert.equal(reads.restartList(item, { ...consent, lookup: false }), false);
  const before = calls.length;
  await reads.step();
  assert.equal(reads.restartList(item, consent), true);
  assert.equal(reads.restartList(item, consent), false);
  assert.equal(calls.length, before);
  transport.versions.set("2", 2);
  const first = await reads.step();
  assert.ok("rows" in first && first.rows);
  assert.deepEqual(first.rows.map(row => row.version), [2]);
  assert.equal(desk.candidate(old[0])?.version, 1);
  assert.equal(desk.candidate(old[1])?.version, 2);
  assert.equal(desk.candidate(old[2]), undefined);
  assert.equal(reads.progress().performed.length, 1);
  assert.equal(reads.progress().coverage[0].moreUnknown, true);
  await reads.step(); // changed revision
  await reads.step(); // last page
  await reads.step(); // new last post
  assert.deepEqual(requests.map(p => p.cursor), [null, cursor, null, next]);
  assert.deepEqual(requests.map(p => p.limit), [3, 3, 3, 3]);
  assert.deepEqual(transfers, ["1/1", "2/1", "3/1", "2/2", "4/1"]);
  assert.equal(reads.progress().state, "HOLD");
  assert.deepEqual(reads.progress().coverage, [{ site, known: 4, checked: 3, held: 0, unchecked: 1,
    missing: 1, moreUnknown: false, cursorRejected: false }]);
  assert.equal(reads.report().used.agent, 0);
  assert.equal(desk.formRefs().length, 3);
});

for (const loss of ["withdraw", "settings", "session", "view", "end"]) {
  test(loss + " invalidates both the pause and the cursor decision", async t => {
    const { reads, desk, calls, session, transport } = scene(t);
    transport.pages.push(page([post("1")], crypto.randomUUID()), "expired");
    await reads.list(site);
    await reads.list(site);
    const restart = reads.listRestart(site)!;
    assert.ok(restart);
    const paused = reads.pause()!;
    assert.ok(paused);
    if (loss === "withdraw") reads.withdraw(site);
    if (loss === "settings") reads.changeSettings();
    if (loss === "session") session.account = "another";
    if (loss === "view") transport.view = "view_" + "w".repeat(43);
    if (loss === "end") reads.finish("STOP");
    assert.equal(reads.resumePaused(paused), false);
    assert.equal(reads.restartList(restart, consent), false);
    assert.equal(reads.listRestart(site), undefined);
    assert.equal(desk.publicScope(site), undefined);
    assert.deepEqual(reads.progress().coverage, []);
    assert.equal(reads.paused(), undefined);
    await reads.step();
    assert.equal(calls.length, 7);
  });
}

test("withdrawal and a new approval cannot inherit any candidate or an old pause", async t => {
  const { reads, desk, allow, requests, transport } = scene(t);
  transport.pages.push(page([post("1")], crypto.randomUUID()), page([post("1")]));
  await reads.list(site);
  const ref = reads.view().publicRefs[0];
  const signal = desk.access(site)!.signal;
  const pause = reads.pause()!;
  reads.withdraw(site);
  assert.ok(signal.aborted);
  assert.equal(reads.progress().unchecked[0].reason, "WITHDRAWN");
  assert.equal(desk.candidate(ref), undefined);
  assert.ok(allow());
  assert.equal(reads.resumePaused(pause), false);
  assert.equal(requests.length, 1);
  await reads.step();
  assert.notEqual(reads.view().publicRefs[0], ref);
  assert.deepEqual(requests.map(p => p.cursor), [null, null]);
  assert.equal(reads.report().used.remote, 12);
});

test("only a bound rejection of a non-null cursor allows a fresh scan", async t => {
  const { reads, transport } = scene(t);
  transport.pages.push("expired");
  await reads.list(site);
  assert.equal(reads.listRestart(site), undefined);
  assert.equal(reads.progress().state, "HOLD");
});

test("an ambiguous failure never offers recovery or another call", async t => {
  const { reads, transport, calls } = scene(t);
  transport.pages.push(page([post("1")], crypto.randomUUID()), "invalid");
  await reads.list(site);
  await reads.list(site);
  assert.equal(reads.listRestart(site), undefined);
  assert.equal(reads.pause(), undefined);
  assert.equal(reads.progress().state, "HOLD");
  await reads.step();
  assert.equal(calls.length, 7);
});

test("a second rejection needs its own click, and an empty rescan cannot erase a known gap", async t => {
  const { reads, transport } = scene(t);
  transport.pages.push(page([post("1")], crypto.randomUUID()), "expired",
    page([post("1")], crypto.randomUUID()), "expired", page([]));
  await reads.list(site);
  await reads.list(site);
  const first = reads.listRestart(site)!;
  assert.equal(reads.restartList(first, consent), true);
  await reads.step();
  await reads.step();
  assert.equal(reads.restartList(first, consent), false);
  assert.equal(reads.restartList(reads.listRestart(site)!, consent), true);
  await reads.step();
  const progress = reads.progress();
  assert.equal(progress.state, "HOLD");
  assert.equal(progress.coverage[0].missing, 1);
  assert.deepEqual(progress.emptyLists, []);
});

test("a spent page cursor is invalid even in a newly authorized scan", async t => {
  const { reads, requests, transport } = scene(t);
  const cursor = crypto.randomUUID();
  transport.pages.push(page([post("1")], cursor), "expired", page([post("1")], cursor));
  await reads.step();
  await reads.step();
  assert.equal(reads.restartList(reads.listRestart(site)!, consent), true);
  await reads.step();
  await reads.step();
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.progress().coverage[0].missing, 1);
  assert.equal(reads.listRestart(site), undefined);
  assert.deepEqual(requests.map(p => p.cursor), [null, cursor, null]);
});

test("a stale revision in the middle of a page neither admits a partial batch nor hides the reason", async t => {
  const { reads, transport } = scene(t);
  transport.pages.push(page([post("1", 2)], crypto.randomUUID()), "expired",
    page([post("2"), post("1"), post("3")]));
  await reads.list(site);
  await reads.list(site);
  assert.ok(reads.restartList(reads.listRestart(site)!, consent));
  assert.equal((await reads.list(site)).state, "HOLD");
  assert.deepEqual(reads.view().publicRefs, []);
  assert.equal(reads.progress().coverage[0].known, 1);
  assert.match(reads.report().warnings[0].message, /page/i);
});

test("117 slow photo work cannot starve an already authorized next page",async t=>{
  let clock=100;
  t.mock.method(performance,"now",()=>clock);
  const {desk,reads,transport,requests,transfers}=scene(t);
  const cursor=crypto.randomUUID();
  transport.pages.push(page([post("1"),post("2")],cursor),page([post("3")]));
  desk.request("COPY",copy);
  await reads.list(site,2);
  transport.before=name=>{if(name==="/compare/fetch") clock+=51000;};
  await reads.step();
  assert.deepEqual(transfers,["1/1"]);
  assert.equal(requests.length,1);
  await reads.step();
  assert.equal(requests[1]?.cursor,cursor);
  assert.deepEqual(transfers,["1/1"]);
  assert.ok(reads.hasPhotoCheck());
});

test("117 list consent cannot restore photo access, one fresh approval resumes only pending work",async t=>{
  const {desk,reads,transport,calls,transfers}=scene(t);
  const owner=desk.access(site)!.signal;
  desk.request("COPY",copy);
  transport.pages.push(page([post("1")],crypto.randomUUID()),"expired",page([post("1"),post("2")]));
  await reads.list(site);
  await reads.step();
  await reads.list(site);
  assert.ok(reads.listRestart(site));
  transport.photo=false;
  assert.ok(reads.restartList(reads.listRestart(site)!,consent));
  await reads.list(site);
  assert.equal(reads.report().photoBlocks.get(site),"PHOTO_UNAVAILABLE");
  assert.equal(reads.progress().state,"HOLD");
  assert.deepEqual(transfers,["1/1"]);
  const held=reads.pause()!;
  assert.ok(held);
  assert.ok(reads.canRenewPhoto(site));
  assert.equal(await reads.renewPhoto(site,AbortSignal.abort()),false);
  assert.ok(!calls.includes("/compare/renew"));
  const signal=new AbortController().signal;
  assert.ok(await reads.renewPhoto(site,signal));
  assert.equal(reads.paused(),held);
  assert.equal(transfers.length,1);
  assert.ok(reads.resumePaused(held));
  assert.equal(await reads.renewPhoto(site,signal),false);
  assert.equal(calls.filter(x=>x==="/compare/renew").length,1);
  assert.equal(desk.access(site)!.signal,owner);
  assert.ok(reads.hasPhotoCheck());
  await reads.step();
  assert.deepEqual(transfers,["1/1","2/1"]);
  assert.equal(reads.progress().state,"CHECKED");
});

function expiring(t: TestContext, config = localLimits(), deferred?: Deferred) {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const s = scene(t, config, [], "NCII", deferred);
  s.transport.photoUntil = now + 30_000;
  s.transport.matched = true;
  const registration = s.desk.request("FACE_PAST", face);
  assert.ok(registration);
  if (deferred) deferred.registered = registration;
  return { ...s, expire() { now = s.transport.photoUntil; s.transport.before = () => {}; } };
}

test("a deferred site waits for registration and a valid target, then requires explicit renewal after expiry", async t => {
  const deferred: Deferred = {};
  const { reads, transport, calls, expire } = expiring(t, localLimits(), deferred);
  const registration = deferred.registered;
  deferred.registered = undefined;
  transport.pages.push(page([post("1")]));
  await reads.list(site);
  const proposal = { candidateRef: reads.view().publicRefs[0], kind:"FACE_PAST" };
  await reads.step();
  await reads.match(proposal);
  assert.equal(reads.progress().coverage[0].unchecked,1);
  assert.equal(calls.length,6);
  expire(); // Preparation time must not shorten the first photo window.
  deferred.registered = registration;
  assert.equal(reads.canRenewPhoto(site),false);
  assert.ok(reads.hasPhotoCheck());
  await reads.match({ ...proposal, extra:true });
  await reads.match({ ...proposal, kind:"COPY" });
  assert.equal(calls.length,6);
  transport.before = phase => { if (phase==="/compare/fetch") expire(); };
  await reads.step();
  await reads.step();
  await reads.match(proposal);
  assert.deepEqual(calls.slice(6),["start photo","/compare/fetch"]);
  assert.equal(reads.progress().coverage[0].unchecked,1);
  assert.ok(await reads.renewPhoto(site,new AbortController().signal));
  await reads.step();
  assert.deepEqual(calls.slice(8),["/compare/renew","/compare/fetch","get_post_public"]);
  assert.equal(reads.progress().state,"CHECKED");
});

for (const action of ["pause","revoke"]) test("concurrent first checks share one activation across " + action, async t => {
  let release!: () => void;
  const deferred: Deferred = { wait: () => new Promise(resolve => { release=resolve; }) };
  const { desk, reads, transport, calls } = expiring(t,localLimits(),deferred);
  transport.pages.push(page([post("1"),post("2")]));
  await reads.list(site);
  const matches = reads.view().publicRefs.map(candidateRef=>reads.match({ candidateRef, kind:"FACE_PAST" }));
  assert.equal(deferred.state,"starting");
  assert.equal((await reads.step()).state,"WAIT");
  if (action==="revoke") desk.revoke("FACE_PAST");
  else assert.ok(reads.pause());
  release();
  await Promise.all(matches);
  await reads.step();
  assert.deepEqual(calls.slice(6),["start photo"]);
  if (action==="revoke") {
    assert.ok(deferred.registered?.aborted);
    assert.equal(deferred.state,"ended");
    assert.equal(reads.hasPhotoCheck(),false);
    return;
  }
  assert.ok(reads.resumePaused(reads.paused()!));
  assert.equal(reads.progress().coverage[0].unchecked,2);
  await reads.step();
  await reads.step();
  assert.equal(calls.filter(c=>c==="start photo").length,1);
  assert.equal(reads.progress().performed.length,2);
});

for (const [limit,maximum] of [[6,8],[6,9],[7,9],[8,9]]) {
  test("deferred photo activation and both comparison calls share the remote limit " + limit + "/" + maximum, async t => {
    const config = localLimits();
    config.limits.remote=limit;
    config.maximum.remote=maximum;
    const { reads, transport, calls } = expiring(t,config,{});
    transport.pages.push(page([post("1")]));
    await reads.list(site);
    await reads.step();
    assert.equal(calls.length,6); // do not start a clock that cannot fund even one check
    const offer = reads.continuation();
    if (maximum<9) {
      assert.equal(offer,undefined);
      assert.equal(reads.report().photoBlocks.get(site),"BUDGET");
      assert.ok(!calls.includes("start photo"));
      return;
    }
    assert.equal(offer?.change.limit,"remote");
    assert.equal(offer?.next,"photo permission");
    assert.equal((await reads.resume(offer!)).state,"REPLAN");
    await reads.step();
    assert.deepEqual(calls.slice(6),["start photo","/compare/fetch","get_post_public"]);
    assert.equal(reads.progress().state,"CHECKED");
  });
}

for (const point of ["before", "/compare/fetch", "compare SMALL", "get_post_public", "between"]) {
  test("photo expiry at " + point + " preserves completed checks and restarts only unfinished work after renewal", async t => {
    const { desk, reads, transport, expire, transfers, calls, buffers, requests } = expiring(t);
    transport.pages.push(page([post("1"),post("2")]));
    await reads.list(site);
    const owner = desk.access(site)!.signal;
    if (point === "before") expire();
    else {
      transport.before = phase => { if (phase === point) expire(); };
      await reads.step();
      if (point === "between") expire();
    }
    const completed = point === "between" ? 1 : 0;
    const waiting = reads.progress();
    assert.equal(waiting.coverage[0].unchecked, 2 - completed);
    assert.equal(waiting.coverage[0].held, 0);
    assert.equal(waiting.performed.length, completed);
    assert.ok(waiting.skipped.every(c => c.reason==="PENDING" && c.next==="photo"));
    assert.equal(reads.report().photoBlocks.get(site), "PHOTO_UNAVAILABLE");
    const used = calls.length;
    const target = waiting.skipped[0];
    await reads.step();
    await reads.match({candidateRef:target.candidateRef, kind:target.kind});
    assert.equal(await reads.renewPhoto(site,AbortSignal.abort()), false);
    assert.equal(calls.length, used);
    assert.ok(buffers.every(bytes => bytes.every(b => !b)));

    assert.ok(await reads.renewPhoto(site, new AbortController().signal));
    assert.equal(calls.length, used + 1);
    assert.equal(desk.access(site)!.signal, owner);
    for (let i=0; i<2 && reads.hasPhotoCheck(); i++) await reads.step();
    const final = reads.progress();
    assert.equal(final.state,"CHECKED");
    assert.deepEqual(final.performed.map(c=>c.result),["MATCH","MATCH"]);
    assert.deepEqual(final.skipped,[]);
    assert.equal(requests.length,1);
    assert.equal(reads.report().used.agent,0);
    assert.deepEqual(transfers,point==="between" || point==="before" ? ["1/1","2/1"] : ["1/1","1/1","2/1"]);
  });
}

test("a user pause across photo expiry discards the previous local result", async t => {
  const { reads, transport, expire, calls, buffers, transfers } = expiring(t);
  transport.pages.push(page([post("1")]));
  await reads.list(site);
  transport.before = phase => { if (phase==="/compare/fetch") reads.pause(); };
  await reads.step();
  const pause = reads.paused()!;
  assert.ok(pause);
  assert.equal(reads.progress().skipped[0].next,"verify post");
  expire();
  transport.matched=false;
  assert.ok(await reads.renewPhoto(site,new AbortController().signal));
  await reads.step();
  assert.equal(calls.at(-1),"/compare/renew");
  assert.equal(reads.progress().skipped[0].next,"photo");
  assert.ok(reads.resumePaused(pause));
  await reads.step();
  assert.deepEqual(transfers,["1/1","1/1"]);
  assert.equal(buffers.length,2);
  assert.equal(reads.progress().performed[0].result,"NO_MATCH");
});

test("renewal does not retry a quality hold or reuse a partial DETAIL result", async t => {
  const { reads, transport, expire, calls, transfers } = expiring(t);
  transport.pages.push(page([post("1"),post("2")]));
  transport.lowQuality = true;
  await reads.list(site);
  await reads.step();
  assert.equal(reads.progress().skipped[0].review,"QUALITY");
  transport.before = phase => { if (phase === "compare DETAIL") expire(); };
  await reads.step();
  assert.equal(reads.progress().coverage[0].held,1);
  assert.ok(await reads.renewPhoto(site,new AbortController().signal));
  transport.lowQuality=false;
  const phases: string[] = [];
  transport.before = name => phases.push(name);
  await reads.step();
  assert.deepEqual(phases,["/compare/fetch","compare SMALL","get_post_public"]);
  assert.deepEqual(transfers,["1/1","1/1","2/1","2/1","2/1"]);
  assert.equal(calls.filter(c=>c==="/compare/renew").length,1);
  assert.equal(reads.progress().skipped[0].review,"QUALITY");
  assert.equal(reads.progress().performed[0].result,"MATCH");
  assert.equal(reads.hasPhotoCheck(),false);
});

for (const limit of ["remote","seconds"]) test("photo renewal waits for separate " + limit + " extension", async t => {
  let clock = 0;
  t.mock.method(performance,"now",()=>clock);
  const config = localLimits();
  if (limit==="remote") {
    config.limits.remote=7;
    config.maximum.remote=10;
  }
  const { reads, transport, expire, calls } = expiring(t,config);
  transport.pages.push(page([post("1")]));
  await reads.list(site);
  transport.before = phase => {
    if (phase!=="/compare/fetch") return;
    if (limit==="seconds") clock=config.limits.seconds*1000+1;
    expire();
  };
  await reads.step();
  assert.equal(calls.length,7);
  assert.equal(reads.canRenewPhoto(site),false);
  const offer = reads.continuation()!;
  assert.equal(offer?.change.limit,limit);
  assert.equal(offer.remainingWork,1);
  assert.equal((await reads.resume(offer)).state,"REPLAN");
  assert.equal((await reads.resume(offer)).state,"STOP");
  await reads.step();
  assert.equal(calls.length,7);
  assert.equal(reads.progress().state,"HOLD");
  assert.ok(await reads.renewPhoto(site,new AbortController().signal));
  await reads.step();
  assert.equal(reads.progress().state,"CHECKED");
  assert.equal(calls.length,10);
});

test("a 403 at expiry can resume only under a fresh scope and a still-current version", async t => {
  const { reads, desk, transport, expire, calls, transfers } = expiring(t);
  transport.pages.push(page([post("1")]));
  await reads.list(site);
  transport.denied="/compare/fetch";
  transport.before = phase => { if (phase===transport.denied) expire(); };
  await reads.step();
  assert.equal(reads.progress().coverage[0].unchecked,1);
  assert.equal(calls.at(-1),"/compare/fetch");
  transport.denied="";
  transport.versions.set("1",2);
  assert.ok(await reads.renewPhoto(site,new AbortController().signal));
  await reads.step();
  assert.deepEqual(transfers,["1/1"]);
  assert.equal(reads.progress().performed.length,0);
  assert.deepEqual(desk.candidateVersions().map(row => row.version), [2]);
});

test("two concurrent expired images cannot be revived after withdrawal", async t => {
  const { reads, transport, expire, calls, buffers } = expiring(t);
  transport.pages.push(page([post("1"),post("2")]));
  await reads.list(site);
  let images = 0;
  transport.before = phase => { if (phase==="/compare/fetch" && ++images===2) expire(); };
  const proposals = reads.view().publicRefs.map(candidateRef=>({candidateRef,kind:"FACE_PAST"}));
  await Promise.all(proposals.map(reads.match));
  assert.equal(images,2);
  assert.equal(buffers.length,0);
  assert.equal(reads.progress().coverage[0].unchecked,2);
  assert.ok(reads.canRenewPhoto(site));
  const used = calls.length;
  reads.withdraw(site);
  assert.equal(await reads.renewPhoto(site,new AbortController().signal),false);
  await Promise.all(proposals.map(reads.match));
  assert.equal(calls.length,used);
  assert.deepEqual(reads.view().publicRefs,[]);
});

for (const denied of [1,2]) test("server expiry interrupts both checks with " + denied + " early scope refusals", async t => {
  const { reads, transport, calls } = expiring(t);
  transport.pages.push(page([post("1"),post("2")]));
  await reads.list(site);
  let requestsSeen = 0;
  transport.before = phase => {
    if (phase==="/compare/fetch") transport.denied = ++requestsSeen<=denied ? phase : "";
  };
  const proposals = reads.view().publicRefs.map(candidateRef=>({ candidateRef, kind:"FACE_PAST" }));
  await Promise.all(proposals.map(reads.match));
  assert.equal(requestsSeen,2);
  assert.equal(reads.progress().coverage[0].unchecked,2);
  assert.equal(reads.canRenewPhoto(site),true);
  const used = calls.length;
  await reads.step();
  assert.equal(calls.length,used);
  assert.ok(await reads.renewPhoto(site,new AbortController().signal));
  await reads.step();
  await reads.step();
  assert.equal(reads.progress().performed.length,2);
});

test("a transient photo warning clears and cannot hide a rejected cursor", async t => {
  const { reads, desk, transport } = scene(t);
  desk.request("COPY", copy);
  transport.pages.push(page([post("1")], crypto.randomUUID()), "expired");
  await reads.list(site);
  transport.photo = false;
  assert.equal(reads.progress().state, "REPLAN");
  assert.match(reads.report().warnings[0].message, /permission is unavailable/);
  transport.photo = true;
  assert.equal(reads.report().warnings.length, 0);
  transport.photo = false;
  await reads.list(site);
  reads.progress();
  assert.match(reads.report().warnings[0].message, /rejected the next page/i);
});

for (const limited of [true,false]) test("finishing never consumes an unavailable photo check, limit=" + limited, async t => {
  const { reads, desk, transport, calls } = scene(t, localLimits(), [origin + "/PHOTO/8"]);
  desk.request("COPY", copy);
  transport.pages.push(page([post("1"),post("2"),post("3")]));
  await reads.list(site);
  await reads.step();
  assert.equal(reads.progress().investigated, 1);
  transport.photo = false;
  const result = await reads.step(async () => {
    transport.photo = transport.limited = limited;
    return { finish: true };
  });
  assert.ok("finishProposed" in result && result.finishProposed);
  const expected = limited ? [1,1,1] : [1,0,2];
  const { checked, held, unchecked } = reads.progress().coverage[0];
  assert.deepEqual([checked,held,unchecked],expected);
  assert.equal(calls.filter(c => c === "/compare/fetch").length, limited ? 2 : 1);
  assert.equal(reads.progress().state, "HOLD");
});

test("an older revision on a fresh page cannot reactivate the previous check", async t => {
  const { reads, desk, transport, transfers } = scene(t);
  transport.versions.set("1", 2);
  transport.pages.push(page([post("1", 2)], crypto.randomUUID()), "expired", page([post("1")]));
  desk.request("COPY", copy);
  await reads.step();
  await reads.step();
  assert.equal(reads.progress().coverage[0].checked, 1);
  await reads.step();
  assert.equal(reads.restartList(reads.listRestart(site)!, consent), true);
  await reads.step();
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.progress().coverage[0].missing, 1);
  assert.equal(reads.progress().performed.length, 0);
  assert.deepEqual(reads.view().publicRefs, []);
  assert.deepEqual(transfers, ["1/2"]);
});

test("a settings reset or withdrawal discards the checkpoint after a photo is received", async t => {
  const { reads, desk, transport, buffers, calls } = scene(t);
  transport.pages.push(page([post("1")]));
  desk.request("COPY", copy);
  await reads.step();
  transport.before = phase => { if (phase === "/compare/fetch") reads.pause(); };
  await reads.step();
  assert.equal(reads.progress().skipped[0].next, "verify post");
  assert.equal(buffers.length, 1);
  assert.ok(buffers[0].every(b => b === 0));
  const paused = reads.paused()!;
  reads.changeSettings();
  assert.equal(reads.resumePaused(paused), false);
  await reads.step();
  assert.deepEqual(reads.progress().skipped, []);
  assert.equal(calls.at(-1), "/compare/fetch");
});

test("D17 decisions stay one-use across a user pause and settings change, including the final allowance", async t => {
  const config = localLimits();
  config.limits.remote = 6;
  config.maximum.remote = 8;
  const { reads, allow, transport, calls } = scene(t, config);
  transport.pages.push(page([post("1")], crypto.randomUUID()), page([post("2")], crypto.randomUUID()),
    page([post("3")], crypto.randomUUID()));
  await reads.list(site, 1);
  const stale = reads.continuation()!;
  assert.ok(stale);
  const pause = reads.pause()!;
  assert.equal((await reads.resume(stale)).state, "STOP");
  assert.equal(reads.resumePaused(pause), true);
  assert.equal((await reads.resume(stale)).state, "STOP");
  assert.equal(reads.report().remaining, 0);
  const offer = reads.continuation()!;
  assert.deepEqual(offer.change, { limit: "remote", amount: 2, cap: 6, used: 6 });
  const both = await Promise.all([reads.resume(offer), reads.resume(offer)]);
  assert.deepEqual(both.map(item => item.state), ["REPLAN", "STOP"]);
  await reads.step();
  await reads.step();
  assert.equal(reads.report().used.remote, 8);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.continuation(), undefined);
  reads.changeSettings();
  assert.ok(allow());
  assert.equal(reads.report().remaining, 0);
  assert.equal(reads.report().limits.remote, 8);
  assert.equal(reads.continuation(), undefined);
  await reads.step();
  assert.equal(calls.length, 8);
});

test("a key change while waiting for more calls invalidates the offer and retains all debits", async t => {
  const config = localLimits();
  config.limits.remote = 6;
  const { reads, desk, allow, transport, calls } = scene(t, config);
  desk.request("COPY", copy);
  transport.pages.push(page([post("1")], crypto.randomUUID()));
  await reads.list(site);
  const offer = reads.continuation()!;
  assert.ok(offer);
  const used = reads.report();
  reads.changeSettings();
  assert.equal((await reads.resume(offer)).state, "STOP");
  assert.equal(reads.continuation(), undefined);
  assert.deepEqual(reads.view().publicRefs, []);
  assert.ok(allow());
  assert.equal((await reads.resume(offer)).state, "STOP");
  assert.equal(reads.report().responseBytes, used.responseBytes);
  assert.equal(reads.report().runningMs, used.runningMs);
  assert.equal(reads.report().remaining, 0);
  assert.equal(reads.report().limits.remote, 6);
  assert.equal(calls.length, 6);
});

test("a site 429 remains binding after pause, reset and reapproval, without claiming coverage", async t => {
  const { reads, desk, allow, transport, calls } = scene(t);
  desk.request("COPY", copy);
  transport.limited = true;
  transport.pages.push(page([post("1"), post("2")], crypto.randomUUID()));
  await reads.step();
  await reads.step();
  const [coverage] = reads.progress().coverage;
  assert.deepEqual(coverage, { site, known: 2, checked: 0, held: 1, unchecked: 1,
    missing: 0, moreUnknown: true, cursorRejected: false });
  const paused = reads.pause()!;
  assert.equal(reads.resumePaused(paused), true);
  assert.equal(reads.progress().state, "HOLD");
  reads.changeSettings();
  assert.ok(allow());
  transport.limited = false;
  assert.equal((await reads.list(site)).state, "STOP");
  await reads.step();
  assert.equal(reads.continuation(), undefined);
  assert.equal(calls.length, 7);
});

test("controls require separate clicks for resume and fresh consent and show missing and unknown counts", async t => {
  const { reads, desk, requests, transport } = scene(t);
  transport.pages.push(page([post("1")], crypto.randomUUID()), "expired", page([post("1")]));
  desk.request("COPY", copy);
  await reads.step();
  await reads.step();
  const lines: string[] = [];
  const actions = new Map<string, () => void>();
  let advances = 0;
  let allowed = true;
  const area = {
    ownerDocument: {
      createElement() {
        return { isConnected: true, textContent: "",
          addEventListener(_: string, click: () => void) { actions.set(this.textContent, click); } };
      },
    },
    append(line: { textContent: string }) { lines.push(line.textContent); },
  } as unknown as HTMLElement;
  function draw(running = false) {
    lines.length = 0;
    actions.clear();
    showListCoverage(area, reads.progress());
    lookupControls(area, reads, reads.progress(), {
      canResume: () => allowed, running, draw, advance: () => { advances++; }, stop: () => reads.finish("STOP"),
    });
  }
  draw(true);
  actions.get("Pause investigation")!();
  assert.equal(reads.progress().state, "PAUSED");
  assert.ok(lines.join(" ").includes("additional posts is unknown"));
  const resume = actions.get("Resume investigation")!;
  resume();
  resume();
  assert.equal(advances, 1);
  assert.equal(requests.length, 1);
  await reads.step();
  draw();
  assert.ok(lines.join(" ").includes("included in unchecked): 1"));
  const label = "Allow a new public list scan on Weave";
  allowed = false;
  actions.get(label)!();
  assert.equal(advances, 1);
  assert.equal(reads.progress().state, "HOLD");
  allowed = true;
  draw();
  const restart = actions.get(label)!;
  restart();
  restart();
  assert.equal(advances, 2);
  assert.equal(requests.length, 2);
  await reads.step();
  draw();
  assert.ok(lines.join(" ").includes("Checked: 1. On hold: 0. Unchecked: 0."));
  assert.equal(reads.progress().state, "CHECKED");
  assert.equal(actions.has(label), false);
});

test("a small allowance stops at 40 and each explicit two-call extension ends at or below 48", async t => {
  const config = localLimits();
  config.limits.remote = 40;
  config.maximum.remote = 48;
  config.add.remote = 2;
  const { reads, desk, calls, transport, transfers } = scene(t, config);
  desk.request("COPY", copy);
  const posts = Array.from({ length: 22 }, (_, i) => post(String(i + 1)));
  transport.pages.push(page(posts.slice(0, 10), crypto.randomUUID()), page(posts.slice(10, 14), crypto.randomUUID()),
    page(posts.slice(14, 18), crypto.randomUUID()), page(posts.slice(18, 21), crypto.randomUUID()),
    page([posts[21]], crypto.randomUUID()));
  async function runUntilDecision() {
    while (reads.progress().state === "REPLAN") {
      const before = calls.length;
      await reads.step();
      assert.ok(calls.length > before && calls.length <= 48);
    }
    return reads.progress();
  }
  const first = await runUntilDecision();
  assert.equal(first.state, "CONTINUE");
  assert.equal(first.coverage[0].checked, 16);
  assert.equal(calls.length, 40);
  for (const cap of [40, 42, 44, 46]) {
    assert.equal((await reads.step()).state, "CONTINUE");
    const offer = reads.continuation()!;
    assert.deepEqual(offer.change, { limit: "remote", amount: 2, cap, used: cap });
    assert.equal(calls.length, cap);
    assert.equal((await reads.resume(offer)).state, "REPLAN");
    assert.equal((await reads.resume(offer)).state, "STOP");
    await runUntilDecision();
  }
  const final = reads.progress();
  assert.equal(final.state, "HOLD");
  assert.deepEqual(final.coverage[0], { site, known: 22, checked: 19, held: 0, unchecked: 3,
    missing: 0, moreUnknown: true, cursorRejected: false });
  assert.equal(transfers.length, 19);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.report().used.agent, 0);
  reads.changeSettings();
  assert.equal(reads.report().remaining, 0);
  assert.equal(calls.length, 48);
});

test("an ambiguous page arriving during pause shows a hold, not a dead Resume button", async t => {
  const { reads, transport, calls } = scene(t);
  transport.pages.push("invalid");
  let pause: ReturnType<typeof reads.pause>;
  transport.before = phase => { if (phase === pageTool) pause = reads.pause(); };
  assert.equal((await reads.step()).state, "HOLD");
  assert.ok(pause);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.paused(), undefined);
  assert.equal(reads.resumePaused(pause), false);
  assert.equal(reads.listRestart(site), undefined);
  await reads.step();
  assert.equal(calls.length, 6);
});

for (const phase of ["page", "photo"]) test("manual 429 resume preserves the unfinished " + phase, async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { reads, desk, transport, calls, session } = scene(t);
  // Keep this mock grant alive beyond the service's rolling hour.
  session.expires = now + 7_200_000;
  reads.withdraw(site);
  assert.ok(reads.approve(site, origin, consent));
  desk.request("COPY", copy);
  transport.pages.push(page([post("1")]));
  transport.limitedPage = phase === "page";
  transport.limited = phase === "photo";
  await reads.step();
  if (phase === "photo") await reads.step();
  const hold = reads.siteHold(site)!;
  assert.ok(hold);
  assert.equal(hold.until, now + 20_000);
  assert.equal(reads.resumeSite(hold), false);
  const used = calls.length;
  now = hold.until;
  transport.limited = transport.limitedPage = false;
  await reads.step();
  assert.equal(calls.length, used);
  assert.ok(reads.resumeSite(hold));
  assert.equal(reads.resumeSite(hold), false);
  assert.equal(calls.length, used);
  assert.equal(reads.progress().state, "REPLAN");
  await reads.step();
  assert.equal(calls[used], phase === "page" ? pageTool : "/compare/fetch");
  assert.equal(reads.report().used.remote, calls.length);
});

test("112 expiry requires fresh authorization and a fresh list, skipping only completed versions", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { desk, reads, session, transport, transfers, requests, allow, calls, registerCopy } = scene(t);
  await registerCopy();
  const cursor = crypto.randomUUID();
  transport.pages.push(page([post("1"), post("2"), post("3")], cursor));
  await reads.list(site);
  await reads.step();
  await reads.step();
  assert.deepEqual(transfers, ["1/1", "2/1"]);
  const old = desk.access(site)!;
  const refs = reads.view().publicRefs;
  const before = calls.length;
  now = session.expires;
  await reads.step();
  assert.ok(old.signal.aborted);
  assert.equal(calls.length, before);
  assert.equal(desk.access(site), undefined);
  for (const ref of refs) assert.equal(desk.candidate(ref), undefined);
  assert.deepEqual(reads.previousChecks(site), { checked: 2, matches: 0 });
  assert.equal(allow(), false);
  session.expires = now + 300_000;
  transport.view = "view_" + "n".repeat(43);
  assert.ok(allow());
  assert.notEqual(desk.access(site)?.grant.grant, old.grant.grant);
  transport.versions.set("2", 2);
  transport.pages.push(page([post("1"), post("2", 2), post("3")]));
  await registerCopy();
  await reads.list(site);
  await reads.step();
  await reads.step();
  assert.deepEqual(requests.map(p => p.cursor), [null, null]);
  assert.deepEqual(transfers, ["1/1", "2/1", "2/2", "3/1"]);
  assert.equal(reads.view().publicRefs.length, 2);
  reads.withdraw(site);
  assert.equal(reads.previousChecks(site), undefined);
});

for (const when of ["before", "after"]) {
  test("127 adding face checks " + when + " a renewed list reopens all 103 copy-only checks", async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const { desk, reads, session, transport, transfers, requests, allow, registerCopy, registerFaces } = scene(t);
    const posts = Array.from({ length: 103 }, (_, i) => post(String(1001 + i)));
    async function catalog() {
      for (let i = 0; i < posts.length; i += 10) {
        transport.pages.push(page(posts.slice(i, i + 10), i + 10 < posts.length ? crypto.randomUUID() : null));
        await reads.list(site);
      }
    }
    await registerCopy();
    desk.request("FACE_PAST", { consented: true, source: "SELF", direct: true });
    desk.skipPhoto("FACE_PAST");
    await catalog();
    for (const _ of posts) await reads.step();
    assert.equal(transfers.length, posts.length);
    const old = reads.view().publicRefs;
    now = session.expires;
    assert.equal(desk.access(site), undefined);
    session.expires = now + 300_000;
    transport.view = "view_" + "n".repeat(43);
    assert.ok(allow());
    if (when === "before") await registerFaces();
    await catalog();
    if (when === "after") {
      assert.equal(reads.previousChecks(site)?.checked, posts.length);
      assert.deepEqual(reads.view().publicRefs, []);
      await registerFaces();
    }
    assert.equal(reads.previousChecks(site), undefined);
    assert.equal(reads.progress().coverage[0].unchecked, posts.length);
    assert.ok(old.every(ref => !desk.candidate(ref)));
    for (const _ of posts) { await reads.step(); await reads.step(); }
    const result = reads.progress();
    assert.equal(result.performed.filter(check => check.kind === "FACE_PAST").length, posts.length);
    assert.equal(result.skipped.length, 0);
    assert.equal(requests.length, 22);
  });
}

for (const when of ["before", "after", "unverified"]) {
  test("127 replaced or unverified copy reopens a renewed location · " + when, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const { desk, reads, session, transport, transfers, allow, registerCopy } = scene(t);
    await registerCopy();
    transport.matched = true;
    transport.pages.push(page([post("17")]), page([post("17")]));
    await reads.list(site);
    await reads.step();
    now = session.expires;
    assert.equal(desk.access(site), undefined);
    session.expires = now + 300_000;
    transport.view = "view_" + "n".repeat(43);
    assert.ok(allow());
    if (when === "unverified") desk.request("COPY", { ...copy, material: "fresh" });
    if (when === "before") await registerCopy(2);
    await reads.list(site);
    if (when === "after") {
      const old = reads.reviewLocations(site)[0];
      assert.ok(old.current());
      await registerCopy(2);
      assert.equal(old.current(), false);
    }
    assert.deepEqual(reads.reviewLocations(site), []);
    transport.matched = false;
    await reads.step();
    assert.deepEqual(transfers, ["17/1", "17/1"]);
    assert.equal(reads.progress().performed[0]?.result, "NO_MATCH");
  });
}

test("127 face reuse requires all registered photos, not just the first", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { desk, reads, session, transport, transfers, allow, registerFaces } = scene(t);
  await registerFaces();
  transport.pages.push(page([post("17")]));
  await reads.list(site);
  await reads.step();
  for (const second of [2, 3]) {
    now = session.expires;
    assert.equal(desk.access(site), undefined);
    session.expires = now + 300_000;
    transport.view = "view_" + String(second).repeat(43);
    assert.ok(allow());
    await registerFaces(second);
    transport.pages.push(page([post("17")]));
    await reads.list(site);
    assert.equal(reads.previousChecks(site)?.checked, second === 2 ? 1 : undefined);
    assert.equal(reads.view().publicRefs.length, second === 2 ? 0 : 1);
  }
  await reads.step();
  assert.deepEqual(transfers, ["17/1", "17/1"]);
  assert.equal(reads.progress().performed[0]?.kind, "FACE_PAST");
});

test("112 late list after revocation cannot replace a new account or import an old candidate", async t => {
  const { desk, reads, transport, allow, session } = scene(t);
  transport.pages.push(page([post("1")]), page([post("2")]));
  transport.before = name => {
    if (name !== pageTool) return;
    transport.before = () => {};
    reads.withdraw(site);
    session.account = "another";
    session.session = "replacement";
    transport.view = "view_" + "z".repeat(43);
    assert.ok(allow());
  };
  await reads.list(site);
  assert.equal(desk.candidateVersions().length, 0);
  assert.equal(desk.access(site)?.context.account, "another");
  await reads.list(site);
  assert.deepEqual(desk.candidateVersions().map(row => row.target), ["PHOTO/2"]);
});

test("a refused image scope preserves public reads and requires fresh permission", async t => {
  const { desk, reads, transport, calls } = scene(t);
  desk.request("COPY", copy);
  const original = desk.access(site)!;
  transport.pages.push(page([post("1")]));
  await reads.list(site);
  transport.denied = "/compare/fetch";
  await reads.step();
  assert.equal(calls.at(-1), transport.denied);
  assert.equal(original.signal.aborted,false);
  assert.equal(transport.photo,false);
  assert.match(reads.report().warnings[0].message,/permission is unavailable/);
  transport.photo=true;
  assert.equal(reads.report().warnings.length,0);
  transport.denied="";
  await reads.step();
  assert.equal(reads.progress().performed.length,1);
});

for (const mode of ["same", "changed", "absent", "negative", "account", "withdraw", "stale list", "cursor", "session", "revoke images"]) {
  test("112 historical location only after new list · " + mode, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const { desk, reads, session, transport, transfers, allow, registerCopy } = scene(t);
    transport.matched = mode !== "negative";
    await registerCopy();
    transport.pages.push(page([post("17")]));
    await reads.list(site);
    await reads.step();
    assert.equal(reads.progress().performed[0]?.result, transport.matched ? "MATCH" : "NO_MATCH");
    const old = desk.candidateVersions()[0].ref;
    now = session.expires;
    assert.equal(desk.access(site), undefined);
    assert.equal(desk.candidate(old), undefined);
    assert.deepEqual(reads.previousChecks(site), { checked: 1, matches: Number(transport.matched) });
    assert.deepEqual(reads.reviewLocations(site), []);
    if (mode === "account") session.account = "different";
    if (mode === "withdraw") reads.withdraw(site);
    session.expires = now + 300_000;
    transport.view = "view_" + "n".repeat(43);
    assert.ok(allow());
    await registerCopy();
    assert.deepEqual(reads.reviewLocations(site), []);
    transport.pages.push(page(mode === "absent" ? [] : [post("17", mode === "changed" ? 2 : 1)],
      mode === "cursor" ? crypto.randomUUID() : null));
    if (mode === "stale list") transport.before = name => { if (name === pageTool) reads.withdraw(site); };
    await reads.list(site);
    const locations = reads.reviewLocations(site);
    assert.deepEqual(transfers, ["17/1"]);
    assert.equal(desk.candidate(old), undefined);
    assert.equal(reads.progress().performed.length, 0);
    publishResults(desk, reads.progress(), false, true, s => ({current: () => !!desk.access(s)}),
      reads.previousChecks, reads.reviewLocations);
    assert.equal(matchSite(site), false);
    if (!["same", "cursor", "session", "revoke images"].includes(mode)) {
      assert.equal(canReviewMatches(), false);
      assert.deepEqual(locations, []);
      if (["withdraw", "account", "stale list"].includes(mode)) assert.equal(reads.previousChecks(site), undefined);
      if (mode === "changed") assert.equal(desk.candidateVersions()[0].version, 2);
      return;
    }
    assert.equal(desk.candidateVersions().length, 0);
    assert.deepEqual(reads.view().publicRefs, []);
    assert.equal(locations.length, 1);
    assert.equal(locations[0].target, "PHOTO/17");
    assert.equal(locations[0].version, 1);
    assert.equal(locations[0].current(), true);
    assert.equal(canReviewMatches(), true);
    assert.match(summaryText(), /locations for 1 of 1/);
    if (mode === "cursor") { transport.pages.push("expired"); await reads.list(site); }
    else if (mode === "session") desk.close();
    else if (mode === "revoke images") reads.forgetChecks(site);
    else reads.withdraw(site);
    assert.equal(locations[0].current(), false);
    assert.equal(canReviewMatches(), false);
    assert.doesNotMatch(summaryText(), /locations for/);
    assert.deepEqual(reads.reviewLocations(site), []);
  });
}

test("112 a sole new profile detail still allows a Planner hold before reading",async t=>{
  const {reads,desk,transport,calls}=scene(t,localLimits(),[],"IMPERSONATION");
  transport.pages.push(page([post("13")]));
  assert.equal((await reads.step()).state,"MATCH");
  assert.equal(desk.identityLookups().length,1);
  let decisions=0;
  const before=calls.length;
  await reads.step(async context=>{
    decisions++;
    assert.equal(context.details?.length,1);
    return {hold:true};
  });
  assert.equal(decisions,1);
  assert.deepEqual(reads.paused(),{sites:["SOCIAL"]});
  assert.equal(before,calls.length);
  assert.equal(calls.includes("get_post_public"),false);
});

for (const mode of ["changed", "deleted", "later-page", "partial", "mixed-negative"]) {
  test("112 renewed totals follow admitted versions · " + mode, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const { desk, reads, session, transport, transfers, allow, registerCopy } = scene(t);
    function counts(checked: number, possible: number) {
      publishResults(desk, reads.progress(), false, true, s => ({ current: () => !!desk.access(s) }),
        reads.previousChecks, reads.reviewLocations);
      const heading=summaryText().split("\n")[0];
      assert.match(heading,/^(Weave|Case total including earlier checks) — Checked: /);
      assert.ok(heading.split(" — ")[1].startsWith("Checked: " + checked + " · Possible matches: " + possible + " ·"), summaryText());
    }
    await registerCopy();
    transport.matched = true;
    transport.pages.push(page([post("1"), post("2")]));
    await reads.list(site);
    await reads.step();
    transport.matched = mode !== "mixed-negative";
    await reads.step();
    const matches = transport.matched ? 2 : 1;
    counts(2, matches);
    now = session.expires;
    assert.equal(desk.access(site), undefined);
    counts(2, matches);
    session.expires = now + 300_000;
    transport.view = "view_" + "n".repeat(43);
    assert.ok(allow());
    await registerCopy();
    counts(2, matches);
    if (mode === "deleted") transport.pages.push(page([]));
    else if (mode === "changed" || mode === "later-page") {
      transport.versions.set("1", 2);
      transport.pages.push(page([post("1", 2)], mode === "later-page" ? crypto.randomUUID() : null));
    } else transport.pages.push(page([post("2")]));
    await reads.list(site);
    const changed = mode === "changed" || mode === "later-page";
    const retained = !changed && mode !== "deleted";
    counts(Number(retained), Number(retained && transport.matched));
    if (retained) assert.match(summaryText(), /1 previously checked/);
    else assert.doesNotMatch(summaryText(), /previously checked/);
    assert.equal(matchSite(site), false);
    assert.equal(reads.reviewLocations(site).length, Number(retained && transport.matched));
    if (changed) {
      await reads.step();
      counts(1, 1);
      assert.deepEqual(transfers, ["1/1", "2/1", "1/2"]);
      if (mode === "later-page") {
        transport.pages.push(page([post("2")]));
        await reads.list(site);
        counts(2, 2);
        assert.deepEqual(reads.reviewLocations(site).map(x => x.target), ["PHOTO/2"]);
      }
    }
    now = session.expires;
    assert.equal(desk.access(site), undefined);
    counts(mode === "later-page" ? 2 : Number(mode !== "deleted"),
      mode === "later-page" ? 2 : Number(mode !== "deleted" && transport.matched));
  });
}
