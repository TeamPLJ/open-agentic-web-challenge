import assert from "node:assert/strict";
import { test } from "node:test";
import { handleChat } from "./handle-chat.ts";

const BASE = { start: true, public: true, message: " 계정명부터 찾기 " };
const STOP = { state: "STOP", calls: 0 };

test("case 4: settings are passed on as they are", () => {
  const settings = { mode: "BYOK", provider: "model.example", model: "demo" };
  assert.deepStrictEqual(handleChat({ ...BASE, settings }), {
    settings: { mode: "BYOK", provider: "model.example", model: "demo" },
  });
});

test("case 6: a key among the settings stops", () => {
  assert.deepStrictEqual(handleChat({ ...BASE, settings: { mode: "BYOK", key: "marker" } }), STOP);
});

for (const settings of [{ mode: "DEFAULT" }, { mode: "BYOK" }]) {
  test(`accepts ${JSON.stringify(settings)}`, () => {
    assert.deepStrictEqual(handleChat({ public: true, settings }), { settings });
  });
}

for (const [name, settings] of [
  ["null", null],
  ["a string", "BYOK"],
  ["an array", []],
  ["no mode", { model: "demo" }],
  ["an unknown mode", { mode: "LOCAL" }],
  ["a blank value", { mode: "BYOK", model: " " }],
  ["a value that is not a string", { mode: "BYOK", model: 7 }],
  ["an undefined value", { mode: "BYOK", provider: undefined }],
  ["DEFAULT with a model", { mode: "DEFAULT", model: "demo" }],
  ["a hidden extra key", Object.defineProperty({ mode: "BYOK" }, "key", { value: "marker" })],
] as const) {
  test(`settings with ${name} stop`, () => {
    assert.deepStrictEqual(handleChat({ ...BASE, settings }), STOP);
  });
}

test("settings that are not public stop", () => {
  assert.deepStrictEqual(handleChat({ public: false, settings: { mode: "DEFAULT" } }), STOP);
  assert.deepStrictEqual(handleChat({ public: "true", settings: { mode: "DEFAULT" } }), STOP);
});
