/** The page as it is shipped: each area of the screen has a name to be found by. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dataScope } from "./provider-checks.ts";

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
  assert.match(settings, /<select id="provider-choice"><option value="" selected disabled>Choose a provider<\/option><option value="custom">Custom provider<\/option><\/select>/);
  assert.match(settings, /<div id="setup-fields" hidden>[\s\S]*<input id="model-provider"[\s\S]*<div id="provider-note" role="status"/);
});

test("one key save confirms the destination and cost, with an empty password field", () => {
  assert.equal(settings.match(/<form\b/g)?.length, 1);
  assert.match(settings, /<label for="model-key">API key<\/label>/);
  assert.match(settings, /<input id="model-key" type="password" data-agent-check="key"[^>]*autocomplete="off"/);
  assert.doesNotMatch(settings, /<input id="model-key"[^>]*\b(value|name)=/);
  assert.match(settings, /data-agent-check="key-save" aria-describedby="destination billing">Confirm and save key/);
});

test("one composer sends whole messages and keeps forms and attachments separate", () => {
  assert.doesNotMatch(page, /public chat/i);
  assert.match(page, /id="start-intake" type="button" aria-controls="model-settings">Get started/);
  assert.doesNotMatch(page, /data-agent-check="start"/);
  assert.ok(page.indexOf('id="model-settings"') < page.indexOf('id="consultation"'));
  assert.ok(page.indexOf('id="consultation"') < page.indexOf('id="intake"'));
  const chat = page.slice(page.indexOf('<section id="consultation"'), page.indexOf('<section id="investigation"'));
  assert.doesNotMatch(chat, /type="file"|name="reason"|name="subject"/);
  assert.match(chat, /data-testid="chat-input" data-agent-check="input"/);
  assert.match(chat, /data-testid="chat-run" aria-label="Send message" data-agent-check="send"/);
  assert.match(chat, /id="message-target">Your AI<\/bdi> · Full message may be sent · Charges may apply/);
  assert.match(chat, /id="chat-scope"[\s\S]*Enter or the arrow sends. Shift\+Enter adds a line/);
  assert.match(dataScope, /each whole message, including sensitive details/);
  assert.match(dataScope, /Photos, device comparison values and separate private answers stay off the model route/);
  assert.doesNotMatch(page, /Send public text|Send selection only/i);
  assert.match(chat, /role="log"[\s\S]*<form id="chat-form">[\s\S]*id="chat-message"/);
  assert.doesNotMatch(chat, /<footer\b|id="case-travel"/);
  assert.match(page, /id="withdraw-info">This clears your conversation, unsent message, key, investigation data and reports from this tab/);
  assert.equal(page.match(/data-agent-check=/g)?.length, 4);
});

test("connection consent starts unchecked and explains withdrawal without a direct entry bypass", () => {
  const checkbox = settings.match(/<input id="provider-consent"[^>]*>/g);
  assert.equal(checkbox?.length, 1);
  assert.match(checkbox![0], /type="checkbox"[^>]*aria-describedby="consent-notice consent-stop consent-error"/);
  assert.doesNotMatch(checkbox![0], /\bchecked\b/);
  assert.match(settings, /id="consent-stop">[^<]*Disconnect AI in Settings[^<]*ends site permissions[^<]*Earlier messages cannot be recalled/);
  assert.doesNotMatch(page, /id="private-entry"|Enter details directly/);
  assert.match(settings, /id="disconnect-provider"[^>]*>Disconnect AI</);
  assert.match(settings, /id="edit-model"[^>]*>Edit</);
  assert.match(settings, /id="cancel-model-edit"[^>]*>Cancel</);
  assert.match(settings, /id="reset-model"[^>]*>Restore default</);
});

test("five phases, navigation and withdrawal precede the conversation", () => {
  const top = page.slice(0, page.indexOf('id="assistant-shell"'));
  const phases = /<ol id="case-phases"[^>]*>([\s\S]*?)<\/ol>/.exec(top);
  assert.deepEqual(phases?.[1].match(/(?<=<li>)[^<]+/g), ["Start", "Tell us", "Access", "Review", "Receipt"]);
  assert.match(top, /id="case-travel"[^>]*>[\s\S]*id="step-back" aria-label="Previous"[\s\S]*id="case-jump"[^>]*aria-label="Case steps"[\s\S]*id="step-forward" aria-label="Next"[\s\S]*id="withdraw"[^>]*>Withdraw</);
});

test("Your data discloses the current provider, privacy and withdrawal in English", () => {
  assert.match(page, /<html lang="en"/);
  assert.match(page, /id="data-link"[^>]*aria-haspopup="dialog"><svg aria-hidden="true"[^]*?<\/svg> Your data</);
  const dialog = page.match(/<dialog id="retention"[\s\S]*?<\/dialog>/)?.[0] ?? "";
  assert.match(dialog, /id="data-provider">No AI connected/);
  assert.match(dialog, /Attached photos, comparison values and separate private answers stay on this device/);
  assert.match(dialog, /id="data-scope"[^<]*<\/span> Your provider may charge per call and process data abroad/);
  assert.match(dialog, /id="data-withdraw"[^>]*>Withdraw and end session</);
  assert.doesNotMatch(page, /permission-language|[가-힣]/);
});

test("home offers return, preservation and explicit session end in order", () => {
  const dialog = page.match(/<dialog id="home-dialog"[\s\S]*?<\/dialog>/)?.[0] ?? "";
  assert.deepEqual(Array.from(dialog.matchAll(/<button[^>]*>([^<]+)</g), match => match[1]),
    ["Return to case", "Keep open and go home", "End session and go home"]);
  assert.match(dialog, /id="park-case"[^>]*aria-describedby="keep-note"[\s\S]*id="keep-note">[^<]*key stay in this tab/);
  assert.match(dialog, /id="leave-case"[^>]*aria-describedby="end-note"[\s\S]*id="end-note">Clears this tab/);
});
