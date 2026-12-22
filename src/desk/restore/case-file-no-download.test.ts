import assert from "node:assert/strict";
import { test } from "node:test";

// A file of its own: `node --test` gives it a fresh process, so the import below
// is the first evaluation of the adapter, with the traps already in place.
test("without a call to downloadCaseFile, nothing touches document or URL objects", async (t) => {
  // Recorded rather than thrown, because `readCaseFile` catches exceptions.
  const touched: string[] = [];
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    get() {
      touched.push("document");
      return undefined;
    },
  });
  t.after(() => Reflect.deleteProperty(globalThis, "document"));
  for (const method of ["createObjectURL", "revokeObjectURL"] as const) {
    t.mock.method(URL, method, () => {
      touched.push(method);
      return "";
    });
  }

  const { readCaseFile } = await import("./case-file-adapter.ts");
  const { saveCaseFile } = await import("./case-file.ts");
  const saved = saveCaseFile({ caseId: "C6", entries: [{ site: "VIDEO", requestId: "QV1" }] });
  assert.ok("file" in saved);
  const restored = await readCaseFile(new Blob([JSON.stringify(saved.file)]));
  assert.ok("restored" in restored);

  assert.deepStrictEqual(touched, []);
});
