import assert from "node:assert/strict";
import test from "node:test";
import { currentReviewOrder, reviewTurn } from "./review-turn.ts";
import { publicAgent } from "./run-agent.ts";
import type { Procedure } from "./procedure.ts";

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

const options = ["draft:Weave", "draft:Frame:SYNTHETIC"] as const;
const weave = { site: "Weave" as const, checked: 5, possible: 2, held: 0 };
const frame = { site: "Frame" as const, checked: 4, possible: 1, held: 1 };
const results = { checked: 9, possible: 3, held: 1, representativeOnly: true, sites: [weave, frame] };
const order = { reviewSites: ["Weave", "Frame"], reviewRefs: [1, 0] };
const mixed = { ...order, site: "Weave", fields: ["checked", "possible", "held"] };

test("a redundant first-site count selector preserves the order and the original review references", async () => {
  const agent = publicAgent({
    start: "Intake", plannerInstructions: "Planner", delegate: () => true,
    allowedPeers: () => [], accepts: () => false,
  });
  const prior = "Put the recent items first.", message = "Review one service after the other.";
  const ask = async (plan: object, procedure: Procedure = "matches") => {
    const responses = [{ delegate: "Planner", intent: "Order reviews.", reviewMode: "ORDER" }, plan];
    const selections: string[][] = [];
    const answer = await agent({ agent: "Intake", message }, {
      signal: new AbortController().signal, procedure, options, result: results, activeReview: [prior],
      callModel: async () => ({ reply: JSON.stringify(responses.shift()) }),
      onReviewSelection: rows => selections.push([...rows]),
    });
    return { answer, selections };
  };
  const canonical = await ask(order);
  assert.deepEqual(canonical.selections, [[prior, message]]);
  assert.deepEqual(canonical.answer, { reviewSites: order.reviewSites,
    reply: "I suggest reviewing Weave first, then Frame. Each site needs separate permission to prepare drafts." });
  assert.deepEqual(await ask(mixed), canonical);
  const reverse = { reviewSites: ["Frame", "Weave"], reviewRefs: [0] };
  assert.deepEqual(await ask({ ...mixed, ...reverse, site: "Frame" }), await ask(reverse));
  const stop = { state: "STOP", calls: 0 };
  for (const reviewRefs of [[], [1], [0, 0], [2, 0], ["1", 0]])
    assert.deepEqual((await ask({ ...mixed, reviewRefs })).answer, stop);
  for (const step of ["change", "progress", "paused", "approval", "delivery"] as const)
    assert.deepEqual((await ask(mixed, step)).answer, stop);
});

test("counter echoes cannot select other targets, mix decisions or bypass unavailable review controls", () => {
  assert.deepEqual(currentReviewOrder(mixed, options, results), order);
  const counters = { site: mixed.site, fields: mixed.fields };
  assert.equal(currentReviewOrder(counters, options, results), undefined);
  assert.match(reviewTurn("matches", counters, options, results)!.reply, /^Weave — Checked: 5 · Possible matches: 2/);
  for (const extra of [
    { site: "Frame" }, { site: "Elsewhere" }, { reviewSites: ["Frame", "Weave"] }, { reviewSites: ["Weave"] },
    { reviewSites: ["Weave", "Weave"] }, { reviewSites: ["Weave", "Elsewhere"] },
    { fields: [] }, { fields: ["held"] }, { fields: ["possible", "possible"] }, { fields: ["possible", "other"] },
    { kind: "verified" }, { kind: "discussion", reply: "Start here." }, { reasons: [] }, { status: true },
    { question: "Which site?" }, { reviewOnly: ["PHOTO"] }, { edit: "draft:Weave" }, { grant: true },
    { actions: [] }, { answer: "Yes" }, { possible: 99 },
  ]) assert.equal(currentReviewOrder({ ...mixed, ...extra }, options, results), undefined);
  for (const sites of [[weave], [weave, frame, frame], [{ ...weave, earlier: true }, frame],
    [weave, { ...frame, possible: 0 }], [weave, { ...frame, photo: "withdrawn" as const }]])
    assert.equal(currentReviewOrder(mixed, options, { ...results, sites }), undefined);
  for (const available of [[], ["draft:Frame"], ["draft:Weave", "renewPhoto:Frame"]] as const)
    assert.equal(currentReviewOrder(mixed, available, results), undefined);
});
