import assert from "node:assert/strict";
import { test } from "node:test";
import { selectDraftTarget } from "../selection/select-draft-target.ts";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { shareAnswers } from "./share-answers.ts";

const COMMON = ["capacity", "description"];
const LOCAL = ["position", "medium", "timeRange"];
const DESCRIPTION = "공개에 동의하지 않은 동일 장면";

/** Every answer of video 51 in issue #16. */
const FULL = { position: "VIDEO", medium: "IMAGE", timeRange: "00:12", capacity: "SELF", description: DESCRIPTION };

/** One target element of the issue's base input. */
function target(name: string, answers: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    person: "U1",
    purpose: "REPORT",
    facts: "E1",
    type: "NCII",
    target: name,
    common: COMMON,
    local: LOCAL,
    answers,
    ...overrides,
  };
}

/** The output row of a target that has no previous record. */
function row(name: string, answers: Record<string, unknown>, missing: string[] = []) {
  return { target: name, answers, missing, answerVersion: 1, type: "NCII" };
}

/** Video 52 of the base input, before anything is shared with it. */
const OWN_52 = { position: "VIDEO", medium: "IMAGE" };

test("case 1: a common answer is shared and an unconfirmed time stays missing", () => {
  const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", OWN_52)] };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [
      row("VIDEO/51", FULL),
      row("VIDEO/52", { ...OWN_52, capacity: "SELF", description: DESCRIPTION }, ["timeRange"]),
    ],
    questions: [{ field: "timeRange", targets: ["VIDEO/52"] }],
  });
});

const ALL_FIELDS = [...COMMON, ...LOCAL];
const ask = (field: string, ...targets: string[]) => ({ field, targets });

test("case 3: a common answer of another damage fact is not shared", () => {
  const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", OWN_52, { facts: "E2" })] };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [row("VIDEO/51", FULL), row("VIDEO/52", OWN_52, ["capacity", "description", "timeRange"])],
    questions: [ask("capacity", "VIDEO/52"), ask("description", "VIDEO/52"), ask("timeRange", "VIDEO/52")],
  });
});

test("case 4: a shareable gap is asked once, a local gap once for each target", () => {
  const input = { targets: [target("VIDEO/51", {}), target("VIDEO/52", {})] };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [row("VIDEO/51", {}, ALL_FIELDS), row("VIDEO/52", {}, ALL_FIELDS)],
    questions: [
      ask("capacity", "VIDEO/51", "VIDEO/52"),
      ask("description", "VIDEO/51", "VIDEO/52"),
      ask("position", "VIDEO/51"),
      ask("medium", "VIDEO/51"),
      ask("timeRange", "VIDEO/51"),
      ask("position", "VIDEO/52"),
      ask("medium", "VIDEO/52"),
      ask("timeRange", "VIDEO/52"),
    ],
  });
});

const differences: [string, Record<string, unknown>][] = [
  ["purpose", { purpose: "STATUS" }],
  ["evidence version", { evidenceVersion: 2 }],
  ["reason", { type: "SYNTHETIC" }],
];
for (const [name, overrides] of differences) {
  test(`a common answer of another ${name} is not shared`, () => {
    const one = { common: ["description"], local: [] };
    const first = target("VIDEO/51", { description: DESCRIPTION }, { ...one, evidenceVersion: 1, version: 1 });
    const second = target("VIDEO/52", {}, { ...one, evidenceVersion: 1, version: 1, ...overrides });
    const result = shareAnswers({ targets: [first, second] });
    assert.ok("questions" in result);
    assert.deepStrictEqual(result.targets[1]?.answers, {});
    assert.deepStrictEqual(result.questions, [ask("description", "VIDEO/52")]);
  });
}

test("another post version and another service do not split a group", () => {
  const one = { common: ["description"], local: [], evidenceVersion: 1 };
  const first = target("VIDEO/51", { description: DESCRIPTION }, { ...one, version: 1 });
  const second = target("PHOTO/17", {}, { ...one, version: 2 });
  const result = shareAnswers({ targets: [first, second] });
  assert.ok("targets" in result);
  assert.deepStrictEqual(result.targets[1]?.answers, { description: DESCRIPTION });
});

test("a local answer stays with its target", () => {
  const result = shareAnswers({ targets: [target("VIDEO/51", FULL), target("VIDEO/52", {})] });
  assert.ok("targets" in result);
  assert.deepStrictEqual(result.targets[1]?.answers, { capacity: "SELF", description: DESCRIPTION });
});

test("a target that holds a field as local neither gives nor takes its shared answer", () => {
  const local = { common: [], local: ["description"] };
  const common = { common: ["description"], local: [] };
  const input = {
    targets: [
      target("VIDEO/51", { description: "51만의 설명" }, local),
      target("VIDEO/52", {}, common),
      target("VIDEO/53", { description: DESCRIPTION }, common),
      target("VIDEO/54", {}, local),
    ],
  };
  const result = shareAnswers(input);
  assert.ok("targets" in result);
  assert.deepStrictEqual(
    result.targets.map(({ answers }) => answers.description),
    ["51만의 설명", DESCRIPTION, DESCRIPTION, undefined],
  );
});

for (const blank of [undefined, "", "   ", "\n\t"]) {
  test(`the value ${JSON.stringify(blank) ?? "undefined"} is missing and does not replace a shared answer`, () => {
    const answers = { description: blank, position: blank };
    const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", answers)] };
    const result = shareAnswers(input);
    assert.ok("targets" in result);
    assert.deepStrictEqual(result.targets[1], row(
      "VIDEO/52",
      { capacity: "SELF", description: DESCRIPTION },
      ["position", "medium", "timeRange"],
    ));
  });
}

test("an answer outside the question list is not handed out", () => {
  const input = { targets: [target("VIDEO/51", { ...FULL, note: "기타" })] };
  assert.deepStrictEqual(shareAnswers(input), { targets: [row("VIDEO/51", FULL)], questions: [] });
});

test("a field named like an Object member is missing until it is answered", () => {
  const input = { targets: [target("VIDEO/51", {}, { common: ["constructor"], local: ["toString"] })] };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [row("VIDEO/51", {}, ["constructor", "toString"])],
    questions: [ask("constructor", "VIDEO/51"), ask("toString", "VIDEO/51")],
  });
});

test("missing follows the declared order, common before local", () => {
  const input = { targets: [target("VIDEO/51", {}, { common: ["z", "a"], local: ["y", "b"] })] };
  const result = shareAnswers(input);
  assert.ok("targets" in result);
  assert.deepStrictEqual(result.targets[0]?.missing, ["z", "a", "y", "b"]);
});

test("targets and questions keep the input order when groups are interleaved", () => {
  const one = { common: ["description"], local: [] };
  const input = {
    targets: [
      target("VIDEO/53", {}, one),
      target("VIDEO/51", {}, { ...one, facts: "E2" }),
      target("VIDEO/52", {}, one),
    ],
  };
  const result = shareAnswers(input);
  assert.ok("questions" in result);
  assert.deepStrictEqual(result.targets.map((item) => item.target), ["VIDEO/53", "VIDEO/51", "VIDEO/52"]);
  assert.deepStrictEqual(result.questions, [
    ask("description", "VIDEO/53", "VIDEO/52"),
    ask("description", "VIDEO/51"),
  ]);
});

test("no targets give no rows and no questions", () => {
  assert.deepStrictEqual(shareAnswers({ targets: [] }), { targets: [], questions: [] });
});

/** The previous record of video 51 with every answer. */
function record(answerVersion: number, overrides: Record<string, unknown> = {}) {
  return { type: "NCII", answers: FULL, missing: [], answerVersion, ...overrides };
}

test("case 5: the same answers keep the previous version", () => {
  const input = { targets: [target("VIDEO/51", FULL)], previous: { "VIDEO/51": record(3) } };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [{ ...row("VIDEO/51", FULL), answerVersion: 3 }],
    questions: [],
  });
});

test("case 6: a changed answer raises the version by one", () => {
  const before = record(3, { answers: { ...FULL, timeRange: "00:15" } });
  const input = { targets: [target("VIDEO/51", FULL)], previous: { "VIDEO/51": before } };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [{ ...row("VIDEO/51", FULL), answerVersion: 4 }],
    questions: [],
  });
});

test("case 8: a changed reason raises the version though the answers are the same", () => {
  const input = { targets: [target("VIDEO/51", FULL)], previous: { "VIDEO/51": record(4, { type: "SYNTHETIC" }) } };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [{ ...row("VIDEO/51", FULL), answerVersion: 5 }],
    questions: [],
  });
});

/** Video 51 with the evidence and post version of case 10. */
const EVIDENCED = target("VIDEO/51", FULL, { evidenceVersion: 2, version: 1 });

test("case 10: newer evidence raises the version though the answers are the same", () => {
  const before = record(1, { target: "VIDEO/51", evidence: ["E1", 1, 1] });
  assert.deepStrictEqual(shareAnswers({ targets: [EVIDENCED], previous: { "VIDEO/51": before } }), {
    targets: [{ ...row("VIDEO/51", FULL), answerVersion: 2, evidence: ["E1", 2, 1] }],
    questions: [],
  });
});

test("a new gap raises the version though the answers are the same", () => {
  const input = {
    targets: [target("VIDEO/51", FULL, { local: [...LOCAL, "change"] })],
    previous: { "VIDEO/51": record(3) },
  };
  const result = shareAnswers(input);
  assert.ok("targets" in result);
  assert.strictEqual(result.targets[0]?.answerVersion, 4);
});

test("the same gaps in another order keep the version", () => {
  const before = record(3, { answers: {}, missing: [...ALL_FIELDS].reverse() });
  const result = shareAnswers({ targets: [target("VIDEO/51", {})], previous: { "VIDEO/51": before } });
  assert.ok("targets" in result);
  assert.strictEqual(result.targets[0]?.answerVersion, 3);
});

for (const name of ["constructor", "__proto__"]) {
  test(`a target named ${name} without a record of its own starts at version 1`, () => {
    const input = { targets: [target(name, FULL)], previous: {} };
    assert.deepStrictEqual(shareAnswers(input), { targets: [row(name, FULL)], questions: [] });
  });
}

test("evidence that appears or disappears raises the version", () => {
  const gained = shareAnswers({ targets: [EVIDENCED], previous: { "VIDEO/51": record(3) } });
  const lost = shareAnswers({
    targets: [target("VIDEO/51", FULL)],
    previous: { "VIDEO/51": record(3, { evidence: ["E1", 2, 1] }) },
  });
  assert.ok("targets" in gained && "targets" in lost);
  assert.strictEqual(gained.targets[0]?.answerVersion, 4);
  assert.deepStrictEqual(lost.targets, [{ ...row("VIDEO/51", FULL), answerVersion: 4 }]);
});

test("another post version raises the version", () => {
  const before = record(3, { evidence: ["E1", 2, 1] });
  const changed = target("VIDEO/51", FULL, { evidenceVersion: 2, version: 2 });
  const result = shareAnswers({ targets: [changed], previous: { "VIDEO/51": before } });
  assert.ok("targets" in result);
  assert.strictEqual(result.targets[0]?.answerVersion, 4);
});

test("a previous answer does not fill a gap, and taking it back raises the version", () => {
  const input = { targets: [target("VIDEO/51", {})], previous: { "VIDEO/51": record(3) } };
  const result = shareAnswers(input);
  assert.ok("targets" in result);
  assert.deepStrictEqual(result.targets, [{ ...row("VIDEO/51", {}, ALL_FIELDS), answerVersion: 4 }]);
});

test("going back to an earlier answer does not bring its version back", () => {
  let previous: Record<string, unknown> = {};
  const versions = ["00:12", "00:15", "00:12"].map((timeRange) => {
    const result = shareAnswers({ targets: [target("VIDEO/51", { ...FULL, timeRange })], previous });
    assert.ok("targets" in result);
    previous = { "VIDEO/51": result.targets[0] };
    return result.targets[0]?.answerVersion;
  });
  assert.deepStrictEqual(versions, [1, 2, 3]);
});

test("the record of a target that is not in the input is not looked at", () => {
  const input = { targets: [target("VIDEO/51", FULL)], previous: { "VIDEO/52": record(7) } };
  assert.deepStrictEqual(shareAnswers(input), { targets: [row("VIDEO/51", FULL)], questions: [] });
});

test("case 2: differing common answers of the only group are a conflict", () => {
  const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", { description: "다른 설명" })] };
  assert.deepStrictEqual(shareAnswers(input), { state: "CONFLICT", field: "description" });
});

test("case 11: only the group whose descriptions differ is blocked", () => {
  const input = {
    targets: [
      target("VIDEO/51", FULL),
      target("VIDEO/52", { ...OWN_52, description: "다른 설명" }),
      target("VIDEO/53", FULL, { facts: "E3" }),
    ],
  };
  assert.deepStrictEqual(shareAnswers(input), {
    questions: [],
    blocked: ["VIDEO/51", "VIDEO/52"],
    targets: [row("VIDEO/53", FULL)],
  });
});

test("when every group conflicts, field is the first difference in input order", () => {
  const one = { common: ["capacity", "description"], local: [] };
  const input = {
    targets: [
      target("VIDEO/51", { capacity: "SELF", description: DESCRIPTION }, one),
      target("VIDEO/53", { capacity: "SELF" }, { ...one, facts: "E2" }),
      target("VIDEO/54", { capacity: "AGENT" }, { ...one, facts: "E2" }),
      target("VIDEO/52", { description: "다른 설명" }, one),
    ],
  };
  assert.deepStrictEqual(shareAnswers(input), { state: "CONFLICT", field: "capacity" });
});

test("case 7: two reasons for one post are refused", () => {
  const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/51", FULL, { type: "SYNTHETIC" })] };
  assert.deepStrictEqual(shareAnswers(input), { state: "CONFLICT", field: "target" });
});

test("case 9: an unidentified damage fact holds the request", () => {
  const input = { targets: [target("VIDEO/51", FULL, { facts: "" })] };
  assert.deepStrictEqual(shareAnswers(input), { state: "HOLD" });
});

test("one unidentified damage fact among several targets holds them all", () => {
  const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", OWN_52, { facts: "" })] };
  assert.deepStrictEqual(shareAnswers(input), { state: "HOLD" });
});

for (const [name, overrides] of [["case", { caseId: "C7" }], ["person", { person: "U2" }]] as const) {
  test(`targets of another ${name} hold the request`, () => {
    const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", OWN_52, overrides)] };
    assert.deepStrictEqual(shareAnswers(input), { state: "HOLD" });
  });
}

test("HOLD is decided before a duplicate target, and a duplicate target before an answer conflict", () => {
  const twice = [target("VIDEO/51", FULL), target("VIDEO/51", { description: "다른 설명" })];
  assert.deepStrictEqual(shareAnswers({ targets: twice }), { state: "CONFLICT", field: "target" });
  const unidentified = [...twice, target("VIDEO/52", OWN_52, { facts: "" })];
  assert.deepStrictEqual(shareAnswers({ targets: unidentified }), { state: "HOLD" });
});

test("blocked targets keep the input order and are left out of rows and questions", () => {
  const one = { common: ["description"], local: ["timeRange"] };
  const input = {
    targets: [
      target("VIDEO/54", { description: DESCRIPTION }, one),
      target("VIDEO/53", {}, { ...one, facts: "E2" }),
      target("VIDEO/52", { description: "다른 설명" }, one),
      target("VIDEO/51", {}, one),
    ],
  };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [row("VIDEO/53", {}, ["description", "timeRange"])],
    questions: [ask("description", "VIDEO/53"), ask("timeRange", "VIDEO/53")],
    blocked: ["VIDEO/54", "VIDEO/52", "VIDEO/51"],
  });
});

test("common answers are compared as given, without trimming", () => {
  const input = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", { description: `${DESCRIPTION} ` })] };
  assert.deepStrictEqual(shareAnswers(input), { state: "CONFLICT", field: "description" });
});

function holds(name: string, input: unknown) {
  test(`${name} holds the request`, () => {
    assert.deepStrictEqual(shareAnswers(input), { state: "HOLD" });
  });
}

const notRecords: [string, unknown][] = [
  ["undefined", undefined],
  ["null", null],
  ["a string", "VIDEO"],
  ["a number", 1],
  ["an array", []],
];
for (const [kind, value] of notRecords) {
  holds(`an input that is ${kind}`, value);
  holds(`a target element that is ${kind}, next to a good one,`, { targets: [target("VIDEO/51", FULL), value] });
}

for (const [kind, targets] of [["missing", undefined], ["null", null], ["a string", ""], ["an object", {}]] as const) {
  holds(`targets that are ${kind}`, { targets });
}
holds("a hole in targets", { targets: new Array(1) });

/** A request for one good target and one with `overrides`. */
const withSecond = (overrides: Record<string, unknown>) => ({
  targets: [target("VIDEO/51", FULL), target("VIDEO/52", OWN_52, overrides)],
});

for (const field of ["caseId", "person", "purpose", "facts", "type", "target"]) {
  for (const [kind, value] of [["missing", undefined], ["empty", ""], ["a number", 1]] as const) {
    holds(`a ${field} that is ${kind}`, withSecond({ [field]: value }));
  }
}
holds("a purpose missing from the only target", { targets: [target("VIDEO/51", FULL, { purpose: undefined })] });
holds("a type that is not a reason", { targets: [target("VIDEO/51", FULL, { type: "COPYRIGHT" })] });

for (const list of ["common", "local"]) {
  const bad: [string, unknown][] = [
    ["missing", undefined],
    ["a string", "note"],
    ["an object", {}],
    ["holding a number", [1]],
    ["holding a hole", new Array(1)],
    ["holding an empty name", [""]],
    ["holding a name twice", ["note", "note"]],
  ];
  for (const [kind, value] of bad) holds(`a ${list} list that is ${kind}`, withSecond({ [list]: value }));
}
holds("a name in both common and local", withSecond({ common: ["note"], local: ["note"] }));

for (const [kind, answers] of notRecords) holds(`answers that are ${kind}`, withSecond({ answers }));
for (const [kind, value] of [["a number", 1], ["null", null], ["an object", {}], ["an array", ["SELF"]]] as const) {
  holds(`an answer that is ${kind}`, withSecond({ answers: { ...OWN_52, capacity: value } }));
}
holds("an answer of a wrong type outside the question list", withSecond({ answers: { note: 1 } }));

test("the answer false is kept and shared, not missing", () => {
  const list = { common: ["consent"], local: [] };
  const input = { targets: [target("VIDEO/51", { consent: false }, list), target("VIDEO/52", {}, list)] };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [row("VIDEO/51", { consent: false }), row("VIDEO/52", { consent: false })],
    questions: [],
  });
});

holds("an evidenceVersion without a version", withSecond({ evidenceVersion: 1 }));
holds("a version without an evidenceVersion", withSecond({ version: 1 }));
const badNumbers: [string, unknown][] = [
  ["0", 0],
  ["negative", -1],
  ["a fraction", 1.5],
  ["a string", "1"],
  ["null", null],
  ["past the safe integers", Number.MAX_SAFE_INTEGER + 1],
];
for (const [kind, value] of badNumbers) {
  holds(`an evidenceVersion that is ${kind}`, withSecond({ evidenceVersion: value, version: 1 }));
  holds(`a version that is ${kind}`, withSecond({ evidenceVersion: 1, version: value }));
}

/** A request for video 51 with `previous` as its kept results. */
const withPrevious = (previous: unknown) => ({ targets: [target("VIDEO/51", FULL)], previous });
/** The same, with a record for video 51 that has `overrides`. */
const withRecord = (overrides: Record<string, unknown>) => withPrevious({ "VIDEO/51": record(3, overrides) });

for (const [kind, value] of notRecords) {
  if (value !== undefined) holds(`a previous that is ${kind}`, withPrevious(value));
  holds(`a previous record that is ${kind}`, withPrevious({ "VIDEO/51": value }));
}
for (const [kind, value] of badNumbers) holds(`an answerVersion that is ${kind}`, withRecord({ answerVersion: value }));
const brokenRecords: [string, Record<string, unknown>][] = [
  ["no answerVersion", { answerVersion: undefined }],
  ["no type", { type: undefined }],
  ["a type that is not a reason", { type: "COPYRIGHT" }],
  ["no answers", { answers: undefined }],
  ["answers that are an array", { answers: [] }],
  ["a number for an answer", { answers: { capacity: 1 } }],
  ["no missing", { missing: undefined }],
  ["a missing that is not a list", { missing: "timeRange" }],
  ["a number in missing", { missing: [1] }],
  ["a hole in missing", { missing: new Array(1) }],
  ["another target than its key", { target: "VIDEO/52" }],
  ["evidence that is not a list", { evidence: "E1" }],
  ["evidence without both versions", { evidence: ["E1", 1] }],
  ["evidence with more than three values", { evidence: ["E1", 1, 1, 1] }],
  ["evidence without a damage fact", { evidence: ["", 1, 1] }],
  ["evidence with a broken evidence version", { evidence: ["E1", 0, 1] }],
  ["evidence with a broken post version", { evidence: ["E1", 1, "1"] }],
];
for (const [kind, overrides] of brokenRecords) holds(`a previous record with ${kind}`, withRecord(overrides));

test("a broken record of a blocked target holds the request", () => {
  const input = {
    targets: [
      target("VIDEO/51", FULL),
      target("VIDEO/52", { description: "다른 설명" }),
      target("VIDEO/53", FULL, { facts: "E3" }),
    ],
    previous: { "VIDEO/52": record(0) },
  };
  assert.deepStrictEqual(shareAnswers(input), { state: "HOLD" });
});

test("a broken record is held before a duplicate target", () => {
  const input = {
    targets: [target("VIDEO/51", FULL), target("VIDEO/51", FULL)],
    previous: { "VIDEO/51": record(0) },
  };
  assert.deepStrictEqual(shareAnswers(input), { state: "HOLD" });
});

const unreadable = () => {
  throw new Error("unreadable");
};
/** `object` with a property that throws when it is read. */
const throwing = (object: object, key: string) => Object.defineProperty(object, key, { enumerable: true, get: unreadable });
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

holds("an input whose targets cannot be read", throwing({}, "targets"));
holds("an input whose previous cannot be read", throwing({ targets: [] }, "previous"));
holds("a target that cannot be read", { targets: [throwing(target("VIDEO/51", FULL), "facts")] });
holds("an answer that cannot be read", withSecond({ answers: throwing({}, "capacity") }));
holds("a record that cannot be read", withPrevious(throwing({}, "VIDEO/51")));
holds("a revoked proxy", revoked());

test("an answer that can be read only once is not read again", () => {
  let reads = 0;
  const answers = Object.defineProperty({}, "description", {
    enumerable: true,
    get: () => (reads++ === 0 ? DESCRIPTION : unreadable()),
  });
  const input = { targets: [target("VIDEO/51", answers, { common: ["description"], local: [] })] };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [row("VIDEO/51", { description: DESCRIPTION })],
    questions: [],
  });
});

test("a field and a target named __proto__ are read, shared and counted from their record", () => {
  // JSON.parse makes `__proto__` an own property, which an object literal does not.
  const answers = JSON.parse(`{ "__proto__": "SELF" }`);
  const list = { common: ["__proto__"], local: [] };
  const previous = JSON.parse(
    `{ "__proto__": { "type": "NCII", "answers": {}, "missing": ["__proto__"], "answerVersion": 3 } }`,
  );
  const input = { targets: [target("__proto__", answers, list), target("VIDEO/52", {}, list)], previous };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [{ ...row("__proto__", answers), answerVersion: 4 }, row("VIDEO/52", answers)],
    questions: [],
  });
});

test("a blocked target with a record is left out, and the others keep their own count", () => {
  const input = {
    targets: [
      target("VIDEO/51", FULL),
      target("VIDEO/52", { ...OWN_52, description: "다른 설명" }),
      target("VIDEO/53", FULL, { facts: "E3" }),
    ],
    previous: { "VIDEO/51": record(2), "VIDEO/53": record(5, { answers: {}, missing: ALL_FIELDS }) },
  };
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [{ ...row("VIDEO/53", FULL), answerVersion: 6 }],
    questions: [],
    blocked: ["VIDEO/51", "VIDEO/52"],
  });
});

test("the input is not changed and nothing is read, written or sent", () => {
  const shared = { targets: [target("VIDEO/51", FULL), target("VIDEO/52", OWN_52)] };
  const inputs = [
    { ...shared, previous: { "VIDEO/51": record(3, { evidence: ["E1", 1, 1], missing: ["z", "a"] }) } },
    { targets: [target("VIDEO/51", FULL), target("VIDEO/52", { description: "다른 설명" })] },
    { targets: [target("VIDEO/51", FULL), target("VIDEO/51", FULL)] },
    withRecord({ answerVersion: 0 }),
  ];
  for (const input of inputs) {
    const snapshot = structuredClone(input);
    const calls = recordGlobalIo(() => void shareAnswers(input));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./share-answers.ts", import.meta.url)), []);
});

/** A draft target of D10, with only what the caller adds before D11. */
function fromSelection(postId: string, answers: Record<string, string | boolean>, evidenceVersion = 1) {
  const draft = selectDraftTarget({
    key: ["C6", "SOCIAL", "PROFILE", postId],
    candidate: "A1",
    version: 2,
    previewRef: `/preview/PROFILE/${postId}/2`,
    type: "NCII",
    reasons: ["NCII"],
    qualified: true,
    basisVersion: 2,
    basisFor: "A1",
    person: "U1",
    facts: "E1",
    evidenceVersion,
  });
  assert.ok(!("state" in draft));
  return { ...draft, target: `${draft.service}/${draft.postId}`, common: COMMON, local: LOCAL, answers };
}

/** The answers video 52 has once the common ones of video 51 reach it. */
const SHARED_52 = { ...OWN_52, capacity: "SELF", description: DESCRIPTION };

test("two draft targets of D10 share their common answers", () => {
  const input = { targets: [fromSelection("17", FULL), fromSelection("18", OWN_52)] };
  const evidence = ["E1", 1, 2];
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [
      { ...row("PROFILE/17", FULL), evidence },
      { ...row("PROFILE/18", SHARED_52, ["timeRange"]), evidence },
    ],
    questions: [ask("timeRange", "PROFILE/18")],
  });
});

test("a newer evidence version of the draft targets raises their answer versions", () => {
  const first = shareAnswers({ targets: [fromSelection("17", FULL), fromSelection("18", OWN_52)] });
  assert.ok("targets" in first);
  // The caller keeps each output row whole, under its target.
  const previous = Object.fromEntries(first.targets.map((it) => [it.target, it]));
  const again = { targets: [fromSelection("17", FULL, 2), fromSelection("18", OWN_52, 2)], previous };
  const newer = { evidence: ["E1", 2, 2], answerVersion: 2 };
  assert.deepStrictEqual(shareAnswers(again), {
    targets: [
      { ...row("PROFILE/17", FULL), ...newer },
      { ...row("PROFILE/18", SHARED_52, ["timeRange"]), ...newer },
    ],
    questions: [ask("timeRange", "PROFILE/18")],
  });
});


class Kept {}
/** `fields` held by something other than a plain object. */
const notPlain: [string, (fields: object) => object][] = [
  ["a Map", (fields) => new Map(Object.entries(fields))],
  ["a Date", (fields) => Object.assign(new Date(0), fields)],
  ["a class instance", (fields) => Object.assign(new Kept(), fields)],
];
for (const [kind, wrap] of notPlain) {
  holds(`an input that is ${kind}`, wrap({ targets: [] }));
  holds(`a target element that is ${kind}`, { targets: [wrap(target("VIDEO/51", FULL))] });
  holds(`answers that are ${kind}`, withSecond({ answers: wrap(OWN_52) }));
  holds(`a previous that is ${kind}`, withPrevious(wrap({ "VIDEO/51": record(3) })));
  holds(`a previous record that is ${kind}`, withPrevious({ "VIDEO/51": wrap(record(3)) }));
}

test("objects without a prototype are read like those of JSON", () => {
  const bare = (fields: object) => Object.assign(Object.create(null), fields);
  const input = bare({
    targets: [bare(target("VIDEO/51", bare(FULL)))],
    previous: bare({ "VIDEO/51": bare(record(3, { answers: bare(FULL) })) }),
  });
  assert.deepStrictEqual(shareAnswers(input), {
    targets: [{ ...row("VIDEO/51", FULL), answerVersion: 3 }],
    questions: [],
  });
});

const BLANK = " \t\n ";
for (const field of ["caseId", "person", "purpose", "facts", "target"]) {
  holds(`a ${field} of whitespace only`, { targets: [target("VIDEO/51", FULL, { [field]: BLANK })] });
}
for (const list of ["common", "local"]) {
  holds(`a ${list} name of whitespace only`, { targets: [target("VIDEO/51", FULL, { [list]: [BLANK] })] });
}
holds("a previous record whose evidence has a damage fact of whitespace only", withRecord({ evidence: [BLANK, 1, 1] }));
