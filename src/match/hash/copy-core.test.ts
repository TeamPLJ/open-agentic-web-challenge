import assert from "node:assert/strict";
import { test } from "node:test";
import { copyAdapter } from "../../desk/investigation/copy-adapter.ts";
import type { LocalScope } from "../../desk/investigation/device.ts";
import { finding } from "../../desk/investigation/photographs.ts";
import { approvedDevice } from "../cores.ts";
import * as face from "../face/release.ts";
import { padConstant } from "../engine/imgops.js";
import { SSCD_DIM, SSCD_TILES } from "../engine/sscd.js";
import { copyCore, type Engine } from "./copy-core.ts";
import { installed, release } from "./release.ts";

type Picture = { w: number; h: number; c: 3; data: Uint8Array };
const scope: LocalScope = { caseId: "local", material: "permitted", grant: "one", kind: "COPY" };
const live = () => new AbortController().signal;
const zero = (values: ArrayLike<number>) => Array.from(values).every(x => !x);

/** 무늬가 있는 가짜 사진. seed 가 다르면 전혀 다른 사진입니다. */
function picture(seed: number): Picture {
  const w = 96, h = 72, data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    for (let c = 0; c < 3; c++)
      data[(y * w + x) * 3 + c] = 128 + 60 * Math.sin((x * seed + y * 3 + c) / 9) + 60 * Math.cos((y * seed - x) / 13);
  return { w, h, c: 3, data };
}
/** 등록한 지문(첫 칸만 1)과의 유사도가 score 가 되는 지문 */
function print(score: number) {
  const v = new Float32Array(SSCD_DIM);
  v[0] = score;
  v[1] = Math.sqrt(1 - score * score);
  return v;
}

function harness({ validated = true, model = true } = {}) {
  const log = { pictures: [] as Picture[], prints: [] as Float32Array[], loaded: 0, tile: () => {} };
  const scene = { photo: () => picture(5), score: 1, broken: false, tilesFail: false, onDescriptor: () => {} };
  const engine: Engine = {
    async load() {
      if (!model) throw Error("missing");
      log.loaded++;
    },
    async decode() {
      if (scene.broken) throw Error("private");
      const image = scene.photo();
      log.pictures.push(image);
      return image;
    },
    async descriptor() {
      const v = print(scene.score);
      log.prints.push(v);
      scene.onDescriptor();
      return v;
    },
    async tiles(_picture, { whole, before }) {
      const tiles = new Float32Array(SSCD_DIM * SSCD_TILES.length);
      log.prints.push(tiles);
      tiles.set(whole);
      for (let k = 1; k < SSCD_TILES.length; k++) {
        log.tile();
        if (!before(k)) return null;
        if (scene.tilesFail) throw Error("private");
        await new Promise<void>(done => setImmediate(done));
      }
      return tiles;
    },
  };
  const core = copyCore(engine, { ...release, validated });
  return { core, log, scene, adapter: copyAdapter(core) };
}
// 데스크가 모델을 내려받는 단계(preparePublicModels)는 브라우저에서만 됩니다. 여기서는 코어에 바로 모델을 넣습니다.
async function register(h: ReturnType<typeof harness>, sscd: boolean) {
  const progress: number[] = [];
  const prepared = await h.core.prepareCopy(new Uint8Array([1]), scope, live(), sscd, ({ done }) => progress.push(done));
  const finished = prepared.tiles_pending === undefined || await prepared.tiles_pending;
  return { ...prepared, finished, progress };
}

test("K05-6 · 모델이나 임계값이 승인한 판본과 다르거나 승인 전이면 연결하지 않음", () => {
  assert.equal(installed, release.modelVersion);
  assert.ok(approvedDevice().installed("COPY"));
  const on = { ...release, validated: true };
  assert.ok(approvedDevice(face.release, on).installed("COPY"));
  assert.equal(approvedDevice(face.release, { ...release, validated: false }).installed("COPY"), undefined);
  assert.equal(approvedDevice(face.release, { ...on, modelVersion: "copy-other" }).installed("COPY"), undefined);
});

test("K01 · 얼굴 없는 사진 한 장을 등록하고, 조각 지문이 끝난 뒤 원본을 지움", async () => {
  const h = harness();
  const { accepted, finished, progress, receipt } = await register(h, true);
  assert.ok(accepted && finished);
  assert.deepEqual(progress, [...Array(SSCD_TILES.length).keys()].map(i => i + 1));
  assert.equal(receipt.reference.purpose, "HASH");
  assert.equal(receipt.requiresSSCD, true);
  assert.deepEqual(await h.core.freeOriginal(scope), { original_destroyed: true });
  assert.ok(h.log.pictures.every(p => zero(p.data)));
  assert.ok(h.log.prints.every(zero));
  await assert.rejects(h.core.prepareCopy(new Uint8Array([1]), scope, live(), true)); // 같은 동의로 두 번 등록하지 않음
});

test("K04-1 · 그대로·좌우 반전·테두리는 pdq, 잘린 사본은 sscd, 다른 사진은 불일치", async () => {
  const h = harness();
  const { receipt } = await register(h, true);
  const flipped = () => {
    const { w, h: height, data } = picture(5), out = new Uint8Array(data.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < w; x++)
      out.set(data.subarray((y * w + x) * 3, (y * w + x) * 3 + 3), (y * w + w - 1 - x) * 3);
    return { w, h: height, c: 3 as const, data: out };
  };
  for (const [name, photo, score, basis, performed] of [
    ["그대로", () => picture(5), 0, "pdq", ["pdq"]],
    ["반전", flipped, 0, "pdq", ["pdq"]],
    ["테두리", () => ({ ...padConstant(picture(5), 20, [255, 255, 255]), c: 3 as const }), 0, "pdq", ["pdq"]],
    ["잘림", () => picture(11), 0.75, "sscd", ["pdq", "sscd"]],
    ["다른 사진", () => picture(11), 0.7499, undefined, ["pdq", "sscd"]]] as const) {
    h.scene.photo = photo;
    h.scene.score = score;
    const result = await h.core.compareCopy(new Uint8Array([9]), receipt, live());
    assert.deepEqual(result, basis ? { verdict: "MATCH", performed, basis } : { verdict: "NO_MATCH", performed }, name);
    const found = finding(receipt, result);
    assert.equal(found.code, basis ? "MATCH" : "NO_MATCH", name);
    if (found.code === "MATCH") assert.equal(found.signal, "PHOTO_SIMILAR", name);
  }
  h.scene.broken = true;
  assert.equal(finding(receipt, await h.core.compareCopy(new Uint8Array([9]), receipt, live())).code, "ERROR");
  assert.ok(h.log.pictures.every(p => zero(p.data)));
  assert.ok(h.log.prints.every(zero));
});

test("SSCD 모델이 없으면 PDQ 로 찾은 것만 알리고 불일치라고 하지 않음 (데스크 연결을 거침)", async () => {
  const h = harness({ model: false });
  assert.ok(await h.adapter.prepareCopy(scope, new Uint8Array([1, 2])));
  const receipt = h.adapter.current(scope)!;
  const compare = h.adapter.photos!.compareCopy!;
  assert.deepEqual(finding(receipt, await compare(new Uint8Array([9]), receipt, live())),
    { code: "MATCH", signal: "PHOTO_SIMILAR", basis: "pdq", recheck: false, missing: "SSCD" });
  h.scene.photo = () => picture(11);
  assert.deepEqual(finding(receipt, await compare(new Uint8Array([9]), receipt, live())),
    { code: "HOLD", recheck: false, missing: "SSCD" });
  h.adapter.dispose(scope);
  assert.equal(h.adapter.current(scope), undefined);
  await assert.rejects(h.core.compareCopy(new Uint8Array([9]), receipt, live()));
});

test("승인 전에는 데스크 연결을 거쳐도 등록하지 않음", async () => {
  const h = harness({ validated: false });
  assert.equal(await h.adapter.prepareCopy(scope, new Uint8Array([1])), false);
  assert.equal(h.log.pictures.length, 0);
});

test("깨진 사진이나 조각 실패는 등록하지 않고 모두 지움", async () => {
  const broken = harness();
  broken.scene.broken = true;
  await assert.rejects(register(broken, true));
  const failed = harness();
  failed.scene.tilesFail = true;
  const { receipt, finished } = await register(failed, true);
  assert.equal(finished, false);
  await assert.rejects(failed.core.compareCopy(new Uint8Array([9]), receipt, live()));
  assert.ok(failed.log.pictures.every(p => zero(p.data)));
});

test("조각을 만드는 중이나 대조하는 중에 철회하면 멈추고 지움", async () => {
  const h = harness();
  let count = 0;
  h.log.tile = () => { if (++count === 3) h.core.dispose(scope); };
  const { finished, receipt } = await register(h, true);
  assert.equal(finished, false);
  assert.equal(count, 3);
  assert.ok(h.log.pictures.every(p => zero(p.data)));
  await assert.rejects(h.core.compareCopy(new Uint8Array([9]), receipt, live()));

  const other = harness();
  const ready = await register(other, true);
  other.scene.photo = () => picture(11);
  other.scene.onDescriptor = () => other.core.dispose(scope);
  await assert.rejects(other.core.compareCopy(new Uint8Array([9]), ready.receipt, live()));
  assert.ok(other.log.pictures.every(p => zero(p.data)));
  assert.ok(other.log.prints.every(zero));

  const early = harness();
  const stop = new AbortController();
  early.scene.photo = () => { stop.abort(); return picture(5); };
  await assert.rejects(early.core.prepareCopy(new Uint8Array([1]), scope, stop.signal, true));
  assert.ok(early.log.pictures.length === 1 && zero(early.log.pictures[0].data));
});

test("a pending fingerprint read cannot return prints after destruction", async () => {
  const { sealPrints } = await import("./vault.ts");
  const prints = await sealPrints({ pdq: "ab", tiles: new Float32Array([1]) }, "local");
  const pending = prints.read();
  prints.destroy();
  await assert.rejects(pending);
});
