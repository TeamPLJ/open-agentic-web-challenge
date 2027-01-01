import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { guidedReplies } from "./guided-replies.ts";
import { outgoing } from "./public-range.ts";

function formControls(t: TestContext) {
  class Control extends EventTarget {
    dataset: Record<string, string> = {};
    value = "";
    selectionStart = 0;
    selectionEnd = 0;
    disabled = false;
    hidden = false;
    isConnected = true;
    textContent = "";
    children: Control[] = [];
    options: {text:string;value:string}[] = [];
    onclick?: () => void;
    classList = {add() {}};
    querySelector() { return null; }
    querySelectorAll(selector:string) {
      return selector === "button[data-action]" ? this.children.filter(c=>c.dataset.action) : [];
    }
    checkVisibility() { return !this.hidden; }
    setAttribute() {}
    toggleAttribute() {}
    hasAttribute() { return false; }
    append(...items:Control[]) { this.children.push(...items); }
    insertBefore(item:Control) { this.append(item); }
    before() {}
    replaceChildren(...items:Control[]) {
      for (const child of this.children) child.isConnected=false;
      this.children=items;
    }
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
    HTMLButtonElement: Control, HTMLSelectElement: Control, HTMLInputElement: Control,
    requestAnimationFrame() {},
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
  const guide=guidedReplies(() => assert.fail("no local action"));
  return {field,input,form,send,guide};
}

test("Enter and Send pass the entire draft once, regardless of selection", t => {
  const sent: unknown[] = [];
  const {field,input,form,send}=formControls(t);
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

function regionQuestion(t: TestContext) {
  const {field,input,form,send,guide}=formControls(t);
  for (const id of ["#clarify-type","#account-review","#exclusion-editor","#device-edit"]) field(id).hidden=true;
  field('#intake [name="subject"]').value="SELF_ADULT";
  const region=field('#intake [name="region"]');
  region.options=[{text:"Yes",value:"US"},{text:"No",value:"OTHER"}];
  guide.planQuestions(["region","intimate"]);
  guide.refresh();
  function submit(message:string) {
    input.value=message;
    const event=new Event("submit",{cancelable:true});
    form.dispatchEvent(event);
    return guide.procedure(event);
  }
  function answer(message:string, choice?:string) {
    const turn=submit(message);
    assert.ok(turn && turn.current());
    turn.waiting?.(true);
    assert.ok(turn.accept?.(choice ? {reply:"Please confirm.",answer:choice} : {reply:"You can wait."}));
    turn.waiting?.(false);
    guide.refresh();
    return turn;
  }
  return {answer,submit,send,region,notice:field("#local-warning"),choices:field("#local-choices"),
    question:field("#local-question"), log:field('[role="log"]')};
}

test("a follow-up retires the unconfirmed answer and restores the original choices",t=>{
  const {answer,submit,send,region,notice,choices,question,log}=regionQuestion(t);
  const prior=answer("Yes","Yes");
  const confirm=notice.children[0];
  assert.match(confirm.textContent,/Confirm .* Yes$/);
  assert.ok(question.hidden && choices.hidden);
  assert.equal(submit("  "),undefined);
  send.disabled=true;
  assert.equal(submit("not sent"),undefined);
  send.disabled=false;
  assert.ok(prior.current() && confirm.isConnected);
  answer("Actually, leave it unanswered for now.");
  assert.ok(!prior.current() && !confirm.isConnected);
  assert.ok(!question.hidden && !choices.hidden);
  assert.equal(notice.children.length,0);
  confirm.onclick!();
  assert.equal(region.value,"");
  assert.ok(!log.children.some(item=>item.textContent.startsWith("Confirmed")));
  // After a clarification the same answer is still available by a fresh click.
  choices.children.find(c=>c.textContent.startsWith("Yes"))!.onclick!();
  assert.equal(region.value,"US");
  answer("What is the next question for?");
  assert.equal(region.value,"US");
});

test("a replacement for the same question invalidates both earlier confirmation callbacks",t=>{
  const {answer,region,notice}=regionQuestion(t);
  const prior=answer("Yes","Yes");
  const [confirm,cancel]=notice.children;
  const next=answer("Correction, no.","No");
  const replacement=notice.children[0];
  assert.match(replacement.textContent,/Confirm .* No$/);
  // Even a retained callback with the same question generation cannot apply.
  confirm.isConnected=cancel.isConnected=true;
  cancel.onclick!();
  confirm.onclick!();
  assert.equal(prior.accept?.({reply:"Confirm again.",answer:"Yes"}),false);
  assert.ok(next.current() && replacement.isConnected);
  assert.equal(region.value,"");
  replacement.onclick!();
  assert.equal(region.value,"OTHER");
});
