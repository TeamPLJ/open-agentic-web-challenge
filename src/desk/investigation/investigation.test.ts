import { draftBook } from "../drafting/book.ts";
import { bindIntake } from "./intake.ts";
import { Library } from "../../platform/fixtures/catalog.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { readFileSync } from "node:fs";
import { selectVideoTool } from "../../platform/video-agent/index.ts";
import { lookup as videoLookup } from "../../platform/video-mcp/index.ts";
import { lookup as socialLookup } from "../../platform/social-mcp/index.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEligibility } from "../eligibility/check-eligibility.ts";
import { checkBudget } from "../../runtime/engine/check-budget.ts";
import { planNextAction } from "../planner/plan-next-action.ts";
import { nextAction } from "../../runtime/engine/next-action.ts";
import type { TestContext } from "node:test";
import { startInvestigation, type PublicPlan } from "./investigation.ts";
import { Device, type DeviceModule, type Kind, type Receipt, type LocalScope, type Comparison } from "./device.ts";
import { recordGlobalIo } from "../testing/io-guard.ts";

const input = {
  caseId: "C6", person: "P1", type: "NCII", types: ["NCII", "SYNTHETIC"],
  intimate: true, subject: "SELF_ADULT", region: "US", clue: "https://video.example/VIDEO/51",
  statement: { id: "S", revision: 1, targets: ["VIDEO/51"], denied: true, private: true,
    change: "altered background", types: ["IMPERSONATION"] },
};
const zero = { depth: 0, agent: 0, remote: 0, parallel: 0, seconds: 0 };
const policy = { restored: false, chain: [], projected: zero, limits: zero };

test("D02 → investigation retains all declared reasons and the location alongside the unchanged statement", async () => {
  const statement = checkEligibility(input);
  assert.deepEqual(statement, { caseId: "C6", person: "P1", claim: input.statement });
  const intake = bindIntake(input);
  assert.ok("eligible" in intake);
  assert.deepEqual(intake.eligible.types, input.types);
  assert.equal(intake.eligible.clue, input.clue);
  assert.deepEqual(intake.statement, statement);
});

test("a confirmed, typed handle targets an account only, separate from a same-number link or an exclusion", () => {
  const entry = { site: "VIDEO", alias: "@51", confirmed: true };
  const directAccounts = [entry, { ...entry, site: "OTHER" }, { ...entry, alias: "@@51" },
    { ...entry, alias: "other", confirmed: false }, { ...entry, alias: " two " }];
  const record = bindIntake({ ...input, directAccounts, statement: { ...input.statement,
    accounts: [{ site: "VIDEO", alias: "mine", own: true, allowed: false, takenOver: false }] } });
  assert.ok("eligible" in record);
  assert.deepEqual(record.clues, [
    { site: "VIDEO", clue: "URL", service: "VIDEO", postId: "51" },
    { site: "VIDEO", clue: "ACCOUNT", alias: "51" },
  ]);
  assert.deepEqual(bindIntake({ ...input, subject: "OTHER", directAccounts }), { state: "GUIDANCE", calls: 0 });
  assert.deepEqual(bindIntake({ ...input, purpose: "FACE_DISCOVERY", type: null, types: [], intimate: null,
    clue: undefined, directAccounts }), { state: "INVALID", calls: 0 });
});

test("R06 permits an internal PAST step even with zero remote calls left", () => {
  const budget = checkBudget({ ...policy, remoteStep: false });
  assert.ok("allowed" in budget);
  assert.deepEqual(planNextAction({
    site: "VIDEO", sites: ["VIDEO"], available: ["VIDEO"], active: true, purposes: ["FACE_PAST"],
    clue: "PAST", ready: true, remaining: budget.remaining, localBudget: policy,
    caseId: "C6", candidateRef: "A", candidates: [{ candidate: "A", key: ["C6","VIDEO","VIDEO","51"], version: 1 }],
  }), { site: "VIDEO", action: "match_past", remaining: 0 });
});

test("#110 R05 accepts ACCOUNT and URL delegation only", () => {
  for (const clue of ["ACCOUNT", "URL", "PAST", "PHONE"]) {
    const modelAnswer = { delegate: "Frame", clue };
    const result = nextAction({ agent: "Planner", start: "Intake", ready: true, instructions: "investigate",
      message: "", browser: true, budgetAllowed: true, allowed: ["Frame"], modelAnswer });
    assert.deepEqual(result, ["ACCOUNT", "URL"].includes(clue) ? modelAnswer : { state: "INVALID", calls: 0 });
  }
});

test("an absent core defers only local matches, not the selected address", async () => {
  const desk = startInvestigation(input, () => context);
  assert.ok("authorize" in desk);
  const refs = desk.authorize("VIDEO", { lookup: true, scope: "TARGETS" });
  assert.equal(refs.length, 1);
  desk.request("COPY", { consented: true, source: "COPY", material: "source" });
  const plan = desk.plan({ type: "NCII", site: "VIDEO", clue: "URL" }, remote);
  assert.ok("purpose" in plan && plan.purpose === "PUBLIC");
  assert.equal(plan.postId, "51");
  assert.equal(desk.receive(plan, post)?.version, 1);
  assert.equal(desk.progress(policy).skipped[0]?.reason, "NOT_READY");
});

const context = { caseId: "C6", person: "P1", tab: "tab", space: 1, account: "A", session: "S",
  site: "VIDEO", origin: "https://video.example", expires: Date.now() + 60_000 };
const remote = { ...policy, projected: { ...zero, remote: 1 }, limits: { ...zero, remote: 6 } };
const post = { site: "VIDEO", service: "VIDEO", postId: "51", version: 1, code: "MATCH", public: true };


const byUrl = { type: "NCII", site: "VIDEO", clue: "URL" };
const consent = { lookup: true, scope: "TARGETS" } as const;
const copy = { consented: true, source: "COPY", material: "original" } as const;
const face = { consented: true, source: "SELF", material: "selfies", direct: true } as const;
const invalid = { state: "INVALID", calls: 0 };

function open(overrides = {}, read = () => context) {
  const desk = startInvestigation({ ...input, ...overrides }, read);
  assert.ok("plan" in desk);
  return desk;
}

function candidate(desk: ReturnType<typeof open>, version = 1) {
  const plan = desk.plan(byUrl, remote);
  assert.ok("purpose" in plan);
  const row = desk.receive(plan, { ...post, version });
  assert.ok(row);
  return row;
}

// P05 wraps even one matching video in a list. Private notifications have no public envelope.
function publication(desk: ReturnType<typeof open>, plan: PublicPlan, version: number, visible = true) {
  if (!visible || plan.purpose === "PUBLIC") return desk.receive(plan, { ...post, version, public: visible, alias: "ok" });
  return desk.receiveLookup(plan, { site: "VIDEO", code: "MATCH", posts: [
    { service: "VIDEO", postId: "51", version, alias: "ok" },
  ] })[0];
}

function receipt(scope: LocalScope): Receipt {
  const isCopy = scope.kind === "COPY";
  const module = isCopy ? "HASH" as const : "FACE" as const;
  return {
    scope, revision: 1, expiresAt: context.expires, evaluation: { ready: true, modelVersion: "m1", module },
    reference: { allowed: true, consented: true, released: true, module, ready: true, modelVersion: "m1", installed: "m1",
      ...(isCopy ? { source: "COPY", ref: "H1", purpose: "HASH" } :
        { source: "SELF", ref: "T1", purpose: "FACE_PAST", faces: 1, case_id: "0123456789abcdef",
          from_records: 2, expires_in: 60 }) },
  };
}

function fake(t: TestContext, kinds: Kind[], compare?: DeviceModule["compare"]) {
  const calls: Kind[] = [], destroyed: Kind[] = [];
  const module: DeviceModule = {
    current: receipt,
    compare: async (row, active, signal) => {
      calls.push(active.scope.kind);
      if (compare) return compare(row, active, signal);
      return active.scope.kind === "COPY" ? { verdict: "MATCH", basis: "sscd", performed: ["pdq", "sscd"] }
        : { verdict: "NO_FACE", performed: ["face"] };
    },
    destroy: scope => { destroyed.push(scope.kind); },
  };
  t.mock.method(Device.prototype, "installed", (kind: Kind) => kinds.includes(kind) ? module : undefined);
  return { calls, destroyed, module };
}

test("bad D02 shape, ineligible case and photos alone never make up a lookup", () => {
  const none = () => { throw Error("no session read expected"); };
  assert.deepEqual(recordGlobalIo(() => {
    assert.deepEqual(startInvestigation({ ...input, types: "NCII" }, none), invalid);
    assert.deepEqual(startInvestigation({ ...input, statement: {} }, none), invalid);
    assert.deepEqual(startInvestigation({ ...input, region: "OTHER" }, none), { state: "GUIDANCE", calls: 0 });
  }), []);
  const desk = open({ clue: undefined });
  assert.deepEqual(desk.authorize("VIDEO", consent), []);
  assert.deepEqual(desk.plan(byUrl, remote), invalid);
  assert.deepEqual(desk.authorize("VIDEO", { lookup: true, scope: "LIST" }), []);
  assert.deepEqual(desk.plan(byUrl, remote), invalid);
});

test("D03 releases only a confirmed, valid account; D04 preserves the exact post string", () => {
  for (const [ocr, edited, confirmed] of [["demo", "@ok", false], ["", "ok", true], ["demo", "x".repeat(31), true],
    ["demo", "@@foo", true], ["demo", "@_" + "a".repeat(29), true]] as const) {
    const desk = open({ captures: [{ ocr, edited, confirmed, site: "VIDEO" }] });
    const refs = desk.authorize("VIDEO", consent);
    const plan = desk.plan({ ...byUrl, clue: "ACCOUNT", clueRef: refs.find(c => c.clue === "ACCOUNT")?.clueRef }, remote);
    assert.deepEqual(plan, edited.startsWith("@_") ? { site: "VIDEO", purpose: "ACCOUNT", remaining: 6,
      alias: edited.slice(1) } : invalid);
  }
  for (const id of ["017", "1".repeat(19), "0", "9".repeat(18)]) {
    const desk = open({ clue: "https://video.example/VIDEO/" + id + "?private#secret" });
    desk.authorize("VIDEO", consent);
    const plan = desk.plan(byUrl, remote);
    assert.deepEqual(plan, id === "0" || id.length === 18
      ? { site: "VIDEO", purpose: "PUBLIC", remaining: 6, postId: id, service: "VIDEO" } : invalid);
  }
});

test("D06/R05 honor one of two addresses, the full original reasons and the current consent generation", () => {
  const desk = open({ addresses: ["https://video.example/VIDEO/52"] });
  assert.deepEqual(desk.plan(byUrl, remote), invalid);
  const refs = desk.authorize("VIDEO", consent);
  assert.equal(refs.length, 2);
  const pick = { ...byUrl, type: "SYNTHETIC", clueRef: refs[1].clueRef };
  for (const bad of [byUrl, { ...pick, type: "IMPERSONATION" }, { ...pick, clueRef: "unknown" },
    { ...pick, clue: "ACCOUNT" }, { ...pick, postId: "51" }, { ...pick, clue: "PAST" }]) {
    assert.deepEqual(desk.plan(bad, remote), invalid);
  }
  const plan = desk.plan(pick, remote);
  assert.ok("purpose" in plan);
  assert.deepEqual(plan, { site: "VIDEO", purpose: "PUBLIC", remaining: 6, postId: "52", service: "VIDEO" });
  assert.deepEqual(desk.plannerView(policy).types, input.types);
  assert.deepEqual(desk.plannerView(policy).publicRefs, []);
  assert.equal(desk.receive({ ...plan }, post), undefined);
  assert.ok(desk.receive(plan, { ...post, postId: "52" }));
  assert.equal(desk.receive(plan, { ...post, postId: "52" }), undefined);
  const elsewhere = open({ addresses: ["https://video.example/VIDEO/52"] });
  elsewhere.authorize("VIDEO", consent);
  assert.deepEqual(elsewhere.plan(pick, remote), invalid);
  desk.authorize("VIDEO", { ...consent, scope: "LIST", explore: true });
  assert.deepEqual(desk.plan(pick, remote), invalid);
  assert.deepEqual(desk.plannerView(policy).publicRefs, []);
});

test("D09 reads top-level original types, exact targets and exceptions; missing statement or source holds", () => {
  for (const statement of [input.statement, undefined, { ...input.statement, targets: ["PHOTO/51"] },
    { ...input.statement, exceptions: ["VIDEO/51"] }]) {
    const session = { ...context };
    const types = ["NCII"];
    const desk = open({ types, statement }, () => session);
    types.push("SYNTHETIC");
    desk.authorize("VIDEO", consent);
    const { candidate: ref } = candidate(desk);
    const decision = desk.evidence(ref);
    if (statement === input.statement) {
      assert.ok("qualified" in decision);
      assert.deepEqual(decision.reasons, ["NCII"]);
    } else assert.deepEqual(decision, { state: "HOLD" });
    session.person = "different";
    assert.deepEqual(desk.evidence(ref), { state: "HOLD" });
    assert.deepEqual(desk.plan(byUrl, remote), invalid);
  }
});

test("D08 separates the two Weave services; no unissued, foreign or ambiguous candidates", async t => {
  const { calls } = fake(t, ["COPY"]);
  const desk = open({ addresses: ["https://social.example/PROFILE/17", "https://social.example/PHOTO/17"] },
    () => ({ ...context, site: "SOCIAL", origin: "https://social.example" }));
  const refs = desk.authorize("SOCIAL", consent);
  const found = ["PROFILE", "PHOTO"].map((service, i) => {
    const plan = desk.plan({ ...byUrl, site: "SOCIAL", clueRef: refs[i].clueRef }, remote);
    assert.ok("purpose" in plan);
    const row = desk.receive(plan, { ...post, site: "SOCIAL", service, postId: "17" });
    assert.ok(row);
    return row;
  });
  assert.notEqual(found[0].candidate, found[1].candidate);
  desk.request("COPY", copy);
  for (const request of [{ candidateRef: "absent" }, { candidateRef: found[0].candidate, ref: "private" }]) {
    await desk.match({ ...request, kind: "COPY" }, policy);
  }
  assert.equal(calls.length, 0);
  const other = open();
  other.authorize("VIDEO", consent);
  other.request("COPY", copy);
  await other.match({ candidateRef: found[1].candidate, kind: "COPY" }, policy);
  assert.equal(calls.length, 0);
  assert.deepEqual(planNextAction({ site: "SOCIAL", active: true, sites: ["SOCIAL"], available: ["SOCIAL"],
    clue: "PAST", purposes: ["FACE_PAST"], ready: true, remaining: 0, localBudget: policy, caseId: "C6",
    candidates: [found[0], { ...found[1], candidate: found[0].candidate }], candidateRef: found[0].candidate }),
  { state: "REPLAN" });
});

for (const available of [[], ["COPY"], ["FACE_PAST"], ["COPY", "FACE_PAST"]] as Kind[][]) {
  test("independent installed modules: " + available.join(", "), async t => {
    const { calls } = fake(t, available);
    const desk = open();
    desk.authorize("VIDEO", consent);
    const { candidate: candidateRef } = candidate(desk);
    desk.request("COPY", copy);
    desk.request("FACE_PAST", face);
    for (const kind of ["COPY", "FACE_PAST"]) {
      await Promise.all([desk.match({ kind, candidateRef }, policy), desk.match({ kind, candidateRef }, remote)]);
      await desk.match({ kind, candidateRef }, policy);
    }
    assert.deepEqual(calls, available);
    const report = desk.progress(policy);
    assert.equal(report.performed.length, available.length);
    assert.equal(report.skipped.length, 2 - available.length);
    assert.doesNotMatch(JSON.stringify(desk.plannerView(policy)), /H1|T1|m1|original|selfies|session|MATCH|NO_FACE|person|claim/);
    assert.equal(remote.projected.remote, 1);
    desk.close();
  });
}

test("no implicit consent, SELF as a COPY, or protection permission for FACE_PAST", async t => {
  const { calls } = fake(t, ["COPY", "FACE_PAST"]);
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  desk.request("COPY", { ...copy, source: "SELF" });
  desk.request("FACE_PAST", { ...face, direct: false });
  for (const kind of ["COPY", "FACE_PAST"]) await desk.match({ kind, candidateRef }, policy);
  assert.deepEqual(calls, []);
  desk.request("COPY", copy);
  await desk.match({ kind: "COPY", candidateRef }, policy);
  assert.deepEqual(calls, ["COPY"]);
  assert.equal(desk.progress(policy).skipped[0]?.reason, "NO_CONSENT");
  desk.close();
});

test("K01 six public examples at the desk boundary, plus release, material and module readiness", async t => {
  const { calls, module } = fake(t, ["COPY"]);
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  for (const [index, patch] of [{}, { source: "SELF" }, { consented: false }, { modelVersion: "other" },
    { modelVersion: null }, { module: "FACE" }, { released: false }, { allowed: false }, { ready: false },
    { installed: "wrong" }].entries()) {
    module.current = scope => {
      const active = receipt(scope);
      Object.assign(active.reference, patch);
      return active;
    };
    desk.request("COPY", copy);
    assert.equal(await desk.match({ kind: "COPY", candidateRef }, policy), index === 0 ? "MATCH" : undefined);
  }
  assert.deepEqual(calls, ["COPY"]);
  desk.close();
});

test("K02 14 public examples at the desk boundary, distinct records and K05 mismatch", async t => {
  const { calls, module } = fake(t, ["FACE_PAST"]);
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  const good = { accepted: true, record_id: "a", original_destroyed: true };
  const complete = { models: { ready: true }, created: { case_id: "0123456789abcdef", ttl_sec: 3600 },
    intake: [good, { ...good, record_id: "b" }], template: { from_records: 2 }, status: { expires_in: 1500 } };
  const examples = [{}, { faces: 2 }, { source: "COPY" }, { modelVersion: "other" }, { modelVersion: null },
    { faces: true }, { from_records: 1 }, { expires_in: 0 }, { case_id: "C6" },
    ...[{}, { intake: [good] }, { template: { from_records: 3 } }, { status: { expires_in: 0 } },
      { intake: [good, { ...good, record_id: "b", original_destroyed: false }] }, { intake: [good, good] }].map(patch => ({
      from_records: undefined, expires_in: undefined, case_id: undefined, toolResults: { ...complete, ...patch },
    }))];
  for (const [i, patch] of examples.entries()) {
    module.current = scope => {
      const active = receipt(scope);
      Object.assign(active.reference, patch);
      return active;
    };
    desk.request("FACE_PAST", face);
    assert.equal(await desk.match({ kind: "FACE_PAST", candidateRef }, policy),
      [0, 9].includes(i) ? "NO_FACE" : undefined, String(i + 1));
  }
  for (const mismatch of [{ module: "HASH" }, { ready: false }, { modelVersion: "other" }]) {
    module.current = scope => {
      const active = receipt(scope);
      Object.assign(active.evaluation, mismatch);
      return active;
    };
    desk.request("FACE_PAST", face);
    assert.equal(await desk.match({ kind: "FACE_PAST", candidateRef }, policy), undefined);
  }
  assert.deepEqual(calls, ["FACE_PAST", "FACE_PAST"]);
  desk.close();
});

for (const change of ["version", "private", "withdraw", "replace", "session", "model", "expired", "end"]) {
  test("in-flight copy result is discarded on " + change, async t => {
    let settle!: (result: Comparison) => void;
    let disposed = 0;
    const { calls, module } = fake(t, ["COPY"], () => new Promise(resolve => { settle = resolve; }));
    const live = { ...context };
    const desk = open({}, () => live);
    desk.authorize("VIDEO", consent);
    const { candidate: ref } = candidate(desk);
    desk.request("COPY", copy);
    desk.onDiscard(ref, 1, () => disposed++);
    const running = desk.match({ kind: "COPY", candidateRef: ref }, policy);
    assert.equal(desk.progress(policy).state, "WAIT");
    switch (change) {
      case "version": candidate(desk, 2); break;
      case "private": desk.unavailable(ref, 1); break;
      case "withdraw": desk.revoke("COPY"); break;
      case "replace": desk.request("COPY", { ...copy, material: "replacement" }); break;
      case "session": live.session = "new"; break;
      case "model": module.current = scope => {
        const active = receipt(scope);
        active.reference.installed = active.reference.modelVersion = active.evaluation.modelVersion = "new";
        return active;
      }; break;
      case "expired": live.expires = Date.now(); break;
      case "end": desk.close(); break;
    }
    settle({ verdict: "MATCH", basis: "pdq", performed: ["pdq"] });
    assert.equal(await running, undefined);
    assert.equal(desk.progress(policy).performed.length, 0);
    assert.equal(disposed, 1);
    assert.deepEqual(calls, ["COPY"]);
    desk.close();
  });
}

test("partial copy comparison stays held without repeating, even if a face was not detected", async t => {
  const { calls } = fake(t, ["COPY"], async () => ({ verdict: "NO_MATCH", performed: ["pdq"] }));
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  desk.request("COPY", copy);
  await desk.match({ kind: "COPY", candidateRef }, policy);
  await desk.match({ kind: "COPY", candidateRef }, policy);
  assert.equal(desk.progress(policy).state, "HOLD");
  assert.deepEqual(calls, ["COPY"]);
  desk.close();
});

test("20/100 checks and three matches never conceal 80 pending checks, even across a budget pause", async t => {
  let matches = 0;
  const { calls } = fake(t, ["COPY"], async () => ++matches <= 3 ?
    { verdict: "MATCH", performed: ["pdq"], basis: "pdq" } : { verdict: "NO_MATCH", performed: ["pdq","sscd"] });
  const addresses = Array.from({ length: 100 }, (_, i) => "https://video.example/VIDEO/" + i);
  const desk = open({ addresses, clue: undefined });
  const refs = desk.authorize("VIDEO", consent);
  desk.request("COPY", copy);
  for (const [i, { clueRef }] of refs.entries()) {
    const plan = desk.plan({ ...byUrl, clueRef }, remote);
    assert.ok("purpose" in plan);
    const row = desk.receive(plan, { ...post, postId: String(i) });
    assert.ok(row);
    if (i < 20) await desk.match({ kind: "COPY", candidateRef: row.candidate }, policy);
  }
  const report = desk.progress(policy);
  assert.equal(report.state, "REPLAN");
  assert.equal(report.performed.length, 20);
  assert.equal(report.performed.filter(item => item.result === "MATCH").length, 3);
  assert.equal(report.skipped.length, 80);
  const spent = { ...policy, projected: { ...zero, seconds: 2 }, extendable: ["seconds" as const] };
  assert.equal(desk.progress(spent).state, "CONTINUE");
  const next = report.skipped[0];
  const proposed = { kind: next.kind, candidateRef: next.candidateRef };
  await desk.match(proposed, spent);
  assert.equal(calls.length, 20);
  assert.equal(desk.progress({ ...spent, extendable: [] }).state, "HOLD");
  await desk.match(proposed, { ...spent, limits: { ...zero, seconds: 3 } });
  assert.equal(desk.progress(policy).skipped.length, 79);
  assert.equal(calls.length, 21);
  desk.revoke("COPY");
  await desk.match(proposed, policy);
  assert.equal(calls.length, 21);
  assert.equal(desk.progress(policy).state, "HOLD");
  desk.close();
});

test("a proposed finish returns to planning; view and no response never resume; stop destroys references", async t => {
  const { calls, destroyed } = fake(t, ["COPY"]);
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: ref } = candidate(desk);
  desk.request("COPY", copy);
  const capped = { ...policy, projected: { ...zero, agent: 2 }, extendable: ["agent" as const] };
  assert.equal(desk.finish(policy).state, "REPLAN");
  assert.equal(desk.finish(capped).state, "CONTINUE");
  assert.equal(desk.finish(capped, "VIEW").state, "HOLD");
  assert.equal(desk.finish(capped, "CONTINUE").state, "CONTINUE");
  assert.equal(desk.finish({ ...capped, limits: { ...zero, agent: 2 } }, "CONTINUE").state, "REPLAN");
  const report = desk.finish(capped, "STOP");
  assert.equal(report.skipped.length, 1);
  assert.equal(report.state, "STOPPED");
  assert.equal(await desk.match({ candidateRef: ref, kind: "COPY" }, policy), undefined);
  assert.equal(calls.length, 0);
  assert.deepEqual(destroyed, ["COPY"]);
  assert.deepEqual(desk.plannerView(policy), { types: [], clues: [], publicRefs: [], checks: [] });
});

test("an older response cannot resurrect a removed public post or a revoked generation", () => {
  const desk = open();
  desk.authorize("VIDEO", consent);
  const stale = desk.plan(byUrl, remote);
  assert.ok("purpose" in stale);
  const { candidate: ref } = candidate(desk);
  desk.unavailable(ref, 1);
  assert.equal(desk.receive(stale, post), undefined);
  const next = desk.plan(byUrl, remote);
  assert.ok("purpose" in next);
  desk.withdraw("VIDEO");
  desk.authorize("VIDEO", consent);
  assert.equal(desk.receive(next, post), undefined);
  assert.equal(desk.progress(policy).investigated, 0);
});

test("withdrawing during a face check aborts just that work and keeps an independent copy result", async t => {
  let signal!: AbortSignal;
  let settle!: (value: Comparison) => void;
  const { destroyed } = fake(t, ["COPY", "FACE_PAST"], async (_, active, abort) => {
    if (active.scope.kind === "COPY") return { verdict: "MATCH", basis: "pdq", performed: ["pdq"] };
    signal = abort;
    return new Promise(done => { settle = done; });
  });
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  desk.request("COPY", copy);
  desk.request("FACE_PAST", face);
  await desk.match({ candidateRef, kind: "COPY" }, policy);
  const running = desk.match({ candidateRef, kind: "FACE_PAST" }, policy);
  desk.revoke("FACE_PAST");
  assert.equal(signal.aborted, true);
  settle({ verdict: "MATCH", basis: "face", performed: ["face"] });
  assert.equal(await running, undefined);
  assert.deepEqual(destroyed, ["FACE_PAST"]);
  assert.deepEqual(desk.progress(policy).performed.map(item => item.kind), ["COPY"]);
  desk.close();
});

test("a newly started lookup still cannot revive a known private or older version", () => {
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: ref } = candidate(desk, 3);
  desk.unavailable(ref, 4);
  for (const version of [1, 3, 4]) {
    const plan = desk.plan(byUrl, remote);
    assert.ok("purpose" in plan);
    assert.equal(desk.receive(plan, { ...post, version }), undefined);
  }
  assert.equal(desk.progress(policy).investigated, 0);
  assert.equal(candidate(desk, 5).version, 5);
  desk.close();
});

test("finish accounts for every authorized clue, before and after the first result", () => {
  const desk = open({ addresses: ["https://video.example/VIDEO/52"] });
  const refs = desk.authorize("VIDEO", consent);
  assert.equal(desk.finish(remote).state, "REPLAN");
  const get = (n: number) => {
    const plan = desk.plan({ ...byUrl, clueRef: refs[n].clueRef }, remote);
    assert.ok("purpose" in plan);
    const row = desk.receive(plan, { ...post, postId: String(51 + n) });
    assert.ok(row);
    return row;
  };
  const first = get(0);
  assert.equal(desk.finish(remote).state, "REPLAN");
  assert.equal(desk.finish({ ...remote, limits: zero, extendable: ["remote"] }).state, "CONTINUE");
  get(1);
  desk.unavailable(first.candidate, 2);
  const end = desk.finish(remote);
  assert.equal(end.state, "HOLD");
  assert.equal(end.unchecked[0]?.reason, "CHANGED");
  assert.equal(end.investigated, 1);
});

test("concurrent replies cannot hide a newer removal; equal versions still refresh D09 facts", () => {
  for (const visible of [false, true]) {
    const desk = open();
    desk.authorize("VIDEO", consent);
    const { candidate: ref } = candidate(desk);
    const next = () => {
      const plan = desk.plan(byUrl, remote);
      assert.ok("purpose" in plan);
      return plan;
    };
    let invalidations = 0;
    desk.onDiscard(ref, 1, () => invalidations++);
    desk.receive(next(), { ...post, conflict: true });
    assert.deepEqual(desk.evidence(ref), { state: "HOLD" });
    assert.equal(invalidations, 1);
    const a = next(), b = next();
    desk.receive(a, { ...post, version: 2 });
    desk.onDiscard(ref, 2, () => invalidations++);
    desk.receive(b, { ...post, version: 3, public: visible });
    assert.equal(invalidations, 2);
    const result = desk.evidence(ref);
    if (visible) {
      assert.ok("qualified" in result);
      assert.equal(result.basisVersion, 3);
    } else assert.deepEqual(result, { state: "HOLD" });
    desk.close();
  }
});

test("only the selected address reaches P03 and a failed clue has its own final reason", async () => {
  const desk = open({ addresses: ["https://video.example/VIDEO/52"] });
  const [first, second] = desk.authorize("VIDEO", consent);
  const plan = desk.plan({ ...byUrl, clueRef: second.clueRef }, remote);
  assert.ok("purpose" in plan);
  const agent = JSON.parse(readFileSync(new URL("../../platform/video-agent/video.network.json", import.meta.url), "utf8")).tools[0];
  const calls: unknown[] = [];
  const selected = await selectVideoTool(plan, {
    agent, mcpUrl: "http://127.0.0.1:4312/mcp", available: ["get_post_public"], current: () => true,
    propose: async request => {
      calls.push(request.target);
      return { action: "get_post_public", args: request.target };
    },
  });
  assert.deepEqual(calls, [{ service: "VIDEO", postId: "52" }]);
  assert.deepEqual(selected, { action: "get_post_public", args: calls[0] });
  desk.receive(plan, { ...post, postId: "52" });
  const remaining = desk.plan({ ...byUrl, clueRef: first.clueRef }, remote);
  assert.ok("purpose" in remaining);
  desk.failed(remaining, "ERROR");
  const report = desk.finish(remote);
  assert.equal(report.investigated, 1);
  assert.deepEqual(report.unchecked, [{ site: "VIDEO", reason: "UNKNOWN" }]);
  assert.equal(report.state, "HOLD");
});

test("no ready material means no core access; a model switch invalidates an already checked reference", async t => {
  const { calls, module } = fake(t, ["COPY"]);
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  desk.request("COPY", { source: "COPY", consented: true });
  assert.equal(desk.progress(policy).skipped[0]?.reason, "MATERIAL");
  assert.equal(calls.length, 0);
  desk.request("COPY", copy);
  await desk.match({ kind: "COPY", candidateRef }, policy);
  let approvals = 1;
  desk.onDiscard(candidateRef, 1, () => approvals--);
  module.current = scope => {
    const changed = receipt(scope);
    changed.evaluation.modelVersion = "m2";
    return changed;
  };
  assert.equal(desk.progress(policy).performed.length, 0);
  assert.equal(approvals, 0);
  assert.equal(calls.length, 1);
  desk.close();
});

test("a delayed peer reply does not erase a later conflict at the same post version", () => {
  const desk = open();
  desk.authorize("VIDEO", consent);
  const before = desk.plan(byUrl, remote);
  const after = desk.plan(byUrl, remote);
  assert.ok("purpose" in before && "purpose" in after);
  const row = desk.receive(after, { ...post, conflict: true });
  assert.ok(row);
  desk.receive(before, post);
  assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" });
  desk.close();
});

test("a terminal lookup failure does not loop or end another address", () => {
  const desk = open({ addresses: ["https://video.example/VIDEO/52"] });
  const refs = desk.authorize("VIDEO", consent);
  const pick = { ...byUrl, clueRef: refs[0].clueRef };
  const plan = desk.plan(pick, remote);
  assert.ok("purpose" in plan);
  desk.failed(plan, "LOOKUP_FAILED");
  assert.deepEqual(desk.plan(pick, remote), invalid);
  assert.equal(desk.finish(remote).state, "REPLAN");
  assert.ok("purpose" in desk.plan({ ...byUrl, clueRef: refs[1].clueRef }, remote));
  desk.close();
});

test("location-free LIST requires a separate choice and makes no candidate or address", () => {
  const desk = open({ clue: undefined });
  desk.authorize("VIDEO", { lookup: true, scope: "LIST" });
  assert.equal(desk.publicScope("VIDEO"), undefined);
  desk.authorize("VIDEO", { lookup: true, scope: "LIST", explore: true });
  assert.equal(desk.publicScope("VIDEO"), "LIST");
  assert.deepEqual(desk.plannerView(policy).publicRefs, []);
  assert.deepEqual(desk.plan(byUrl, remote), invalid);
  desk.close();
});

test("late face module readiness cannot revive a withdrawn choice", async t => {
  const installed: Kind[] = [];
  const { calls } = fake(t, installed);
  const desk = open();
  desk.authorize("VIDEO", consent);
  const { candidate: candidateRef } = candidate(desk);
  desk.request("FACE_PAST", face);
  assert.equal(desk.progress(policy).skipped[0]?.reason, "NOT_READY");
  desk.revoke("FACE_PAST");
  installed.push("FACE_PAST");
  await desk.match({ candidateRef, kind: "FACE_PAST" }, policy);
  assert.deepEqual(calls, []);
  assert.equal(desk.progress(policy).skipped[0]?.reason, "NO_CONSENT");
  desk.close();
});

test("a lost session, a withdrawn site or an unexplored list is a gap even when the other site has a result", () => {
  for (const event of ["expires", "account", "withdraw", "list"]) {
    const social = { ...context, site: "SOCIAL", origin: "https://social.example" };
    const desk = startInvestigation({ ...input, addresses: event === "list" ? [] : ["https://social.example/PHOTO/17"] },
      site => site === "SOCIAL" ? social : context);
    assert.ok("authorize" in desk);
    desk.authorize("VIDEO", consent);
    desk.authorize("SOCIAL", event === "list" ? { lookup: true, scope: "LIST", explore: true } : consent);
    candidate(desk);
    if (event === "expires") social.expires = 0;
    if (event === "account") social.account = "another";
    if (event === "withdraw") desk.withdraw("SOCIAL");
    const end = desk.finish(remote);
    assert.equal(end.state, "HOLD", event);
    assert.equal(end.investigated, 1);
    assert.equal(end.unchecked[0]?.site, "SOCIAL");
    assert.equal(end.unchecked[0]?.reason, event === "list" ? "LIST_PENDING" :
      event === "withdraw" ? "WITHDRAWN" : "SESSION_LOST");
    assert.doesNotMatch(JSON.stringify(end.unchecked), /17|PHOTO|account|session|grant/);
  }
});

test("invalid and stale results on a second clue remain unverified without a retry loop", () => {
  for (const version of [3, 0]) {
    const desk = open({ captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }] });
    const [url, account] = desk.authorize("VIDEO", consent);
    const first = desk.plan({ ...byUrl, clueRef: url.clueRef }, remote);
    assert.ok("purpose" in first);
    const row = desk.receive(first, { ...post, version: 3 });
    assert.ok(row);
    desk.unavailable(row.candidate, 4);
    const second = desk.plan({ ...byUrl, clue: "ACCOUNT", clueRef: account.clueRef }, remote);
    assert.ok("purpose" in second);
    assert.equal(publication(desk, second, version), undefined);
    const end = desk.finish(remote);
    assert.equal(end.state, "HOLD");
    assert.deepEqual(end.unchecked.map(item => item.reason), ["CHANGED", version === 3 ? "CHANGED" : "UNKNOWN"]);
  }
});

test("a separate, current REPORT grant can receive a minimal D10 target before search disposal", () => {
  const desk = open({ types: ["NCII"] });
  desk.authorize("VIDEO", consent);
  const { candidate: ref } = candidate(desk);
  const grant = issueGrant({ caseId: "C6", grant: "Report-1", account: context.account, session: context.session,
    purposes: ["REPORT"], sites: ["VIDEO"], consents: { report: true } });
  const preview = "/preview/VIDEO/51/1";
  const db = new Library("VIDEO");
  let previews = 0;
  const readPreview = () => {
    previews++;
    return db.preview({ service: "VIDEO", postId: "51", version: 1 }).previewRef;
  };
  assert.deepEqual(desk.prepare(ref, "NCII", preview, () => grant), { state: "HOLD" });
  assert.deepEqual(desk.prepare(ref, "NCII", preview, () => undefined, readPreview), { state: "HOLD" });
  assert.deepEqual(desk.prepare(ref, "NCII", preview, () => { throw Error(); }, readPreview), { state: "HOLD" });
  assert.deepEqual(desk.prepare(ref, "NCII", preview, () => ({ ...grant, account: "new" }), readPreview), { state: "HOLD" });
  assert.deepEqual(desk.prepare(ref, "SYNTHETIC", preview, () => grant, readPreview), { state: "HOLD" });
  assert.equal(previews, 0, "unapproved or inapplicable reasons never open the preview");
  let active = true;
  assert.deepEqual(desk.prepare(ref, "NCII", preview, () => ({ ...grant, active }), () => {
    active = false;
    return readPreview();
  }), { state: "HOLD" });
  assert.equal(previews, 1);
  const target = desk.prepare(ref, "NCII", preview, () => grant, readPreview);
  assert.equal(previews, 2);
  db.moderate({ identity: "OPERATOR", epoch: 1 }, { service: "VIDEO", postId: "51", version: 1 }, "PRIVATE");
  assert.deepEqual(desk.prepare(ref, "NCII", preview, () => grant, readPreview), { state: "HOLD" });
  assert.equal(desk.finish(remote).state, "CHECKED");
  assert.deepEqual(target, { purpose: "REPORT", caseId: "C6", site: "VIDEO", service: "VIDEO", postId: "51",
    version: 1, type: "NCII", qualified: true, person: "P1", facts: "S", evidenceVersion: 1 });
  assert.deepEqual(desk.evidence(ref), { state: "HOLD" });
  assert.deepEqual(startInvestigation({ ...input, resume: true }, () => context), invalid);
});

test("R06 projects the next remote call separately while the last local check is runnable", async t => {
  const { calls } = fake(t, ["COPY", "FACE_PAST"]);
  for (const extendable of [true, false]) {
    const desk = open({ addresses: ["https://video.example/VIDEO/52"] });
    const [first, second] = desk.authorize("VIDEO", consent);
    desk.request("COPY", copy);
    desk.request("FACE_PAST", face);
    const limits = { ...zero, remote: 1 };
    const used = { ...policy, projected: limits, limits, extendable: extendable ? ["remote" as const] : [] };
    const plan = desk.plan({ ...byUrl, clueRef: first.clueRef }, { ...remote, limits });
    assert.ok("purpose" in plan);
    const row = desk.receive(plan, post);
    assert.ok(row);
    const next = { ...used, projected: { ...zero, remote: 2 } };
    assert.deepEqual(desk.plan({ ...byUrl, clueRef: second.clueRef }, next),
      { state: "OVER_BUDGET", limit: "remote", calls: 0 });
    assert.equal(desk.finish(used).state, "REPLAN");
    for (const kind of ["COPY", "FACE_PAST"]) await desk.match({ candidateRef: row.candidate, kind }, used);
    const report = desk.finish(used);
    assert.equal(report.state, extendable ? "CONTINUE" : "HOLD");
    assert.equal(report.performed.length, 2);
    assert.equal(report.unchecked[0].reason, extendable ? "BUDGET" : "LIMIT");
    assert.equal(used.projected.remote, 1);
    desk.close();
  }
  assert.deepEqual(calls, ["COPY", "FACE_PAST", "COPY", "FACE_PAST"]);
});

test("a terminal failure after a change replaces the old gap and prevents another retry", () => {
  for (const code of ["LOOKUP_FAILED", "UNKNOWN"]) {
    const desk = open();
    desk.authorize("VIDEO", consent);
    desk.unavailable(candidate(desk).candidate, 1);
    const next = desk.plan(byUrl, remote);
    assert.ok("purpose" in next);
    if (code === "UNKNOWN") desk.receive(next, { ...post, version: 0 });
    else desk.failed(next, code);
    assert.deepEqual(desk.plan(byUrl, remote), invalid);
    assert.deepEqual(desk.finish(remote).unchecked, [{ site: "VIDEO", reason: code }]);
  }
});

test("site reauthorization retains case copy consent and requires a fresh D05 face grant", async t => {
  const { calls, destroyed } = fake(t, ["COPY", "FACE_PAST"]);
  const desk = startInvestigation({ ...input, addresses: ["https://social.example/PHOTO/17"] },
    site => site === "SOCIAL" ? { ...context, site, origin: "https://social.example" } : context);
  assert.ok("plan" in desk);
  desk.authorize("VIDEO", consent);
  desk.request("COPY", copy);
  desk.request("FACE_PAST", face);
  const old = candidate(desk).candidate;
  await desk.match({ candidateRef: old, kind: "COPY" }, policy);
  desk.authorize("VIDEO", { lookup: true, scope: "LIST", explore: true });
  assert.deepEqual(destroyed, []);
  assert.deepEqual(desk.progress(policy).performed, []);
  assert.equal(await desk.match({ candidateRef: old, kind: "COPY" }, policy), undefined);
  const fresh = candidate(desk).candidate;
  assert.notEqual(old, fresh);
  assert.equal(await desk.match({ candidateRef: fresh, kind: "FACE_PAST" }, policy), undefined);
  assert.deepEqual(destroyed, ["FACE_PAST"]);
  assert.equal(desk.progress(policy).skipped.find(x => x.kind === "FACE_PAST")?.reason, "NO_CONSENT");
  desk.request("FACE_PAST", face);
  for (const kind of ["COPY", "FACE_PAST"]) await desk.match({ candidateRef: fresh, kind }, policy);
  desk.authorize("SOCIAL", consent);
  const plan = desk.plan({ ...byUrl, site: "SOCIAL" }, remote);
  assert.ok("purpose" in plan);
  const row = desk.receive(plan, { ...post, site: "SOCIAL", service: "PHOTO", postId: "17" });
  assert.ok(row);
  for (const kind of ["COPY", "FACE_PAST"]) await desk.match({ candidateRef: row.candidate, kind }, policy);
  assert.deepEqual(calls, ["COPY", "COPY", "FACE_PAST", "COPY"]);
  desk.withdraw("VIDEO");
  assert.deepEqual(destroyed, ["FACE_PAST"]);
  assert.equal(desk.progress(policy).performed.length, 1);
  desk.close();
  assert.deepEqual(destroyed, ["FACE_PAST", "FACE_PAST", "COPY"]);
});

test("an account or session change destroys the face scope even across a lookup withdrawal", async t => {
  const { calls, destroyed } = fake(t, ["FACE_PAST", "COPY"]);
  for (const property of ["account", "session", "tab", "space"] as const) {
    for (const event of ["refresh", "withdraw then reauthorize", "replace"]) {
      const current = { ...context };
      const desk = open({}, () => current);
      desk.authorize("VIDEO", consent);
      desk.request("COPY", copy);
      desk.request("FACE_PAST", face);
      const count = destroyed.length;
      if (event === "withdraw then reauthorize") desk.withdraw("VIDEO");
      if (property === "space") current.space++;
      else current[property] = "different";
      if (event === "refresh") {
        desk.progress(policy);
        assert.deepEqual(destroyed.slice(count), ["FACE_PAST"]);
      }
      desk.authorize("VIDEO", consent);
      assert.deepEqual(destroyed.slice(count), ["FACE_PAST"]);
      const candidateRef = candidate(desk).candidate;
      const before = calls.length;
      assert.equal(await desk.match({ candidateRef, kind: "FACE_PAST" }, policy), undefined);
      assert.equal(calls.length, before);
      assert.equal(desk.progress(policy).skipped.find(x => x.kind === "FACE_PAST")?.reason, "NO_CONSENT");
      desk.request("FACE_PAST", face);
      assert.equal(await desk.match({ candidateRef, kind: "FACE_PAST" }, policy), "NO_FACE");
      desk.close();
    }
  }
});

test("R05 sees the prior path and R06 still detects a repeated last delegation", () => {
  const desk = open();
  desk.authorize("VIDEO", consent);
  const delegate = context.origin + "/VIDEO";
  assert.ok("purpose" in desk.plan(byUrl, { ...remote, chain: ["Planner", delegate] }));
  assert.deepEqual(desk.plan(byUrl, { ...remote, chain: [delegate, "Planner", delegate] }),
    { state: "CYCLE", calls: 0 });
  desk.close();
});

test("losing one face session drops only that site's jobs and the last expiry releases the core", async t => {
  const { destroyed } = fake(t, ["FACE_PAST"]);
  const video = { ...context };
  const social = { ...context, site: "SOCIAL", origin: "https://social.example", account: "B", session: "S2" };
  const desk = startInvestigation({ ...input, addresses: ["https://social.example/PHOTO/17"] },
    site => site === "SOCIAL" ? social : video);
  assert.ok("plan" in desk);
  desk.authorize("VIDEO", consent);
  desk.authorize("SOCIAL", consent);
  desk.request("FACE_PAST", face);
  const first = candidate(desk);
  const plan = desk.plan({ ...byUrl, site: "SOCIAL" }, remote);
  assert.ok("purpose" in plan);
  const other = desk.receive(plan, { ...post, site: "SOCIAL", service: "PHOTO", postId: "17" });
  assert.ok(other);
  for (const row of [first, other]) await desk.match({ candidateRef: row.candidate, kind: "FACE_PAST" }, policy);
  assert.equal(desk.progress(policy).performed.length, 2);
  video.account = "changed";
  assert.deepEqual(desk.progress(policy).performed.map(value => value.candidateRef), [other.candidate]);
  assert.deepEqual(destroyed, []);
  desk.authorize("VIDEO", consent);
  assert.equal(await desk.match({ candidateRef: candidate(desk).candidate, kind: "FACE_PAST" }, policy), undefined);
  social.expires = 0;
  assert.equal(desk.progress(policy).performed.length, 0);
  assert.deepEqual(destroyed, ["FACE_PAST"]);
  desk.close();
  assert.deepEqual(destroyed, ["FACE_PAST"]);
});

test("TARGETS without a confirmed clue does not invent a missing session or hold a finished site", () => {
  for (const url of [input.clue, undefined]) {
    const desk = startInvestigation({ ...input, clue: url }, site =>
      site === "SOCIAL" ? { ...context, site, origin: "https://social.example" } : context);
    assert.ok("authorize" in desk);
    desk.authorize("VIDEO", consent);
    assert.deepEqual(desk.authorize("SOCIAL", consent), []);
    assert.equal(desk.publicScope("SOCIAL"), undefined);
    if (url) candidate(desk);
    const report = desk.finish(remote);
    assert.deepEqual(report.unchecked, []);
    assert.equal(report.state, url ? "CHECKED" : "HOLD");
  }
  const missing = open({}, () => { throw Error(); });
  missing.authorize("VIDEO", consent);
  assert.deepEqual(missing.finish(remote).unchecked, [{ site: "VIDEO", reason: "NO_SESSION" }]);
});

test("a later empty refresh revokes evidence and pending approvals, an older failure cannot", async t => {
  fake(t, ["COPY"]);
  for (const code of ["EMPTY", "DENIED", "UNSUPPORTED", "LOOKUP_FAILED", "UNKNOWN"]) {
    for (const order of ["old failure", "new failure", "old success"]) {
      const desk = open();
      desk.authorize("VIDEO", consent);
      desk.request("COPY", copy);
      const ref = candidate(desk).candidate;
      await desk.match({ candidateRef: ref, kind: "COPY" }, policy);
      assert.ok("qualified" in desk.evidence(ref));
      let discarded = 0;
      desk.onDiscard(ref, 1, () => discarded++);
      const first = desk.plan(byUrl, remote), second = desk.plan(byUrl, remote);
      assert.ok("purpose" in first && "purpose" in second);
      if (order === "old failure") {
        desk.receive(second, post);
        desk.failed(first, code);
        assert.equal(discarded, 0);
        assert.ok("qualified" in desk.evidence(ref));
        assert.equal(desk.finish(remote).state, "CHECKED");
        continue;
      }
      if (order === "new failure") desk.receive(first, post);
      desk.failed(second, code);
      if (order === "old success") assert.equal(desk.receive(first, post), undefined);
      assert.equal(discarded, 1);
      assert.deepEqual(desk.evidence(ref), { state: "HOLD" });
      assert.deepEqual(desk.plan(byUrl, remote), invalid);
      assert.deepEqual(desk.plannerView(policy).publicRefs, []);
      const final = desk.finish(remote);
      assert.equal(final.state, "HOLD");
      assert.deepEqual(final.unchecked, [{ site: "VIDEO", reason: code }]);
      assert.deepEqual(final.performed, []);
      assert.equal(discarded, 1);
    }
  }
});

test("empty address before a pending account reply prevents resurrection at the same location", () => {
  const desk = open({ captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }] });
  const [url, account] = desk.authorize("VIDEO", consent);
  const earlier = desk.plan({ ...byUrl, clue: "ACCOUNT", clueRef: account.clueRef }, remote);
  const later = desk.plan({ ...byUrl, clueRef: url.clueRef }, remote);
  assert.ok("purpose" in earlier && "purpose" in later);
  desk.failed(later, "EMPTY");
  assert.equal(publication(desk, earlier, 1), undefined);
  const final = desk.finish(remote);
  assert.equal(final.investigated, 0);
  assert.deepEqual(final.unchecked.map(item => item.reason), ["EMPTY", "CHANGED"]);
});

test("an expired reference gives every candidate a stable MATERIAL reason and is destroyed once", t => {
  const { module, destroyed } = fake(t, ["COPY"]);
  const desk = open({ addresses: ["https://video.example/VIDEO/52"] });
  const refs = desk.authorize("VIDEO", consent);
  for (const [index, { clueRef }] of refs.entries()) {
    const plan = desk.plan({ ...byUrl, clueRef }, remote);
    assert.ok("purpose" in plan);
    assert.ok(desk.receive(plan, { ...post, postId: String(index + 51) }));
  }
  module.current = scope => ({ ...receipt(scope), expiresAt: Date.now() - 1 });
  desk.request("COPY", copy);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(desk.progress(policy).skipped.map(row => row.reason), ["MATERIAL", "MATERIAL"]);
  }
  assert.deepEqual(destroyed, ["COPY"]);
  desk.close();
});

test("unversioned or malformed visibility never admits an older outstanding result, even from a second clue", () => {
  for (const version of [0, -1, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1, undefined]) {
    for (const prior of [true, false]) {
      for (const sameClue of [true, false]) {
        const desk = open({ captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }] });
        const [url, account] = desk.authorize("VIDEO", consent);
        const request = (byAccount = false) => {
          const plan = desk.plan({ ...byUrl, ...(byAccount ?
            { clue: "ACCOUNT", clueRef: account.clueRef } : { clueRef: url.clueRef }) }, remote);
          assert.ok("purpose" in plan);
          return plan;
        };
        let discarded = 0;
        const row = prior ? desk.receive(request(), post) : undefined;
        if (row) desk.onDiscard(row.candidate, 1, () => discarded++);
        const a = request(), b = request(!sameClue);
        assert.equal(desk.receive(b, { ...post, version: version as number, public: false, alias: "ok" }), undefined);
        assert.equal(desk.receive(a, { ...post, version: prior ? 2 : 1 }), undefined);
        assert.equal(discarded, prior ? 1 : 0);
        if (row) assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" });
        assert.equal(desk.progress(policy).investigated, 0);
        assert.equal(desk.finish(policy).state, "HOLD");
      }
    }
  }
});

test("an invalid late private reply cannot erase a newer verified result", () => {
  const desk = open();
  desk.authorize("VIDEO", consent);
  const earlier = desk.plan(byUrl, remote);
  assert.ok("purpose" in earlier);
  const ref = candidate(desk, 2).candidate;
  desk.receive(earlier, { ...post, version: 0, public: false });
  assert.ok("qualified" in desk.evidence(ref));
  assert.equal(desk.finish(remote).state, "CHECKED");
});

test("an empty refresh cannot lower the version floor for a later clue on the same post", () => {
  for (const version of [2, 3, 4]) {
    const desk = open({ captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }] });
    const [url, account] = desk.authorize("VIDEO", consent);
    const pick = { ...byUrl, clueRef: url.clueRef };
    const initial = desk.plan(pick, remote), refresh = desk.plan(pick, remote);
    assert.ok("purpose" in initial && "purpose" in refresh);
    assert.ok(desk.receive(initial, { ...post, version: 3 }));
    desk.failed(refresh, "EMPTY");
    const next = desk.plan({ ...byUrl, clue: "ACCOUNT", clueRef: account.clueRef }, remote);
    assert.ok("purpose" in next);
    assert.equal(!!publication(desk, next, version), version > 3);
    desk.close();
  }
});

test("late replies still bound the newest safe version across URL and account failure orderings", () => {
  const orders = ["abc", "acb", "bac", "bca", "cab", "cba"];
  for (const sequence of orders) for (const source of ["URL", "ACCOUNT"]) {
    for (const isPublic of [true, false]) for (const failure of ["EMPTY", "LOOKUP_FAILED"]) {
      for (const version of [3, 5, ...(isPublic ? [] : [4])]) {
        const desk = open({ captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }] });
        const [url, account] = desk.authorize("VIDEO", consent);
        const attempt = (clue: string) => {
          const plan = desk.plan({ ...byUrl, clue, clueRef: clue === "URL" ? url.clueRef : account.clueRef }, remote);
          assert.ok("purpose" in plan);
          return plan;
        };
        const a = attempt(source), b = attempt(source), c = attempt(source === "URL" ? "ACCOUNT" : "URL");
        let last = "", invalidated = 0;
        for (const step of sequence) {
          if (step === "a") publication(desk, a, 4, isPublic);
          if (step === "b") desk.failed(b, failure);
          if (step === "c") {
            const row = publication(desk, c, version);
            if (row) {
              last = row.candidate;
              desk.onDiscard(last, version, () => invalidated++);
            }
          }
        }
        const detail = JSON.stringify({ sequence, source, isPublic, failure, version });
        const refs = desk.plannerView(policy).publicRefs;
        assert.equal(refs.length, version > 4 ? 1 : 0, detail);
        if (last && version <= 4) {
          assert.equal(invalidated, 1, detail);
          assert.deepEqual(desk.evidence(last), { state: "HOLD" }, detail);
        }
        if (version > 4) assert.equal(invalidated, 0, detail);
        desk.close();
      }
    }
  }
});

test("a stale account failure cannot roll back a newer private address decision after removal", () => {
  for (const registered of [false, true]) for (const sequence of ["abc", "acb", "bac", "bca", "cab", "cba"]) {
    const desk = open({ captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }] });
    const [url, account] = desk.authorize("VIDEO", consent);
    const lookup = (byAccount = false) => {
      const plan = desk.plan({ ...byUrl, ...(byAccount ?
        { clue: "ACCOUNT", clueRef: account.clueRef } : { clueRef: url.clueRef }) }, remote);
      assert.ok("purpose" in plan);
      return plan;
    };
    if (registered) assert.ok(publication(desk, lookup(true), 1));
    const a = lookup(true), b = lookup(), c = lookup();
    for (const step of sequence) {
      if (step === "a") {
        if (registered) desk.failed(a, "LOOKUP_FAILED");
        else desk.receive(a, { ...post, public: false, version: 0, alias: "ok" });
      }
      if (step === "b") desk.failed(b, "EMPTY");
      if (step === "c") desk.receive(c, { ...post, public: false, version: 2 });
    }
    const report = desk.progress(remote);
    assert.equal(report.investigated, 0);
    assert.equal(report.unchecked[0].reason, "CHANGED", sequence);
    assert.equal(lookup().purpose, "PUBLIC");
    desk.close();
  }
});

const profileTool = { action: "lookup_profile", args: { alias: "ok" } } as const;
const framePosts = ["51", "52"].map(postId => ({ service: "VIDEO", postId, version: 1, alias: "ok" }));

function accountDesk(site: "VIDEO" | "SOCIAL" = "VIDEO", withAddress = false) {
  const desk = open({ clue: withAddress ? input.clue : undefined, captures: [
    { ocr: "ok", edited: "ok", confirmed: true, site },
  ] }, () => ({ ...context, site, origin: site === "VIDEO" ? context.origin : "https://social.example" }));
  const refs = desk.authorize(site, consent);
  function plan(clue = "ACCOUNT") {
    const clueRef = refs.find(entry => entry.clue === clue)?.clueRef;
    const planned = desk.plan({ site, type: "NCII", clue, clueRef }, remote);
    assert.ok("purpose" in planned);
    return planned;
  }
  return { desk, plan };
}

test("P04 and P05 account lists reach D08 as one reply with every location and its own checks", async t => {
  const { calls } = fake(t, ["COPY"]);
  for (const site of ["VIDEO", "SOCIAL"] as const) {
    const { desk, plan } = accountDesk(site);
    const account = plan();
    const result = site === "VIDEO" ? videoLookup(profileTool, framePosts) :
      socialLookup(profileTool, ["PROFILE", "PHOTO"].map(service => ({ service, postId: "17", alias: "ok", version: 1 })));
    desk.request("COPY", copy);
    const found = desk.receiveLookup(account, result);
    assert.equal(found.length, 2);
    assert.deepEqual(found.map(row => row.key.slice(2)), site === "VIDEO"
      ? [["VIDEO", "51"], ["VIDEO", "52"]] : [["PROFILE", "17"], ["PHOTO", "17"]]);
    assert.notEqual(found[0].candidate, found[1].candidate);
    assert.deepEqual(desk.receiveLookup(account, result), []);
    assert.deepEqual(desk.receiveLookup(plan(), result), found);
    assert.equal(desk.progress(remote).skipped.length, 2);
    await desk.match({ candidateRef: found[0].candidate, kind: "COPY" }, policy);
    const partial = desk.finish(remote);
    assert.equal(partial.state, "REPLAN");
    assert.equal(partial.investigated, 2);
    assert.equal(partial.skipped[0].candidateRef, found[1].candidate);
    await desk.match({ candidateRef: found[1].candidate, kind: "COPY" }, policy);
    assert.equal(desk.finish(remote).state, "CHECKED");
  }
  assert.equal(calls.length, 4);
});

test("an account refresh invalidates missing members, drops late older lists and revokes every remaining row on failure", () => {
  const { desk, plan } = accountDesk();
  const all = videoLookup(profileTool, framePosts);
  const initial = desk.receiveLookup(plan(), all);
  let discarded = 0;
  for (const row of initial) desk.onDiscard(row.candidate, row.version, () => discarded++);
  const previous = plan(), latest = plan();
  const partial = desk.receiveLookup(latest, videoLookup(profileTool, [framePosts[0]]));
  assert.deepEqual(partial, [initial[0]]);
  assert.equal(discarded, 1);
  assert.deepEqual(desk.receiveLookup(previous, all), []);
  assert.equal(desk.progress(remote).investigated, 1);
  assert.equal(desk.progress(remote).state, "HOLD");
  assert.deepEqual(desk.evidence(initial[1].candidate), { state: "HOLD" });
  assert.equal(desk.receiveLookup(plan(), all).length, 2);
  desk.receiveLookup(plan(), videoLookup(profileTool, []));
  assert.equal(discarded, 2);
  const report = desk.finish(remote);
  assert.equal(report.state, "HOLD");
  assert.equal(report.investigated, 0);
  assert.deepEqual(report.unchecked, [{ site: "VIDEO", reason: "EMPTY" }]);
});

test("a mixed or malformed list cannot leave an unearned CHECKED or a partial publication", () => {
  for (const extra of [null, framePosts[0], { ...framePosts[1], alias: "other" }, { ...framePosts[1], version: 0 },
    { ...framePosts[1], service: "PHOTO" }, { ...framePosts[1], public: false }, { ...framePosts[1], score: 7 }]) {
    const { desk, plan } = accountDesk();
    const request = plan();
    assert.deepEqual(desk.receiveLookup(request, { site: "VIDEO", code: "MATCH", posts: [framePosts[0], extra] }), []);
    assert.deepEqual(desk.receiveLookup(request, videoLookup(profileTool, framePosts)), []);
    const report = desk.finish(remote);
    assert.equal(report.investigated, 0);
    assert.equal(report.state, "HOLD");
    assert.equal(report.unchecked[0].reason, "UNKNOWN");
  }
});

test("overlapping URL and account share one candidate, reject cross-site or stale replies and retain the other row", () => {
  const { desk, plan } = accountDesk("VIDEO", true);
  const direct = videoLookup({ action: "get_post_public", args: { service: "VIDEO", postId: "51" } }, framePosts);
  const url = desk.receiveLookup(plan("URL"), direct);
  const all = desk.receiveLookup(plan(), videoLookup(profileTool, framePosts));
  assert.equal(all.length, 2);
  assert.deepEqual(url, [all[0]]);
  assert.equal(desk.progress(remote).investigated, 2);
  desk.unavailable(all[0].candidate, 2);
  const refresh = desk.receiveLookup(plan(), videoLookup(profileTool, framePosts));
  assert.deepEqual(refresh, [all[1]]);
  assert.equal(desk.progress(remote).state, "HOLD");
  const issued = plan();
  desk.withdraw("VIDEO");
  desk.authorize("VIDEO", consent);
  assert.deepEqual(desk.receiveLookup(issued, videoLookup(profileTool, framePosts)), []);
  assert.equal(desk.progress(remote).investigated, 0);
  desk.close();
});

test("URL envelopes accept only the selected location in the P04 single or P05 list shape", () => {
  const desk = open({ clue: "https://social.example/PHOTO/17" },
    () => ({ ...context, site: "SOCIAL", origin: "https://social.example" }));
  desk.authorize("SOCIAL", consent);
  const request = desk.plan({ ...byUrl, site: "SOCIAL" }, remote);
  assert.ok("purpose" in request);
  const social = socialLookup({ action: "get_post_public", args: { service: "PHOTO", postId: "17" } },
    [{ service: "PHOTO", postId: "17", version: 1 }]);
  assert.equal(desk.receiveLookup(request, social).length, 1);
  assert.equal(desk.finish(remote).state, "CHECKED");
  for (const invalid of [social, videoLookup(profileTool, framePosts),
    { site: "VIDEO", code: "MATCH", posts: [framePosts[1]] }]) {
    const { desk, plan } = accountDesk("VIDEO", true);
    assert.deepEqual(desk.receiveLookup(plan("URL"), invalid), []);
    assert.equal(desk.progress(policy).investigated, 0);
    desk.close();
  }
});

test("splitting a profile result over the old per-address input cannot pass as a completed lookup", () => {
  const { desk, plan } = accountDesk();
  const account = plan();
  for (const row of framePosts) assert.equal(desk.receive(account, { ...post, ...row }), undefined);
  const report = desk.finish(remote);
  assert.equal(report.state, "HOLD");
  assert.equal(report.investigated, 0);
  assert.equal(report.unchecked[0].reason, "UNKNOWN");
});

test("a visibility change for one member does not detach the rest from their account grant", () => {
  const { desk, plan } = accountDesk();
  const found = desk.receiveLookup(plan(), videoLookup(profileTool, framePosts));
  assert.equal(found.length, 2);
  desk.receive(plan(), { ...post, alias: "ok", public: false, version: 2 });
  assert.equal(desk.progress(policy).investigated, 1);
  desk.failed(plan(), "LOOKUP_FAILED");
  assert.equal(desk.progress(policy).investigated, 0);
  assert.equal(desk.finish(policy).state, "HOLD");
});

test("a single P05 result with 100 posts keeps all 80 unperformed checks after the first 20", async t => {
  const { calls } = fake(t, ["COPY"]);
  const { desk, plan } = accountDesk();
  desk.request("COPY", copy);
  const reply = videoLookup(profileTool, Array.from({ length: 100 }, (_, n) => ({ ...framePosts[0], postId: String(n) })));
  const found = desk.receiveLookup(plan(), reply);
  assert.equal(found.length, 100);
  for (const row of found.slice(0, 20)) await desk.match({ candidateRef: row.candidate, kind: "COPY" }, policy);
  assert.equal(calls.length, 20);
  const result = desk.finish(policy);
  assert.equal(result.state, "REPLAN");
  assert.equal(result.investigated, 100);
  assert.equal(result.performed.length, 20);
  assert.equal(result.skipped.length, 80);
  assert.equal(desk.finish(policy, "STOP").state, "STOPPED");
});

test("missing fields in a P05 envelope do not release same-version D09 or D10 holds", () => {
  for (const flags of [{ conflict: true }, { relation: "AUTHORIZED" }, { relation: "UNKNOWN" }]) {
    for (const order of ["first", "last", "retry"]) {
      const { desk, plan } = accountDesk("VIDEO", true);
      const direct = plan("URL"), account = plan();
      const result = videoLookup(profileTool, framePosts);
      let row;
      if (order === "last") {
        row = desk.receiveLookup(account, result)[0];
        desk.receive(direct, { ...post, ...flags });
      } else {
        row = desk.receive(direct, { ...post, ...flags });
        if (order === "retry") {
          desk.failed(plan("URL"), "LOOKUP_FAILED");
          desk.receiveLookup(account, result);
          row = desk.receiveLookup(plan(), result)[0];
        } else desk.receiveLookup(account, result);
      }
      assert.ok(row);
      const grant = issueGrant({ caseId: "C6", grant: "Report-1", account: context.account, session: context.session,
        purposes: ["REPORT"], sites: ["VIDEO"], consents: { report: true } });
      assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" }, order);
      assert.deepEqual(desk.prepare(row.candidate, "NCII", "/preview/VIDEO/51/1", () => grant), { state: "HOLD" });
      desk.close();
    }
  }
});

test("only a fresh, explicit D09 check clears a conflict or authorized relation in the same version", () => {
  const { desk, plan } = accountDesk("VIDEO", true);
  const row = desk.receive(plan("URL"), { ...post, conflict: true, relation: "AUTHORIZED" });
  assert.ok(row);
  const late = plan("URL");
  desk.receive(plan("URL"), { ...post, conflict: false });
  assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" });
  desk.receive(plan("URL"), { ...post, relation: "OTHER" });
  assert.ok("qualified" in desk.evidence(row.candidate));
  let revoked = 0;
  desk.onDiscard(row.candidate, 1, () => revoked++);
  desk.receive(late, { ...post, relation: "AUTHORIZED", conflict: true });
  assert.ok("qualified" in desk.evidence(row.candidate));
  assert.equal(revoked, 0);
  desk.receive(plan("URL"), { ...post, conflict: true });
  assert.equal(revoked, 1);
  desk.receive(plan("URL"), post);
  assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" });
  desk.close();
});

test("the latest explicit value of each D09 field wins independently of four replies' arrival order", () => {
  function* permutations(items: number[]): Generator<number[]> {
    if (!items.length) yield [];
    for (const n of items) for (const rest of permutations(items.filter(other => other !== n))) yield [n, ...rest];
  }
  for (const arrival of permutations([0, 1, 2, 3])) for (const blocked of [false, true]) {
    const { desk, plan } = accountDesk("VIDEO", true);
    const pending = [plan("URL"), plan("URL"), plan("URL"), plan()];
    const facts = [{ relation: "AUTHORIZED", conflict: !blocked }, { conflict: blocked },
      { relation: blocked ? "AUTHORIZED" : "OTHER" }];
    for (const i of arrival) {
      if (i === 3) desk.receiveLookup(pending[i], videoLookup(profileTool, framePosts.slice(0, 1)));
      else desk.receive(pending[i], { ...post, ...facts[i] });
    }
    const [ref] = desk.plannerView(policy).publicRefs;
    assert.ok(ref);
    assert.equal("qualified" in desk.evidence(ref), !blocked, arrival.join());
    desk.close();
  }
});

test("a failed URL attempt does not erase a publication confirmed by an account, in either response order", async t => {
  fake(t, ["COPY"]);
  for (const code of ["LOOKUP_FAILED", "DENIED", "UNSUPPORTED", "ERROR"]) {
    for (const accountFirst of [false, true]) for (const failureFirst of [false, true]) {
      const { desk, plan } = accountDesk("VIDEO", true);
      desk.request("COPY", copy);
      const a = plan(accountFirst ? "ACCOUNT" : "URL"), b = plan(accountFirst ? "URL" : "ACCOUNT");
      const [account, direct] = accountFirst ? [a, b] : [b, a];
      if (failureFirst) desk.failed(direct, code);
      const found = desk.receiveLookup(account, videoLookup(profileTool, framePosts));
      assert.equal(found.length, 2);
      let discarded = 0;
      for (const row of found) {
        await desk.match({ candidateRef: row.candidate, kind: "COPY" }, policy);
        desk.onDiscard(row.candidate, row.version, () => discarded++);
      }
      if (!failureFirst) desk.failed(direct, code);
      assert.equal(discarded, 0);
      assert.ok("qualified" in desk.evidence(found[0].candidate));
      const current = desk.progress(remote);
      assert.equal(current.performed.length, 2);
      assert.equal(current.investigated, 2);
      assert.deepEqual(current.unchecked, [{ site: "VIDEO", reason: code === "ERROR" ? "UNKNOWN" : code }]);
      assert.equal(desk.finish(remote).state, "HOLD");
      assert.equal(discarded, 2);
    }
  }
});

test("overlapping posts keep their other live source when a profile fails or omits a member", () => {
  for (const change of ["empty", "missing", "failure", "url failure", "url empty", "private"]) {
    const { desk, plan } = accountDesk("VIDEO", true);
    const direct = desk.receive(plan("URL"), post);
    assert.ok(direct);
    const all = desk.receiveLookup(plan(), videoLookup(profileTool, framePosts));
    assert.deepEqual(all[0], direct);
    let discarded = 0;
    desk.onDiscard(direct.candidate, 1, () => discarded++);
    if (change === "empty") desk.receiveLookup(plan(), { code: "EMPTY" });
    if (change === "missing") desk.receiveLookup(plan(), videoLookup(profileTool, [framePosts[1]]));
    if (change === "failure") desk.failed(plan(), "LOOKUP_FAILED");
    if (change === "url failure") desk.failed(plan("URL"), "LOOKUP_FAILED");
    if (change === "url empty") desk.failed(plan("URL"), "EMPTY");
    if (change === "private") desk.receive(plan("URL"), { ...post, public: false, version: 2 });
    const removed = change === "url empty" || change === "private";
    assert.equal(discarded, Number(removed), change);
    assert.equal("qualified" in desk.evidence(direct.candidate), !removed, change);
    const report = desk.progress(remote);
    assert.equal(report.investigated, change === "missing" || change === "url failure" ? 2 : 1, change);
    if (!removed && change !== "missing") assert.equal(report.unchecked.length, 1);
    desk.close();
  }
});

test("a newer account version followed by a missing member cannot leave the original URL marked complete", async t => {
  fake(t, ["COPY"]);
  for (const resume of ["hold", "v1", "v2", "v3", "denied", "empty"]) {
    const { desk, plan } = accountDesk("VIDEO", true);
    desk.request("COPY", copy);
    const first = desk.receive(plan("URL"), post);
    assert.ok(first);
    await desk.match({ candidateRef: first.candidate, kind: "COPY" }, policy);
    const changed = [{ ...framePosts[0], version: 2 }, framePosts[1]];
    const [current, other] = desk.receiveLookup(plan(), videoLookup(profileTool, changed));
    assert.equal(current.candidate, first.candidate);
    assert.equal(current.version, 2);
    assert.equal(desk.progress(remote).performed.length, 0);
    for (const row of [current, other]) await desk.match({ candidateRef: row.candidate, kind: "COPY" }, policy);
    let discarded = 0;
    desk.onDiscard(current.candidate, 2, () => discarded++);
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(desk.receiveLookup(plan(), videoLookup(profileTool, [framePosts[1]])), [other]);
      assert.equal(discarded, 1);
      assert.deepEqual(desk.evidence(current.candidate), { state: "HOLD" });
    }
    if (resume === "hold") {
      const final = desk.finish(remote);
      assert.equal(final.state, "HOLD");
      assert.equal(final.investigated, 1);
      assert.deepEqual(final.unchecked, [{ site: "VIDEO", reason: "CHANGED" }]);
      assert.deepEqual(final.performed.map(row => row.candidateRef), [other.candidate]);
      continue;
    }
    const request = plan("URL");
    if (resume === "empty" || resume === "denied") {
      desk.failed(request, resume.toUpperCase());
      assert.deepEqual(desk.finish(remote).unchecked, [{ site: "VIDEO", reason: resume.toUpperCase() }]);
      continue;
    }
    const newer = desk.receive(request, { ...post, version: Number(resume[1]) });
    if (resume === "v1") {
      assert.equal(newer, undefined);
      assert.equal(desk.finish(remote).state, "HOLD");
      continue;
    }
    assert.ok(newer);
    assert.equal(desk.finish(remote).state, "REPLAN");
    await desk.match({ candidateRef: newer.candidate, kind: "COPY" }, policy);
    assert.equal(desk.finish(remote).state, "CHECKED");
  }
});

test("loss of the only current confirmation leaves a gap on the older source, in both directions", () => {
  for (const from of ["ACCOUNT", "URL"]) for (const code of ["LOOKUP_FAILED", "UNSUPPORTED", "DENIED", "ERROR"]) {
    const { desk, plan } = accountDesk("VIDEO", true);
    const two = videoLookup(profileTool, framePosts);
    if (from === "URL") {
      desk.receiveLookup(plan(), two);
      desk.receive(plan("URL"), { ...post, version: 2 });
    } else {
      desk.receive(plan("URL"), post);
      desk.receiveLookup(plan(), videoLookup(profileTool, [{ ...framePosts[0], version: 2 }, framePosts[1]]));
    }
    desk.failed(plan(from), code);
    const report = desk.finish(remote);
    assert.equal(report.investigated, from === "URL" ? 1 : 0);
    assert.deepEqual(report.unchecked.map(row => row.reason).sort(), ["CHANGED", code === "ERROR" ? "UNKNOWN" : code]);
  }
});

test("a repeated partial account list does not turn an unverified disappearance into success", () => {
  for (const hidden of [false, true]) {
    const { desk, plan } = accountDesk();
    const [first, second] = desk.receiveLookup(plan(), videoLookup(profileTool, framePosts));
    if (hidden) desk.unavailable(first.candidate, 2);
    for (let count = 0; count < 3; count++) {
      assert.deepEqual(desk.receiveLookup(plan(), videoLookup(profileTool, [framePosts[1]])), [second]);
      const limited = desk.progress(remote);
      assert.equal(limited.investigated, 1);
      assert.equal(limited.state, "HOLD");
      assert.deepEqual(limited.unchecked, [{ site: "VIDEO", reason: "CHANGED" }]);
      assert.deepEqual(desk.plannerView(remote).clues, []);
    }
    const next = videoLookup(profileTool, [{ ...framePosts[0], version: 3 }, framePosts[1]]);
    assert.equal(desk.receiveLookup(plan(), next).length, 2);
    assert.equal(desk.finish(remote).state, "CHECKED");
  }
});

test("an early timer must not end a live grant or postpone destroying face material until another access", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const { destroyed } = fake(t, ["FACE_PAST"]);
  for (const keepLookup of [false, true]) {
    const expires = now + 100;
    const desk = open({}, () => ({ ...context, expires }));
    desk.authorize("VIDEO", consent);
    const ref = candidate(desk).candidate;
    desk.request("FACE_PAST", face);
    await desk.match({ candidateRef: ref, kind: "FACE_PAST" }, policy);
    if (!keepLookup) desk.withdraw("VIDEO");
    const before = destroyed.length;
    now = expires - 1;
    t.mock.timers.tick(100);
    assert.equal(destroyed.length, before);
    if (keepLookup) assert.equal(desk.progress(policy).performed.length, 1);
    now = expires;
    t.mock.timers.tick(1);
    assert.equal(destroyed.length, before + 1);
    assert.equal(desk.publicScope("VIDEO"), undefined);
    desk.close();
    assert.equal(destroyed.length, before + 1);
  }
});

test("a timer slice before a long deadline does not withdraw a live session or its local consent", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 2000;
  t.mock.method(Date, "now", () => now);
  const slice = 2_147_483_647;
  const expires = now + slice + 100;
  const { destroyed, module } = fake(t, ["COPY", "FACE_PAST"]);
  module.current = scope => ({ ...receipt(scope), expiresAt: expires });
  const desk = open({}, () => ({ ...context, expires }));
  desk.authorize("VIDEO", consent);
  const ref = candidate(desk).candidate;
  desk.request("FACE_PAST", face);
  desk.request("COPY", copy);
  for (const kind of ["COPY", "FACE_PAST"]) await desk.match({ candidateRef: ref, kind }, policy);
  now += slice;
  t.mock.timers.tick(slice);
  assert.deepEqual(destroyed, []);
  assert.equal(desk.progress(policy).performed.length, 2);
  now = expires;
  t.mock.timers.tick(100);
  assert.deepEqual(destroyed.sort(), ["COPY", "FACE_PAST"]);
  assert.equal(desk.publicScope("VIDEO"), undefined);
  desk.close();
  assert.equal(destroyed.length, 2);
});

test("a shorter receipt tightens the deadline and later extensions cannot revive the same permission", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 3000;
  t.mock.method(Date, "now", () => now);
  const { destroyed, module } = fake(t, ["COPY"]);
  let expiresAt = now + 50;
  module.current = scope => ({ ...receipt(scope), expiresAt });
  const desk = open();
  desk.authorize("VIDEO", consent);
  const ref = candidate(desk).candidate;
  desk.request("COPY", copy);
  await desk.match({ candidateRef: ref, kind: "COPY" }, policy);
  expiresAt = now + 20;
  desk.progress(policy);
  expiresAt = now + 80;
  desk.progress(policy);
  now += 20;
  t.mock.timers.tick(20);
  assert.deepEqual(destroyed, ["COPY"]);
  assert.equal(await desk.match({ candidateRef: ref, kind: "COPY" }, policy), undefined);
  assert.equal(desk.progress(policy).skipped[0].reason, "MATERIAL");
  desk.close();
  assert.equal(destroyed.length, 1);
});

test("a suspended tab rechecks the original deadline even before a delayed timer can run", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 4000;
  t.mock.method(Date, "now", () => now);
  const { destroyed, module, calls } = fake(t, ["COPY"]);
  module.current = scope => ({ ...receipt(scope), expiresAt: now + 100 });
  const desk = open();
  desk.authorize("VIDEO", consent);
  const ref = candidate(desk).candidate;
  desk.request("COPY", copy);
  await desk.match({ candidateRef: ref, kind: "COPY" }, policy);
  now += 101;
  assert.equal(await desk.match({ candidateRef: ref, kind: "COPY" }, policy), undefined);
  assert.deepEqual(destroyed, ["COPY"]);
  assert.deepEqual(calls, ["COPY"]);
  desk.request("COPY", copy);
  await desk.match({ candidateRef: ref, kind: "COPY" }, policy);
  t.mock.timers.tick(100);
  assert.deepEqual(destroyed, ["COPY"]);
  assert.equal(desk.progress(policy).performed.length, 1);
  desk.close();
  assert.deepEqual(destroyed, ["COPY", "COPY"]);
});

test("a late COMPROMISED or OTHER must never release D09/D10 holds after a failed refresh", () => {
  const grant = issueGrant({ caseId: "C6", grant: "Report-1", account: context.account, session: context.session,
    purposes: ["REPORT"], sites: ["VIDEO"], consents: { report: true } });
  for (const direct of ["COMPROMISED", "OTHER"]) for (const block of ["AUTHORIZED", "UNKNOWN"]) {
    for (const order of ["account first", "account last", "block last", "late both"]) {
      const { desk, plan } = accountDesk("VIDEO", true);
      const account = () => desk.receiveLookup(plan(), videoLookup(profileTool, framePosts))[0];
      let row = order === "account first" ? account() : undefined;
      const restricted = plan("URL"), positive = plan("URL"), failed = plan("URL");
      if (order === "block last") desk.receive(positive, { ...post, relation: direct });
      if (order === "account first" || order === "account last") desk.receive(restricted, { ...post, relation: block });
      desk.failed(failed, "LOOKUP_FAILED");
      if (order !== "block last") desk.receive(positive, { ...post, relation: direct });
      if (order === "block last" || order === "late both") desk.receive(restricted, { ...post, relation: block });
      row ??= account();
      const detail = [direct, block, order].join(" ");
      assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" }, detail);
      for (const type of ["NCII", "SYNTHETIC"]) {
        assert.deepEqual(desk.prepare(row.candidate, type, "/preview/VIDEO/51/1", () => grant), { state: "HOLD" }, detail);
      }
      desk.close();
    }
  }
});

test("a compromised account can narrow impersonation without releasing other restrictions", () => {
  for (const stale of [true, false]) {
    const desk = open({
      types: ["NCII", "SYNTHETIC", "IMPERSONATION"],
      statement: { ...input.statement, confirmedChange:input.statement.change, identity: "Cat", unauthorized: true },
      captures: [{ ocr: "ok", edited: "ok", confirmed: true, site: "VIDEO" }],
    });
    const [url, account] = desk.authorize("VIDEO", consent);
    const lookup = (byAccount = false) => {
      const p = desk.plan({ ...byUrl, ...(byAccount ? { clue: "ACCOUNT", clueRef: account.clueRef }
        : { clueRef: url.clueRef }) }, remote);
      assert.ok("purpose" in p);
      return p;
    };
    const { candidate: ref } = desk.receiveLookup(lookup(true), videoLookup(profileTool, framePosts))[0];
    const bio = "I am Cat";
    desk.receive(lookup(), { ...post, bio, relation: "OTHER" });
    desk.reviewBio(ref)?.confirm(new AbortController().signal);
    const before = desk.evidence(ref);
    assert.ok("qualified" in before && before.reasons.includes("IMPERSONATION"));
    const late = lookup();
    if (stale) desk.failed(lookup(), "LOOKUP_FAILED");
    let discarded = 0;
    desk.onDiscard(ref, 1, () => discarded++);
    desk.receive(late, { ...post, bio, relation: "COMPROMISED" });
    const after = desk.evidence(ref);
    assert.ok("qualified" in after);
    assert.deepEqual(after.reasons, ["NCII", "SYNTHETIC"]);
    assert.equal(discarded, 1);
    desk.close();
  }
});

test("a discovered match needs a separate statement for this candidate and revision only", async t => {
  fake(t, ["COPY"]);
  const desk = open({ statement: { id:"S", revision:1, targets:[], change:"An unrelated edit" } });
  desk.authorize("VIDEO", consent);
  const plan = desk.plan(byUrl, remote);
  assert.ok("purpose" in plan);
  const row = desk.receive(plan, { ...post, alias:"example" })!;
  desk.request("COPY", copy);
  const statement = { confirmedChange:"My face was pasted into a product ad.", change:"My face was pasted into a product ad.", forPost: { ref:row.candidate, version:1 } };
  assert.deepEqual(desk.evidence(row.candidate, statement), {state:"HOLD"});
  await desk.match({kind:"COPY", candidateRef:row.candidate}, policy);
  assert.deepEqual(desk.evidence(row.candidate), {state:"HOLD"});
  assert.deepEqual(desk.evidence(row.candidate, {change:statement.change}), {state:"HOLD"});
  for (const forPost of [{ref:"another", version:1}, {ref:row.candidate, version:2}]) {
    assert.deepEqual(desk.evidence(row.candidate, {...statement, forPost}), {state:"HOLD"});
  }
  const result = desk.evidence(row.candidate, statement);
  assert.ok("qualified" in result);
  assert.deepEqual(result.reasons, ["SYNTHETIC"]);
  assert.deepEqual(desk.evidence(row.candidate, {...statement, change:"unknown"}), {state:"HOLD"});
  desk.revoke("COPY");
  assert.deepEqual(desk.evidence(row.candidate, statement), {state:"HOLD"});
  desk.close();
});

function matchedBook(desk: ReturnType<typeof open>) {
  return draftBook(desk, {
    async preview(where) {
      return { ...where, previewRef: "/preview/" + where.service + "/" + where.postId + "/" + where.version, account: context.account,
        space: context.space, session: context.session, signal: new AbortController().signal };
    },
    async refresh() { return false; },
    issue(where) { return "Q" + where.postId; },
  });
}

test("a single ad description unlocks only that I1 draft and cannot survive withdrawal", async t => {
  fake(t, ["COPY"]);
  const desk = open({ type: "SYNTHETIC", types: ["SYNTHETIC"], intimate: false,
    addresses: ["https://social.example/PHOTO/14", "https://social.example/PHOTO/17"],
    statement: { id: "S", revision: 1, targets: [], accounts: [] } },
  () => ({ ...context, site: "SOCIAL", origin: "https://social.example" }));
  const refs = desk.authorize("SOCIAL", consent).map(clue => {
    const plan = desk.plan({ ...clue, type: "SYNTHETIC" }, remote);
    assert.ok("purpose" in plan && plan.purpose === "PUBLIC" && plan.postId);
    return desk.receive(plan, { ...post, site: "SOCIAL", service: "PHOTO", postId: plan.postId, alias: "demo" })!.candidate;
  });
  desk.request("COPY", copy);
  for (const ref of refs) await desk.match({ kind: "COPY", candidateRef: ref }, policy);
  const book = matchedBook(desk);
  assert.ok(book.allow("SOCIAL"));
  assert.ok(book.review().list.every(item => !item.draft));
  book.edit(refs[0], "change", "My face was added to the advert.", false);
  for (const ref of refs) await book.prepare(ref);
  const [ad, other] = book.review().list;
  assert.equal(ad.draft?.formId, "I1");
  assert.equal(ad.draft.category, "SYNTHETIC");
  assert.equal(other.reasonCode, "INSUFFICIENT_EVIDENCE");
  const approval = book.approve(ad.ref, ad.draft, ad.answerVersion!);
  assert.ok(approval);
  assert.equal(book.approve(other.ref, ad.draft, ad.answerVersion!), undefined);
  desk.revoke("COPY");
  assert.equal(book.approve(ad.ref, ad.draft, ad.answerVersion!), undefined);
  assert.equal(approval.signal.aborted, true);
  desk.close();
});

test("two unscoped video matches do not share allegations or Y1 descriptions", async t => {
  fake(t, ["COPY"]);
  const desk = open({ type: "SYNTHETIC", types: ["SYNTHETIC"], intimate: false,
    addresses: ["https://video.example/VIDEO/52"], statement: { id: "S", revision: 1, targets: [] } });
  const refs = desk.authorize("VIDEO", consent).map(clue => {
    const plan = desk.plan({ ...clue, type: "SYNTHETIC" }, remote);
    assert.ok("purpose" in plan && plan.purpose === "PUBLIC" && plan.postId);
    return desk.receive(plan, { ...post, postId: plan.postId, duration: 60, alias: "example" })!.candidate;
  });
  assert.equal(refs.length, 2);
  desk.request("COPY", copy);
  for (const ref of refs) await desk.match({ kind: "COPY", candidateRef: ref }, policy);
  const book = matchedBook(desk);
  assert.ok(book.allow("VIDEO"));
  assert.deepEqual(book.review().list.map(i => i.reasonCode), ["INSUFFICIENT_EVIDENCE", "INSUFFICIENT_EVIDENCE"]);
  book.edit(refs[0], "change", "My face was added to the advert.", false);
  await book.prepare(refs[0]);
  assert.equal(book.review().list.find(i => i.ref === refs[1])?.reasonCode, "INSUFFICIENT_EVIDENCE");
  book.edit(refs[1], "change", "My face was added to a different clip.", false);
  await book.prepare(refs[1]);
  const missing = () => book.review().questions.filter(q => q.field === "description").map(q => q.refs);
  assert.deepEqual(missing(), [[refs[0]], [refs[1]]]);
  book.edit(refs[0], "description", "A product advert.");
  await book.prepare(refs[0]);
  assert.deepEqual(missing(), [[refs[1]]]);
  desk.close();
});
