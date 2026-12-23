import assert from "node:assert/strict";
import { test } from "node:test";
import { discardGrant, type TabGrantState } from "../grants/discard-grant.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { withdrawGrant } from "./withdraw-grant.ts";

/** The D05 grant for reading and reporting on the video site. */
function issued(grant: string, revoked: string[] = []) {
  return issueGrant({
    caseId: "C6",
    sites: ["VIDEO"],
    grant,
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    consents: { lookup: true, report: true },
    revoked,
  });
}

/** The state the tab keeps for one grant, with something in it to discard. */
function held(grant: string): TabGrantState {
  return {
    issued: issued(grant),
    derived: [`draft of ${grant}`],
    answers: [`answer of ${grant}`],
    approvals: [`approval of ${grant}`],
    revoked: [],
  };
}

/** What the caller does: judge against the number read now, and discard only on a discard result. */
function withdraw(tab: TabGrantState, grant: string) {
  const result = withdrawGrant({ withdraw: true, grant, current: tab.issued.grant });
  return { result, tab: "state" in result ? tab : discardGrant(tab) };
}

test("a withdrawn grant is discarded, its number is refused, and withdrawing again is UNCHANGED", () => {
  const first = withdraw(held("G1"), "G1");
  assert.ok("active" in first.result);
  assert.deepStrictEqual(first.tab, {
    issued: { caseId: "", sites: [], grant: "", purposes: [], active: false, requestIds: [] },
    derived: [],
    answers: [],
    approvals: [],
    revoked: ["G1"],
  });

  assert.equal(issued("G1", first.tab.revoked).active, false);

  const second = withdraw(first.tab, "G1");
  assert.deepStrictEqual(second.result, { state: "UNCHANGED" });
});

test("withdrawing one of two grants leaves the other as it was", () => {
  const tabs = [held("G1"), held("G2")];

  const [first, other] = tabs.map((tab) => withdraw(tab, "G1").tab);

  assert.equal(first!.issued.active, false);
  assert.deepStrictEqual(other, held("G2"));
});
