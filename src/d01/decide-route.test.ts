import assert from "node:assert/strict";
import { test } from "node:test";
import { decideRoute } from "./decide-route.ts";

/** A stand-in for ticket 02 that counts how often a case id is asked for. */
function fakeCaseIds(caseId: string | undefined = "C6") {
  const fake = {
    calls: 0,
    obtain: () => {
      fake.calls += 1;
      return caseId;
    },
  };
  return fake;
}

test("a start signal opens a new consultation with the obtained case id", () => {
  const input = { resume: false, start: true, issued: "C6" };

  assert.deepStrictEqual(decideRoute(input, fakeCaseIds().obtain), { route: "INTAKE", caseId: "C6" });
});

test("without a start signal the desk waits and no case id is obtained", () => {
  const caseIds = fakeCaseIds();

  assert.deepStrictEqual(decideRoute({ start: false }, caseIds.obtain), { route: "WAIT" });
  assert.equal(caseIds.calls, 0);
});

test("missing start and resume count as false", () => {
  const caseIds = fakeCaseIds();

  assert.deepStrictEqual(decideRoute({}, caseIds.obtain), { route: "WAIT" });
  assert.equal(caseIds.calls, 0);
});

test("resume opens the restore route without a case id", () => {
  const caseIds = fakeCaseIds();

  assert.deepStrictEqual(decideRoute({ resume: true }, caseIds.obtain), { route: "RESTORE" });
  assert.equal(caseIds.calls, 0);
});

test("resume wins over start, so no case id is obtained", () => {
  const caseIds = fakeCaseIds();

  assert.deepStrictEqual(decideRoute({ resume: true, start: true }, caseIds.obtain), { route: "RESTORE" });
  assert.equal(caseIds.calls, 0);
});

test("a case id that could not be saved leaves the desk waiting", () => {
  assert.deepStrictEqual(decideRoute({ start: true }, () => undefined), { route: "WAIT" });
});

test("a non-boolean resume or start is an input error, not a route", () => {
  const inputs = [
    { start: "true" },
    { start: 1 },
    { start: null },
    { resume: "false" },
    { resume: true, start: "yes" },
    null,
    "start",
  ];
  for (const input of inputs) {
    const caseIds = fakeCaseIds();

    assert.throws(() => decideRoute(input, caseIds.obtain), TypeError, JSON.stringify(input));
    assert.equal(caseIds.calls, 0);
  }
});

test("deciding a route sends no network request", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());

  for (const input of [{ start: true }, { start: false }, { resume: true }]) {
    decideRoute(input, fakeCaseIds().obtain);
  }

  assert.equal(fetch.mock.callCount(), 0);
});
