import assert from "node:assert/strict";
import { test } from "node:test";
import { discardGrant } from "../grants/discard-grant.ts";
import { issueGrant } from "../grants/issue-grant.ts";
import { shareAnswers } from "../questions/share-answers.ts";
import { selectDraftTarget } from "../selection/select-draft-target.ts";
import { approveDraft } from "./approve-draft.ts";

/** The D05 grant for reading and reporting on the video site. */
function issued() {
  return issueGrant({
    caseId: "C6",
    sites: ["VIDEO"],
    grant: "G1",
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    consents: { lookup: true, report: true },
  });
}

/** The D10 draft target of video 51, looked up in this version of the post. */
function draftTarget(version: number) {
  const draft = selectDraftTarget({
    key: ["C6", "VIDEO", "VIDEO", "51"],
    candidate: "A1",
    version,
    previewRef: `/preview/VIDEO/51/${version}`,
    type: "NCII",
    reasons: ["NCII"],
    qualified: true,
    basisVersion: version,
    basisFor: "A1",
    person: "U1",
    facts: "E1",
    evidenceVersion: 1,
  });
  assert.ok(!("state" in draft));
  return draft;
}

/** The D11 row of a draft target, with what the caller adds to it before D11. */
function sharedRow(draft: ReturnType<typeof draftTarget>) {
  const added = {
    target: `${draft.service}/${draft.postId}`,
    common: ["capacity"],
    local: ["timeRange"],
    answers: { capacity: "SELF", timeRange: "0:00-0:10" },
  };
  const result = shareAnswers({ targets: [{ ...draft, ...added }] });
  assert.ok("targets" in result);
  return result.targets[0]!;
}

/**
 * The grant record, binding and body the tab holds for what it shows the user.
 * `account`, `origin`, `session` and `action` come from the tab itself. The body
 * and its `requestId` are written by hand, as P07 has no code yet.
 */
function shown(version: number) {
  const grantRecord = issued();
  const draft = draftTarget(version);
  const row = sharedRow(draft);
  const binding = {
    reason: row.type,
    caseId: draft.caseId,
    site: draft.site,
    account: "U1",
    origin: "video.example",
    session: "S1",
    grant: grantRecord.grant,
    purpose: draft.purpose,
    action: "report",
    target: row.target,
    version: draft.version,
    answerVersion: row.answerVersion,
  };
  const body = { postId: draft.postId, formId: "Y1", category: row.type, requestId: "QV1" };
  return { grantRecord, binding, body };
}

/** The input once the user has approved what was shown, with the post version read again. */
function approved(context: ReturnType<typeof shown>, postVersion: number) {
  return { ...context, postVersion, restored: false, approved: true, active: true, sent: false };
}

test("a report carried from D05 through D10 and D11 gets a one-time approval", () => {
  assert.deepStrictEqual(approveDraft(approved(shown(1), 1)), {
    once: true,
    binding: {
      reason: "NCII",
      caseId: "C6",
      site: "VIDEO",
      account: "U1",
      origin: "video.example",
      session: "S1",
      grant: "G1",
      purpose: "REPORT",
      action: "report",
      target: "VIDEO/51",
      version: 1,
      answerVersion: 1,
    },
    body: { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1" },
  });
});

const STOP = { state: "STOP", calls: 0 };

test("after the post version rises, the approval context made before it is STOP", () => {
  const before = shown(1);
  // The same post looked up again, now in version 2.
  const { version } = draftTarget(2);
  assert.deepStrictEqual(approveDraft(approved(before, version)), STOP);
});

test("the empty record of a discarded grant is STOP", () => {
  const before = shown(1);
  const tab = { issued: before.grantRecord, derived: [], answers: [], approvals: [], revoked: [] };
  const { issued: grantRecord } = discardGrant(tab);
  assert.deepStrictEqual(approveDraft(approved({ ...before, grantRecord }, 1)), STOP);
});
