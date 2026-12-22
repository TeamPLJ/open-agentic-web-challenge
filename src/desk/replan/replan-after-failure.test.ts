import assert from "node:assert/strict";
import { test } from "node:test";
import { planNextAction } from "../planner/plan-next-action.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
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

test("an input that is not an object is STOP, never a throw", () => {
  for (const input of [null, undefined, "DENIED", 1, []]) {
    assert.deepStrictEqual(replanAfterFailure(input as unknown as ReplanInput), { state: "STOP", calls: 0 }, String(input));
  }
});

test("a missing or wrongly typed field is STOP, never a throw", () => {
  const broken: Record<string, unknown>[] = [
    { code: 1 },
    { code: undefined },
    { remaining: "1" },
    { remaining: 1.5 },
    { remaining: Number.NaN },
    { remaining: Number.POSITIVE_INFINITY },
    { remaining: undefined },
    { allowed: "VIDEO" },
    { allowed: ["VIDEO", 1] },
    { allowed: undefined },
    { tried: "SOCIAL" },
    { tried: [null] },
    { tried: undefined },
  ];
  for (const overrides of broken) {
    const result = replanAfterFailure(baseInput(overrides as Partial<ReplanInput>));
    assert.deepStrictEqual(result, { state: "STOP", calls: 0 }, JSON.stringify(overrides));
  }
});

test("an unknown outcome stays LOOKUP_ONLY when other fields are wrong or missing", () => {
  const inputs: Record<string, unknown>[] = [
    { code: "UNKNOWN_OUTCOME" },
    { code: "UNKNOWN_OUTCOME", remaining: "1", allowed: null, tried: 7 },
  ];
  for (const input of inputs) {
    const result = replanAfterFailure(input as unknown as ReplanInput);
    assert.deepStrictEqual(result, { state: "LOOKUP_ONLY", write: false }, JSON.stringify(input));
  }
});

test("replanning leaves the input unchanged and does no I/O", () => {
  const input = baseInput();
  const snapshot = structuredClone(input);
  const calls = recordGlobalIo(() => void replanAfterFailure(input));
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(input, snapshot);
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./replan-after-failure.ts", import.meta.url)), []);
});

test("after a denial, the replanned site is planned by planNextAction", () => {
  const sites = ["SOCIAL", "VIDEO"];
  const result = replanAfterFailure(baseInput({ allowed: sites }));
  assert.ok(result.state === "REPLAN");
  const plan = planNextAction({
    site: result.site,
    active: true,
    sites,
    available: sites,
    clue: "ACCOUNT",
    alias: "demo",
    purposes: ["ACCOUNT"],
    remaining: 1,
  });
  assert.deepStrictEqual(plan, { site: "VIDEO", purpose: "ACCOUNT", alias: "demo", remaining: 1 });
});
