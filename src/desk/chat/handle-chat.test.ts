import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { handleChat } from "./handle-chat.ts";

/** The whole input of case 1 in issue #22; the other cases replace one value of it. */
const BASE = { start: true, public: true, message: " 계정명부터 찾기 " };
const STOP = { state: "STOP", calls: 0 };

test("case 1: a public message goes to Intake, trimmed", () => {
  assert.deepStrictEqual(handleChat({ ...BASE }), { agent: "Intake", message: "계정명부터 찾기" });
});

test("case 2: a blank message stops", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, message: " " }), STOP);
});

test("case 3: a message that is not public stops", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, public: false }), STOP);
});

test("case 5: a public reply is displayed", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, reply: "후보를 확인해 주세요." }), { display: "후보를 확인해 주세요." });
});

for (const [name, input] of [
  ["no input", undefined],
  ["null", null],
  ["a string", "계정명부터 찾기"],
  ["an array", [BASE]],
  ["a class instance", Object.assign(new (class {})(), BASE)],
  ["a value that throws when read", { ...BASE, get message(): string { throw new Error("broken"); } }],
  ["public as a string", { ...BASE, public: "true" }],
  ["start as a string", { ...BASE, start: "true" }],
  ["no start", { public: true, message: "a" }],
  ["a message that is not a string", { ...BASE, message: 7 }],
  ["an empty reply", { ...BASE, reply: "" }],
  ["a blank reply", { ...BASE, reply: " \n " }],
  ["a reply that is not a string", { ...BASE, reply: { text: "a" } }],
  ["a reply that is not public", { ...BASE, public: false, reply: "a" }],
] as const) {
  test(`stops on ${name}`, () => assert.deepStrictEqual(handleChat(input), STOP));
}

test("leaves the input as it is", () => {
  const input = Object.freeze({ ...BASE, extra: Object.freeze({ kept: true }) });
  const before = structuredClone(input);
  handleChat(input);
  assert.deepStrictEqual(input, before);
});

test("reads and writes nothing and calls nothing", () => {
  const calls = recordGlobalIo(() => {
    handleChat({ ...BASE });
    handleChat({ ...BASE, reply: "a" });
  });
  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(externalImports(new URL("./handle-chat.ts", import.meta.url)), []);
});
