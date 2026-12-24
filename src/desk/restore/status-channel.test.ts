import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { siteOrigin } from "../executor/public-lookup.ts";
import { statusChannel, verifySite, type StatusLogin } from "./status-channel.ts";

const origin = siteOrigin("SOCIAL");

/** The published SOCIAL files with `change` applied to the definition, and the requests made for them. */
function site(t: TestContext, change: (file: any) => void = () => {}) {
  const definition = JSON.parse(readFileSync(new URL("../../platform/social-agent/social.network.json", import.meta.url), "utf8"));
  definition.tools[0].tools[0].url = origin + "/mcp";
  change(definition);
  const manifest = { networks: [{ name: "SOCIAL", front_man: "SocialAgent", hocon: "social.network.json" }] };
  const requests: { url: string; init: RequestInit }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    const response = Response.json(url === origin + "/agent-manifest.json" ? manifest : definition);
    return Object.defineProperty(response, "url", { value: url });
  });
  return requests;
}

const verify = () => verifySite("SOCIAL", new AbortController().signal, () => true);

test("the status path reads the approved site's files without credentials, referrer or redirects", async t => {
  const requests = site(t);
  await verify();
  assert.deepEqual(requests.map(request => request.url), [origin + "/agent-manifest.json", origin + "/social.network.json"]);
  for (const { init } of requests) {
    assert.equal(init.mode, "cors");
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers, undefined);
  }
});

// These pass the desk's own shape check, so only R02 can turn them away (#100).
for (const [name, change] of [
  ["a nested include", (file: any) => { file.metadata.blob = { include: "other.json" }; }],
  ["an unexpanded value in the instructions", (file: any) => { file.tools[0].instructions = "${PEER_PLAN}"; }],
  ["a rule that hands over all private data", (file: any) => { file.tools[0].allow = { sly_data: true }; }],
] as const) {
  test(`a definition with ${name} fails R02 and no site window is contacted`, async t => {
    site(t, change);
    await assert.rejects(verify());
    let messages = 0;
    const target = { closed: false, postMessage: () => { messages++; } } as unknown as Window;
    await assert.rejects(statusChannel(() => target, { account: "U1", session: "S1" } as StatusLogin, "SOCIAL", false,
      new AbortController().signal, () => true, () => true));
    assert.equal(messages, 0);
  });
}
