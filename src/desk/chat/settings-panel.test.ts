import { outgoing } from "./ui/public-range.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createByokChat } from "./byok.ts";
import { runAgent } from "./run-agent.ts";
import { lifecycle } from "./ui/lifecycle.ts";
import { chatPanel } from "./ui/chat-panel.ts";
import { settingsPanel } from "./ui/settings-panel.ts";

const preset = { name: "Fixture", provider: "https://fixture.example/v1", model: "fixture-chat" };
const token = "tab-only-token";

class Field extends EventTarget {
  value = "";
  textContent = "";
  disabled = false;
  focused = false;
  checked = false;
  hidden = false;
  onclick?: () => void;
  click() {
    assert.ok(!this.disabled && !this.hidden);
    this.onclick?.();
    this.dispatchEvent(new Event("click"));
  }
  check(checked: boolean) {
    assert.equal(this.disabled, false);
    this.checked = checked;
    this.dispatchEvent(new Event("change"));
  }
  select() {}
  reset() { this.dispatchEvent(new Event("reset")); }
  style = {};
  setAttribute() {}
  getAttribute() { return ""; }
  classList = { toggle() {} };
  before() {}
  replaceChildren(...fields: Field[]) { this.children = fields; }
  children: Field[] = [];
  get childElementCount() { return this.children.length; }
  querySelectorAll(selector: string): Field[] {
    assert.equal(selector,"[data-failed], [data-unsent-edit]");
    return this.children.flatMap(child => [
      ...(child.dataset.failed !== undefined || child.dataset.unsentEdit !== undefined ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  dataset:Record<string,string> = {};
  remove() { this.hidden = true; }
  add(option: Field) { this.children.push(option); }
  append(...lines: Field[]) { this.children.push(...lines); }
  focus() { this.focused = true; }
  enter(value: string, event = "input") {
    this.value = value;
    this.dispatchEvent(new Event(event));
  }
  setSelectionRange() {}
  async submit(input?: Field) {
    const event = new Event("submit", { cancelable: true });
    if (input) outgoing.set(event, { message: input.value, remaining: "" });
    assert.equal(this.dispatchEvent(event), false);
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
    window: new EventTarget(),
    document: {
      querySelector: field, createElement: () => new Field(),
      querySelectorAll: (selector: string) => {
        assert.equal(selector, "form");
        return [field("#key-form"), field("#chat-form")];
      },
    },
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
  const saveAgreed = t.mock.method(chat, "saveAgreed");
  const draws = [settingsPanel(chat, [preset]), chatPanel, lifecycle].map(panel => panel(chat.session, redraw));
  function redraw() { for (const draw of draws) draw(chat.session.view()); }
  redraw();
  return {
    field, fetch, saveAgreed, consent: field("#provider-consent"), session: chat.session, input: field('[data-testid="chat-input"]'),
    key: field('[data-agent-check="key"]'), form: field("#key-form"), send: field("#chat-form"),
  };
}

test("113 automatic step calls are disclosed before consent, except for a test-only provider", t => {
  const { field, consent, fetch } = screen(t);
  field("#provider-choice").enter(preset.provider, "change");
  assert.equal(consent.checked, false);
  const notice = field("#consent-notice");
  const policy = () => field("#provider-note").children.map(p => p.textContent).join(" ");
  for (const part of ["automatically", "topics", "current step", "sites", "comparison method",
    "available actions", "counts", "hold and receipt status", "Fees may apply", "human review",
    "original requests", "whole message", "Photos, device comparison values and separate private answers"])
    assert.ok(policy().includes(part), part);
  assert.match(notice.textContent, /full messages.*automatically/);
  assert.equal(consent.checked, false);
  field("#model-provider").enter("https://api.otari.ai/api/v1");
  assert.match(notice.textContent, /Only a fixed connection test/);
  assert.doesNotMatch(notice.textContent + policy(), /current step|original requests|comparison method/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("a draft survives refusal and setup, then only Send starts a call", async t => {
  const { field, consent, fetch, saveAgreed, input, key, form, send } = screen(t);
  field('[data-agent-check="start"]').dispatchEvent(new Event("click"));
  assert.equal(input.focused, true);
  input.enter("My draft");
  await send.submit();
  assert.equal(fetch.mock.callCount(), 0);
  await send.submit(input);
  assert.equal(input.value, "My draft");
  field("#provider-choice").enter(preset.provider, "change");
  assert.equal(field("#model-provider").value, preset.provider);
  assert.equal(field("#model-name").value, preset.model);
  assert.equal(key.value, "");
  key.enter(token);
  assert.ok(field("#destination").textContent.includes(preset.provider + "/chat/completions"));
  assert.ok(!field("#destination").textContent.includes(token));
  assert.equal(consent.checked, false);
  const notice = field("#consent-notice").textContent + " " +
    field("#provider-note").children.map(p => p.textContent).join(" ");
  for (const part of ["Fixture", "fixture.example", preset.model, "full messages", "sensitive", "log purpose and duration", "Charges"])
    assert.ok(notice.includes(part), part);
  assert.ok(!notice.includes(token));
  await form.submit();
  assert.equal(saveAgreed.mock.callCount(), 0);
  assert.equal(consent.focused, true);
  assert.match(field("#consent-error").textContent, /select the checkbox.*nothing was saved or sent/i);
  assert.doesNotMatch(field("#consent-error").textContent, /enter details directly/i);
  assert.equal(input.value, "My draft");
  assert.equal(key.value, token);
  consent.check(true);
  await form.submit();
  assert.equal(saveAgreed.mock.calls[0]!.arguments[0]?.origin, "PRESET");
  assert.equal(input.value, "My draft");
  assert.equal(key.value, "");
  assert.equal(fetch.mock.callCount(), 0);
  await send.submit(input);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(input.value, "");
  const turn = field('[data-testid="chat-reply"]').children[0];
  assert.deepEqual(turn.children.map(line => line.textContent), ["My draft", "Noted"]);
  const followUp = "내 답은 Yes입니다.\nWhat happens next?";
  input.enter(followUp);
  await send.submit(input);
  assert.equal(saveAgreed.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 2);
  const body = JSON.parse(String(fetch.mock.calls[1].arguments[1]?.body));
  assert.deepEqual(body.messages.slice(1), [{ role: "user", content: followUp }]);
  assert.doesNotMatch(JSON.stringify(body), /My draft/);
});

test("a silent address substitution requires fresh review, and a failed call preserves the message", async t => {
  const { field, consent, fetch, saveAgreed, session, input, key, form, send } = screen(t);
  field("#provider-choice").enter(preset.provider, "change");
  field("#edit-model").click();
  field("#model-name").enter("other");
  key.enter(token);
  consent.check(true);
  field("#model-provider").value = "https://changed.example/v1";
  await form.submit();
  assert.equal(saveAgreed.mock.callCount(), 0);
  assert.equal(session.view().keyHeld, false);
  assert.match(field("#destination").textContent, /changed\.example\/v1\/chat\/completions/);
  assert.equal(field("#model-name").value, "other");
  input.enter("Still mine");
  await send.submit(input);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(key.value, "");
  key.enter(token);
  assert.equal(consent.checked, false);
  consent.check(true);
  await form.submit();
  assert.equal(saveAgreed.mock.calls[0]!.arguments[0]?.origin, undefined);
  assert.equal(saveAgreed.mock.calls[0]!.arguments[0].provider, "https://changed.example/v1");
  fetch.mock.mockImplementation(async () => new Response("", { status: 401 }));
  await send.submit(input);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(session.view().keyHeld, false);
  assert.equal(session.view().modelFailure?.kind, "REFUSED");
  const turn = field('[data-testid="chat-reply"]').children.at(-1)!;
  assert.equal(turn.children[0].textContent, "Still mine");
  assert.equal(turn.children[2].children.length, 1);
  assert.equal(turn.children[2].children[0].textContent, "Review AI settings");
  assert.match(turn.children[1].textContent, /refused access/);
  input.enter("A different draft");
  await send.submit(input);
  assert.equal(session.view().error?.display, "SETUP");
  assert.equal(input.value, "A different draft");
  assert.equal(fetch.mock.callCount(), 1);
});

test("repeated save and cancelled comparisons preserve the active model until explicit disconnect", async t => {
  const { field, consent, saveAgreed, session, key, form } = screen(t);
  field("#provider-choice").enter(preset.provider, "change");
  field("#edit-model").click();
  const model = field("#model-name");
  const cancel = field("#cancel-model-edit");
  const restore = field("#reset-model");
  assert.equal(restore.hidden, true);
  model.enter("other");
  assert.equal(restore.hidden, false);
  cancel.click();
  assert.equal(model.value, preset.model);
  assert.equal(field("#edit-model").focused, true);
  field("#edit-model").click();
  model.enter("custom");
  key.enter(token);
  consent.check(true);
  await form.submit();
  assert.equal(saveAgreed.mock.calls[0]!.arguments[0]?.origin, "PRESET");
  assert.equal(session.view().model?.ready, true);
  await form.submit();
  field("#change-provider").click();
  assert.equal(consent.checked,false);
  field("#edit-model").click();
  restore.click();
  assert.equal(model.value, preset.model);
  assert.equal(restore.hidden, true);
  assert.equal(session.view().model?.ready, true);
  model.enter("unsaved");
  cancel.click();
  assert.equal(model.value, "custom");
  assert.equal(field("#model-id").textContent, "custom");
  assert.equal(field("#model-entry").hidden, true);
  assert.equal(field("#model-line").hidden, false);
  assert.equal(consent.checked, false);
  field("#cancel-comparison").click();
  assert.equal(consent.checked, true);
  assert.equal(key.value, "");
  // The password field is empty after saving, even while its route is active.
  assert.equal(saveAgreed.mock.callCount(), 1);
  assert.equal(session.view().keyHeld, true);
  assert.equal(session.view().model?.ready, true);
  field("#disconnect-provider").click();
  assert.equal(consent.checked,false);
  assert.equal(session.view().keyHeld, false);
  assert.equal(session.view().model?.ready, false);
});

test("selection starts without a destination and never transfers a key to another provider", async t => {
  const { field, consent, fetch, key, form, session } = screen(t);
  assert.equal(field("#setup-fields").hidden, true);
  key.enter(token);
  field("#provider-choice").enter(preset.provider, "change");
  assert.equal(key.value, "");
  assert.equal(consent.checked, false);
  key.enter(token);
  consent.check(true);
  await form.submit();
  assert.ok(session.view().keyHeld);
  assert.equal(fetch.mock.callCount(), 0);
  field("#change-provider").click();
  key.enter(token);
  assert.equal(consent.checked, false);
  consent.check(true);
  field("#model-provider").enter("https://other.example/v1");
  assert.equal(consent.checked, false);
  assert.equal(key.value, "");
  assert.equal(session.view().model?.ready, true);
  assert.ok(session.view().recipient?.includes("fixture.example"));
  assert.ok(!session.view().recipient?.includes("other.example"));
  assert.equal(fetch.mock.callCount(), 0);
});

test("the optional connection check times out at 30 seconds without losing a key or draft", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { field, consent, fetch, session, key, input, form } = screen(t);
  field("#provider-choice").enter(preset.provider, "change");
  key.enter(token);
  assert.equal(consent.checked, false);
  consent.check(true);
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

test("changing the forwarding recipient invalidates the displayed consent", async t => {
  const { field, consent, key, form, saveAgreed, fetch } = screen(t);
  field("#model-provider").enter("https://openrouter.ai/api/v1");
  field("#model-name").enter("vendor/fixture");
  assert.equal(field("#reset-model").hidden, true);
  assert.equal(field("#cancel-model-edit").hidden, true);
  const recipient = field("#model-recipient");
  recipient.enter("first");
  key.enter(token);
  assert.match(field("#consent-target").textContent, /openrouter\.ai and first/);
  consent.check(true);
  recipient.enter("second");
  assert.equal(consent.checked, false);
  assert.match(field("#consent-notice").textContent, /openrouter\.ai and second/);
  assert.doesNotMatch(field("#consent-notice").textContent, /and first/);
  assert.match(field("#destination").textContent, /forwarded only to second/);
  await form.submit();
  assert.equal(saveAgreed.mock.callCount(), 0);
  assert.equal(fetch.mock.callCount(), 0);
});

for (const stop of ["#disconnect-provider", "#withdraw", "#end-session"]) {
  test(stop + " retires the connection and prevents reuse of consent", async t => {
    const { field, consent, key, form, saveAgreed, session, input, send, fetch } = screen(t);
    field("#provider-choice").enter(preset.provider, "change");
    key.enter(token);
    consent.check(true);
    await form.submit();
    assert.equal(session.view().model?.ready, true);
    if (stop === "#disconnect-provider") {
      // The fresh consent box belongs to the replacement. Only the active
      // connection's explicit disconnect control retires its current key.
      field(stop).click();
      assert.match(field("#consent-status").textContent, /AI disconnected.*Previous site permissions ended/);
    } else {
      field(stop).click();
      if (stop === "#withdraw") {
        // Opening the decision does not clear the key. Only the final
        // explicit action, also shared with End session at Home, clears it.
        assert.equal(session.view().keyHeld, true);
        assert.equal(consent.checked, true);
        field("#end-session").click();
      }
    }
    assert.equal(consent.checked, false);
    assert.equal(session.view().keyHeld, false);
    assert.equal(field("#test-model").disabled, true);
    input.enter("After withdrawal");
    await send.submit(input);
    assert.equal(fetch.mock.callCount(), 0);
    field("#provider-choice").enter(preset.provider, "change");
    key.enter(token);
    await form.submit();
    assert.equal(saveAgreed.mock.callCount(), 1);
    assert.equal(session.view().keyHeld, false);
  });
}

for (const mode of ["DIRECT", "401", "403"]) {
  test(mode + " allows explicit reconnection and retires obsolete settings instructions", async t => {
    const { field, consent, key, form, session, input, send, fetch } = screen(t);
    field("#provider-choice").enter(preset.provider, "change");
    key.enter(token);
    consent.check(true);
    await form.submit();
    fetch.mock.mockImplementation(async () => {
      if (mode === "DIRECT") throw new TypeError("network");
      return new Response("", {status:Number(mode)});
    });
    input.enter("Explain this");
    await send.submit(input);
    const turn = field('[data-testid="chat-reply"]').children.at(-1)!;
    assert.match(turn.children[1].textContent, /Reconnect your AI/);
    assert.equal(session.view().keyHeld, false);
    assert.equal(field("#key-status").textContent, "No key held.");
    assert.equal(consent.checked, false);
    input.enter("Local draft");
    key.enter(mode === "DIRECT" ? token : "replacement-fixture");
    await form.submit();
    assert.equal(session.view().model?.ready, false);
    consent.check(true);
    await form.submit();
    assert.equal(session.view().model?.ready, true);
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(input.value, "Local draft");
    assert.equal(turn.children[2].hidden, true);
    assert.doesNotMatch(turn.children[1].textContent, /Reconnect your AI/);
    assert.match(turn.children[1].textContent, /Nothing was retried automatically/);
  });
}

for (const target of ["same","model","provider","recipient"]) {
  test("after a failed reconnect the next save handles the local draft for " + target, async t => {
    const { field, consent, key, form, session, input, send, fetch, saveAgreed } = screen(t);
    if (target==="recipient") {
      field("#model-provider").enter("https://openrouter.ai/api/v1");
      field("#model-name").enter("vendor/fixture");
      field("#model-recipient").enter("first");
    } else field("#provider-choice").enter(preset.provider, "change");
    key.enter(token);
    consent.check(true);
    await form.submit();
    fetch.mock.mockImplementation(async () => new Response("", { status:401 }));
    input.enter("Help");
    await send.submit(input);
    const turn = field('[data-testid="chat-reply"]').children.at(-1)!;
    input.enter("Private next draft");
    saveAgreed.mock.mockImplementationOnce(async () => false);
    for (const success of [false,true]) {
      if (success) {
        if (target==="model") {
          field("#edit-model").click();
          field("#model-name").enter("replacement-model");
        }
        if (target==="provider") field("#model-provider").enter("https://other.example/v1");
        if (target==="recipient") field("#model-recipient").enter("second");
      }
      key.enter("replacement-fixture");
      assert.equal(consent.checked,false);
      consent.check(true);
      await form.submit();
      assert.equal(session.view().model?.ready,success);
      assert.equal(input.value,success && target!=="same" ? "" : "Private next draft");
      assert.equal(turn.children[2].hidden,success);
      assert.equal(turn.children[1].textContent.includes("Reconnect your AI"),!success);
      assert.equal(fetch.mock.callCount(),1);
    }
    input.enter("Only this request");
    await send.submit(input);
    assert.equal(fetch.mock.callCount(),2);
    const body = String(fetch.mock.calls[1].arguments[1]?.body);
    assert.ok(body.includes("Only this request"));
    assert.ok(!body.includes("Private next draft"));
  });
}

test("after a 401 a replacement credential requires fresh consent even at the same destination", async t => {
  const { field, consent, key, form, saveAgreed, session, input, send, fetch } = screen(t);
  field("#provider-choice").enter(preset.provider, "change");
  key.enter(token);
  consent.check(true);
  await form.submit();
  fetch.mock.mockImplementation(async () => new Response("", { status: 401 }));
  input.enter("Keep this draft");
  await send.submit(input);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(session.view().keyHeld, false);
  const turn = field('[data-testid="chat-reply"]').children.at(-1)!;
  assert.equal(turn.children[0].textContent, "Keep this draft");
  assert.equal(input.value, "");
  assert.equal(consent.checked, false);
  key.enter("replacement-fixture");
  await form.submit();
  const saved = {
    saves: saveAgreed.mock.callCount(), agreed: consent.checked, held: session.view().keyHeld,
    canConfirm: !!session.pendingChange()?.canConfirm,
  };
  input.enter("Do not send before renewed consent");
  await send.submit(input);
  assert.deepEqual({ ...saved, requests: fetch.mock.callCount() },
    { saves: 1, agreed: false, held: false, canConfirm: false, requests: 1 });
});

test("disconnecting the active provider while waiting invalidates the request and a late reply", async t => {
  const { field, consent, key, form, session, input, send, fetch } = screen(t);
  field("#provider-choice").enter(preset.provider, "change");
  key.enter(token);
  consent.check(true);
  await form.submit();
  let reply!: (value: Response) => void;
  fetch.mock.mockImplementation(() => new Promise<Response>(resolve => { reply = resolve; }));
  input.enter("Waiting for an answer");
  await send.submit(input);
  assert.equal(fetch.mock.callCount(), 1);
  const signal = fetch.mock.calls[0].arguments[1]?.signal;
  assert.equal(signal?.aborted, false);
  field("#disconnect-provider").click();
  reply(Response.json({ choices: [{ message: { content: "Too late" } }] }));
  await new Promise(setImmediate);
  assert.equal(signal?.aborted, true);
  assert.deepEqual(session.view().replies, []);
  const turn = field('[data-testid="chat-reply"]').children.at(-1)!;
  assert.equal(turn.children[0].textContent, "Waiting for an answer");
  assert.match(turn.children[1].textContent, /ended when your connection changed/);
  assert.equal(turn.children.length, 2);
  assert.equal(session.view().keyHeld, false);
});
