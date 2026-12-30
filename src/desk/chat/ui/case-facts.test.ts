import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { caseFacts } from "./case-facts.ts";
import type { Prompt } from "./scoped-reply.ts";

class Field extends EventTarget {
  checked = false;
  hidden = false;
  disabled = false;
  value = "";
  change() { this.dispatchEvent(new Event("change")); }
  click() {
    if (this.disabled) return;
    this.checked = !this.checked;
    this.change();
  }
}

function setup(t: TestContext, linked=true) {
  const form = new Field();
  const reason = new Field();
  const capture = new Field();
  const accounts = new Field();
  const field = Object.fromEntries(["subject", "region", "intimate", "identity", "unauthorized",
    "confirmed", "alias", "captureSite", "captureOther"].map(name => [name, new Field()]));
  const nodes = new Map([["#intake", form], ["#capture", capture], ["#add-exclusion", accounts],
    ['#intake [value="IMPERSONATION"]', reason]]);
  for (const [name, node] of Object.entries(field)) nodes.set('#intake [name="' + name + '"]', node);
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    querySelector: (selector: string) => nodes.get(selector),
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  });
  reason.checked = true;
  field.subject.value = "SELF_ADULT";
  field.region.value = "US";
  field.intimate.value = "unknown";
  const facts = caseFacts(()=>linked);
  return { form, field, reason, capture, accounts, ...facts };
}

function choose(prompt: Prompt | undefined, label: string) {
  const choice = prompt?.choices?.find(([text]) => text === label);
  assert.ok(choice, label);
  choice[1]();
}

test("only eligible, visible impersonation intake gets private facts", t => {
  const { form, field, reason, current } = setup(t);
  form.hidden = true;
  assert.equal(current(), undefined);
  form.hidden = false;
  reason.checked = false;
  assert.equal(current(), undefined);
  reason.checked = true;
  for (const name of ["subject", "region", "intimate"]) {
    const value = field[name].value;
    for (const invalid of ["", "OTHER"]) {
      field[name].value = invalid;
      assert.equal(current(), undefined);
    }
    field[name].value = value;
  }
  assert.equal(current()?.id, "identity");
});

test("raw text is only a proposed name until confirmed, never an account or permission", t => {
  const { field, current } = setup(t);
  const initial = current();
  assert.equal(initial?.reply?.("   "), false);
  assert.equal(initial?.reply?.("one\ntwo"), false);
  assert.equal(initial?.reply?.("Is it @mine?"), true);
  assert.equal(current()?.reply, undefined);
  assert.equal(field.identity.value, "");
  assert.equal(field.alias.value, "");
  const stale = current();
  choose(stale, "Edit name");
  const name = "Gaon  공방 & Co.";
  assert.equal(current()?.reply?.(name), true);
  choose(stale, "Confirm name");
  assert.equal(field.identity.value, "");
  assert.ok(current()?.text.includes(name));
  choose(current(), "Confirm name");
  assert.equal(field.identity.value, name);
  assert.equal(current()?.id, "unauthorized");
  assert.equal(current()?.reply, undefined);
  assert.equal(field.unauthorized.checked, false);
  choose(current(), "Yes");
  assert.equal(field.unauthorized.checked, true);
  assert.equal(field.captureOther.checked, false);
  assert.equal(current(), undefined);
});

test("deferral is not evidence, and a fresh screenshot requires its own scoped answer", t => {
  const { field, current, capture, reset } = setup(t);
  choose(current(), "Not now");
  choose(current(), "No");
  assert.equal(field.identity.value, "");
  assert.equal(field.unauthorized.checked, false);
  assert.equal(current(), undefined);
  field.confirmed.click();
  assert.equal(current()?.id, "captureOther");
  assert.equal(current()?.reply, undefined);
  const old = current();
  choose(old, "Not now");
  assert.equal(current(), undefined);
  capture.change();
  choose(old, "Yes");
  assert.equal(field.captureOther.checked, false);
  choose(current(), "Yes");
  assert.equal(field.captureOther.checked, true);
  assert.equal(field.unauthorized.checked, false);
  reset();
  assert.equal(current()?.id, "identity");
});

test("Case details entries take precedence and rechecking a name retires stale choices", t => {
  const { field, form, current } = setup(t);
  field.identity.value = "Confirmed in details";
  field.unauthorized.checked = true;
  field.confirmed.checked = true;
  const old = current();
  assert.equal(old?.id, "captureOther");
  field.captureSite.dispatchEvent(new Event("input"));
  choose(old, "Yes");
  assert.equal(field.captureOther.checked, false);
  field.captureOther.disabled = true;
  assert.equal(current(), undefined);
  form.dispatchEvent(new Event("reset"));
  field.identity.value = "";
  field.unauthorized.checked = false;
  assert.equal(current()?.id, "identity");
});

test("new links reopen the operator question and account management makes no allegation", t => {
  const { field, accounts, current } = setup(t);
  field.identity.value = "Sample";
  const earlier = current();
  choose(earlier, "Manage accounts");
  assert.equal(accounts.checked, true);
  assert.equal(field.unauthorized.checked, false);
  assert.equal(field.captureOther.checked, false);
  choose(earlier, "Not now");
  assert.equal(current(), undefined);
  field.unauthorized.dispatchEvent(new Event("scope-changed"));
  assert.equal(current()?.id, "unauthorized");
  choose(earlier, "Yes");
  assert.equal(field.unauthorized.checked, false);
  choose(current(), "Yes");
  assert.equal(field.unauthorized.checked, true);
});

test("correct only the requested answer and wait for the investigation owner to reopen intake", t => {
  const { field, form, current, correct } = setup(t);
  assert.equal(correct("identity" as "subject"), false);
  current()?.reply?.("Pending");
  const pending = current();
  form.hidden = true;
  assert.equal(correct("subject"), false);
  assert.equal(field.subject.value, "SELF_ADULT");
  let opened = 0;
  form.addEventListener("correct-eligibility", () => { opened++; form.hidden = false; });
  assert.equal(correct("region"), true);
  assert.equal(opened, 1);
  assert.equal(field.subject.value, "SELF_ADULT");
  assert.equal(field.region.value, "");
  assert.equal(field.intimate.value, "unknown");
  assert.equal(current(), undefined);
  field.region.value = "US";
  choose(pending, "Confirm name");
  assert.equal(field.identity.value, "");
  assert.equal(correct("intimate"), true);
  assert.equal(field.intimate.value, "");
  assert.equal(correct("subject"), true);
  assert.equal(field.subject.value, "");
  assert.equal(opened, 1);
});

test("without a link the operator is asked on a discovered post or a confirmed capture", t => {
  const { current, field } = setup(t,false);
  field.identity.value = "Demo";
  assert.equal(current(),undefined);
  field.confirmed.click();
  assert.equal(current()?.id,"captureOther");
  choose(current(),"Yes");
  assert.equal(field.unauthorized.checked,false);
  assert.equal(field.captureOther.checked,true);
});

test("06 correcting residence preserves skipped name and an unrelated negative answer",t=>{
  const {field,current,correct}=setup(t);
  choose(current(),"Not now");
  choose(current(),"No");
  assert.equal(current(),undefined);
  assert.ok(correct("region"));
  assert.equal(current(),undefined);
  field.region.value="US";
  assert.equal(current(),undefined);
  field.unauthorized.dispatchEvent(new Event("scope-changed"));
  assert.equal(current()?.id,"unauthorized");
});
