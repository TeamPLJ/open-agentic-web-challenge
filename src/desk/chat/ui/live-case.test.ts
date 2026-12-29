import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Site } from "../../../platform/common.ts";
import type { SentReport } from "../../card/report-delivery.ts";
import { siteOrigin } from "../../executor/public-lookup.ts";
import { purposeUsage } from "../../executor/purpose-usage.ts";
import type { StatusLogin } from "../../restore/status-channel.ts";
import { reportView } from "../session/show-report.ts";
import { drawReport } from "./report-panel.ts";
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

test("a lost status check keeps the receipt but stops presenting an earlier review as current", async t => {
  const { sessions, attempts, summary, report } = setup(t);
  t.mock.method(globalThis, "fetch", async () => { throw Error("site unavailable"); });
  const sent = attempts[1];
  const pair = { site: "VIDEO", requestId: "QV" } as const;
  sent.result = { ...pair, args: sent.body, attempt: sent.attempt, state: "SENT", attempted: true, calls: 1, remaining: 1,
    outcome: { response: { ...pair, receiptId: "RV", code: "PENDING", revision: 1 } } };
  const rows = reportRows({ sessions, summary, usage: purposeUsage(false, () => true, 2), peer: () => window,
    restored: false, changed() {} });
  t.after(rows.close);
  function render() {
    const line = new Control();
    rows.draw(line as unknown as HTMLElement, "C6", pair, sent);
    return line;
  }
  const original = render();
  assert.match(original.textContent, /Pending review The demo site is reviewing this report/);
  original.children.find(c => c.textContent === "Allow one status check")!.onclick!();
  await new Promise<void>(resolve => setImmediate(resolve));
  const failed = render();
  assert.ok(rows.previous(pair));
  assert.match(failed.textContent, /Previous result · Receipt confirmed · RV · Pending review/);
  assert.match(failed.textContent, /Status not verified/);
  assert.doesNotMatch(failed.textContent, /WAIT ·|The demo site is reviewing this report/);
  await Promise.resolve();
  assert.match(report.textContent, /Receipt RV · Last check unsuccessful/);
});

test("repeated settings changes retain only per-period counts and never inflate confirmed reports", async t => {
  const { summary, report, sessions, save, files } = setup(t);
  summary.book.review([{ site: "VIDEO", target: "VIDEO/52", outcome: "WAITING", reasonCode: "MISSING_FIELDS" }]);
  summary.pause({ investigated: 17 });
  summary.book.review([]);
  await Promise.resolve();
  assert.match(report.textContent, /Posts checked before the settings change: 17\. 1 waiting/);
  summary.pause({ investigated: 0 });
  summary.pause({ investigated: 3 });
  await Promise.resolve();
  assert.match(report.textContent, /Post checks across earlier permissions: 20\./);
  assert.match(report.textContent, /Period 1: 17 checked, 1 waiting/);
  assert.match(report.textContent, /Period 2: 3 checked, 0 waiting/);
  assert.doesNotMatch(report.textContent, /Period 3|VIDEO\/52|No investigation started/);
  assert.match(report.textContent, /Reports: 2 sent, 2 confirmed/);
  save()[0].onclick!();
  assert.deepEqual(await files(), [file(weave, frame)]);
  const original = sessions.get("SOCIAL")!;
  sessions.delete("SOCIAL");
  summary.refresh();
  await Promise.resolve();
  assert.doesNotMatch(report.textContent, /earlier permissions|Period 1|Period 2/);
  sessions.set("SOCIAL", original);
  summary.refresh();
  await Promise.resolve();
  assert.match(report.textContent, /Post checks across earlier permissions: 20\./);
});

test("a standalone alert check is counted separately and hidden when a site is lost", async t => {
  const { summary, report, sessions } = setup(t);
  summary.checkedAlert();
  await Promise.resolve();
  assert.match(report.textContent, /Alert posts checked separately: 1/);
  assert.doesNotMatch(report.textContent, /No investigation started/);
  assert.match(report.textContent, /Weave · Report · PROFILE\/17 · Request QS/);
  assert.match(report.textContent, /Frame · Report · VIDEO\/51 · Request QV/);
  sessions.delete("VIDEO");
  summary.refresh();
  await Promise.resolve();
  assert.doesNotMatch(report.textContent, /Alert posts|VIDEO\/51|QV/);
});

test("a cancellation identifies its registration and does not imply that coverage ended", async t => {
  const { summary, report, sessions } = setup(t);
  const attempt = { caseId: "C6", site: "VIDEO", account: "U1", purpose: "CANCEL", target: "Z12", requestId: "QC" };
  const sent = { attempt, space: 2 };
  assert.ok(summary.book.observe(sent, {
    entry: { site: "VIDEO", requestId: "QC", receiptId: "RC", code: "PENDING", revision: 1 },
  }));
  summary.refresh();
  await Promise.resolve();
  assert.match(report.textContent, /Frame · Cancellation · Registration Z12 · Request QC · Cancellation pending. Do not resend. · Receipt RC/);
  assert.doesNotMatch(report.textContent, /Cancellation confirmed/);
  sessions.delete("VIDEO");
  summary.refresh();
  await Promise.resolve();
  assert.doesNotMatch(report.textContent, /Z12|QC|RC|Cancellation/);
});

test("unknown delivery, missing receipts and rejected cancellations cannot show a receipt", t => {
  setup(t);
  const site = "SOCIAL";
  const view = reportView({ counts: {}, items: [], receipts: [
    { site, requestId: "Q1", code: "UNKNOWN_OUTCOME", receiptId: "R1" },
    { site, requestId: "Q2", code: "PENDING" },
    { site, requestId: "Q3", code: "REJECTED", rejectCode: "CANCEL_NOT_PROCESSED_FINAL", receiptId: "R3" },
  ] });
  assert.ok(view);
  const text = drawReport(view, { protections: [], reasons: [], rows: [
    { site, requestId: "Q1", purpose: "REPORT", target: "VIDEO/52" },
    { site, requestId: "Q3", purpose: "CANCEL", target: "Z12" },
  ] }).map(row => row.textContent).join(" ");
  assert.match(text, /Request Q1 .*Do not resend.*Request Q2 .*Do not resend/);
  assert.match(text, /Registration Z12 · Request Q3 .*not processed/);
  assert.doesNotMatch(text, /Receipt R1|Receipt R3|In review|VIDEO\/52/);
});

test("a saved summary with an unknown attempt never implies a successful delivery", t => {
  setup(t);
  const view = reportView({ counts: {}, items: [], receipts: [], sends: {
    REPORT: { sent: 1, confirmed: 0, rejected: 0, unknown: 1 },
  } });
  assert.ok(view);
  const text = drawReport(view).map(row => row.textContent).join(" ");
  assert.match(text, /1 sent, 0 confirmed, 0 rejected, 1 unknown/);
  assert.match(text, /no confirmed receipt.*Do not resend/);
  assert.doesNotMatch(text, /Receipt confirmed/);
});

test("a human-readable reason replaces the internal code without exposing arbitrary text", t => {
  setup(t);
  const view = reportView({ counts: {}, receipts: [], items: [
    { target: "VIDEO/52", outcome: "HELD", reasonCode: "INSUFFICIENT_EVIDENCE" },
    { target: "VIDEO/51", outcome: "HELD", reasonCode: "private_reason" },
  ] });
  assert.ok(view);
  const text = drawReport(view, { protections: [], rows: [],
    reasons: [{ target: "VIDEO/52", reasons: ["SYNTHETIC", "private_value"] }],
  }).map(row => row.textContent).join(" ");
  assert.match(text, /VIDEO\/52 · More evidence is needed for this post. · Altered image or video/);
  assert.doesNotMatch(text, /SYNTHETIC|INSUFFICIENT_EVIDENCE|private_/);
});
