import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import sharp from "sharp";
import { Library, type Session } from "../fixtures/catalog.ts";
import { createSite } from "../server/site.ts";
import { publicPage } from "../server/public-pages.ts";
import { socialMcp } from "../social-mcp/server.ts";
import { videoMcp } from "../video-mcp/server.ts";
import { comparisonAuthority } from "./authority.ts";
import { readAssets, root, type Resolve } from "./assets.ts";
import { allowedImage, longestSide, type Quality } from "./contracts.ts";

const resolve = readAssets(JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")));
const desk = "https://desk.example";
const position = { service: "PHOTO", postId: "17", version: 2 } as const;
const request = { ...position, purpose: "COMPARE", quality: "SMALL" };
const operator = { identity: "OPERATOR", epoch: 1 } as const;
const visitor = (): Session => ({ identity: "VIEWER", epoch: 1 });

function setup(read: Resolve = resolve) {
  const db = new Library("SOCIAL");
  const auth = comparisonAuthority(db, read);
  const owner = visitor();
  const { scope } = auth.authorize(owner)!;
  const issue = async (quality: Quality = "SMALL") => {
    const result = await auth.request("ticket", scope, { ...request, quality });
    assert.ok("value" in result && result.value);
    return result.value.ticket;
  };
  const image = (ticket: string) => auth.request("image", scope, { ticket });
  return { db, auth, scope, owner, issue, image };
}

test("every internal asset is a distinct baseline JPEG without EXIF or embedded profile", async () => {
  for (const name of ["harbour", "rail", "isle", "forest", "drift", "lasttrain", "polar"]) {
    for (const quality of ["SMALL", "DETAIL"] as const) {
      const asset = resolve(name, quality)!;
      const bytes = await asset.load();
      assert.ok(allowedImage(bytes, quality));
      const meta = await sharp(bytes).metadata();
      assert.equal(meta.format, "jpeg");
      assert.equal(Math.max(meta.width, meta.height), longestSide[quality]);
      for (const key of ["exif", "xmp", "icc", "iptc"] as const) assert.equal(meta[key], undefined);
      assert.notDeepEqual(bytes, readFileSync(new URL("../media/" + name + ".jpg", import.meta.url)));
    }
  }
  assert.equal(resolve("../media/rail", "SMALL"), undefined);
  const { auth, scope } = setup(() => undefined);
  assert.equal((await auth.request("ticket", scope, request)).status, 404);
});

test("page cursors are tied to one public catalog, origin, page size, revision, time and use", t => {
  const db = new Library("SOCIAL");
  const start = () => publicPage(db, desk, { cursor: null, limit: 2 })!;
  const first = start();
  assert.equal(first.posts.length, 2);
  assert.deepEqual(first.posts.map(p => Object.keys(p)), Array(2).fill(["service", "postId", "version"]));
  const next = { cursor: first.nextCursor, limit: 2 };
  assert.ok(next.cursor);
  for (const bad of [{ ...next, limit: 3 }, { ...next, limit: "2" }, { ...next, cursor: "bogus" },
    { ...next, ticket: "private" }, { ...next, cursor: crypto.randomUUID() }]) {
    assert.equal(publicPage(db, desk, bad), undefined);
  }
  assert.equal(publicPage(db, "https://other.example", next), undefined);
  assert.equal(publicPage(new Library("SOCIAL"), desk, next), undefined);
  assert.ok(publicPage(db, desk, next));
  assert.equal(publicPage(db, desk, next), undefined);
  const before = start().nextCursor;
  db.moderate(operator, position, "PRIVATE");
  assert.equal(publicPage(db, desk, { ...next, cursor: before }), undefined);
  assert.ok(!start().posts.some(post => post.postId === "17" && post.service === "PHOTO"));
  const old = start().nextCursor;
  const after = Date.now() + 61_000;
  t.mock.method(Date, "now", () => after);
  assert.equal(publicPage(db, desk, { ...next, cursor: old }), undefined);
});

test("tickets belong to an approved scope and one immutable version. Other sessions cannot spend them", async () => {
  const { auth, db, owner, issue, image, scope } = setup();
  const ticket = await issue();
  const other = auth.authorize(visitor())!;
  assert.equal((await auth.request("image", other.scope, { ticket })).status, 403);
  assert.equal((await auth.request("image", scope, { scope })).status, 400);
  assert.equal((await auth.request("image", ticket, { ticket })).status, 403);
  const replies = await Promise.all(Array.from({ length: 18 }, () => image(ticket)));
  assert.equal(replies.filter(r => "bytes" in r).length, 1);
  assert.equal((await image(ticket)).status, 403);
  const next = await issue();
  owner.epoch++;
  assert.equal((await image(next)).status, 403);
  const again = comparisonAuthority(db, resolve);
  const fresh = again.authorize(owner)!;
  assert.equal((await again.request("image", fresh.scope, { ticket })).status, 403);
  assert.equal((await again.request("image", scope, { ticket: next })).status, 403);
});

test("visibility changes between issue and use cannot return the old picture", async t => {
  for (const action of ["PRIVATE", "DELETE", "REVISE"]) await t.test(action, async () => {
    const { db, auth, scope, issue, image } = setup();
    const ticket = await issue();
    assert.ok(db.moderate(operator, position, action));
    assert.equal((await image(ticket)).status, 409);
    assert.equal((await auth.request("ticket", scope, request)).status, 409);
    if (action === "PRIVATE") {
      assert.ok(db.moderate(operator, { ...position, version: 3 }, "PUBLIC"));
      assert.equal((await image(ticket)).status, 403);
      assert.equal((await auth.request("ticket", scope, { ...request, version: 4 })).status, 200);
    }
  });
});

test("a moderation event while loading bytes discards the buffer and never refunds the ticket", async () => {
  let bytes: Uint8Array | undefined;
  const { db, issue, image } = setup((name, quality) => {
    const asset = resolve(name, quality)!;
    return { ...asset, async load() {
      bytes = await asset.load();
      db.moderate(operator, position, "PRIVATE");
      return bytes;
    } };
  });
  const ticket = await issue();
  assert.equal((await image(ticket)).status, 409);
  assert.ok(bytes?.every(b => b === 0));
  assert.equal((await image(ticket)).status, 403);
});

test("an immediate redemption charges both attempts before loading and exposes no ticket", async () => {
  const { auth, issue, image, scope } = setup();
  const pending = auth.request("fetch", scope, request);
  const usage = auth.snapshot();
  assert.deepEqual(usage.map(u => u.step), ["attempt", "issue", "attempt", "send"]);
  const response = await pending;
  assert.ok("bytes" in response && response.bytes);
  assert.ok(!("value" in response));
  assert.equal(usage[3].length, response.bytes.byteLength);
  const legacy = await image(await issue());
  assert.ok("bytes" in legacy && legacy.bytes);
  assert.deepEqual(response.bytes, legacy.bytes);
  const steps = auth.snapshot().map(({ step, quality, length }) => ({ step, quality, length }));
  assert.deepEqual(steps.slice(0,4), steps.slice(4));
});

for (const event of ["scope", "expiry", "version"]) {
  test("immediate redemption discards bytes after a change during loading: " + event, async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    let bytes: Uint8Array | undefined;
    const { auth, db, owner, scope } = setup((name, quality) => {
      const asset = resolve(name, quality)!;
      return { ...asset, async load() {
        bytes = await asset.load();
        if (event === "scope") owner.epoch++;
        if (event === "expiry") now += 60_001;
        if (event === "version") db.moderate(operator, position, "REVISE");
        return bytes;
      } };
    });
    assert.equal((await auth.request("fetch", scope, request)).status, 409);
    assert.ok(bytes?.every(b => b === 0));
    assert.equal(auth.snapshot().length, 4);
    if (event === "scope") assert.equal((await auth.request("fetch", scope, request)).status, 403);
  });
}

test("immediate redemption cannot spend an unavailable second attempt", async () => {
  const { auth } = setup();
  const at = Date.now();
  auth.restore(Array.from({ length: 1199 }, () => ({ at, step: "attempt", length: 0 })));
  const { scope } = auth.authorize(visitor())!;
  const response = await auth.request("fetch", scope, request);
  assert.equal(response.status, 429);
  assert.ok("retryAfter" in response && typeof response.retryAfter === "number" && response.retryAfter > 0);
  assert.deepEqual(auth.snapshot().slice(1199).map(u => u.step), ["attempt", "issue"]);
});

test("a late photo can still be fetched once inside both extended lifetimes", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { issue, image, auth, scope } = setup();
  now += 301_000;
  const ticket = await issue();
  now += 21_000;
  assert.equal((await image(ticket)).status, 200);
  assert.equal((await image(ticket)).status, 403);
  now += 578_000;
  assert.equal((await auth.request("ticket", scope, request)).status, 403);
});

test("expired tickets stay invalid and a fresh version check is required", async t => {
  const { issue, image } = setup();
  const first = await issue();
  const after = Date.now() + 60_001;
  t.mock.method(Date, "now", () => after);
  assert.equal((await image(first)).status, 403);
  assert.equal((await image(await issue())).status, 200);
});

test("a space supports 600 issue and image pairs per hour, including across renewals", async t => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { auth, issue, image, scope } = setup();
  for (let i = 0; i < 600; i++) assert.equal((await image(await issue())).status, 200);
  assert.equal((await auth.request("ticket", scope, request)).status, 429);
  const snapshot = auth.snapshot();
  assert.equal(snapshot.filter(row => row.step === "attempt").length, 1200);
  auth.restore(snapshot);
  now += 3_599_999;
  const renewed = auth.authorize(visitor())!;
  assert.deepEqual(await auth.request("ticket", renewed.scope, request), {status:429, retryAfter:1});
  now++;
  assert.equal((await auth.request("ticket", renewed.scope, request)).status, 200);
});

test("issuance stops at 600 even when no tickets have been redeemed", async () => {
  const { auth, issue, scope } = setup();
  for (let i = 0; i < 600; i++) await issue();
  assert.equal((await auth.request("ticket", scope, request)).status, 429);
});

for (const quality of ["SMALL", "DETAIL"] as const) test(quality + " rolling byte limit across restarts", async () => {
  for (const extra of [0, 1]) {
    const { auth, issue, image } = setup();
    const first = await image(await issue(quality));
    assert.ok("bytes" in first && first.bytes);
    const size = first.bytes.byteLength;
    auth.restore([{ at: Date.now(), step: "send", quality, length: (quality === "SMALL" ? 64 : 8) * 1024 * 1024 - size + extra }]);
    const before = auth.snapshot();
    const immediate = await auth.request("fetch", auth.authorize(visitor())!.scope, { ...request, quality });
    assert.equal(immediate.status, extra ? (quality === "SMALL" ? 429 : 422) : 200);
    auth.restore(before);
    const { scope } = auth.authorize(visitor())!;
    const issued = await auth.request("ticket", scope, { ...request, quality });
    assert.ok("value" in issued && issued.value);
    const response = await auth.request("image", scope, { ticket: issued.value.ticket });
    assert.equal(response.status, extra ? (quality === "SMALL" ? 429 : 422) : 200);
  }
});

test("per-space detail limits survive renewal and do not spend the standard image allowance", async () => {
  const { auth, issue, image } = setup();
  const issued = await Promise.all(Array.from({ length: 48 }, () => issue("DETAIL")));
  const replies = await Promise.all(issued.map(image));
  assert.equal(replies.filter(r => r.status === 200).length, 40);
  assert.equal(replies.filter(r => r.status === 422).length, 8);
  const { scope } = auth.authorize(visitor())!;
  assert.equal((await auth.request("ticket", scope, { ...request, quality: "DETAIL" })).status, 422);
  assert.equal((await image(await issue())).status, 200);
});

async function serve(t: TestContext, site: "SOCIAL" | "VIDEO") {
  const first = site === "SOCIAL" ? 4740 : 4760;
  for (let port = first; port < first + 20; port++) {
    const app = createSite(site, port, desk, site === "SOCIAL" ? socialMcp : videoMcp);
    try {
      app.server.listen(port, "127.0.0.1");
      await once(app.server, "listening");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") continue;
      throw error;
    }
    t.after(() => { app.server.close(); app.disconnect(); });
    const { origin } = app.ctx;
    const post = (path: string, data: unknown, headers: Record<string, string> = {}) =>
      fetch(origin + path, { method: "POST", headers: { origin, "content-type": "application/json", ...headers },
        body: JSON.stringify(data) });
    const prefix = "/local/" + port;
    const session = await post(prefix + "/session", {});
    const cookie = session.headers.get("set-cookie")!.split(";")[0];
    const grant = (consented: boolean) => post(prefix + "/compare-scope", { epoch: 1, consented }, { cookie });
    assert.equal((await grant(false)).status, 403);
    const { scope } = await (await grant(true)).json();
    assert.match(scope, /^cmp_/);
    const headers = { origin: desk, "x-compare-scope": scope };
    return { post, headers, origin, cookie, db: app.ctx.db };
  }
  throw Error("no local port");
}

for (const site of ["SOCIAL", "VIDEO"] as const) test(site + " uses only desk CORS and cookie-free one-shot image delivery", async t => {
  const { post, headers, cookie, origin } = await serve(t, site);
  const args = site === "SOCIAL" ? request : { ...request, service: "VIDEO", postId: "51", version: 1 };
  for (const path of ["/compare/fetch", "/compare/ticket"]) {
    for (const bad of [{ origin: desk }, { ...headers, cookie }, { ...headers, origin: "https://other.example" },
      { ...headers, "x-demo-view": "view" }, { origin: desk, "x-compare-scope": "view" }]) {
      assert.equal((await post(path, args, bad)).status, 403);
    }
    for (const bad of [{ ...args, postId: "01" }, { ...args, service: "SOCIAL" }, { ...args, version: "1" },
      { ...args, purpose: "REPORT" }, { ...args, quality: "FULL" }, { ...args, url: "https://other.example" }]) {
      assert.equal((await post(path, bad, headers)).status, 400);
    }
    assert.equal((await post(path + "?secret=bad", args, headers)).status, 403);
    const preflight = (value: string) => fetch(origin + path, { method: "OPTIONS", headers: { origin: desk,
      "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": value } });
    assert.equal((await preflight("content-type, x-compare-scope")).status, 204);
    assert.equal((await preflight("x-demo-view")).status, 403);
    const permission = await post(path, args, headers);
    assert.equal(permission.headers.get("access-control-allow-origin"), desk);
    assert.equal(permission.headers.get("set-cookie"), null);
    if (path === "/compare/fetch") {
      assert.equal(permission.status, 200);
      assert.equal(permission.headers.get("cache-control"), "no-store");
      assert.equal(permission.headers.get("content-type"), "image/jpeg");
      assert.ok(allowedImage(new Uint8Array(await permission.arrayBuffer()), "SMALL"));
      continue;
    }
    const data = await permission.json();
    assert.deepEqual(Object.keys(data).sort(), ["expiresAt", "ticket"]);
    const results = await Promise.all([1, 2].map(() => post("/compare/image", { ticket: data.ticket }, headers)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 403]);
    const reply = results.find(r => r.ok)!;
    assert.equal(reply.headers.get("cache-control"), "no-store");
    assert.equal(reply.headers.get("content-type"), "image/jpeg");
    assert.ok(allowedImage(new Uint8Array(await reply.arrayBuffer()), "SMALL"));
  }
});
