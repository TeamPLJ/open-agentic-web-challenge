import assert from "node:assert/strict";
import { test } from "node:test";
import { faceAdapter, type FaceCore } from "./face-adapter.ts";
import { Device, type LocalScope } from "./device.ts";
import { startInvestigation } from "./investigation.ts";
import { finding, type ImageResult, type ReceivePhoto } from "./photographs.ts";

const scope: LocalScope = { caseId: "local", grant: "g", material: "selfies", kind: "FACE_PAST" };
const choice = { source: "SELF", consented: true, direct: true, material: scope.material } as const;
const images = () => [new Uint8Array([1]), new Uint8Array([2])];
const cid = "0123456789abcdef";
const match: ImageResult = { verdict: "MATCH", basis: "face", performed: ["face"], crossChecked: true };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}

function harness() {
  const config = { ready: true, faceValidation: true, installed: "version1", modelVersion: "version1" };
  const status = { case_id: cid, from_records: 2, expires_in: 50, expiresAt: Date.now() + 50_000 };
  const log = { models: [] as string[], destroyed: [] as string[], photos: 0, templates: 0, comparisons: 0 };
  const core: FaceCore = {
    approved: () => config,
    async loadModel(name) { log.models.push(name); },
    async createCase(options) {
      assert.deepEqual(options, { consent: true });
      return { case_id: cid, ttl_sec: 60 };
    },
    async intake(id, photo, name, mode) {
      assert.equal(id, cid);
      assert.equal(name, "reference");
      assert.equal(mode, "face");
      assert.equal(photo.size, 1);
      return { accepted: true, faces: 1, original_destroyed: true, record_id: String(++log.photos) };
    },
    async makeRecord() { log.templates++; },
    faceStatus: () => status,
    async compareFaces(_bytes, receipt, _signal, recheck) {
      assert.equal(receipt.reference.case_id, cid);
      log.comparisons++;
      recheck?.();
      return { ...match, faces: [{ recheck: true }], score: 123, bbox: "private" };
    },
    destroy(id) { log.destroyed.push(id); },
  };
  const module = faceAdapter(core, async (permit, load) => {
    assert.equal(permit.purpose, "FACE_PAST");
    assert.ok(permit.current());
    for (const name of ["det", "auraface", "sface"] as const) await load(name, new ArrayBuffer(1));
  });
  return { core, config, status, log, module };
}

test("K02 accepts only released single-face records, approved versions and a live matching template", async () => {
  for (const mode of ["one", "wrong kind", "version", "not validated", "rejected", "two faces", "retained", "duplicate",
    "count", "expired", "zero", "foreign", "vault lost", "changed during intake"]) {
    const { module, log, core, config, status } = harness();
    const photos = images();
    const target = { ...scope };
    if (mode === "one") photos.pop();
    if (mode === "wrong kind") target.kind = "COPY";
    if (mode === "version") config.installed = "version2";
    if (mode === "not validated") config.faceValidation = false;
    if (mode === "count") status.from_records = 3;
    if (mode === "expired") status.expiresAt = Date.now();
    if (mode === "zero") status.expires_in = 0;
    if (mode === "foreign") status.case_id = "abcdef0123456789";
    if (mode === "vault lost") core.faceStatus = () => { throw Error("private"); };
    const intake = core.intake;
    core.intake = async (...params) => {
      const record = await intake(...params);
      if (mode === "changed during intake") config.modelVersion = config.installed = "version2";
      if (mode === "rejected") record.accepted = false;
      if (mode === "two faces") record.faces = 2;
      if (mode === "retained") record.original_destroyed = false;
      if (mode === "duplicate") record.record_id = "1";
      return record;
    };
    assert.equal(await module.prepareFaces(target, photos), false, mode);
    assert.equal(module.current(target), undefined, mode);
    assert.ok(photos.every(p => p[0] === 0), mode);
    const denied = ["one", "wrong kind", "version", "not validated"].includes(mode);
    assert.equal(log.models.length, denied ? 0 : 3, mode);
    assert.deepEqual(log.destroyed, denied ? [] : [cid], mode);
  }
});

test("K02 cancellation during creation also destroys a case returned by a late worker", async () => {
  const { module, core, log } = harness();
  const started = deferred<void>();
  const finish = deferred<Awaited<ReturnType<FaceCore["createCase"]>>>();
  core.createCase = async () => { started.resolve(); return finish.promise; };
  const photos = images();
  const preparing = module.prepareFaces(scope, photos);
  await started.promise;
  module.destroy(scope);
  assert.ok(photos.every(p => !p[0]));
  finish.resolve({ case_id: cid, ttl_sec: 60 });
  assert.equal(await preparing, false);
  assert.deepEqual(log.destroyed, [cid]);
  assert.equal(log.photos, 0);
});

const usage = { remote: 1, depth: 0, agent: 0, parallel: 0, seconds: 0 };
const budget = { chain: [], restored: false, limits: { ...usage, remote: 5 }, projected: usage };
const post = { site: "VIDEO", service: "VIDEO", postId: "51", public: true, version: 1, code: "MATCH" };

function scene() {
  const h = harness();
  const device = new Device({ FACE_PAST: h.module });
  const owner = { caseId: scope.caseId, person: "self" };
  const context = { ...owner, site: "VIDEO", origin: "https://video.example", tab: "tab", space: 1,
    account: "user", session: "session", expires: Date.now() + 65_000 };
  const desk = startInvestigation({ ...owner, type: "NCII", types: ["NCII"], intimate: true, region: "US",
    subject: "SELF_ADULT", clue: "https://video.example/VIDEO/51" }, () => context, undefined, device);
  assert.ok("authorize" in desk);
  assert.equal(desk.request("FACE_PAST", choice), undefined);
  desk.authorize("VIDEO", { lookup: true, scope: "TARGETS" });
  const plan = desk.plan({ site: "VIDEO", type: "NCII", clue: "URL" }, budget);
  assert.ok("purpose" in plan);
  const row = desk.receive(plan, post)!;
  const receive: ReceivePhoto = async ({ signal, engine, receipt, row, current }) => {
    assert.ok(current());
    assert.equal(engine.compareCopy, undefined);
    const result = await engine.compareFaces!(new Uint8Array([3]), receipt, signal);
    if (current()) desk.confirmPublication(row, post);
    return { finding: finding(receipt, result), same: false };
  };
  const run = () => desk.match({ kind: "FACE_PAST", candidateRef: row.candidate }, budget, receive);
  return { ...h, desk, context, device, run, row };
}

test("D05 → K02 → processed photo → K04: a recheck remains visible without raw outputs or a write grant", async () => {
  const { desk, log, run, row, device } = scene();
  desk.request("COPY", { source: "COPY", consented: true, material: "copy" });
  desk.request("FACE_PAST", { ...choice, direct: false });
  const denied = images();
  assert.equal(await desk.prepareFaces(denied), false);
  assert.ok(denied.every(p => !p[0]));
  assert.deepEqual(log.models, []);
  const steps: string[] = [];
  const grant = desk.request("FACE_PAST", choice)!;
  assert.ok(await desk.prepareFaces(images(), step => steps.push(step)));
  assert.deepEqual(log.models, ["det", "auraface", "sface"]);
  assert.equal(await run(), "MATCH");
  assert.deepEqual(steps, ["MODELS", "REGISTER", "REGISTER", "REGISTER", "COMPARE", "RECHECK", "READY"]);
  assert.equal(log.templates, 1);
  const report = desk.progress(budget);
  assert.deepEqual(report.performed[0].finding, { code: "MATCH", signal: "FACE_SIMILAR", basis: "face", recheck: true });
  assert.equal(report.skipped[0].reason, "NOT_READY");
  assert.equal(report.state, "HOLD");
  assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" });
  assert.doesNotMatch(JSON.stringify([report, desk.plannerView(budget)]), /score|bbox|private|0123456789abcdef|selfies|version1/);
  device.replace("COPY", harness().module);
  assert.equal(grant.aborted, false);
  assert.equal(desk.progress(budget).performed.length, 1);
  desk.revoke("FACE_PAST");
  assert.equal(grant.aborted, true);
  assert.deepEqual(desk.progress(budget).performed, []);
  desk.close();
  assert.deepEqual(log.destroyed, [cid]);
});

test("replacement, expiry and lost authority discard in-flight comparisons, even if the worker ignores abort", async () => {
  for (const change of ["device", "version", "expired", "account", "withdraw", "close"]) {
    const { core, config, status, context, device, desk, run, log } = scene();
    const pending = deferred<ImageResult>();
    let stop: AbortSignal | undefined;
    core.compareFaces = async (_bytes, _receipt, signal) => { stop = signal; return pending.promise; };
    const grant = desk.request("FACE_PAST", choice)!;
    assert.ok(await desk.prepareFaces(images()));
    const work = run();
    assert.ok(stop);
    if (change === "device") device.replace("FACE_PAST", harness().module);
    if (change === "version") config.installed = config.modelVersion = "version2";
    if (change === "expired") status.expires_in = 0;
    if (change === "account") context.account = "other";
    if (change === "withdraw") desk.revoke("FACE_PAST");
    if (change === "close") desk.close();
    assert.deepEqual(desk.progress(budget).performed, []);
    assert.equal(stop.aborted, true, change);
    assert.equal(grant.aborted, true, change);
    pending.resolve(match);
    assert.equal(await work, undefined);
    assert.equal(await run(), undefined);
    assert.deepEqual(log.destroyed, [cid]);
    desk.close();
  }
});

test("K02 expires without a post or a user action", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const { desk, log } = scene();
  const grant = desk.request("FACE_PAST", choice)!;
  assert.ok(await desk.prepareFaces(images()));
  t.mock.timers.tick(50_000);
  assert.ok(grant.aborted);
  assert.deepEqual(log.destroyed, [cid]);
  desk.close();
});

test("photoDevice FACE_PAST A → B → absent needs fresh consent and never produces a report", async t => {
  const { desk, device, run, log, row } = scene();
  t.after(() => desk.close());
  const a = desk.request("FACE_PAST", choice)!;
  assert.ok(await desk.prepareFaces(images()));
  assert.equal(await run(), "MATCH");
  const b = harness();
  b.core.compareFaces = async () => ({ verdict: "NO_MATCH", performed: ["face"] });
  device.replace("FACE_PAST", b.module);
  assert.ok(a.aborted);
  assert.deepEqual(log.destroyed, [cid]);
  assert.deepEqual(desk.progress(budget).performed, []);
  assert.equal(await desk.prepareFaces(images()), false);
  assert.equal(b.log.photos, 0);
  const renewed = desk.request("FACE_PAST", choice)!;
  assert.ok(await desk.prepareFaces(images()));
  assert.equal(await run(), "NO_MATCH");
  assert.deepEqual(desk.evidence(row.candidate), { state: "HOLD" });
  device.replace("FACE_PAST");
  assert.ok(renewed.aborted);
  assert.deepEqual(b.log.destroyed, [cid]);
  assert.equal(desk.request("FACE_PAST", choice), undefined);
  assert.equal(desk.progress(budget).skipped[0].reason, "NOT_READY");
  assert.equal(desk.progress(budget).state, "HOLD");
});

test("two good records do not override an unexplained rejection in a three-photo selection", async () => {
  const { module, core, log } = harness();
  const intake = core.intake;
  core.intake = async (...args) => {
    const result = await intake(...args);
    if (log.photos === 3) return { ...result, accepted: false, record_id: "" };
    return result;
  };
  const three = [...images(), new Uint8Array([3])];
  assert.equal(await module.prepareFaces(scope, three), false);
  assert.equal(module.current(scope), undefined);
  assert.deepEqual(log.destroyed, [cid]);
  assert.ok(three.every(photo => photo[0] === 0));
  // A separate, explicitly selected pair is sufficient under the existing rule.
  assert.ok(await module.prepareFaces({ ...scope, grant: "fresh" }, images()));
  module.destroy({ ...scope, grant: "fresh" });
});
