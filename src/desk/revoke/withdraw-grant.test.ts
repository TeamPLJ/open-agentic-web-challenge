import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { withdrawGrant } from "./withdraw-grant.ts";

/** Issue #21 base input. */
function baseInput(overrides: Record<string, unknown> = {}) {
  return { withdraw: true, grant: "G1", current: "G1", ...overrides };
}

const ENDED = { active: false, cleared: ["answers", "approval", "ref"], cancelSent: false };

test("case 1: withdrawing the current grant ends it", () => {
  assert.deepStrictEqual(withdrawGrant(baseInput()), ENDED);
});

const UNCHANGED = { state: "UNCHANGED" };

test("case 2: without a withdrawal nothing changes", () => {
  assert.deepStrictEqual(withdrawGrant(baseInput({ withdraw: false })), UNCHANGED);
});

test("case 3: a withdrawal of another grant leaves the current one", () => {
  assert.deepStrictEqual(withdrawGrant(baseInput({ current: "G2" })), UNCHANGED);
});

test("unknown extra fields are ignored", () => {
  const extra = { caseId: "C6", active: true, cancelSent: true };
  assert.deepStrictEqual(withdrawGrant(baseInput(extra)), ENDED);
  assert.deepStrictEqual(withdrawGrant(baseInput({ ...extra, current: "G2" })), UNCHANGED);
});

test("changing a result does not change later results", () => {
  const first = withdrawGrant(baseInput());
  assert.ok("cleared" in first);
  first.cleared.reverse();
  first.cleared.splice(1);
  assert.deepStrictEqual(withdrawGrant(baseInput()), ENDED);
});

test("repeated calls give the same result, with no record kept between them", () => {
  const other = baseInput({ grant: "G2", current: "G2" });
  for (const input of [baseInput(), baseInput(), other, baseInput()]) {
    assert.deepStrictEqual(withdrawGrant(input), ENDED);
  }
});

test("the input is left unchanged and no I/O is done, whether the grant ends or not", () => {
  for (const input of [baseInput(), baseInput({ current: "G2" })]) {
    const snapshot = structuredClone(input);
    const calls = recordGlobalIo(() => void withdrawGrant(input));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./withdraw-grant.ts", import.meta.url)), []);
});

test("only the boolean true withdraws", () => {
  for (const withdraw of ["false", "true", 1, null, undefined]) {
    assert.deepStrictEqual(withdrawGrant(baseInput({ withdraw })), UNCHANGED, `withdraw: ${String(withdraw)}`);
  }
  assert.deepStrictEqual(withdrawGrant({ grant: "G1", current: "G1" }), UNCHANGED);
});

test("an unusable grant number ends nothing, even when both match", () => {
  for (const id of ["", "   ", " G1", "G1 ", "G1\n", null, 1, undefined]) {
    const input = baseInput({ grant: id, current: id });
    assert.deepStrictEqual(withdrawGrant(input), UNCHANGED, `grant: ${JSON.stringify(id)}`);
  }
  assert.deepStrictEqual(withdrawGrant({ withdraw: true }), UNCHANGED);
});

test("grant numbers differing only in case are different", () => {
  assert.deepStrictEqual(withdrawGrant(baseInput({ current: "g1" })), UNCHANGED);
});

test("an input that is not an object changes nothing", () => {
  for (const input of [null, undefined, "G1", 1]) {
    assert.deepStrictEqual(withdrawGrant(input), UNCHANGED, `input: ${String(input)}`);
  }
});

test("an input that throws when read changes nothing, without an exception", () => {
  const fail = () => {
    throw new Error("unreadable");
  };
  for (const key of ["withdraw", "grant", "current"]) {
    const input = Object.defineProperty(baseInput(), key, { get: fail });
    assert.deepStrictEqual(withdrawGrant(input), UNCHANGED, `getter: ${key}`);
  }
  assert.deepStrictEqual(withdrawGrant(new Proxy(baseInput(), { get: fail })), UNCHANGED);
  const revoked = Proxy.revocable(baseInput(), {});
  revoked.revoke();
  assert.deepStrictEqual(withdrawGrant(revoked.proxy), UNCHANGED);
});
