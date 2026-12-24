import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lookupPeerNetworkWithReason } from "../index.mjs";
import { createPeerSession } from "../session.mjs";

const origin = "https://social.example";
const hocon = "./social.network.json";
const row = { name: "SOCIAL", front_man: "SocialAgent", hocon };
const input = { origin, approved: origin, networks: [{ ...row, name: "OTHER" }, row],
  requested: row.name, consent: true, cookies: false, redirect: "" };
const file = JSON.parse(readFileSync(new URL("../../../platform/social-agent/social.network.json", import.meta.url)));
file.tools[0].tools[0].url = origin + "/mcp";
const result = { network: row.name, definition: hocon };

test("only validatedLookup binds the selected row, resolved URL, parsed file and live approval", async () => {
  const session = createPeerSession();
  let requests = 0;
  const request = async () => Response.json(++requests === 1 ? file : {});
  assert.equal((await session.validatedLookup(input, { request })).reason, "ORIGIN_NOT_APPROVED");
  assert.equal(requests, 0);
  session.approve(origin);
  const pending = structuredClone(input);
  const reading = session.validatedLookup(pending, { request });
  pending.networks[1].name = "CHANGED";
  const outcome = await reading;
  assert.deepEqual(outcome.result, result);
  assert.deepEqual(outcome.verified.row, row);
  assert.equal(outcome.verified.url, origin + "/social.network.json");
  assert.equal(outcome.verified.origin, origin);
  assert.equal(outcome.verified.start, row.front_man);
  assert.deepEqual(outcome.verified.body, file);
  assert.equal(outcome.verified.current(), true);
  assert.equal(requests, 1);
  assert.equal((await session.validatedLookup(input, { request })).reason, "DEFINITION_INVALID");
  assert.equal(requests, 2);
  assert.deepEqual(await lookupPeerNetworkWithReason(input, { request }), { result });
  assert.deepEqual(await session.lookup(input, { request }), { result });
  session.withdrawConsent();
  session.approve(origin);
  assert.equal(outcome.verified.current(), false);
  const next = await session.validatedLookup(input, { request: async () => Response.json(file) });
  assert.notEqual(outcome.verified.generation, next.verified.generation);
});

for (const [reason, revoke] of [
  ["ORIGIN_CHANGED", session => session.approve("https://video.example")],
  ["SETTINGS_CHANGED", session => session.changeSettings()],
  ["CONSENT_WITHDRAWN", session => session.withdrawConsent()],
]) {
  test(reason + " discards both the manifest approval and the pending definition across reapproval", async () => {
    const session = createPeerSession();
    session.approve(origin);
    const active = session.capture(origin);
    const pending = session.validatedLookup(input, { request: async () => Response.json(file) });
    revoke(session);
    session.approve(origin);
    assert.equal(active(), false);
    const outcome = await pending;
    assert.equal(outcome.reason, reason);
    assert.equal("verified" in outcome, false);
    assert.equal("selection" in outcome, false);
  });
}

for (const [name, change] of [
  ["include", f => { f.tools[0].function.include = "copy.json"; }],
  ["unresolved", f => { f.tools[0].instructions = "${OTHER}"; }],
  ["missing reference", f => f.tools[0].tools.push("Absent")],
  ["name only", f => f.tools.push({ name: "Ghost" })],
  ["wrong start", f => { f.tools[0].name = "Other"; }],
]) {
  test(name + " cannot produce an executable result", async () => {
    const session = createPeerSession();
    session.approve(origin);
    const altered = structuredClone(file);
    change(altered);
    const outcome = await session.validatedLookup(input, { request: async () => Response.json(altered) });
    assert.deepEqual(outcome.result, { state: "INVALID" });
    assert.equal(outcome.reason, name === "include" ? "DEFINITION_HAS_INCLUDE" : "DEFINITION_INVALID");
    assert.equal("verified" in outcome, false);
  });
}
