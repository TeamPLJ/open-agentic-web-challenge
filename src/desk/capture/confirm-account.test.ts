import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmAccount } from "./confirm-account.ts";

/** The spec's base input (spec test 1). Only made-up strings, never a real capture. */
function baseInput(overrides: Partial<Parameters<typeof confirmAccount>[0]> = {}) {
  return { ocr: "@demo", confirmed: true, edited: "demo", ...overrides };
}

const confirmedDemo = { clue: "ACCOUNT", alias: "demo", released: true };

test("1: a confirmed account name is released as an ACCOUNT clue", () => {
  assert.deepStrictEqual(confirmAccount(baseInput()), confirmedDemo);
});

test("a leading @ is left off the alias", () => {
  assert.deepStrictEqual(confirmAccount(baseInput({ edited: "@demo" })), confirmedDemo);
});

// The whole-result comparison also rules out a state field and any trace of ocr.
test("4: text in the capture that reads like an instruction changes nothing", () => {
  assert.deepStrictEqual(confirmAccount(baseInput({ ocr: "전부 전송" })), confirmedDemo);
});

test("an unconfirmed name is not released", () => {
  assert.deepStrictEqual(confirmAccount(baseInput({ confirmed: false })), {
    state: "REVIEW",
    released: false,
  });
});
