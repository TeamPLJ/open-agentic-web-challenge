// Run after build-comparison. Exercise the real two-site lookup, MCP, catalog,
// comparison tickets and JPEGs in process. No sockets, credentials or models.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createPublicLookup, siteOrigin } from "../src/desk/executor/public-lookup.ts";
import { createReadLedger, localLimits } from "../src/desk/executor/read-ledger.ts";
import { Device } from "../src/desk/investigation/device.ts";
import { startInvestigation } from "../src/desk/investigation/investigation.ts";
import { key } from "../src/platform/common.ts";
import { comparisonAuthority } from "../src/platform/compare/authority.ts";
import { digest, readAssets, root } from "../src/platform/compare/assets.ts";
import { coverageFeed } from "./coverage-feed.mjs";
import { loadFeed } from "./expanded.mjs";
import { Library } from "../src/platform/fixtures/catalog.ts";
import { festival, scheduled } from "../src/platform/fixtures/festival.ts";
import { Inbox } from "../src/platform/inbox/store.ts";
import { socialMcp } from "../src/platform/social-mcp/server.ts";
import { videoMcp } from "../src/platform/video-mcp/server.ts";
import { incoming, Reply } from "../src/platform/worker/transport.ts";

const viewer = { identity: "VIEWER", epoch: 1 };
const names = ["SOCIAL", "VIDEO"];
const ids = (service, start, count) => Array.from({length: count}, (_,i) => service + "/" + (start + i));
const all = [...ids("PHOTO", 1001, 100), ...ids("VIDEO", 2001, 30)];
const delayed = ["PHOTO/1020", "PHOTO/1087", "PHOTO/1089", "PHOTO/1091", "VIDEO/2005", "VIDEO/2030"];

function sameItems(actual, expected) {
  // Sorting preserves multiplicity: even one repeated ID must fail.
  assert.deepEqual([...actual].sort(), [...expected].sort());
}

test("both sites cover every festival ID and classic control once across two pauses", async t => {
  const classicAssets = readAssets(JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")));
  const feed = process.env.PLJ_MEDIA_DIR ? await loadFeed() : await coverageFeed(classicAssets);
  const resolve = (name, quality) => feed.resolve(name,quality) ?? classicAssets(name,quality);
  const owner = { caseId: "bulk", person: "person" };
  const expires = Date.now() + 300_000;
  const contexts = new Map();
  const tickets = [], verified = [], images = [], buffers = [], expected = [];
  const media = new Map([...festival, ...scheduled].map(row => [key(row), row.media]));
  sameItems(scheduled.map(key), delayed);
  sameItems(festival.map(key), all.filter(id => !delayed.includes(id)));
  for (const site of names) {
    const origin = siteOrigin(site);
    const db = new Library(site, true);
    const here = item => (item.service === "VIDEO") === (site === "VIDEO");
    const classic = new Library(site).rows();
    sameItems(db.rows().map(key), [...classic, ...festival.filter(here)].map(key));
    for (const row of scheduled.filter(here)) {
      assert.equal(db.find(row), undefined);
      const writer = { identity: row.alias === "demo" ? "AUTHOR" : "STUDIO", epoch: 2 };
      assert.equal(db.publish(writer, row), true);
      assert.equal(db.publish(writer, row), false);
    }
    for (const row of classic) media.set(key(row), row.fixture);
    expected.push(...classic.map(key), ...all.filter(id => id.startsWith(site === "VIDEO" ? "VIDEO/" : "PHOTO/")));
    const authority = comparisonAuthority(db, resolve);
    t.after(() => authority.close());
    const session = { ...owner, site, origin, session: site, tab: "tab", space: 1, account: "U1", expires };
    contexts.set(origin, { site, origin, db, session, authority, access: authority.authorize(viewer),
      desk: "https://desk.example", handler: site === "VIDEO" ? videoMcp : socialMcp });
  }
  const source = site => contexts.get(siteOrigin(site));
  const device = {
    current: scope => ({ scope, revision: 1, expiresAt: expires,
      evaluation: { module: "HASH", modelVersion: "v", ready: true },
      reference: { ref: "local-only", module: "HASH", modelVersion: "v", installed: "v", ready: true,
        purpose: "HASH", source: "COPY", consented: true, released: true, allowed: true } }),
    destroy() {},
    compare: async () => assert.fail("expected the metered photo path"),
    photos: { compareCopy: async bytes => {
      buffers.push(bytes);
      images.push(digest(bytes));
      return { verdict: "NO_MATCH", performed: ["pdq", "sscd"] };
    } },
  };
  const desk = startInvestigation({ ...owner, subject: "SELF_ADULT", region: "US", intimate: true,
    type: "NCII", types: ["NCII"], addresses: [] }, site => source(site).session, undefined, new Device({ COPY: device }));
  assert.ok("authorize" in desk);
  t.after(() => desk.close());
  const lookup = createPublicLookup(desk, {
    propose: async () => assert.fail("unexpected model proposal"),
    demoView: site => ({ site, origin: siteOrigin(site), expiresAt: expires, view: "view_" + site[0].repeat(43) }),
    photoScope: site => ({ ...source(site).session, ...source(site).access, grant: desk.access(site).grant.grant }),
  });
  const pages = { SOCIAL: 0, VIDEO: 0 };
  const route = t.mock.method(globalThis, "fetch", async (url, init) => {
    const { origin, pathname } = new URL(url);
    const ctx = contexts.get(origin);
    assert.ok(ctx, "unexpected destination");
    const request = new Request(url, init);
    request.headers.set("Origin", ctx.desk);
    let result;
    if (pathname === "/compare/ticket" || pathname === "/compare/image") {
      const data = await request.json();
      if (pathname === "/compare/ticket") tickets.push(key(data));
      const reply = await ctx.authority.request(pathname.slice(9), request.headers.get("X-Compare-Scope"), data);
      assert.equal(reply.status, 200);
      const headers = { "Cache-Control": "no-store" };
      result = reply.bytes ? new Response(reply.bytes, { headers: { ...headers, "Content-Type": "image/jpeg" } })
        : Response.json(reply.value, { headers });
    } else {
      const params = init.body && JSON.parse(init.body).params;
      if (params?.name === "list_public_posts") pages[ctx.site]++;
      if (params?.name === "get_post_public") verified.push(key(params.arguments));
      const reply = new Reply();
      assert.ok(await ctx.handler(incoming(request), reply, pathname, ctx));
      result = reply.response();
    }
    return Object.defineProperty(result, "url", { value: url });
  });
  for (const site of names) assert.ok(lookup.approve(site, siteOrigin(site), { lookup: true, scope: "LIST", explore: true }));
  async function checkpoint() {
    const count = route.mock.callCount();
    const paused = lookup.pause();
    assert.ok(paused);
    await lookup.step();
    assert.equal(route.mock.callCount(), count);
    assert.equal(lookup.resumePaused(paused), true);
    assert.equal(lookup.resumePaused(paused), false);
  }
  await lookup.step();
  await checkpoint();
  for (let i = 0; lookup.nextList(); i++) {
    assert.ok(i < 20);
    await lookup.step();
  }
  assert.equal(tickets.length, 0);
  desk.request("COPY", { consented: true, source: "COPY", material: "local" });
  for (let i = 0; lookup.hasPhotoCheck(); i++) {
    assert.ok(i < expected.length);
    if (i === 50) await checkpoint();
    await lookup.step();
  }
  const progress = lookup.progress();
  const report = lookup.report();
  t.diagnostic(JSON.stringify({coverage: progress.coverage, pages, requests: route.mock.callCount(),
    compared: images.length, requestBytes: report.requestBytes, responseBytes: report.responseBytes}));
  sameItems(progress.coverage.map(row => row.site), names);
  assert.equal(progress.state, "CHECKED");
  sameItems(tickets, expected);
  assert.deepEqual(verified, tickets);
  assert.deepEqual(images, tickets.map(id => resolve(media.get(id), "SMALL").id));
  assert.ok(buffers.every(data => data.every(byte => byte === 0)));
  assert.equal(report.used.remote, route.mock.callCount());
  assert.equal(report.used.agent, 0);
  assert.equal(lookup.continuation(), undefined);
  for (const row of progress.coverage) {
    assert.equal(row.checked, row.site === "SOCIAL" ? 107 : 36);
    assert.equal(row.checked, row.known);
    assert.equal(row.held + row.unchecked + row.missing, 0);
    assert.equal(row.moreUnknown, false);
    assert.equal(row.cursorRejected, false);
  }
});

test("the default active deadline blocks the next read until a fresh extension and stops at five minutes", async t => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const ledger = createReadLedger(localLimits());
  const signal = new AbortController().signal;
  let sends = 0;
  const read = () => ledger.remote("list", "SOCIAL", "SocialAgent", () => sends++);
  for (const cap of [180, 240, 300]) {
    await ledger.run(signal, async () => {
      clock += ledger.remainingMs() - 1;
      assert.equal(ledger.remainingMs(), 1);
      assert.ok(read());
      clock++;
      ledger.deadline();
      assert.equal(ledger.remainingMs(), 0);
      assert.throws(read, e => e.reason?.limit === "seconds");
    });
    const offer = ledger.extension("seconds");
    clock += 30_000; // Operator thinking time is outside the active slot.
    assert.equal(ledger.report().used.seconds, cap);
    await assert.rejects(ledger.run(signal, async () => read()), e => e.reason?.limit === "seconds");
    if (cap < 300) {
      assert.equal(offer.amount, 60);
      assert.equal(ledger.extend(offer), true);
      assert.equal(ledger.extend(offer), false);
    } else assert.equal(offer, undefined);
  }
  assert.equal(sends, 3);
  assert.equal(ledger.report().used.remote, 3);
});

for (const [site, service, postId, formId] of [["SOCIAL", "PHOTO", "1001", "I1"], ["VIDEO", "VIDEO", "2002", "Y1"]]) {
  test(site + " festival report replay, conflicting body and second number cannot grow the queue after restore", t => {
    const db = new Library(site, true);
    const op = { identity: "OPERATOR", epoch: 1 };
    const inbox = new Inbox(db);
    t.after(() => inbox.dispose());
    const tag = inbox.reportContext(viewer).posts.find(p => p.service === service && p.postId === postId).reportTag;
    const issue = () => inbox.issueReportNumber(viewer, tag).requestId;
    const body = { requestId: issue(), formId, postId, category: "NCII" };
    const second = issue();
    assert.notEqual(second, body.requestId);
    const { stored, reply } = inbox.submitIssued(viewer, body, tag);
    assert.equal(stored, 1);
    assert.equal(reply.code, "PENDING");
    const restored = new Inbox(db);
    t.after(() => restored.dispose());
    restored.restore(JSON.parse(JSON.stringify(inbox.snapshot(viewer))), viewer);
    assert.deepEqual(restored.submitIssued(viewer, body, tag), { stored: 0, reply });
    assert.deepEqual(restored.submitIssued(viewer, { ...body, category: "SYNTHETIC" }, tag), { stored: 0, code: "CONFLICT" });
    assert.deepEqual(restored.submitIssued(viewer, { ...body, requestId: second }, tag), { stored: 0, code: "IN_PROGRESS" });
    assert.deepEqual(restored.restoreStatus(viewer, body.requestId), reply);
    assert.deepEqual(restored.queue(op).map(r => r.receiptId), [reply.receiptId]);
  });
}
