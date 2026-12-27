import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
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

const statusOnly = { statusCheck: true };

test("spec example 7: one STATUS request id on one site is issued with that id", () => {
  assert.deepStrictEqual(
    issueGrant(
      baseInput({
        sites: ["SOCIAL"],
        purposes: ["STATUS"],
        consents: statusOnly,
        requestIds: ["Q1"],
      }),
    ),
    {
      caseId: "C6",
      sites: ["SOCIAL"],
      grant: "G1",
      purposes: ["STATUS"],
      active: true,
      requestIds: ["Q1"],
    },
  );
});

test("spec example 3: two STATUS request ids are rejected", () => {
  const input = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: ["Q1", "Q2"],
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("spec example 4: a null request id list is rejected for STATUS", () => {
  const input = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: null as unknown as unknown[],
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a STATUS grant with no request ids at all is rejected", () => {
  const input = baseInput({ sites: ["SOCIAL"], purposes: ["STATUS"], consents: statusOnly });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a null request id inside the list is rejected for STATUS", () => {
  const input = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: [null],
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a blank or whitespace-only STATUS request id is rejected", () => {
  for (const id of ["", "   "]) {
    const input = baseInput({
      sites: ["SOCIAL"],
      purposes: ["STATUS"],
      consents: statusOnly,
      requestIds: [id],
    });
    assert.deepStrictEqual(issueGrant(input), rejected, JSON.stringify(id));
  }
});

test("a STATUS grant over two sites is rejected: it is issued for one original site only", () => {
  const input = baseInput({
    sites: ["SOCIAL", "VIDEO"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: ["Q1"],
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a status check cannot share a grant with another consented purpose", () => {
  for (const purposes of [["PUBLIC", "STATUS"], ["STATUS", "REPORT"], ["STATUS", "STATUS"]] as const) {
    assert.deepEqual(issueGrant(baseInput({
      sites: ["VIDEO"], purposes: [...purposes], requestIds: ["Q1"],
      consents: { lookup: true, statusCheck: true, report: true },
    })), rejected);
  }
});

test("spec example 6: request ids mixed into a general grant are rejected", () => {
  const input = baseInput({ requestIds: ["Q1"] });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a request id sent with STATUS unconsented is rejected, not issued as a general grant", () => {
  const input = baseInput({
    purposes: ["STATUS", "REPORT"],
    consents: { report: true },
    requestIds: ["Q1"],
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

/** Auto-check scope for the same tab and session, with time values in whole seconds since issuance. */
const sameTabScope = { remaining: 3, nextAt: 15, expires: 60, interval: 10, session: "S1", account: "U1" };

test("spec example 8: a same-tab auto-check with time and count left is issued", () => {
  const input = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: ["Q1"],
    sessionScope: sameTabScope,
    sameTab: true,
    session: "S1",
    account: "U1",
    now: 20,
  });
  assert.equal(issueGrant(input).active, true);
});

test("an auto-check whose expiry has passed (now >= expires) is rejected", () => {
  const input = baseInput({
    sessionScope: sameTabScope,
    sameTab: true,
    session: "S1",
    account: "U1",
    now: 60,
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("an auto-check with no lookups left (remaining 0) is rejected", () => {
  const input = baseInput({
    sessionScope: { ...sameTabScope, remaining: 0 },
    sameTab: true,
    session: "S1",
    account: "U1",
    now: 20,
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a lookup before the next allowed time (now < nextAt) is rejected", () => {
  const input = baseInput({
    sessionScope: { ...sameTabScope, nextAt: 25 },
    sameTab: true,
    session: "S1",
    account: "U1",
    now: 20,
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("an auto-check outside the same tab is rejected", () => {
  const input = baseInput({
    sessionScope: sameTabScope,
    sameTab: false,
    session: "S1",
    account: "U1",
    now: 20,
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("an auto-check from another session is rejected", () => {
  const input = baseInput({
    sessionScope: sameTabScope,
    sameTab: true,
    session: "S2",
    account: "U1",
    now: 20,
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("an auto-check with no time given is rejected, not treated as open", () => {
  const input = baseInput({
    sessionScope: sameTabScope,
    sameTab: true,
    session: "S1",
    account: "U1",
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a STATUS-only grant with no auto-check is valid without any session fields (example 7)", () => {
  const input = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: ["Q1"],
  });
  assert.equal(issueGrant(input).active, true);
});

test("spec example 9: an auto-check for account U1 with the current account U2 is inactive", () => {
  const input = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: ["Q1"],
    sessionScope: { ...sameTabScope, account: "U1" },
    sameTab: true,
    session: "S1",
    account: "U2",
    now: 20,
  });
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("after the account changes, the same grant number is not issued as active", () => {
  const before = baseInput({
    sites: ["SOCIAL"],
    purposes: ["STATUS"],
    consents: statusOnly,
    requestIds: ["Q1"],
    sessionScope: sameTabScope,
    sameTab: true,
    session: "S1",
    account: "U1",
    now: 20,
  });
  assert.equal(issueGrant(before).active, true);
  assert.deepStrictEqual(issueGrant({ ...before, account: "U2" }), rejected);
});

test("an auto-check with no current account given is rejected", () => {
  const input = baseInput({
    sessionScope: sameTabScope,
    sameTab: true,
    session: "S1",
    now: 20,
  });
  assert.equal(input.account, undefined);
  assert.deepStrictEqual(issueGrant(input), rejected);
});

test("a grant number on the revoked list is never issued as active", () => {
  assert.deepStrictEqual(issueGrant(baseInput({ revoked: ["G1"] })), rejected);
});

test("a revoked list that does not name this grant does not block it", () => {
  assert.equal(issueGrant(baseInput({ revoked: ["G0"] })).active, true);
});

test("issuing touches no storage or network global and loads no I/O module", () => {
  const calls = recordGlobalIo(() => {
    issueGrant(baseInput());
    issueGrant(
      baseInput({
        sites: ["SOCIAL"],
        purposes: ["STATUS"],
        consents: statusOnly,
        requestIds: ["Q1"],
        sessionScope: sameTabScope,
        sameTab: true,
        session: "S1",
        account: "U1",
        now: 20,
      }),
    );
  });
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(externalImports(new URL("./issue-grant.ts", import.meta.url)), []);
});

test("the grant carries the current account and session so that reads can be matched to them", () => {
  const grant = issueGrant({
    caseId: "C6", sites: ["VIDEO"], grant: "G1", purposes: ["PUBLIC"],
    consents: { lookup: true }, account: "U1", session: "S1",
  });
  assert.equal(grant.account, "U1");
  assert.equal(grant.session, "S1");
});
