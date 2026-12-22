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
