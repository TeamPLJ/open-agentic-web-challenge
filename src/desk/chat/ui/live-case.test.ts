import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Site } from "../../../platform/common.ts";
import type { SentReport } from "../../card/report-delivery.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { purposeUsage } from "../../executor/purpose-usage.ts";
import type { StatusLogin } from "../../restore/status-channel.ts";
import { liveCase } from "./live-case.ts";
import { reportRows } from "./status-panel.ts";

class Control {
  children: Control[] = [];
  dataset = {};
  isConnected = true;
  onclick?: () => void;
  private label = "";
  set textContent(value: string) { this.label = value; this.children = []; }
  get textContent(): string { return [this.label, ...this.children.map(c => c.textContent)].join(" "); }
  append(...nodes: Control[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: Control[]) { this.label = ""; this.children = nodes; }
}

function setup(t: TestContext, frameAccount = "U1") {
  const report = new Control();
  const downloads: Blob[] = [];
  const document = Object.assign(new EventTarget(), {
    querySelector: () => report,
    createElement: (tag: string) => tag === "a" ? { click() {} } : new Control(),
  });
  const window = Object.assign(new EventTarget(), { document, URL: {
    createObjectURL(blob: Blob) { downloads.push(blob); return "blob:test"; }, revokeObjectURL() {},
  } });
  const originals = ["document", "window"].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries({ document, window })) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const sessions = new Map<Site, StatusLogin>();
  const attempts: SentReport[] = [];
  const summary = liveCase("C6", sessions);
  const rows = reportRows({ sessions, summary, usage: purposeUsage(false, () => true, 2),
    restored: false, changed() {} });
  t.after(() => {
    rows.close();
    summary.close();
    for (const [name, old] of originals) {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  for (const site of ["SOCIAL", "VIDEO"] as const) {
    const weave = site === "SOCIAL";
    const account = weave ? "U1" : frameAccount;
    const space = weave ? 1 : 2;
    sessions.set(site, { site, origin: siteOrigin(site), account, tab: "T", space,
      session: "S" + site, expires: Date.now() + 60_000 });
    assert.ok(summary.bind(site));
    const requestId = weave ? "QS" : "QV";
    const attempt = { caseId: "C6", site, account, requestId, target: weave ? "PROFILE/17" : "VIDEO/51", purpose: "REPORT" };
    attempts.push({ attempt, space, body: { requestId, postId: weave ? "17" : "51", formId: weave ? "F1" : "Y1", category: "NCII" } });
    assert.ok(summary.book.observe({ attempt, space }, {
      entry: { site, requestId, receiptId: weave ? "RS" : "RV", code: "PENDING", revision: 1 },
    }));
  }
  function save(list = attempts) {
    const area = new Control();
    rows.save(area as unknown as HTMLElement, list);
    return area.children.filter(c => c.onclick);
  }
  const files = () => Promise.all(downloads.map(async blob => JSON.parse(await blob.text())));
  return { summary, sessions, report, save, files, attempts, rows };
}

const weave = { site: "SOCIAL", requestId: "QS" };
const frame = { site: "VIDEO", requestId: "QV" };
const file = (...requests: typeof weave[]) => ({ version: 1, caseId: "C6", requests });

test("disconnect hides only the lost site's report and saved numbers", async t => {
  const { summary, sessions, report, save, files, attempts } = setup(t);
  summary.refresh();
  await Promise.resolve();
  assert.match(report.textContent, /Reports: 2 sent/);
  sessions.delete("SOCIAL");
  summary.refresh();
  await Promise.resolve();
  assert.deepEqual(summary.book.snapshot(), { state: "HIDDEN" });
  assert.match(report.textContent, /Reports: 1 sent, 1 confirmed/);
  assert.match(report.textContent, /QV .*Receipt RV/);
  assert.match(report.textContent, /Only currently verified sites/);
  assert.doesNotMatch(report.textContent, /QS|Receipt RS|Status checks:/);
  save(attempts.slice(1))[0].onclick!();
  assert.deepEqual(await files(), [file(frame)]);
});

test("expiry redraws the remaining site, then hides the last receipt without a manual refresh", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { summary, sessions, report, save, files } = setup(t);
  sessions.get("VIDEO")!.expires = Date.now() + 100;
  summary.refresh();
  await Promise.resolve();
  t.mock.timers.tick(101);
  assert.match(report.textContent, /QS .*Receipt RS/);
  assert.doesNotMatch(report.textContent, /QV|Receipt RV/);
  save()[0].onclick!();
  assert.deepEqual(await files(), [file(weave)]);
  t.mock.timers.tick(60_000);
  assert.match(report.textContent, /cannot be verified/);
  assert.doesNotMatch(report.textContent, /QS|Receipt RS/);
  assert.equal(save().length, 0);
});

test("different verified accounts can each save their own report numbers", async t => {
  const { save, files } = setup(t, "U2");
  const buttons = save();
  assert.equal(buttons.length, 2);
  assert.match(buttons[0].textContent, /Weave/);
  assert.match(buttons[1].textContent, /Frame/);
  for (const button of buttons) button.onclick!();
  assert.deepEqual(await files(), [file(weave), file(frame)]);
});

test("a combined download must still match both site sessions at the click", async t => {
  const { sessions, save, files } = setup(t);
  const [button] = save();
  assert.equal(button.textContent, "Save case file");
  button.onclick!();
  const login = sessions.get("SOCIAL")!;
  sessions.set("SOCIAL", { ...login, session: "renewed" });
  button.onclick!();
  sessions.delete("SOCIAL");
  button.onclick!();
  assert.deepEqual(await files(), [file(weave, frame)]);
});

test("a changed account, demo space or unverified login cannot authorize display or download", async t => {
  const { summary, sessions, report, save, files, attempts, rows } = setup(t, "U2");
  const login = sessions.get("VIDEO")!;
  const [, stale] = save();
  const pair = { site: "VIDEO" as const, requestId: "QV" };
  rows.draw(new Control() as unknown as HTMLElement, "C6", pair, attempts[1]);
  assert.equal(rows.value(pair)?.entry.requestId, "QV");
  const changes = [{ account: "U1" }, { space: 3 }, { origin: siteOrigin("SOCIAL") },
    { site: "SOCIAL" }, { tab: "" }, { session: "" }, { expires: NaN }];
  for (const patch of changes) {
    sessions.set("VIDEO", { ...login, ...patch });
    summary.refresh();
    await Promise.resolve();
    assert.deepEqual(summary.book.snapshot(), { state: "HIDDEN" });
    assert.doesNotMatch(report.textContent, /QV|Receipt RV/);
    assert.equal(rows.value(pair), undefined);
    stale.onclick!();
    const buttons = save();
    assert.equal(buttons.length, 1);
    buttons[0].onclick!();
  }
  const downloads = await files();
  assert.equal(downloads.length, changes.length);
  for (const saved of downloads) assert.deepEqual(saved, file(weave));
});

test("other cases, non-reports and corrupt attempts cannot supply file numbers", async t => {
  const { attempts, save, files } = setup(t, "U2");
  const [valid, other] = attempts;
  const foreign = { ...other, attempt: { ...other.attempt, caseId: "C7" } };
  assert.equal(save([foreign]).length, 0);
  const buttons = save([valid, foreign, { ...other, attempt: { ...other.attempt, purpose: "PROTECT" } },
    { ...other, body: { ...other.body, requestId: "wrong" } }]);
  assert.equal(buttons.length, 1);
  buttons[0].onclick!();
  assert.deepEqual(await files(), [file(weave)]);
});
