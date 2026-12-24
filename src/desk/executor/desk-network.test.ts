import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { sites } from "../../site-config.ts";
import { loadDeskNetwork, pageNetwork } from "./desk-network.ts";

const { DESK, SOCIAL, VIDEO } = sites;
function published(file: string) {
  return JSON.parse(readFileSync(new URL("../../runtime/public/site/desk/" + file, import.meta.url), "utf8"));
}

function serve(t: TestContext, change?: (response: Response) => void) {
  const manifest = published("agent-manifest.json");
  const definition = published("desk.network.json");
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.headers, undefined);
    const body = url === DESK.origin + "/agent-manifest.json" ? manifest : definition;
    const response = Response.json(body, { headers: { "access-control-allow-origin": "*" } });
    Object.defineProperty(response, "url", { configurable: true, value: url });
    change?.(response);
    return response;
  });
  return { calls, manifest, definition };
}

test("DESK reads one snapshot and keeps R05 internal delegation separate from approved peerRefs", async t => {
  const { calls, definition } = serve(t);
  const network = await loadDeskNetwork(DESK.origin);
  assert.deepEqual(calls, [DESK.origin + "/agent-manifest.json", DESK.origin + "/desk.network.json"]);
  assert.equal(network.start, "Intake");
  assert.equal(network.delegate(network.start, "Planner"), true);
  assert.ok(network.delegate("Intake", "Planner", { publicRefs: ["verified"], candidateRef: "verified" }));
  assert.ok(!network.delegate("Intake", "Planner", { publicRefs: ["verified"], candidateRef: "invented" }));
  for (const target of ["Normalizer", "Drafter"] as const) {
    assert.equal(network.delegate("Planner", target), true);
    assert.equal(network.delegate("Intake", target), false);
    assert.equal(network.delegate(target, "Planner"), false);
  }
  for (const { site, origin } of [SOCIAL, VIDEO]) {
    const ref = origin + "/" + site;
    const start = site === "SOCIAL" ? "SocialAgent" : "VideoAgent";
    assert.equal(network.delegate("Planner", site), false);
    assert.equal(network.delegate("Planner", ref), false);
    assert.equal(network.delegate("Intake", site), false);
    assert.deepEqual(network.allowedPeers(site, origin), [ref]);
    assert.deepEqual(network.allowedPeers(site, origin + ":8443"), []);
    assert.equal(network.accepts(site, origin, ref, start, origin + "/mcp"), true);
    assert.equal(network.accepts(site, origin, ref, "Intake", origin + "/mcp"), false);
    assert.equal(network.accepts(site, origin, ref, start, origin + "/other"), false);
    assert.equal(network.accepts(site, origin, ref + "/other", start, origin + "/mcp"), false);
  }
  const instructions = definition.tools[1].instructions;
  assert.match(instructions, /without asking the visitor to select candidates/);
  assert.match(instructions, /consent and each submission decision to the visitor/);
  definition.tools[1].instructions = "";
  network.allowedPeers("VIDEO", VIDEO.origin).length = 0;
  assert.equal(network.plannerInstructions, instructions);
  assert.equal(network.allowedPeers("VIDEO", VIDEO.origin).length, 1);
});

test("front.not_first is a warning, never permission to start at the first entry", async t => {
  const { definition } = serve(t);
  definition.tools.reverse();
  assert.equal((await loadDeskNetwork(DESK.origin)).start, "Intake");
});

test("a different DESK origin stops before discovery and only loopback HTTP runs the standalone screen", async t => {
  const { calls } = serve(t);
  for (const origin of ["http://desk.example", "https://desk.example:9443", SOCIAL.origin, "https://localhost"]) {
    await assert.rejects(pageNetwork(new URL(origin)));
  }
  assert.equal(await pageNetwork(new URL("http://127.0.0.1:4320")), undefined);
  assert.deepEqual(calls, []);
});

test("DESK rejects broken public transport, unresolved definitions and changed edges", async t => {
  for (const kind of ["cors", "mime", "url", "redirect", "duplicate", "path", "allowed", "peer", "internal",
    "empty", "instructions", "unresolved", "edge", "wrong-owner"]) await t.test(kind, async t => {
    const { calls, manifest, definition } = serve(t, response => {
      if (kind === "cors") response.headers.delete("access-control-allow-origin");
      if (kind === "mime") response.headers.set("content-type", "text/html");
      if (kind === "url") Object.defineProperty(response, "url", { value: SOCIAL.origin });
      if (kind === "redirect") Object.defineProperty(response, "redirected", { value: true });
    });
    const [intake, planner] = definition.tools;
    if (kind === "duplicate") manifest.networks.push(manifest.networks[0]);
    if (kind === "path") manifest.networks[0].hocon = "https://other.test/desk.network.json";
    if (kind === "allowed") manifest.allowed_peers[0] = VIDEO.origin;
    if (kind === "peer") planner.tools[2] = VIDEO.origin + "/SOCIAL";
    if (kind === "internal") planner.tools[2] = "SOCIAL";
    if (kind === "empty") delete definition.tools;
    if (kind === "instructions") intake.instructions = "Other instructions";
    if (kind === "unresolved") planner.instructions = "${UNRESOLVED}";
    if (kind === "edge") intake.tools = ["Drafter"];
    if (kind === "wrong-owner") intake.tools.push(planner.tools.pop());
    await assert.rejects(loadDeskNetwork(DESK.origin));
    assert.equal(calls.length, ["cors", "mime", "url", "redirect", "duplicate", "path", "allowed"].includes(kind) ? 1 : 2);
    assert.ok(calls.every(url => new URL(url).origin === DESK.origin));
  });
});
