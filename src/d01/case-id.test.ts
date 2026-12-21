import assert from "node:assert/strict";
import { test } from "node:test";
import { newCaseId, obtainCaseId } from "./case-id.ts";

function memoryStorage() {
  const saved = new Map<string, string>();
  return {
    saved,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  };
}

test("a new case id is C followed by 32 lowercase hex characters, different each time", () => {
  const ids = Array.from({ length: 100 }, () => newCaseId());
  for (const id of ids) assert.match(id, /^C[0-9a-f]{32}$/);
  assert.equal(new Set(ids).size, ids.length);
});

test("an issued case id is returned and saved under a single key", () => {
  const storage = memoryStorage();
  assert.equal(obtainCaseId(storage, () => "C6"), "C6");
  assert.deepEqual([...storage.saved.values()], ["C6"]);
});

test("a saved case id is returned again without issuing a new one", () => {
  const storage = memoryStorage();
  let issued = 0;
  const issue = () => `C${++issued}`;
  assert.equal(obtainCaseId(storage, issue), "C1");
  assert.equal(obtainCaseId(storage, issue), "C1");
  assert.equal(issued, 1);
});

test("a failed write yields no case id and leaves nothing saved", () => {
  const storage = memoryStorage();
  const full = {
    getItem: storage.getItem,
    setItem: () => {
      throw new DOMException("storage is full", "QuotaExceededError");
    },
  };
  assert.equal(obtainCaseId(full, () => "C6"), undefined);
  assert.equal(storage.saved.size, 0);
});

test("unreadable storage yields no case id and writes nothing", () => {
  const storage = memoryStorage();
  const blocked = {
    getItem: () => {
      throw new DOMException("access denied", "SecurityError");
    },
    setItem: storage.setItem,
  };
  assert.equal(obtainCaseId(blocked, () => "C6"), undefined);
  assert.equal(storage.saved.size, 0);
});
