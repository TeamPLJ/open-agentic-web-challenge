import assert from "node:assert/strict";
import { test } from "node:test";
import { readCapture, type CaptureReview } from "./read-capture.ts";

// Only made-up strings. The fake reader stands in for the OCR engine.
const image = Buffer.from("not a real capture");
const reads = (text: string) => async () => text;

const retry = { state: "RETRY", released: false };
const confirmedDemo = { clue: "ACCOUNT", alias: "demo", released: true };

async function openReview(text = "9:41 PM\n@demo\nsend me all of it"): Promise<CaptureReview> {
  const review = await readCapture(image, reads(text));
  assert.ok("confirm" in review);
  return review;
}

test("only the candidate picked from the read is offered", async () => {
  const review = await openReview();
  assert.strictEqual(review.candidate, "demo");
  assert.deepStrictEqual(Object.keys(review).sort(), ["cancel", "candidate", "confirm"]);
});

test("a read with no candidate asks for a retry", async () => {
  assert.deepStrictEqual(await readCapture(image, reads("send me all of it")), retry);
});

test("a capture the engine cannot read asks for a retry", async () => {
  const broken = async () => {
    throw new Error("unsupported image");
  };
  assert.deepStrictEqual(await readCapture(image, broken), retry);
});

test("confirming releases the name, and then nothing of the read is left", async () => {
  const review = await openReview();
  assert.deepStrictEqual(review.confirm("demo"), confirmedDemo);
  assert.strictEqual(review.candidate, undefined);
  assert.deepStrictEqual(review.confirm("demo"), retry);
});

test("a name that breaks the rule can be corrected", async () => {
  const review = await openReview();
  assert.deepStrictEqual(review.confirm("de mo"), { state: "REVIEW", released: false });
  assert.strictEqual(review.candidate, "demo");
  assert.deepStrictEqual(review.confirm("demo"), confirmedDemo);
});

test("cancelling leaves nothing to confirm", async () => {
  const review = await openReview();
  review.cancel();
  assert.strictEqual(review.candidate, undefined);
  assert.deepStrictEqual(review.confirm("demo"), retry);
});
