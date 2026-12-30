import assert from "node:assert/strict";
import { test } from "node:test";
import { publicFiles, settings } from "../../../scripts/sites.ts";
import { sites } from "../../site-config.ts";
import { publicTools } from "../../platform/server/mcp-rpc.ts";
import { socialOptions } from "../../platform/social-mcp/options.ts";
import { videoOptions } from "../../platform/video-mcp/options.ts";
import { loadDeskNetwork } from "../executor/desk-network.ts";
import { createPublicLookup } from "../executor/public-lookup.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import { caseModel } from "./case-model.ts";

test("both configured peer origins can be replaced without granting the old ones or changing the protocol", async t => {
  // Stand in for the build's generated site-config. Generate all public files
  // against the original template first. No live traffic or runtime URL override.
  const config = settings("standalone", "");
  const partners = [config.SOCIAL, config.VIDEO];
  for (const row of partners) {
    row.host = "alternate-" + row.site.toLowerCase() + ".example";
    row.origin = "https://" + row.host;
  }
  const files = new Map<string, unknown>();
  const schemas = new Map<string, ReturnType<typeof publicTools>>();
  for (const { site, origin } of [config.DESK, ...partners]) {
    const published = publicFiles(site, config);
    for (const [name, data] of Object.entries(published)) files.set(origin + "/" + name, data);
    if (site !== "DESK") {
      const definition = published[site.toLowerCase() + ".network.json"];
      const options = site === "SOCIAL" ? socialOptions : videoOptions;
      schemas.set(origin, publicTools(options, definition.tools[0].function.parameters.properties));
    }
  }
  const original = structuredClone(sites);
  for (const row of partners) {
    t.after(() => { Object.assign(sites[row.site], original[row.site]); });
    Object.assign(sites[row.site], row);
  }

  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { origin, pathname } = new URL(url);
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(new Headers(init.headers).has("Authorization"), false);
    function reply(data: unknown) {
      const response = data === undefined ? new Response(null, { status: 202 }) : Response.json(data);
      response.headers.set("access-control-allow-origin", "*");
      return Object.defineProperty(response, "url", { value: url });
    }
    if (origin === config.DESK.origin) {
      assert.ok(files.has(url));
      return reply(files.get(url));
    }
    const partner = partners.find(row => row.origin === origin);
    assert.ok(partner);
    assert.equal(init.mode, "cors");
    assert.equal(init.redirect, "manual");
    const rpc = init.body && JSON.parse(String(init.body));
    calls.push(origin + "/" + (rpc?.method ?? pathname.slice(1)));
    if (!rpc) {
      assert.ok(files.has(url));
      return reply(files.get(url));
    }
    assert.equal(pathname, "/mcp");
    const options = partner.site === "SOCIAL" ? socialOptions : videoOptions;
    const { method, id, params } = rpc;
    if (method === "notifications/initialized") return reply(undefined);
    const respond = (result: unknown) => reply({ jsonrpc: "2.0", id, result });
    if (method === "initialize") return respond({
      protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: options.serverName },
    });
    if (method === "tools/list") return respond({ tools: schemas.get(origin) });
    assert.equal(method, "tools/call");
    assert.equal(params.name, "get_post_public");
    assert.deepEqual(params.arguments, partner.site === "SOCIAL"
      ? { service: "PROFILE", postId: "17" } : { service: "VIDEO", postId: "51" });
    return respond({ isError: false, structuredContent: options.prepare(params.name, params.arguments)?.([]) });
  });

  const network = await loadDeskNetwork(config.DESK.origin);
  const expires = Date.now() + 60_000;
  const owner = { caseId: "case-A", person: "person-A" };
  const desk = startInvestigation({ ...owner, subject: "SELF_ADULT", region: "US", type: "SYNTHETIC",
    types: ["SYNTHETIC"], intimate: true, captures: [],
    addresses: [config.SOCIAL.origin + "/PROFILE/17", config.VIDEO.origin + "/VIDEO/51"],
  }, site => ({ ...owner, site, origin: config[site].origin, space: 1, tab: "tab-A", session: "session-" + site,
    account: "account-A", expires }), network);
  assert.ok("authorize" in desk);
  t.after(() => desk.close());
  const model = caseModel(network, {
    async askForLookup(messages) {
      const { choices, target, status } = JSON.parse(messages[1].content);
      if (target) return { reply: JSON.stringify({ action: "get_post_public", args: target }) };
      if (status === "EMPTY") return { reply: JSON.stringify({ reply: "finish" }) };
      const preferred = choices.find((item: { delegate: string }) => item.delegate === config.VIDEO.origin + "/VIDEO");
      return { reply: JSON.stringify(preferred ?? choices[0]) };
    },
    showState() { assert.fail(); },
  }, () => {});
  const reads = createPublicLookup(desk, model);
  const consent = { lookup: true, scope: "TARGETS" } as const;
  for (const { site, origin } of partners) {
    assert.deepEqual(network.allowedPeers(site, original[site].origin), []);
    assert.equal(reads.approve(site, original[site].origin, consent), false);
    assert.equal(reads.approve(site, origin, consent), true);
  }
  assert.equal(calls.length, 0);
  for (const { site, origin } of [config.VIDEO, config.SOCIAL]) {
    const plan = await model.choose(reads.view(), new AbortController().signal);
    assert.ok("site" in plan && plan.site === site);
    assert.deepEqual(await reads.run(reads.request(plan)),
      { state: site === "VIDEO" ? "REPLAN" : "END_CLUE", code: "EMPTY", ...(site === "SOCIAL" && { finishProposed: true }) });
    assert.deepEqual(calls.splice(0), ["agent-manifest.json", site.toLowerCase() + ".network.json",
      "initialize", "notifications/initialized", "tools/list", "tools/call"].map(step => origin + "/" + step));
    reads.withdraw(site);
    assert.equal((await reads.run(reads.request(plan))).state, "STOP");
    assert.equal(calls.length, 0);
  }
});
