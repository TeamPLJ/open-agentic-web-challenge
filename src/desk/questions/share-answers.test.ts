import assert from "node:assert/strict";
import { test } from "node:test";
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
