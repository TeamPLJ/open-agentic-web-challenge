import assert from "node:assert/strict";
import { test } from "node:test";
import { startInvestigation } from "../investigation/investigation.ts";
import { draftBook, type Ports, type Preview } from "./book.ts";
import type { Site } from "../../platform/common.ts";
import type { HarmType } from "../eligibility/check-eligibility.ts";

const zero = { depth: 0, remote: 1, agent: 0, parallel: 0, seconds: 0 };
const budget = { projected: zero, limits: { ...zero, remote: 40 }, chain: [], restored: false };
const five = ["PROFILE/1", "PROFILE/2", "PROFILE/3", "PROFILE/4", "PROFILE/5"];
const facts = { ageAtCreation: "ADULT", denied: true, private: true };
function open(targets = five, statement: Record<string, unknown> = {}, ports: Partial<Ports> = {},
    types: HarmType[] = ["NCII"], duration: number | null = 36) {
  const expiry = Date.now() + 60000;
  const identity = { caseId: "C6", person: "P1" };
  const host = (site: string) => "https://" + site.toLowerCase() + ".example";
  const siteOf = (target: string) => target.startsWith("VIDEO/") ? "VIDEO" as const : "SOCIAL" as const;
  const sessions = new Set<Site>(targets.map(siteOf));
  const desk = startInvestigation({ ...identity, region: "US", subject: "SELF_ADULT", intimate: true,
    type: types[0], types, addresses: targets.map(t => host(siteOf(t)) + "/" + t),
    statement: { id: "E", revision: 1, material: "shared", targets, ...statement } },
  site => sessions.has(site) ? { ...identity, site, origin: host(site), session: "S", space: 1,
    account: "U1", expires: expiry, tab: "T" } : undefined);
  assert.ok("authorize" in desk);
  const ids = new Map<string, string>();
  for (const site of sessions) {
    const clues = desk.authorize(site, { lookup: true, scope: "TARGETS" });
    for (const clue of clues) {
      const plan = desk.plan({ ...clue, type: types[0] }, budget);
      assert.ok("purpose" in plan && plan.purpose === "PUBLIC");
      const { service, postId } = plan;
      const row = { service, postId, version: 1, alias: "acct" + postId, displayName: "Public Name",
        bio: "Official account of Alex.", ...(site === "VIDEO" && duration ? { duration } : {}) };
      const received = desk.receiveLookup(plan, { site, code: "MATCH", ...(site === "VIDEO" ? { posts: [row] } : row) });
      assert.equal(received.length, 1);
      ids.set(service + "/" + postId, received[0].candidate);
    }
  }
  const issued: string[] = [];
  const views = new Map<string, AbortController>();
  const book = draftBook(desk, {
    async preview(where) {
      const key = where.service + "/" + where.postId;
      const life = new AbortController();
      views.set(key, life);
      return { ...where, previewRef: "/preview/" + key + "/" + where.version, account: "U1",
        space: 1, session: "S", signal: life.signal };
    },
    async refresh() { return false; },
    issue(where) { issued.push(where.postId); return "Q" + issued.length; },
    ...ports,
  });
  const ref = (target: string) => ids.get(target)!;
  const item = (target: string) => book.review().list.find(i => i.target === target)!;
  const prepare = async () => {
    for (const id of ids.values()) await book.prepare(id);
    return book.review();
  };
  for (const site of sessions) assert.equal(book.allow(site), true);
  return { desk, views, book, issued, ids, sessions, ref, item, prepare };
}

test("five posts, one age decision before any consent question, no number for minors", async () => {
  const { book, ref, issued, views, prepare } = open();
  assert.deepEqual((await prepare()).questions.map(q => [q.field, q.targets]), [["ageAtCreation", five]]);
  book.edit(ref(five[0]), "ageAtCreation", "MINOR");
  const result = await prepare();
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.report?.counts, { UNAVAILABLE: 5 });
  assert.ok(result.list.every(r => r.reasonCode === "AGE_RESTRICTION" && !r.editable.includes("consent")));
  assert.equal(views.size + issued.length, 0);
});

test("only a confirmed denial can unlock D09 and one answer covers the material", async () => {
  const { book, ref, issued, prepare, desk } = open();
  assert.deepEqual(desk.evidence(ref(five[0])), { state: "HOLD" });
  await prepare();
  book.edit(ref(five[0]), "ageAtCreation", "ADULT");
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["consent"]);
  book.edit(ref(five[0]), "consent", false);
  assert.deepEqual((await prepare()).report?.counts, { READY: 5 });
  assert.deepEqual((await prepare()).questions, []);
  assert.equal(issued.length, 5);
  book.edit(ref(five[0]), "consent", true);
  assert.deepEqual((await prepare()).report?.counts, { UNAVAILABLE: 5 });
  assert.equal(issued.length, 5);
});

test("confirmed statement, account exceptions and same-number services", async () => {
  const { prepare, item, issued } = open([...five, "PHOTO/1"], { ...facts, accounts: [
    { site: "SOCIAL", alias: "acct2", own: false, allowed: true, takenOver: false }] });
  const result = await prepare();
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.report?.counts, { READY: 5, EXCLUDED: 1 });
  assert.equal(item("PROFILE/2").reasonCode, "EXCEPTION");
  assert.equal(item("PHOTO/1").draft?.formId, "I1");
  assert.equal(item("PROFILE/1").draft?.formId, "F1");
  assert.ok(!issued.includes("2"));
});

test("no questions for another picture, or from a withdrawn or missing site", async () => {
  const { prepare, book, views, issued, sessions } = open(["PROFILE/17"], { ...facts, targets: [] });
  const result = await prepare();
  assert.deepEqual(result.questions, []);
  assert.equal(result.list[0].reasonCode, "INSUFFICIENT_EVIDENCE");
  assert.equal(issued.length + views.size, 0);
  sessions.clear();
  assert.deepEqual(book.review().list, []);
});

test("no REPORT consent, mismatched view, or absent issuer cannot claim readiness", async () => {
  const first = open(five, facts);
  first.book.withdraw("SOCIAL");
  assert.deepEqual((await first.prepare()).report?.counts, { HELD: 5 });
  assert.equal(first.views.size, 0);
  for (const patch of [{ space: 2 }, { version: 2 }, { account: "U2" }, { session: "next" },
    { previewRef: "/private/preview/PROFILE/1/1" }, { previewRef: "/preview/PHOTO/1/1" }]) {
    const bad = open(["PROFILE/1"], facts, { async preview(where) {
      return { ...where, account: "U1", session: "S", previewRef: "/preview/PROFILE/1/1", space: 1,
        signal: new AbortController().signal, ...patch };
    } });
    assert.equal((await bad.prepare()).list[0].reasonCode, "DRAFT_NOT_READY");
    assert.deepEqual(bad.issued, []);
  }
  for (const issue of [undefined, () => { throw Error("offline"); }]) {
    const missing = open(["PROFILE/1"], facts, { issue });
    assert.equal((await missing.prepare()).list[0].reasonCode, "NUMBER_UNAVAILABLE");
    assert.deepEqual(missing.book.review().questions, []);
  }
});

test("D13 mixed C6; 51 and 52 have separate confirmed times, approvals and snapshots", async () => {
  const a = "VIDEO/51", b = "VIDEO/52";
  const { prepare, book, ref, item, issued, views } = open(["PROFILE/17", a, b], { ...facts, ageAtCreation: "MINOR" });
  const start = await prepare();
  assert.equal(start.questions.filter(q => q.field === "description").length, 1);
  assert.equal(start.questions.filter(q => q.field === "timeRange").length, 2);
  book.edit(ref(a), "description", "same material");
  for (const id of [a, b]) book.edit(ref(id), "medium", "IMAGE");
  book.edit(ref(a), "timeRange", "00:12");
  const one = await prepare();
  assert.deepEqual(one.report?.counts, { UNAVAILABLE: 1, READY: 1, WAITING: 1 });
  assert.deepEqual(one.report?.receipts, []);
  assert.deepEqual(one.questions.map(q => [q.field, q.targets]), [["timeRange", [b]]]);
  assert.deepEqual(issued, ["51"]);
  const first = item(a);
  const approval = book.approve(first.ref, first.draft!, first.answerVersion!);
  assert.ok(approval);
  book.edit(ref(b), "timeRange", "00:36");
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["timeRange"]);
  assert.equal(item(b).reasonCode, "INVALID_FIELDS");
  book.edit(ref(b), "timeRange", "00:35");
  assert.deepEqual((await prepare()).report?.counts, { UNAVAILABLE: 1, READY: 2 });
  const second = item(b);
  assert.deepEqual(issued, ["51", "52"]);
  assert.equal(approval.signal.aborted, false);
  book.edit(ref(a), "timeRange", null);
  assert.equal(approval.signal.aborted, true);
  assert.equal(book.approve(first.ref, first.draft!, first.answerVersion!), undefined);
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["timeRange"]);
  book.edit(ref(a), "timeRange", "00:12");
  await prepare();
  assert.ok(item(a).answerVersion! > first.answerVersion!);
  assert.notEqual(item(a).draft?.requestId, first.draft?.requestId);
  assert.deepEqual(item(b), second);
  views.get(a)!.abort();
  assert.equal(item(a).outcome, "HELD");
  assert.deepEqual(item(b), second);
  book.close();
  assert.deepEqual(book.review().list, []);
});

test("missing length triggers P05 refresh, never a fabricated start or request for duration", async () => {
  let attempts = 0;
  const { prepare, views, issued } = open(["VIDEO/51"], facts, { async refresh() { attempts++; return false; } },
    ["NCII"], null);
  const result = await prepare();
  assert.equal(attempts, 1);
  assert.deepEqual(result.questions, []);
  assert.equal(result.list[0].outcome, "HELD");
  assert.equal(views.size + issued.length, 0);
});

test("late preview cannot revive a revoked authority or a changed answer", async () => {
  for (const action of ["withdraw", "amend", "expire", "close"]) {
    let resolve!: (view: Preview) => void;
    const promise = new Promise<Preview>(done => { resolve = done; });
    const { book, ref, issued, sessions } = open(["PROFILE/1"], facts, { preview: () => promise });
    const id = ref("PROFILE/1");
    const pending = book.prepare(id);
    if (action === "withdraw") book.withdraw("SOCIAL");
    if (action === "amend") book.edit(id, "consent", true);
    if (action === "expire") sessions.clear();
    if (action === "close") book.close();
    resolve({ site: "SOCIAL", service: "PROFILE", postId: "1", version: 1, account: "U1", space: 1,
      session: "S", previewRef: "/preview/PROFILE/1/1", signal: new AbortController().signal });
    await pending;
    assert.equal(book.review().list.some(i => i.draft), false);
    assert.deepEqual(issued, []);
  }
});

test("two qualified reasons are retained; D11, P07 and D13 receive one post", async () => {
  const { prepare, book, item, ref, issued } = open(["PROFILE/1"], { ...facts, change: "background replaced" },
    { suggest: () => "SYNTHETIC" }, ["NCII", "SYNTHETIC"]);
  const result = await prepare();
  const first = result.list[0];
  assert.deepEqual(first.reasons, ["NCII", "SYNTHETIC"]);
  assert.equal(first.draft?.category, "SYNTHETIC");
  assert.equal(result.report?.items.length, 1);
  assert.equal(book.choose(ref("PROFILE/1"), "IMPERSONATION"), false);
  const approved = book.approve(first.ref, first.draft!, first.answerVersion!);
  assert.ok(approved);
  assert.ok(book.choose(first.ref, "NCII"));
  await prepare();
  assert.equal(approved.signal.aborted, true);
  assert.equal(item("PROFILE/1").draft?.category, "NCII");
  assert.equal(issued.length, 2);
});

test("a matching identity and explicit denial qualify a profile but not a video form", async () => {
  const targets = ["PROFILE/1", "VIDEO/51"];
  const { prepare } = open(targets, { identity: "Alex", unauthorized: true, accounts: targets.map(target => ({
    site: target.startsWith("VIDEO") ? "VIDEO" : "SOCIAL", alias: "acct" + target.split("/")[1],
    own: false, allowed: false, takenOver: false })) }, {}, ["IMPERSONATION"]);
  const items = (await prepare()).list;
  assert.equal(items[0].draft?.formId, "F2");
  assert.equal(items[1].reasonCode, "NO_SUPPORTED_FORM");
});

test("amending one account exception retains unrelated drafts and their approvals", async () => {
  const { prepare, book, desk, ref, item, issued } = open(five, facts);
  const original = await prepare();
  const approvals = original.list.map(i => book.approve(i.ref, i.draft!, i.answerVersion!)!);
  assert.ok(desk.reviseStatement({ id: "E", revision: 2, material: "shared", ...facts, targets: five,
    accounts: [{ site: "SOCIAL", alias: "acct1", own: false, allowed: true, takenOver: false }] }));
  await prepare();
  assert.deepEqual(approvals.map(a => a.signal.aborted), [true, false, false, false, false]);
  assert.equal(item(five[0]).outcome, "EXCLUDED");
  book.exceptAccounts("SOCIAL", ["acct3"]);
  assert.equal(item(five[2]).outcome, "EXCLUDED");
  assert.equal(approvals[2].signal.aborted, true);
  assert.equal(item(five[1]).draft?.requestId, "Q2");
  assert.equal(issued.length, 5);
  assert.ok(ref(five[1]));
});

test("an expired preview or a failed number never triggers another issue on screen redraw", async () => {
  let calls = 0;
  const { book, prepare } = open(["PROFILE/1"], facts, { issue() { calls++; throw Error(); } });
  await prepare();
  book.review();
  book.review();
  assert.equal(calls, 1);
});

test("updating one video's public version cancels only its pending work", async () => {
  const { book, desk, prepare, ref, item } = open(["VIDEO/51", "VIDEO/52"], facts);
  await prepare();
  for (const name of ["VIDEO/51", "VIDEO/52"]) {
    book.edit(ref(name), "medium", "IMAGE");
    book.edit(ref(name), "description", "shared");
    book.edit(ref(name), "timeRange", "00:20");
  }
  const before = await prepare();
  const approvals = before.list.map(i => book.approve(i.ref, i.draft!, i.answerVersion!)!);
  const row = desk.candidate(ref("VIDEO/51"))!;
  assert.equal(desk.confirmPublication(row, { site: "VIDEO", code: "MATCH", posts: [
    { service: "VIDEO", postId: "51", version: 2, duration: 36, alias: "acct51" }] }), false);
  assert.deepEqual(approvals.map(x => x.signal.aborted), [true, false]);
  assert.equal(item("VIDEO/52").draft?.requestId, "Q2");
  assert.equal(item("VIDEO/51").outcome, "HELD");
});

test("conflicting descriptions hold their material only and do not block another reason", async () => {
  const { book, prepare, item, ref } = open(["VIDEO/51", "VIDEO/52", "PHOTO/17"], facts);
  await prepare();
  for (const id of ["VIDEO/51", "VIDEO/52"]) {
    book.edit(ref(id), "description", "version for " + id, false);
    book.edit(ref(id), "medium", "IMAGE");
    book.edit(ref(id), "timeRange", "00:10");
  }
  await prepare();
  assert.equal(item("VIDEO/51").reasonCode, "CONFLICT");
  assert.equal(item("VIDEO/52").reasonCode, "CONFLICT");
  assert.equal(item("PHOTO/17").outcome, "READY");
});

test("a delayed number callback cannot publish after withdrawal", async () => {
  const run = open(["PROFILE/1"], facts, { issue() {
    run.book.withdraw("SOCIAL");
    return "Q1";
  } });
  assert.deepEqual((await run.prepare()).report?.counts, { HELD: 1 });
  assert.equal(run.item("PROFILE/1").draft, undefined);
});
