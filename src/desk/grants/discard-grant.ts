import type { Grant } from "./issue-grant.ts";

/**
 * The tab's grant state held in tab memory only. `revoked` keeps the discarded
 * grant numbers so that issuance can refuse them later.
 */
export type TabGrantState = {
  issued: Grant;
  derived: unknown[];
  answers: unknown[];
  approvals: unknown[];
  revoked: string[];
};

/**
 * The D05 discard seam. Called on withdrawal, tab close, and account change.
 * Pure: it reads and writes nothing and makes no external call. It returns a new
 * state; the input is not mutated.
 */
export function discardGrant(state: TabGrantState): TabGrantState {
  const revoked = [...state.revoked];
  if (state.issued.grant !== "" && !revoked.includes(state.issued.grant)) {
    revoked.push(state.issued.grant);
  }
  return {
    issued: { caseId: "", sites: [], grant: "", purposes: [], active: false, requestIds: [] },
    derived: [],
    answers: [],
    approvals: [],
    revoked,
  };
}
