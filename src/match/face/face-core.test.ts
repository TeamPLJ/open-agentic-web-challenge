import assert from "node:assert/strict";
import { test } from "node:test";
import { faceAdapter } from "../../desk/investigation/face-adapter.ts";
import type { LocalScope } from "../../desk/investigation/device.ts";
import { finding } from "../../desk/investigation/photographs.ts";
import { approvedDevice } from "../cores.ts";
import { decision, faceCore, type Engine } from "./face-core.ts";
import { installed, release } from "./release.ts";
import { needsRecheck, verdictOf } from "./rule.ts";
import { FaceVault } from "./vault.ts";

const front = { gap: 1 };
const side = { gap: 0.3 };

/** 등록한 기준(첫 칸만 1)과의 점수가 그대로 score 가 되는 단위 벡터 */
function vector(length: number, score: number) {
  const v = new Float32Array(length);
  v[0] = score;
  v[1] = Math.sqrt(1 - score * score);
  return v;
}
const face = (auraface: number, sface: number, pose = front) =>
  ({ auraface: vector(512, auraface), sface: vector(128, sface), pose, bbox: [0, 0, 100, 100], det_score: 0.9 });
type Face = ReturnType<typeof face>;

function harness(validated = true) {
  const log = { pictures: [] as Uint8Array[], faces: [] as Face[], loaded: [] as string[], again: 0 };
  const scene = { width: 320, height: 240, faces: [face(1, 1)], again: face(0, 0), accepted: true, broken: false, onExtract: () => {} };
  const engine: Engine = {
    async load(name) { log.loaded.push(name); },
    async decode() {
      if (scene.broken) throw Error("private");
      const data = new Uint8Array([1, 2, 3]);
      log.pictures.push(data);
      return { w: scene.width, h: scene.height, data };
    },
    async extract() {
      scene.onExtract();
      const faces = scene.faces.map(f => ({ ...f, auraface: f.auraface.slice(), sface: f.sface.slice() }));
      log.faces.push(...faces);
      return faces;
    },
    async remeasure() {
      log.again++;
      const again = { ...scene.again };
      log.faces.push(again);
      return again;
    },
    passed: (_picture, faces) => scene.accepted && faces.length === 1,
  };
  const core = faceCore(engine, { ...release, validated });
  const adapter = faceAdapter(core, async (permit, load) => {
    assert.ok(permit.current());
    for (const name of ["det", "auraface", "sface"] as const) await load(name, new ArrayBuffer(1));
  });
  return { log, scene, core, adapter };
}
const scope: LocalScope = { caseId: "local", grant: "g", material: "selfies", kind: "FACE_PAST" };
const photos = () => [new Uint8Array([1]), new Uint8Array([2])];
const live = () => new AbortController().signal;

test("K02 · SFace 0.53 이상만 후보로 하고 기준과 똑같은 점수도 넘은 것으로 봄", () => {
  for (const [a, s, turned, expected] of [
    [0.31, 0.53, false, "candidate"], [0.32, 0.53, true, "candidate"], [0.32, 0.52, false, "human_review"],
    [0.31, 0.40, false, "human_review"], [0.30, 0.53, true, "human_review"], [0.30, 0.53, false, "human_review"],
    [0.3099, 0.40, true, "human_review"], [0.3099, 0.40, false, "human_review"],
    [0.9, 0.3999, true, "human_review"], [0.1, 0.2, false, "no_match"]] as const)
    assert.equal(verdictOf(a, s, turned), expected, [a, s, turned].join());
  assert.ok(needsRecheck("no_match", { gap: 0.5 }, 0.25));
  assert.ok(!needsRecheck("no_match", { gap: 0.51 }, 0.25));
  assert.ok(!needsRecheck("no_match", side, 0.2499));
  assert.ok(!needsRecheck("human_review", side, 0.41));
});

test("K05-6 · 모델이나 임계값이 승인한 판본과 다르거나 승인 전이면 연결하지 않음", async () => {
  assert.equal(installed, release.modelVersion);
  assert.ok(approvedDevice().installed("FACE_PAST"));
  assert.equal(approvedDevice({ ...release, validated: false }).installed("FACE_PAST"), undefined);
  assert.equal(approvedDevice({ modelVersion: "face-other", validated: true }).installed("FACE_PAST"), undefined);
  assert.ok(approvedDevice({ ...release, validated: true }).installed("FACE_PAST"));
  const { adapter, log } = harness(false);
  assert.equal(await adapter.prepareFaces(scope, photos()), false);
  assert.deepEqual(log.loaded, []);
});

test("K02 → K04 · 데스크 연결을 거친 등록과 대조", async () => {
  const { adapter, scene, log } = harness();
  assert.ok(await adapter.prepareFaces(scope, photos()));
  assert.deepEqual(log.loaded, ["det", "auraface", "sface"]);
  const receipt = adapter.current(scope)!;
  assert.equal(receipt.reference.from_records, 2);
  const compare = adapter.photos.compareFaces;
  for (const [faces, code, recheck] of [
    [[face(0.4, 0.55)], "MATCH", false],
    [[face(0.4, 0.5)], "HOLD", false],
    [[face(0.1, 0.1), face(0.4, 0.55)], "MATCH", false],
    [[face(0.1, 0.5, side)], "HOLD", false],
    [[face(0.1, 0.5)], "HOLD", false],
    [[face(0.32, 0.3)], "HOLD", false],
    [[face(0.32, 0.3, side)], "HOLD", false],
    [[face(0.1, 0.1)], "NO_MATCH", false],
    [[face(0.1, 0.3, side)], "NO_MATCH", true],
    [[], "NO_FACE", false]] as const) {
    scene.faces = [...faces];
    const result = await compare(new Uint8Array([9]), receipt, live());
    const found = finding(receipt, result);
    assert.equal(found.code, code);
    assert.equal(found.recheck, recheck);
    if (found.code === "MATCH") assert.equal(found.signal, "FACE_SIMILAR");
    // 점수·위치·특징값이 섞여 나가지 않음
    assert.ok(Object.keys(result).every(k => ["verdict", "performed", "basis", "crossChecked", "human_review", "faces"].includes(k)));
    assert.ok((result.faces ?? []).every(f => Object.keys(f).join() === "recheck"));
  }
  assert.equal(log.again, 1);
  scene.broken = true;
  assert.equal(finding(receipt, await compare(new Uint8Array([9]), receipt, live())).code, "ERROR");
  assert.ok(log.pictures.every(p => p.every(x => !x)));
  assert.ok(log.faces.every(f => [...f.auraface, ...f.sface].every(x => !x)));
  adapter.destroy(scope);
  assert.equal(adapter.current(scope), undefined);
  await assert.rejects(compare(new Uint8Array([9]), receipt, live()));
});

test("옆얼굴은 다시 재서 넘어도 후보가 아니라 사람 확인", async () => {
  const { adapter, scene } = harness();
  await adapter.prepareFaces(scope, photos());
  const receipt = adapter.current(scope)!;
  scene.faces = [face(0.1, 0.3, side)];
  scene.again = face(0.9, 0.9);
  const result = await adapter.photos.compareFaces(new Uint8Array([9]), receipt, live());
  assert.deepEqual(result, { verdict: "HOLD", performed: ["face"], human_review: true, faces: [{ recheck: false }] });
});

test("탈락·얼굴 여러 개·깨진 사진이면 등록하지 않고 픽셀과 특징값을 지움", async () => {
  for (const mode of ["rejected", "two", "broken"]) {
    const { adapter, scene, log } = harness();
    if (mode === "rejected") scene.accepted = false;
    if (mode === "two") scene.faces = [face(1, 1), face(1, 1)];
    if (mode === "broken") scene.broken = true;
    assert.equal(await adapter.prepareFaces(scope, photos()), false, mode);
    assert.equal(adapter.current(scope), undefined, mode);
    assert.ok(log.pictures.every(p => p.every(x => !x)), mode);
    assert.ok(log.faces.every(f => [...f.auraface, ...f.sface].every(x => !x)), mode);
  }
});

test("계산 중에 철회하면 결과를 버리고 모두 지움", async () => {
  const { adapter, scene, log } = harness();
  await adapter.prepareFaces(scope, photos());
  const receipt = adapter.current(scope)!;
  scene.faces = [face(0.9, 0.9)];
  scene.onExtract = () => adapter.destroy(scope);
  await assert.rejects(adapter.photos.compareFaces(new Uint8Array([9]), receipt, live()));
  assert.ok(log.pictures.every(p => p.every(x => !x)));
  assert.ok(log.faces.every(f => [...f.auraface, ...f.sface].every(x => !x)));
});

test("동의가 없으면 사건을 만들지 않고, 만료·파기한 사건에서는 기준을 주지 않음", async t => {
  const { core } = harness();
  await assert.rejects(core.createCase({ consent: false } as never, live()));
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const vault = new FaceVault(60);
  const cid = await vault.create();
  await vault.add(cid, face(1, 1));
  assert.equal(vault.status(cid), undefined);
  await assert.rejects(vault.build(cid));
  await vault.add(cid, face(1, 1));
  await vault.build(cid);
  assert.deepEqual(vault.status(cid), { case_id: cid, from_records: 2, expires_in: 60, expiresAt: 1_060_000 });
  t.mock.timers.setTime(1_059_999);
  assert.equal(vault.status(cid), undefined); // 1초 미만이 남으면 데스크가 받는 expires_in 이 0
  t.mock.timers.setTime(1_060_000);
  await assert.rejects(vault.template(cid));
  const other = await vault.create();
  vault.destroy(other);
  await assert.rejects(vault.add(other, face(1, 1)));
});

test("K04-2 · 얼굴이 여러 개면 가장 가까운 판정을 쓰고 다시 볼 얼굴을 표시", () => {
  assert.equal(decision([{ verdict: "no_match", recheck: true }, { verdict: "human_review", recheck: false }]).verdict, "HOLD");
  assert.deepEqual(decision([{ verdict: "no_match", recheck: false }, { verdict: "no_match", recheck: true }]).faces,
    [{ recheck: false }, { recheck: true }]);
});

test("withdrawal at the recheck boundary prevents another inference", async () => {
  const { adapter, scene, log } = harness();
  await adapter.prepareFaces(scope, photos(), step => {
    if (step === "RECHECK") adapter.destroy(scope);
  });
  const receipt = adapter.current(scope)!;
  scene.faces = [face(0.1, 0.3, side)];
  await assert.rejects(adapter.photos.compareFaces(new Uint8Array([9]), receipt, live()));
  assert.equal(log.again, 0);
  assert.equal(adapter.current(scope), undefined);
});

test("a pending template read cannot return features after destruction", async () => {
  const vault = new FaceVault(60);
  const cid = await vault.create();
  await vault.add(cid, face(1, 1));
  await vault.add(cid, face(1, 1));
  await vault.build(cid);
  const pending = vault.template(cid);
  vault.destroy(cid);
  await assert.rejects(pending);
});

test("B03 · quality retry is based on measured size, not the verdict or number of faces", async () => {
  const { adapter, scene, log } = harness();
  assert.ok(await adapter.prepareFaces(scope, photos()));
  const receipt = adapter.current(scope)!;
  const small = { ...face(0.1, 0.1), bbox: [20, 10, 99, 110] };
  const boundary = { ...small, bbox: [20, 10, 100, 110] };
  const match = face(0.4, 0.55);
  for (const [height, faces, expected] of [
    [200, [], undefined],
    [200, [boundary], undefined],
    [199, [boundary], "LOW_QUALITY"],
    [200, [small], "SMALL_FACE"],
    [200, [boundary, small], "SMALL_FACE"],
    [200, [match, small], undefined],
    [200, [face(0.1, 0.3, side)], undefined],
    [200, [face(0.1, 0.3, side), small], "SMALL_FACE"],
  ] as const) {
    scene.height = height;
    scene.faces = [...faces];
    const result = await adapter.photos.compareFaces(new Uint8Array([9]), receipt, live(), "SMALL");
    assert.equal(result.retry, expected);
    assert.ok((result.faces ?? []).every(f => Object.keys(f).join() === "recheck"));
  }
  assert.ok(log.pictures.every(p => p.every(x => !x)));
  assert.ok(log.faces.every(f => [...f.auraface, ...f.sface].every(x => !x)));
  adapter.destroy(scope);
});
