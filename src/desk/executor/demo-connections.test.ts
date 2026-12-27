import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Site } from "../../platform/common.ts";
import { watchDesk } from "../../platform/web/session.mjs";
import { demoAccounts } from "../../platform/web/view.mjs";
import { createDemoConnections } from "./demo-connections.ts";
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
      host.dispatchEvent(message(data, siteOrigin("SOCIAL"), target));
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

test("only the expected source and origin can bind two independent windows, with one tab and no automatic reopen", { timeout: 3000 }, async t => {
  const { host, links, opened, greet, next, target } = setup(t);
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
      port.postMessage({ type: "demo-connected", id, nonce, epoch, purpose, site, session: "stream.7",
        account: "U1", space: 9, view: { view, expiresAt: Date.now() + 10000 }, photo: null });
    };
    greet(site, target(), "https://wrong.example");
    greet(site, new EventTarget());
    assert.equal(requests, 0);
    greet(site);
    await connected;
    assert.equal(requests, 1);
    assert.equal(links.siteWindow(site), target());
    assert.ok(!JSON.stringify(links.sessions.get(site)).includes(view));
    assert.equal(links.demoView(site)?.origin, siteOrigin(site));
  }
  assert.equal(links.sessions.get("VIDEO")!.tab, links.sessions.get("SOCIAL")!.tab);
  target().closed = true;
  assert.equal(links.siteWindow("VIDEO"), null);
  assert.equal(links.demoView("VIDEO"), undefined);
  assert.equal(links.sessions.has("VIDEO"), false);
  assert.ok(links.sessions.has("SOCIAL"));
  await next("VIDEO", "ended");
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

function bridge(t: TestContext, purpose: "login" | "lookup", photo = false) {
  const { host, links, target, next } = setup(t);
  const calls: string[] = [];
  const reserve: number[] = [];
  links.open("SOCIAL", purpose, photo, send => { reserve.push(1); send(); return true; });
  const peer = Object.assign(target(), { opener: host });
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = peer;
  globals.location = new URL(siteOrigin("SOCIAL") + "/#connect");
  t.after(() => {
    peer.dispatchEvent(new Event("pagehide"));
    delete globals.window;
    delete globals.location;
  });
  let current = viewer;
  let stream = "group";
  const site = watchDesk(desk, "SOCIAL", () => current, () => stream, demoAccounts);
  peer.postMessage = (data, origin, ports) => {
    assert.equal(origin, siteOrigin("SOCIAL"));
    peer.dispatchEvent(message(data, "https://wrong.example", host, ports));
    peer.dispatchEvent(message(data, desk, {}, ports));
    assert.equal(calls.length, 0);
    peer.dispatchEvent(message(data, desk, host, ports));
    peer.dispatchEvent(message(data, desk, host, ports));
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.credentials, "same-origin");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    const headers = { "X-Local-Space": "39", "X-Local-Session": "group.7", "X-Local-Account": "U1" };
    if (purpose === "login") {
      assert.equal(init.body, undefined);
      return Response.json(viewer, { headers });
    }
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(String(init.body)), { epoch: 7, consented: true });
    return Response.json({ ...(url.endsWith("/demo-view") ? { view } : { scope }),
      expiresAt: Date.now() + 10000 }, { headers });
  });
  return { links, calls, peer, next, reserve, site, start: () => site.update(current),
    replaceStream() { stream = "other"; },
    switchRole() { current = { ...current, role: "OPERATOR", epoch: 8 }; site.update(current); } };
}

for (const mode of ["login", "public", "comparison"]) {
  test("site-window exchange uses only the authorized fixed paths for " + mode, { timeout: 3000 }, async t => {
    const b = bridge(t, mode === "login" ? "login" : "lookup", mode === "comparison");
    assert.deepEqual(b.calls, []);
    assert.equal(b.site.allowed(), false);
    const connected = b.next("SOCIAL", "connected");
    b.start();
    await connected;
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
