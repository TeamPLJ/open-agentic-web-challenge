import assert from "node:assert/strict";
import { test } from "node:test";
import { externalImports, recordGlobalIo } from "./io-guard.ts";

// The guard is only worth something if it notices I/O, so check that it does.
test("the I/O guard records a fetch call and a storage access, then restores the globals", () => {
  const original = globalThis.fetch;
  const calls = recordGlobalIo(() => {
    void globalThis.fetch("https://example.invalid");
    const storage = (globalThis as unknown as Record<string, { setItem: unknown }>)["sessionStorage"];
    void storage?.setItem;
  });
  assert.deepStrictEqual(calls, ["fetch", "sessionStorage.setItem"]);
  assert.equal(globalThis.fetch, original);
});

test("the I/O guard lists a non-relative import", () => {
  assert.deepStrictEqual(externalImports(new URL("./io-guard.ts", import.meta.url)), ["node:fs"]);
});
