import assert from "node:assert/strict";
import test from "node:test";
import type { DemoConnections } from "../../executor/demo-connections.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { startInvestigation } from "../../investigation/investigation.ts";
import type { Site } from "../../investigation/intake.ts";
import { lookupPanel } from "./lookup-panel.ts";

// The real lookup panel, grant, pause handle and ledger. Only the DOM,
// popup handshake and the two HTTP replies are simulated.
class Node {
  children: Node[] = [];
  textContent = "";
  isConnected = true;
  onclick?: () => void;
  get ownerDocument() { return document; }
  append(...nodes: Node[]) { this.children.push(...nodes.filter(n => n instanceof Node)); }
  replaceChildren(...nodes: Node[]) { this.children = nodes; }
  addEventListener(_: string, run: () => void) { this.onclick = run; }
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
      bindPhoto() {}, photoScope: () => undefined, siteWindow: () => null, reset() {}, changeSettings() {},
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
    click(action);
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
