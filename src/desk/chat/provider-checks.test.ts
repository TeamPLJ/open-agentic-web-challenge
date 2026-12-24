/** What the screen can tell about a provider address before any call. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { canCallDirectly, providerNote } from "./provider-checks.ts";
import { connectRouter } from "./connect-router.ts";
import { createChatSession } from "./session.ts";

for (const [address, direct] of [
  ["https://model.example/v1", true],
  ["model.example", true],
  ["http://localhost:11434/v1", true],
  ["http://127.0.0.1:8080", true],
  ["http://[::1]:8080", true],
  ["http://model.example/v1", false],
  ["ftp://model.example", false],
  ["https://", false],
] as const) {
  test(`${address} ${direct ? "can" : "cannot"} be called from the browser with a key`, () => {
    assert.strictEqual(canCallDirectly(address), direct);
  });
}

for (const [address, noted] of [
  ["https://api.anthropic.com/v1", true],
  ["API.Anthropic.com", true],
  ["https://anthropic.com", true],
  ["https://anthropic.com.example/v1", false],
  ["https://notanthropic.com", false],
  ["https://model.example/anthropic.com", false],
  ["", false],
  ["https://", false],
] as const) {
  test(`${address || "an empty address"} ${noted ? "has" : "has no"} provider note`, () => {
    assert.strictEqual(providerNote(address) !== "", noted);
  });
}

test("the screen's checks ask for setup where the key cannot go, and for the default route", async () => {
  const session = createChatSession({
    configureModel: connectRouter({ defaultAvailable: false, direct: canCallDirectly }),
    runAgent: async () => ({ reply: "ok" }),
  });
  await session.saveKey("sk-fake");
  await session.saveSettings({ mode: "BYOK", provider: "http://model.example/v1", model: "demo" });
  assert.strictEqual(session.view().error?.display, "SETUP");
  await session.saveSettings({ mode: "DEFAULT" });
  assert.strictEqual(session.view().error?.display, "SETUP");
  await session.saveSettings({ mode: "BYOK", provider: "https://model.example/v1", model: "demo" });
  // The key is not carried to another address.
  await session.saveKey("sk-fake");
  assert.strictEqual(session.view().model?.ready, true);
});
