import assert from "node:assert/strict";
import { test } from "node:test";
import { startDesk } from "./start-desk.ts";

function memoryStorage() {
  const saved = new Map<string, string>();
  return {
    saved,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  };
}

test("a start signal opens a consultation with the issued case id and saves it", () => {
  const storage = memoryStorage();
  const input = { resume: false, start: true, issued: "C6" };

  assert.deepStrictEqual(startDesk(input, storage, () => "C6"), { route: "INTAKE", caseId: "C6" });
  assert.deepStrictEqual([...storage.saved.values()], ["C6"]);
});

test("resume wins over start and writes nothing", (t) => {
  const storage = memoryStorage();
  const setItem = t.mock.method(storage, "setItem");

  assert.deepStrictEqual(startDesk({ resume: true, start: true }, storage), { route: "RESTORE" });
  assert.equal(setItem.mock.callCount(), 0);
});

test("starting twice keeps the same case id", () => {
  const storage = memoryStorage();

  const first = startDesk({ start: true }, storage);
  const second = startDesk({ start: true }, storage);

  assert.equal(first.route, "INTAKE");
  assert.deepStrictEqual(second, first);
});

test("a failed write leaves the desk waiting with nothing saved", () => {
  const storage = memoryStorage();
  const full = {
    getItem: storage.getItem,
    setItem: () => {
      throw new DOMException("storage is full", "QuotaExceededError");
    },
  };

  assert.deepStrictEqual(startDesk({ start: true }, full), { route: "WAIT" });
  assert.equal(storage.saved.size, 0);
});

test("starting and resuming send no network request and save only one key", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response());
  const storage = memoryStorage();

  for (const input of [{ start: true }, { start: false }, { resume: true }]) {
    startDesk(input, storage);
  }

  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(storage.saved.size, 1);
});

test("an issued value in the input is ignored when no issuer is passed", () => {
  const result = startDesk({ start: true, issued: "C6" }, memoryStorage());

  assert.equal(result.route, "INTAKE");
  assert.match(result.caseId ?? "", /^C[0-9a-f]{32}$/);
});
