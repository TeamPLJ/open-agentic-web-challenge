import assert from "node:assert/strict";
import { test } from "node:test";
import { caseTravel } from "./case-travel.ts";
import { bindWithdrawal } from "./lookup-command.ts";
import { phaseStrip } from "./phase-strip.ts";

// Only the two adjacent answer fields are needed. Keep real parent/child
// relationships so that stage() must hide siblings as well as whole panels.
class NodeStub extends EventTarget {
  id = "";
  value = "";
  textContent = "";
  hidden = false;
  disabled = false;
  checked = false;
  isConnected = true;
  dataset: Record<string, string> = {};
  children: NodeStub[] = [];
  attributes = new Map<string, string>();
  classList = { toggle: (key: string, on: boolean) => on ? this.attributes.set(key, "") : this.attributes.delete(key) };
  options: { text: string; value: string; disabled: boolean }[] = [];
  selectedIndex = -1;
  onchange?: () => void;
  onclick?: () => void;
  parent?: NodeStub;
  focused = false;
  focus() { this.focused = true; }
  scrollIntoView() {}
  get childElementCount() { return this.children.length; }
  add(option: NodeStub["options"][number]) { this.options.push(option); }
  append(...nodes: NodeStub[]) {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  contains(node: NodeStub): boolean { return node === this || this.children.some(c => c.contains(node)); }
  hasAttribute(name: string) { return this.attributes.has(name); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  matches(selector: string) { return selector === "input,select,textarea" && !!this.name; }
  name = "";
  tag = "";
  closest(selector: string) { return selector === "label" ? this.parent : null; }
  get visible(): boolean { return !this.hidden && !this.hasAttribute("data-offstage") && (this.parent?.visible ?? true); }
  querySelectorAll(selector: string): NodeStub[] {
    if (selector === "li") return this.children;
    const name = /^(?:#intake )?\[name="(\w+)"\]$/.exec(selector)?.[1];
    return this.children.flatMap(child => {
      const match = selector === "button" ? child.tag === "button" :
        selector === "[data-offstage]" ? child.hasAttribute("data-offstage") :
        name ? child.name === name : !!child.id && selector === "#" + child.id;
      return match ? [child] : child.querySelectorAll(selector);
    });
  }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

test("a visit opens only one answer, and Done tracks corrections independently of navigation", t => {
  const nodes = new Map<string, NodeStub>();
  function field(selector: string) {
    if (!nodes.has(selector)) {
      const node = new NodeStub();
      if (selector.startsWith("#")) node.id = selector.slice(1);
      nodes.set(selector, node);
    }
    return nodes.get(selector)!;
  }
  const globals = {
    document: { querySelector: field },
    MutationObserver: class { observe() {} },
    Option: class {
      text: string;
      value: string;
      constructor(text: string, value: string) { this.text = text; this.value = value; }
    },
    HTMLDetailsElement: class {},
    history: { state: null },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const main = field("main");
  const shell = field("#assistant-shell");
  const intake = field("#intake");
  const investigation = field("#investigation");
  const phases = field("#case-phases");
  const jump = field("#case-jump");
  const message = field("#chat-message");
  const consent = field("#provider-consent");
  const subject = field("#subject");
  const region = field("#region");
  main.append(phases, field("#case-bar"), shell, investigation);
  phases.append(...Array.from({ length: 5 }, () => new NodeStub()));
  field("#case-bar").append(field("#case-travel"), field("#withdraw"));
  shell.append(field("#model-settings"), field("#consultation"));
  field("#model-settings").append(consent);
  const device = field("#device-edit");
  device.append(field("#device-field"));
  field("#consultation").append(field("#chat-form"), device);
  device.hidden = true;
  field("#chat-form").append(message);
  investigation.append(intake, field("#site-access"), field("#photo-checks"));
  for (const [name, control] of [["subject", subject], ["region", region]] as const) {
    const label = new NodeStub();
    control.name = name;
    label.append(control);
    intake.append(label);
  }
  field("#eligibility-help").hidden = true;
  message.value = "Unsent";
  consent.checked = true;
  const update = phaseStrip(() => ({ start: true, access: travel.completed("permission") }));
  const travel: ReturnType<typeof caseTravel> = caseTravel(main as unknown as HTMLElement, {
    mode: () => "views", started: () => true, connected: () => true, canReturn: () => true,
    editItem: name => { device.hidden = false; device.value = name; return true; },
    closeItem: () => { device.hidden = true; },
    change: () => travel.refresh(), focusChat: () => message.focus(), drawn: update,
  });
  travel.refresh();
  assert.equal(jump.options.length, 11);
  assert.equal(jump.selectedIndex, 1);
  assert.equal(jump.options[1].text, "AI chat · Visited");
  assert.equal(intake.visible, false);
  assert.equal(message.visible, true);
  assert.equal(phases.children[0].hasAttribute("done"), true);
  assert.equal(phases.children[1].attributes.get("aria-current"), "step");
  assert.equal(phases.children[1].hasAttribute("done"), false);

  jump.selectedIndex = 2;
  jump.onchange!();
  assert.equal(field("#device-field").focused, true);
  assert.equal(device.value, "subject");
  assert.equal(device.visible, true);
  assert.equal(subject.visible, false);
  assert.equal(region.visible, false);
  assert.equal(message.visible, false);
  assert.equal(field("#withdraw").visible, true);
  assert.equal(jump.options[2].text, "About you · Visited");
  subject.value = "SELF_ADULT";
  intake.dispatchEvent(new Event("change"));
  assert.equal(jump.options[2].text, "About you · Done");
  field("#step-forward").onclick!();
  assert.equal(jump.selectedIndex, 3);
  assert.equal(subject.visible, false);
  assert.equal(region.visible, false);
  assert.equal(device.visible, true);
  assert.equal(device.value, "region");
  assert.equal(jump.options[3].text, "Location · Visited");
  field("#step-back").onclick!();
  assert.equal(jump.selectedIndex, 2);
  assert.equal(subject.value, "SELF_ADULT");
  subject.value = "";
  intake.dispatchEvent(new Event("change"));
  assert.equal(jump.options[2].text, "About you · Visited");
  field("#return-chat").onclick!();
  assert.equal(travel.view(), "chat");
  assert.equal(message.focused, true);
  assert.equal(device.visible, false);
  assert.equal(message.visible, true);
  assert.equal(intake.visible, false);
  assert.equal(message.value, "Unsent");
  assert.equal(consent.checked, true);
  // Access completion depends on a live grant, even before a stale button is removed.
  intake.hidden = true;
  const grant = new AbortController();
  const withdraw = new NodeStub();
  withdraw.tag = "button";
  field("#site-access").append(withdraw);
  bindWithdrawal(withdraw as unknown as HTMLButtonElement, "Weave", grant.signal);
  travel.refresh();
  assert.equal(jump.options[9].text, "Sites · Done");
  assert.equal(phases.children[2].hasAttribute("done"), true);
  grant.abort();
  travel.refresh();
  assert.equal(jump.options[9].text, "Sites");
  assert.equal(phases.children[2].hasAttribute("done"), false);
  assert.equal(phases.children[2].attributes.get("aria-current"), "step");

  intake.hidden = false;
  field("#site-access").children = [];
  travel.reset();
  travel.refresh();
  assert.equal(jump.options[2].text, "About you");
  assert.equal(jump.options[3].text, "Location");
});
