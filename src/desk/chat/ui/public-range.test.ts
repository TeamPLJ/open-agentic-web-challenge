import { test } from "node:test";
import assert from "node:assert/strict";
import { guidedReplies } from "./guided-replies.ts";
import { outgoing } from "./public-range.ts";

test("Enter and Send pass the entire draft once, regardless of selection", t => {
  const sent: unknown[] = [];
  class Control extends EventTarget {
    dataset: Record<string, string> = {};
    value = "";
    selectionStart = 0;
    selectionEnd = 0;
    disabled = false;
    hidden = false;
    querySelector() { return null; }
    append() {}
    before() {}
    replaceChildren() {}
    requestSubmit() {
      this.dispatchEvent(new Event("submit", { cancelable: true }));
    }
  }
  const fields = new Map<string, Control>();
  function field(selector: string) {
    if (!fields.has(selector)) fields.set(selector, new Control());
    return fields.get(selector)!;
  }
  const globals = {
    document: { querySelector: field, createElement: () => new Control() },
    MutationObserver: class { observe() {} },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const input = field("#chat-message");
  const form = field("#chat-form");
  const send = field('[data-agent-check="send"]');
  field("main").dataset.thread = "true";
  guidedReplies(() => assert.fail("no local action"), () => false);
  form.addEventListener("submit", event => sent.push(outgoing.get(event)));
  const enter = (options = {}) => input.dispatchEvent(Object.assign(
    new Event("keydown", { cancelable: true }), { key: "Enter" }, options));

  const left = "  내 답 🛑 ", question = "Where are photos checked?";
  const message = left + question + "\n추가 설명  ";
  input.value = message;
  input.selectionStart = left.length;
  input.selectionEnd = left.length + question.length;
  assert.equal(enter({ shiftKey: true }), true);
  assert.equal(enter({ isComposing: true }), true);
  assert.equal(enter({ keyCode: 229 }), true);
  input.dispatchEvent(new Event("compositionstart"));
  enter();
  form.requestSubmit();
  input.dispatchEvent(new Event("compositionend"));
  enter({ repeat: true });
  assert.deepEqual(sent, []);

  // An open device editor prevents either submit path from sharing a draft.
  field("#device-edit").hidden = false;
  enter();
  form.requestSubmit();
  assert.deepEqual(sent, []);
  field("#device-edit").hidden = true;
  assert.equal(enter(), false);
  assert.deepEqual(sent, [{ message, remaining: "" }]);
  form.requestSubmit();
  assert.deepEqual(sent, [{ message, remaining: "" }, { message, remaining: "" }]);

  input.selectionStart = input.selectionEnd = 0;
  send.disabled = true;
  enter();
  form.requestSubmit();
  send.disabled = false;
  form.hidden = true;
  form.requestSubmit();
  form.hidden = false;
  input.value = " \n ";
  form.requestSubmit();
  assert.equal(sent.length, 2);
  input.value = "Yes";
  enter();
  assert.deepEqual(sent.slice(2), [{ message: "Yes", remaining: "" }]);
});
