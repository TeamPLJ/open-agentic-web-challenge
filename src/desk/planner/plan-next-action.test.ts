import assert from "node:assert/strict";
import { test } from "node:test";
import { planNextAction, type PlanInput } from "./plan-next-action.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";

/** Issue #11 case 1: the normal input every other case overrides. */
function baseInput(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    site: "VIDEO",
    active: true,
    sites: ["SOCIAL", "VIDEO"],
    available: ["SOCIAL", "VIDEO"],
    clue: "ACCOUNT",
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    remaining: 5,
    ...overrides,
  };
}

test("case 1: an ACCOUNT clue plans lookup_profile without inventing an alias", () => {
  const plan = planNextAction(baseInput());
  assert.deepStrictEqual(plan, { site: "VIDEO", action: "lookup_profile", remaining: 5 });
  assert.equal("alias" in plan, false);
});

test("case 6: the confirmed alias is passed along", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ alias: "demo" })), {
    alias: "demo",
    action: "lookup_profile",
    site: "VIDEO",
    remaining: 5,
  });
});

test("case 7: a URL clue plans get_post_public with service and postId", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ clue: "URL", service: "VIDEO", postId: "51" })), {
    action: "get_post_public",
    service: "VIDEO",
    postId: "51",
    site: "VIDEO",
    remaining: 5,
  });
});

test("a URL clue without service or postId carries no default for them", () => {
  const plan = planNextAction(baseInput({ clue: "URL" }));
  assert.deepStrictEqual(plan, { site: "VIDEO", action: "get_post_public", remaining: 5 });
});

test("case 2: no remaining attempts is OVER_BUDGET", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ remaining: 0 })), { state: "OVER_BUDGET" });
});

test("case 3: an inactive grant is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ active: false })), { state: "REPLAN" });
});

test("no remaining attempts wins over an inactive grant", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ remaining: 0, active: false })), { state: "OVER_BUDGET" });
});

test("a site outside the granted sites is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ sites: ["SOCIAL"] })), { state: "REPLAN" });
});

test("a site outside the available sites is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ available: ["SOCIAL"] })), { state: "REPLAN" });
});

test("planning leaves the input unchanged and does no I/O", () => {
  const input = baseInput({ alias: "demo" });
  const snapshot = structuredClone(input);
  const calls = recordGlobalIo(() => void planNextAction(input));
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(input, snapshot);
  assert.equal(input.remaining, 5);
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./plan-next-action.ts", import.meta.url)), []);
});

test("a clue whose purpose was not granted is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ purposes: ["PUBLIC"] })), { state: "REPLAN" });
  assert.deepStrictEqual(planNextAction(baseInput({ clue: "URL", purposes: ["ACCOUNT"] })), { state: "REPLAN" });
});

test("a clue without a rule is REPLAN, including submit_hash", () => {
  for (const clue of ["submit_hash", "PHONE", "", "toString", "__proto__"]) {
    const plan = planNextAction(baseInput({ clue, purposes: ["ACCOUNT", "PUBLIC", "HASH"] }));
    assert.deepStrictEqual(plan, { state: "REPLAN" }, clue);
  }
});

test("malformed input is REPLAN, never a throw", () => {
  const broken: Record<string, unknown>[] = [
    { site: 1 },
    { active: "true" },
    { sites: "VIDEO" },
    { available: undefined },
    { clue: null },
    { purposes: "ACCOUNT" },
    { remaining: "5" },
    { remaining: 1.5 },
    { remaining: Number.NaN },
    { remaining: undefined },
    { alias: 7 },
    { clue: "URL", service: 1 },
    { clue: "URL", postId: 51 },
  ];
  for (const overrides of broken) {
    const plan = planNextAction(baseInput(overrides as Partial<PlanInput>));
    assert.deepStrictEqual(plan, { state: "REPLAN" }, JSON.stringify(overrides));
  }
  for (const input of [null, undefined, "VIDEO", []]) {
    assert.deepStrictEqual(planNextAction(input as unknown as PlanInput), { state: "REPLAN" });
  }
});

const pastInput = (overrides: Partial<PlanInput> = {}) =>
  baseInput({ clue: "PAST", purposes: ["FACE_PAST"], ...overrides });

test("case 4: a PAST clue that is not ready is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(pastInput({ ready: false })), { state: "REPLAN" });
});

test("case 5: a URL clue is planned even when the face match is not ready", () => {
  assert.deepStrictEqual(planNextAction(baseInput({ clue: "URL", ready: false })), {
    site: "VIDEO",
    action: "get_post_public",
    remaining: 5,
  });
});

test("a ready PAST clue plans match_past without a ref", () => {
  const input = { ...pastInput({ ready: true }), ref: "R1", alias: "demo", service: "VIDEO", postId: "51" };
  assert.deepStrictEqual(planNextAction(input), { site: "VIDEO", action: "match_past", remaining: 5 });
});

test("a PAST clue needs ready to be exactly true", () => {
  for (const ready of [undefined, "true", 1, null]) {
    const plan = planNextAction(pastInput({ ready: ready as unknown as boolean }));
    assert.deepStrictEqual(plan, { state: "REPLAN" }, String(ready));
  }
});

test("a ready PAST clue without the FACE_PAST purpose is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(pastInput({ ready: true, purposes: ["PUBLIC"] })), { state: "REPLAN" });
});

/** Issue #11 cases 8 and 9: the one candidate that was already looked up. */
function candidateInput(overrides: Partial<PlanInput> = {}): PlanInput {
  return baseInput({
    clue: "URL",
    caseId: "C6",
    candidateRef: "A51",
    candidates: [{ candidate: "A51", key: ["C6", "VIDEO", "VIDEO", "51"], version: 1 }],
    ...overrides,
  });
}

test("case 8: a listed candidateRef takes service and postId from its key", () => {
  const expected = { site: "VIDEO", action: "get_post_public", service: "VIDEO", postId: "51", remaining: 5 };
  assert.deepStrictEqual(planNextAction(candidateInput()), expected);
  assert.deepStrictEqual(planNextAction(candidateInput({ service: "PHOTO", postId: "99" })), expected);
});

test("case 9: a candidateRef outside the list is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(candidateInput({ candidateRef: "A99" })), { state: "REPLAN" });
});

test("a candidate of another case or site is REPLAN", () => {
  assert.deepStrictEqual(planNextAction(candidateInput({ caseId: "C7" })), { state: "REPLAN" });
  assert.deepStrictEqual(planNextAction(candidateInput({ site: "SOCIAL" })), { state: "REPLAN" });
});

test("a candidateRef that cannot be checked is REPLAN", () => {
  const broken: Record<string, unknown>[] = [
    { candidates: undefined },
    { candidates: "A51" },
    { candidates: [null] },
    { candidates: [{ candidate: "A51" }] },
    { candidates: [{ candidate: "A51", key: ["C6", "VIDEO", "VIDEO"] }] },
    { candidates: [{ candidate: "A51", key: ["C6", "VIDEO", "VIDEO", 51] }] },
    { caseId: undefined },
    { candidateRef: 51 },
  ];
  for (const overrides of broken) {
    const plan = planNextAction(candidateInput(overrides as Partial<PlanInput>));
    assert.deepStrictEqual(plan, { state: "REPLAN" }, JSON.stringify(overrides));
  }
});
