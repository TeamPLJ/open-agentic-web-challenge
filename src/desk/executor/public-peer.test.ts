import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createPublicPeer } from "./public-peer.ts";
import { createReadLedger, localLimits } from "./read-ledger.ts";

const origin = "https://social.example";
const row = { name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" };
const file = JSON.parse(readFileSync(new URL("../../platform/social-agent/social.network.json", import.meta.url), "utf8"));
file.tools[0].tools[0].url = origin + "/mcp";

function reply(url: string, data: unknown, status = 200) {
  const response = status === 202 ? new Response(null, { status }) : Response.json(data, { status });
  return Object.defineProperty(response, "url", { value: url });
}

function connect(authorized = () => true) {
  return createPublicPeer("SOCIAL", origin, new AbortController().signal, createReadLedger(localLimits()),
    authorized, () => true);
}

test("R01 selects exactly one named row. R03/R02 and MCP discovery pin only the first approved file", async t => {
  let approved = false;
  const peer = connect(() => approved);
  const calls: string[] = [];
  let files = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(init.mode, "cors");
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "manual");
    if (!init.body) {
      calls.push(url);
      assert.equal(init.headers, undefined);
      if (url === origin + "/agent-manifest.json") return reply(url, {
        networks: [{ ...row, name: "OTHER", hocon: "other.json" }, row] });
      if (url === origin + "/" + row.hocon) return reply(url, ++files === 1 ? { ...file, llm_config: { class: "Config" } } : {});
      assert.fail("unexpected file");
    }
    assert.equal(url, origin + "/mcp");
    const { method, id } = JSON.parse(String(init.body));
    calls.push(method);
    if (method === "notifications/initialized") return reply(url, null, 202);
    const result = method === "initialize" ? {
      protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "Weave-public" },
    } : { tools: [{ name: "lookup_profile", annotations: { readOnlyHint: true },
      inputSchema: { type: "object", properties: { alias: file.tools[0].function.parameters.properties.alias },
        additionalProperties: false, required: ["alias"] } }] };
    return reply(url, { jsonrpc: "2.0", id, result });
  });
  await assert.rejects(peer.connect(), { code: "WITHDRAWN" });
  assert.deepEqual(calls, []);
  approved = true;
  const first = await peer.connect();
  first.available.push("get_post_public");
  first.agent.name = "Changed";
  const next = await peer.connect();
  assert.equal(next.agent.name, row.front_man);
  assert.deepEqual(next.available, ["lookup_profile"]);
  assert.equal(peer.accepts("get_post_public", { service: "PHOTO", postId: "17" }), false);
  assert.equal(peer.accepts("lookup_profile", { alias: "test" }), true);
  assert.deepEqual(calls, [origin + "/agent-manifest.json", origin + "/" + row.hocon,
    "initialize", "notifications/initialized", "tools/list"]);
  peer.discard(true);
  assert.equal(peer.accepts("lookup_profile", { alias: "test" }), false);
  await assert.rejects(peer.connect());
  await assert.rejects(connect().connect()); // new approval reads a changed, invalid definition
  assert.equal(files, 2);
  assert.equal(calls.length, 7);
});

for (const scenario of ["duplicate", "wrong name", "wrong front", "port", "cors", "404", "withdraw"]) {
  test(scenario + " stops setup before MCP", async t => {
    const peer = connect();
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      calls.push(url);
      if (url === origin + "/agent-manifest.json") {
        const networks = scenario === "duplicate" ? [row, row] :
          scenario === "wrong name" ? [{ ...row, name: "social" }] :
          scenario === "wrong front" ? [{ ...row, front_man: "Unknown" }] : [row];
        return reply(url, { networks });
      }
      if (scenario === "cors") throw new TypeError("CORS");
      if (scenario === "withdraw") peer.discard(false);
      return reply(scenario === "port" ? origin + ":444/" + row.hocon : url, file, scenario === "404" ? 404 : 200);
    });
    await assert.rejects(peer.connect());
    assert.deepEqual(calls, [origin + "/agent-manifest.json", origin + "/" + row.hocon]
      .slice(0, ["duplicate", "wrong name", "wrong front"].includes(scenario) ? 1 : 2));
  });
}
