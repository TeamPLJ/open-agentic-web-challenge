import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createByokChat } from "./byok.ts";
import { runAgent } from "./run-agent.ts";
import { chatPanel } from "./ui/chat-panel.ts";
import { settingsPanel } from "./ui/settings-panel.ts";

const preset = { name: "Fixture", provider: "https://fixture.example/v1", model: "fixture-chat" };
const token = "tab-only-token";

class Field extends EventTarget {
  value = "";
  textContent = "";
  disabled = false;
  focused = false;
  style = {};
  setAttribute() {}
  before() {}
  replaceChildren(...fields: Field[]) { this.children = fields; }
  children: Field[] = [];
  get childElementCount() { return this.children.length; }
  add(option: Field) { this.children.push(option); }
  append(line: Field) { this.children.push(line); }
  focus() { this.focused = true; }
  enter(value: string, event = "input") {
    this.value = value;
    this.dispatchEvent(new Event(event));
  }
  async submit() {
    assert.equal(this.dispatchEvent(new Event("submit", { cancelable: true })), false);
    await new Promise(setImmediate);
  }
}

function screen(t: TestContext) {
  const fields = new Map<string, Field>();
  function field(selector: string) {
    if (!fields.has(selector)) fields.set(selector, new Field());
    return fields.get(selector)!;
  }
  for (const [key, value] of Object.entries({
    document: { querySelector: field, createElement: () => new Field() },
    Option: class { constructor(name: string) { assert.equal(name, preset.name); } },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: "Noted" } }] }));
  const chat = createByokChat(runAgent);
  const save = t.mock.method(chat, "save");
  const draws = [settingsPanel(chat, [preset]), chatPanel].map(panel => panel(chat.session, redraw));
  function redraw() { for (const draw of draws) draw(chat.session.view()); }
  redraw();
  return {
    field, fetch, save, session: chat.session, input: field('[data-testid="chat-input"]'),
    key: field('[data-agent-check="key"]'), form: field("#key-form"), send: field("#chat-form"),
  };
}

test("public draft survives SETUP and a single preset save, then only Send starts a call", async t => {
  const { field, fetch, save, input, key, form, send } = screen(t);
  field('[data-agent-check="start"]').dispatchEvent(new Event("click"));
  assert.equal(input.focused, true);
  input.enter("Public draft");
  await send.submit();
  assert.equal(input.value, "Public draft");
  field("#provider-choice").enter(preset.name, "change");
  assert.equal(field("#model-provider").value, preset.provider);
  assert.equal(field("#model-name").value, preset.model);
  assert.equal(key.value, "");
  key.enter(token);
  assert.ok(field("#destination").textContent.includes(preset.provider + "/chat/completions"));
  assert.ok(!field("#destination").textContent.includes(token));
  await form.submit();
  assert.equal(save.mock.calls[0]!.arguments[0]?.origin, "PRESET");
  assert.equal(input.value, "Public draft");
  assert.equal(key.value, "");
  assert.equal(fetch.mock.callCount(), 0);
  await send.submit();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(input.value, "");
  assert.equal(field('[data-testid="chat-reply"]').children[0]?.textContent, "Noted");
});

test("a silent address substitution requires fresh review, and a failed call preserves the message", async t => {
  const { field, fetch, save, session, input, key, form, send } = screen(t);
  field("#provider-choice").enter(preset.name, "change");
  field("#model-name").enter("other");
  key.enter(token);
  field("#model-provider").value = "https://changed.example/v1";
  await form.submit();
  assert.equal(save.mock.callCount(), 0);
  assert.equal(session.view().keyHeld, false);
  assert.match(field("#destination").textContent, /changed\.example\/v1\/chat\/completions/);
  assert.equal(field("#model-name").value, "other");
  input.enter("Still mine");
  await send.submit();
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(key.value, "");
  key.enter(token);
  await form.submit();
  assert.equal(save.mock.calls[0]!.arguments[0]?.origin, undefined);
  fetch.mock.mockImplementation(async () => new Response("", { status: 401 }));
  await send.submit();
  assert.equal(input.value, "Still mine");
  assert.equal(session.view().error?.display, "SETUP");
  await send.submit();
  assert.equal(fetch.mock.callCount(), 1);
});

test("editing a preset model preserves its address source and a blank key disables the route", async t => {
  const { field, save, session, key, form } = screen(t);
  field("#provider-choice").enter(preset.name, "change");
  field("#model-name").enter("custom");
  key.enter(token);
  await form.submit();
  assert.equal(save.mock.calls[0]!.arguments[0]?.origin, "PRESET");
  assert.equal(session.view().model?.ready, true);
  await form.submit();
  assert.equal(session.view().keyHeld, false);
  assert.equal(session.view().model?.ready, false);
});

test("key-first keeps only the initial HTTPS selection, never transfers a key to a replacement", async t => {
  const { field, fetch, key, form, session } = screen(t);
  key.enter(token);
  field("#provider-choice").enter(preset.name, "change");
  assert.equal(key.value, token);
  await form.submit();
  assert.ok(session.view().keyHeld);
  assert.equal(fetch.mock.callCount(), 0);
  key.enter(token);
  field("#model-provider").enter("https://other.example/v1");
  assert.equal(key.value, "");
  assert.equal(session.view().model?.ready, false);
  assert.equal(fetch.mock.callCount(), 0);
});

test("the optional connection check times out at 30 seconds without losing a key or draft", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { field, fetch, session, key, input, form } = screen(t);
  field("#provider-choice").enter(preset.name, "change");
  key.enter(token);
  await form.submit();
  input.value = "unsent draft";
  fetch.mock.restore();
  let signal: AbortSignal | null | undefined;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    signal = init.signal;
    return new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(Error("stopped"))));
  });
  field("#test-model").dispatchEvent(new Event("click"));
  await new Promise(setImmediate);
  t.mock.timers.tick(29_999);
  assert.equal(signal?.aborted, false);
  assert.equal(field("#test-model").disabled, true);
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(signal?.aborted, true);
  assert.equal(field("#test-model").disabled, false);
  assert.match(field("#test-result").textContent, /timed out/);
  assert.equal(input.value, "unsent draft");
  assert.equal(session.view().keyHeld, true);
  assert.deepEqual(session.view().replies, []);
});
