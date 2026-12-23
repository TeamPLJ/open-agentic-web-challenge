import assert from "node:assert/strict";
import { test } from "node:test";
import { REJECT_CODES } from "../../desk/card/entry.ts";
import { accept } from "../../platform/inbox/index.ts";
import { REFUSED_CODES, refused } from "../../platform/receipts.ts";
import { judgeWriteOutcome } from "./judge-write-outcome.ts";

const attempt = { caseId: "C6", site: "VIDEO", account: "U1", purpose: "REPORT", target: "VIDEO/51", requestId: "QV1" };

const judge = (response: unknown) =>
  judgeWriteOutcome({ attempt, site: "VIDEO", requestId: "QV1", attempted: true, response });

const rejected = (code: string) => ({
  state: "REJECTED", code, requests: [{ site: "VIDEO", requestId: "QV1" }], write: false,
});

test("the desk takes exactly the codes the sites refuse a write with", () => {
  assert.deepStrictEqual([...REJECT_CODES].sort(), [...REFUSED_CODES].sort());
});

for (const code of REFUSED_CODES) {
  test(`a site's ${code} refusal is judged REJECTED as it arrives`, () => {
    assert.deepStrictEqual(judge(refused(code)), rejected(code));
  });
}

test("a report the inbox refuses reaches the desk as an explicit rejection", () => {
  const body = { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" };
  const input = { verified: true, site: "VIDEO", account: "U1", body, previous: null, pendingTargets: [], rows: [] };

  assert.deepStrictEqual(judge(accept(input, () => "RV1")), rejected("NOT_FOUND"));
});
