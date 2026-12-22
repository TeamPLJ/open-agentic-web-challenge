import assert from "node:assert/strict";
import { test } from "node:test";
import { dedupCandidate, type Row } from "../candidates/dedup-candidate.ts";
import { checkEvidence } from "../evidence/check-evidence.ts";
import { updateCard } from "./update-card.ts";

/** Looks up profile post 17 in `version` and gives it its candidate number, as D08's caller does. */
function lookUpProfile(version: number, rows: Row[] = []) {
  const post = { site: "SOCIAL", service: "PROFILE", postId: "17", version, code: "MATCH" };
  const result = dedupCandidate({ caseId: "C6", active: true, post, rows, issued: "A1" });
  assert.ok("key" in result);
  return result;
}

/** D09's result for that lookup: its statement and the publication in the same version. */
function judge({ key, candidate, version }: Row, statement: Record<string, unknown> = {}) {
  return checkEvidence({
    key,
    candidate,
    version,
    caseId: "C6",
    site: "SOCIAL",
    person: "U1",
    claim: { id: "E1", targets: ["PROFILE/17"], denied: true, private: true, revision: 1, ...statement },
    publication: { service: "PROFILE", postId: "17", version },
  });
}

/** The report of one candidate D08 gave, with the D09 result kept for it. */
function report({ key, candidate, version }: Row, decision: unknown) {
  return updateCard({ caseId: "C6", entries: [], assessments: [{ key, candidate, version, decision }] });
}

/** The report expected of profile post 17 alone, nothing sent. */
function expected(outcome: string, reasonCode: string) {
  const items = [{ target: "PROFILE/17", outcome, reasonCode }];
  return { report: { counts: { [outcome]: 1 }, items, receipts: [] }, deletionVerified: false };
}

test("a candidate from D08 with enough evidence from D09 is reported ready", () => {
  const found = lookUpProfile(2);
  assert.deepStrictEqual(report(found, judge(found)), expected("READY", "EVIDENCE_CHECKED"));
});

test("a candidate D09 holds is reported held for lack of evidence", () => {
  const found = lookUpProfile(2);
  const decision = judge(found, { private: false });
  assert.deepStrictEqual(report(found, decision), expected("HELD", "INSUFFICIENT_EVIDENCE"));
});

test("a D09 result from before the post version rose is not reported", () => {
  const { review: _review, ...row } = lookUpProfile(2);
  const earlier = judge(row);
  const found = lookUpProfile(3, [row]);
  assert.deepStrictEqual(report(found, earlier), { state: "INVALID" });
  // Judged again in the new version, the same candidate is reported.
  assert.deepStrictEqual(report(found, judge(found)), expected("READY", "EVIDENCE_CHECKED"));
});
