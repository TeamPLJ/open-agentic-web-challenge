import assert from "node:assert/strict";
import { test } from "node:test";
import { copyAdapter, type CopyCore } from "./copy-adapter.ts";
import { startInvestigation } from "./investigation.ts";
import { Device, type LocalScope, type Receipt } from "./device.ts";
import { finding } from "./photographs.ts";

const scope = { caseId: "local", material: "permitted", grant: "one", kind: "COPY" } as const;
const source = () => new Uint8Array([1, 2, 3]);
function harness(requiresSSCD = false, silent = false) {
  let resolve!: (ok: boolean) => void;
  const tiles = new Promise<boolean>(done => { resolve = done; });
  let begin!: () => void;
  const started = new Promise<void>(done => { begin = done; });
  const results = { allowed: true, version: "1", disposed: 0, freed: 0, compare: 0, expiry: Date.now() + 60000,
    original_destroyed: true, accepted: true, prepared: 0 };
  const core: CopyCore = {
    approved: () => ({ ready: true, copyValidation: results.allowed, requiresSSCD, modelVersion: "1",
      installed: results.version }),
    loadSSCD: async () => assert.fail("PDQ needs no face or SSCD download"),
    async prepareCopy(_, target: LocalScope, _signal, loaded) {
      assert.equal(loaded, false);
      results.prepared++;
      begin();
      const receipt: Receipt = { scope: target, revision: 1, expiresAt: results.expiry, requiresSSCD,
        evaluation: { module: "HASH", modelVersion: "1", ready: true },
        reference: { ref: "reference", source: "COPY", purpose: "HASH", released: true, module: "HASH",
          modelVersion: "1", installed: "1", ready: true, allowed: true, consented: true } };
      return { receipt, accepted: results.accepted, tiles_pending: tiles };
    },
    freeOriginal: async () => {
      results.freed++;
      return { original_destroyed: results.original_destroyed };
    },
    async compareCopy() { results.compare++; return { verdict: "MATCH", performed: ["pdq"], basis: "pdq" }; },
    dispose: () => { results.disposed++; if (!silent) resolve(false); },
  };
  return { adapter: copyAdapter(core), results, resolve, started, core };
}

test("K01 reports tile counts only and rejects a completion flag in place of a tile promise", async () => {
  const { adapter, core, results } = harness();
  const original = core.prepareCopy;
  core.prepareCopy = async (...args) => {
    const prepared = await original(...args);
    args[4]?.({ done: -1, total: 3 });
    args[4]?.({ done: 1, total: 3 });
    return { ...prepared, tiles_pending: true as unknown as Promise<boolean> };
  };
  const progress: unknown[] = [];
  assert.equal(await adapter.prepareCopy(scope, source(), (...args) => progress.push(args)), false);
  assert.deepEqual(progress, [["REGISTER"], ["TILES", 1, 3], ["REGISTRATION_FAILED"]]);
  assert.equal(adapter.current(scope), undefined);
  assert.equal(results.freed, 1);
  assert.equal(results.disposed, 1);
});

test("a missing local SSCD model permits a verified PDQ clue but never a complete negative", async () => {
  const { adapter, resolve } = harness(true);
  resolve(true);
  assert.equal(await adapter.prepareCopy(scope, source()), true);
  const receipt = adapter.current(scope)!;
  const result = await adapter.photos!.compareCopy!(source(), receipt, new AbortController().signal);
  assert.deepEqual(finding(receipt, result), {
    code: "MATCH", signal: "PHOTO_SIMILAR", basis: "pdq", recheck: false, missing: "SSCD" });
  assert.deepEqual(finding(receipt, { verdict: "NO_MATCH", performed: ["pdq"] }),
    { code: "HOLD", recheck: false, missing: "SSCD" });
  adapter.dispose(scope);
});

test("a cancelled worker that never finishes its tiles cannot retain the input", { timeout: 1000 }, async () => {
  const { adapter, started, results } = harness(false, true);
  const bytes = source();
  const pending = adapter.prepareCopy(scope, bytes);
  await started;
  await new Promise<void>(resolve => setImmediate(resolve));
  adapter.dispose(scope);
  assert.equal(await pending, false);
  assert.ok(bytes.every(v => !v));
  assert.equal(results.freed, 1);
  assert.equal(adapter.current(scope), undefined);
});

test("copy only: readiness waits for tiles and release. Content equality is separate from similarity", async () => {
  const { adapter, results, started, resolve } = harness();
  const input = source();
  const work = adapter.prepareCopy(scope, input);
  await started;
  assert.equal(results.freed, 0);
  assert.equal(adapter.current(scope), undefined);
  resolve(true);
  assert.ok(await work);
  assert.equal(results.freed, 1);
  assert.ok(input.every(x => !x));
  const receipt = adapter.current(scope)!;
  const signal = new AbortController().signal;
  assert.equal(adapter.photos!.compareFaces, undefined);
  assert.ok(await adapter.photos!.identical!(source(), receipt, signal));
  assert.ok(!await adapter.photos!.identical!(new Uint8Array([1, 3]), receipt, signal));
  assert.equal((await adapter.photos!.compareCopy!(source(), receipt, signal)).verdict, "MATCH");
  assert.equal(results.compare, 1);
  results.version = "new";
  assert.equal(adapter.current(scope), undefined);
  assert.equal(results.disposed, 1);
  await assert.rejects(adapter.photos!.compareCopy!(source(), receipt, signal));
});

for (const mode of ["tiles", "expired", "release", "rejected", "aborted", "unverified", "changed"]) {
  test("no copy reference after " + mode, async () => {
    const { results, adapter, resolve, started } = harness();
    if (mode === "expired") results.expiry = Date.now() - 1;
    if (mode === "release") results.original_destroyed = false;
    if (mode === "rejected") results.accepted = false;
    if (mode === "unverified") results.allowed = false;
    const input = source();
    const pending = adapter.prepareCopy(scope, input);
    if (mode !== "unverified") await started;
    if (mode === "aborted") adapter.dispose(scope);
    if (mode === "changed") results.version = "another";
    resolve(mode !== "tiles");
    assert.equal(await pending, false);
    assert.ok(input.every(x => !x));
    assert.equal(adapter.current(scope), undefined);
    assert.equal(results.disposed, 1);
    assert.equal(results.prepared, mode === "unverified" ? 0 : 1);
  });
}

test("only the COPY consent of this case can start the adapter. Withdrawal stops pending tiles", async t => {
  const { adapter, results, started } = harness();
  t.mock.method(Device.prototype, "installed", () => adapter);
  const desk = startInvestigation({ caseId: "test", person: "adult", type: "NCII", types: ["NCII"], region: "US",
    subject: "SELF_ADULT", intimate: true }, () => undefined);
  assert.ok("prepareCopy" in desk);
  const denied = source();
  assert.equal(await desk.prepareCopy(denied), false);
  assert.ok(denied.every(x => !x));
  desk.request("COPY", { consented: true, source: "COPY", material: "one" });
  const input = source();
  const job = desk.prepareCopy(input);
  await started;
  desk.revoke("COPY");
  assert.ok(input.every(x => !x));
  assert.equal(await job, false);
  assert.equal(results.disposed, 1);
  desk.close();
});
