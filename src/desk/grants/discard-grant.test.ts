import assert from "node:assert/strict";
import { test } from "node:test";
import { discardGrant, type TabGrantState } from "./discard-grant.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { issueGrant } from "./issue-grant.ts";

/** A tab that holds an issued grant plus the material derived from it. */
function issuedTab(): TabGrantState {
  return {
    issued: {
      caseId: "C6",
      sites: ["SOCIAL", "VIDEO"],
      grant: "G1",
      purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
      active: true,
      requestIds: [],
    },
    derived: [{ kind: "lookup-result", value: "row-1" }],
    answers: [{ kind: "answer", value: "yes" }],
    approvals: [{ kind: "approval", value: "a-1" }],
    revoked: [],
  };
}

test("discarding a tab clears the grant, derived material, answers and approvals", () => {
  const after = discardGrant(issuedTab());
  assert.equal(after.issued.grant, "");
  assert.equal(after.issued.active, false);
  assert.deepStrictEqual(after.issued.sites, []);
  assert.deepStrictEqual(after.issued.purposes, []);
  assert.deepStrictEqual(after.derived, []);
  assert.deepStrictEqual(after.answers, []);
  assert.deepStrictEqual(after.approvals, []);
});

test("after discard, the same grant never comes back active", () => {
  const after = discardGrant(issuedTab());
  const reissued = issueGrant({
    caseId: "C6",
    sites: ["SOCIAL", "VIDEO"],
    grant: "G1",
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    consents: { lookup: true, report: true },
    revoked: after.revoked,
  });
  assert.equal(reissued.active, false);
  assert.deepStrictEqual(reissued.purposes, []);
});

test("the revoked grant string is remembered for the tab", () => {
  const after = discardGrant(issuedTab());
  assert.deepStrictEqual(after.revoked, ["G1"]);
});

test("discarding an empty tab changes nothing that could issue a grant", () => {
  const empty: TabGrantState = {
    issued: { caseId: "", sites: [], grant: "", purposes: [], active: false, requestIds: [] },
    derived: [],
    answers: [],
    approvals: [],
    revoked: [],
  };
  const after = discardGrant(empty);
  assert.deepStrictEqual(after.revoked, []);
  assert.equal(after.issued.active, false);
});

test("discard does not mutate the state it was given", () => {
  const tab = issuedTab();
  discardGrant(tab);
  assert.equal(tab.issued.grant, "G1");
  assert.equal(tab.issued.active, true);
  assert.equal(tab.derived.length, 1);
});

test("discarding touches no storage or network global and loads no I/O module", () => {
  const calls = recordGlobalIo(() => {
    discardGrant(issuedTab());
  });
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(externalImports(new URL("./discard-grant.ts", import.meta.url)), []);
});
