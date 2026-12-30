import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { caseModel } from "../chat/case-model.ts";
import { loadDeskNetwork } from "./desk-network.ts";
import { once } from "node:events";
import { createServer } from "node:http";
import { test, type TestContext } from "node:test";
import { Library } from "../../platform/fixtures/catalog.ts";
import type { Site } from "../../platform/common.ts";
import { socialMcp } from "../../platform/social-mcp/server.ts";
import { videoMcp } from "../../platform/video-mcp/server.ts";
import { startInvestigation, type Context } from "../investigation/investigation.ts";
import { Device, type DeviceModule } from "../investigation/device.ts";
import { createPublicLookup, siteOrigin } from "./public-lookup.ts";
import { connectRouter } from "../chat/connect-router.ts";
import { createChatSession } from "../chat/session.ts";
import { draftBook } from "../drafting/book.ts";
import { reportFlow } from "../write/report-flow.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { originalReport } from "../card/report-delivery.ts";
import { caseReport } from "../card/case-report.ts";
import { purposeUsage } from "./purpose-usage.ts";
import { onEveryReset } from "../write/reset-signal.ts";
import { localLimits, type Limits } from "./read-ledger.ts";
import type { DemoViewReader } from "./public-peer.ts";
import type { Propose } from "./bound-read.ts";

const video = siteOrigin("VIDEO");
const social = siteOrigin("SOCIAL");
const urls = [video + "/VIDEO/51", video + "/VIDEO/52", social + "/PROFILE/17", social + "/PHOTO/17"];
const consent = { lookup: true, scope: "TARGETS" } as const;
const exactTool: Propose = async ({ target }) =>
  ({ action: "alias" in target ? "lookup_profile" : "get_post_public", args: target });
const settings = (remote: number, maximum = remote) => {
  const config = localLimits();
  config.limits.remote = remote;
  config.maximum.remote = maximum;
  // Small fixtures stop between individual setup stages to test resumption.
  config.add.remote = 2;
  return config;
};

type Call = { site: Site; phase: string; body: Record<string, any> | undefined; init: RequestInit };
type Intercept = (call: Call, send: () => Promise<Response>) => Promise<Response>;

function deferred() {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  return { ready, release };
}

function received(url: string, body: unknown, status = 200) {
  const response = new Response(body === undefined ? undefined : JSON.stringify(body),
    { status, headers: { "content-type": "application/json" } });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

// In tests only, route the two D04 fixture names to ephemeral loopback servers.
// Their manifests, definitions, initialize, notification, tools and P04/P05 responses are real.
async function open(t: TestContext, options: {
  demoView?: DemoViewReader;
  review?: Parameters<typeof createPublicLookup>[1]["review"];
  publicGoals?: string[];
  provider?: (input: Record<string, any>) => unknown;
  addresses?: string[]; aliases?: string[]; socialAliases?: string[]; intercept?: Intercept; propose?: Propose; config?: Limits;
  markers?: string[]; onPeerChange?: () => void; discovery?: boolean; impersonation?: boolean; statement?: Record<string, unknown>;
} = {}) {
  const calls: Call[] = [];
  const contexts = new Map<Site, Context>();
  const peers = new Map<string, { site: Site; address: string }>();
  const native = globalThis.fetch;
  const owner = { caseId: "case-A", person: "person-A" };
  for (const site of ["SOCIAL", "VIDEO"] as const) {
    const origin = siteOrigin(site);
    const ctx = { origin, site, db: new Library(site), desk: "https://desk.example" };
    const mcp = site === "SOCIAL" ? socialMcp : videoMcp;
    const server = createServer(async (req, res) => {
      if (!await mcp(req, res, req.url!, ctx)) res.writeHead(404).end();
    });
    server.listen(0, "127.0.0.1");
    t.after(() => { server.close(); server.closeAllConnections(); });
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    peers.set(origin, { site, address: "http://127.0.0.1:" + address.port });
    contexts.set(site, { ...owner, site, origin, space: 1, tab: "tab-A", session: "session-" + site,
      account: "account-A", expires: Date.now() + 60_000 });
  }
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { origin, pathname } = new URL(url);
    if (origin === "https://desk.example") {
      assert.ok(pathname === "/agent-manifest.json" || pathname === "/desk.network.json");
      const body = readFileSync(new URL("../../runtime/public/site/desk" + pathname, import.meta.url), "utf8");
      const response = received(url, JSON.parse(body));
      response.headers.set("access-control-allow-origin", "*");
      return response;
    }
    const peer = peers.get(origin);
    assert.ok(peer, "only the two test peers are reachable");
    const body = init.body && JSON.parse(String(init.body));
    const call = { site: peer.site, init, body, phase: body?.method ??
      (pathname === "/agent-manifest.json" ? "manifest" : "definition") };
    calls.push(call);
    const send = async () => {
      const response = await native(peer.address + pathname, { ...init, headers: { ...init.headers, Origin: "https://desk.example" } });
      assert.equal(response.url, peer.address + pathname);
      Object.defineProperty(response, "url", { value: url });
      return response;
    };
    return options.intercept ? options.intercept(call, send) : send();
  });
  const desk = startInvestigation(options.discovery ? { ...owner, type:null, types:[], intimate:null, purpose:"FACE_DISCOVERY",
    subject:"SELF_ADULT", region:"US", statement:{id:"s",revision:1,targets:[]} } : { ...owner, type: options.impersonation ? "IMPERSONATION" : "NCII",
    types: options.impersonation ? ["IMPERSONATION"] : ["NCII", "SYNTHETIC"], intimate: true,
    subject: "SELF_ADULT", region: "US", addresses: options.addresses ?? urls,
    ...(options.statement && { statement: options.statement }),
    captures: [
      ...(options.aliases ?? []).map(edited => ({ site: "VIDEO", ocr: "review", edited, confirmed: true })),
      ...(options.socialAliases ?? []).map(edited => ({ site: "SOCIAL", ocr: "review", edited, confirmed: true })),
    ] },
  site => contexts.get(site), await loadDeskNetwork("https://desk.example"));
  assert.ok("authorize" in desk);
  t.after(() => desk.close());
  const messages: Record<string, any>[] = [];
  const agent = options.provider && caseModel(desk.network!, {
    publicGoals: () => options.publicGoals ?? [],
    async askForLookup(input) {
      const data = JSON.parse(input[1].content);
      messages.push(data);
      return { reply: JSON.stringify(options.provider!(data)) };
    },
    showState() { assert.fail(); },
  }, () => {});
  const deskReads = createPublicLookup(desk, { propose: agent?.propose ?? options.propose ?? exactTool,
    review: agent?.review ?? options.review,
    demoView: options.demoView, config: options.config, privateMarkers: options.markers, onPeerChange: options.onPeerChange });
  const { request, run } = deskReads;
  const allow = (site: Site) => deskReads.approve(site, siteOrigin(site), consent);
  const clues = (site: Site) => deskReads.view().clues.filter(c => c.site === site)
    .map(({ tried, ...fields }) => ({ ...fields, type: "NCII" }));
  const candidate = (ref: string, site: Site = "VIDEO") => ({ site, type: "NCII", candidateRef: ref });
  const perform = (answer: unknown) => run(request(answer));
  const sent = () => calls.filter(call => call.phase === "tools/call");
  return { desk, reads: deskReads, calls, contexts, allow, clues, candidate, perform, sent, messages,
    step: () => deskReads.step(agent?.choose) };
}

test("DESK delegates PROFILE 17 and VIDEO 51 exactly once to the respective approved front", async t => {
  const { allow, calls, clues, perform, sent } = await open(t, {
    addresses: [social + "/PROFILE/17", video + "/VIDEO/51"],
  });
  assert.equal(calls.length, 0);
  assert.ok(allow("SOCIAL"));
  assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  assert.ok(calls.every(call => call.site === "SOCIAL"));
  assert.ok(allow("VIDEO"));
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.deepEqual(sent().map(call => [call.site, call.body!.params]), [
    ["SOCIAL", { name: "get_post_public", arguments: { service: "PROFILE", postId: "17" } }],
    ["VIDEO", { name: "get_post_public", arguments: { service: "VIDEO", postId: "51" }, _meta: { "teamplj/publicContext":true } }],
  ]);
});

test("R03 → R08 → D08 reads both real peers with two independent approvals, five setup calls each", async t => {
  const { reads, desk, allow, calls, clues, perform, sent } = await open(t);
  assert.equal(reads.approve("SOCIAL", video, consent), false);
  assert.ok(allow("SOCIAL"));
  const [profile, photo] = clues("SOCIAL");
  assert.equal((await perform({ ...photo, site: "VIDEO" })).state, "STOP");
  assert.equal(calls.length, 0);
  assert.equal(reads.report().used.remote, 0);
  const first = desk.access("SOCIAL")!.grant.grant;
  assert.ok(allow("VIDEO"));
  assert.ok(allow("SOCIAL"));
  assert.equal(desk.access("SOCIAL")!.grant.grant, first);
  const [a, b] = clues("VIDEO");
  for (const item of [profile, a, photo, b]) assert.equal((await perform(item)).state, "MATCH");
  const report = reads.report();
  assert.equal(report.used.remote, 14);
  assert.equal(report.decisions.filter(item => item.sent).length, 14);
  assert.equal(report.evidence, 4);
  assert.equal(report.attempts.length, 4);
  assert.equal(new Set(report.attempts.map(item => item.requestId)).size, 4);
  assert.equal(reads.progress().investigated, 4);
  for (const site of ["SOCIAL", "VIDEO"]) {
    const steps = calls.filter(call => call.site === site);
    assert.deepEqual(steps.map(s => s.phase), ["manifest", "definition", "initialize", "notifications/initialized",
      "tools/list", "tools/call", "tools/call"]);
    assert.equal("id" in steps[3].body!, false);
  }
  assert.deepEqual(sent().map(s => s.body!.params.arguments), [
    { service: "PROFILE", postId: "17" }, { service: "VIDEO", postId: "51" },
    { service: "PHOTO", postId: "17" }, { service: "VIDEO", postId: "52" },
  ]);
  for (const { body, init } of calls) {
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "manual");
    assert.equal(init.referrerPolicy, "no-referrer");
    if (body) assert.doesNotMatch(JSON.stringify(body), /case-A|account-A|session-|grant|clueRef|candidateRef|requestId|attemptId/);
  }
  assert.equal(reads.finish("VIEW").investigated, 4);
  reads.withdraw("SOCIAL");
  assert.equal(reads.report().evidence, 2);
  assert.equal(reads.progress().investigated, 2);
  assert.ok(desk.access("VIDEO"));
  assert.ok(allow("SOCIAL"));
  assert.notEqual(desk.access("SOCIAL")!.grant.grant, first);
  assert.equal((await perform(photo)).state, "STOP");
  assert.equal(calls.length, 14);
  reads.finish("STOP");
  assert.equal(reads.report().evidence, 0);
  assert.ok(!desk.access("SOCIAL") && !desk.access("VIDEO"));
});

test("51 → 52 → one follow-up on 51 links the new attempt and refuses forged and duplicate handles", async t => {
  const { reads, allow, sent, clues, candidate, perform } = await open(t);
  allow("VIDEO");
  const [a, b] = clues("VIDEO");
  const handle = reads.request(a)!;
  const started = reads.run(handle);
  assert.equal(reads.request({ ...a, type: "SYNTHETIC" }), undefined);
  assert.equal((await reads.run(handle)).state, "STOP");
  assert.equal((await reads.run({ ...handle })).state, "STOP");
  const reply = await started;
  assert.ok("rows" in reply && reply.rows);
  const ref = reply.rows[0].candidate;
  assert.equal((await perform(b)).state, "MATCH");
  for (const fake of [{ ...a, candidateRef: ref }, candidate(ref, "SOCIAL"), candidate("unknown"),
    { ...candidate(ref), version: 1 }, { ...candidate(ref), postId: "52" }, { ...a, requestId: "x" }, a]) {
    assert.equal(reads.request(fake), undefined);
  }
  const follow = reads.request(candidate(ref))!;
  assert.ok(follow);
  assert.equal(follow.requestId, handle.requestId);
  assert.notEqual(follow.attemptId, handle.attemptId);
  assert.equal((await reads.run(follow)).state, "MATCH");
  assert.equal(reads.request(candidate(ref)), undefined);
  assert.deepEqual(sent().map(x => x.body!.params.arguments.postId), ["51", "52", "51"]);
  assert.deepEqual(reads.report().attempts.map(x => x.reason), ["FIRST", "FIRST", "RECHECK"]);
  assert.equal(reads.report().used.remote, 8);
  assert.equal(reads.progress().investigated, 2);
});

test("P03 sees only the public projection. Swaps, invented references and private markers spend no tool attempt", async t => {
  let change = 0;
  const requests: unknown[] = [];
  const { reads, allow, sent, clues, perform } = await open(t, { markers: ["52"], propose: async (request, signal) => {
    requests.push(structuredClone(request));
    const good = await exactTool(request, signal) as { action: string; args: object };
    switch (change++) {
      case 0: return { ...good, args: { ...good.args, postId: "52" } };
      case 1: return { ...good, args: { ...good.args, service: "SOCIAL" } };
      case 2: return { ...good, candidateRef: "other" };
      case 3: return { ...good, action: "report_status" };
      default: return good;
    }
  } });
  allow("VIDEO");
  const [a, b] = clues("VIDEO");
  for (const item of [a, a, a, a, b]) {
    assert.equal((await perform(item)).state, "STOP");
    assert.equal(reads.report().used.remote, 5);
    assert.deepEqual(reads.report().attempts, []);
    assert.deepEqual(reads.view().clues.map(c => c.tried), [[], []]);
  }
  assert.equal(sent().length, 0);
  assert.doesNotMatch(JSON.stringify(requests), /case-A|session-|account-A|clueRef|candidateRef|requestId|NCII|"postId":"52"/);
  assert.equal((await perform(a)).state, "MATCH");
  assert.equal(sent().length, 1);
});

test("one remaining, two requests: a single setup, one call, no double charge at continuation", async t => {
  const { reads, allow, calls, clues, sent, perform } = await open(t, { config: settings(6, 8) });
  allow("VIDEO");
  const results = await Promise.all(clues("VIDEO").map(perform));
  assert.deepEqual(results.map(r => r.state).sort(), ["MATCH", "OVER_BUDGET"]);
  assert.equal(calls.length, 6);
  assert.equal(sent().length, 1);
  assert.equal(reads.report().used.remote, 6);
  const item = reads.continuation()!;
  assert.equal(item.completed.length, 5);
  assert.equal(item.next, "tools/call");
  assert.equal(item.remainingWork, 1);
  assert.deepEqual(item.change, { used: 6, amount: 2, cap: 6, limit: "remote" });
  assert.equal(reads.finish("VIEW").state, "HOLD");
  assert.equal(reads.report().remaining, 0);
  assert.equal(calls.length, 6);
  const first = reads.resume(item);
  const second = reads.resume(item);
  assert.equal(reads.report().used.remote, 6);
  assert.equal(reads.report().remaining, 2);
  assert.equal((await second).state, "STOP");
  assert.equal((await first).state, "MATCH");
  assert.equal(calls.length, 7);
  assert.equal(reads.report().remaining, 1);
  assert.equal(reads.report().limits.remote, 8);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.finish().state, "CHECKED");
});

test("pause before each of the six sends and resume from the exact pending stage", async t => {
  for (let count = 0; count < 6; count++) await t.test(String(count), async t => {
    const { reads, allow, calls, perform, clues } = await open(t, { config: settings(count, 8), addresses: [urls[0]] });
    allow("VIDEO");
    const result = await perform(clues("VIDEO")[0]);
    assert.deepEqual(result, { state: "OVER_BUDGET", limit: "remote" });
    assert.equal(calls.length, count);
    for (let i = count; i < 6; i += 2) {
      const offer = reads.continuation()!;
      assert.equal(offer.completed.length, i);
      assert.equal(offer.change.used, i);
      const next = await reads.resume(offer);
      assert.equal(next.state, i + 2 < 6 ? "OVER_BUDGET" : "MATCH");
      assert.equal((await reads.resume(offer)).state, "STOP");
    }
    assert.equal(calls.length, 6);
    assert.equal(reads.report().attempts.length, 1);
    assert.equal(reads.continuation(), undefined);
    assert.equal(reads.finish().state, "CHECKED");
  });
});

test("a continuation is a tab object, never permission to revive a withdrawn or expired grant", async t => {
  for (const change of ["withdraw", "session", "settings", "stop", "expire", "shared limit"]) await t.test(change, async t => {
    const { reads, contexts, allow, perform, clues, calls } = await open(t, { config: settings(5, 8) });
    allow("VIDEO");
    assert.equal((await perform(clues("VIDEO")[0])).state, "OVER_BUDGET");
    const offer = reads.continuation()!;
    assert.equal((await reads.resume(structuredClone(offer))).state, "STOP");
    if (change === "settings") reads.changeSettings();
    if (change === "stop") reads.finish("STOP");
    if (change === "session") contexts.get("VIDEO")!.session = "changed";
    if (change === "expire") contexts.get("VIDEO")!.expires = Date.now() - 1;
    if (change === "shared limit") reads.stopWorkers();
    if (change === "withdraw") {
      reads.withdraw("VIDEO");
      allow("VIDEO");
    }
    assert.equal((await reads.resume(offer)).state, "STOP");
    assert.equal(reads.report().used.remote, 5);
    assert.equal(reads.report().limits.remote, 5);
    assert.equal(calls.length, 5);
  });
});

test("two aliases finish out of order, keep separate results, and leave no clue or evidence after withdrawal", async t => {
  const wait = deferred(), entered = deferred();
  const reviews: unknown[] = [];
  const { reads, clues, allow, perform, sent } = await open(t, { addresses: [], aliases: ["demo", "orbit"],
    review: async outcome => { reviews.push(outcome); },
    intercept: async (call, send) => {
      if (call.body?.params?.arguments?.alias === "demo") {
        entered.release();
        await wait.ready;
      }
      return send();
    } });
  allow("VIDEO");
  const [demo, orbit] = clues("VIDEO");
  const first = perform(demo);
  await entered.ready;
  const second = await perform(orbit);
  assert.deepEqual(reviews, []);
  assert.ok("rows" in second && second.rows);
  assert.deepEqual(second.rows.map(row => row.key[3]), ["49"]);
  wait.release();
  const together = await first;
  assert.deepEqual(reviews, [{ status: "MATCH", count: 3 }]);
  assert.ok("rows" in together && together.rows);
  assert.deepEqual(together.rows.map(row => row.key[3]), ["51", "52"]);
  assert.equal(reads.progress().investigated, 3);
  assert.equal(reads.report().evidence, 3);
  assert.deepEqual(sent().map(s => s.body!.params.arguments), [{ alias: "demo" }, { alias: "orbit" }]);
  assert.doesNotMatch(JSON.stringify([reads.view(), reads.report()]), /demo|orbit|account-A|session-|case-A/);
  reads.withdraw("VIDEO");
  assert.equal(reads.report().used.remote, 7);
  assert.equal(reads.report().evidence, 0);
  assert.deepEqual(reads.view().publicRefs, []);
  assert.deepEqual(reads.view().history, []);
});

test("withdraw and re-approve while a request is on the wire, even if cancellation is ignored", async t => {
  const wait = deferred(), entered = deferred();
  let first = true;
  const { reads, allow, clues, perform, sent, desk } = await open(t, {
    intercept: async (call, send) => {
      const response = await send();
      if (first && call.phase === "tools/call") {
        first = false;
        entered.release();
        await wait.ready;
      }
      return response;
    } });
  allow("VIDEO");
  const previous = desk.access("VIDEO")!.grant.grant;
  const old = perform(clues("VIDEO")[0]);
  await entered.ready;
  reads.withdraw("VIDEO");
  assert.equal(sent()[0].init.signal?.aborted, true);
  allow("VIDEO");
  assert.notEqual(desk.access("VIDEO")!.grant.grant, previous);
  assert.equal((await perform(clues("VIDEO")[1])).state, "MATCH");
  wait.release();
  assert.equal((await old).state, "DISCARDED");
  assert.equal(reads.progress().investigated, 1);
  assert.equal(reads.report().evidence, 1);
  assert.equal(reads.report().used.remote, 12);
});

test("R05/D07 replan only confirmed failures, preserve tried and let the next answer choose a different clue", async t => {
  for (const code of ["EMPTY", "DENIED", "LOOKUP_FAILED", "UNSUPPORTED"]) await t.test(code, async t => {
    const { reads, allow, clues, perform, sent } = await open(t, { intercept: async (call, send) => {
      if (call.body?.params?.arguments?.postId !== "51") return send();
      return received(video + "/mcp", { jsonrpc: "2.0", id: call.body!.id,
        result: { structuredContent: { code }, isError: code === "LOOKUP_FAILED" } });
    } });
    allow("SOCIAL");
    allow("VIDEO");
    const [a, b] = clues("VIDEO");
    const first = reads.request(a)!;
    assert.deepEqual(await reads.run(first), { state: "REPLAN", code });
    assert.equal(reads.view().history[0].status, code);
    assert.equal(reads.request(a), undefined);
    if (code !== "LOOKUP_FAILED") assert.equal(reads.retry(first), undefined);
    assert.equal((await perform(b)).state, "MATCH");
    assert.deepEqual(sent().map(s => s.body!.params.arguments.postId), ["51", "52"]);
    assert.equal(reads.progress().unchecked.some(item => item.reason === code), true);
  });
});

test("EMPTY for the final clue ends that clue with no invented follow-up or allowance question", async t => {
  const reviews: unknown[] = [];
  const { reads, allow, clues, perform } = await open(t, { addresses: [video + "/VIDEO/404"], config: settings(6, 8),
    review: async outcome => { reviews.push(outcome); } });
  allow("VIDEO");
  assert.deepEqual(await perform(clues("VIDEO")[0]), { state: "END_CLUE", code: "EMPTY" });
  assert.deepEqual(reviews, [{ status: "EMPTY", count: 0 }]);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.progress().state, "HOLD");
});

test("lost response stays spent and stops other calls until a trusted failure classification, one explicit retry", async t => {
  let lost = true;
  const { reads, allow, sent, clues, perform } = await open(t, { intercept: async (call, send) => {
    const result = await send();
    if (lost && call.phase === "tools/call") {
      lost = false;
      throw new TypeError("lost response");
    }
    return result;
  } });
  allow("VIDEO");
  allow("SOCIAL");
  const [a, b] = clues("VIDEO");
  const handle = reads.request(a)!;
  assert.equal((await reads.run(handle)).state, "HOLD");
  assert.equal(reads.report().used.remote, 6);
  assert.equal(reads.view().clues.length, 0);
  assert.equal((await perform(b)).state, "STOP");
  assert.equal(reads.retry(handle), undefined);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.confirmFailure(handle, "LOOKUP_FAILED").state, "REPLAN");
  const retry = reads.retry(handle)!;
  assert.ok(retry);
  assert.equal(retry.requestId, handle.requestId);
  assert.notEqual(retry.attemptId, handle.attemptId);
  assert.equal(reads.retry(handle), undefined);
  assert.equal((await reads.run(retry)).state, "MATCH");
  assert.equal((await reads.run(retry)).state, "STOP");
  assert.equal(reads.retry(retry), undefined);
  assert.equal(sent().length, 2);
  assert.equal(reads.report().used.remote, 7);
  assert.deepEqual(reads.report().attempts.map(x => x.outcome), ["LOOKUP_FAILED", "MATCH"]);
});

test("wrong peer, invalid initialization, redirect, notification body, changed definition or discovery never reach a tool", async t => {
  for (const change of ["manifest", "cross-origin", "definition", "redirect", "init-id", "init-version", "init-tools",
    "notify-body", "notify-status", "tools-schema", "duplicate", "missing", "denied", "server", "cors"]) {
    await t.test(change, async t => {
      const { reads, allow, clues, sent, perform, calls } = await open(t, { intercept: async (call, send) => {
        const reply = await send();
        const url = reply.url;
        if (call.phase === "manifest" && change === "manifest") return received(url, { networks: [] });
        if (call.phase === "definition") {
          if (change === "cors") throw new TypeError("CORS");
          if (change === "server") return received(url, {}, 503);
          if (change === "denied") return received(url, {}, 403);
          if (change === "redirect") return received(url, {}, 302);
          if (change === "cross-origin") return received(social + "/video.network.json", await reply.json());
          if (change === "definition") {
            const data = await reply.json();
            data.tools[0].tools[0].url = social + "/mcp";
            return received(url, data);
          }
        }
        if (call.phase === "initialize" && change.startsWith("init-")) {
          const data = await reply.json();
          if (change === "init-version") data.result.protocolVersion = "invalid";
          if (change === "init-id") data.id = "different";
          if (change === "init-tools") data.result.capabilities = {};
          return received(url, data);
        }
        if (call.phase === "notifications/initialized") {
          if (change === "notify-body") return received(url, {}, 202);
          if (change === "notify-status") return received(url, undefined, 200);
        }
        if (call.phase === "tools/list") {
          const data = await reply.json();
          const list = data.result.tools;
          if (change === "tools-schema") list[1].inputSchema.required = ["private"];
          if (change === "duplicate") list.push(list[1]);
          if (change === "missing") data.result.tools = list.filter((entry: { name: string }) => entry.name !== "get_post_public");
          return received(url, data);
        }
        return reply;
      } });
      allow("VIDEO");
      const result = await perform(clues("VIDEO")[0]);
      assert.notEqual(result.state, "MATCH");
      assert.equal(sent().length, 0);
      assert.equal(reads.report().attempts.length, 0);
      assert.equal(reads.report().used.remote, calls.length);
      assert.equal(reads.progress().investigated, 0);
      assert.equal(reads.continuation(), undefined);
      if (change === "cors") assert.match(reads.report().warnings[0].message, /definition/);
    });
  }
});

test("malformed or unrelated MCP tool responses never enter R08 evidence or D08", async t => {
  for (const change of ["origin", "wrong-id", "rpc", "error", "content-only", "site", "service", "id",
    "version", "count", "unknown", "alias"]) await t.test(change, async t => {
    const { reads, allow, clues, perform, calls } = await open(t, { aliases: ["demo"], intercept: async (call, send) => {
      const reply = await send();
      if (call.phase !== "tools/call") return reply;
      const data = await reply.json();
      const value = data.result.structuredContent;
      const post = value.posts[0];
      if (change === "wrong-id") data.id = "old";
      if (change === "rpc") data.jsonrpc = "1.0";
      if (change === "error") data.error = { code: -1 };
      if (change === "content-only") delete data.result.structuredContent;
      if (change === "site") value.site = "SOCIAL";
      if (change === "service") post.service = "SOCIAL";
      if (change === "id") post.postId = "52";
      if (change === "version") post.version = 0;
      if (change === "count") value.posts.push({ ...post, postId: "52" });
      if (change === "unknown") data.result.structuredContent = { code: "ERROR" };
      if (change === "alias") post.alias = "orbit";
      return received(change === "origin" ? social + "/mcp" : reply.url, data);
    } });
    allow("VIDEO");
    const before = clues("VIDEO");
    assert.equal((await perform(before[change === "alias" ? 2 : 0])).state, "HOLD");
    assert.equal((await perform(before[1])).state, "STOP");
    assert.equal(calls.length, 6);
    assert.equal(reads.report().evidence, 0);
    assert.equal(reads.progress().investigated, 0);
    assert.equal(reads.report().used.remote, 6);
  });
});

test("429 holds just the affected site, confirmed account exhaustion blocks both without extending", async t => {
  const { reads, allow, clues, perform, calls } = await open(t, { config: settings(9, 12),
    intercept: (call, send) => call.phase === "tools/call" && call.site === "VIDEO"
      ? Promise.resolve(received(video + "/mcp", {}, 429)) : send() });
  allow("VIDEO");
  allow("SOCIAL");
  const [a, b] = clues("VIDEO");
  const [other] = clues("SOCIAL");
  assert.deepEqual(await perform(a), { state: "RATE_LIMIT" });
  assert.equal(reads.report().remaining, 3);
  assert.match(reads.report().warnings[0].message, /limited/);
  assert.equal(reads.continuation(), undefined);
  assert.equal((await perform(b)).state, "STOP");
  assert.equal(calls.length, 6);
  assert.ok(clues("SOCIAL").length);
  reads.stopWorkers();
  assert.equal((await perform(other)).state, "STOP");
  assert.equal(reads.continuation(), undefined);
  assert.equal(calls.length, 6);
});

test("R05 sees redacted alternatives, D07 respects the second choice, finish still checks B01 gaps", async t => {
  const { reads, calls, allow, sent, desk } = await open(t);
  allow("SOCIAL");
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "source" });
  assert.equal((await reads.step(async () => ({ finish: true }))).state, "REPLAN");
  assert.equal(calls.length, 0);
  const result = await reads.step(async data => {
    assert.doesNotMatch(JSON.stringify(data), /case-A|VIDEO\/51|session-|account-A|https:|alias|postId/);
    const { site, clue, clueRef } = data.clues.filter(c => c.site === "VIDEO")[1];
    return { site, clue, clueRef, type: data.types[1] };
  });
  assert.equal(result.state, "MATCH");
  assert.equal(sent()[0].body!.params.arguments.postId, "52");
  assert.equal(reads.progress().skipped[0].reason, "NOT_READY");
  assert.equal(reads.report().used.agent, 3);
  const decisions = reads.report().decisions;
  assert.deepEqual(decisions[0].input.chain, ["Planner"]);
  assert.equal(decisions[0].input.remoteStep, false);
  assert.deepEqual(decisions.at(-1)!.input.chain, ["Planner", video + "/VIDEO"]);
  assert.equal(decisions.at(-1)!.input.projected.remote, 6);
  assert.equal(decisions.at(-1)!.input.remoteStep, true);
  assert.ok(reads.report().requestBytes > 0 && reads.report().responseBytes > 0);
});

test("R06 limits block before contact without echoing estimates or asking for non-extendable changes", async t => {
  for (const key of ["cycle", "depth", "invalid", "restored"]) await t.test(key, async t => {
    const config = settings(8);
    if (key === "cycle") config.chain = ["Planner", video + "/VIDEO", "Other"];
    if (key === "depth") config.limits.depth = 1;
    if (key === "invalid") config.limits.parallel = 0;
    if (key === "restored") config.restored = true;
    const { reads, calls, perform, allow, clues } = await open(t, { config });
    allow("VIDEO");
    const result = await perform(clues("VIDEO")[0]);
    assert.deepEqual(result, key === "cycle" ? { state: "CYCLE" } : key === "invalid" ? { state: "INVALID" } :
      { state: "OVER_BUDGET", limit: key === "depth" ? "depth" : "remote" });
    assert.equal(calls.length, 0);
    assert.equal(reads.continuation(), undefined);
    assert.equal(reads.report().attempts.length, 0);
    assert.equal(reads.report().decisions.at(-1)!.sent, false);
  });
});

test("parallel overflow waits for completion, then rechecks the queued session and active path", async t => {
  const wait = deferred(), entered = deferred();
  const config = localLimits();
  config.limits.parallel = 1;
  const { reads, contexts, perform, clues, allow, calls } = await open(t, { config,
    intercept: async (call, send) => {
      if (call.phase === "tools/call") {
        entered.release();
        await wait.ready;
      }
      return send();
    } });
  allow("SOCIAL");
  allow("VIDEO");
  const [a, b] = clues("VIDEO");
  const first = perform(a);
  await entered.ready;
  const queued = perform(clues("SOCIAL")[0]);
  const next = perform(b);
  assert.equal(calls.length, 6);
  assert.equal(reads.continuation(), undefined);
  contexts.get("SOCIAL")!.account = "different";
  wait.release();
  assert.equal((await first).state, "MATCH");
  assert.equal((await queued).state, "STOP");
  assert.equal((await next).state, "MATCH");
  assert.equal(calls.length, 7);
  assert.ok(calls.every(c => c.site === "VIDEO"));
  assert.ok(reads.report().decisions.every(d => d.input.projected.parallel === 1));
});

test("peer proposal in flight during settings change cannot send or reuse the old approval", async t => {
  const entered = deferred(), wait = deferred();
  const { reads, allow, clues, perform, calls } = await open(t, { propose: async (request, signal) => {
    entered.release();
    await wait.ready;
    return exactTool(request, signal);
  } });
  allow("VIDEO");
  const [a] = clues("VIDEO");
  const active = perform(a);
  await entered.ready;
  reads.changeSettings();
  wait.release();
  assert.equal((await active).state, "STOP");
  assert.equal(calls.length, 5);
  assert.equal(reads.report().attempts.length, 0);
  assert.equal(reads.report().used.remote, 5);
  assert.equal(reads.continuation(), undefined);
  allow("VIDEO");
  assert.equal((await perform(a)).state, "STOP");
  assert.equal(calls.length, 5);
});

test("a newer account result invalidates a pending candidate send and supersedes old evidence", async t => {
  const entered = deferred(), wait = deferred();
  let hold = false;
  const { reads, allow, clues, candidate, perform, sent, desk } = await open(t, { aliases: ["demo"],
    propose: async (request, signal) => {
      if (hold && "postId" in request.target) {
        entered.release();
        await wait.ready;
      }
      return exactTool(request, signal);
    },
    intercept: async (call, send) => {
      const response = await send();
      if (call.body?.params?.arguments?.alias !== "demo") return response;
      const data = await response.json();
      data.result.structuredContent.posts[0].version = 2;
      return received(response.url, data);
    } });
  allow("VIDEO");
  const [a, , alias] = clues("VIDEO");
  const first = await perform(a);
  assert.ok("rows" in first && first.rows);
  const ref = first.rows[0].candidate;
  hold = true;
  const renewing = perform(candidate(ref));
  await entered.ready;
  assert.equal((await perform(alias)).state, "MATCH");
  wait.release();
  assert.equal((await renewing).state, "STOP");
  assert.equal(sent().length, 2);
  assert.equal(desk.candidate(ref)?.version, 2);
  assert.equal(reads.report().evidence, 2);
});

test("agent continuation preserves the already completed setup, calls the model once and resumes exactly once", async t => {
  const config = localLimits();
  config.limits.agent = 1;
  config.maximum.agent = 3;
  const { reads, allow, calls } = await open(t, { config, addresses: [urls[0]] });
  allow("VIDEO");
  const result = await reads.step(async ({ clues }) => {
    const { site, clue, clueRef } = clues[0];
    return { site, clue, clueRef, type: "NCII" };
  });
  assert.equal(result.state, "OVER_BUDGET");
  assert.equal(calls.length, 5);
  const offer = reads.continuation()!;
  assert.equal(offer.change.limit, "agent");
  assert.equal((await reads.resume(offer)).state, "MATCH");
  assert.equal((await reads.resume(offer)).state, "STOP");
  assert.equal(calls.length, 6);
  assert.equal(reads.report().used.agent, 2);
});

test("a late old version cannot replace a newer alias result or block a recheck of the new version", async t => {
  const wait = deferred(), entered = deferred();
  let number = 0;
  const { reads, allow, desk, clues, candidate, perform, sent } = await open(t, { aliases: ["demo"],
    intercept: async (call, send) => {
      const response = await send();
      if (call.phase !== "tools/call") return response;
      const data = await response.json();
      if (++number === 2) { entered.release(); await wait.ready; }
      else if (number > 2) data.result.structuredContent.posts[0].version = 2;
      return received(response.url, data);
    } });
  allow("VIDEO");
  const [a, , alias] = clues("VIDEO");
  const first = await perform(a);
  assert.ok("rows" in first && first.rows);
  const ref = first.rows[0].candidate;
  const stale = perform(candidate(ref));
  await entered.ready;
  assert.equal((await perform(alias)).state, "MATCH");
  wait.release();
  assert.equal((await stale).state, "DISCARDED");
  assert.equal(desk.candidate(ref)?.version, 2);
  assert.equal((await perform(candidate(ref))).state, "MATCH");
  assert.equal(sent().length, 4);
  assert.equal(reads.continuation(), undefined);
});

test("multiple suspended requests resume from their actual stages, no orphaned paid choice", async t => {
  const { reads, allow, clues, perform, calls } = await open(t, { config: settings(4, 8) });
  allow("VIDEO");
  const before = await Promise.all(clues("VIDEO").map(perform));
  assert.ok(before.every(r => r.state === "OVER_BUDGET"));
  assert.equal(calls.length, 4);
  const offer = reads.continuation()!;
  assert.equal(offer.remainingWork, 2);
  assert.equal((await reads.resume(offer)).state, "MATCH");
  const second = reads.continuation()!;
  assert.equal(second.remainingWork, 1);
  assert.equal((await reads.resume(second)).state, "MATCH");
  assert.equal(calls.length, 7);
  assert.equal(reads.continuation(), undefined);
});

test("a 429 stays effective through withdrawal, model replacement and renewed site consent", async t => {
  const { reads, allow, clues, perform, calls } = await open(t, { config: settings(6, 8),
    intercept: (call, send) => call.phase === "tools/call" ? Promise.resolve(received(video + "/mcp", {}, 429)) : send() });
  allow("VIDEO");
  assert.equal((await perform(clues("VIDEO")[0])).state, "RATE_LIMIT");
  reads.changeSettings();
  allow("VIDEO");
  assert.equal(clues("VIDEO").length, 0);
  assert.equal(reads.continuation(), undefined);
  assert.equal(calls.length, 6);
});

test("a candidate follow-up can settle the same pending URL but never a different URL", async t => {
  const { reads, allow, clues, perform, candidate } = await open(t, { aliases: ["demo"] });
  allow("VIDEO");
  const [a, b, alias] = clues("VIDEO");
  const fromAccount = await perform(alias);
  assert.ok("rows" in fromAccount && fromAccount.rows);
  const target = fromAccount.rows.find(row => row.key[3] === "51")!;
  assert.equal((await perform(candidate(target.candidate))).state, "MATCH");
  assert.equal((await perform(a)).state, "STOP");
  assert.deepEqual(clues("VIDEO"), [b]);
  assert.deepEqual(reads.progress().unchecked, [{ site: "VIDEO", reason: "PENDING" }]);
  assert.equal((await perform(b)).state, "MATCH");
  assert.equal(reads.progress().state, "CHECKED");
});

test("tab-confirmed version change permits one linked recheck even after the old D08 row was removed", async t => {
  let newer = false;
  const { reads, desk, allow, clues } = await open(t, {
    intercept: async (call, send) => {
      const response = await send();
      if (!newer || call.phase !== "tools/call") return response;
      const data = await response.json();
      data.result.structuredContent.posts[0].version = 3;
      return received(response.url, data);
    } });
  allow("VIDEO");
  const handle = reads.request(clues("VIDEO")[0])!;
  const first = await reads.run(handle);
  assert.ok("rows" in first && first.rows);
  assert.equal(reads.recheck(handle), undefined);
  desk.unavailable(first.rows[0].candidate, 2);
  assert.equal(reads.report().evidence, 0);
  newer = true;
  const follow = reads.recheck(handle)!;
  assert.equal(follow.requestId, handle.requestId);
  assert.equal(reads.recheck(handle), undefined);
  const reply = await reads.run(follow);
  assert.ok("rows" in reply && reply.rows);
  assert.equal(reply.rows[0].version, 3);
  assert.equal(reads.report().used.remote, 7);
  assert.equal(reads.recheck(follow), undefined);
});

test("no grant or send for a different tab, changed origin, missing session or mixed approval", async t => {
  const { reads, contexts, allow, calls, clues, perform, desk } = await open(t);
  allow("VIDEO");
  const [a] = clues("VIDEO");
  const context = contexts.get("SOCIAL")!;
  context.tab = "other";
  assert.equal(allow("SOCIAL"), false);
  context.tab = "tab-A";
  assert.equal(reads.approve("SOCIAL", social, { lookup: true, scope: "LIST", explore: false }), false);
  assert.equal(allow("SOCIAL"), true);
  const original = desk.access("SOCIAL")!.grant.grant;
  assert.equal(reads.approve("SOCIAL", social + ":443", consent), false);
  assert.equal(desk.access("SOCIAL"), undefined);
  assert.ok(allow("SOCIAL"));
  assert.notEqual(desk.access("SOCIAL")!.grant.grant, original);
  contexts.delete("VIDEO");
  assert.equal((await perform(a)).state, "STOP");
  assert.equal(allow("VIDEO"), false);
  assert.equal(calls.length, 0);
  assert.equal(reads.report().used.remote, 0);
});

test("queued connections cannot race a setup failure or turn a thrown string into a trusted failure", async t => {
  for (const mode of ["rate", "lost", "unavailable"]) await t.test(mode, async t => {
    const config = localLimits();
    config.limits.parallel = 1;
    const { reads, clues, allow, calls, perform } = await open(t, { config,
      intercept: async (call, send) => {
        if (call.phase === "manifest") {
          if (mode === "lost") throw "LOOKUP_FAILED";
          return received(video + "/agent-manifest.json", {}, mode === "rate" ? 429 : 503);
        }
        return send();
      } });
    allow("VIDEO");
    const results = await Promise.all(clues("VIDEO").map(perform));
    assert.equal(results[0].state, mode === "rate" ? "RATE_LIMIT" : "HOLD");
    assert.equal(calls.length, 1);
    assert.equal(reads.report().used.remote, 1);
    assert.equal(reads.continuation(), undefined);
  });
});

test("a discovered missing tool ends the clue even if discovery consumed the last allowance", async t => {
  const { reads, allow, perform, clues } = await open(t, { config: settings(5, 8), addresses: [urls[0]],
    intercept: async (call, send) => {
      const response = await send();
      if (call.phase !== "tools/list") return response;
      const data = await response.json();
      data.result.tools = data.result.tools.filter((entry: { name: string }) => entry.name !== "get_post_public");
      return received(response.url, data);
    } });
  allow("VIDEO");
  assert.deepEqual(await perform(clues("VIDEO")[0]), { state: "END_CLUE", code: "UNSUPPORTED" });
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.report().attempts.length, 0);
});

test("a hold blocks new sends, while another already transmitted, valid reply still reaches D08", async t => {
  for (const mode of ["unknown", "rate", "shared"]) await t.test(mode, async t => {
    const entered = deferred(), wait = deferred();
    const { reads, clues, allow, perform, sent } = await open(t, { intercept: async (call, send) => {
      const target = call.body?.params?.arguments?.postId;
      if (target === "52") { entered.release(); await wait.ready; }
      if (target === "51") return received(video + "/mcp", {}, mode === "rate" ? 429 : 503);
      return send();
    } });
    allow("VIDEO");
    const [a, b] = clues("VIDEO");
    const other = perform(b);
    await entered.ready;
    if (mode === "shared") reads.stopWorkers();
    else assert.equal((await perform(a)).state, mode === "rate" ? "RATE_LIMIT" : "HOLD");
    wait.release();
    assert.equal((await other).state, "MATCH");
    assert.equal(reads.progress().investigated, 1);
    assert.equal(reads.report().evidence, 1);
    assert.equal(sent().length, mode === "shared" ? 1 : 2);
    assert.equal(reads.continuation(), undefined);
  });
});

test("Continue returns a planner pause when the retried selection fails before dispatch", async t => {
  const config = localLimits();
  config.limits.seconds = 1;
  config.maximum.seconds = 31;
  let selections = 0;
  const { reads, allow, sent, perform, clues } = await open(t, { config, addresses: [urls[0]],
    propose: async () => {
      if (++selections === 1) return new Promise(() => {});
      throw new Error("Provider unavailable");
    } });
  allow("VIDEO");
  assert.equal((await perform(clues("VIDEO")[0])).state, "OVER_BUDGET");
  const item = reads.continuation()!;
  assert.deepEqual(await reads.resume(item), { state: "HOLD", plannerFailed: true });
  assert.equal((await reads.resume(item)).state, "STOP");
  assert.equal(selections, 2);
  assert.equal(sent().length, 0);
  assert.equal(reads.progress().state, "REPLAN");
});

test("an executor deadline before tools/call pauses the unfinished step instead of classifying an unknown tool error", async t => {
  for (const phase of ["definition", "selection"]) await t.test(phase, async t => {
    const config = localLimits();
    config.limits.seconds = 1;
    config.maximum.seconds = 31;
    let slow = true;
    const { reads, allow, calls, sent, perform, clues } = await open(t, { config, addresses: [urls[0]],
      propose: async (request, signal) => {
        if (slow && phase === "selection") return new Promise(() => {});
        return exactTool(request, signal);
      },
      intercept: async (call, send) => {
        if (slow && phase === call.phase) return new Promise<Response>(() => {});
        return send();
      } });
    allow("VIDEO");
    const reply = await perform(clues("VIDEO")[0]);
    assert.equal(sent().length, 0);
    assert.deepEqual(reply, { state: "OVER_BUDGET", limit: "seconds" });
    const item = reads.continuation()!;
    assert.equal(item.change.limit, "seconds");
    assert.equal(item.change.amount, 30);
    assert.equal(item.completed.length, phase === "selection" ? 5 : 1);
    slow = false;
    assert.equal((await reads.resume(item)).state, "MATCH");
    assert.equal((await reads.resume(item)).state, "STOP");
    assert.equal(sent().length, 1);
    assert.equal(calls.filter(x => x.phase === "manifest").length, 1);
    assert.equal(reads.report().used.remote, phase === "selection" ? 6 : 7);
    assert.equal(reads.report().limits.seconds, 31);
  });
});

test("D07 tried follows just the chosen alias across separately approved sites", async t => {
  const { reads, allow, clues, perform, sent } = await open(t, { addresses: [], aliases: ["demo"],
    socialAliases: ["demo", "orbit"], intercept: async (call, send) => {
      if (call.site !== "VIDEO" || call.phase !== "tools/call") return send();
      return received(video + "/mcp", { jsonrpc: "2.0", id: call.body!.id,
        result: { isError: false, structuredContent: { code: "EMPTY" } } });
    } });
  allow("VIDEO");
  allow("SOCIAL");
  assert.deepEqual(await perform(clues("VIDEO")[0]), { state: "REPLAN", code: "EMPTY" });
  const alternatives = reads.view().clues;
  assert.deepEqual(alternatives.map(item => item.tried), [["VIDEO"], []]);
  assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  assert.deepEqual(sent().map(call => call.site), ["VIDEO", "SOCIAL"]);
});

test("a timeout after sending the actual tool cannot trigger an automatic repeat", async t => {
  const config = localLimits();
  config.limits.seconds = 1;
  const { reads, allow, sent, perform, clues } = await open(t, { config,
    intercept: (call, send) => call.phase === "tools/call" ? new Promise<Response>(() => {}) : send() });
  allow("VIDEO");
  const [a, b] = clues("VIDEO");
  assert.equal((await perform(a)).state, "HOLD");
  assert.equal(reads.continuation(), undefined);
  assert.equal((await perform(a)).state, "STOP");
  assert.equal((await perform(b)).state, "STOP");
  assert.equal(sent().length, 1);
  assert.equal(reads.report().used.remote, 6);
});

test("an unrelated site error never discards an already paid response from the other site", async t => {
  const entered = deferred(), wait = deferred();
  const { reads, allow, clues, perform } = await open(t, { intercept: async (call, send) => {
    if (call.phase === "tools/call") {
      if (call.site === "VIDEO") { entered.release(); await wait.ready; }
      else return received(social + "/mcp", {}, 503);
    }
    return send();
  } });
  allow("VIDEO");
  allow("SOCIAL");
  const live = perform(clues("VIDEO")[0]);
  await entered.ready;
  assert.equal((await perform(clues("SOCIAL")[0])).state, "HOLD");
  wait.release();
  assert.equal((await live).state, "MATCH");
  assert.equal(reads.progress().investigated, 1);
  assert.equal(reads.report().used.remote, 12);
});

test("D17 cannot request more calls for a lookup that another fixed limit prevents", async t => {
  for (const mode of ["no agent", "one agent", "no increment", "not enough setup"]) await t.test(mode, async t => {
    const config = settings(0, mode === "not enough setup" ? 5 : 6);
    if (mode === "no agent") config.limits.agent = config.maximum.agent = 0;
    if (mode === "one agent") config.limits.agent = config.maximum.agent = 1;
    if (mode === "no increment") {
      config.limits.agent = 0;
      config.add.agent = 0;
    }
    const { reads, allow, calls, clues } = await open(t, { config, addresses: [urls[0]] });
    allow("VIDEO");
    assert.equal(reads.continuation(), undefined);
    assert.equal(reads.progress().state, "HOLD");
    assert.equal((await reads.step(async () => assert.fail("unreachable plan"))).state, "HOLD");
    assert.equal(calls.length, 0);
    if (mode === "one agent") {
      // The tab already has a valid planner answer. Only the peer selection is still needed.
      const handle = reads.request(clues("VIDEO")[0]);
      assert.ok(handle);
      for (let i = 0; i < 3; i++) {
        const offer = reads.continuation()!;
        assert.equal(offer.change.limit, "remote");
        assert.equal((await reads.resume(offer)).state, i === 2 ? "MATCH" : "OVER_BUDGET");
      }
      assert.equal(reads.report().used.agent, 1);
      assert.equal(calls.length, 6);
    }
  });
});

test("D17 skips a cold peer that cannot finish and resumes the prepared peer exactly once", async t => {
  const { reads, allow, perform, clues, sent } = await open(t, { config: settings(6, 7) });
  allow("SOCIAL");
  allow("VIDEO");
  const [a, b] = clues("VIDEO");
  assert.equal((await perform(a)).state, "MATCH");
  const cold = reads.request(clues("SOCIAL")[0]);
  const warm = reads.request(b);
  assert.ok(cold && warm);
  const offer = reads.continuation()!;
  assert.equal(offer.site, "VIDEO");
  assert.equal(offer.remainingWork, 1);
  assert.equal((await reads.resume(offer)).state, "MATCH");
  assert.deepEqual(sent().map(call => call.site), ["VIDEO", "VIDEO"]);
  assert.equal(reads.report().used.remote, 7);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.progress().state, "HOLD");
});

test("discovery rules out all other requests needing the same absent tool", async t => {
  const { reads, allow, perform, clues, calls } = await open(t, { config: settings(5, 8),
    intercept: async (call, send) => {
      const response = await send();
      if (call.phase !== "tools/list") return response;
      const data = await response.json();
      data.result.tools = data.result.tools.filter((entry: { name: string }) => entry.name !== "get_post_public");
      return received(response.url, data);
    } });
  allow("VIDEO");
  const [a, b] = clues("VIDEO");
  assert.deepEqual(await perform(a), { state: "END_CLUE", code: "UNSUPPORTED" });
  assert.equal(reads.request(b), undefined);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(calls.length, 5);
});

test("R05 cannot restore a route excluded from this decision by editing its view", async t => {
  const { reads, allow, clues, perform, calls } = await open(t, { config: settings(7) });
  allow("SOCIAL");
  allow("VIDEO");
  const [unprepared] = clues("SOCIAL");
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  const attempt = await reads.step(async context => {
    assert.deepEqual(context.clues.map(c => c.site), ["VIDEO"]);
    context.clues.push({ ...unprepared, tried: [] });
    return unprepared;
  });
  assert.equal(attempt.state, "STOP");
  assert.equal(calls.length, 6);
  assert.equal(reads.report().remaining, 1);
  assert.equal((await reads.step(async () => clues("VIDEO")[0])).state, "MATCH");
  assert.equal(calls.length, 7);
  assert.ok(calls.every(call => call.site === "VIDEO"));
});

test("R05 cannot rebind a pending decision to a candidate replaced while it was thinking", async t => {
  const { reads, allow, clues, perform, sent, candidate, desk } = await open(t, { aliases: ["demo"],
    intercept: async (call, send) => {
      const response = await send();
      if (call.body?.params?.arguments?.alias !== "demo") return response;
      const data = await response.json();
      data.result.structuredContent.posts[0].version = 2;
      return received(response.url, data);
    } });
  allow("VIDEO");
  const [a, , alias] = clues("VIDEO");
  const first = await perform(a);
  assert.ok("rows" in first && first.rows);
  const ref = first.rows[0].candidate;
  const entered = deferred(), wait = deferred();
  const planning = reads.step(async context => {
    assert.ok(context.publicRefs.includes(ref));
    entered.release();
    await wait.ready;
    return candidate(ref);
  });
  await entered.ready;
  assert.equal((await perform(alias)).state, "MATCH");
  assert.equal(desk.candidate(ref)?.version, 2);
  wait.release();
  assert.equal((await planning).state, "STOP");
  assert.equal(sent().length, 2);
});

test("the planner deadline stays spent when the clock rounds to the exact second", async t => {
  for (const offset of [999, 1000, 1001]) await t.test(String(offset), async t => {
    const config = settings(6);
    config.limits.seconds = 1;
    config.maximum.seconds = 31;
    const { reads, allow, calls, clues } = await open(t, { config, addresses: [urls[0]] });
    allow("VIDEO");
    let clock = 1000;
    const time = t.mock.method(performance, "now", () => clock);
    const deadline = new AbortController();
    const timer = t.mock.method(AbortSignal, "timeout", () => deadline.signal);
    let plans = 0;
    const timeout = await reads.step(async () => {
      plans++;
      clock += offset;
      deadline.abort(new DOMException("Timeout", "TimeoutError"));
      return new Promise(() => {});
    });
    timer.mock.restore();
    assert.deepEqual(timeout, { state: "OVER_BUDGET", limit: "seconds" });
    assert.equal(reads.progress().state, "CONTINUE");
    const offer = reads.continuation()!;
    assert.equal(offer.change.limit, "seconds");
    assert.equal(offer.change.used, Math.ceil(offset / 1000));
    clock += 60_000;
    assert.equal((await reads.step(async () => ++plans)).state, "CONTINUE");
    assert.equal(plans, 1);
    assert.equal(calls.length, 0);
    assert.equal(reads.report().runningMs, offset);
    assert.equal((await reads.resume(offer)).state, "REPLAN");
    assert.equal((await reads.resume(offer)).state, "STOP");
    assert.equal((await reads.step(async () => clues("VIDEO")[0])).state, "MATCH");
    assert.equal(calls.length, 6);
    assert.equal(reads.report().used.agent, 3);
    time.mock.restore();
  });
});

test("an unextendable zero execution time cannot be revived by granting more remote calls", async t => {
  const config = settings(0, 6);
  config.limits.seconds = config.maximum.seconds = 0;
  const { reads, allow, calls } = await open(t, { config, addresses: [urls[0]] });
  allow("VIDEO");
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.progress().state, "HOLD");
  assert.match(reads.report().warnings[0].message, /time limit/);
  assert.equal(calls.length, 0);
});

test("a finish proposal preserves the first result, marks other URLs unchecked and never replans on its own", async t => {
  const { reads, allow, clues, sent, desk } = await open(t);
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  const [a, b] = clues("VIDEO");
  assert.equal((await reads.step(async () => a)).state, "MATCH");
  const result = await reads.step(async () => ({ finish: true }));
  assert.equal(result.state, "HOLD");
  assert.ok("investigated" in result && result.investigated === 1);
  assert.ok("unchecked" in result && result.unchecked.length === 1);
  assert.equal(result.skipped[0].reason, "NOT_READY");
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.continuation(), undefined);
  assert.equal((await reads.step(async () => assert.fail("automatic replan"))).state, "HOLD");
  assert.equal(reads.request(b), undefined);
  assert.equal(reads.report().used.agent, 3);
  assert.equal(sent().length, 1);
  reads.withdraw("VIDEO");
  assert.equal(reads.progress().investigated, 0);
  assert.equal(reads.report().evidence, 0);
});

test("a lost site session between request and reply permits an independent remaining site", async t => {
  const entered = deferred(), wait = deferred();
  const { reads, allow, clues, contexts, sent } = await open(t, { intercept: async (call, send) => {
    const response = await send();
    if (call.phase === "tools/call" && call.site === "VIDEO") { entered.release(); await wait.ready; }
    return response;
  } });
  allow("VIDEO");
  allow("SOCIAL");
  const first = reads.step(async () => clues("VIDEO")[0]);
  await entered.ready;
  contexts.delete("VIDEO");
  wait.release();
  assert.equal((await first).state, "REPLAN");
  assert.equal(reads.progress().investigated, 0);
  assert.equal((await reads.step(async () => clues("SOCIAL")[0])).state, "MATCH");
  assert.deepEqual(sent().map(r => r.site), ["VIDEO", "SOCIAL"]);
});

test("planner errors give the screen a safe reason with no site contact", async t => {
  const { reads, allow, calls } = await open(t);
  allow("VIDEO");
  const reply = await reads.step(async () => { throw new Error("private content"); });
  assert.equal(reply.state, "HOLD");
  assert.ok("plannerFailed" in reply && reply.plannerFailed);
  assert.doesNotMatch(JSON.stringify(reply), /private content/);
  assert.equal(calls.length, 0);
});

function copyFixture(t: TestContext, record?: (ref:string)=>void) {
  const compared = new Set<string>();
  const expiresAt = Date.now() + 60_000;
  const module: DeviceModule = {
    current: scope => ({
      scope, revision: 1, expiresAt, evaluation: { ready: true, modelVersion: "m1", module: "HASH" },
      reference: { allowed: true, consented: true, released: true, module: "HASH", ready: true, modelVersion: "m1",
        installed: "m1", source: "COPY", ref: "H1", purpose: "HASH" },
    }),
    async compare(row) {
      record?.(row.candidate);
      compared.add(row.candidate);
      return { verdict: "NO_MATCH", performed: ["pdq", "sscd"] };
    },
    destroy() {},
  };
  t.mock.method(Device.prototype, "installed", () => module);
  return compared;
}

test("finishing checks every eligible version locally even with no agent calls left", async t => {
  const config = settings(16);
  config.limits.agent = config.maximum.agent = 3;
  const { reads, desk, allow, clues, sent } = await open(t, { aliases: ["demo"], config });
  const compared = copyFixture(t);
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  const alias = clues("VIDEO").find(item => item.clue === "ACCOUNT");
  assert.equal((await reads.step(async () => alias)).state, "MATCH");
  const pending = reads.progress().skipped;
  assert.ok(pending.length >= 2);
  const result = await reads.step(async () => ({ finish: true }));
  assert.equal(result.state, "HOLD");
  assert.ok("performed" in result && result.performed.length === pending.length);
  assert.deepEqual(compared, new Set(pending.map(item => item.candidateRef)));
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.report().used.agent, 3);
  assert.equal(sent().length, 1);
});

test("a pending local check cannot hide the offer for an already selected remote lookup", async t => {
  const { reads, desk, allow, clues, calls } = await open(t, { config: settings(6, 7) });
  const compared = copyFixture(t);
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  const [a, b] = clues("VIDEO");
  assert.equal((await reads.step(async () => a)).state, "MATCH");
  assert.equal(reads.progress().skipped[0].reason, "PENDING");
  // The executor already has an authorized answer when the final call is spent.
  assert.equal((await reads.run(reads.request(b))).state, "OVER_BUDGET");
  assert.equal(calls.length, 6);
  assert.equal(reads.progress().state, "CONTINUE");
  const offer = reads.continuation()!;
  assert.equal(offer.change.limit, "remote");
  assert.equal((await reads.step(async () => assert.fail("No new plan"))).state, "CONTINUE");
  assert.equal((await reads.resume(offer)).state, "MATCH");
  assert.equal((await reads.step(async () => ({ finish: true }))).state, "CHECKED");
  assert.equal(compared.size, 2);
  assert.equal(calls.length, 7);
});

test("an already completed check cannot drive another automatic planning loop", async t => {
  const { reads, desk, allow, clues } = await open(t);
  const compared = copyFixture(t);
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  assert.equal((await reads.step(async () => clues("VIDEO")[0])).state, "MATCH");
  const { candidateRef, kind } = reads.progress().skipped[0];
  const check = async () => ({ candidateRef, kind });
  assert.equal((await reads.step(check)).state, "CHECKED_LOCAL");
  assert.equal((await reads.step(check)).state, "STOP");
  assert.equal(compared.size, 1);
  assert.equal(reads.report().used.remote, 6);
});

test("at zero remote balance R05 can only select the pending local check or propose finishing", async t => {
  const { reads, desk, allow, clues, calls } = await open(t, { config: settings(6, 8) });
  const compared = copyFixture(t);
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  const [first, other] = clues("VIDEO");
  assert.equal((await reads.step(async () => first)).state, "MATCH");
  assert.equal((await reads.step(async () => other)).state, "STOP");
  const local = await reads.step(async context => {
    assert.equal(context.remaining, 0);
    assert.deepEqual(context.clues, []);
    assert.deepEqual(context.candidates, []);
    const { kind, candidateRef } = context.checks[0];
    return { kind, candidateRef };
  });
  assert.equal(local.state, "CHECKED_LOCAL");
  assert.equal(compared.size, 1);
  assert.equal(calls.length, 6);
  assert.equal(reads.continuation()!.change.limit, "remote");
});

test("replacing a candidate cannot erase a live 429 or an unconfirmed transport failure", async t => {
  for (const code of [429, 503]) for (const early of [true, false]) await t.test(code + "/" + early, async t => {
    const entered = deferred(), wait = deferred();
    const aliasSent = deferred(), releaseAlias = deferred();
    const { reads, desk, clues, allow, perform, candidate, sent } = await open(t, { aliases: ["demo"],
      intercept: async (call, send) => {
        const response = await send();
        const args = call.body?.params?.arguments;
        if (args?.alias === "demo") {
          aliasSent.release();
          if (early) await releaseAlias.ready;
          const body = await response.json();
          body.result.structuredContent.posts[0].version = 2;
          return received(response.url, body);
        }
        if (args?.postId === "51" && sent().length === 2) {
          entered.release();
          await wait.ready;
          return received(response.url, {}, code);
        }
        return response;
      } });
    allow("VIDEO");
    const [a, b, alias] = clues("VIDEO");
    const first = await perform(a);
    assert.ok("rows" in first && first.rows);
    const ref = first.rows[0].candidate;
    const handle = reads.request(candidate(ref))!;
    const checking = reads.run(handle);
    await entered.ready;
    const replacing = perform(alias);
    await aliasSent.ready;
    if (!early) assert.equal((await replacing).state, "MATCH");
    wait.release();
    const checked = await checking;
    releaseAlias.release();
    assert.equal(checked.state, code === 429 ? "RATE_LIMIT" : "HOLD");
    assert.equal((await replacing).state, "MATCH");
    assert.equal(desk.candidate(ref)?.version, 2);
    assert.equal((await perform(b)).state, "STOP");
    assert.equal((await perform(candidate(ref))).state, "STOP");
    assert.equal(sent().length, 3);
    assert.equal(reads.report().used.remote, 8);
    assert.equal(reads.continuation(), undefined);
    if (code === 429) {
      assert.match(reads.report().warnings[0].message, /limited/);
      assert.equal(reads.confirmFailure(handle, "LOOKUP_FAILED").state, "STOP");
    } else {
      assert.equal(reads.confirmFailure(handle, "LOOKUP_FAILED").state, "REPLAN");
      assert.equal(reads.retry(handle), undefined);
      assert.equal((await perform(b)).state, "MATCH");
    }
  });
});

const explore = { lookup: true, scope: "LIST", explore: true } as const;

test("LIST requires explicit additional scope. A planner cannot create a page, an argument or a cursor", async t => {
  const { reads, allow, calls, clues, perform, sent } = await open(t, {
    propose: async request => {
      assert.deepEqual(request.tools, ["lookup_profile", "get_post_public"]);
      return { action: "list_public_posts", args: { cursor: null, limit: 10 } };
    },
  });
  assert.ok(allow("VIDEO"));
  assert.equal((await reads.list("VIDEO")).state, "STOP");
  assert.equal((await reads.list("SOCIAL")).state, "STOP");
  assert.equal(reads.request({ site: "VIDEO", type: "NCII", clue: "LIST", cursor: null }), undefined);
  assert.equal(calls.length, 0);
  assert.equal((await perform(clues("VIDEO")[0])).state, "STOP");
  assert.equal(sent().length, 0);
  assert.ok(reads.approve("SOCIAL", social, explore));
  for (const limit of [0, -1, 11, 1.5, "2", NaN, null]) {
    assert.equal((await reads.list("SOCIAL", limit as number)).state, "STOP");
  }
  assert.equal(calls.length, 5);
});

for (const first of ["SOCIAL","VIDEO"] as const) test("face discovery starts each allowed list before advancing a cursor: " + first, async t => {
  const second = first === "VIDEO" ? "SOCIAL" : "VIDEO";
  const expiresAt = Date.now() + 60000;
  let ready = false;
  const module: DeviceModule = {
    prepareFaces: async () => ready = true,
    current: scope => !ready ? undefined : ({ scope, revision: 1, expiresAt, evaluation: {ready:true, modelVersion:"v", module:"FACE"},
      reference: {allowed:true, consented:true, released:true, module:"FACE", ready:true, modelVersion:"v",
        installed:"v", source:"SELF", ref:"T1", purpose:"FACE_PAST", faces:1, case_id:"0123456789abcdef",
        from_records:2, expires_in:60} }),
    compare: async () => assert.fail("lists have no photo permission"), destroy() { ready = false; },
  };
  t.mock.method(Device.prototype, "installed", () => module);
  const { reads, desk, sent, calls } = await open(t, { addresses: [], discovery: true });
  assert.ok(reads.approve(first, siteOrigin(first), explore));
  assert.ok(reads.approve(second, siteOrigin(second), explore));
  const pending = reads.nextList();
  assert.equal((await reads.list(first, 2)).state, "STOP");
  assert.equal(sent().length, 0);
  assert.deepEqual({pending, calls:calls.map(call => call.phase)}, {pending:undefined, calls:[]});
  desk.request("FACE_PAST", {consented:true, source:"SELF", direct:true, material:"self"});
  assert.ok(await desk.prepareFaces([new Uint8Array([1]), new Uint8Array([2])]));
  assert.equal(reads.nextList(), first);
  assert.equal((await reads.list(first, 2)).state, "MATCH");
  assert.equal(reads.nextList(), second);
  reads.withdraw(second);
  assert.equal(reads.nextList(), first);
  assert.equal((await reads.step()).state, "MATCH");
  assert.deepEqual(sent().map(call => call.site), [first,first]);
  assert.ok(sent()[1].body!.params.arguments.cursor);
});

test("two public catalogs yield only current opaque references, including both 17s and later pages", async t => {
  const { reads, desk, sent } = await open(t, { addresses: [] });
  for (const site of ["VIDEO", "SOCIAL"] as const) {
    assert.ok(reads.approve(site, siteOrigin(site), explore));
    const replies = await Promise.all([reads.list(site, 2), reads.list(site, 2)]);
    assert.deepEqual(replies.map(x => x.state), ["MATCH", "STOP"]);
    while (desk.pageState(site) === "PENDING") assert.equal((await reads.list(site)).state, "MATCH");
    assert.equal(desk.pageState(site), "DONE");
    assert.equal((await reads.list(site)).state, "STOP");
  }
  assert.equal(sent().length, 7);
  const items = reads.view().publicRefs.map(ref => desk.candidate(ref)!);
  assert.equal(items.length, 13);
  assert.equal(items.filter(row => row.key[3] === "17").length, 2);
  assert.equal(reads.report().used.remote, 17);
  assert.equal(reads.report().used.agent, 0);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.progress().investigated, 0);
  assert.equal(reads.progress().unchecked.filter(item => item.reason === "LIST_ONLY").length, 13);
  const book=draftBook(desk,{preview:async()=>undefined,refresh:async()=>false});
  assert.equal(book.review().coverage.length,13);
  assert.ok(book.review().coverage.every(item=>item.state==="UNVERIFIED"));
  assert.equal(book.review().list.length,0);
  assert.doesNotMatch(JSON.stringify(reads.view()), /cursor|PHOTO|PROFILE|ticket/);
  for (const { body } of sent()) {
    assert.equal(body!.params.name, "list_public_posts");
    assert.deepEqual(Object.keys(body!.params.arguments).sort(), ["cursor", "limit"]);
  }
  reads.withdraw("SOCIAL");
  assert.equal(reads.view().publicRefs.length, 6);
  assert.equal(book.review().coverage.length,6);
});

test("impersonation follows listed references through the verified peer before counting posts", async t => {
  const { reads, sent } = await open(t, { addresses: [], impersonation: true, config: settings(12, 25) });
  for (const site of ["SOCIAL", "VIDEO"] as const) reads.approve(site, siteOrigin(site), explore);
  const choose = async (data:ReturnType<typeof reads.view>) => data.details?.at(-1) ?? assert.fail("no model-selected pages");
  await reads.step(choose);
  assert.equal(reads.progress().investigated, 0);
  assert.equal(reads.progress().state, "REPLAN");
  for (let i = 0; i < 32; i++) {
    const report = reads.progress();
    if (report.state === "CONTINUE") await reads.resume(reads.continuation()!);
    else if (report.state === "REPLAN") await reads.step(choose);
    else break;
  }
  assert.equal(sent().filter(c => c.body!.params.name === "get_post_public").length, 13);
  assert.equal(reads.progress().investigated, 13);
  assert.equal(reads.progress().state, "CHECKED");
  assert.equal(reads.report().used.remote, 25);
});

test("an expired page holds only its list and the other site's approved work continues", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { reads, desk, contexts, sent } = await open(t, { addresses: [] });
  for (const site of ["VIDEO", "SOCIAL"] as const) {
    contexts.get(site)!.expires = now + 180_000;
    assert.ok(reads.approve(site, siteOrigin(site), explore));
  }
  const choose = async () => assert.fail("the model must not choose pages");
  assert.equal((await reads.list("VIDEO", 2)).state, "MATCH");
  now += 60_000;
  assert.equal((await reads.step(choose)).state, "REPLAN");
  assert.equal(desk.pageState("VIDEO"), "HOLD");
  assert.equal((await reads.list("VIDEO")).state, "STOP");
  assert.equal((await reads.step(choose)).state, "MATCH");
  assert.equal(desk.pageState("SOCIAL"), "DONE");
  assert.deepEqual(sent().map(call => call.site), ["VIDEO", "VIDEO", "SOCIAL"]);
  assert.equal(reads.report().used.remote, 13);
  assert.equal(reads.progress().state, "HOLD");
  assert.ok(reads.progress().unchecked.some(item => item.site === "VIDEO"));
});

test("an unverified page error still holds all calls", async t => {
  for (const change of ["id", "code", "message", "extra", "status"]) await t.test(change, async t => {
    const { reads, sent } = await open(t, { addresses: [], intercept: async (c, send) => {
      const r = await send();
      if (!c.body?.params?.arguments?.cursor) return r;
      const error = { code: change === "code" ? -32603 : -32602,
        message: change === "message" ? "Other failure" : "Invalid or expired page" };
      const id = change === "id" ? "wrong" : c.body.id;
      return received(r.url, { jsonrpc: "2.0", id, error, ...(change === "extra" ? { result: {} } : {}) },
        change === "status" ? 503 : 200);
    } });
    reads.approve("VIDEO", video, explore);
    reads.approve("SOCIAL", social, explore);
    await reads.list("VIDEO", 2);
    assert.equal((await reads.list("VIDEO")).state, "HOLD");
    assert.equal((await reads.list("SOCIAL")).state, "STOP");
    assert.equal(sent().length, 2);
  });
});

test("the executor resumes pages after setup with no model call and charges once per page", async t => {
  const { reads, calls, sent } = await open(t, { config: settings(5, 9), addresses: [] });
  reads.approve("VIDEO", video, explore);
  const choose = async () => assert.fail("a page is not a model proposal");
  assert.equal((await reads.step(choose)).state, "OVER_BUDGET");
  assert.equal(calls.length, 5);
  const offer = reads.continuation()!;
  assert.equal(offer.next, "list");
  await reads.resume(offer);
  assert.equal((await reads.resume(offer)).state, "STOP");
  assert.equal((await reads.step(choose)).state, "MATCH");
  assert.equal(sent().length, 1);
  assert.deepEqual(sent()[0].body!.params.arguments, { cursor: null, limit: 10 });
  assert.equal(reads.progress().investigated, 0);
  assert.equal(reads.progress().unchecked.filter(item => item.reason === "LIST_ONLY").length, 6);
  assert.equal(reads.report().used.remote, 6);
  assert.equal(reads.continuation(), undefined);
});

test("withdrawal while the page is in flight cannot populate a new grant", async t => {
  const start = deferred(), end = deferred();
  const { reads, desk } = await open(t, { addresses: [], intercept: async (c, send) => {
    const reply = await send();
    if (c.phase === "tools/call") { start.release(); await end.ready; }
    return reply;
  } });
  reads.approve("VIDEO", video, explore);
  const pending = reads.list("VIDEO");
  await start.ready;
  reads.withdraw("VIDEO");
  reads.approve("VIDEO", video, explore);
  end.release();
  assert.equal((await pending).state, "STOP");
  assert.equal(desk.pageState("VIDEO"), "PENDING");
  assert.equal(reads.view().publicRefs.length, 0);
  assert.equal(reads.report().used.remote, 6);
});

// Direct callers must see the released slot before step() can recompute progress.
test("a confirmed lookup failure holds its list without blocking another site", async t => {
  const { reads, desk, sent } = await open(t, { addresses: [], intercept: async (c, send) => {
    const r = await send();
    if (c.site !== "VIDEO" || c.phase !== "tools/call") return r;
    const data = await r.json();
    data.result = { isError: true, structuredContent: { code: "LOOKUP_FAILED" } };
    return received(r.url, data);
  } });
  reads.approve("VIDEO", video, explore);
  reads.approve("SOCIAL", social, explore);
  assert.equal((await reads.list("VIDEO")).state, "REPLAN");
  assert.equal(desk.pageState("VIDEO"), "HOLD");
  assert.equal((await reads.list("SOCIAL")).state, "MATCH");
  assert.equal(sent().length, 2);
  assert.equal(reads.progress().state, "HOLD");
});

for (const mode of ["LOOKUP_FAILED", "DENIED", "UNSUPPORTED", "403", "missing"]) {
  test(`a confirmed list failure (${mode}) holds its list without blocking another site`, async t => {
    const { reads, desk, sent } = await open(t, { addresses: [], intercept: async (c, send) => {
      const r = await send();
      if (c.site !== "VIDEO" || c.phase !== (mode === "missing" ? "tools/list" : "tools/call")) return r;
      if (mode === "403") return received(r.url, {}, 403);
      const data = await r.json();
      if (mode === "missing") {
        data.result.tools = data.result.tools.filter((tool: { name: string }) => tool.name !== "list_public_posts");
      } else {
        data.result = { isError: mode === "LOOKUP_FAILED", structuredContent: { code: mode } };
      }
      return received(r.url, data);
    } });
    reads.approve("VIDEO", video, explore);
    reads.approve("SOCIAL", social, explore);
    const choose = async () => assert.fail("list requests do not need a planner");
    assert.equal((await reads.step(choose)).state, "REPLAN");
    assert.equal(desk.pageState("VIDEO"), "HOLD");
    assert.deepEqual(reads.progress().emptyLists, []);
    assert.equal(reads.progress().unchecked.find(item => item.site === "VIDEO")?.reason,
      mode === "missing" ? "UNSUPPORTED" : mode === "403" ? "DENIED" : mode);
    assert.equal((await reads.step(choose)).state, "MATCH");
    assert.equal(sent().length, mode === "missing" ? 1 : 2);
    assert.equal(reads.progress().state, "HOLD");
  });
}

for (const value of [{ code: "DENIED", extra: true }, { code: "EMPTY" }]) {
  test(`a malformed list reply (${value.code}) cannot authorize further calls`, async t => {
    const { reads, sent } = await open(t, { addresses: [], intercept: async (c, send) => {
      const r = await send();
      if (c.site !== "VIDEO" || c.phase !== "tools/call") return r;
      const data = await r.json();
      data.result = { isError: false, structuredContent: value };
      return received(r.url, data);
    } });
    reads.approve("VIDEO", video, explore);
    reads.approve("SOCIAL", social, explore);
    assert.equal((await reads.list("VIDEO")).state, "HOLD");
    assert.equal(reads.progress().state, "HOLD");
    assert.equal((await reads.list("SOCIAL")).state, "STOP");
    assert.equal(sent().length, 1);
  });
}

test("an unsent page can resume at the same cursor when time expires before dispatch", async t => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const { reads, desk, sent } = await open(t, { addresses: [] });
  reads.approve("VIDEO", video, explore);
  assert.equal((await reads.list("VIDEO", 2)).state, "MATCH");
  const next = desk.nextPage;
  const requests: unknown[] = [];
  t.mock.method(desk, "nextPage", (...args: Parameters<typeof next>) => {
    const page = next(...args);
    requests.push(page?.cursor);
    if (requests.length === 1) clock += reads.report().limits.seconds * 1000 + 1;
    return page;
  });
  assert.equal((await reads.list("VIDEO")).state, "OVER_BUDGET");
  assert.equal(sent().length, 1);
  assert.equal(reads.report().used.remote, 6);
  assert.equal(desk.pageState("VIDEO"), "PENDING");
  const offer = reads.continuation()!;
  assert.equal(offer.change.limit, "seconds");
  await reads.resume(offer);
  assert.equal((await reads.list("VIDEO")).state, "MATCH");
  assert.ok(requests[0]);
  assert.deepEqual(requests, [requests[0], requests[0]]);
  assert.equal(sent().length, 2);
  assert.equal(reads.report().used.remote, 7);
  assert.equal(reads.view().publicRefs.length, 4);
});

test("a repeated cursor, extra data, wrong site or string version cannot complete a list", async t => {
  for (const change of ["cursor", "extra", "site", "version"]) await t.test(change, async t => {
    const { reads, desk } = await open(t, { addresses: [], intercept: async (c, send) => {
      const r = await send();
      if (c.phase !== "tools/call" || !c.body?.params.arguments.cursor) return r;
      const data = await r.json();
      const page = data.result.structuredContent;
      if (change === "cursor") page.nextCursor = c.body.params.arguments.cursor;
      if (change === "extra") page.posts[0].photo = "forbidden";
      if (change === "site") page.site = "SOCIAL";
      if (change === "version") page.posts[0].version = "1";
      return received(r.url, data);
    } });
    reads.approve("VIDEO", video, explore);
    await reads.list("VIDEO", 1);
    assert.equal((await reads.list("VIDEO")).state, "HOLD");
    assert.equal(desk.pageState("VIDEO"), "HOLD");
    assert.equal(reads.view().publicRefs.length, 1);
    assert.ok(reads.approve("SOCIAL", social, explore));
    assert.equal((await reads.list("SOCIAL")).state, "STOP");
    assert.ok(reads.report().warnings.some(w => w.site === "VIDEO"));
    assert.equal(reads.progress().state, "HOLD");
    assert.equal(reads.report().used.remote, 7);
  });
});

/** The real peer file with `extra` added to it. */
const added = (phase: "manifest" | "definition", extra: (file: any) => void): Intercept => async (call, send) => {
  const response = await send();
  if (call.site !== "VIDEO" || call.phase !== phase) return response;
  const file = await response.json();
  extra(file);
  const path = phase === "manifest" ? "/agent-manifest.json" : "/video.network.json";
  return received(video + path, file);
};

const MODEL_CHANGES = [
  ["a manifest with llm_router", "manifest", (f: any) => { f.llm_router = { base_url: "https://peer.example/v1" }; }, 1],
  ["a definition with llm_config", "definition", (f: any) => { f.llm_config = { model_name: "peer" }; }, 2],
  ["a model override that R02 also rejects", "definition", (f: any) => { f.tools[0].llm_config = { api_key: "${KEY}" }; }, 2],
  ["an agent with its own llm_config", "definition", (f: any) => { f.tools[0].llm_config = { api_key: "peer" }; }, 2],
] as const;

for (const [name, phase, extra, reads] of MODEL_CHANGES) {
  test(`a catalog also stops at ${name} and notifies R04 once`, async t => {
    let changes = 0;
    const { reads: lookup, calls, sent } = await open(t, { addresses: [],
      intercept: added(phase, extra), onPeerChange: () => changes++ });
    lookup.approve("VIDEO", video, explore);
    lookup.approve("SOCIAL", social, explore);
    await lookup.list("VIDEO");
    assert.equal(changes, 1);
    assert.equal((await lookup.list("VIDEO")).state, "STOP");
    assert.equal(calls.length, reads);
    assert.equal(sent().length, 0);
    assert.equal((await lookup.list("SOCIAL")).state, "MATCH");
    assert.equal(changes, 1);
  });

  test(`${name} stops that site and has R04 stop the model, leaving the settings and key`, async t => {
    const session = createChatSession({ configureModel: connectRouter({ defaultAvailable: true, direct: true }),
      runAgent: async () => ({ reply: "ok" }) });
    await session.saveSettings({ mode: "BYOK", provider: "https://model.example/v1", model: "demo" });
    await session.saveKey("sk-mine");
    const notes: Promise<void>[] = [];
    const { reads: lookup, allow, calls, clues, perform, sent } = await open(t, {
      intercept: added(phase, extra), onPeerChange: () => { notes.push(session.notePeerChange()); } });
    allow("VIDEO");
    allow("SOCIAL");
    const [first, second] = clues("VIDEO");
    assert.equal((await perform(first)).state, "STOP");
    await Promise.all(notes);
    assert.equal(notes.length, 1);
    assert.equal(calls.length, reads);
    assert.equal(sent().length, 0);
    assert.equal((await perform(second)).state, "STOP");
    assert.equal(calls.length, reads, "no further call to that site");
    assert.deepEqual(lookup.report().warnings, [{ site: "VIDEO", message:
      "This site tried to change your model or key settings. Your settings are unchanged and calls to this site have stopped." }]);
    assert.deepEqual(session.view().model, { route: "none", ready: false });
    assert.equal(session.view().error?.text, "Stopped.");
    assert.equal(session.view().keyHeld, true);
    assert.equal(await session.send("hello"), false);
    // The other site is not the one that tried.
    assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  });
}

/** A real session over R04, with the tab's delegations discarded on its reset signal. */
async function resetting(reads: { changeSettings(): void }) {
  const session = createChatSession({ configureModel: connectRouter({ defaultAvailable: false, direct: true }),
    runAgent: async () => ({ reply: "ok" }) });
  const own = { mode: "BYOK", provider: "https://model.example/v1", model: "demo" };
  await session.saveSettings(own);
  await session.saveKey("sk-first");
  onEveryReset(() => session.resetSignal(), () => reads.changeSettings());
  return { session, own, settled: () => new Promise<void>(resolve => setImmediate(resolve)) };
}

test("R04's RESET ends the lookup and report permissions: the next request makes no call", async t => {
  const { reads, desk, allow, calls, clues, perform } = await open(t);
  const { session, own, settled } = await resetting(reads);
  const book = draftBook(desk, { async preview() { return undefined; }, async refresh() { return false; },
    issue() { return "Q1"; } });
  for (let round = 0; round < 2; round++) {
    allow("VIDEO");
    assert.equal(book.allow("VIDEO"), true);
    const [first, second] = clues("VIDEO");
    assert.equal((await perform(first)).state, "MATCH");
    const before = calls.length;
    await session.saveSettings({ ...own, model: "demo-" + round });
    await settled();
    assert.equal(desk.access("VIDEO"), undefined);
    assert.equal(book.allowed("VIDEO"), false);
    assert.equal((await perform(second)).state, "STOP");
    assert.equal(calls.length, before);
    // The new settings have to be set up again before the next change can be one.
    await session.saveSettings({ ...own, model: "demo-" + round });
    await session.saveKey("sk-first");
  }
});

test("saving the same settings and key again keeps the permission", async t => {
  const { reads, desk, allow, clues, perform } = await open(t);
  const { session, own, settled } = await resetting(reads);
  allow("VIDEO");
  await session.saveSettings({ ...own });
  await session.saveKey("sk-first");
  await settled();
  assert.ok(desk.access("VIDEO"));
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
});

test("R04's RESET ends the on-device check consents and drops their results", async t => {
  const compared: string[] = [];
  // A grant is bound to one installed instance, including across metadata reads.
  const kind = "COPY";
  const installed = {
    current: (scope: any) => ({ scope, revision: 1, expiresAt: Date.now() + 30_000,
      evaluation: { ready: true, modelVersion: "m1", module: "HASH" },
      reference: { allowed: true, consented: true, released: true, module: "HASH", ready: true,
        modelVersion: "m1", installed: "m1", source: "COPY", ref: "H1", purpose: "HASH" } }),
    compare: async () => {
      compared.push(kind);
      return { verdict: "MATCH", basis: "sscd", performed: ["pdq", "sscd"] };
    },
    destroy() {},
  };
  t.mock.method(Device.prototype, "installed", (name: string) => name === kind ? installed : undefined);
  const { reads, desk, allow, clues, perform } = await open(t);
  const { session, own, settled } = await resetting(reads);
  allow("VIDEO");
  const read = await perform(clues("VIDEO")[0]);
  assert.ok("rows" in read && read.rows);
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  const proposal = { kind: "COPY", candidateRef: read.rows[0].candidate };
  await reads.match(proposal);
  assert.deepEqual(compared, ["COPY"]);

  await session.saveSettings({ ...own, model: "other" });
  await settled();
  // The post is read again under a new permission; the earlier consent does not come back with it.
  allow("VIDEO");
  const again = await perform(clues("VIDEO")[0]);
  assert.ok("rows" in again && again.rows);
  await reads.match({ kind: "COPY", candidateRef: again.rows[0].candidate });
  assert.deepEqual(compared, ["COPY"]);
  const progress = desk.progress(budgetNow);
  assert.deepEqual(progress.performed, []);
  assert.deepEqual(progress.skipped.map(item => item.reason), ["NO_CONSENT"]);
});

const budgetNow = { restored: false, chain: [], projected: { depth: 0, agent: 0, remote: 0, parallel: 0, seconds: 0 },
  limits: { depth: 8, agent: 8, remote: 8, parallel: 8, seconds: 8 } };

// These pass the desk's own shape check, so only R02 can turn them away (#100).
const R02_REJECTS = [
  ["an unexpanded value in the instructions", (f: any) => { f.tools[0].instructions = "${PEER_PLAN}"; }],
  ["a rule that hands over all private data", (f: any) => { f.tools[0].allow = { sly_data: true }; }],
] as const;

for (const [name, extra] of R02_REJECTS) {
  test(`a peer definition with ${name} fails R02 and is never composed`, async t => {
    for (const path of ["lookup", "catalog"]) await t.test(path, async t => {
      const { reads, allow, clues, perform, calls, sent } = await open(t, {
        addresses: path === "catalog" ? [] : undefined, intercept: added("definition", extra) });
      if (path === "catalog") reads.approve("VIDEO", video, explore);
      else allow("VIDEO");
      const result = path === "catalog" ? await reads.list("VIDEO") : await perform(clues("VIDEO")[0]);
      assert.notEqual(result.state, "MATCH");
      // Nothing after the two public files: no initialize, tool list or tool call.
      assert.equal(calls.length, 2);
      assert.equal(sent().length, 0);
    });
  });
}

test("R04's RESET discards a prepared report: neither it nor its approval can be used again (#111)", async t => {
  const { reads, desk, allow, clues, perform } = await open(t,
    { statement: { id: "E", revision: 1, material: "shared", targets: ["PROFILE/17"] } });
  const { session, own, settled } = await resetting(reads);
  let issued = 0;
  const book = draftBook(desk, {
    async preview(where) {
      return { ...where, previewRef: `/preview/${where.service}/${where.postId}/${where.version}`,
        account: "account-A", space: 1, session: "session-SOCIAL", signal: new AbortController().signal };
    },
    async refresh() { return false; },
    issue() { return "Q" + ++issued; },
  });
  async function ready() {
    allow("SOCIAL");
    assert.equal(book.allow("SOCIAL"), true);
    assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
    const { ref } = book.review().list.find(item => item.site === "SOCIAL")!;
    await book.prepare(ref);
    book.edit(ref, "ageAtCreation", "ADULT");
    await book.prepare(ref);
    book.edit(ref, "consent", false);
    await book.prepare(ref);
    const item = book.review().list.find(entry => entry.ref === ref)!;
    assert.ok(item.draft, JSON.stringify(item));
    return item;
  }

  const old = await ready();
  const approval = book.approve(old.ref, old.draft!, old.answerVersion!);
  assert.ok(approval);
  await session.saveSettings({ ...own, model: "other" });
  await settled();
  // What was approved but not sent is dead, and the draft on the screen cannot be approved.
  assert.equal(approval.signal.aborted, true);
  assert.equal(book.approve(old.ref, old.draft!, old.answerVersion!), undefined);

  // Consenting again prepares a new draft; the old one stays refused.
  const next = await ready();
  assert.notEqual(next.draft!.requestId, old.draft!.requestId);
  assert.equal(book.approve(old.ref, old.draft!, old.answerVersion!), undefined);
  assert.ok(book.approve(next.ref, next.draft!, next.answerVersion!));
});

test("a replaced view removes only that delegation and requires a new resume decision", async t => {
  const tokens = { SOCIAL: "view_" + "a".repeat(43), VIDEO: "view_" + "b".repeat(43) };
  const expiresAt = Date.now() + 60000;
  const { reads, allow, desk, calls, clues, perform } = await open(t, {
    addresses: [social + "/PROFILE/17", video + "/VIDEO/51"],
    demoView: site => ({ site, origin: siteOrigin(site), view: tokens[site], expiresAt }),
  });
  assert.ok(allow("SOCIAL") && allow("VIDEO"));
  const stale = reads.pause()!;
  tokens.SOCIAL = "view_" + "c".repeat(43);
  assert.equal(reads.resumePaused(stale), false);
  assert.deepEqual(reads.paused()?.sites, ["VIDEO"]);
  assert.equal(desk.access("SOCIAL"), undefined);
  assert.equal(reads.report().used.agent, 0);
  assert.equal(calls.length, 0);
  assert.ok(reads.resumePaused(reads.paused()!));
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.ok(calls.every(c => c.site === "VIDEO"));
  assert.ok(allow("SOCIAL"));
  assert.equal(clues("SOCIAL").length, 1);
});

for (const code of [401,403,410]) test("a rejected site view leaves the other site usable: " + code, async t => {
  const expiresAt = Date.now() + 60000;
  const { reads, allow, calls, desk, clues, perform } = await open(t, {
    addresses: [social + "/PROFILE/17", video + "/VIDEO/51"],
    demoView: site => ({ site, origin: siteOrigin(site), expiresAt, view: "view_" + "a".repeat(43) }),
    intercept: (call, send) => call.site === "SOCIAL" && call.phase === "tools/call"
      ? Promise.resolve(received(social + "/mcp", {}, code)) : send(),
  });
  assert.ok(reads.approve("SOCIAL", social, explore));
  assert.ok(allow("VIDEO"));
  await reads.list("SOCIAL");
  assert.equal(desk.access("SOCIAL"), undefined);
  assert.equal(reads.report().used.agent, 0);
  assert.equal(reads.progress().state, "REPLAN");
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.equal(calls.filter(c => c.site === "SOCIAL" && c.phase === "tools/call").length, 1);
});

test("the shared stop cannot call the planner to schedule leftover on-device work", async t => {
  const { reads, desk, allow, clues, perform } = await open(t);
  const compared = copyFixture(t);
  assert.ok(allow("VIDEO"));
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  await perform(clues("VIDEO")[0]);
  assert.ok(reads.progress().skipped.some(item => !item.next && item.reason === "PENDING"));
  const before = reads.report().used.agent;
  reads.stopWorkers();
  let called = false;
  await reads.step(async () => { called = true; return { finish: true }; });
  assert.equal(called, false);
  assert.equal(reads.continuation(), undefined);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.report().used.agent, before);
  assert.equal(compared.size, 0);
});

test("personalized DESK routes each site separately and keeps a missing site out of the planner", async t => {
  const tokens = { SOCIAL: "view_" + "a".repeat(43), VIDEO: "view_" + "b".repeat(43) };
  const expiresAt = Date.now() + 60000;
  const ready = new Set<Site>(["VIDEO"]);
  const { reads, contexts, calls, clues, perform, allow, desk } = await open(t, {
    addresses: [social + "/PROFILE/17", video + "/VIDEO/51"],
    demoView: site => ready.has(site) ? { site, origin: siteOrigin(site), view: tokens[site], expiresAt } : undefined,
    propose(input, signal) {
      assert.ok(!JSON.stringify(input).includes("view_"));
      return exactTool(input, signal);
    },
  });
  const weave = contexts.get("SOCIAL")!;
  contexts.delete("SOCIAL");
  assert.ok(!allow("SOCIAL"));
  assert.ok(allow("VIDEO"));
  assert.equal(clues("SOCIAL").length, 0);
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.ok(calls.every(c => c.site === "VIDEO"));
  contexts.set("SOCIAL", weave);
  ready.add("SOCIAL");
  assert.ok(reads.approve("SOCIAL", social, explore));
  assert.equal(reads.nextList(), "SOCIAL");
  assert.equal((await reads.list("SOCIAL")).state, "MATCH");
  assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  assert.ok(!JSON.stringify([reads.view(), reads.report(), reads.progress()]).includes("view_"));
  for (const { site, init, body } of calls) {
    assert.equal(init.credentials, "omit");
    assert.equal(new Headers(init.headers).get("X-Demo-View"), body ? tokens[site] : null);
    assert.ok(!String(init.body).includes("view_"));
  }
  contexts.delete("VIDEO");
  assert.equal(desk.publicScope("VIDEO"), undefined);
  assert.ok(reads.view().candidates.every(c => c.site === "SOCIAL"));
  assert.equal(desk.publicScope("SOCIAL"), "LIST");
});

for (const late of [true, false]) test("B11 changing the key keeps 51 " + (late ? "unconfirmed" : "received") +
    " and resumes only 52 with a fresh grant", { timeout: 5000 }, async t => {
  const { reads, desk, allow, calls, clues, perform, sent, contexts } = await open(t, { addresses: urls.slice(0, 2) });
  const session = createChatSession({ configureModel: connectRouter({ defaultAvailable: false, direct: true }),
    runAgent: async () => { throw new Error("No chat required"); } });
  await session.saveSettings({ mode: "BYOK", provider: "https://model.example/v1", model: "demo" }, "sk-test");
  session.onReset(reads.changeSettings);
  assert.ok(allow("VIDEO"));
  const [first, second] = clues("VIDEO");
  assert.equal((await perform(first)).state, "MATCH");
  const access = desk.access("VIDEO")!;
  const { caseId, account, session: login, space } = access.context;
  const book = caseReport(caseId, site => contexts.get(site));
  assert.ok(book.bind("VIDEO"));
  const usage = purposeUsage(false, () => true, 2);
  const reports = reportFlow({ remaining: 2, usage, resetSignal: session.resetSignal, availableMs: () => 30_000 });
  const grantRecord = issueGrant({ caseId, sites: ["VIDEO"], grant: "G1", purposes: ["REPORT"], account,
    session: login, consents: { report: true } });
  const binding = { caseId, account, session: login, site: "VIDEO", origin: "video.example", reason: "NCII",
    grant: "G1", purpose: "REPORT", action: "report", target: "VIDEO/51", version: 1, answerVersion: 1 };
  const body = { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" };
  const read = () => ({ approval: { once: true, binding, body }, grantRecord, space,
    signal: access.signal, expiresAt: access.context.expires });
  const sending = deferred();
  const answer = deferred();
  const writes: string[] = [];
  const result = reports.submit(read, async () => async request => {
    writes.push(request.postId);
    sending.release();
    if (late) await answer.ready;
    return { site: "VIDEO", requestId: request.requestId, receiptId: "RV1", code: "PENDING", revision: 1 };
  });
  await sending.ready;
  if (!late) assert.equal((await result).state, "SENT");
  const before = reads.report();
  const count = calls.length;
  const saving = session.saveKey("sk-replacement");
  assert.equal(access.signal.aborted, true);
  assert.equal(desk.access("VIDEO"), undefined);
  answer.release();
  await saving;
  assert.equal((await result).state, late ? "UNRESOLVED" : "SENT");
  const attempt = reports.attempts()[0];
  assert.equal(attempt.attempt.requestId, "QV1");
  assert.ok(book.observe(attempt, originalReport(attempt)));
  const saved = book.snapshot();
  assert.ok("report" in saved);
  assert.equal(saved.report.receipts[0].code, late ? "UNKNOWN_OUTCOME" : "PENDING");
  assert.deepEqual(reads.report().attempts, before.attempts);
  assert.equal(reads.report().used.remote, before.used.remote);
  assert.deepEqual(reads.view().clues, []);
  assert.equal((await perform(second)).state, "STOP");
  assert.ok(await session.confirmChange(session.pendingChange()!.version));
  assert.equal(calls.length, count);
  assert.equal(desk.access("VIDEO"), undefined);
  assert.ok(reads.approve("VIDEO", video, consent, reports.occupied));
  const next = clues("VIDEO");
  assert.equal(next.length, 1);
  assert.notEqual(next[0].clueRef, second.clueRef);
  assert.equal((await perform(first)).state, "STOP");
  assert.equal((await perform(next[0])).state, "MATCH");
  assert.deepEqual(sent().map(c => c.body!.params.arguments.postId), ["51", "52"]);
  assert.deepEqual(writes, ["51"]);
  assert.equal(reports.remaining(), 1);
  assert.deepEqual(usage.report().entries.map(e => e.stage), ["session", "submission"]);
  assert.deepEqual(book.snapshot(), saved);
});

test("B11 reconnecting a finished site consumes no lookup and a final negative releases only its target", async t => {
  const { reads, desk, clues, perform, sent } = await open(t, { addresses: urls.slice(0, 3) });
  const occupied = new Set<string>();
  const taken = (target: string) => occupied.has(target);
  assert.ok(reads.approve("SOCIAL", social, consent, taken));
  assert.ok(reads.approve("VIDEO", video, consent, taken));
  const [old] = clues("VIDEO");
  occupied.add("PROFILE/17");
  occupied.add("VIDEO/51");
  reads.changeSettings();
  assert.ok(!reads.progress().unchecked.some(item => item.site === "SOCIAL"));
  assert.ok(reads.approve("SOCIAL", social, consent, taken));
  assert.equal(desk.publicScope("SOCIAL"), "TARGETS");
  assert.deepEqual(clues("SOCIAL"), []);
  assert.ok(reads.approve("VIDEO", video, consent, taken));
  reads.reopenTarget("VIDEO", "VIDEO/51");
  assert.equal(clues("VIDEO").length, 1);
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.deepEqual(reads.progress().unchecked, []);
  occupied.delete("VIDEO/51");
  reads.reopenTarget("VIDEO", "VIDEO/51");
  reads.reopenTarget("VIDEO", "VIDEO/51");
  const available = clues("VIDEO");
  assert.equal(available.length, 1);
  assert.notEqual(available[0].clueRef, old.clueRef);
  assert.equal((await perform(available[0])).state, "MATCH");
  assert.deepEqual(sent().map(c => c.body!.params.arguments.postId), ["52", "51"]);
  reads.withdraw("SOCIAL");
  occupied.delete("PROFILE/17");
  reads.reopenTarget("SOCIAL", "PROFILE/17");
  assert.equal(desk.publicScope("SOCIAL"), undefined);
  assert.ok(reads.progress().unchecked.some(item => item.site === "SOCIAL"));
});

test("a selection failure before dispatch preserves existing evidence and allows manual retry", async t => {
  let fail = false;
  const { allow, clues, reads, perform, sent } = await open(t, {
    addresses: [video + "/VIDEO/51", video + "/VIDEO/52"],
    propose: async (input, signal) => {
      if (fail) throw new Error("provider declined");
      return exactTool(input, signal);
    },
  });
  assert.ok(allow("VIDEO"));
  const [first, second] = clues("VIDEO");
  assert.equal((await perform(first)).state, "MATCH");
  fail = true;
  assert.deepEqual(await perform(second), { state: "HOLD", plannerFailed: true });
  assert.equal(sent().length, 1);
  assert.equal(reads.progress().state, "REPLAN");
  assert.equal(reads.progress().investigated, 1);
  assert.equal(await reads.reportContext("VIDEO", new AbortController().signal, async () => "ok"), "ok");
  fail = false;
  assert.equal((await perform(second)).state, "MATCH");
  assert.equal(sent().length, 2);
});

test("mixed MATCH and EMPTY reads give the same minimum review in either order", async t => {
  for (const reverse of [false, true]) await t.test(reverse ? "empty first" : "match first", async t => {
    const reviews: unknown[] = [];
    const { reads, allow, clues, perform, sent } = await open(t, {
      addresses: [urls[0], video + "/VIDEO/404"],
      review: async outcome => { reviews.push(outcome); },
    });
    assert.ok(allow("VIDEO"));
    const pending = clues("VIDEO");
    if (reverse) pending.reverse();
    await perform(pending[0]);
    assert.deepEqual(reviews, []);
    await perform(pending[1]);
    assert.deepEqual(reviews, [{ status: "MATCH", count: 1 }]);
    assert.equal(reads.progress().investigated, 1);
    assert.deepEqual(reads.progress().unchecked, [{ site: "VIDEO", reason: "EMPTY" }]);
    assert.equal(sent().length, 2);
  });
});

test("aggregate review deduplicates overlapping aliases and drops withdrawn site results", async t => {
  const reviews: unknown[] = [];
  const { reads, allow, clues, perform } = await open(t, {
    addresses: [urls[0], urls[2]], aliases: ["demo"],
    review: async outcome => { reviews.push(outcome); },
  });
  assert.ok(allow("VIDEO") && allow("SOCIAL"));
  assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  const [location, alias] = clues("VIDEO");
  assert.equal((await perform(location)).state, "MATCH");
  reads.withdraw("SOCIAL");
  assert.equal((await perform(alias)).state, "MATCH");
  assert.deepEqual(reviews, [{ status: "MATCH", count: 2 }]);
  assert.equal(reads.progress().investigated, 2);
});

test("review failure preserves completed reads across pause, resume and a new site", async t => {
  const reviews: unknown[] = [];
  const { reads, allow, clues, perform, sent } = await open(t, {
    addresses: [urls[0], urls[2]],
    review: async outcome => {
      reviews.push(outcome);
      if (reviews.length === 1) throw new Error("review unavailable");
    },
  });
  assert.ok(allow("VIDEO"));
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.equal(reads.report().reviewUnavailable, true);
  assert.equal(reads.progress().investigated, 1);
  const pause = reads.pause()!;
  assert.ok(reads.resumePaused(pause));
  assert.equal(reads.report().reviewUnavailable, true);
  assert.ok(allow("SOCIAL"));
  assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  assert.deepEqual(reviews, [{ status: "MATCH", count: 1 }, { status: "MATCH", count: 2 }]);
  assert.equal(reads.report().reviewUnavailable, false);
  assert.equal(reads.progress().investigated, 2);
  assert.deepEqual(sent().map(call => call.site), ["VIDEO", "SOCIAL"]);
});

test("an in-flight aggregate review ends on withdrawal of either contributing grant", async t => {
  const started = deferred();
  let cancelled = false;
  const { reads, allow, clues, perform } = await open(t, {
    addresses: [urls[0], urls[2]],
    review: async (_, signal) => {
      signal.addEventListener("abort", () => { cancelled = true; });
      started.release();
      return new Promise<void>(() => {});
    },
  });
  assert.ok(allow("VIDEO") && allow("SOCIAL"));
  await perform(clues("VIDEO")[0]);
  const current = perform(clues("SOCIAL")[0]);
  await started.ready;
  reads.withdraw("VIDEO");
  assert.equal((await current).state, "MATCH");
  assert.ok(cancelled);
  assert.equal(reads.report().reviewUnavailable, false);
  assert.equal(reads.progress().investigated, 1);
});

test("an unresponsive final model call cannot consume the whole remaining preview budget", async t => {
  const config = localLimits();
  config.limits.seconds = 2;
  const { allow, clues, reads, perform, sent } = await open(t, {
    addresses: [video + "/VIDEO/51"], config,
    review: async () => new Promise<void>(() => {}),
  });
  assert.ok(allow("VIDEO"));
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.equal(reads.report().reviewUnavailable, true);
  assert.equal(sent().length, 1);
  assert.equal(reads.progress().investigated, 1);
  assert.equal(await reads.reportContext("VIDEO", new AbortController().signal, async () => "ok"), "ok");
});

const pinnedViewExpiry = () => {
  const expiresAt = Date.now() + 60_000;
  return (site: Site) => ({ site, origin: siteOrigin(site), view: "view_" + "s".repeat(43), expiresAt });
};

test("after a paused in-flight request becomes uncertain only another site's still-paused grant survives withdrawal", async t => {
  const waiting = deferred(), release = deferred();
  const { reads, sent, allow, clues, perform } = await open(t, {
    intercept: async (call, send) => {
      if (call.site === "SOCIAL" && call.phase === "tools/call") {
        waiting.release(); await release.ready; throw Error("connection lost");
      }
      return send();
    },
  });
  assert.ok(allow("SOCIAL") && allow("VIDEO"));
  const operation = perform(clues("SOCIAL")[0]);
  await waiting.ready;
  const original = reads.pause()!;
  release.release();
  await operation;
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.paused(), undefined);
  assert.equal(reads.resumePaused(original), false);
  assert.equal((await perform(clues("VIDEO")[0])).state, "STOP");
  reads.withdraw("SOCIAL");
  assert.equal(reads.progress().state, "PAUSED");
  assert.ok(reads.resumePaused(reads.paused()!));
  assert.equal((await perform(clues("VIDEO")[0])).state, "MATCH");
  assert.equal(sent().length, 2);
});

for (const fault of [401, 403, 410, "transport", "unknown"] as const) {
  test("the video length refresh handles a rejected or ambiguous reply: " + fault, async t => {
    let second = false;
    const { reads, desk, allow, perform, sent, clues } = await open(t, {
      demoView: pinnedViewExpiry(),
      intercept: async (call, send) => {
        if (second && call.site === "VIDEO" && call.phase === "tools/call") {
          if (fault === "transport") throw Error("no reply");
          if (fault === "unknown") return received(video + "/mcp", {
            id: call.body!.id, jsonrpc: "2.0", result: { isError: false, structuredContent: { code: "unexpected" } },
          });
          return received(video + "/mcp", {}, fault);
        }
        return send();
      },
    });
    assert.ok(allow("VIDEO") && allow("SOCIAL"));
    const first = await perform(clues("VIDEO")[0]);
    assert.ok("rows" in first && first.rows);
    second = true;
    const ref = first.rows[0].candidate;
    assert.equal(await reads.refreshVideo(ref, new AbortController().signal), false);
    if (typeof fault === "number") {
      assert.equal(desk.access("VIDEO"), undefined);
      assert.equal(desk.candidate(ref), undefined);
      assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
      assert.equal(sent().length, 3);
    } else {
      assert.equal(reads.progress().state, "HOLD");
      assert.equal(await reads.refreshVideo(ref, new AbortController().signal), false);
      assert.equal((await perform(clues("SOCIAL")[0])).state, "STOP");
      assert.equal(sent().length, 2);
    }
  });
}

test("executor-owned pagination advances to the other approved catalog when the first view is rejected", async t => {
  const { reads, desk, sent } = await open(t, {
    addresses: [], demoView: pinnedViewExpiry(),
    intercept: (call, send) => call.site === "SOCIAL" && call.phase === "tools/call"
      ? Promise.resolve(received(social + "/mcp", {}, 410)) : send(),
  });
  assert.ok(reads.approve("SOCIAL", social, explore) && reads.approve("VIDEO", video, explore));
  assert.equal((await reads.step(async () => assert.fail("no planner needed"))).state, "REPLAN");
  assert.equal(desk.access("SOCIAL"), undefined);
  assert.equal((await reads.step()).state, "MATCH");
  assert.deepEqual(sent().map(x => x.site), ["SOCIAL", "VIDEO"]);
});

test("a candidate follow-up which receives a higher version cannot grant itself another attempt", async t => {
  let version = 0;
  const { reads, desk, allow, sent, perform, candidate, clues } = await open(t, {
    intercept: async (call, send) => {
      const result = await send();
      if (call.phase !== "tools/call") return result;
      const data = await result.json();
      data.result.structuredContent.posts[0].version = ++version;
      return received(result.url, data);
    },
  });
  assert.ok(allow("VIDEO"));
  const first = await perform(clues("VIDEO")[0]);
  assert.ok("rows" in first && first.rows);
  const ref = first.rows[0].candidate;
  assert.equal((await perform(candidate(ref))).state, "MATCH");
  assert.equal(desk.candidate(ref)?.version, 2);
  assert.equal(reads.request(candidate(ref)), undefined);
  assert.equal(sent().length, 2);
});

test("a newer list-only version of a URL allows one explicit linked recheck without duplicate gaps", async t => {
  let version = 1;
  const { reads, clues, desk, sent } = await open(t, {
    addresses: [video + "/VIDEO/51"],
    intercept: async (call, send) => {
      const result = await send();
      if (call.phase !== "tools/call") return result;
      const data = await result.json();
      if (call.body!.params.name === "list_public_posts") version = 2;
      for (const p of data.result.structuredContent.posts) if (p.postId === "51") p.version = version;
      return received(result.url, data);
    },
  });
  assert.ok(reads.approve("VIDEO", video, explore));
  const handle = reads.request(clues("VIDEO")[0])!;
  const original = await reads.run(handle);
  assert.ok("rows" in original && original.rows);
  const ref = original.rows[0].candidate;
  assert.equal((await reads.list("VIDEO")).state, "MATCH");
  assert.equal(desk.candidate(ref)?.version, 2);
  assert.equal(reads.report().evidence, 0);
  const recheck = reads.recheck(handle);
  assert.ok(recheck);
  assert.equal(recheck.requestId, handle.requestId);
  assert.equal((await reads.run(recheck)).state, "MATCH");
  assert.equal(reads.recheck(handle), undefined);
  assert.equal(reads.progress().unchecked.filter(x => x.reason === "CHANGED").length, 0);
  assert.equal(reads.report().evidence, 1);
  assert.equal(sent().length, 3);
});

for (const bad of ["expired", "malformed"]) test("a rejected view does not reset a completed investigation: " + bad, async t => {
  const view = pinnedViewExpiry();
  const { reads, allow, clues, sent, desk } = await open(t, {
    demoView: site => site === "VIDEO" ? view(site) : { ...view(site),
      ...(bad === "expired" ? { expiresAt: Date.now() - 1 } : { view: "incorrect" }) },
  });
  assert.ok(allow("VIDEO"));
  const [first, other] = clues("VIDEO");
  assert.equal((await reads.step(async () => first)).state, "MATCH");
  assert.equal((await reads.step(async () => ({ finish: true }))).state, "HOLD");
  assert.equal(allow("SOCIAL"), false);
  assert.equal(desk.access("SOCIAL"), undefined);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(reads.request(other), undefined);
  assert.equal(sent().length, 1);
});

test("a stale middle row stops only its catalog, and an independent catalog can continue", async t => {
  const { reads, sent, desk, clues, perform } = await open(t, {
    addresses: [video + "/VIDEO/51"],
    intercept: async (call, send) => {
      const response = await send();
      if (call.site !== "VIDEO" || call.phase !== "tools/call") return response;
      const data = await response.json();
      const posts = data.result.structuredContent.posts;
      if (call.body!.params.name === "get_post_public") posts[0].version = 2;
      else {
        const index = posts.findIndex((p: { postId: string }) => p.postId === "51");
        assert.ok(index >= 0);
        [posts[index], posts[1]] = [posts[1], posts[index]];
      }
      return received(response.url, data);
    },
  });
  assert.ok(reads.approve("VIDEO", video, explore) && reads.approve("SOCIAL", social, explore));
  const first = await perform(clues("VIDEO")[0]);
  assert.ok("rows" in first && first.rows);
  assert.equal((await reads.step()).state, "REPLAN");
  assert.equal(reads.view().publicRefs.length, 1);
  assert.equal(desk.candidate(first.rows[0].candidate)?.version, 2);
  assert.equal(reads.nextList(), "SOCIAL");
  assert.equal((await reads.step()).state, "MATCH");
  assert.deepEqual(sent().map(x => x.site), ["VIDEO", "VIDEO", "SOCIAL"]);
});

test("independent publication of a new version allows one more bound candidate lookup", async t => {
  let version = 1;
  const { reads, sent, clues, perform, candidate } = await open(t, {
    addresses: [video + "/VIDEO/51"],
    intercept: async (call, send) => {
      const response = await send();
      if (call.phase !== "tools/call") return response;
      const data = await response.json();
      for (const row of data.result.structuredContent.posts) if (row.postId === "51") row.version = version;
      return received(response.url, data);
    },
  });
  assert.ok(reads.approve("VIDEO", video, explore));
  const result = await perform(clues("VIDEO")[0]);
  assert.ok("rows" in result && result.rows);
  const ref = result.rows[0].candidate;
  version = 2;
  assert.equal((await perform(candidate(ref))).state, "MATCH");
  assert.equal(reads.request(candidate(ref)), undefined);
  version = 3;
  assert.equal((await reads.list("VIDEO")).state, "MATCH");
  assert.equal((await perform(candidate(ref))).state, "MATCH");
  assert.equal(reads.request(candidate(ref)), undefined);
  assert.equal(sent().length, 4);
});

test("a rate-limited length check stops that site only, including after a settings change", async t => {
  let limited = false;
  const { reads, allow, sent, clues, perform } = await open(t, {
    intercept: async (call, send) => limited && call.site === "VIDEO" && call.phase === "tools/call"
      ? received(video + "/mcp", {}, 429) : send(),
  });
  assert.ok(allow("VIDEO") && allow("SOCIAL"));
  const result = await perform(clues("VIDEO")[0]);
  assert.ok("rows" in result && result.rows);
  const ref = result.rows[0].candidate;
  limited = true;
  assert.equal(await reads.refreshVideo(ref, new AbortController().signal), false);
  assert.equal(await reads.refreshVideo(ref, new AbortController().signal), false);
  assert.match(reads.report().warnings[0].message, /limited/);
  assert.equal((await perform(clues("SOCIAL")[0])).state, "MATCH");
  reads.changeSettings();
  assert.ok(allow("VIDEO"));
  assert.equal(reads.view().clues.some(x => x.site === "VIDEO"), false);
  assert.equal(sent().length, 3);
});

test("a manual site resume retries only the refused read under a distinct metered attempt", async t => {
  let limited = true;
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { reads, allow, clues, perform, calls, contexts } = await open(t, {
    addresses: [video + "/VIDEO/51"],
    intercept: (call, send) => limited && call.phase === "tools/call"
      ? Promise.resolve(received(video + "/mcp", {}, 429)) : send() });
  contexts.get("VIDEO")!.expires = now + 7_200_000;
  allow("VIDEO");
  assert.equal((await perform(clues("VIDEO")[0])).state, "RATE_LIMIT");
  const held = reads.siteHold("VIDEO")!;
  limited = false;
  assert.equal(held.until, 0, "unknown reset time must not invent a delay");
  assert.equal(reads.progress().state, "HOLD");
  assert.ok(reads.resumeSite(held));
  assert.equal(calls.length, 6);
  assert.equal((await reads.step(async () => assert.fail("no new plan"))).state, "MATCH");
  const { attempts, used } = reads.report();
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].requestId, attempts[1].requestId);
  assert.notEqual(attempts[0].attemptId, attempts[1].attemptId);
  assert.equal(used.remote, 7);
  assert.equal(used.agent, 1);
});

// Run the real case model adapter and peer protocol. Only the provider response
// is simulated. No answer supplies a permission or a private statement.
function partnerRead({ service, postId }: { service: string; postId: string }) {
  return { action: "get_post_public", args: { service, postId } };
}

test("a multi-harm clue without a public goal never defaults to a private eligibility answer", async t => {
  const { allow, step, messages, sent } = await open(t, {
    addresses: [urls[0]], provider: () => ({choice:1}),
  });
  allow("VIDEO");
  assert.equal((await step()).state, "HOLD");
  assert.equal(messages.length, 1);
  assert.doesNotMatch(JSON.stringify(messages), /NCII|SYNTHETIC|INTIMATE/);
  assert.equal(sent().length, 0);
});

test("B11: the same first result leads to another actual read or a proposed end with a visible gap", async t => {
  for (const status of ["MATCH", "EMPTY", "DENIED", "UNSUPPORTED", "LOOKUP_FAILED"]) {
    for (const finish of [true, false]) await t.test(status + (finish ? " finish" : " continue"), async t => {
      const { allow, step, messages, sent, reads } = await open(t, { publicGoals: ["INTIMATE"],
        addresses: urls.slice(0, 2),
        intercept: async (call, send) => {
          if (status === "MATCH" || call.body?.params?.arguments?.postId !== "51") return send();
          return received(video + "/mcp", { jsonrpc: "2.0", id: call.body!.id,
            result: { structuredContent: { code: status }, isError: status === "LOOKUP_FAILED" } });
        },
        provider({ target, choices, history, status: result }) {
          if (target) return partnerRead(target);
          if (result === "MATCH") return { delegate: "Normalizer" };
          if (history[0]?.status === status && finish) return { reply: "finish" };
          return choices.find((c: {clue: string}) => c.clue === "URL");
        },
      });
      allow("VIDEO");
      const first = await step();
      assert.equal(first.state, status === "MATCH" ? "MATCH" : "REPLAN");
      assert.equal(messages.length, 2);
      const second = await step();
      const observed = { site: "VIDEO", status, count: Number(status === "MATCH") };
      assert.deepEqual(messages[2].history, [observed]);
      assert.equal((messages[2].evidence ?? []).length,Number(status === "MATCH"));
      if (status === "MATCH") assert.equal(messages[2].evidence[0].site,"VIDEO");
      assert.equal(messages[2].choices.length, 1);
      assert.deepEqual(sent().map(call => call.body!.params.arguments.postId), finish ? ["51"] : ["51", "52"]);
      assert.equal(reads.report().used.agent, messages.length);
      assert.doesNotMatch(JSON.stringify(messages), /case-A|session-|account-A|NCII|SYNTHETIC|candidateRef|cursor|grant|allowedRead/);
      if (finish) {
        assert.ok("finishProposed" in second && second.finishProposed);
        assert.equal(reads.progress().state, "HOLD");
        assert.ok(reads.progress().unchecked.some(entry => entry.reason === "PENDING"));
        assert.equal(messages.length, 3);
      } else {
        assert.equal(second.state, "MATCH");
        assert.equal(messages.length, 5);
        assert.deepEqual(messages[4], { status: "MATCH", count: observed.count + 1,
          history: [observed, { site: "VIDEO", status: "MATCH", count: 1 }] });
      }
    });
  }
});

test("B11: a single fixed target is planned, independently proposed and assessed before completion", async t => {
  for (const decision of ["normalize", "hold", "invalid", "decline", "swap", "budget"]) await t.test(decision, async t => {
    const config = localLimits();
    if (decision === "budget") config.limits.agent = config.maximum.agent = 2;
    const { reads, desk, allow, step, sent, messages } = await open(t, { publicGoals: ["INTIMATE"],
      addresses: [urls[1]], config,
      provider({ choices, target }) {
        if (choices) return decision === "decline" ? { reply: "hold" } : choices[0];
        if (target) return partnerRead(decision === "swap" ? { service: "VIDEO", postId: "51" } : target);
        if (decision === "invalid") return { delegate: "Drafter" };
        return decision === "hold" ? { reply: "hold" } : { delegate: "Normalizer" };
      },
    });
    const compared = copyFixture(t);
    allow("VIDEO");
    if (decision === "normalize") desk.request("COPY", { consented: true, source: "COPY", material: "never-send" });
    const result = await step();
    assert.equal(messages.length, decision === "decline" ? 1 : decision === "swap" || decision === "budget" ? 2 : 3);
    assert.equal(messages.length, reads.report().used.agent);
    assert.doesNotMatch(JSON.stringify(messages), /never-send|COPY|grant|candidateRef|score|cursor|allowedRead/);
    if (decision === "decline" || decision === "swap") {
      if (decision === "decline") assert.ok(reads.paused());
      assert.equal(sent().length, 0);
      return;
    }
    assert.deepEqual(sent().map(call => call.body!.params.arguments), [{ service: "VIDEO", postId: "52" }]);
    assert.equal(reads.progress().investigated, 1);
    assert.equal(reads.report().reviewUnavailable, decision === "invalid" || decision === "budget");
    if (decision === "normalize") {
      assert.equal(compared.size, 1);
      assert.equal(reads.progress().state, "CHECKED");
      assert.equal(result.state, "MATCH");
    } else {
      assert.equal(reads.progress().state, "HOLD");
      assert.match(reads.report().warnings[0].message, /model/);
      assert.equal(result.state, "HOLD");
      if (decision !== "hold") assert.ok("plannerFailed" in result && result.plannerFailed);
    }
  });
});

test("B11: the last confirmed failure reaches the model even when the peer declined before dispatch", async t => {
  for (const code of ["EMPTY", "DENIED", "UNSUPPORTED", "LOOKUP_FAILED"]) await t.test(code, async t => {
    const { allow, step, messages, sent, reads } = await open(t, { publicGoals: ["INTIMATE"],
      addresses: [urls[0]],
      intercept: async (call, send) => call.phase === "tools/call" ?
        received(video + "/mcp", { jsonrpc: "2.0", id: call.body!.id,
          result: { structuredContent: { code }, isError: code === "LOOKUP_FAILED" } }) : send(),
      provider({ choices, target }) {
        if (target) return code === "UNSUPPORTED" ? null : partnerRead(target);
        return choices ? choices[0] : { reply: "finish" };
      },
    });
    allow("VIDEO");
    const result = await step();
    assert.deepEqual(messages[2], { status: code, count: 0, history: [{ site: "VIDEO", status: code, count: 0 }] });
    assert.equal(sent().length, code === "UNSUPPORTED" ? 0 : 1);
    assert.ok("finishProposed" in result && result.finishProposed);
    assert.equal(reads.progress().state, "HOLD");
    assert.deepEqual(reads.progress().unchecked, [{ site: "VIDEO", reason: code }]);
  });
});

test("B11: a newer catalog revision makes a stale direct result CHANGED, never a made-up candidate", async t => {
  const { reads, step, messages, sent } = await open(t, { publicGoals: ["INTIMATE"],
    addresses: [urls[0]],
    intercept: async (call, send) => {
      const reply = await send();
      if (call.body?.params?.name !== "list_public_posts") return reply;
      const data = await reply.json();
      for (const post of data.result.structuredContent.posts) if (post.postId === "51") post.version = 2;
      return received(reply.url, data);
    },
    provider({ choices, target, status }) {
      if (target) return partnerRead(target);
      return choices ? choices[0] : status === "CHANGED" ? { reply: "hold" } : null;
    },
  });
  assert.ok(reads.approve("VIDEO", video, explore));
  assert.equal((await reads.list("VIDEO")).state, "MATCH");
  assert.deepEqual(messages, []);
  assert.equal((await step()).state, "HOLD");
  assert.deepEqual(messages.at(-1), { status: "CHANGED", count: 0, history: [{ site: "VIDEO", status: "CHANGED", count: 0 }] });
  assert.deepEqual(sent().map(call => call.body!.params.name), ["list_public_posts", "get_post_public"]);
  assert.equal(reads.report().evidence, 0);
  assert.ok(reads.progress().unchecked.some(item => item.reason === "CHANGED"));
});

test("B11: an ambiguous transport never becomes a model observation or retry", async t => {
  const { allow, step, messages, sent, reads } = await open(t, { publicGoals: ["INTIMATE"],
    addresses: [urls[0]],
    intercept: async (call, send) => {
      const response = await send();
      if (call.phase === "tools/call") throw new Error("response lost");
      return response;
    },
    provider: ({ target, choices }) => target ? partnerRead(target) : choices[0],
  });
  allow("VIDEO");
  assert.equal((await step()).state, "HOLD");
  assert.equal((await step()).state, "HOLD");
  assert.equal(messages.length, 2);
  assert.equal(sent().length, 1);
  assert.equal(reads.report().evidence, 0);
});

test("a refused final assessment leaves the mandatory local queue executable with no model budget", async t => {
  const config = localLimits();
  config.limits.agent = config.maximum.agent = 3;
  const { reads, step, allow, messages, desk } = await open(t, { publicGoals: ["INTIMATE"],
    addresses: [urls[0]], config,
    provider: ({ choices, target }) => target ? partnerRead(target) : choices?.[0] ?? { reply: "hold" },
  });
  const compared = copyFixture(t);
  allow("VIDEO");
  desk.request("COPY", { consented: true, source: "COPY", material: "original" });
  await step();
  assert.equal(reads.progress().state, "REPLAN");
  assert.equal((await step()).state, "CHECKED_LOCAL");
  assert.equal(compared.size, 1);
  assert.equal(reads.progress().state, "HOLD");
  assert.equal(messages.length, 3);
  assert.equal(reads.report().used.agent, 3);
});

test("a listed impersonation asks for its own operator and never reuses a general denial", async t => {
  const { reads, desk } = await open(t, { addresses: [], impersonation: true, config: settings(12, 25),
    statement: { id:"S", revision:1, targets:[], identity:"Gaon Workshop", unauthorized:true, otherOperator:true } });
  assert.ok(reads.approve("SOCIAL", social, explore));
  for (let i=0;i<20;i++) {
    const state = reads.progress().state;
    if (state === "CONTINUE") await reads.resume(reads.continuation()!);
    else if (state === "REPLAN") await reads.step(async data => data.details?.at(-1) ?? assert.fail("no model-selected pages"));
    else break;
  }
  const book = draftBook(desk, {preview:async()=>assert.fail(), refresh:async()=>assert.fail()});
  const pending = book.review().list;
  assert.ok(pending.length > 0);
  for (const item of pending) {
    assert.ok(desk.reviewBio(item.ref));
    assert.equal(item.reasonCode,"DRAFT_NOT_READY");
    assert.deepEqual(item.questions,[]);
    assert.ok(!("qualified" in desk.evidence(item.ref)));
  }
  const life = new AbortController();
  for (const ref of reads.view().publicRefs) {
    assert.ok(!desk.formSource(ref)?.askOperator);
    const bio = desk.reviewBio(ref);
    if (bio?.profile === "official account of [identity].") bio.confirm(life.signal);
  }
  const sources = reads.view().publicRefs.map(ref=>desk.formSource(ref)).filter(x=>!!x);
  const asked = sources.filter(s=>s.askOperator);
  assert.ok(asked.length > 0);
  assert.ok(sources.some(s=>!s.askOperator));
  const {assess} = await import("../drafting/facts.ts");
  for (const source of asked) {
    const {candidate:ref,version} = source.row;
    assert.deepEqual(assess(desk,source,{}).questions,["operator"]);
    assert.deepEqual(assess(desk,source,{operator:false}).reasons,[]);
    assert.deepEqual(assess(desk,source,{operator:true}).reasons,["IMPERSONATION"]);
    assert.ok(!("qualified" in desk.evidence(ref,{operator:{ref,version:version+1}})));
    for(const other of sources.filter(s=>s!==source))
      assert.ok(!("qualified" in desk.evidence(other.row.candidate,{operator:{ref,version}})));
    assert.ok(!("qualified" in desk.evidence(ref)));
  }
});

test("10 live session goals and current check states reach Planner after a real public read", async t=>{
  const session=createChatSession({configureModel:connectRouter({defaultAvailable:true,direct:true}),
    runAgent:async()=>({reply:"ok",suggestions:["SYNTHETIC"]})});
  await session.saveSettings({mode:"BYOK",provider:"https://model.example/v1",model:"demo"},"fixture");
  assert.ok(await session.send("private-story",()=>{}));
  const {desk,reads,allow,perform,clues,sent}=await open(t,{addresses:urls.slice(0,2)});
  allow("VIDEO");
  assert.equal((await perform(clues("VIDEO")[0])).state,"MATCH");
  const original=desk.plannerView;
  let state="CHECKED";
  t.mock.method(desk,"plannerView",(budget:Parameters<typeof original>[0])=>{
    const base=original(budget);
    return {...base,checks:[{candidateRef:base.publicRefs[0],kind:"COPY",status:state}]};
  });
  const inputs:Record<string,unknown>[]=[];
  const agent=caseModel(desk.network!,{publicGoals:session.publicGoals,showState:()=>assert.fail(),
    askForLookup:async messages=>{
      inputs.push(JSON.parse(messages[1].content));
      return {reply:'{"reply":"hold"}'};
    }},()=>{});
  for(const next of ["CHECKED","HOLD","NO_CONSENT"]){
    state=next;
    assert.deepEqual(await agent.choose(reads.view(),new AbortController().signal),{hold:true});
    const data=inputs.at(-1)!;
    assert.deepEqual(data.goals,["SYNTHETIC"]);
    assert.deepEqual(data.evidence,[{site:"VIDEO",checks:[{kind:"COPY",status:next==="NO_CONSENT"?"UNAVAILABLE":next}]}]);
    assert.doesNotMatch(JSON.stringify(data),/private-story|NCII|NO_CONSENT|candidateRef/);
  }
  assert.equal(sent().length,1);
});

test("11 one authorized account or address is evaluated and leaves all required local checks",async t=>{
  for(const account of [true,false]) await t.test(account?"account":"post",async t=>{
    const compared=copyFixture(t);
    const {reads,desk,step,allow,messages,sent}=await open(t,{publicGoals:["INTIMATE"],
      addresses:account?[]:[urls[0]],aliases:account?["demo"]:[],
      provider:({choices,target})=>choices?{choice:1}:target?
        ("alias" in target?{action:"lookup_profile",args:target}:partnerRead(target)):{delegate:"Normalizer"}
    });
    assert.equal(reads.view().clues.length,0);
    assert.equal(sent().length,0);
    allow("VIDEO");
    desk.request("COPY",{consented:true,source:"COPY",material:"original"});
    await step();
    assert.equal(messages[0].choices.length,1);
    assert.equal(messages[0].choices[0].clue,account?"ACCOUNT":"URL");
    assert.equal(sent().length,1);
    const count=reads.view().publicRefs.length;
    assert.ok(count>0);
    assert.equal(reads.progress().state,"CHECKED");
    assert.equal(compared.size,count);
    assert.equal(sent().length,1);
  });
});

test("12 Planner detail choice is the actual post read, with no cursor or failed attempt replay",async t=>{
  for(const mode of ["first","second","unknown","refused","stale","hold"])await t.test(mode,async t=>{
    const {reads,desk,step,sent,messages}=await open(t,{addresses:[],impersonation:true,
      intercept:async(call,send)=>{
        if(call.body?.params?.name!=="get_post_public") return send();
        if(mode==="unknown") throw Error("uncertain");
        if(mode==="refused")return received(video+"/mcp",{jsonrpc:"2.0",id:call.body!.id,
          result:{structuredContent:{code:"DENIED"},isError:false}});
        return send();
      },
      provider:({details,target})=>{
        if(target) return partnerRead(target);
        if(details){
          if(mode==="hold")return {reply:"hold"};
          if(mode==="stale")reads.withdraw("VIDEO");
          return {choice:details.findIndex((item:any)=>item.checks.some((c:any)=>c.status==="HOLD"))+1};
        }
        return {delegate:"Normalizer"};
      }});
    reads.approve("VIDEO",video,explore);
    await step();
    assert.equal(messages.length,0);
    const original=desk.identityLookups;
    const pair=original().slice(0,2);
    assert.equal(pair.length,2);
    const chosen=pair[mode==="first"?0:1].candidateRef;
    const post=desk.candidate(chosen)!.key[3];
    t.mock.method(desk,"identityLookups",()=>original().filter(a=>pair.some(b=>a.candidateRef===b.candidateRef)));
    const base=desk.plannerView;
    t.mock.method(desk,"plannerView",(budget:Parameters<typeof base>[0])=>({...base(budget),
      checks:pair.map(p=>({candidateRef:p.candidateRef,kind:"COPY",status:p.candidateRef===chosen?"HOLD":"CHECKED"}))}));
    await step();
    const calls=()=>sent().filter(c=>c.body?.params?.name==="get_post_public").map(c=>c.body!.params.arguments.postId);
    assert.deepEqual(calls(),mode==="stale"||mode==="hold"?[]:[post]);
    assert.equal(messages[0].details.length,2);
    if(mode==="hold")assert.ok(reads.paused());
    assert.doesNotMatch(JSON.stringify(messages[0]),/cursor|session|postId|candidateRef|grant/);
    if(mode==="unknown"||mode==="refused"){
      await step();
      assert.equal(calls().filter(p=>p===post).length,1);
      if(mode==="unknown")assert.equal(calls().length,1);
    }
  });
});

test("12 Planner receives no details after the catalog exhausts remote quota",async t=>{
  const {reads,step,sent,messages}=await open(t,{addresses:[],impersonation:true,config:settings(6),
    provider:()=>assert.fail("no details at zero")});
  reads.approve("VIDEO",video,explore);
  await step();
  assert.equal(reads.report().remaining,0);
  await step();
  assert.equal(messages.length,0);
  assert.equal(sent().length,1);
  assert.equal(reads.progress().state,"HOLD");
});

test("12 Planner sees confirmed denial and switches to a different authorized detail site",async t=>{
  const {reads,step,sent,messages}=await open(t,{addresses:[],impersonation:true,
    intercept:async(call,send)=>call.site==="VIDEO"&&call.body?.params?.name==="get_post_public"?
      received(video+"/mcp",{jsonrpc:"2.0",id:call.body!.id,result:{structuredContent:{code:"DENIED"},isError:false}}):send(),
    provider:({details,target,history})=>{
      if(target)return partnerRead(target);
      if(!details)return {delegate:"Normalizer"};
      const site=history.some((row:any)=>row.status==="DENIED")?"SOCIAL":"VIDEO";
      return {choice:1+details.findIndex((row:any)=>row.site===site)};
    }});
  for(const site of ["VIDEO","SOCIAL"] as const)reads.approve(site,siteOrigin(site),explore);
  await step();await step();
  assert.equal(messages.length,0);
  await step();await step();
  assert.deepEqual(sent().filter(c=>c.body?.params.name==="get_post_public").map(c=>c.site),["VIDEO","SOCIAL"]);
});

test("13 same total distinguishes independent confirmation from a superseded post",async t=>{
  for(const mode of ["independent","changed","changed-normalize"])await t.test(mode,async t=>{
    const changed=mode!=="independent";
    const {reads,messages,step,sent}=await open(t,{publicGoals:["INTIMATE"],
      addresses:changed?[urls[0],urls[1],video+"/VIDEO/24"]:[urls[0]],aliases:changed?[]:["demo"],
      intercept:async(call,send)=>{
        const response=await send();
        if(call.body?.params?.name!=="list_public_posts")return response;
        const data=await response.json();
        for(const post of data.result.structuredContent.posts)if(post.postId==="51")post.version=2;
        return received(response.url,data);
      },
      provider:({choices,target,history,overlap})=>{
        if(choices)return {choice:1};
        if(target)return "alias" in target?{action:"lookup_profile",args:target}:partnerRead(target);
        return overlap?.length||mode==="changed-normalize"?{delegate:"Normalizer"}:{reply:"hold"};
      }});
    reads.approve("VIDEO",video,changed?explore:consent);
    if(changed)await reads.list("VIDEO");
    for(let i=0;i<(changed?3:2);i++)await step();
    const summary=messages.at(-1)!;
    assert.equal(summary.count,2);
    assert.equal(summary.status,"MATCH");
    assert.deepEqual(summary.overlap,changed?undefined:[[1,2]]);
    assert.equal(summary.history.some((r:any)=>r.status==="CHANGED"),changed);
    assert.equal(reads.progress().state==="HOLD",changed);
    if(changed)assert.ok(reads.progress().unchecked.some(item=>item.reason==="CHANGED"));
    assert.equal(sent().length,changed?4:2);
    assert.doesNotMatch(JSON.stringify(summary),/candidateRef|alias|postId|version|session|grant|demo/);
  });
});

test("14 discovery finish with candidates keeps local checks, gaps and the case available",async t=>{
  for(const mode of ["ready","pending","missing","normalize"])await t.test(mode,async t=>{
    const {reads,desk,step,sent,allow,messages}=await open(t,{publicGoals:["INTIMATE"],addresses:[urls[0]],
      provider:({choices,target})=>choices?{choice:1}:target?partnerRead(target):
        mode==="normalize"?{delegate:"Normalizer"}:{reply:"finish"}});
    const compared=mode==="missing"?new Set<string>():copyFixture(t);
    allow("VIDEO");
    if(mode!=="ready")desk.request("COPY",{consented:true,source:"COPY",material:"original"});
    const result=await step();
    assert.equal("plannerFailed" in result,false);
    assert.equal(reads.report().reviewUnavailable,false);
    assert.equal("finishProposed" in result,mode!=="normalize");
    assert.equal(sent().length,1);
    assert.equal(messages.length,3);
    assert.equal(reads.progress().investigated,1);
    assert.equal(desk.formRefs().length,1);
    assert.ok(desk.access("VIDEO"));
    assert.equal(compared.size,mode==="pending"||mode==="normalize"?1:0);
    if(mode==="missing"){
      assert.equal(reads.progress().state,"HOLD");
      assert.ok(reads.progress().skipped.length);
    }else assert.equal(reads.progress().state,"CHECKED");
  });
});

test("14 discovery finish preserves completed checks without repeating earlier comparisons",async t=>{
  const {desk,reads,allow,step,sent}=await open(t,{publicGoals:["INTIMATE"],addresses:[urls[0]],aliases:["demo"],
    provider:({choices,target})=>choices?{choice:1}:target?
      ("alias" in target?{action:"lookup_profile",args:target}:partnerRead(target)):{reply:"finish"}});
  const calls:string[]=[];
  const compared=copyFixture(t,ref=>calls.push(ref));
  allow("VIDEO");
  desk.request("COPY",{consented:true,source:"COPY",material:"original"});
  await step();
  for(const ref of reads.view().publicRefs)await reads.match({kind:"COPY",candidateRef:ref});
  const previous=compared.size;
  assert.ok(previous>0);
  const result=await step();
  assert.ok("finishProposed" in result);
  assert.equal(sent().length,2);
  assert.equal(reads.progress().state,"CHECKED");
  assert.equal(reads.progress().performed.length,2);
  assert.equal(compared.size,2);
  assert.equal(calls.length,2);
  assert.equal(reads.report().reviewUnavailable,false);
});

for (const mode of ["url","page","pageSpent","details","withdraw","spent","done"]) test("30 finish and explicit return "+mode, async t=>{
  const config=mode==="pageSpent"?settings(6):settings(24);
  if(mode==="spent") config.limits.agent=config.maximum.agent=4;
  const {reads,allow,clues,sent,desk}=await open(t,{config,impersonation:mode==="details"});
  if(mode==="done"||mode==="pageSpent"){copyFixture(t);desk.request("COPY",{consented:true,source:"COPY",material:"original"});}
  if(mode==="details"||mode.startsWith("page")) reads.approve("VIDEO",video,explore);
  else allow("VIDEO");
  if(mode==="details") assert.equal((await reads.list("VIDEO")).state,"MATCH");
  if(mode==="details") allow("SOCIAL");
  const [first,second]=clues(mode==="details"?"SOCIAL":"VIDEO");
  assert.equal((await reads.step(async()=>mode==="details"?{...first,type:"IMPERSONATION"}:first)).state,"MATCH");
  if(mode==="done") {
    assert.equal((await reads.run(reads.request(second))).state,"MATCH");
    const done=await reads.step(async()=>({finish:true}));
    assert.ok("finishProposed" in done);
    assert.equal(done.state,"CHECKED");
    assert.equal(reads.canResumeDiscovery(),false);
    assert.equal(reads.resumeDiscovery(),false);
    return;
  }
  const result=await reads.step(async()=>({finish:true}));
  assert.ok("finishProposed" in result);
  const report=reads.progress();
  console.log(mode,report.state,report.unchecked.map(x=>x.reason),report.skipped.map(x=>x.reason));
  assert.equal(report.state,"HOLD");
  assert.ok(report.unchecked.some(x=>x.reason===(mode.startsWith("page")?"LIST_PENDING":mode==="details"?"LIST_ONLY":"PENDING")));
  const count=sent().length;
  if(mode==="withdraw") reads.withdraw("VIDEO");
  const ok=mode!=="withdraw" && mode!=="spent" && mode!=="pageSpent";
  assert.equal(reads.canResumeDiscovery(),ok);
  assert.equal(reads.resumeDiscovery(),ok);
  assert.equal(sent().length,count);
  if(!ok)return;
  assert.deepEqual(reads.progress().unchecked,report.unchecked);
  assert.ok(!clues(mode==="details"?"SOCIAL":"VIDEO").some(c=>c.clueRef===first.clueRef));
  if(mode==="page") assert.equal((await reads.step()).state,"MATCH");
  else if(mode==="details"){
    const detail=desk.identityLookups()[0];
    assert.ok(detail);
    assert.equal((await reads.run(reads.request(detail)!)).state,"MATCH");
  } else assert.equal((await reads.step(async()=>second)).state,"MATCH");
  assert.equal(sent().length,count+1);
});

test("113 exclude one site mid-flight, keep its grant and the other site's work independently", async t => {
  const started=deferred(), finish=deferred();
  const {desk, reads, allow, clues, perform, sent}=await open(t,{
    intercept:async(call,send)=>{
      const response=await send();
      if(call.phase==="tools/call" && call.site==="VIDEO"){started.release();await finish.ready;}
      return response;
    }
  });
  assert.ok(allow("SOCIAL") && allow("VIDEO"));
  const first=desk.access("SOCIAL")!,second=desk.access("VIDEO")!;
  const clue=clues("VIDEO")[0], other=clues("SOCIAL")[0];
  const pending=perform(clue);
  await started.ready;
  try {
    const supported = "exclude" in reads;
    if (supported) assert.equal(reads.exclude("VIDEO"),true);
    assert.equal(sent()[0].init.signal?.aborted,true);
    assert.equal(second.signal.aborted,false);
    assert.equal(desk.access("VIDEO")?.signal,second.signal);
    assert.equal(desk.access("SOCIAL")?.signal,first.signal);
    assert.equal(reads.request(clue),undefined);
    assert.deepEqual(clues("VIDEO"),[]);
  } finally { finish.release(); }
  assert.equal((await pending).state,"DISCARDED");
  assert.equal(reads.view().candidates.some(row=>row.site==="VIDEO"),false);
  assert.equal(reads.view().history.some(row=>row.site==="VIDEO"),false);
  assert.equal(reads.progress().unchecked.some(row=>row.site==="VIDEO"),false);
  assert.equal((await perform(other)).state,"MATCH");
  assert.equal(reads.view().candidates.some(row=>row.site==="SOCIAL"),true);
  assert.equal(allow("VIDEO"),false);
  assert.deepEqual(sent().map(call=>call.site),["VIDEO","SOCIAL"]);
  reads.withdraw("VIDEO");
  assert.equal(second.signal.aborted,true);
  assert.equal(first.signal.aborted,false);
});

test("113 exclude a listing while paused, retain the other pause and bill the dispatched page",async t=>{
  const start=deferred(),end=deferred();
  const {reads,desk}=await open(t,{addresses:[],intercept:async(c,send)=>{
    const reply=await send();
    if(c.phase==="tools/call"){start.release();await end.ready;}
    return reply;
  }});
  assert.ok(reads.approve("VIDEO",video,explore));
  assert.ok(reads.approve("SOCIAL",social,explore));
  const original=desk.access("VIDEO")!, other=desk.access("SOCIAL")!;
  const page=reads.list("VIDEO");await start.ready;
  const prior=reads.pause()!;
  try {
    assert.ok(reads.exclude("VIDEO"));
    assert.equal(original.signal.aborted,false);
    assert.equal(original.workSignal.aborted,true);
    assert.equal(other.workSignal.aborted,false);
    assert.equal(reads.resumePaused(prior),false);
    assert.deepEqual(reads.paused()?.sites,["SOCIAL"]);
  } finally {end.release();}
  assert.equal((await page).state,"STOP");
  assert.equal(reads.view().publicRefs.length,0);
  assert.equal(reads.report().used.remote,6);
  reads.changeSettings();
  assert.ok(original.signal.aborted&&other.signal.aborted);
});

test("113 adding the site back needs a fresh plan action, rejects old work, and never auto-starts",async t=>{
  const {reads,desk,clues,allow,sent}=await open(t);
  assert.ok(allow("VIDEO"));
  const old=desk.access("VIDEO")!, previous=clues("VIDEO")[0];
  assert.ok(reads.exclude("VIDEO"));
  assert.equal(allow("VIDEO"),false);
  assert.equal(old.signal.aborted,false);
  assert.ok(reads.include("VIDEO"));
  assert.equal(reads.include("VIDEO"),false);
  assert.equal(desk.publicScope("VIDEO"),undefined);
  assert.deepEqual(clues("VIDEO"),[]);
  assert.ok(allow("VIDEO"));
  assert.notEqual(desk.access("VIDEO")?.signal,old.signal);
  assert.ok(old.signal.aborted);
  assert.equal(reads.request(previous),undefined);
  assert.equal(sent().length,0);
});
