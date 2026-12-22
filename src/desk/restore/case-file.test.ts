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

const INVALID = { state: "INVALID" };

const request = (requestId = "QV1", site = "VIDEO") => ({ site, requestId });

/** The case file of spec case 1, with some of its fields replaced. */
const caseFile = (changes: object = {}) => ({ version: 1, caseId: "C6", requests: [request()], ...changes });

test("cases 2, 3 and 5: an added count, a repeated number and a version of true are refused", () => {
  assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ remaining: 3 }) }), INVALID);
  assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ requests: [request(), request()] }) }), INVALID);
  assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ version: true }) }), INVALID);
  assert.deepStrictEqual(restoreCaseFile({}), INVALID);
});

test("only the number 1 is a known version", () => {
  for (const version of ["1", 0, 2, null, undefined]) {
    assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ version }) }), INVALID, String(version));
  }
});

test("a key that is not listed is refused in the input, the file and a request", () => {
  const proto = (json: string): unknown => JSON.parse(json);
  const inputs: unknown[] = [
    { file: caseFile(), active: true },
    { file: caseFile({ grant: "G1" }) },
    { file: caseFile({ requests: [{ ...request(), code: "RECEIVED" }] }) },
    proto(`{"__proto__":{},"file":${JSON.stringify(caseFile())}}`),
    proto(`{"file":{"__proto__":{},"version":1,"caseId":"C6","requests":[{"site":"VIDEO","requestId":"QV1"}]}}`),
    proto(`{"file":{"version":1,"caseId":"C6","requests":[{"__proto__":{},"site":"VIDEO","requestId":"QV1"}]}}`),
    { file: caseFile({ [Symbol("grant")]: "G1" }) },
  ];
  for (const [index, input] of inputs.entries()) {
    assert.deepStrictEqual(restoreCaseFile(input), INVALID, `input ${index}`);
  }
});

/** Request lists that no case file and no save may hold. */
function brokenLists(): [string, unknown][] {
  return [
    ["no list", undefined],
    ["empty", []],
    ["an object", { 0: request(), length: 1 }],
    ["a hole", [request(), , request("QS9")]],
    ["null", [null]],
    ["an array", [["VIDEO", "QV1"]]],
    ["no requestId", [{ site: "VIDEO" }]],
    ["no site", [{ requestId: "QV1" }]],
    ["a blank requestId", [request(" \t")]],
    ["a numeric requestId", [{ site: "VIDEO", requestId: 1 }]],
    ["an unknown site", [request("QV1", "video")]],
    ["a repeated pair", [request(), request("QS9"), request()]],
    ["one broken item", [request(), request("")]],
  ];
}

const BROKEN_CASE_IDS = ["", "  ", 6, null, undefined];

test("a case file with a broken list or case number is refused whole", () => {
  for (const [name, requests] of brokenLists()) {
    assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ requests }) }), INVALID, name);
  }
  for (const caseId of BROKEN_CASE_IDS) {
    assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ caseId }) }), INVALID, String(caseId));
  }
});

test("a file that is no record is refused", () => {
  for (const file of [[], [caseFile()], JSON.stringify(caseFile()), null, 1]) {
    assert.deepStrictEqual(restoreCaseFile({ file }), INVALID, String(file));
  }
  for (const input of [undefined, null, "file", []]) {
    assert.deepStrictEqual(restoreCaseFile(input), INVALID, String(input));
  }
});

test("one broken entry or case number refuses the whole save", () => {
  for (const [name, entries] of brokenLists()) {
    assert.deepStrictEqual(saveCaseFile({ caseId: "C6", entries }), INVALID, name);
  }
  for (const caseId of BROKEN_CASE_IDS) {
    assert.deepStrictEqual(saveCaseFile({ caseId, entries: [request()] }), INVALID, String(caseId));
  }
  for (const input of [undefined, null, "entries", [], {}]) {
    assert.deepStrictEqual(saveCaseFile(input), INVALID, String(input));
  }
});

test("input that throws when read is INVALID, not an exception", () => {
  const thrower = {
    get caseId(): string {
      throw new Error("boom");
    },
  };
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();

  for (const input of [thrower, revoked.proxy]) {
    assert.deepStrictEqual(saveCaseFile(input), INVALID);
    assert.deepStrictEqual(restoreCaseFile(input), INVALID);
    assert.deepStrictEqual(restoreCaseFile({ file: input }), INVALID);
  }
});

test("numbers are kept untrimmed at any length, and one number on two sites is two reports", () => {
  const long = "Q".repeat(10_000);
  const requests = [request(" QV1 "), request(" QV1 ", "SOCIAL"), request(long)];

  assert.deepStrictEqual(saveCaseFile({ caseId: " C6 ", entries: requests }), {
    file: { version: 1, caseId: " C6 ", requests },
  });
  assert.deepStrictEqual(restoreCaseFile({ file: caseFile({ caseId: " C6 ", requests }) }), {
    caseId: " C6 ",
    requests,
    active: false,
    remaining: 0,
    restored: true,
  });
});
