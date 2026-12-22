import assert from "node:assert/strict";
import { test } from "node:test";
import { issueGrant } from "../grants/issue-grant.ts";
import { restoreCaseFile, type CaseFile } from "./case-file.ts";

/** Two attempted reports, one on each site. */
const file: CaseFile = {
  version: 1,
  caseId: "C6",
  requests: [
    { site: "SOCIAL", requestId: "R-SOCIAL-1" },
    { site: "VIDEO", requestId: "R-VIDEO-2" },
  ],
};

function restored() {
  const result = restoreCaseFile({ file });
  assert.ok("requests" in result, "the case file is restored");
  return result;
}

test("restoring a case file gives no grant and no calls", () => {
  assert.deepStrictEqual(restored(), {
    caseId: "C6",
    requests: file.requests,
    active: false,
    remaining: 0,
    restored: true,
  });
});

test("one restored pair gets a STATUS grant for that site and request number only", () => {
  const { caseId, requests } = restored();
  const chosen = requests[1];

  // The conversion to one `sites` and one `requestIds` value is the caller's part.
  const grant = issueGrant({
    caseId,
    sites: [chosen.site],
    requestIds: [chosen.requestId],
    grant: "G2",
    purposes: ["STATUS"],
    consents: { statusCheck: true },
  });

  assert.deepStrictEqual(grant, {
    caseId: "C6",
    sites: ["VIDEO"],
    grant: "G2",
    purposes: ["STATUS"],
    active: true,
    requestIds: ["R-VIDEO-2"],
  });
});
