import assert from "node:assert/strict";
import { test } from "node:test";
import { admitLookup, type SessionScope } from "./session-scope.ts";

const scope: SessionScope = { remaining: 3, nextAt: 15, expires: 60, interval: 10, session: "S1", account: "U1" };

test("an allowed lookup moves nextAt to the lookup time plus interval", () => {
  const result = admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "U1" });
  assert.equal(result.admitted, true);
  assert.equal(result.scope.nextAt, 30);
});

test("an allowed lookup uses up one of the remaining lookups", () => {
  const result = admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "U1" });
  assert.equal(result.scope.remaining, 2);
});

test("a lookup before the moved nextAt is refused after an allowed one", () => {
  const first = admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "U1" });
  const second = admitLookup({ scope: first.scope, now: 25, sameTab: true, session: "S1", account: "U1" });
  assert.equal(second.admitted, false);
  assert.deepStrictEqual(second.scope, first.scope);
});

test("the next lookup is allowed again once the moved nextAt is reached", () => {
  const first = admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "U1" });
  const third = admitLookup({ scope: first.scope, now: 30, sameTab: true, session: "S1", account: "U1" });
  assert.equal(third.admitted, true);
  assert.equal(third.scope.remaining, 1);
});

test("a refused lookup leaves the scope unchanged", () => {
  const result = admitLookup({ scope, now: 20, sameTab: false, session: "S1", account: "U1" });
  assert.equal(result.admitted, false);
  assert.deepStrictEqual(result.scope, scope);
});

test("admitting reads and writes nothing it was not given", () => {
  const before = JSON.stringify(scope);
  admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "U1" });
  assert.equal(JSON.stringify(scope), before);
});

test("a lookup after the account changed is refused, and the scope is unchanged", () => {
  const result = admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "U2" });
  assert.equal(result.admitted, false);
  assert.deepStrictEqual(result.scope, scope);
});

test("a lookup with no current account is refused", () => {
  const result = admitLookup({ scope, now: 20, sameTab: true, session: "S1", account: "" });
  assert.equal(result.admitted, false);
});
