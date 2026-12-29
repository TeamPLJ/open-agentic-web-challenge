import assert from "node:assert/strict";
import test from "node:test";
import { caseProgress, comparisonMilestone } from "./case-progress.ts";

function observe() {
  const turns: string[] = [];
  const progress = caseProgress(line => turns.push(line));
  return { turns, progress };
}

test("an investigation reports a batch once and waits for actual permission", () => {
  const { turns, progress } = observe();
  for (let n = 0; n <= 130; n++) {
    progress.search({ investigated: n, outstanding: 130 - n, running: true, state: "WAIT" });
  }
  assert.deepEqual(turns, []);
  const done = { investigated: 130, outstanding: 0, running: false, state: "CHECKED" };
  progress.search(done);
  progress.search(done);
  assert.equal(turns.length, 1);
  assert.match(turns[0], /review the results/);
  progress.search({ ...done, investigated: 137 });
  assert.equal(turns.length, 1);
  progress.search({ ...done, state: "CONTINUE", outstanding: 2 });
  assert.match(turns.at(-1)!, /Continue/);
  progress.search({ ...done, state: "PAUSED", outstanding: 2 });
  assert.match(turns.at(-1)!, /paused/i);
  progress.search({ ...done, investigated: 0, state: "HOLD", outstanding: 2 });
  assert.doesNotMatch(turns.at(-1)!, /finished|complete|confirmed/i);
  progress.search({ ...done, state: "HOLD", outstanding: 224 });
  assert.match(turns.at(-1)!, /incomplete/);
  const count = turns.length;
  progress.search({ ...done, state: "HOLD", outstanding: 15 });
  assert.equal(turns.length, count);
  progress.search({ ...done, state: "STOPPED", outstanding: 15 });
  assert.match(turns.at(-1)!, /stopped/);
  assert.doesNotMatch(turns.join(" "), /[0-9]|outstanding|HOLD|STOPPED|CHECKED/);
});

test("preparation, required input and mixed outcomes remain distinct from approval", () => {
  const { turns, progress } = observe();
  const noDrafts = { prepare: ["VIDEO" as const], questions: 0, invalid: false, ready: 0, held: 0, excluded: 0, guidance: 0 };
  progress.drafts(noDrafts);
  progress.drafts(noDrafts);
  assert.equal(turns.length, 1);
  assert.match(turns[0], /Frame/);
  progress.drafts({ ...noDrafts, prepare: [], questions: 3 });
  assert.match(turns.at(-1)!, /missing details/);
  assert.doesNotMatch(turns.at(-1)!, /00:12/);
  progress.drafts({ ...noDrafts, prepare: [], questions: 1, invalid: true });
  assert.match(turns.at(-1)!, /highlighted/);
  assert.doesNotMatch(turns.at(-1)!, /00:12/);
  progress.drafts({ ...noDrafts, prepare: [], questions: 1, ready: 2, held: 1, excluded: 2, guidance: 1 });
  const mixed = turns.at(-1)!;
  assert.match(mixed, /ready draft/);
  assert.match(mixed, /hold/);
  assert.match(mixed, /excluded/);
  assert.match(mixed, /separate approval/);
  assert.match(mixed, /missing details for the post/);
  assert.doesNotMatch(mixed, /sent|confirmed|[0-9]|Check the destination/);
  progress.drafts({ ...noDrafts, prepare: [], ready: 1 });
  assert.match(turns.at(-1)!, /destination and category.*separate approval/);
});

test("verified delivery and review decisions never echo a number, account or post", () => {
  const { turns, progress } = observe();
  const verified = { site: "VIDEO", code: "PENDING" as const, requestId: "private_request", receiptId: "private_receipt",
    account: "private_account", postId: "private_post", revision: 1 };
  progress.delivery(0, "VIDEO", { entry: { ...verified, receiptId: undefined } });
  assert.match(turns[0], /Do not resend/);
  progress.delivery(0, "VIDEO", { entry: verified });
  progress.delivery(0, "VIDEO", { entry: verified });
  assert.equal(turns.length, 2);
  assert.match(turns[1], /Frame confirmed receipt/);
  progress.delivery(1, "VIDEO", { entry: verified });
  assert.equal(turns.length, 3);
  progress.delivery(0, "VIDEO", { entry: { ...verified, code: "NEED_INFO", service: "VIDEO", postId: "51", missing: ["description"] } });
  assert.match(turns.at(-1)!, /more information/);
  progress.delivery(0, "VIDEO", { entry: { ...verified, code: "DECLINED" } });
  assert.match(turns.at(-1)!, /declined/);
  assert.doesNotMatch(turns.join(" "), /private_|removed/);
});

test("a rejected, processing or unknown attempt never becomes a confirmed receipt", () => {
  const { turns, progress } = observe();
  const base = { site: "SOCIAL", code: "UNKNOWN_OUTCOME" as const, revision: 0, requestId: "private_request" };
  progress.delivery(0, "SOCIAL", { entry: base });
  progress.delivery(0, "SOCIAL", { entry: base, progress: "RECEIVING" });
  progress.delivery(0, "SOCIAL", { entry: base, progress: "AWAITING_CLOSE" });
  progress.delivery(0, "SOCIAL", { entry: { ...base, code: "REJECTED" } });
  assert.equal(turns.length, 4);
  assert.doesNotMatch(turns.join(" "), /confirmed receipt|private_request/);
  assert.match(turns.at(-1)!, /rejected/);
  const another = observe();
  another.progress.delivery(0, "SOCIAL", { entry: base });
  assert.equal(another.turns.length, 1);
});

test("a malformed receipt or conflicting site cannot produce a reassuring status", () => {
  const { turns, progress } = observe();
  const pending = { site: "VIDEO", code: "PENDING" as const, requestId: "request", revision: 1 };
  progress.delivery(0, "VIDEO", { entry: { ...pending, receiptId: "not a valid token" } });
  progress.delivery(1, "SOCIAL", { entry: { ...pending, receiptId: "r" }, progress: "RECEIVING" });
  assert.equal(turns.length, 2);
  for (const turn of turns) assert.match(turn, /could not verify/);
});


test("losing a site clears the guidance and a stale repaint cannot restore a receipt", () => {
  const turns: string[] = [];
  const progress = caseProgress(line => line ? turns.push(line) : turns.length = 0);
  const result = { entry: { site: "VIDEO", code: "PENDING" as const, requestId: "q", receiptId: "r", revision: 1 } };
  progress.delivery(0, "VIDEO", result);
  assert.equal(turns.length, 1);
  progress.reset();
  progress.delivery(0, "VIDEO", result);
  assert.deepEqual(turns, []);
});

test("comparison announcements count distinct public posts, in tens", () => {
  const rows = Array.from({length: 137}, (_, index) => ({ candidateRef: String(index) }));
  assert.equal(comparisonMilestone([...rows.slice(0,9), ...rows.slice(0,9)]), 0);
  assert.equal(comparisonMilestone(rows.slice(0,10)), 10);
  assert.equal(comparisonMilestone([...rows,...rows]), 130);
});
