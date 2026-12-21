import assert from "node:assert/strict";
import { test } from "node:test";
import { newCaseId, obtainCaseId } from "./case-id.ts";
import { blockedStorage, fullStorage, memoryStorage } from "./fake-storage.ts";

const FIRST = "C" + "1".repeat(32);
const SECOND = "C" + "2".repeat(32);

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
  const ids = [FIRST, SECOND];
  const issue = () => ids.shift()!;
  assert.equal(obtainCaseId(storage, issue), FIRST);
  assert.equal(obtainCaseId(storage, issue), FIRST);
  assert.deepEqual(ids, [SECOND]);
});

test("a failed write yields no case id and leaves nothing saved", () => {
  const storage = memoryStorage();
  assert.equal(obtainCaseId(fullStorage(storage), () => "C6"), undefined);
  assert.equal(storage.saved.size, 0);
});

test("unreadable storage yields no case id and writes nothing", () => {
  const storage = memoryStorage();
  assert.equal(obtainCaseId(blockedStorage(storage), () => "C6"), undefined);
  assert.equal(storage.saved.size, 0);
});

const MALFORMED = ["", "C6", "c" + "1".repeat(32), "C" + "A".repeat(32), "C" + "1".repeat(31), FIRST + "1", ` ${FIRST}`];

test("a malformed saved value is replaced by a newly issued and saved case id", () => {
  for (const value of MALFORMED) {
    const storage = memoryStorage();
    obtainCaseId(storage, () => value);

    assert.equal(obtainCaseId(storage, () => SECOND), SECOND, JSON.stringify(value));
    assert.deepEqual([...storage.saved.values()], [SECOND]);
  }
});

test("a malformed saved value that cannot be replaced yields no case id", () => {
  const storage = memoryStorage();
  obtainCaseId(storage, () => "C6");

  assert.equal(obtainCaseId(fullStorage(storage), () => SECOND), undefined);
});
