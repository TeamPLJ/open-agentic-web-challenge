import assert from "node:assert/strict";
import { test } from "node:test";
import { approveDraft } from "./approve-draft.ts";

/** The grant record of issue #17's base input. */
function grantRecord(overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    sites: ["SOCIAL", "VIDEO"],
    grant: "G1",
    purposes: ["ACCOUNT", "PUBLIC", "REPORT"],
    active: true,
    requestIds: [],
    ...overrides,
  };
}

function body(overrides: Record<string, unknown> = {}) {
  return { postId: "51", formId: "Y1", category: "NCII", requestId: "QV1", ...overrides };
}

function binding(overrides: Record<string, unknown> = {}) {
  return {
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
    ...overrides,
  };
}

/** Issue #17 base input. */
function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    grantRecord: grantRecord(),
    postVersion: 1,
    restored: false,
    body: body(),
    binding: binding(),
    approved: true,
    active: true,
    sent: false,
    ...overrides,
  };
}

test("case 1: the report the user approved gets a one-time approval", () => {
  assert.deepStrictEqual(approveDraft(baseInput()), { once: true, binding: binding(), body: body() });
});

const STOP = { state: "STOP", calls: 0 };

/** One STOP test for each entry: the base input with these values replaced. */
function stops(cases: [string, Record<string, unknown>][]) {
  for (const [name, overrides] of cases) {
    test(name, () => {
      assert.deepStrictEqual(approveDraft(baseInput(overrides)), STOP);
    });
  }
}

stops([
  ["case 2: a draft the user did not approve is STOP", { approved: false }],
  ["case 3: a report already sent is STOP", { sent: true }],
  ["case 14: a restored tab is STOP", { restored: true }],
  ["a grant no longer in force is STOP", { active: false }],
  ["approved as the string \"false\" is STOP", { approved: "false" }],
  ["approved as 1 is STOP", { approved: 1 }],
  ["active as \"true\" is STOP", { active: "true" }],
  ["sent null is STOP", { sent: null }],
  ["no sent is STOP", { sent: undefined }],
  ["restored as 0 is STOP", { restored: 0 }],
]);

for (const input of [undefined, null, "C6", 6, true, []]) {
  test(`the input ${JSON.stringify(input) ?? "undefined"} is STOP`, () => {
    assert.deepStrictEqual(approveDraft(input), STOP);
  });
}

stops([
  ["case 7: a grant for status checks only is STOP", {
    grantRecord: grantRecord({ sites: ["VIDEO"], grant: "G2", purposes: ["STATUS"], requestIds: ["QV1"] }),
    binding: binding({ grant: "G2" }),
  }],
  ["case 8: a grant of another case is STOP", { grantRecord: grantRecord({ caseId: "C7" }) }],
  ["case 9: a grant without the site is STOP", { grantRecord: grantRecord({ sites: ["SOCIAL"] }) }],
  ["case 10: a grant for reading only is STOP", { grantRecord: grantRecord({ purposes: ["PUBLIC"] }) }],
  ["case 11: a withdrawn grant is STOP", { grantRecord: grantRecord({ active: false }) }],
  ["case 12: no grant record is STOP", { grantRecord: null }],
  ["another grant number alone is STOP", { grantRecord: grantRecord({ grant: "G2" }) }],
  ["request ids alone are STOP", { grantRecord: grantRecord({ requestIds: ["QV1"] }) }],
  ["STATUS beside REPORT is STOP", { grantRecord: grantRecord({ purposes: ["REPORT", "STATUS"] }) }],
  ["a grant active as \"true\" is STOP", { grantRecord: grantRecord({ active: "true" }) }],
  ["sites as a string that holds the site is STOP", { grantRecord: grantRecord({ sites: "SOCIAL,VIDEO" }) }],
  ["purposes as a string that holds the purpose is STOP", { grantRecord: grantRecord({ purposes: "REPORT" }) }],
  ["requestIds as an empty string is STOP", { grantRecord: grantRecord({ requestIds: "" }) }],
  ["no requestIds is STOP", { grantRecord: grantRecord({ requestIds: undefined }) }],
]);

test("a grant record with more fields than D12 reads still approves", () => {
  const input = baseInput({ grantRecord: grantRecord({ issuedAt: 1 }), review: true });
  assert.deepStrictEqual(approveDraft(input), { once: true, binding: binding(), body: body() });
});

stops([
  ["case 13: a post version other than the approved one is STOP", { postVersion: 2 }],
  ["case 16: the origin of the other site is STOP", { binding: binding({ origin: "social.example" }) }],
  ["an origin with a scheme is STOP", { binding: binding({ origin: "https://video.example" }) }],
  [
    "an unknown site is STOP even when the grant lists it",
    { grantRecord: grantRecord({ sites: ["FORUM"] }), binding: binding({ site: "FORUM", origin: undefined }) },
  ],
  ["another action is STOP", { binding: binding({ action: "submit_hash" }) }],
  [
    "another purpose is STOP even when the grant holds it",
    { grantRecord: grantRecord({ purposes: ["HASH"] }), binding: binding({ purpose: "HASH" }) },
  ],
  ["no binding is STOP", { binding: undefined }],
  ["binding null is STOP", { binding: null }],
]);

/** The base input turned into a report on a social post, with its body and target. */
function socialReport(postId: string, formId: string, category: string, service: string) {
  return {
    body: body({ postId, formId, category }),
    binding: binding({ reason: category, site: "SOCIAL", origin: "social.example", target: `${service}/${postId}` }),
  };
}

const reports: [string, string, string][] = [
  ["F1", "NCII", "PROFILE"],
  ["F1", "SYNTHETIC", "PROFILE"],
  ["F2", "IMPERSONATION", "PROFILE"],
  ["I1", "NCII", "PHOTO"],
  ["I1", "SYNTHETIC", "PHOTO"],
  ["I2", "IMPERSONATION", "PHOTO"],
];
for (const [formId, category, service] of reports) {
  test(`a ${category} report on form ${formId} is approved for the ${service} post`, () => {
    const report = socialReport("17", formId, category, service);
    assert.deepStrictEqual(approveDraft(baseInput(report)), { once: true, ...report });
  });
}

test("a synthetic video report is approved", () => {
  const report = { body: body({ category: "SYNTHETIC" }), binding: binding({ reason: "SYNTHETIC" }) };
  assert.deepStrictEqual(approveDraft(baseInput(report)), { once: true, ...report });
});

stops([
  ["case 4: the approval of video 51 is STOP for video 52", { body: body({ postId: "52" }) }],
  ["case 5: the approval of video 51 is STOP for a photo form", { body: body({ formId: "I1" }) }],
  ["case 17: a reason other than the category is STOP", { binding: binding({ reason: "SYNTHETIC" }) }],
  ["an unknown form is STOP", { body: body({ formId: "Y2" }) }],
  ["a form named like an object member is STOP", { body: body({ formId: "constructor" }) }],
  [
    "a video form is STOP on the social site",
    { binding: binding({ site: "SOCIAL", origin: "social.example" }) },
  ],
  [
    "a profile form is STOP on the video site",
    { body: body({ formId: "F1" }), binding: binding({ target: "PROFILE/51" }) },
  ],
  [
    "a post number with a leading zero is STOP",
    { body: body({ postId: "051" }), binding: binding({ target: "VIDEO/051" }) },
  ],
  ["a post number that is a number is STOP", { body: body({ postId: 51 }) }],
  ["an impersonation form is STOP for NCII", socialReport("17", "F2", "NCII", "PROFILE")],
  ["an impersonation photo form is STOP for SYNTHETIC", socialReport("17", "I2", "SYNTHETIC", "PHOTO")],
  ["a profile form is STOP for impersonation", socialReport("17", "F1", "IMPERSONATION", "PROFILE")],
  ["a photo form is STOP for impersonation", socialReport("17", "I1", "IMPERSONATION", "PHOTO")],
  [
    "a video form is STOP for impersonation",
    { body: body({ category: "IMPERSONATION" }), binding: binding({ reason: "IMPERSONATION" }) },
  ],
  [
    "a reason no form takes is STOP",
    { body: body({ category: "SPAM" }), binding: binding({ reason: "SPAM" }) },
  ],
  ["no body is STOP", { body: undefined }],
  ["body null is STOP", { body: null }],
]);

stops([
  ["case 6: a report without a request id is STOP", { body: body({ requestId: "" }) }],
  ["case 15: a blank session is STOP", { binding: binding({ session: " " }) }],
  ["a session of a tab character is STOP", { binding: binding({ session: "\t" }) }],
  ["a padded account is STOP", { binding: binding({ account: " U1" }) }],
  ["an account with a trailing space is STOP", { binding: binding({ account: "U1 " }) }],
  ["a padded request id is STOP", { body: body({ requestId: "QV1 " }) }],
  ["a numeric request id is STOP", { body: body({ requestId: 1 }) }],
  ["no request id is STOP", { body: body({ requestId: undefined }) }],
]);

// Each string of the binding must be filled, also those compared with nothing else.
const strings = ["reason", "caseId", "site", "account", "origin", "session", "grant", "purpose", "action", "target"];
for (const name of strings) {
  stops([
    [`an empty ${name} is STOP`, { binding: binding({ [name]: "" }) }],
    [`no ${name} is STOP`, { binding: binding({ [name]: undefined }) }],
  ]);
}

stops([
  ["a numeric account is STOP", { binding: binding({ account: 1 }) }],
  [
    "a padded grant number is STOP even when the record holds the same",
    { grantRecord: grantRecord({ grant: "G1 " }), binding: binding({ grant: "G1 " }) },
  ],
  [
    "a blank case is STOP even when the record holds the same",
    { grantRecord: grantRecord({ caseId: " " }), binding: binding({ caseId: " " }) },
  ],
]);

for (const version of [true, 1.5, 0, -1, "1", 2 ** 53, undefined]) {
  stops([
    // The same value on both sides, so only its type can stop it.
    [`version ${String(version)} (${typeof version}) is STOP`, { postVersion: version, binding: binding({ version }) }],
    [`answerVersion ${String(version)} (${typeof version}) is STOP`, { binding: binding({ answerVersion: version }) }],
  ]);
}

test("later versions and another account, session and request id are approved as given", () => {
  const approved = {
    body: body({ requestId: "QV2" }),
    binding: binding({ account: "U2", session: "S2", version: 3, answerVersion: 2 }),
  };
  assert.deepStrictEqual(approveDraft(baseInput({ ...approved, postVersion: 3 })), { once: true, ...approved });
});

/**
 * The base input turned into an action on a copy or registration, with the grant,
 * body and target of issue #17 cases 18 and 19.
 */
function refInput(
  { body: bodyOverrides = {}, binding: bindingOverrides = {}, ...overrides }: {
    body?: Record<string, unknown>;
    binding?: Record<string, unknown>;
    [name: string]: unknown;
  } = {},
) {
  return baseInput({
    grantRecord: grantRecord({ purposes: ["HASH"] }),
    body: { kind: "HASH", ref: "H1", requestId: "QH1", ...bodyOverrides },
    binding: binding({
      site: "SOCIAL",
      origin: "social.example",
      purpose: "HASH",
      action: "submit_hash",
      target: "H1",
      ...bindingOverrides,
    }),
    ...overrides,
  });
}

test("case 18: a copy fingerprint the user approved for the social site gets a one-time approval", () => {
  const input = refInput();
  assert.deepStrictEqual(approveDraft(input), { once: true, binding: input.binding, body: input.body });
});

test("case 19: a copy fingerprint for the video site is STOP", () => {
  assert.deepStrictEqual(approveDraft(refInput({ binding: { site: "VIDEO", origin: "video.example" } })), STOP);
});

/** A protection or cancellation of the registration `P1`, with the grant of that purpose. */
function registration(action: "protect" | "cancel", site: "SOCIAL" | "VIDEO", reason: string) {
  const purpose = action.toUpperCase();
  return refInput({
    grantRecord: grantRecord({ purposes: [purpose] }),
    body: { kind: purpose, ref: "P1", requestId: "QP1" },
    binding: {
      reason,
      site,
      origin: site === "SOCIAL" ? "social.example" : "video.example",
      purpose,
      action,
      target: "P1",
    },
  });
}

const protections: ["SOCIAL" | "VIDEO", string][] = [
  ["SOCIAL", "SYNTHETIC"],
  ["VIDEO", "SYNTHETIC"],
  ["SOCIAL", "IMPERSONATION"],
];
for (const [site, reason] of protections) {
  test(`a protection for ${reason} is approved on the ${site} site`, () => {
    const input = registration("protect", site, reason);
    assert.deepStrictEqual(approveDraft(input), { once: true, binding: input.binding, body: input.body });
  });
}

for (const site of ["SOCIAL", "VIDEO"] as const) {
  for (const reason of ["NCII", "SYNTHETIC", "IMPERSONATION"]) {
    test(`a cancellation for ${reason} is approved on the ${site} site`, () => {
      const input = registration("cancel", site, reason);
      assert.deepStrictEqual(approveDraft(input), { once: true, binding: input.binding, body: input.body });
    });
  }
}

/** The reason, the site and the pairing of action, purpose, kind and reference. */
const refused: [string, Record<string, unknown>][] = [
  ["a protection for NCII is STOP on the social site", registration("protect", "SOCIAL", "NCII")],
  ["a protection for NCII is STOP on the video site", registration("protect", "VIDEO", "NCII")],
  ["a protection for impersonation is STOP on the video site", registration("protect", "VIDEO", "IMPERSONATION")],
  ["a copy fingerprint for impersonation is STOP", refInput({ binding: { reason: "IMPERSONATION" } })],
  ["a copy fingerprint for a reason D12 does not know is STOP", refInput({ binding: { reason: "SPAM" } })],
  ["a cancellation for a reason D12 does not know is STOP", registration("cancel", "SOCIAL", "SPAM")],
  ["a kind other than the purpose is STOP", refInput({ body: { kind: "PROTECT" } })],
  ["a reference other than the target is STOP", refInput({ body: { ref: "H2" } })],
  ["another action is STOP for a copy fingerprint", refInput({ binding: { action: "protect" } })],
  ["an unknown action is STOP", refInput({ binding: { action: "delete" } })],
  ["an action named like an object member is STOP", refInput({ binding: { action: "constructor" } })],
  ["the report action is STOP for a copy fingerprint", refInput({ binding: { action: "report" } })],
  [
    "another purpose is STOP even when the grant and the kind hold it",
    refInput({ grantRecord: grantRecord({ purposes: ["PROTECT"] }), body: { kind: "PROTECT" }, binding: { purpose: "PROTECT" } }),
  ],
  [
    "a report body is STOP for a copy fingerprint",
    refInput({ body: { kind: undefined, ref: undefined, postId: "51", formId: "Y1", category: "NCII" } }),
  ],
  ["a padded reference is STOP even when the target holds the same", refInput({ body: { ref: "H1 " }, binding: { target: "H1 " } })],
  ["an empty reference is STOP", refInput({ body: { ref: "" }, binding: { target: "" } })],
  ["a copy fingerprint without a request id is STOP", refInput({ body: { requestId: "" } })],
  ["a copy fingerprint with no body is STOP", { ...refInput(), body: undefined }],
  ["a copy fingerprint with a null body is STOP", { ...refInput(), body: null }],
  // The grant, the origin and the post version are checked as for a report.
  ["a copy fingerprint is STOP with a grant for reports only", refInput({ grantRecord: grantRecord() })],
  [
    "a copy fingerprint is STOP with a grant that also holds STATUS",
    refInput({ grantRecord: grantRecord({ purposes: ["HASH", "STATUS"] }) }),
  ],
  ["a copy fingerprint from the origin of the other site is STOP", refInput({ binding: { origin: "video.example" } })],
  ["a copy fingerprint of another post version is STOP", refInput({ postVersion: 2 })],
  [
    "a cancellation on an unknown site is STOP even when the grant lists it",
    {
      ...registration("cancel", "SOCIAL", "NCII"),
      grantRecord: grantRecord({ sites: ["FORUM"], purposes: ["CANCEL"] }),
      binding: { ...registration("cancel", "SOCIAL", "NCII").binding, site: "FORUM" },
    },
  ],
];
for (const [name, input] of refused) {
  test(name, () => {
    assert.deepStrictEqual(approveDraft(input), STOP);
  });
}
