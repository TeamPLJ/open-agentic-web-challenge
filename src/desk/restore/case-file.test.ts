import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "../testing/io-guard.ts";
import { restoreCaseFile, saveCaseFile } from "./case-file.ts";

test("case 1: a case file is restored with no grant and no calls left", () => {
  const file = { version: 1, caseId: "C6", requests: [{ site: "VIDEO", requestId: "QV1" }] };

  assert.deepStrictEqual(restoreCaseFile({ file }), {
    caseId: "C6",
    requests: [{ site: "VIDEO", requestId: "QV1" }],
    active: false,
    remaining: 0,
    restored: true,
  });
});

test("case 4: only the version, case number and request numbers are saved", () => {
  const entries = [{ site: "VIDEO", requestId: "QV1", code: "UNKNOWN_OUTCOME", revision: 0 }];

  assert.deepStrictEqual(saveCaseFile({ caseId: "C6", entries }), {
    file: { version: 1, caseId: "C6", requests: [{ site: "VIDEO", requestId: "QV1" }] },
  });
});

/** Two attempts whose codes differ, one of them with the fields a report result carries. */
function attempts() {
  return {
    caseId: "C6",
    entries: [
      { site: "SOCIAL", requestId: "QS9", code: "RECEIVED", revision: 2, receiptId: "RC1", answers: {}, approval: "AP1" },
      { site: "VIDEO", requestId: "QV1", code: "UNKNOWN_OUTCOME", revision: 0 },
    ],
  };
}

const PAIRS = [
  { site: "SOCIAL", requestId: "QS9" },
  { site: "VIDEO", requestId: "QV1" },
];

test("every attempted report survives a save, a string and a restore, in order", () => {
  const saved = saveCaseFile(attempts());
  assert.ok("file" in saved);
  const text = JSON.stringify(saved.file);

  assert.deepStrictEqual(JSON.parse(text), { version: 1, caseId: "C6", requests: PAIRS });
  assert.deepStrictEqual(restoreCaseFile({ file: JSON.parse(text) }), {
    caseId: "C6",
    requests: PAIRS,
    active: false,
    remaining: 0,
    restored: true,
  });
});

test("the inputs are left unchanged and the lists handed out are new copies", () => {
  const input = attempts();
  const saved = saveCaseFile(input);
  assert.ok("file" in saved);
  const file = structuredClone(saved.file);
  const restored = restoreCaseFile({ file });
  assert.ok("requests" in restored);

  assert.deepStrictEqual(input, attempts());
  assert.deepStrictEqual(file, saved.file);
  assert.notStrictEqual(saved.file.requests[0], input.entries[0]);
  assert.notStrictEqual(restored.requests, file.requests);
  assert.notStrictEqual(restored.requests[0], file.requests[0]);
});

test("saving and restoring neither load nor touch anything that does input or output", () => {
  const calls = recordGlobalIo(() => {
    const saved = saveCaseFile(attempts());
    assert.ok("file" in saved);
    restoreCaseFile({ file: saved.file });
  });

  assert.deepStrictEqual(calls, []);
  assert.deepStrictEqual(externalImports(new URL("./case-file.ts", import.meta.url)), []);
});
