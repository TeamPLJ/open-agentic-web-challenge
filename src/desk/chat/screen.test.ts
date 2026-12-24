/** The page as it is shipped: each area of the screen has a name to be found by. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const page = readFileSync(new URL("ui/index.html", import.meta.url), "utf8");

for (const [area, named] of [
  ["settings", /<section\b[^>]*aria-label="Model settings"/],
  ["input", /<label for="chat-message">Message<\/label>[\s\S]*<textarea id="chat-message" data-testid="chat-input"/],
  ["run", /<button\b[^>]*data-testid="chat-run"[^>]*>Send<\/button>/],
  ["reply", /<div\b[^>]*data-testid="chat-reply"[^>]*aria-label="Replies"/],
  ["error", /<p\b[^>]*data-testid="chat-error" role="alert" aria-label="Error"/],
] as const) {
  test(`the ${area} area has an accessible name`, () => {
    assert.match(page, named);
  });
}

const settings = /<section id="model-settings"[\s\S]*?<\/section>/.exec(page)?.[0] ?? "";

for (const [name, said] of [
  ["where the key goes", /Your key is sent only to the provider you select\./],
  ["that a provider may block browser calls", /Some providers \(for example, Anthropic\) need direct browser access to be allowed, and your organization's settings may block it\./],
  ["that the model route is a real one", /The model route also uses real tools and the network\./],
] as const) {
  test(`the settings say ${name}`, () => {
    assert.match(settings, said);
  });
}

test("the settings offer only the visitor's own model, with no default route to pick", () => {
  assert.doesNotMatch(settings, /<select\b|value="DEFAULT"|Default model/);
  assert.match(settings, /<input id="model-provider"[\s\S]*<p id="provider-note" role="status"/);
});
