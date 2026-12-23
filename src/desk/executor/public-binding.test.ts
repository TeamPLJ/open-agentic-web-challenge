import assert from "node:assert/strict";
import { test } from "node:test";
import { issueGrant } from "../grants/issue-grant.ts";
import { checkBeforeSend, createReadTab, spendOne, type ReadInput } from "../../runtime/read/read-check.ts";
import { createReadMemory, type ReadTrace } from "../../runtime/read/read-response.ts";
import { createWithdrawTab, withdrawGrant } from "../../runtime/read/read-withdraw.ts";
import { nextAction } from "../../runtime/engine/next-action.ts";
import { replanAfterFailure } from "../replan/replan-after-failure.ts";

function input(site: string, service: string, postId = "17"): ReadInput {
  return { caseId: "C1", action: "get_post_public", site, args: { service, postId }, remaining: 5,
    account: "A", session: "S", restored: false, manifest: true, discovery: true, execute: true,
    bound: true, active: true, ready: true, grantRecord: issueGrant({ grant: "G", caseId: "C1", sites: [site],
      purposes: ["PUBLIC", "ACCOUNT"], consents: { lookup: true }, account: "A", session: "S" }) };
}

test("R08 distinguishes service from site and refuses a restored tab or unknown action", () => {
  for (const site of ["SOCIAL", "VIDEO"]) for (const service of ["SOCIAL", "PROFILE", "PHOTO", "VIDEO"]) {
    const allowed = site === "VIDEO" ? service === "VIDEO" : ["PROFILE", "PHOTO"].includes(service);
    assert.equal(checkBeforeSend(input(site, service)), allowed, site + "/" + service);
  }
  const ok = input("VIDEO", "VIDEO");
  for (const changed of [{ restored: true }, { action: "toString" }, { session: "lost" }]) {
    assert.equal(checkBeforeSend({ ...ok, ...changed }), false);
  }
});

test("R08 distinguishes a confirmed recheck of 51 from replaying the same attempt", () => {
  const quota = createReadTab(4);
  const first = { requestId: "R1", attemptId: "A1" };
  const request = input("VIDEO", "VIDEO", "51");
  assert.equal(spendOne(quota, request, first), "spent");
  assert.equal(spendOne(quota, input("VIDEO", "VIDEO", "52"), { requestId: "R2", attemptId: "A2" }), "spent");
  assert.equal(spendOne(quota, request, first), "duplicate");
  assert.equal(spendOne(quota, request, { ...first, attemptId: "A3" }), "spent");
  assert.equal(quota.remaining, 1);
});

test("R08 retains both aliases and compares request and attempt identity in both memory paths", async () => {
  const tab = createWithdrawTab(4);
  const trace = { action: "lookup_profile", caseId: "C1", site: "VIDEO", source: "https://video.example",
    grant: "G", version: "", requestId: "R1", attemptId: "A1" };
  const a = { ...trace, alias: "a" }, b = { ...trace, alias: "b" };
  for (const memory of [createReadMemory(), tab.results]) {
    memory.add({ ...b, body: 2 });
    memory.add({ ...a, body: 1 });
    assert.equal(memory.find(b)[0].body, 2);
    assert.equal(memory.find(a)[0].body, 1);
    for (const changed of [{ attemptId: "A2" }, { requestId: "R2" }, { candidateRef: "other" }]) {
      const other: ReadTrace = { ...a, ...changed };
      assert.deepEqual(memory.find(other), []);
    }
  }
  await withdrawGrant(tab, "G", {});
  assert.deepEqual(tab.results.find(a), []);
  assert.deepEqual(tab.results.find(b), []);
});

test("D07 verifies the chosen site and R05 distinguishes confirmed failures from unknown ERROR", () => {
  const options = { allowed: ["SOCIAL", "VIDEO"], tried: [], remaining: 1, selected: "VIDEO" };
  const base = { agent: "Planner", start: "Intake", ready: true, budgetAllowed: true, browser: true,
    instructions: "choose", message: "", allowed: options.allowed };
  for (const code of ["EMPTY", "LOOKUP_FAILED", "DENIED", "UNSUPPORTED"]) {
    assert.deepEqual(replanAfterFailure({ ...options, code }), { state: "REPLAN", site: "VIDEO" });
    assert.deepEqual(replanAfterFailure({ ...options, code, tried: ["VIDEO"] }), { state: "STOP", calls: 0 });
    assert.deepEqual(nextAction({ ...base, toolCode: code }), { state: "REPLAN", calls: 0, code });
  }
  assert.deepEqual(nextAction({ ...base, toolCode: "ERROR" }), { state: "INVALID", calls: 0 });
});
