import assert from "node:assert/strict";
import { test } from "node:test";
import { checkEvidence, type MaterialProof } from "./check-evidence.ts";
import { selectDraftTarget } from "../selection/select-draft-target.ts";

const key = ["case", "SOCIAL", "PHOTO", "17"];
const copies = { material: "original", sites: ["SOCIAL"], denied: true, change: "replaced background" };
const account = { site: "SOCIAL", alias: "demo", own: false, allowed: false, takenOver: false };
const claim = { targets: ["PHOTO/18"], exceptions: ["PROFILE/17"], id: "facts", revision: 2, private: true,
  denied: true, change: copies.change, copies, unauthorized: true, identity: "Alex", accounts: [account] };
const publication = { site: "SOCIAL", service: "PHOTO", postId: "17", version: 3, public: true,
  code: "MATCH", alias: "demo", bio: "Official account of Alex." };
const input = { key, version: 3, site: "SOCIAL", caseId: "case", candidate: "ref", person: "adult", claim,
  types: ["NCII", "SYNTHETIC", "IMPERSONATION"], conflict: false, relation: "OTHER", publication };
const proof: MaterialProof = { key, version: 3, candidate: "ref", person: "adult", facts: "facts", revision: 2,
  material: "original", reference: "copy1", basis: "SAME_CONTENT", materialRevision: 1 };
const review={change:copies.change,profile:"official account of [identity]."};
const held = { state: "HOLD" };
const qualified = (...reasons: string[]) => ({ qualified: true, basisFor: "ref", basisVersion: 3, reasons,
  person: "adult", facts: "facts", evidenceVersion: 2 });

test("an independently verified repost can carry the explicitly applicable reasons without editing targets", () => {
  const before = structuredClone(input);
  const all = checkEvidence(input, proof, review);
  assert.deepEqual(all, qualified("NCII", "SYNTHETIC", "IMPERSONATION"));
  assert.deepEqual(input, before);
  assert.deepEqual(checkEvidence({ ...input, types: ["NCII"] }, proof), qualified("NCII"));
  assert.deepEqual(checkEvidence({ ...input, claim: { ...claim, change: "different" } }, proof, review),
    qualified("NCII", "IMPERSONATION"));
  assert.deepEqual(checkEvidence({ ...input, claim: { ...claim, denied: false } }, proof, review),
    qualified("SYNTHETIC", "IMPERSONATION"));
  const draft = selectDraftTarget({ ...input, ...all, type: "NCII", previewRef: "/preview/PHOTO/17/3" });
  assert.ok("purpose" in draft && draft.purpose === "REPORT");
  assert.equal("approved" in draft, false);
  assert.deepEqual(selectDraftTarget({ ...input, ...all, type: "NCII", previewRef: "img_ticket" }), held);
});

test("similarity, assertion in planner data, an old revision or a different post never establish the same material", () => {
  const copy = { ...input, types: ["NCII", "SYNTHETIC"] };
  for (const basis of ["pdq", "sscd", "face", "human_review", "SAME_CONTENT"]) {
    assert.deepEqual(checkEvidence({ ...copy, proof, signal: "PHOTO_SIMILAR", basis, code: "MATCH", claim: { ...claim, proof } }), held);
  }
  for (const change of [{ person: "other" }, { key: ["case", "SOCIAL", "PROFILE", "17"] }, { version: 1 },
    { material: "other" }, { candidate: "a" }, { facts: "next" }, { reference: "" }, { materialRevision: 0 },
    { revision: 1 }, { basis: "pdq" }, { basis: "face" }, { basis: "sscd" }]) {
    assert.deepEqual(checkEvidence(copy, { ...proof, ...change } as MaterialProof), held);
  }
  for (const bad of [undefined, { ...copies, sites: ["VIDEO"] }, { ...copies, material: "another" },
    { ...copies, denied: undefined, change: "unknown" }]) {
    assert.deepEqual(checkEvidence({ ...copy, claim: { ...claim, copies: bad } }, proof), held);
  }
});

test("permitted accounts, explicit exceptions, contradictory facts and private replacements block all reuse", () => {
  for (const change of [{ relation: "AUTHORIZED" }, { conflict: true }, { conflict: undefined },
    { publication: { ...publication, version: 2 } }, { publication: { ...publication, public: false } },
    { claim: { ...claim, exceptions: ["PHOTO/17"] } }, { claim: { ...claim, exceptions: [" PHOTO/17"] } },
    { claim: { ...claim, accounts: [{ ...account, allowed: true }] } },
    { claim: { ...claim, accounts: [account, account] } }, { claim: { ...claim, accounts: [null] } }]) {
    assert.deepEqual(checkEvidence({ ...input, ...change }, proof), held);
  }
});

test("another picture can only support impersonation through explicit account facts and the current bio", () => {
  assert.deepEqual(checkEvidence(input,undefined,review), qualified("IMPERSONATION"));
  for (const change of [{ relation: "COMPROMISED" }, { relation: undefined }, { claim: { ...claim, accounts: [] } },
    { publication: { ...publication, alias: "demo2" } }, { publication: { ...publication, bio: "Not Alex" } },
    { claim: { ...claim, unauthorized: false } }, { claim: { ...claim, accounts: [{ ...account, site: "VIDEO" }] } },
    { claim: { ...claim, accounts: [{ ...account, own: true, takenOver: true }] }, relation: "COMPROMISED" }]) {
    assert.deepEqual(checkEvidence({ ...input, ...change },undefined,review), held);
  }
});
