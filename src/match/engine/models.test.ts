import assert from "node:assert/strict";
import test from "node:test";
import { has, loadModel, run } from "./models.js";

test("withdrawal keeps the other comparison running and stops the last worker even mid-call", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "Worker");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "Worker", previous);
    else Reflect.deleteProperty(globalThis, "Worker");
  });
  let terminated = 0;
  class TestWorker {
    onmessage!: (event: unknown) => void;
    postMessage({ id, type }: {id: number; type: string}) {
      if (type === "load") this.onmessage({ data: { id, ok:true, inputs:["x"] } });
    }
    terminate() { terminated++; }
  }
  Object.defineProperty(globalThis, "Worker", { configurable:true, value:TestWorker });
  const a = new AbortController(), b = new AbortController();
  await loadModel("det", new ArrayBuffer(1), a.signal);
  await loadModel("sscd", new ArrayBuffer(1), b.signal);
  a.abort();
  assert.equal(terminated, 0);
  assert.equal(has("sscd"), true);
  const pending = assert.rejects(run("sscd", {}));
  b.abort();
  assert.equal(terminated, 1);
  assert.equal(has("sscd"), false);
  await pending;
});
