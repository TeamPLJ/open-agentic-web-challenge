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
  ["who pays and keeps records", /Your provider may charge your account and keep records/],
  ["that nothing is sent on save", /Saving sends nothing/],
] as const) {
  test(`the settings say ${name}`, () => {
    assert.match(settings, said);
  });
}

test("the settings offer only the visitor's own model, with no default route to pick", () => {
  assert.doesNotMatch(settings, /DEFAULT|Default model|publisher.funded|\/llm\b/);
  assert.match(settings, /<select id="provider-choice"><option value="">Custom provider<\/option><\/select>/);
  assert.match(settings, /<input id="model-provider"[\s\S]*<p id="provider-note" role="status"/);
});

test("one key save confirms the destination and cost, with an empty password field", () => {
  assert.equal(settings.match(/<form\b/g)?.length, 1);
  assert.match(settings, /<label for="model-key">API key<\/label>/);
  assert.match(settings, /<input id="model-key" type="password" data-agent-check="key"[^>]*autocomplete="off"/);
  assert.doesNotMatch(settings, /<input id="model-key"[^>]*\b(value|name)=/);
  assert.match(settings, /data-agent-check="key-save" aria-describedby="destination billing">Confirm and save key/);
});

test("one agent entry precedes private intake and keeps its own data boundary", () => {
  assert.doesNotMatch(page, /public chat/i);
  assert.match(page, /data-agent-check="start">New case/);
  assert.ok(page.indexOf('id="model-settings"') < page.indexOf('id="consultation"'));
  assert.ok(page.indexOf('id="consultation"') < page.indexOf('id="intake"'));
  const chat = page.slice(page.indexOf('<section id="consultation"'), page.indexOf('<section id="investigation"'));
  assert.doesNotMatch(chat, /type="file"|name="reason"|name="subject"/);
  assert.match(chat, /data-testid="chat-input" data-agent-check="input"/);
  assert.match(chat, /data-testid="chat-run" data-agent-check="send"/);
  assert.match(chat, /Keep case statements/);
  assert.match(chat, /Withdraw or end the session to stop/);
  assert.equal(page.match(/data-agent-check=/g)?.length, 5);
});
