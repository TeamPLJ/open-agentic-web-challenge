import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Inbox } from "../../../platform/inbox/store.ts";
import type { Session } from "../../../platform/fixtures/catalog.ts";
import { frame } from "../../testing/frame.ts";
import { noticeLookup } from "../../executor/notice-lookup.ts";
import { createReadLedger, localLimits } from "../../executor/read-ledger.ts";
import { protectionStatus } from "../../restore/protection-status.ts";
import { caseReport } from "../../card/case-report.ts";
import { noticePanel } from "./notice-panel.ts";

class Control {
  tag: string;
  parent?: Control;
  children: Control[] = [];
  textContent = "";
  checked = false;
  disabled = false;
  onchange?: () => void;
  onclick?: () => void;
  constructor(tag: string) { this.tag = tag; }
  get isConnected(): boolean { return this.tag === "root" || !!this.parent?.isConnected; }
  setAttribute() {}
  append(...items: (Control | string)[]) {
    for (const item of items) {
      const child = typeof item === "string" ? Object.assign(new Control("text"), { textContent: item }) : item;
      this.children.push(child);
      child.parent = this;
    }
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
    this.parent = undefined;
  }
  replaceChildren(...items: (Control | string)[]) {
    for (const child of this.children) child.remove();
    this.append(...items);
  }
  all(): Control[] { return [this, ...this.children.flatMap(child => child.all())]; }
  find(label: string) { return this.all().find(c => c.textContent === label); }
  click(label: string) {
    const item = this.find(label);
    assert.ok(item?.onclick && !item.disabled, "Expected enabled control: " + label);
    item.onclick();
  }
}
async function flush() {
  await new Promise<void>(resolve => setImmediate(resolve));
}
const accept = "Allow one post lookup";
const check = "Check protection and alerts once";

async function setup(t: TestContext, mode = "") {
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: (tag: string) => new Control(tag) } });
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, "document", saved);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const f = await frame(t);
  const { login, db } = f;
  const box = new Inbox(db);
  t.after(() => { assert.equal(box.size, 0); box.dispose(); });
  const viewer: Session = { identity: "VIEWER", epoch: 1 };
  const savedProtection = box.submitReference(viewer, "PROTECT", { kind: "PROTECT", requestId: "QP1", ref: "T1" });
  assert.ok("reply" in savedProtection && "registration" in savedProtection.reply);
  const { registration, receiptId } = savedProtection.reply;
  const scope = { ...login, caseId: f.owner.caseId, epoch: viewer.epoch, registration,
    protectionRequestId: "QP1", protectionReceiptId: receiptId };
  const position = { service: "VIDEO", postId: "53" } as const;
  assert.ok(db.publish({ identity: "AUTHOR", epoch: 1 }, position));
  const ledger = createReadLedger(localLimits(), 12);
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  const log: string[] = [];
  const links: Parameters<typeof noticeLookup>[3] = {
    sessions: { get: site => site === "VIDEO" ? login : undefined, has: site => site === "VIDEO" },
    demoView: () => ({ site: "VIDEO", origin: login.origin, view: "view_" + "x".repeat(43), expiresAt: login.expires }),
    disconnect() {}, open() { assert.fail(); }, subscribe() { assert.fail(); },
  };
  let listener: Parameters<typeof links.subscribe>[0] | undefined;
  const separate = { opened: 0, closed: 0 };
  let modelReady = true;
  const extra: typeof links = {
    ...links,
    subscribe(fn) { listener = fn; return () => { listener = undefined; return true; }; },
    open(site, purpose, photos, reserve) {
      assert.deepEqual([site, purpose, photos], ["VIDEO", "lookup", false]);
      if (mode === "login changed") modelReady = false;
      if (!reserve?.(() => { separate.opened++; })) {
        listener!(site, "ended", purpose);
        return;
      }
      listener!(site, "connected", purpose);
    },
    disconnect() { separate.closed++; },
  };
  if (mode.startsWith("login")) links.demoView = () => undefined;
  const withdrawals: AbortSignal[] = [];
  const lookup = noticeLookup(f.network, f.model, ledger, links, extra,
    () => modelReady && f.session.view().model?.ready === true, () => assert.fail());
  const summary = { book: caseReport(f.owner.caseId, () => login), refresh() {}, checkedAlert() {} };
  const checked = t.mock.method(summary, "checkedAlert");
  let connected = true;
  let first!: ReturnType<typeof noticePanel>;
  let again!: () => Control;
  function tab(owner: Session) {
    const root = new Control("root");
    const panel = noticePanel(root as unknown as HTMLElement, protectionStatus(ledger.purposes), summary, lookup);
    f.session.onReset(panel.reset);
    t.after(panel.reset);
    const repeat = () => panel.offer(scope, {
      async reserve() { return assert.fail("No writes"); },
      async read(action, signal) {
        log.push(action.kind);
        switch (action.kind) {
          case "context": {
            const ctx = box.cancelContext(owner, action.requestId)!;
            if ((mode === "wait" && log.length > 1) || mode === "pending during status") await waiting;
            return { reply: ctx.view, version: ctx.view.version, tag: ctx.tag };
          }
          case "claim": return box.notice(owner, action.tag, action.ref);
          case "show": case "ack":
            if (mode === "bad ack" && action.kind === "ack") return false;
            if (mode === "lost ack" && action.kind === "ack") throw Error("lost reply");
            if (mode === "foreign" && action.kind === "show")
              return { noticeFor: registration, notice: { site: "SOCIAL", service: "PHOTO", postId: "53" } };
            return box.notice(owner, action.tag, action.ref, { id: action.id, token: action.token, ack: action.kind === "ack" });
          case "withdraw":
            withdrawals.push(signal);
            if (mode === "withdraw delayed") await waiting;
            return !signal.aborted && box.withdrawNotices(owner, action.ref);
          default: return assert.fail("Unexpected action");
        }
      },
    }, () => connected, login.expires, "SYNTHETIC") as unknown as Control;
    first ??= panel;
    again ??= repeat;
    root.append(repeat());
    root.click("Allow alerts for this registration");
    return root;
  }
  const root = tab(viewer);
  assert.deepEqual(log, []);
  root.click(check);
  await flush();
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.models, []);
  function confirm() {
    const input = root.all().find(c => c.tag === "input")!;
    assert.ok(root.find(accept)?.disabled);
    input.checked = true;
    input.onchange!();
    return root.find(accept)!;
  }
  return { ...f, checked, root, confirm, box, viewer, registration, position, ledger, log, resume, tab, separate, withdrawals,
    first, again, scope, disconnect: () => { connected = false; } };
}

test("P13 → fresh STATUS and D06 for only the new post, ACK allows just one tab, click and read", async t => {
  const f = await setup(t);
  assert.deepEqual(f.log, ["context", "claim", "show", "ack"]);
  assert.ok(f.root.find("Candidate · Frame · VIDEO/53"));
  const other = f.tab({ ...f.viewer });
  other.click(check);
  await flush();
  assert.equal(other.find(accept), undefined);
  const decision = f.confirm();
  decision.onclick!();
  decision.onclick!();
  await flush();
  assert.ok(f.root.find("Public post verified. No report sent."));
  assert.deepEqual(f.log.slice(4), ["context", "claim", "context"]);
  assert.deepEqual(f.reads, [f.position]);
  assert.equal(f.models.length, 3); // Plan the single post, select its read, assess the result.
  assert.equal(f.checked.mock.callCount(), 1);
  assert.deepEqual(f.proposals, [{ action: "get_post_public", args: f.position }]);
  const stats = f.ledger.report();
  assert.equal(stats.used.remote, 6);
  assert.equal(stats.purposes.entries.filter(e => e.stage === "submission").length, 0);
  assert.equal(f.ledger.tab.evidence.length, 0);
});

for (const mode of ["decline", "withdraw", "pending", "expired", "bad ack", "lost ack", "foreign", "session", "replace", "wait"]) {
  test("alert must not start a post or model call: " + mode, async t => {
    const f = await setup(t, mode);
    if (mode === "bad ack" || mode === "lost ack" || mode === "foreign") {
      assert.equal(f.root.find(accept), undefined);
      assert.equal(f.root.find("Candidate · Frame · VIDEO/53"), undefined);
      assert.ok(f.root.find("Alerts unconfirmed. Use a fresh check when the site is available."));
      return;
    }
    const decision = f.confirm();
    if (mode === "decline") f.root.click("Decline lookup");
    if (mode === "withdraw") f.root.click("Withdraw alerts");
    if (mode === "replace") await f.replace();
    if (mode === "expired") {
      const expired = Date.now() + 30001;
      t.mock.method(Date, "now", () => expired);
    }
    if (mode === "session") f.login.session = "changed.2";
    if (mode === "pending") {
      const tag = f.box.cancelContext(f.viewer, "QP1")!.tag;
      assert.ok(f.box.reserveCancel(f.viewer, { ref: f.registration, requestId: "QC1" }, tag));
    }
    decision.onclick!();
    await flush();
    if (mode === "wait") {
      f.root.click("Withdraw post lookup");
      f.resume();
      await flush();
    }
    if (mode === "pending") assert.ok(f.root.find("Alerts on hold. Check the cancellation separately."));
    assert.equal(f.log.filter(c => c === "context").length, mode === "pending" || mode === "wait" ? 2 : 1);
    assert.deepEqual(f.reads, []);
    assert.deepEqual(f.models, []);
    assert.equal(f.ledger.report().used.remote, 0);
    assert.equal(f.checked.mock.callCount(), 0);
  });
}

test("an inactive registration disables the old alert offer and removes candidate controls", async t => {
  const f = await setup(t);
  const pair = { ref: f.registration, requestId: "QC1" };
  const tag = f.box.cancelContext(f.viewer, "QP1")!.tag;
  const reserved = f.box.reserveCancel(f.viewer, pair, tag)!;
  const sent = f.box.submitReference(f.viewer, "CANCEL", { kind: "CANCEL", ...pair }, reserved.tag);
  assert.ok(sent && "reply" in sent);
  f.root.click(check);
  await flush();
  assert.ok(f.root.find("Frame · " + f.registration + " · Protection is inactive. Alerts stopped in this tab."));
  assert.ok(f.root.find("Allow alerts for this registration")?.disabled);
  assert.equal(f.root.find(accept), undefined);
  assert.equal(f.root.find(check), undefined);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.models, []);
});

test("login-only protection opens one separate view after consent and charges the shared ledger", async t => {
  const f = await setup(t, "login");
  assert.equal(f.separate.opened, 0);
  f.confirm().onclick!();
  await flush();
  assert.ok(f.root.find("Public post verified. No report sent."));
  assert.deepEqual(f.separate, { opened: 1, closed: 1 });
  assert.equal(f.ledger.report().used.remote, 7);
  assert.deepEqual(f.reads, [f.position]);
});

test("a pending cancellation blocks even a separate space connection", async t => {
  const f = await setup(t, "login pending");
  const tag = f.box.cancelContext(f.viewer, "QP1")!.tag;
  assert.ok(f.box.reserveCancel(f.viewer, { ref: f.registration, requestId: "QC1" }, tag));
  f.confirm().onclick!();
  await flush();
  assert.ok(f.root.find("Alerts on hold. Check the cancellation separately."));
  assert.equal(f.separate.opened, 0);
  assert.equal(f.ledger.report().used.remote, 0);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.models, []);
});

for (const reset of [true, false]) test("a delayed withdrawal bars a fresh grant, reset=" + reset, async t => {
  const f = await setup(t, "withdraw delayed");
  const label = "Allow alerts for this registration";
  f.root.click("Withdraw alerts");
  assert.equal(f.withdrawals.length, 1);
  assert.ok(f.root.find(label)?.disabled);
  f.root.find(label)!.onclick!();
  assert.equal(f.root.find(check), undefined);
  if (reset) await f.replace();
  assert.equal(f.withdrawals[0].aborted, reset);
  f.resume();
  await flush();
  if (!reset) {
    f.root.click(label);
    assert.ok(f.root.find(check));
  }
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.models, []);
});

test("reselecting a live registration can re-enable its current button after withdrawal", async t => {
  const f = await setup(t, "withdraw delayed");
  const old = f.root.find("Allow alerts for this registration")!;
  const visible = f.again();
  old.remove();
  f.root.append(visible);
  assert.ok(visible.disabled);
  f.root.click("Withdraw alerts");
  assert.ok(visible.disabled);
  f.resume();
  await flush();
  assert.equal(visible.disabled, false);
  f.root.click("Allow alerts for this registration");
  assert.ok(visible.disabled);
  assert.ok(f.root.find(check));
  assert.deepEqual(f.reads, []);
});

test("pruning a disconnected registration aborts withdrawal without waiting for the reply", async t => {
  const f = await setup(t, "withdraw delayed");
  f.root.click("Withdraw alerts");
  assert.equal(f.withdrawals[0].aborted, false);
  f.first.prune();
  assert.equal(f.withdrawals[0].aborted, false);
  f.disconnect();
  f.first.prune();
  assert.equal(f.withdrawals[0].aborted, true);
  f.resume();
  await flush();
  assert.deepEqual(f.reads, []);
});

test("a status response overtaken by cancellation cannot overwrite the alert hold", async t => {
  const f = await setup(t, "pending during status");
  assert.deepEqual(f.log, ["context"]);
  f.first.hold(f.scope);
  f.resume();
  await flush();
  assert.ok(f.root.find("Alerts on hold. Check the cancellation separately."));
  assert.equal(f.root.find(accept), undefined);
  assert.deepEqual(f.log, ["context"]);
  assert.deepEqual(f.reads, []);
});

test("the separate public view cannot spend a call after its model becomes unavailable", async t => {
  const f = await setup(t, "login changed");
  f.confirm().onclick!();
  await flush();
  assert.equal(f.separate.opened, 0);
  assert.equal(f.ledger.report().used.remote, 0);
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.models, []);
});
