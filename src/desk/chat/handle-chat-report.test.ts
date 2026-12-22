import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { handleChat } from "./handle-chat.ts";

/** The report of case 9 in issue #22. */
const REPORT = { counts: { HELD: 1 }, items: [{ target: "VIDEO/52", outcome: "HELD", reasonCode: "NO_EVIDENCE" }], receipts: [] };
const STOP = { state: "STOP", calls: 0 };

test("case 9: a public report is displayed", () => {
  assert.deepStrictEqual(handleChat({ public: true, report: structuredClone(REPORT) }), { display: REPORT });
});

test("the report of D13's output is displayed as it is", () => {
  const report = Object.freeze(structuredClone(REPORT));
  const output = handleChat({ public: true, report, deletionVerified: false });
  assert.ok("display" in output);
  assert.strictEqual(output.display, report);
  assert.deepStrictEqual(report, REPORT);
});

test("a report comes before settings, a state, a reply and a message", () => {
  const input = { public: true, start: true, message: "a", reply: "b", state: "REPLAN", settings: { mode: "DEFAULT" } };
  assert.deepStrictEqual(handleChat({ ...input, report: REPORT }), { display: REPORT });
});

for (const [name, report] of [
  ["null", null],
  ["a string", "0 submitted"],
  ["a number", 0],
  ["an array", [REPORT]],
] as const) {
  test(`stops on a report that is ${name}`, () => {
    assert.deepStrictEqual(handleChat({ public: true, start: true, message: "a", report }), STOP);
  });
}

test("a report that is not public is not displayed", () => {
  for (const shown of [false, "true", undefined]) {
    assert.deepStrictEqual(handleChat({ public: shown, report: REPORT }), STOP);
  }
});

test("showing a report reads and writes nothing and calls nothing", () => {
  assert.deepStrictEqual(recordGlobalIo(() => void handleChat({ public: true, report: REPORT })), []);
  assert.deepStrictEqual(externalImports(new URL("./handle-chat.ts", import.meta.url)), []);
});
