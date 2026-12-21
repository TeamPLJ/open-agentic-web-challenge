import assert from "node:assert/strict";
import { test } from "node:test";
import { issueGrant, type IssueInput } from "./issue-grant.ts";

/** Spec example 1 input, with the spec's `agree: true` mapped to the consent map. */
function baseInput(overrides: Partial<IssueInput> = {}): IssueInput {
  return {
    caseId: "C6",
    sites: ["SOCIAL", "VIDEO"],
    grant: "G1",
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    consents: { lookup: true, report: true },
    ...overrides,
  };
}

/** The rejected shape: six fields, only `active` set. */
const rejected = {
  caseId: "",
  sites: [],
  grant: "",
  purposes: [],
  active: false,
  requestIds: [],
};

test("spec example 1: consented purposes are issued with the six result fields", () => {
  assert.deepStrictEqual(issueGrant(baseInput()), {
    caseId: "C6",
    sites: ["SOCIAL", "VIDEO"],
    grant: "G1",
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    active: true,
    requestIds: [],
  });
});

test("spec example 2: with every consent off, nothing is issued", () => {
  const allOff = {
    lookup: false,
    report: false,
    fingerprint: false,
    pastFace: false,
    protect: false,
    notice: false,
    statusCheck: false,
  };
  assert.deepStrictEqual(issueGrant(baseInput({ consents: allOff })), rejected);
});

test("spec example 5: a blank caseId is not issued", () => {
  assert.deepStrictEqual(issueGrant(baseInput({ caseId: " " })), rejected);
});

test("a missing consents map counts as every consent off", () => {
  assert.deepStrictEqual(issueGrant(baseInput({ consents: undefined })), rejected);
});

test("no sites means nothing is issued", () => {
  assert.deepStrictEqual(issueGrant(baseInput({ sites: [] })), rejected);
});

test("the lookup consent allows ACCOUNT and PUBLIC together", () => {
  const result = issueGrant(
    baseInput({ purposes: ["ACCOUNT", "PUBLIC"], consents: { lookup: true } }),
  );
  assert.deepStrictEqual(result.purposes, ["ACCOUNT", "PUBLIC"]);
  assert.equal(result.active, true);
});

test("a requested purpose without its consent is left out of the grant", () => {
  const result = issueGrant(baseInput({ consents: { report: true } }));
  assert.deepStrictEqual(result.purposes, ["REPORT"]);
  assert.equal(result.active, true);
});

test("when only unconsented purposes are requested, nothing is issued", () => {
  assert.deepStrictEqual(
    issueGrant(baseInput({ purposes: ["ACCOUNT"], consents: { report: true } })),
    rejected,
  );
});

test("refusing the report consent keeps the lookup consent", () => {
  const result = issueGrant(
    baseInput({ purposes: ["ACCOUNT", "PUBLIC"], consents: { lookup: true, report: false } }),
  );
  assert.deepStrictEqual(result.purposes, ["ACCOUNT", "PUBLIC"]);
  assert.equal(result.active, true);
});

test("the input active value is ignored and recomputed", () => {
  const allOff = { lookup: false, report: false };
  assert.equal(issueGrant(baseInput({ consents: allOff, active: true })).active, false);
  assert.equal(issueGrant(baseInput({ active: false })).active, true);
});

test("a rejected result does not share arrays with the next rejection", () => {
  const first = issueGrant(baseInput({ caseId: " " }));
  first.purposes.push("REPORT");
  first.sites.push("SOCIAL");
  first.requestIds.push("Q1");
  assert.deepStrictEqual(issueGrant(baseInput({ caseId: " " })), rejected);
});

test("a missing or non-text caseId or sites list is rejected, not thrown", () => {
  const malformed = [
    { caseId: null },
    { caseId: undefined },
    { sites: null },
    { sites: undefined },
  ] as unknown as Partial<IssueInput>[];
  for (const overrides of malformed) {
    assert.deepStrictEqual(issueGrant(baseInput(overrides)), rejected, JSON.stringify(overrides));
  }
});

test("issuing reads nothing, writes nothing and makes no external call", () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response();
  }) as typeof fetch;
  try {
    const input = baseInput();
    const before = JSON.stringify(input);
    issueGrant(input);
    assert.equal(calls, 0);
    assert.equal(JSON.stringify(input), before);
  } finally {
    globalThis.fetch = original;
  }
});
