import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { updateCard } from "./update-card.ts";

const INVALID = { state: "INVALID" };

const PAIR = { site: "VIDEO", requestId: "QV1" };
const PENDING = { ...PAIR, receiptId: "RV1", code: "PENDING", revision: 1 };

function cardInput(overrides: Record<string, unknown> = {}) {
  return {
    caseId: "C6",
    entries: [],
    attempts: [PAIR],
    response: PENDING,
    sites: ["SOCIAL", "VIDEO"],
    accountVerified: true,
    waiting: ["VIDEO/52"],
    ...overrides,
  };
}

test("`waiting` is a list of post positions `service/postId`", () => {
  for (const waiting of ["VIDEO/52", ["VIDEO"], ["VIDEO/52/1"], ["OTHER/52"], ["VIDEO/a b"], ["VIDEO/52 she said"], [" "], [52]]) {
    assert.deepStrictEqual(updateCard(cardInput({ waiting })), INVALID, JSON.stringify(waiting));
  }
});

/** An object whose `key` throws when read. */
function throwing(key: string, base: object = {}) {
  return Object.defineProperty({ ...base }, key, {
    enumerable: true,
    get(): never {
      throw new Error("unreadable");
    },
  });
}

function revoked() {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
}

test("a value that throws when read is INVALID, in both modes", () => {
  for (const input of [
    throwing("entries", cardInput()),
    cardInput({ response: throwing("code", PENDING) }),
    cardInput({ waiting: revoked() }),
    throwing("investigation"),
    { entries: [throwing("site")], investigation: [] },
    { entries: [], investigation: revoked() },
  ]) {
    assert.deepStrictEqual(updateCard(input), INVALID);
  }
});

/** A copy of `value` in which every property and item can be read once only. */
function readableOnce(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  const copy: object = Array.isArray(value) ? new Array(value.length) : {};
  for (const [key, item] of Object.entries(value)) {
    const inner = readableOnce(item);
    let reads = 0;
    Object.defineProperty(copy, key, {
      enumerable: true,
      get() {
        reads += 1;
        if (reads > 1) throw new Error(`${key} was read twice`);
        return inner;
      },
    });
  }
  return copy;
}

const NEED_INFO = { ...PENDING, code: "NEED_INFO", revision: 2, service: "VIDEO", postId: "51", missing: ["description"] };
const UNKNOWN = { site: "SOCIAL", requestId: "QF", code: "UNKNOWN_OUTCOME", revision: 0 };
const ASSESSMENT = {
  key: ["C6", "VIDEO", "VIDEO", "51"],
  candidate: "A51",
  version: 1,
  decision: { qualified: true, basisFor: "A51", basisVersion: 1 },
  form: { target: "VIDEO/51", missing: ["description"] },
};
const HELD = { target: "VIDEO/52", outcome: "HELD", reasonCode: "NO_EVIDENCE" };

/** One input of each kind of result. */
function everyKind() {
  const unwritten = { response: null, requests: [PAIR] };
  return [
    cardInput({ entries: [UNKNOWN, PENDING], response: NEED_INFO }),
    cardInput({ ...unwritten, state: "UNKNOWN_OUTCOME" }),
    cardInput({ ...unwritten, state: "REJECTED", code: "CONFLICT" }),
    cardInput({ ...unwritten, lookupCode: "NOT_FOUND" }),
    { entries: [NEED_INFO, UNKNOWN], investigation: [HELD], caseId: "C6", assessments: [ASSESSMENT] },
    {
      entries: [{ ...PAIR, code: "REJECTED", rejectCode: "CONFLICT", revision: 0 }],
      investigation: [HELD],
      attempts: [{ ...PAIR, purpose: "REPORT" }],
    },
  ];
}

test("each value is read once", () => {
  for (const input of everyKind()) {
    const expected = updateCard(input);
    assert.ok(!("state" in expected) || expected.state !== "INVALID");
    assert.deepStrictEqual(updateCard(readableOnce(input)), expected, JSON.stringify(input));
  }
});

/** `value` as a class instance with the same own properties. */
function instanceOf(value: object) {
  return Object.assign(new (class Other {})(), value);
}

test("only plain objects are read", () => {
  for (const input of [
    instanceOf(cardInput()),
    cardInput({ response: instanceOf(PENDING) }),
    cardInput({ entries: [instanceOf(PENDING)] }),
    cardInput({ attempts: [instanceOf(PAIR)] }),
    cardInput({ response: null, state: "UNKNOWN_OUTCOME", requests: [instanceOf(PAIR)] }),
    instanceOf({ entries: [], investigation: [] }),
    { entries: [], investigation: [instanceOf(HELD)] },
    { entries: [], caseId: "C6", assessments: [instanceOf(ASSESSMENT)] },
    { entries: [], caseId: "C6", assessments: [{ ...ASSESSMENT, decision: instanceOf({ state: "HOLD" }) }] },
    { entries: [], caseId: "C6", assessments: [{ ...ASSESSMENT, form: instanceOf(ASSESSMENT.form) }] },
  ]) {
    assert.deepStrictEqual(updateCard(input), INVALID, JSON.stringify(input));
  }
});

test("an object without a prototype is plain", () => {
  const bare = Object.assign(Object.create(null), cardInput({ response: Object.assign(Object.create(null), PENDING) }));
  assert.deepStrictEqual(updateCard(bare), updateCard(cardInput()));
});

test("what a form misses is a list of names, not blank", () => {
  for (const missing of [[1], [" "], [null], new Array(1)]) {
    const assessments = [{ ...ASSESSMENT, form: { ...ASSESSMENT.form, missing } }];
    assert.deepStrictEqual(updateCard({ entries: [], caseId: "C6", assessments }), INVALID, JSON.stringify(missing));
  }
});

test("an unknown extra key is ignored and never read", () => {
  for (const input of everyKind()) {
    assert.deepStrictEqual(updateCard(throwing("attempt", input)), updateCard(input), JSON.stringify(input));
  }
});

/** Every object and array inside `value`, itself included. */
function objectsIn(value: unknown): object[] {
  if (typeof value !== "object" || value === null) return [];
  return [value, ...Object.values(value).flatMap(objectsIn)];
}

test("no call reads or writes anything, the input stays, and the output is new", () => {
  for (const input of [...everyKind(), cardInput({ accountVerified: false }), cardInput({ entries: [PENDING, PENDING] })]) {
    const snapshot = structuredClone(input);
    let output: unknown;
    const calls = recordGlobalIo(() => void (output = updateCard(input)));
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(input, snapshot);
    const given = new Set(objectsIn(input));
    assert.deepStrictEqual(objectsIn(output).filter((object) => given.has(object)), [], JSON.stringify(input));
  }
});

test("the module imports nothing outside the project", () => {
  assert.deepStrictEqual(externalImports(new URL("./update-card.ts", import.meta.url)), []);
});

test("stored entries that are broken or name one pair twice are INVALID in both modes", () => {
  for (const entries of [[{ ...PENDING, revision: "1" }], [PENDING, UNKNOWN, { ...PENDING, revision: 2 }]]) {
    assert.deepStrictEqual(updateCard(cardInput({ entries })), INVALID, JSON.stringify(entries));
    assert.deepStrictEqual(updateCard({ entries, investigation: [] }), INVALID, JSON.stringify(entries));
  }
});

test("every INVALID result is a new object", () => {
  const refused = [
    null,
    cardInput({ accountVerified: false }),
    cardInput({ response: null }),
    cardInput({ response: { ...PENDING, receiptId: "" } }),
    cardInput({ state: "UNKNOWN_OUTCOME" }),
    cardInput({ response: null, state: "UNKNOWN_OUTCOME", requests: [] }),
    cardInput({ response: null, state: "REJECTED", code: "OTHER" }),
    cardInput({ response: null, state: "REJECTED", code: "CONFLICT", requests: [] }),
    cardInput({ response: null, lookupCode: "OTHER" }),
    { entries: [], investigation: "" },
    throwing("investigation"),
  ];
  for (const input of refused) {
    const first = updateCard(input);
    assert.deepStrictEqual(first, INVALID, String(refused.indexOf(input)));
    Object.assign(first, { state: "CHANGED" });
    assert.deepStrictEqual(updateCard(input), INVALID, String(refused.indexOf(input)));
  }
});
