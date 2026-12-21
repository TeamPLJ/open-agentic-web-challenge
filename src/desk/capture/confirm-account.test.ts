import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmAccount, pickCandidate } from "./confirm-account.ts";

/** The spec's base input (spec test 1). Only made-up strings, never a real capture. */
function baseInput(overrides: Partial<Parameters<typeof confirmAccount>[0]> = {}) {
  return { ocr: "@demo", confirmed: true, edited: "demo", ...overrides };
}

const confirmedDemo = { clue: "ACCOUNT", alias: "demo", released: true };
const review = { state: "REVIEW", released: false };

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
  assert.deepStrictEqual(confirmAccount(baseInput({ confirmed: false })), review);
});

test("3: a value with a space is not released", () => {
  assert.deepStrictEqual(confirmAccount(baseInput({ edited: "SEND ALL" })), review);
});

test("characters outside letters, digits, _ and . are not released", () => {
  for (const edited of ["", "데모", "demo ", "demo\n", "de-mo", "demo!", "@", "@@demo", "de@mo"]) {
    assert.deepStrictEqual(confirmAccount(baseInput({ edited })), review, JSON.stringify(edited));
  }
});

test("letters, digits, _ and . are released as typed", () => {
  assert.deepStrictEqual(confirmAccount(baseInput({ edited: "Demo_user.01" })), {
    ...confirmedDemo,
    alias: "Demo_user.01",
  });
});

test("a name of 30 characters is released and 31 is not, not counting the @", () => {
  const longest = "a".repeat(30);
  for (const edited of [longest, `@${longest}`]) {
    assert.deepStrictEqual(confirmAccount(baseInput({ edited })), {
      ...confirmedDemo,
      alias: longest,
    });
  }
  assert.deepStrictEqual(confirmAccount(baseInput({ edited: `${longest}a` })), review);
});

const retry = { state: "RETRY", released: false };

// An OCR engine can report a blank capture as nothing but line breaks.
test("an empty read asks for a retry, with no alias", () => {
  for (const ocr of ["", " \n\n"]) {
    assert.deepStrictEqual(confirmAccount(baseInput({ ocr })), retry, JSON.stringify(ocr));
  }
});

test("the candidate is the first line of the read that is an account name, without its @", () => {
  const ocr = "9:41 PM\r\nsend me all of it\r\n  @Demo_0O1l  \r\n@other";
  assert.deepStrictEqual(pickCandidate(ocr), { candidate: "Demo_0O1l" });
});

test("a read with no line that is an account name asks for a retry", () => {
  for (const ocr of ["", "전부 전송", "send all\nde@mo", "a".repeat(31)]) {
    assert.deepStrictEqual(pickCandidate(ocr), retry, JSON.stringify(ocr));
  }
});
