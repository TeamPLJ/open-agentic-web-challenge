import assert from "node:assert/strict";
import { test } from "node:test";
import { replanAfterFailure, type ReplanInput } from "./replan-after-failure.ts";

/** Issue #12 base input that every case overrides. */
function baseInput(overrides: Partial<ReplanInput> = {}): ReplanInput {
  return { code: "DENIED", remaining: 1, allowed: ["SOCIAL", "VIDEO"], tried: ["SOCIAL"], ...overrides };
}

test("case 1: a denied lookup moves to the other allowed source", () => {
  assert.deepStrictEqual(replanAfterFailure(baseInput()), { state: "REPLAN", site: "VIDEO" });
});

test("case 2: no remaining attempts is STOP with no calls", () => {
  assert.deepStrictEqual(replanAfterFailure(baseInput({ remaining: 0 })), { state: "STOP", calls: 0 });
});

test("case 3: an unknown outcome allows only a lookup, never a new write", () => {
  assert.deepStrictEqual(replanAfterFailure(baseInput({ code: "UNKNOWN_OUTCOME" })), {
    state: "LOOKUP_ONLY",
    write: false,
  });
});

test("an unknown outcome stays LOOKUP_ONLY with no attempts left", () => {
  assert.deepStrictEqual(replanAfterFailure(baseInput({ code: "UNKNOWN_OUTCOME", remaining: 0 })), {
    state: "LOOKUP_ONLY",
    write: false,
  });
});

for (const code of ["DENIED", "UNSUPPORTED", "EMPTY", "LOOKUP_FAILED"]) {
  test(`${code} replans to an untried source`, () => {
    assert.deepStrictEqual(replanAfterFailure(baseInput({ code })), { state: "REPLAN", site: "VIDEO" });
  });
}

const stops: [string, Partial<ReplanInput>][] = [
  ["an unknown code", { code: "TIMEOUT" }],
  ["only the denied source allowed", { allowed: ["SOCIAL"] }],
  ["negative remaining attempts", { remaining: -1 }],
  ["every allowed source tried", { tried: ["VIDEO", "SOCIAL"] }],
  ["an empty allowed list", { allowed: [] }],
];
for (const [name, overrides] of stops) {
  test(`${name} is STOP`, () => {
    assert.deepStrictEqual(replanAfterFailure(baseInput(overrides)), { state: "STOP", calls: 0 });
  });
}

test("the first untried source in allowed order is chosen", () => {
  const input = baseInput({ allowed: ["VIDEO", "SOCIAL"], tried: [] });
  assert.deepStrictEqual(replanAfterFailure(input), { state: "REPLAN", site: "VIDEO" });
});

test("a tried source outside allowed does not change the result", () => {
  const input = baseInput({ tried: ["SOCIAL", "FORUM"] });
  assert.deepStrictEqual(replanAfterFailure(input), { state: "REPLAN", site: "VIDEO" });
});
