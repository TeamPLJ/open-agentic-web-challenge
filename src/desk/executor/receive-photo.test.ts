import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { copyAdapter } from "../investigation/copy-adapter.ts";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { createSite } from "../../platform/server/site.ts";
import { socialMcp } from "../../platform/social-mcp/server.ts";
import { videoMcp } from "../../platform/video-mcp/server.ts";
import { allowedImage } from "../../platform/compare/contracts.ts";
import type { Site } from "../../platform/common.ts";
import { siteOrigin, createPublicLookup } from "./public-lookup.ts";
import { createReadLedger, localLimits } from "./read-ledger.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import { Device, type DeviceModule, type LocalScope, type Receipt } from "../investigation/device.ts";
import type { ImageResult, PhotoModule } from "../investigation/photographs.ts";
import { issueGrant } from "../grants/issue-grant.ts";

const deskOrigin = "https://desk.example";
const account = { site: "SOCIAL", alias: "tide", own: false, allowed: false, takenOver: false };
const statement = { id: "statement", revision: 1, targets: ["PHOTO/19"], exceptions: [], private: true,
  accounts: [account], denied: true, copies: { material: "source", sites: ["SOCIAL"], denied: true } };
const location = { service: "PHOTO", postId: "17", version: 2 } as const;
const operator = { identity: "OPERATOR", epoch: 1 } as const;
const copy = { consented: true, source: "COPY", material: "source" } as const;
const face = { consented: true, source: "SELF", material: "selfies", direct: true } as const;
const hold = { state: "HOLD" };

let ports = 4810;
async function launch(t: TestContext, site: Site) {
  for (let attempt = 0; attempt < 24; attempt++) {
    const port = ports++;
    const app = createSite(site, port, deskOrigin, site === "SOCIAL" ? socialMcp : videoMcp);
    try {
      app.server.listen(port, "127.0.0.1");
      await once(app.server, "listening");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EADDRINUSE") continue;
      throw e;
    }
    t.after(() => { app.server.close(); app.disconnect(); });
    const { origin, db } = app.ctx;
    const local = origin + "/local/" + port;
    const reply = await fetch(local + "/session", { method: "POST", headers: { origin } });
    const cookie = reply.headers.get("set-cookie")!.split(";")[0];
    const permission = await fetch(local + "/compare-scope", { method: "POST",
      headers: { origin, cookie, "Content-Type": "application/json" }, body: JSON.stringify({ epoch: 1, consented: true }) });
    assert.equal(permission.status, 200);
    const scope = await permission.json() as { scope: string; expiresAt: number };
    const viewReply = await fetch(local + "/demo-view", { method: "POST",
      headers: { origin, cookie, "Content-Type": "application/json" }, body: JSON.stringify({ epoch: 1, consented: true }) });
    assert.equal(viewReply.status, 200);
    const demo = await viewReply.json() as { view: string; expiresAt: number };
    return { origin, db, scope, view: { ...demo, site, origin: siteOrigin(site) } };
  }
  throw Error("no free site port");
}

type Change = (path: string, response: Response) => Promise<Response>;
type Settings = { finishReview?:boolean; site?: Site; both?: boolean; seconds?: number; limit?: number; max?: number; match?: (bytes: Uint8Array) => Promise<ImageResult>;
  inspect?: Change; same?: boolean; badScope?: boolean; noLocation?: boolean; unprepared?: boolean; noAgent?: boolean };

async function scene(t: TestContext, options: Settings = {}) {
  const site = options.site ?? "SOCIAL";
  const local = await launch(t, site);
  const frame = options.both && site === "SOCIAL" ? await launch(t, "VIDEO") : undefined;
  const { db } = local;
  const native = globalThis.fetch;
  const origin = siteOrigin(site);
  const traffic: { path: string; args: Record<string, unknown> }[] = [];
  const buffers: Uint8Array[] = [];
  const invalid: string[] = [];
  const counts = { face: 0, copy: 0, combined: 0, dispose: 0, model: 0 };
  const session = { site, origin, expires: Date.now() + 180_000, tab: "tab", session: "s", account: "a",
    space: 1, caseId: "case", person: "adult" };
  const url = origin + (site === "VIDEO" ? "/VIDEO/51" : "/PHOTO/17");
  const frameSession = { ...session, site: "VIDEO" as const, origin: siteOrigin("VIDEO"), session: "frame" };
  const context = (key: Site) => frame && key === "VIDEO" ? frameSession : session;
  const server = (key: Site) => frame && key === "VIDEO" ? frame : local;
  const desk = startInvestigation({ ...session, type: "NCII", types: ["NCII"], region: "US", intimate: true,
    subject: "SELF_ADULT", statement, addresses: options.noLocation ? [] : [url] }, context);
  assert.ok("authorize" in desk);
  const config = localLimits();
  if (options.noAgent) config.limits.agent = config.maximum.agent = 0;
  config.limits.remote = options.limit ?? 40;
  config.maximum.remote = options.max ?? 48;
  config.add.remote = 1;
  if (options.seconds) config.limits.seconds = options.seconds;
  const ledger = createReadLedger(config);
  const q = createPublicLookup(desk, { ledger, review: options.finishReview ? async () => "FINISH" : undefined, propose: async ({ target }) => {
    counts.model++;
    return { action: "get_post_public", args: target };
  }, demoView: key => server(key).view, photoScope: key => ({ ...context(key), ...server(key).scope,
    grant: options.badScope ? "different" : desk.access(key)?.grant.grant ?? "" }) });
  t.after(() => { q.finish("STOP"); });
  const choice = options.noLocation ? { lookup: true, scope: "LIST", explore: true } as const :
    { lookup: true, scope: "TARGETS" } as const;
  assert.ok(q.approve(site, origin, choice));

  // Replace only the transport mapping. MCP and both comparison routes use the live catalog.
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const target = new URL(url);
    const path = target.pathname;
    const peer = target.origin === origin ? local : target.origin === frameSession.origin ? frame : undefined;
    if (!peer || target.search || target.hash) { invalid.push("destination"); throw Error(); }
    const picture = path === "/compare/ticket" || path === "/compare/image";
    const post = picture || path === "/mcp";
    if (init.method !== (post ? "POST" : "GET") || init.cache !== (post ? "default" : "no-store") ||
        init.credentials !== "omit" || init.referrerPolicy !== "no-referrer" ||
        init.redirect !== (picture ? "error" : "manual")) invalid.push("policy");
    const headers = new Headers(init.headers);
    if (headers.get("Cache-Control") !== (post ? "no-store" : null) ||
        headers.has("cookie") || headers.get("x-demo-view") !== (path === "/mcp" ? peer.view.view : null) ||
        headers.get("x-compare-scope") !== (picture ? peer.scope.scope : null)) invalid.push("header");
    headers.set("Origin", deskOrigin);
    const args = JSON.parse(String(init.body ?? "{}"));
    traffic.push({ path, args });
    const raw = await native(peer.origin + path, { ...init, headers });
    if (post && raw.headers.get("Cache-Control") !== "no-store") invalid.push("response cache");
    let reply = raw;
    if (path.endsWith(".network.json")) {
      const data = await raw.json();
      data.tools[0].tools[0].url = target.origin + "/mcp";
      reply = Response.json(data);
    }
    Object.defineProperty(reply, "url", { value: url, configurable: true });
    return options.inspect && peer === local ? options.inspect(path, reply) : reply;
  });
  let revision = 1;
  const device: DeviceModule = {
    current(scope: LocalScope): Receipt {
      const hash = scope.kind === "COPY";
      const module = hash ? "HASH" : "FACE";
      return { scope, revision, expiresAt: session.expires, evaluation: { ready: true, modelVersion: "v", module },
        reference: { module, released: true, allowed: true, consented: true, ready: true, modelVersion: "v", installed: "v",
          ...(hash ? { ref: "hash-ref", purpose: "HASH", source: "COPY" } :
            { ref: "self-ref", purpose: "FACE_PAST", source: "SELF", faces: 1,
              case_id: "1234567890abcdef", from_records: 2, expires_in: 60 }) } };
    },
    compare: async () => { counts.combined++; throw Error("combined comparison forbidden"); },
    destroy: () => { counts.dispose++; },
    photos: {
      async compareCopy(bytes) {
        buffers.push(bytes);
        counts.copy++;
        if (!allowedImage(bytes, "SMALL")) invalid.push("copy quality");
        return options.match ? options.match(bytes) : { verdict: "MATCH", basis: "sscd", performed: ["pdq", "sscd"] };
      },
      async compareFaces(bytes) {
        buffers.push(bytes);
        counts.face++;
        return options.match ? options.match(bytes) : { verdict: "NO_FACE", performed: ["face"] };
      },
      async identical() { return options.same === true; },
    } satisfies PhotoModule,
  };
  if (!options.unprepared) t.mock.method(Device.prototype, "installed", () => device);
  t.after(() => {
    assert.deepEqual(invalid, []);
    assert.ok(buffers.every(b => b.every(value => !value)), "all buffers are cleared");
    assert.equal(counts.combined, 0);
    assert.doesNotMatch(JSON.stringify([q.view(), q.report(), q.progress()]), /cmp_|img_|hash-ref|self-ref|1234567890abcdef/);
  });
  const list = () => q.list(site, 2);
  const one = async () => {
    const item = q.view().clues[0];
    const result = await q.run(q.request({ site, clue: "URL", clueRef: item.clueRef, type: "NCII" }));
    assert.ok("rows" in result && result.rows?.length === 1);
    return result.rows[0].candidate;
  };
  const pictures = () => traffic.filter(event => event.path.startsWith("/compare/"));
  const match = (candidateRef: string, kind: "COPY" | "FACE_PAST" = "COPY") => q.match({ kind, candidateRef });
  return { desk, db, session, q, ledger, counts, one, list, match, pictures, buffers, traffic, replace: () => revision++,
    expireScope: () => { local.scope.expiresAt = Date.now(); } };
}

test("a device clock behind or ahead of the site still uses a fresh ticket", async t => {
  // A ticket from the future is a slow device clock. One already in the past is a fast clock.
  for (const shift of [50, 60_000, -60_000]) await t.test(String(shift), async t => {
    const { desk, counts, one, match, pictures } = await scene(t, { inspect: async (path, reply) => {
      if (path !== "/compare/ticket") return reply;
      const data = await reply.json();
      const shifted = Response.json({ ...data, expiresAt: data.expiresAt + shift }, { headers: { "Cache-Control": "no-store" } });
      Object.defineProperty(shifted, "url", { value: reply.url });
      return shifted;
    } });
    const ref = await one();
    desk.request("COPY", copy);
    assert.equal(await match(ref), "MATCH");
    assert.equal(counts.copy, 1);
    assert.equal(pictures().length, 2);
  });
});

test("a known local photo change discards the reply without stopping the other site", async t => {
  for (const mode of ["ticket", "image", "material", "stream", "uncertain"]) await t.test(mode, async t => {
    const { desk, q, match, counts, expireScope, replace } = await scene(t, { both: true, noLocation: true,
      inspect: async (path, reply) => {
        if (path === "/compare/ticket" && mode === "ticket") expireScope();
        if (path !== "/compare/image") return reply;
        if (mode === "material") replace();
        if (mode === "image") expireScope();
        if (mode === "stream") {
          const reader = reply.body!.getReader();
          t.mock.method(reply.body!, "getReader", () => {
            expireScope();
            return reader;
          });
        }
        if (mode !== "uncertain") return reply;
        const unavailable = new Response(null, { status: 503 });
        Object.defineProperty(unavailable, "url", { value: reply.url });
        return unavailable;
      } });
    assert.ok(q.approve("VIDEO", siteOrigin("VIDEO"), { lookup: true, scope: "LIST", explore: true }));
    desk.request("COPY", copy);
    await q.list("SOCIAL");
    const ref = q.view().publicRefs[0];
    assert.equal(await match(ref), undefined);
    assert.deepEqual(desk.evidence(ref), hold);
    assert.equal(counts.copy, 0);
    if (mode === "uncertain") {
      assert.equal((await q.list("VIDEO")).state, "STOP");
      return;
    }
    assert.equal((await q.list("VIDEO")).state, "MATCH");
    const next = q.view().publicRefs.find(id => desk.candidate(id)?.key[1] === "VIDEO")!;
    assert.equal(await match(next), "MATCH");
    assert.equal(counts.copy, 1);
  });
});

for (const site of ["SOCIAL", "VIDEO"] as const) test(site + " exact location → ticket → image → K04 → recheck", async t => {
  const { desk, q, counts, one, match, pictures, traffic, buffers } = await scene(t, { site });
  const ref = await one();
  assert.equal(await match(ref), undefined);
  assert.equal(pictures().length, 0);
  desk.request("COPY", copy);
  assert.equal(await match(ref), "MATCH");
  assert.equal(q.report().used.remote, 9);
  assert.equal(traffic.length, 9);
  assert.equal(counts.copy, 1);
  assert.equal(counts.face, 0);
  assert.equal(counts.model, 1);
  const [ticket, image] = pictures();
  assert.deepEqual(Object.keys(ticket.args).sort(), ["postId", "purpose", "quality", "service", "version"]);
  assert.deepEqual(Object.keys(image.args), ["ticket"]);
  assert.equal(ticket.args.postId, site === "SOCIAL" ? "17" : "51");
  assert.ok(buffers[0].every(value => !value));
  assert.deepEqual(q.progress().performed[0].finding,
    { code: "MATCH", signal: "PHOTO_SIMILAR", basis: "sscd", recheck: false });
  assert.deepEqual(desk.evidence(ref), hold);
  assert.equal(await match(ref), "MATCH");
  assert.equal(traffic.length, 9);
  assert.equal((await q.list(site)).state, "STOP");
  desk.revoke("COPY");
  assert.equal(q.progress().performed.length, 0);
  assert.ok(desk.candidate(ref));
});

test("only independently verified material permits D09 reuse. All approvals expire with the link", async t => {
  const { desk, db, one, match, replace, session } = await scene(t, { same: true });
  const ref = await one();
  desk.request("COPY", copy);
  await match(ref);
  const evidence = desk.evidence(ref);
  assert.ok("qualified" in evidence);
  assert.deepEqual(evidence.reasons, ["NCII"]);
  const grant = issueGrant({ caseId: session.caseId, grant: "one", account: session.account, session: session.session,
    sites: ["SOCIAL"], purposes: ["REPORT"], consents: { report: true } });
  const preview = () => db.preview(location).previewRef;
  const result = desk.prepare(ref, "NCII", preview()!, () => grant, preview);
  assert.ok("purpose" in result && result.purpose === "REPORT");
  let revoked = 0;
  desk.onDiscard(ref, 2, () => revoked++);
  assert.ok(desk.reviseStatement({ ...statement, exceptions: ["PHOTO/17"], revision: 2 }));
  assert.equal(revoked, 1);
  assert.deepEqual(desk.evidence(ref), hold);
  assert.equal(desk.reviseStatement(statement), false);
  await match(ref);
  assert.deepEqual(desk.evidence(ref), hold);
  assert.ok(desk.reviseStatement({ ...statement, revision: 3 }));
  await match(ref);
  assert.ok("qualified" in desk.evidence(ref));
  replace();
  assert.deepEqual(desk.evidence(ref), hold);
});

test("pause before issue, before receipt and after processing. A double click never replays the previous stage", async t => {
  const { desk, q, one, match, pictures, counts, buffers } = await scene(t, { limit: 6, max: 9 });
  const ref = await one();
  desk.request("COPY", copy);
  for (const [i, phase] of ["photo permission", "photo", "verify post"].entries()) {
    assert.equal(q.progress().state, "CONTINUE");
    const offer = q.continuation()!;
    assert.equal(offer.next, phase);
    assert.equal(pictures().length, i);
    assert.equal(q.report().used.remote, 6 + i);
    assert.equal(q.finish("VIEW").state, "HOLD");
    const resumed = await q.resume(offer);
    assert.equal(resumed.state, "REPLAN");
    assert.equal((await q.resume(offer)).state, "STOP");
    await Promise.all([match(ref), match(ref)]);
    assert.ok(buffers.every(b => b.every(v => !v)));
  }
  assert.equal(counts.copy, 1);
  assert.equal(q.report().used.remote, 9);
  assert.equal(q.progress().state, "CHECKED");
});

test("listed posts, including the lowest-ranked later page, are examined once without exposing a cursor to the model", async t => {
  let examined = 0;
  const { desk, q, counts, list, pictures, traffic } = await scene(t, { noLocation: true, match: async () => {
    examined++;
    return examined === 6 ? { verdict: "MATCH", performed: ["pdq"], basis: "pdq" } :
      { verdict: "NO_MATCH", performed: ["pdq", "sscd"] };
  } });
  desk.request("COPY", copy);
  assert.equal((await list()).state, "MATCH");
  const started = performance.now();
  let first = -1;
  for (let n = 0; q.progress().state === "REPLAN" && n < 24; n++) {
    await q.step(); // No provider chosen or authorized for this investigation.
    if (first < 0 && q.progress().performed.some(item => item.result === "MATCH")) first = performance.now() - started;
  }
  const total = performance.now() - started;
  assert.ok(first >= 0 && first <= total);
  t.diagnostic("site fixtures, K04 test adapter: first candidate " + first.toFixed(1) +
    " ms, full scan " + total.toFixed(1) + " ms, 7/7 examined");
  assert.equal(q.progress().state, "CHECKED");
  assert.equal(q.progress().performed.length, 7);
  assert.equal(q.progress().performed.filter(item => item.result === "MATCH").length, 1);
  assert.equal(counts.copy, 7);
  assert.equal(counts.face + counts.model, 0);
  assert.equal(pictures().length, 14);
  assert.equal(traffic.length, 5 + 4 + 7 * 3);
  assert.equal(q.report().used.remote, traffic.length);
  assert.equal(q.report().decisions.filter(d => d.sent).length, traffic.length);
});

test("late responses, replaced photos, changed authority and missing K modules do not create evidence", async t => {
  for (const mode of ["no-core", "invalid", "withdraw", "revoke", "replace", "settings", "session", "private",
    "delete", "revise", "cancel", "after-image", "switch-material"]) await t.test(mode, async t => {
    const { desk, q, db, counts, match, one, session, replace, pictures } = await scene(t, {
      same: true, unprepared: mode === "no-core", badScope: mode === "invalid",
      inspect: async (path, reply) => {
        if (path === "/compare/ticket") {
          if (mode === "private") db.moderate(operator, location, "PRIVATE");
          if (mode === "replace") replace();
          if (mode === "session") session.session = "B";
          if (mode === "settings") q.changeSettings();
        }
        if (path === "/compare/image") {
          if (mode === "withdraw") q.withdraw("SOCIAL");
          if (mode === "revoke") desk.revoke("COPY");
          if (mode === "cancel") q.finish("STOP");
          if (mode === "delete") db.moderate(operator, location, "DELETE");
          if (mode === "switch-material") desk.request("COPY", { ...copy, material: "different" });
        }
        return reply;
      },
      match: async () => {
        if (mode === "revise") db.moderate(operator, location, "REVISE");
        if (mode === "after-image") desk.revoke("COPY");
        return { verdict: "MATCH", basis: "pdq", performed: ["pdq"] };
      },
    });
    const ref = await one();
    desk.request("COPY", copy);
    assert.equal(await match(ref), undefined);
    assert.equal(q.progress().performed.length, 0);
    assert.deepEqual(desk.evidence(ref), hold);
    if (mode === "no-core" || mode === "invalid") assert.equal(pictures().length, 0);
    if (!["delete", "revise", "after-image"].includes(mode)) assert.equal(counts.copy, 0);
    if (mode === "revise") assert.equal(desk.candidate(ref)?.version, 3);
    if (mode === "private" || mode === "delete") assert.equal(desk.candidate(ref), undefined);
  });
});

test("only an explicit quality problem permits a second, separately ticketed face check", async t => {
  for (const mode of ["low-quality", "no-face", "one", "two", "side", "no-match", "error", "throws"]) await t.test(mode, async t => {
    let run = 0;
    const { desk, q, one, match, counts, pictures } = await scene(t, { match: async () => {
      run++;
      if (mode === "throws") throw Error("private");
      if (mode === "error") return { verdict: "ERROR", performed: ["face"] };
      if (mode === "no-match") return { verdict: "NO_MATCH", performed: ["face"] };
      if (mode === "no-face") return { verdict: "NO_FACE", performed: ["face"] };
      if (mode === "low-quality" && run === 1) return { verdict: "NO_FACE", performed: ["face"], retry: "SMALL_FACE" };
      return { verdict: "MATCH", basis: "face", performed: ["face"], crossChecked: mode !== "one",
        human_review: mode === "one", faces: [{ recheck: false }, { recheck: mode === "side" }] };
    } });
    desk.request("FACE_PAST", face);
    const ref = await one();
    const result = await match(ref, "FACE_PAST");
    assert.equal(counts.copy, 0);
    assert.equal(counts.face, mode === "low-quality" ? 2 : 1);
    assert.deepEqual(pictures().filter(x => x.path === "/compare/ticket").map(x => x.args.quality),
      mode === "low-quality" ? ["SMALL", "DETAIL"] : ["SMALL"]);
    if (mode === "one" || mode === "error" || mode === "throws") {
      assert.equal(result, undefined);
      assert.equal(q.progress().state, "HOLD");
    } else if (mode === "no-match") assert.equal(result, "NO_MATCH");
    else if (mode === "no-face") assert.equal(result, "NO_FACE");
    else {
      assert.equal(result, "MATCH");
      assert.deepEqual(q.progress().performed[0].finding,
        { code: "MATCH", signal: "FACE_SIMILAR", basis: "face", recheck: mode === "side" });
      if (mode === "side") assert.equal(q.progress().state, "HOLD");
    }
    assert.deepEqual(desk.evidence(ref), hold);
    assert.ok(desk.candidate(ref));
  });
});

test("an unconfirmed image, redirect, invalid format or rate limit never reaches the adapter", async t => {
  for (const mode of ["redirect", "size", "type", "cache", "site-limit", "wrong-url", "ticket", "malformed"]) {
    await t.test(mode, async t => {
      const { desk, q, counts, one, match } = await scene(t, { inspect: async (path, response) => {
        if (mode === "ticket" && path === "/compare/ticket") {
          const data = await response.json();
          const forged = Response.json({ ...data, extra: "private" }, { headers: { "Cache-Control": "no-store" } });
          Object.defineProperty(forged, "url", { value: response.url });
          return forged;
        }
        if (path !== "/compare/image") return response;
        const data = mode === "size" ? new Uint8Array(300_000) : mode === "malformed" ? new Uint8Array([1, 2]) :
          await response.arrayBuffer();
        const fake = new Response(data, { status: mode === "site-limit" ? 429 : 200,
          headers: { "Content-Type": mode === "type" ? "text/html" : "image/jpeg",
            "Cache-Control": mode === "cache" ? "public" : "no-store" } });
        Object.defineProperty(fake, "url", { value: mode === "wrong-url" ? "https://other.example/" : response.url });
        if (mode === "redirect") Object.defineProperty(fake, "redirected", { value: true });
        return fake;
      } });
      desk.request("COPY", copy);
      const ref = await one();
      await match(ref);
      assert.equal(counts.copy, 0);
      assert.deepEqual(desk.evidence(ref), hold);
      assert.equal(q.progress().performed.length, 0);
      assert.equal(q.continuation(), undefined);
    });
  }
});

test("time runs out before the first photo check: resume only with a usable grant and enough remote calls", async t => {
  for (const mode of ["no agent", "no calls", "bad scope"]) await t.test(mode, async t => {
    let clock = 0;
    t.mock.method(performance, "now", () => clock);
    const { desk, q, pictures } = await scene(t, { seconds: 1, noLocation: true,
      noAgent: mode === "no agent", badScope: mode === "bad scope",
      limit: mode === "no calls" ? 6 : 40, max: mode === "no calls" ? 6 : 40,
      inspect: async (path, reply) => {
        if (path === "/mcp" && reply.status === 200 && (await reply.clone().json()).result?.structuredContent) clock = 1001;
        return reply;
      } });
    desk.request("COPY", copy);
    assert.equal((await q.list("SOCIAL")).state, "MATCH");
    assert.equal(q.progress().skipped[0].reason, "BUDGET");
    const offer = q.continuation();
    if (mode === "no agent") {
      assert.equal(offer?.next, "photo permission");
      assert.equal(offer.change.limit, "seconds");
      assert.equal(q.progress().state, "CONTINUE");
      assert.equal(pictures().length, 0);
      await q.resume(offer);
      await q.step(async () => assert.fail("a photo check needs no planner call"));
      assert.equal(q.progress().performed.length, 1);
      assert.equal(q.report().used.agent, 0);
      assert.equal(pictures().length, 2);
    } else {
      assert.equal(offer, undefined);
      assert.equal(q.progress().state, "HOLD");
      assert.equal(pictures().length, 0);
    }
  });
});

test("continuation counts a paused photo and every outstanding check, not only the next action", async t => {
  const { desk, q } = await scene(t, { noLocation: true, limit: 16 });
  desk.request("COPY", copy);
  await q.list("SOCIAL");
  for (let i = 0; i < 4; i++) await q.step(async () => assert.fail());
  assert.equal(q.report().used.remote, 16);
  assert.equal(q.progress().performed.length, 3);
  assert.equal(q.progress().skipped.length, 4);
  assert.equal(q.continuation()?.next, "photo");
  assert.equal(q.continuation()?.remainingWork, 4);
});

test("a changed page-only candidate cannot vanish from a negative search summary", async t => {
  const { desk, db, q, counts } = await scene(t, { noLocation: true,
    match: async () => ({ verdict: "NO_MATCH", performed: ["pdq", "sscd"] }) });
  desk.request("COPY", copy);
  assert.equal((await q.list("SOCIAL")).state, "MATCH");
  assert.equal(q.view().publicRefs.length, 7);
  assert.equal(q.progress().investigated, 0);
  assert.ok(db.moderate(operator, location, "REVISE"));
  for (let n = 0; q.progress().state === "REPLAN" && n < 10; n++) {
    await q.step(async () => assert.fail("no model-selected page or check"));
  }
  const final = q.finish();
  assert.equal(counts.copy, 6);
  assert.equal(final.state, "HOLD");
  assert.deepEqual(final.unchecked, [{ site: "SOCIAL", reason: "CHANGED" }]);
  assert.deepEqual(final.coverage, [{ site: "SOCIAL", known: 7, checked: 6, held: 0,
    unchecked: 1, missing: 1, moreUnknown: false, cursorRejected: false }]);
});

test("the actual derivative of the permitted original can support D09 after a progress read", async t => {
  for (const name of ["isle", "rail"]) await t.test(name, async t => {
    const { desk, q, one, match, pictures } = await scene(t, { unprepared: true });
    const module = copyAdapter({
      approved: () => ({ ready: true, copyValidation: true, requiresSSCD: false, installed: "v", modelVersion: "v" }),
      loadSSCD: async () => assert.fail("PDQ only"),
      async prepareCopy(_, scope) {
        return { accepted: true, receipt: { scope, revision: 1, expiresAt: Date.now() + 60_000, requiresSSCD: false,
          evaluation: { module: "HASH", ready: true, modelVersion: "v" }, reference: { source: "COPY", purpose: "HASH",
            ref: "opaque", module: "HASH", released: true, ready: true, allowed: true, consented: true,
            installed: "v", modelVersion: "v" } } };
      },
      async freeOriginal() { return { original_destroyed: true }; },
      async compareCopy() { return { verdict: "MATCH", basis: "pdq", performed: ["pdq"] }; },
      dispose() {},
    });
    t.mock.method(Device.prototype, "installed", () => module);
    const ref = await one();
    desk.request("COPY", copy);
    assert.equal(q.progress().skipped[0].reason, "MATERIAL");
    const raw = await readFile(new URL("../../platform/media/" + name + ".jpg", import.meta.url));
    assert.ok(await desk.prepareCopy(raw));
    assert.ok(raw.every(b => !b));
    assert.equal(await match(ref), "MATCH");
    assert.equal(pictures().length, 2);
    assert.equal("qualified" in desk.evidence(ref), name === "isle");
    desk.revoke("COPY");
    assert.deepEqual(desk.evidence(ref), hold);
  });
});

test("a list entry cannot bypass an account exception while the current alias is unknown", async t => {
  for (const revised of [false, true]) await t.test(revised ? "new version" : "list only", async t => {
    const { desk, q, db, one } = await scene(t, { noLocation: !revised });
    assert.ok(desk.reviseStatement({ ...statement, revision: 2, targets: ["PHOTO/17"],
      accounts: [{ ...account, allowed: true }] }));
    if (revised) {
      assert.ok(q.approve("SOCIAL", siteOrigin("SOCIAL"), { lookup: true, scope: "LIST", explore: true }));
      assert.deepEqual(desk.evidence(await one()), hold);
      assert.ok(db.moderate(operator, location, "REVISE"));
    }
    assert.equal((await q.list("SOCIAL")).state, "MATCH");
    const row = q.view().publicRefs.map(ref => desk.candidate(ref)!).find(r => r.key[2] === "PHOTO" && r.key[3] === "17")!;
    assert.equal(row.version, revised ? 3 : 2);
    assert.deepEqual(desk.evidence(row.candidate), hold);
  });
});

test("a quality retry cannot end in a definitive negative while another check is required", async t => {
  for (const verdict of ["NO_FACE", "NO_MATCH"] as const) await t.test(verdict, async t => {
    const { desk, q, one, match, pictures } = await scene(t, { match: async () =>
      ({ verdict, performed: ["face"], retry: verdict === "NO_FACE" ? "SMALL_FACE" : "LOW_QUALITY" }) });
    desk.request("FACE_PAST", face);
    await match(await one(), "FACE_PAST");
    assert.deepEqual(pictures().filter(p => p.path === "/compare/ticket").map(p => p.args.quality), ["SMALL", "DETAIL"]);
    assert.equal(q.finish().state, "HOLD");
  });
});

test("an uncertain photo request or post refresh holds subsequent requests", async t => {
  for (const step of ["ticket", "image", "refresh", "lost", "unknown"]) await t.test(step, async t => {
    let photo = false, failed = false;
    const { desk, q, traffic } = await scene(t, { noLocation: true, inspect: async (path, r) => {
      if (path === "/compare/image") photo = true;
      const refresh = photo && path === "/mcp" && ["refresh", "lost", "unknown"].includes(step);
      if (path !== "/compare/" + step && !refresh) return r;
      failed = true;
      if (step === "lost") throw new TypeError("connection lost");
      const error = step === "unknown" ? Response.json({ ...await r.json(),
        result: { structuredContent: { code: "ERROR" }, isError: false } }) : new Response(null, { status: 503 });
      Object.defineProperty(error, "url", { value: r.url });
      return error;
    } });
    desk.request("COPY", copy);
    await q.list("SOCIAL");
    const choose = async () => assert.fail("no planning during photo checks");
    await q.step(choose);
    assert.ok(failed);
    const before = traffic.length;
    await q.step(choose);
    assert.equal(traffic.length, before);
    assert.equal(q.progress().state, "HOLD");
  });
});

test("an unfinished face recheck keeps a negative result incomplete", async t => {
  const { desk, q, one, match } = await scene(t, { match: async () =>
    ({ verdict: "NO_MATCH", performed: ["face"], faces: [{ recheck: true }] }) });
  desk.request("FACE_PAST", face);
  await match(await one(), "FACE_PAST");
  assert.equal(q.finish().state, "HOLD");
});

for (const phase of ["photo", "verify post"] as const) test("pause before a last-second Frame " + phase, async t => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const { desk, q, one, match, pictures, counts } = await scene(t, { site: "VIDEO", inspect: async (path, reply) => {
    if (path === (phase === "photo" ? "/compare/ticket" : "/compare/image")) clock = 299_850;
    // A 250 ms image response would outlive the remaining 150 ms if
    // dispatched before consent. After extension it fits comfortably.
    if (phase === "photo" && path === "/compare/image") await new Promise(resolve => setTimeout(resolve, 250));
    return reply;
  } });
  const ref = await one();
  desk.request("COPY", copy);
  await match(ref);
  assert.equal(q.progress().state, "CONTINUE");
  const offer = q.continuation()!;
  assert.equal(offer.next, phase);
  assert.equal(offer.change.limit, "seconds");
  assert.equal(pictures().length, phase === "photo" ? 1 : 2);
  assert.equal(q.report().used.remote, phase === "photo" ? 7 : 8);
  assert.equal((await q.resume(offer)).state, "REPLAN");
  assert.equal(await match(ref), "MATCH");
  assert.equal(pictures().length, 2);
  assert.equal(counts.copy, 1);
  assert.equal(q.report().used.remote, 9);
});

test("local comparison timeout resumes with a fresh ticket after clearing the old image", async t => {
  let attempt = 0;
  const { desk, q, one, match, buffers, pictures } = await scene(t, { seconds: 1, match: async () => {
    if (++attempt === 1) return new Promise<ImageResult>(() => {});
    return { verdict: "MATCH", performed: ["pdq"], basis: "pdq" };
  } });
  const ref = await one();
  desk.request("COPY", copy);
  await match(ref);
  assert.equal(q.progress().state, "CONTINUE");
  assert.ok(buffers[0].every(b => !b));
  const offer = q.continuation()!;
  assert.equal(offer.change.limit, "seconds");
  await q.resume(offer);
  assert.equal(await match(ref), "MATCH");
  assert.equal(pictures().length, 4);
  assert.equal(q.report().used.remote, 11);
  assert.equal(q.progress().state, "CHECKED");
});

test("DETAIL cannot erase an unresolved face in the original comparison", async t => {
  let run = 0;
  const { desk, q, one, match, pictures } = await scene(t, { match: async () => ++run === 1
    ? { verdict: "NO_MATCH", performed: ["face"], faces: [{ recheck: true }], retry: "SMALL_FACE" }
    : { verdict: "MATCH", basis: "face", performed: ["face"], crossChecked: true, faces: [{ recheck: false }] } });
  desk.request("FACE_PAST", face);
  assert.equal(await match(await one(), "FACE_PAST"), "MATCH");
  assert.deepEqual(pictures().filter(p => p.path === "/compare/ticket").map(p => p.args.quality), ["SMALL", "DETAIL"]);
  assert.equal(q.progress().performed[0].finding?.recheck, true);
  assert.equal(q.progress().state, "HOLD");
});

test("only a detail-specific denial preserves report and status access", async t => {
  for (const phase of ["ticket", "image"]) for (const status of [422, 429]) {
    await t.test(phase + " " + status, async t => {
      let count = 0;
      const { desk, one, match, ledger, counts, q } = await scene(t, {
        match: async () => ({ verdict: "NO_MATCH", performed: ["face"], retry: "SMALL_FACE" }),
        inspect: async (path, response) => {
          if (path !== "/compare/" + phase || ++count !== 2) return response;
          await response.body?.cancel();
          return Object.defineProperty(new Response(null, { status }), "url", { value: response.url });
        },
      });
      desk.request("FACE_PAST", face);
      const ref = await one();
      const result = await match(ref, "FACE_PAST");
      assert.equal(count, 2);
      assert.equal(counts.face, 1);
      assert.equal(result, undefined);
      if (status === 422) assert.equal(q.progress().state, "HOLD");
      assert.deepEqual(desk.evidence(ref), hold);
      for (const purpose of ["REPORT", "STATUS"] as const) {
        assert.equal(ledger.purposes.prepare({ site: "SOCIAL", purpose, requestId: "one",
          expires: Date.now() + 10000, valid: () => true }, "session"), status === 422);
      }
    });
  }
});

test("14 discovery finish cannot interrupt the pending photo path",async t=>{
  const {desk,q,counts,pictures}=await scene(t,{finishReview:true});
  desk.request("COPY",copy);
  const result=await q.step(async data=>{const {site,clue,clueRef}=data.clues[0];return {site,clue,clueRef,type:"NCII"}});
  assert.equal("finishProposed" in result,false);
  assert.equal(result.state,"MATCH");
  assert.equal(q.progress().state,"REPLAN");
  assert.equal(counts.copy,0);
  await q.step(async()=>assert.fail("mandatory photo check requires no proposal"));
  assert.equal(counts.copy,1);
  assert.equal(pictures().length,2);
  assert.equal(q.progress().state,"CHECKED");
});

test("16 face resemblance cannot establish shared material, a verified copy can",async t=>{
  for(const same of [true,false])await t.test(same?"same copy":"face only",async t=>{
    const {desk,one,match}=await scene(t,same?{same}:{match:async()=>({
      verdict:"MATCH",basis:"face",performed:["face"],crossChecked:true,human_review:false,faces:[{recheck:false}]})});
    if(same)desk.request("COPY",copy);
    else desk.request("FACE_PAST",face);
    const ref=await one();
    assert.equal(await match(ref,same?"COPY":"FACE_PAST"),"MATCH");
    const source=desk.formSource(ref)!;
    assert.ok(source.match);
    assert.equal(source.materialBasis,same?"SAME_CONTENT":undefined);
    assert.equal(source.applicable,same);
  });
});

for (const mode of ["quality","human","error"]) test("35 unresolved "+mode,async t=>{
  const {desk,q,one,match,pictures}=await scene(t,{match:async()=>mode==="quality"?
    {verdict:"NO_FACE",performed:["face"],retry:"LOW_QUALITY"}:mode==="human"?
    {verdict:"NO_MATCH",performed:["face"],human_review:true}:{verdict:"ERROR",performed:["face"]}});
  desk.request("FACE_PAST",face);
  const ref=await one();
  assert.equal(await match(ref,"FACE_PAST"),undefined);
  const item=q.progress().skipped.find(c=>c.candidateRef===ref)!;
  assert.equal(item.reason,mode==="error"?"ERROR":"HOLD");
  assert.equal(item.review,mode==="error"?undefined:mode.toUpperCase());
  assert.deepEqual(pictures().filter(p=>p.path==="/compare/ticket").map(p=>p.args.quality),
    mode==="quality"?["SMALL","DETAIL"]:["SMALL"]);
  assert.deepEqual(desk.evidence(ref),hold);
});

test("113 exclude just before the comparison response and keep the other site usable",async t=>{
  let dropped=false;
  const {desk,q,match,counts}=await scene(t,{both:true,noLocation:true,inspect:async(path,reply)=>{
    if(!dropped && path==="/compare/image") dropped=q.exclude("SOCIAL");
    return reply;
  }});
  assert.ok(q.approve("VIDEO",siteOrigin("VIDEO"),{lookup:true,scope:"LIST",explore:true}));
  const grant=desk.access("SOCIAL")!;
  desk.request("COPY",copy);
  await q.list("SOCIAL");
  const ref=q.view().publicRefs[0];
  assert.equal(await match(ref),undefined);
  assert.ok(dropped && !grant.signal.aborted);
  assert.equal(desk.candidate(ref),undefined);
  assert.equal(counts.copy,0);
  assert.equal((await q.list("VIDEO")).state,"MATCH");
  const next=q.view().publicRefs.find(id=>desk.candidate(id)?.key[1]==="VIDEO")!;
  assert.equal(await match(next),"MATCH");
  assert.equal(counts.copy,1);
});
