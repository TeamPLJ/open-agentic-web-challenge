import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeEntry, type Entry } from "../card/entry.ts";
import { startInvestigation } from "../investigation/investigation.ts";
import { recordGlobalIo } from "../testing/io-guard.ts";
import { draftBook, type Ports, type Preview } from "./book.ts";
import type { Site } from "../../platform/common.ts";
import type { HarmType } from "../eligibility/check-eligibility.ts";

const zero = { depth: 0, remote: 1, agent: 0, parallel: 0, seconds: 0 };
const budget = { projected: zero, limits: { ...zero, remote: 40 }, chain: [], restored: false };
const five = ["PROFILE/1", "PROFILE/2", "PROFILE/3", "PROFILE/4", "PROFILE/5"];
const facts = { ageAtCreation: "ADULT", denied: true, private: true };
function open(targets = five, statement: Record<string, unknown> = {}, ports: Partial<Ports> = {},
    types: HarmType[] = ["NCII"], duration: number | null = 36, later: string[] = [], intimate = true, lifetime = 60000) {
  const expiry = Date.now() + lifetime;
  const identity = { caseId: "C6", person: "P1" };
  const host = (site: string) => "https://" + site.toLowerCase() + ".example";
  const siteOf = (target: string) => target.startsWith("VIDEO/") ? "VIDEO" as const : "SOCIAL" as const;
  const sessions = new Set<Site>(targets.map(siteOf));
  const desk = startInvestigation({ ...identity, region: "US", subject: "SELF_ADULT", intimate,
    type: types[0], types, addresses: targets.map(t => host(siteOf(t)) + "/" + t),
    statement: { id: "E", revision: 1, material: "shared", targets, ...statement } },
  site => sessions.has(site) ? { ...identity, site, origin: host(site), session: "S", space: 1,
    account: "U1", expires: expiry, tab: "T" } : undefined);
  assert.ok("authorize" in desk);
  const ids = new Map<string, string>();
  const delayed: (() => void)[] = [];
  for (const site of sessions) {
    const clues = desk.authorize(site, { lookup: true, scope: "TARGETS" });
    for (const clue of clues) {
      const plan = desk.plan({ ...clue, type: types[0] }, budget);
      assert.ok("purpose" in plan && plan.purpose === "PUBLIC");
      const { service, postId } = plan;
      const row = { service, postId, version: 1, alias: "acct" + postId, displayName: "Public Name",
        bio: "Official account of Alex.", ...(site === "VIDEO" && duration ? { duration } : {}) };
      const receive = () => {
        const received = desk.receiveLookup(plan, { site, code: "MATCH", ...(site === "VIDEO" ? { posts: [row] } : row) });
        assert.equal(received.length, 1);
        ids.set(service + "/" + postId, received[0].candidate);
      };
      if (later.includes(service + "/" + postId)) delayed.push(receive);
      else receive();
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
  return { desk, views, book, issued, ids, sessions, ref, item, prepare, receiveLater: () => delayed.splice(0).forEach(fn => fn()) };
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

test("withdrawing an owned-account exclusion cannot restore a corrected initial statement", async () => {
  const target = "PROFILE/1";
  const { desk, book, ref, prepare, issued } = open([target], facts);
  const original = { id: "E", material: "shared", ...facts, targets: [target] };
  const owned = { site: "SOCIAL", alias: "acct1", own: true, allowed: false, takenOver: false };
  await prepare();
  book.edit(ref(target), "ageAtCreation", "MINOR");
  assert.equal((await prepare()).list[0].reasonCode, "AGE_RESTRICTION");
  assert.ok(desk.reviseStatement({ ...original, revision: 2, accounts: [owned] }));
  assert.equal((await prepare()).list[0].outcome, "EXCLUDED");
  assert.ok(desk.reviseStatement({ ...original, revision: 3, accounts: [] }));
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["ageAtCreation"]);
  book.edit(ref(target), "ageAtCreation", "ADULT");
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["consent"]);
  assert.deepEqual(issued, ["1"]);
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

test("clearing publication permission survives an age correction and account exclusion", async () => {
  const id = "PROFILE/1";
  const { prepare, ref, book, issued } = open([id], facts);
  await prepare();
  book.edit(ref(id), "consent", null);
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["consent"]);
  book.edit(ref(id), "ageAtCreation", "MINOR");
  assert.deepEqual((await prepare()).questions, []);
  book.edit(ref(id), "ageAtCreation", "ADULT");
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["consent"]);
  book.exceptAccounts("SOCIAL", ["acct1"]);
  assert.equal((await prepare()).list[0].outcome, "EXCLUDED");
  book.exceptAccounts("SOCIAL", []);
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["ageAtCreation"]);
  book.edit(ref(id), "ageAtCreation", "ADULT");
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["consent"]);
  assert.deepEqual(issued, ["1"]);
});

test("only an explicit recheck may retry an unavailable number", async () => {
  let calls = 0;
  const { prepare, book, ref } = open(["PROFILE/1"], facts, { issue() {
    if (++calls === 1) throw Error("temporarily unavailable");
    return "Q2";
  } });
  assert.equal((await prepare()).list[0].reasonCode, "NUMBER_UNAVAILABLE");
  assert.equal(book.review().list[0].outcome, "HELD");
  assert.equal(calls, 1);
  await prepare();
  assert.equal(calls, 1);
  await book.prepare(ref("PROFILE/1"), true);
  assert.equal((await prepare()).list[0].draft?.requestId, "Q2");
  await prepare();
  assert.equal(calls, 2);
});

test("permission granted for one account cannot overwrite the denial on a different post", async () => {
  const { book, prepare, ref, item } = open(five, facts);
  await prepare();
  book.edit(ref(five[0]), "consent", true, false);
  book.edit(ref(five[1]), "consent", null);
  await prepare();
  assert.equal(item(five[0]).reasonCode, "PUBLICATION_ALLOWED");
  assert.equal(item(five[1]).outcome, "WAITING");
});

test("a later match for the same declared material uses the current age and permission once", async () => {
  const { book, prepare, ref, receiveLater, issued } = open(five, {}, {}, ["NCII"], 36, five.slice(1));
  await prepare();
  book.edit(ref(five[0]), "ageAtCreation", "ADULT");
  book.edit(ref(five[0]), "consent", false);
  assert.deepEqual((await prepare()).report?.counts, { READY: 1 });
  receiveLater();
  const result = await prepare();
  assert.deepEqual(result.questions, []);
  assert.deepEqual(result.report?.counts, { READY: 5 });
  assert.equal(issued.length, 5);
});

test("an inapplicable first reason does not hide necessary facts for another reason", async () => {
  const photo = open(["PHOTO/17"], { private: false }, {}, ["NCII", "SYNTHETIC"], 36, [], false);
  assert.deepEqual((await photo.prepare()).questions.map(q => q.field), ["change"]);
  photo.book.edit(photo.ref("PHOTO/17"), "change", "Face replaced");
  assert.equal((await photo.prepare()).list[0].draft?.category, "SYNTHETIC");
  const profile = open(["PROFILE/17"], {}, {}, ["IMPERSONATION", "NCII"]);
  assert.deepEqual((await profile.prepare()).questions.map(q => q.field), ["ageAtCreation"]);
  profile.book.edit(profile.ref("PROFILE/17"), "ageAtCreation", "ADULT");
  assert.deepEqual((await profile.prepare()).questions.map(q => q.field), ["consent"]);
});

test("a corrected fact drops the preferred reason but retains independent evidence", async () => {
  const id = "VIDEO/51";
  const { book, ref, prepare } = open([id], { ...facts, change: "Altered image" },
    { suggest: () => "NCII" }, ["NCII", "SYNTHETIC"]);
  await prepare();
  for (const [key, value] of [["medium", "IMAGE"], ["timeRange", "00:15"], ["description", "Private image"]] as const)
    book.edit(ref(id), key, value);
  const before = (await prepare()).list[0];
  assert.equal(before.draft?.category, "NCII");
  const approval = book.approve(before.ref, before.draft!, before.answerVersion!)!;
  book.edit(ref(id), "private", false);
  const after = (await prepare()).list[0];
  assert.equal(approval.signal.aborted, true);
  assert.deepEqual(after.reasons, ["SYNTHETIC"]);
  assert.equal(after.reason, "SYNTHETIC");
  assert.ok(after.questions.includes("description"));
  book.edit(ref(id), "description", "Altered image");
  assert.equal((await prepare()).list[0].draft?.category, "SYNTHETIC");
});

test("excluding an account cancels an impersonation approval outside explicit material targets", async () => {
  const { book, prepare, item } = open(["PROFILE/17"], { targets: [], identity: "Alex", unauthorized: true,
    accounts: [{ site: "SOCIAL", alias: "acct17", own: false, allowed: false, takenOver: false }] }, {}, ["IMPERSONATION"]);
  const first = (await prepare()).list[0];
  assert.equal(first.draft?.formId, "F2");
  const approval = book.approve(first.ref, first.draft!, first.answerVersion!)!;
  book.exceptAccounts("SOCIAL", ["acct17"]);
  assert.equal(approval.signal.aborted, true);
  assert.equal(item("PROFILE/17").outcome, "EXCLUDED");
});

test("a malformed creation age requires just the age correction", async () => {
  const run = open(five, { ageAtCreation: "17" });
  const view = await run.prepare();
  assert.deepEqual(view.questions.map(q => q.field), ["ageAtCreation"]);
  assert.ok(view.list.every(item => item.reasonCode === "INVALID_FIELDS"));
  assert.equal(run.issued.length, 0);
});

test("qualified impersonation or alteration does not hide missing facts for NCII", async () => {
  const id = "PROFILE/17";
  const claim = { identity: "Alex", unauthorized: true, otherOperator: true };
  const p = open([id], claim, {}, ["NCII", "IMPERSONATION"]);
  assert.deepEqual((await p.prepare()).questions.map(q => q.field), ["ageAtCreation"]);
  // A separate, already supported reason can be chosen without answering NCII questions.
  const alternate = open([id], claim, {}, ["NCII", "IMPERSONATION"]);
  const pending = await alternate.prepare();
  assert.deepEqual(pending.list[0].reasons, ["IMPERSONATION"]);
  assert.equal(alternate.issued.length, 0);
  assert.ok(alternate.book.choose(alternate.ref(id), "IMPERSONATION"));
  const switched = await alternate.prepare();
  assert.equal(switched.list[0].draft?.formId, "F2");
  assert.deepEqual(switched.questions, []);
  p.book.edit(p.ref(id), "ageAtCreation", "MINOR");
  const limited = (await p.prepare()).list[0];
  assert.equal(limited.reasonCode, "AGE_RESTRICTION");
  assert.deepEqual(limited.reasons, ["IMPERSONATION"]);
  assert.equal(p.issued.length, 0);
  assert.ok(p.book.choose(limited.ref, "IMPERSONATION"));
  assert.equal((await p.prepare()).list[0].draft?.formId, "F2");
  for (const type of ["SYNTHETIC", "IMPERSONATION"] as const) {
    const t = "VIDEO/51";
    const v = open([t], { ...claim, change: "Face replaced" }, {}, ["NCII", type]);
    assert.deepEqual((await v.prepare()).questions.map(q => q.field), ["consent"]);
    v.book.edit(v.ref(t), "consent", false);
    const next = (await v.prepare()).list[0];
    assert.deepEqual(next.reasons, ["NCII", type]);
    assert.equal(next.reason, "NCII");
    assert.ok(next.questions.includes("timeRange"));
  }
});

test("a version change keeps valid common answers and a neighbour's approval, but no scene time", async () => {
  const a = "VIDEO/51", b = "VIDEO/52";
  const { book, ref, prepare, desk, item, issued } = open([a, b]);
  await prepare();
  book.edit(ref(a), "consent", false);
  book.edit(ref(a), "description", "Private clip");
  for (const id of [a, b]) {
    book.edit(ref(id), "medium", "IMAGE");
    book.edit(ref(id), "timeRange", "00:12");
  }
  await prepare();
  const neighbour = item(b);
  const approval = book.approve(neighbour.ref, neighbour.draft!, neighbour.answerVersion!)!;
  const row = desk.candidate(ref(a))!;
  desk.confirmPublication(row, { site: "VIDEO", code: "MATCH", posts: [
    { service: "VIDEO", postId: "51", version: 2, duration: 36, alias: "acct51" }] });
  const view = await prepare();
  assert.deepEqual(view.questions.map(q => q.field).sort(), ["medium", "timeRange"]);
  book.edit(ref(a), "consent", false);
  await prepare();
  assert.equal(approval.signal.aborted, false);
  assert.deepEqual(item(b), neighbour);
  assert.deepEqual(issued, ["51", "52"]);
});

test("a withdrawn exception list requires confirmation before any new numbers", async () => {
  const { book, prepare, issued } = open(["PROFILE/1"], facts);
  book.exceptAccounts("SOCIAL", ["acct1"]);
  assert.equal((await prepare()).list[0].outcome, "EXCLUDED");
  book.withdraw("SOCIAL");
  assert.ok(book.allow("SOCIAL"));
  assert.equal((await prepare()).list[0].reasonCode, "CHECK_EXCEPTIONS");
  assert.equal(issued.length, 0);
  book.exceptAccounts("SOCIAL", ["acct1"]);
  assert.equal((await prepare()).list[0].outcome, "EXCLUDED");
});

test("a completed preview outlives the read deadline but expires on withdrawal", async () => {
  const { readPreview } = await import("./preview.ts");
  const request = new AbortController(), permission = new AbortController();
  const peer = { closed: false, postMessage(x: { id: string }, origin: string, ports: MessagePort[]) {
    assert.equal(origin, "https://video.example");
    ports[0].postMessage({ type: "preview", id: x.id, site: "VIDEO", service: "VIDEO", postId: "51",
      version: 1, account: "U1", session: "S", space: 1, previewRef: "/preview/VIDEO/51/1" });
  } } as unknown as Window;
  const { prepare, book, ref, item } = open(["VIDEO/51"], facts, {
    preview: (where, signal) => readPreview(() => peer, where, AbortSignal.any([request.signal, signal]),
      AbortSignal.any([permission.signal, signal])),
  });
  try {
    await prepare();
    const id = "VIDEO/51";
    book.edit(ref(id), "description", "Test clip");
    book.edit(ref(id), "medium", "IMAGE");
    book.edit(ref(id), "timeRange", "00:12");
    const before = (await prepare()).list[0];
    const approval = book.approve(before.ref, before.draft!, before.answerVersion!)!;
    request.abort();
    assert.equal(item(id).outcome, "READY");
    assert.equal(approval.signal.aborted, false);
    permission.abort();
    assert.equal(item(id).outcome, "HELD");
    assert.equal(approval.signal.aborted, true);
  } finally { book.close(); }
});

test("a cleared initial declaration stays cleared across withdrawal and renewed preparation", async () => {
  const id = "PROFILE/17";
  const { book, prepare, ref, issued } = open([id], facts);
  await prepare();
  book.edit(ref(id), "consent", null);
  book.withdraw("SOCIAL");
  assert.ok(book.allow("SOCIAL"));
  assert.deepEqual((await prepare()).questions.map(q => q.field), ["consent"]);
  assert.equal(issued.length, 1);
});

test("a new version cannot restore a cleared declaration even without a live neighbour", async () => {
  const id = "PROFILE/17";
  const { book, prepare, ref, desk, issued } = open([id], { ...facts, material: undefined });
  await prepare();
  book.edit(ref(id), "consent", null);
  const row = desk.candidate(ref(id))!;
  desk.confirmPublication(row, { site: "SOCIAL", code: "MATCH", service: "PROFILE", postId: "17",
    version: 2, alias: "acct17", displayName: "Public Name" });
  const current = await prepare();
  assert.equal(current.list[0].version, 2);
  assert.deepEqual(current.questions.map(q => q.field), ["consent"]);
  assert.equal(issued.length, 1);
});

test("switching to an independent reason retains corrections for late posts in the original scope", async () => {
  const a = "PHOTO/17", b = "PHOTO/18";
  const { prepare, receiveLater, book, ref, item } = open([a,b], { ...facts, change: "Face replaced" }, {},
    ["NCII", "SYNTHETIC"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", true);
  await prepare();
  assert.equal(item(a).draft?.category, "SYNTHETIC");
  receiveLater();
  await prepare();
  assert.deepEqual(item(b).reasons, ["SYNTHETIC"]);
  assert.equal(item(b).draft?.category, "SYNTHETIC");
});

test("late matches never revive a withdrawn publication answer after an age correction", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  const { prepare, receiveLater, book, ref, issued } = open([a, b], facts, {}, ["NCII"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", null);
  book.edit(ref(a), "ageAtCreation", "MINOR");
  book.edit(ref(a), "ageAtCreation", "ADULT");
  receiveLater();
  const out = await prepare();
  assert.deepEqual(out.questions.map(q => [q.field, q.targets]), [["consent", [a, b]]]);
  assert.equal(issued.length, 1);
});

test("an unchanged side of a resolved description conflict prepares without a number retry", async () => {
  const a = "VIDEO/51", b = "VIDEO/52";
  const { prepare, ref, book, issued } = open([a, b], facts);
  await prepare();
  for (const id of [a, b]) {
    book.edit(ref(id), "medium", "IMAGE");
    book.edit(ref(id), "timeRange", "00:12");
    book.edit(ref(id), "description", id === a ? "First" : "Second", false);
  }
  assert.ok((await prepare()).list.every(i => i.reasonCode === "CONFLICT"));
  assert.equal(issued.length, 0);
  book.edit(ref(a), "description", "First");
  assert.deepEqual((await prepare()).report?.counts, { READY: 2 });
  assert.deepEqual(issued, ["51", "52"]);
});

test("a post-specific permission cannot be overwritten by a sibling after refresh", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  const { prepare, ref, book, desk, item, issued } = open([a, b], { ageAtCreation: "ADULT" });
  await prepare();
  book.edit(ref(a), "consent", false);
  book.edit(ref(a), "consent", true, false);
  await prepare();
  assert.equal(item(a).reasonCode, "PUBLICATION_ALLOWED");
  const neighbour = item(b);
  const approval = book.approve(neighbour.ref, neighbour.draft!, neighbour.answerVersion!)!;
  desk.confirmPublication(desk.candidate(ref(a))!, { site: "SOCIAL", code: "MATCH", service: "PROFILE",
    postId: "17", version: 2, alias: "acct17" });
  const current = await prepare();
  assert.deepEqual(current.questions.map(q => [q.field, q.targets]), [["consent", [a]]]);
  book.edit(ref(a), "consent", true);
  await prepare();
  assert.equal(approval.signal.aborted, false);
  assert.deepEqual(issued, ["18"]);
});

test("a match arriving during minor guidance also needs new permission after an age correction", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  const { prepare, receiveLater, book, ref, issued } = open([a, b], facts, {}, ["NCII"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", null);
  book.edit(ref(a), "ageAtCreation", "MINOR");
  receiveLater();
  assert.deepEqual((await prepare()).report?.counts, { UNAVAILABLE: 2 });
  book.edit(ref(a), "ageAtCreation", "ADULT");
  assert.deepEqual((await prepare()).questions.map(q => [q.field, q.targets]), [["consent", [a, b]]]);
  assert.equal(issued.length, 1);
});

test("clearing a corrected declaration after a category switch also blocks late arrivals", async () => {
  const a = "PHOTO/17", b = "PHOTO/18";
  const { prepare, receiveLater, book, ref, issued } = open([a, b], { ...facts, change: "Face replaced" }, {},
    ["NCII", "SYNTHETIC"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", true);
  assert.equal((await prepare()).list[0].reason, "SYNTHETIC");
  book.edit(ref(a), "consent", null);
  receiveLater();
  assert.deepEqual((await prepare()).questions.map(q => [q.field, q.targets]), [["consent", [a, b]]]);
  assert.deepEqual(issued, ["17", "17"]);
});

test("late matches cannot use the original declaration when the first record was replaced", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  const { prepare, receiveLater, book, ref, issued, desk } = open([a, b], facts, {}, ["NCII"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", null);
  desk.confirmPublication(desk.candidate(ref(a))!, { site: "SOCIAL", code: "MATCH", service: "PROFILE",
    postId: "17", version: 2, alias: "acct17" });
  await prepare();
  receiveLater();
  assert.deepEqual((await prepare()).questions.map(q => [q.field, q.targets]), [["consent", [a, b]]]);
  assert.deepEqual(issued, ["17"]);
});

test("age at creation still governs the material after a change of proposed reason", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  const { prepare, receiveLater, book, ref, issued } = open([a, b], { ...facts, change: "Face replaced" }, {},
    ["NCII", "SYNTHETIC"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", true);
  await prepare();
  book.edit(ref(a), "ageAtCreation", "MINOR");
  receiveLater();
  assert.deepEqual((await prepare()).report?.counts, { UNAVAILABLE: 2 });
  assert.deepEqual(issued, ["17"]);
});

test("explicit per-post scope is retained even when the value initially agrees", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  for (const granted of [true, false]) {
    const { book, desk, prepare, ref, issued } = open([a, b], { ...facts, denied: !granted });
    await prepare();
    book.edit(ref(a), "consent", granted, false);
    book.edit(ref(b), "consent", !granted);
    await prepare();
    const before = issued.length;
    desk.confirmPublication(desk.candidate(ref(a))!, { site: "SOCIAL", code: "MATCH", service: "PROFILE",
      postId: "17", version: 2, alias: "acct17" });
    const view = await prepare();
    assert.deepEqual(view.questions.map(q => [q.field, q.targets]), [["consent", [a]]]);
    assert.equal(issued.length, before);
  }
});

test("a group age correction clears initial permissions even if the first post had a local exception", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  const { prepare, receiveLater, book, ref, issued } = open([a, b], facts, {}, ["NCII"], 36, [b]);
  await prepare();
  book.edit(ref(a), "consent", true, false);
  book.edit(ref(a), "ageAtCreation", "MINOR");
  receiveLater();
  assert.deepEqual((await prepare()).report?.counts, { UNAVAILABLE: 2 });
  book.edit(ref(a), "ageAtCreation", "ADULT");
  const out = await prepare();
  assert.equal(out.list.every(i => i.outcome === "WAITING"), true);
  assert.equal(issued.length, 1);
});

test("restoring an account exception applies all corrections made while excluded", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  for (const later of [[], [b]]) for (const age of [false, true]) {
    const { prepare, receiveLater, book, ref, issued, item } = open([a, b], facts, {}, ["NCII"], 36, later);
    await prepare();
    const before = issued.length;
    book.exceptAccounts("SOCIAL", ["acct18"]);
    if (age) book.edit(ref(a), "ageAtCreation", "MINOR");
    else book.edit(ref(a), "consent", null);
    receiveLater();
    await prepare();
    assert.equal(item(b).outcome, "EXCLUDED");
    book.exceptAccounts("SOCIAL", []);
    const view = await prepare();
    if (age) assert.deepEqual(view.report?.counts, { UNAVAILABLE: 2 });
    else assert.deepEqual(view.questions.map(q => [q.field, q.targets]), [["consent", [a, b]]]);
    assert.equal(issued.length, before);
  }
});

test("a different category cannot hide a withdrawn fact when switching back", async () => {
  for (const service of ["PROFILE", "PHOTO"]) {
    const a = service + "/17", b = service + "/18";
    const { prepare, book, ref, item, issued } = open([a, b], { ...facts, identity: "Alex", unauthorized: true,
      otherOperator: true }, {}, ["NCII", "IMPERSONATION"]);
    await prepare();
    assert.ok(book.choose(ref(b), "IMPERSONATION"));
    await prepare();
    const unaffected = item(b);
    const approval = book.approve(unaffected.ref, unaffected.draft!, unaffected.answerVersion!)!;
    const before = issued.length;
    if (service === "PROFILE") book.edit(ref(a), "ageAtCreation", "MINOR");
    else book.edit(ref(a), "consent", null);
    assert.equal(approval.signal.aborted, false);
    book.choose(ref(b), "NCII");
    await prepare();
    assert.notEqual(item(b).draft?.category, "NCII");
    assert.equal(issued.length, before);
  }
});

test("a common private declaration cannot reappear on a late second site after refresh", async () => {
  const a = "PHOTO/17", b = "VIDEO/51";
  const { prepare, receiveLater, book, ref, desk, item } = open([a, b], facts, {}, ["NCII"], 36, [b]);
  await prepare();
  book.edit(ref(a), "private", null);
  desk.confirmPublication(desk.candidate(ref(a))!, { site: "SOCIAL", code: "MATCH", service: "PHOTO",
    postId: "17", version: 2, alias: "acct17" });
  receiveLater();
  await prepare();
  assert.deepEqual(item(b).questions, ["private"]);
});

test("answering both F1 categories in one form does not erase the other category's confirmation", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  for (const field of ["consent", "private"] as const) for (const order of [[a, b], [b, a]]) {
    const { prepare, book, ref, item } = open([a, b], { ...facts, change: "Face replaced" }, {},
      ["NCII", "SYNTHETIC"]);
    await prepare();
    assert.ok(book.choose(ref(b), "SYNTHETIC"));
    await prepare();
    book.edit(ref(a), field, null);
    assert.equal((await prepare()).questions.filter(q => q.field === field).length, 2);
    for (const id of order) book.edit(ref(id), field, field === "private");
    assert.deepEqual((await prepare()).report?.counts, { READY: 2 });
    assert.equal(item(a).draft?.category, "NCII");
    assert.equal(item(b).draft?.category, "SYNTHETIC");
  }
});

test("clearing one shared confirmation after a category switch cancels both dependent approvals", async () => {
  const a = "PROFILE/17", b = "PROFILE/18";
  for (const switched of [a, b]) {
    const { prepare, book, ref, item } = open([a, b], { ageAtCreation: "ADULT", change: "Face replaced" }, {},
      ["NCII", "SYNTHETIC"]);
    assert.equal((await prepare()).questions.length, 1);
    book.edit(ref(a), "consent", false);
    await prepare();
    assert.ok(book.choose(ref(switched), "SYNTHETIC"));
    const ready = await prepare();
    const approvals = ready.list.map(i => book.approve(i.ref, i.draft!, i.answerVersion!)!);
    book.edit(ref(switched), "consent", false);
    await prepare();
    assert.ok(approvals.every(approval => !approval.signal.aborted));
    book.edit(ref(switched), "consent", null);
    assert.ok(approvals.every(approval => approval.signal.aborted));
    assert.deepEqual((await prepare()).report?.counts, { WAITING: 2 });
    for (const id of [a, b]) book.edit(ref(id), "consent", false);
    assert.deepEqual((await prepare()).report?.counts, { READY: 2 });
    const other = switched === a ? b : a;
    const kept = item(other);
    const approval = book.approve(kept.ref, kept.draft!, kept.answerVersion!)!;
    book.edit(ref(switched), "consent", null);
    await prepare();
    assert.equal(approval.signal.aborted, false);
    assert.deepEqual(item(other), kept);
  }
});

test("after categories converge, revocation follows the original confirmation across three posts", async () => {
  const a = "PROFILE/17", b = "PROFILE/18", c = "PROFILE/19";
  for (const clear of [a, b, c]) for (const repeat of [false, true]) {
    const { prepare, book, ref } = open([a, b, c], { ageAtCreation: "ADULT", change: "Face replaced" }, {},
      ["NCII", "SYNTHETIC"]);
    await prepare();
    book.edit(ref(a), "consent", false);
    await prepare();
    book.choose(ref(b), "SYNTHETIC");
    await prepare();
    book.edit(ref(b), "consent", null);
    assert.equal((await prepare()).questions.length, 2);
    book.edit(ref(a), "consent", false); // a and c share one confirmation
    book.edit(ref(b), "consent", false); // b has a separate confirmation
    await prepare();
    assert.ok(book.choose(ref(c), "SYNTHETIC"));
    assert.ok(book.choose(ref(b), "NCII"));
    if (repeat) {
      book.edit(ref(b), "consent", false);
      assert.ok(book.choose(ref(b), "SYNTHETIC"));
    }
    const ready = await prepare();
    const approvals = ready.list.map(i => book.approve(i.ref, i.draft!, i.answerVersion!)!);
    book.edit(ref(clear), "consent", null);
    const expected = clear === b ? [false, true, false] : [true, false, true];
    assert.deepEqual(approvals.map(x => x.signal.aborted), expected);
    assert.deepEqual((await prepare()).list.map(i => i.outcome === "WAITING"), expected);
  }
});

test("a cleared answer on another category is not a second answer for a late arrival", async () => {
  const a = "PHOTO/17", b = "PHOTO/18", c = "PHOTO/19";
  const { prepare, ref, book, receiveLater, item, desk } = open([a, b, c], { ...facts, change: "Face replaced" },
    {}, ["NCII", "SYNTHETIC"], 36, [c]);
  await prepare();
  book.edit(ref(a), "consent", null);
  assert.ok(book.choose(ref(b), "SYNTHETIC"));
  book.edit(ref(a), "consent", false);
  receiveLater();
  assert.deepEqual((await prepare()).questions, []);
  assert.equal(item(c).draft?.category, "NCII");
  desk.confirmPublication(desk.candidate(ref(c))!, { site: "SOCIAL", code: "MATCH", service: "PHOTO",
    postId: "19", version: 2, alias: "acct19" });
  assert.deepEqual((await prepare()).questions, []);
  assert.equal(item(c).draft?.category, "NCII");
  book.edit(ref(a), "consent", null);
  assert.deepEqual((await prepare()).questions.map(q => q.targets), [[a, c]]);
  assert.equal(item(b).draft?.category, "SYNTHETIC");
});

test("a delayed site number cannot outlive a corrected answer, withdrawal or the observed preview", async () => {
  for (const change of ["answer", "withdraw", "preview", "unchanged"]) {
    function deferred() {
      let resolve!: () => void;
      const promise = new Promise<void>(done => { resolve = done; });
      return { promise, resolve };
    }
    const ready = deferred();
    const finish = deferred();
    let calls = 0;
    const { prepare, book, ref, views, item } = open(["PROFILE/1"], facts, {
      async number() {
        calls++;
        ready.resolve();
        await finish.promise;
        return { requestId: "RQ_" + crypto.randomUUID(), expiresAt: Date.now() + 120000 };
      }
    });
    const pending = prepare();
    await ready.promise;
    const key = ref("PROFILE/1");
    if (change === "answer") book.edit(key, "consent", true);
    if (change === "withdraw") book.withdraw("SOCIAL");
    if (change === "preview") views.get("PROFILE/1")!.abort();
    finish.resolve();
    await pending;
    assert.equal(calls, 1);
    assert.equal(!!item("PROFILE/1").draft, change === "unchanged");
    book.close();
  }
});

function needInfo(target: string, requestId: string, missing: string[]): Entry {
  const [service, postId] = target.split("/");
  return { site: service === "VIDEO" ? "VIDEO" : "SOCIAL", service, postId, requestId,
    receiptId: "R1", revision: 2, code: "NEED_INFO", missing };
}

test("a sent report keeps its valid answers after the ticket deadline, only until the session expires", async t => {
  const now = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now });
  const target = "PROFILE/17";
  let sent = false, numbers = 0;
  const { book, prepare } = open([target], facts, {
    occupied: () => sent,
    async number() {
      numbers++;
      return { requestId: "RQ_" + crypto.randomUUID(), expiresAt: now + 120000 };
    },
  }, ["NCII"], 36, [], true, 180000);
  t.after(() => book.close());
  const item = (await prepare()).list[0];
  const body = item.draft!;
  const entry = needInfo(target, body.requestId, ["ageAtCreation", "consent", "kind", "capacity"]);
  assert.equal(book.supplement(target, body, entry), undefined);
  sent = true;
  t.mock.timers.setTime(now + 121000);
  assert.deepEqual(book.review().list, []);
  const before = structuredClone({ body, entry });
  assert.deepEqual(recordGlobalIo(() => {
    assert.deepEqual(book.supplement(target, body, entry), { questions: [] });
    assert.equal(book.supplement(target, body, entry, { consent: true }), undefined);
    assert.deepEqual(book.supplement(target, body, entry), { questions: [] });
  }), []);
  assert.deepEqual({ body, entry }, before);
  assert.equal(numbers, 1);
  t.mock.timers.setTime(now + 180000);
  assert.equal(book.supplement(target, body, entry), undefined);
});

test("supplement requires the exact report, site, receipt, location and fields of its selected form", async () => {
  const target = "PHOTO/17";
  const { book, prepare, issued } = open([target], facts);
  const body = (await prepare()).list[0].draft!;
  const entry = needInfo(target, body.requestId, ["position", "subject"]);
  assert.deepEqual(book.supplement(target, body, entry), { questions: [] });
  for (const change of [{ requestId: "Q2" }, { formId: "F1" }, { category: "SYNTHETIC" },
      { postId: "18" }, { extra: "not part of the report" }] as const)
    assert.equal(book.supplement(target, { ...body, ...change }, entry), undefined);
  for (const change of [{ requestId: "Q2" }, { site: "VIDEO" }, { service: "PROFILE" }, { postId: "18" },
      { receiptId: undefined }, { revision: 0 }, { revision: 3 }, { missing: [] }, { missing: ["position", "position"] },
      { missing: ["position", "ageAtCreation"] }, { missing: ["description"] }])
    assert.equal(book.supplement(target, body, { ...entry, ...change }), undefined);
  assert.equal(book.supplement("PROFILE/17", body, entry), undefined);
  assert.deepEqual(issued, ["17"]);
});

test("only a lost common answer is asked locally, and a late revision 2 does not reopen it", async () => {
  const target = "VIDEO/51", peer = "VIDEO/52";
  let sent = false;
  const { book, prepare, ref, views, item, issued } = open([peer, target], facts, {
    occupied: name => sent && name === target,
  });
  await prepare();
  // Only the neighbour has its own description. D11 shares it with 51 at preparation.
  book.edit(ref(peer), "description", "Shared description", false);
  book.edit(ref(target), "timeRange", "00:12");
  book.edit(ref(target), "medium", "IMAGE");
  await prepare();
  const body = item(target).draft!;
  const entry = needInfo(target, body.requestId, ["medium", "description", "timeRange"]);
  sent = true;
  assert.deepEqual(book.supplement(target, body, entry), { questions: [] });
  views.get(peer)!.abort();
  const pending = { questions: ["description"] };
  assert.deepEqual(book.supplement(target, body, entry), pending);
  assert.equal(book.supplement(target, body, { ...entry, missing: ["timeRange"] }), undefined);
  assert.equal(book.supplement(target, body, entry, { timeRange: "00:35" }), undefined);
  assert.equal(book.supplement(target, body, entry, { change: "Out of scope" }), undefined);
  assert.deepEqual(book.supplement(target, body, entry, { description: false }), pending);
  assert.deepEqual(book.supplement(target, body, entry, { description: " " }), pending);
  assert.deepEqual(book.supplement(target, body, entry, { description: "Confirmed locally" }), { questions: [] });
  assert.deepEqual(book.supplement(target, body, entry), pending);
  book.edit(ref(peer), "description", "Conflicting edit", false);
  assert.equal(book.supplement(target, body, entry), undefined);
  book.edit(ref(peer), "description", "Shared description", false);
  assert.deepEqual(book.supplement(target, body, entry), pending);
  const { site, requestId, receiptId } = entry;
  const resumed: Entry = { site, requestId, receiptId, revision: 3, code: "PENDING" };
  const resolved: Entry = { ...resumed, revision: 4, code: "RESOLVED" };
  let entries = [entry];
  for (const next of [resumed, resolved, entry]) {
    entries = mergeEntry(entries, next)!;
    assert.equal(entries.length, 1);
    assert.equal(book.supplement(target, body, entries[0]), undefined);
  }
  assert.deepEqual(entries, [resolved]);
  assert.deepEqual(issued, ["51"]);
  assert.equal(item(peer).draft, undefined);
});

test("a supplement cannot revive a discarded ready record, changed evidence, post or authority", async () => {
  const target = "PROFILE/17";
  for (const change of ["answer", "reason", "evidence", "post", "preview", "withdraw", "session", "discard", "close"]) {
    const { book, prepare, ref, views, desk, sessions, issued } = open([target],
      { ...facts, change: "Face replaced" }, {}, ["NCII", "SYNTHETIC"]);
    const body = (await prepare()).list[0].draft!;
    const entry = needInfo(target, body.requestId, ["consent"]);
    assert.deepEqual(book.supplement(target, body, entry), { questions: [] });
    const id = ref(target);
    if (change === "answer") {
      book.edit(id, "consent", null);
      book.edit(id, "consent", false);
    }
    if (change === "reason") assert.ok(book.choose(id, "SYNTHETIC"));
    if (change === "evidence") assert.ok(desk.reviseStatement({ id: "E", revision: 2, targets: [target], ...facts }));
    if (change === "post") desk.confirmPublication(desk.candidate(id)!, { site: "SOCIAL", code: "MATCH",
      service: "PROFILE", postId: "17", version: 2, alias: "acct17" });
    if (change === "preview") views.get(target)!.abort();
    if (change === "withdraw") { book.withdraw("SOCIAL"); book.allow("SOCIAL"); }
    if (change === "session") sessions.clear();
    if (change === "discard") book.discardNumber(id, body.requestId);
    if (change === "close") book.close();
    assert.equal(book.supplement(target, body, entry, { consent: false }), undefined, change);
    assert.equal(book.supplement(target, body, entry), undefined, change);
    assert.deepEqual(issued, ["17"]);
  }
  const fresh = open([target], facts);
  const body = { postId: "17", formId: "F1", category: "NCII", requestId: "Q1" } as const;
  assert.equal(fresh.book.supplement(target, body, needInfo(target, "Q1", ["consent"])), undefined);
  assert.deepEqual(fresh.issued, []);
});

test("the ticket expiry redraw does not cancel a delivery already reserved, withdrawal still does", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  let sent = false;
  const { book, prepare, item, ref } = open(["PROFILE/1"], facts, {
    occupied: () => sent,
    async number() { return { requestId: "RQ_" + crypto.randomUUID(), expiresAt: 2000 }; },
    changed: () => { book.review(); },
  });
  await prepare();
  t.mock.timers.tick(950);
  const ready = item("PROFILE/1");
  const approved = book.approve(ref("PROFILE/1"), ready.draft!, ready.answerVersion!);
  assert.ok(approved);
  sent = true;
  t.mock.timers.tick(100);
  assert.equal(approved.signal.aborted, false);
  assert.equal(book.review().list.length, 0);
  book.withdraw("SOCIAL");
  assert.equal(approved.signal.aborted, true);
});
