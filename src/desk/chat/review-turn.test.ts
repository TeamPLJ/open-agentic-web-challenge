import assert from "node:assert/strict";
import test from "node:test";
import { reviewTurn } from "./review-turn.ts";

test("change review can propose a separate withdrawal confirmation only for an offered site", () => {
  const edit = "withdraw:Frame";
  const choice = { fields: [], edit };
  assert.deepEqual(reviewTurn("change", choice, [edit]), { reply: "Withdrawal requires your confirmation.", edit });
  assert.equal(reviewTurn("change", choice, ["withdraw:Weave"]), undefined);
  for (const mixed of [{ ...choice, fields: ["possible"] }, { ...choice, status: true },
    { ...choice, answer: "yes" }, { ...choice, edit: "draft:Frame" }]) {
    assert.equal(reviewTurn("change", mixed, [edit, "draft:Frame"]), undefined);
  }
});
