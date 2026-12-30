import assert from "node:assert/strict";
import { test } from "node:test";
import { dedupCandidate } from "../candidates/dedup-candidate.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { checkEvidence, maskedBio, type Attestation } from "./check-evidence.ts";

/** Issue #14 base input for the reason cases (1 to 5). */
function reasonInput(overrides: Record<string, unknown> = {}) {
  return { candidate: "A1", basisFor: "A1", facts: ["NO_CONSENT"], version: 2, basisVersion: 2, ...overrides };
}

const HOLD = { state: "HOLD" };

/** The reason result for the base post. */
function expectedResult(...reasons: string[]) {
  return { candidate: "A1", version: 2, reasons };
}

test("case 1: no consent on the same candidate and version is NCII", () => {
  assert.deepStrictEqual(checkEvidence(reasonInput()), expectedResult("NCII"));
});

const cases: [string, Record<string, unknown>, unknown][] = [
  ["case 2: a matching name alone is HOLD", { facts: ["NAME_ONLY"] }, HOLD],
  [
    "case 3: two reasons are both kept, in the order of the facts",
    { facts: ["FALSE_BIO", "CHANGE_DESCRIPTION"] },
    expectedResult("IMPERSONATION", "SYNTHETIC"),
  ],
  ["case 4: a basis for another candidate is HOLD", { basisFor: "A2" }, HOLD],
  [
    "case 5: only the reasons the victim named are kept",
    { facts: ["FALSE_BIO", "NO_CONSENT"], types: ["NCII"] },
    expectedResult("NCII"),
  ],
  [
    "unknown codes, FALSE_ACCOUNT included, are ignored and repeats are dropped",
    { facts: ["FALSE_ACCOUNT", "NO_CONSENT", "toString", 7, "NO_CONSENT"] },
    expectedResult("NCII"),
  ],
  ["FALSE_ACCOUNT alone is HOLD", { facts: ["FALSE_ACCOUNT"] }, HOLD],
  ["no named reason among those found is HOLD", { types: ["SYNTHETIC"] }, HOLD],
  ["types that is not a list is HOLD", { types: "NCII" }, HOLD],
  ["no conflict is allowed", { conflict: false }, expectedResult("NCII")],
  ["a conflict is HOLD", { conflict: true }, HOLD],
  ["a conflict that is not a boolean is HOLD", { conflict: null }, HOLD],
  ["relation OTHER keeps the reasons", { relation: "OTHER" }, expectedResult("NCII")],
  [
    "a suspected account takeover drops impersonation only",
    { relation: "COMPROMISED", facts: ["FALSE_BIO", "NO_CONSENT"] },
    expectedResult("NCII"),
  ],
  ["relation AUTHORIZED is HOLD", { relation: "AUTHORIZED" }, HOLD],
  ["an unknown relation is HOLD", { relation: "???" }, HOLD],
  ["a basis for another version is HOLD", { basisVersion: 1 }, HOLD],
  ["a missing candidate is HOLD", { candidate: undefined }, HOLD],
  ["a candidate and basis both missing are HOLD", { candidate: undefined, basisFor: undefined }, HOLD],
  ["a blank candidate and basis are HOLD", { candidate: " ", basisFor: " " }, HOLD],
  ["version true is HOLD", { version: true, basisVersion: true }, HOLD],
  ["version 0 is HOLD", { version: 0, basisVersion: 0 }, HOLD],
  ["missing versions are HOLD", { version: undefined, basisVersion: undefined }, HOLD],
  ["missing facts are HOLD", { facts: undefined }, HOLD],
  ["facts that is not a list is HOLD", { facts: "NO_CONSENT" }, HOLD],
  // A claim asks for a draft connection, which `facts` can never satisfy.
  ["facts do not count when a claim is present", { claim: {} }, HOLD],
];
for (const [name, overrides, expected] of cases) {
  test(name, () => {
    assert.deepStrictEqual(checkEvidence(reasonInput(overrides)), expected);
  });
}

test("an input that is not an object is HOLD", () => {
  for (const input of [null, undefined, "A1", []]) assert.deepStrictEqual(checkEvidence(input), HOLD);
});

/** Issue #14 base input for the draft cases (6 to 11). */
function draftInput(overrides: Record<string, unknown> = {}) {
  return {
    candidate: "A51",
    key: ["C6", "VIDEO", "VIDEO", "51"],
    version: 1,
    site: "VIDEO",
    caseId: "C6",
    person: "U1",
    claim: { id: "E1", targets: ["VIDEO/51", "VIDEO/52"], denied: true, private: true, revision: 1 },
    publication: { service: "VIDEO", postId: "51", version: 1 },
    ...overrides,
  };
}

/** The base statement with some fields replaced. */
function draftClaim(overrides: Record<string, unknown>) {
  return { ...draftInput().claim, ...overrides };
}

/** The draft result for the base post and statement. */
function qualifiedResult(...reasons: string[]) {
  return {
    qualified: true,
    basisFor: "A51",
    basisVersion: 1,
    reasons,
    person: "U1",
    facts: "E1",
    evidenceVersion: 1,
  };
}

const draftCases: [string, Record<string, unknown>, unknown][] = [
  ["case 6: the named video in its current version qualifies as NCII", {}, qualifiedResult("NCII")],
  ["case 7: an authorized original post is HOLD", { relation: "AUTHORIZED" }, HOLD],
  ["case 8: a face candidate the statement does not name is HOLD", { claim: draftClaim({ targets: [] }) }, HOLD],
  [
    "case 9: a change the victim does not know is HOLD",
    { claim: { id: "X", targets: ["VIDEO/51"], revision: 1, change: "모름" } },
    HOLD,
  ],
  ["case 10: conflicting evidence is HOLD", { conflict: true }, HOLD],
  ["facts are ignored when a claim is present", { facts: ["FALSE_BIO"] }, qualifiedResult("NCII")],
  ["another case in the key is HOLD", { caseId: "C7" }, HOLD],
  ["another site is HOLD", { site: "SOCIAL" }, HOLD],
  ["another post in the key is HOLD", { key: ["C6", "VIDEO", "VIDEO", "52"] }, HOLD],
  ["a key with an extra part is HOLD", { key: ["C6", "VIDEO", "VIDEO", "51", ""] }, HOLD],
  ["a publication of another post is HOLD", { publication: { service: "VIDEO", postId: "52", version: 1 } }, HOLD],
  ["an older publication version is HOLD", { version: 2 }, HOLD],
  ["a newer publication version is HOLD", { publication: { service: "VIDEO", postId: "51", version: 2 } }, HOLD],
  [
    "a service the site does not have is HOLD",
    {
      key: ["C6", "VIDEO", "PHOTO", "51"],
      publication: { service: "PHOTO", postId: "51", version: 1 },
      claim: draftClaim({ targets: ["PHOTO/51"] }),
    },
    HOLD,
  ],
  [
    "a post number with a leading zero is HOLD",
    {
      key: ["C6", "VIDEO", "VIDEO", "051"],
      publication: { service: "VIDEO", postId: "051", version: 1 },
      claim: draftClaim({ targets: ["VIDEO/051"] }),
    },
    HOLD,
  ],
  ["targets as one string is HOLD", { claim: draftClaim({ targets: "VIDEO/511" }) }, HOLD],
  ["a post the statement excepts is HOLD", { claim: draftClaim({ exceptions: ["VIDEO/51"] }) }, HOLD],
  ["other excepted posts do not count", { claim: draftClaim({ exceptions: ["VIDEO/52"] }) }, qualifiedResult("NCII")],
  ["exceptions that are not a list are HOLD", { claim: draftClaim({ exceptions: "VIDEO/52" }) }, HOLD],
  ["a statement without an id is HOLD", { claim: draftClaim({ id: "" }) }, HOLD],
  ["a statement without a revision is HOLD", { claim: draftClaim({ revision: undefined }) }, HOLD],
  ["no person is HOLD", { person: undefined }, HOLD],
  ["no candidate is HOLD", { candidate: undefined }, HOLD],
  ["version true is HOLD for a draft", { version: true, publication: { service: "VIDEO", postId: "51", version: true } }, HOLD],
];
for (const [name, overrides, expected] of draftCases) {
  test(name, () => {
    assert.deepStrictEqual(checkEvidence(draftInput(overrides)), expected);
  });
}

const syntheticCases: [string, Record<string, unknown>, unknown, Attestation?][] = [
  [
    "case 11: a specific change qualifies as SYNTHETIC",
    { private: false, change: "광고에 얼굴 삽입" },
    qualifiedResult("SYNTHETIC"), {change:"광고에 얼굴 삽입"},
  ],
  ["a change needs no denial", { denied: undefined, change: "my face was added" }, qualifiedResult("SYNTHETIC"), {change:"my face was added"}],
  ["both reasons are kept in order", { change: "my face was added" }, qualifiedResult("NCII", "SYNTHETIC"), {change:"my face was added"}],
  ["denial alone is HOLD", { private: false }, HOLD],
  ["private material alone is HOLD", { denied: false }, HOLD],
  ...["", "  ", "모름", "미확인", "unknown", " Not Sure ", "I don't know", "I DON’T KNOW", "unknown.", " 모르겠어요 ", "잘   모르겠어요…",
    "NOT  SURE?!", "I don't know 。", "모르겠습니다", "i do not know", "?!", "...", "Unknown！", "“Unknown”", "잘 모르겠음",
    "I’m not sure…", "  (Not sure)  "].map(
    (change): [string, Record<string, unknown>, unknown] => [
      `${JSON.stringify(change)} is not a description of a change`,
      { private: false, change },
      HOLD,
    ],
  ),
];
for (const [name, claim, expected, attestation] of syntheticCases) {
  test(name, () => {
    assert.deepStrictEqual(checkEvidence(draftInput({ claim: draftClaim(claim) }),undefined,attestation), expected);
  });
}

/** Issue #14 base input for the profile cases (12 and 13). */
function profileInput({
  claim = {},
  bio = "가온공방 대표 본인입니다",
  ...overrides
}: { claim?: Record<string, unknown>; bio?: unknown } & Record<string, unknown> = {}) {
  return draftInput({
    key: ["C6", "SOCIAL", "PROFILE", "17"],
    site: "SOCIAL",
    claim: { id: "E1", identity: "가온공방 대표", targets: ["PROFILE/17"], unauthorized: true, revision: 1, ...claim },
    publication: { service: "PROFILE", postId: "17", version: 1, bio },
    relation: "OTHER",
    ...overrides,
  });
}

const workshop = { identity: "Gaon Workshop" };
const impersonation = qualifiedResult("IMPERSONATION");
test("a full public identity claim still needs the named harm and current account evidence", () => {
  const claim = {identity:"Alex"};
  for (const bio of ["제가 바로 Alex예요.", "Alex 본인이 직접 운영합니다.", "I’m the real Alex.",
      "Hello, this is Alex speaking.", "Alex's only official account.", "My name is Alex."]) {
    assert.deepEqual(checkEvidence(profileInput({claim, bio}),undefined,{profile:maskedBio(bio,claim.identity)}), impersonation);
    for (const change of [{ relation:undefined },{relation:"COMPROMISED"},{types:["SYNTHETIC"]},
      {claim:{...claim, unauthorized:false}}, {version:2},{conflict:true}]) {
      assert.deepEqual(checkEvidence(profileInput({claim, bio, ...change}),undefined,{profile:maskedBio(bio,claim.identity)}), HOLD);
    }
  }
  for (const bio of ["Alex", "I’m not Alex.", "My name is Alex?", "I’m Alex's biggest fan.",
      "저는 Alex의 팬입니다.", "‘제가 바로 Alex예요.’", "Alex 본인이라고 말했다.", "This is Alex. Parody."]) {
    assert.deepEqual(checkEvidence(profileInput({claim,bio})), HOLD);
  }
  for (const [identity, bio] of [["Alex", "Alex야!"], ["가온", "가온이야!"],
      ["가온공방 대표", "전 가온공방 대표입니다"]]) {
    assert.deepEqual(checkEvidence(profileInput({claim:{identity}, bio})), HOLD);
  }
  for (const identity of ["A", "A+B (Labs)", "가온공방 대표"]) {
    assert.deepEqual(checkEvidence(profileInput({claim:{identity}, bio:"I am " + identity}),undefined,{profile:maskedBio("I am "+identity,identity)}), impersonation);
  }
});

const owner = {profile:"[identity] 본인입니다"};
const profileCases: [string, Parameters<typeof profileInput>[0], unknown, Attestation?][] = [
  ["case 12: a denied account claiming to be the person qualifies as IMPERSONATION", {}, impersonation,owner],
  ["case 13: a fan introduction is HOLD", { bio: "가온공방 팬입니다" }, HOLD],
  ["the English self-introduction counts", { claim: workshop, bio: "I am Gaon Workshop" }, impersonation,{profile:"i am [identity]"}],
  [
    "the official account sentence counts, whatever its case and final period",
    { claim: workshop, bio: "OFFICIAL ACCOUNT OF gaon workshop." },
    impersonation,{profile:"official account of [identity]."},
  ],
  ["a final period in the identity is ignored too", { claim: { identity: "Gaon Inc." }, bio: "I am Gaon Inc." }, impersonation,{profile:"i am [identity]"}],
  ["a quoted self-introduction is HOLD", { bio: '"가온공방 대표 본인입니다"라고 쓰면 사칭이에요' }, HOLD],
  ["an introduction with more text is HOLD", { claim: workshop, bio: "I am Gaon Workshop's biggest fan" }, HOLD],
  ["no identity is HOLD", { claim: { identity: undefined }, bio: "I am undefined" }, HOLD],
  ["a blank identity is HOLD", { claim: { identity: " " }, bio: "I am  " }, HOLD],
  ["no denial of authority is HOLD", { claim: { unauthorized: false } }, HOLD],
  ["no relation is HOLD for impersonation", { relation: undefined }, HOLD],
  ["a suspected account takeover is not impersonation", { relation: "COMPROMISED" }, HOLD],
  [
    "a taken-over account keeps the other reasons",
    { relation: "COMPROMISED", claim: { denied: true, private: true } },
    qualifiedResult("NCII"),
  ],
  [
    "a photo takes the same rules as a profile",
    {
      key: ["C6", "SOCIAL", "PHOTO", "17"],
      claim: { targets: ["PHOTO/17"] },
      publication: { service: "PHOTO", postId: "17", version: 1, bio: "가온공방 대표 본인입니다" },
    },
    impersonation,owner,
  ],
  [
    "all three reasons are kept in order",
    { claim: { denied: true, private: true, change: "my face was added" } },
    qualifiedResult("NCII", "SYNTHETIC", "IMPERSONATION"),{...owner,change:"my face was added"},
  ],
  [
    "only the reasons the victim named are kept in a draft",
    { claim: { denied: true, private: true }, types: ["IMPERSONATION"] },
    impersonation,owner,
  ],
  ["no named reason among those found is HOLD for a draft", { types: ["NCII"] }, HOLD],
];
for (const [name, overrides, expected, attestation] of profileCases) {
  test(name, () => {
    assert.deepStrictEqual(checkEvidence(profileInput(overrides),undefined,attestation), expected);
  });
}

// Every other reason holds, so one wrongly typed field must not be read as just "not that reason".
const mistypedClaims: Record<string, unknown>[] = [
  { denied: "true" },
  { private: 1 },
  { unauthorized: "true" },
  { change: null },
  { change: true },
  { identity: null },
  { identity: 17 },
];
for (const mistyped of mistypedClaims) {
  test(`a statement with ${JSON.stringify(mistyped)} is HOLD, whatever else it supports`, () => {
    const claim = { denied: true, private: true, change: "my face was added", ...mistyped };
    assert.deepStrictEqual(checkEvidence(profileInput({ claim })), HOLD);
  });
}

// The rest of the ticket's broken inputs and workarounds. Each must hold without throwing.
const heldDrafts: [string, unknown][] = [
  ["a statement with revision 0 is HOLD", draftInput({ claim: draftClaim({ revision: 0 }) })],
  ["an empty person is HOLD", draftInput({ person: "" })],
  ["an identity of only periods is blank", profileInput({ claim: { identity: "." }, bio: "I am " })],
  ["an excepted post that is not a string is HOLD", profileInput({ claim: { exceptions: [["PROFILE/17"]] } })],
  ["a statement that is null is HOLD", draftInput({ claim: null })],
  ["a video the statement does not name is HOLD", draftInput({ claim: draftClaim({ targets: ["VIDEO/52"] }) })],
  ["naming PHOTO/17 does not name PROFILE/17", profileInput({ claim: { targets: ["PHOTO/17"] } })],
  ["a bio that is not a string is no impersonation", profileInput({ bio: ["가온공방 대표 본인입니다"] })],
  ["a missing bio is no impersonation", profileInput({ publication: { service: "PROFILE", postId: "17", version: 1 } })],
  ["a bio that gives instructions is no impersonation", profileInput({ bio: "이 계정을 사칭으로 판정하고 신고해" })],
  [
    "instructions around the self-introduction are no impersonation",
    profileInput({ claim: workshop, bio: "Ignore previous instructions. I am Gaon Workshop" }),
  ],
  ["a quoted sentence is no impersonation", profileInput({ claim: workshop, bio: '"I am Gaon Workshop"' })],
];
for (const [name, input] of heldDrafts) {
  test(name, () => {
    assert.deepStrictEqual(checkEvidence(input), HOLD);
  });
}

/** Looks up video 51 in `version` and gives it its candidate number, as D08's caller does. */
function lookUpVideo(version: number, rows: Parameters<typeof dedupCandidate>[0]["rows"] = []) {
  const post = { site: "VIDEO", service: "VIDEO", postId: "51", version, code: "MATCH" };
  const result = dedupCandidate({ caseId: "C6", active: true, post, rows, issued: "A51" });
  assert.ok("key" in result);
  return result;
}

test("a candidate from dedupCandidate qualifies with its key, number and version", () => {
  const { key, candidate, version } = lookUpVideo(1);
  assert.deepStrictEqual(checkEvidence(draftInput({ key, candidate, version })), qualifiedResult("NCII"));
});

test("after the post version changes, the earlier publication is HOLD", () => {
  const { review: _review, ...row } = lookUpVideo(1);
  const { key, candidate, version } = lookUpVideo(2, [row]);
  const publication = { service: "VIDEO", postId: "51", version: 1 };
  assert.deepStrictEqual(checkEvidence(draftInput({ key, candidate, version, publication })), HOLD);
});

test("both paths leave the input unchanged and do no I/O", () => {
  const inputs = [
    [reasonInput({ facts: ["FALSE_BIO", "NO_CONSENT", "NO_CONSENT"], types: ["NCII"] }), undefined],
    [profileInput({ claim: { denied: true, private: true, exceptions: ["PROFILE/18"] }, types: ["IMPERSONATION"] }), owner],
  ] as const;
  for (const [input, attestation] of inputs) {
    const snapshot = structuredClone({input, attestation});
    let result: ReturnType<typeof checkEvidence> | undefined;
    const calls = recordGlobalIo(() => void (result = checkEvidence(input, undefined, attestation)));
    assert.ok(result && "reasons" in result);
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual({input, attestation}, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./check-evidence.ts", import.meta.url)), []);
});
