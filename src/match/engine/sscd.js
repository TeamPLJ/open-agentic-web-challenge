// 02 이미지 지문 2 — SSCD (Meta sscd_disc_mixup, 512차원)
// PDQ 는 그대로 복사·회전·반전한 사진만 찾음. SSCD 는 일부를 잘라 내거나 크기·화질을 바꾼 사본도 찾음.
// 전처리는 공식 예시와 같음: 사진 전체를 Pillow BILINEAR 로 320×320 (비율 무시) → 0~1 → ImageNet 평균·표준편차.
// Pillow 의 정수(고정소수점) 계산을 그대로 옮김. 박준 님 브라우저 구현(web/js/sscd.js)을 바탕으로 함.
import * as models from "./models.js";
import { l2norm, dot } from "./face.js";
import { crop } from "./imgops.js";

const SIZE = 320;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
const PREC = 22, HALF = 1 << (PREC - 1), ONE = 1 << PREC;   // Pillow PRECISION_BITS = 32 − 8 − 2

/** Pillow precompute_coeffs (BILINEAR) + normalize_coeffs_8bpc */
function coeffs(inSize, outSize) {
  const scale = inSize / outSize, support = Math.max(scale, 1), ss = 1 / support;
  const ksize = Math.ceil(support) * 2 + 1;
  const bounds = new Int32Array(outSize * 2), kk = new Int32Array(outSize * ksize), k = new Float64Array(ksize);
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    let xmin = Math.trunc(center - support + 0.5); if (xmin < 0) xmin = 0;
    let xmax = Math.trunc(center + support + 0.5); if (xmax > inSize) xmax = inSize; xmax -= xmin;
    let ww = 0;
    for (let x = 0; x < xmax; x++) { const t = Math.abs((x + xmin - center + 0.5) * ss); k[x] = t < 1 ? 1 - t : 0; ww += k[x]; }
    for (let x = 0; x < xmax; x++) kk[xx * ksize + x] = Math.trunc((ww ? k[x] / ww : 0) * ONE + 0.5);
    bounds[2 * xx] = xmin; bounds[2 * xx + 1] = xmax;
  }
  return { bounds, kk, ksize };
}
const clip8 = s => { const v = Math.floor(s / ONE); return v < 0 ? 0 : v > 255 ? 255 : v; };

/** 가로 → 세로 순서로 한 번씩 (Pillow 와 같은 순서, 두 단계 사이에 8비트로 반올림) */
export function resizePillowBilinear(img, ow, oh) {
  const { w, h, data } = img;
  let src = data, sw = w;
  if (ow !== w) {
    const { bounds, kk, ksize } = coeffs(w, ow), out = new Uint8Array(ow * h * 3);
    for (let y = 0; y < h; y++) for (let xx = 0; xx < ow; xx++) {
      const xmin = bounds[2 * xx], n = bounds[2 * xx + 1], kb = xx * ksize;
      let r = HALF, g = HALF, b = HALF;
      for (let x = 0; x < n; x++) { const s = (y * w + xmin + x) * 3, c = kk[kb + x]; r += src[s] * c; g += src[s + 1] * c; b += src[s + 2] * c; }
      const o = (y * ow + xx) * 3; out[o] = clip8(r); out[o + 1] = clip8(g); out[o + 2] = clip8(b);
    }
    src = out; sw = ow;
  }
  if (oh !== h) {
    const { bounds, kk, ksize } = coeffs(h, oh), out = new Uint8Array(sw * oh * 3);
    for (let yy = 0; yy < oh; yy++) {
      const ymin = bounds[2 * yy], n = bounds[2 * yy + 1], kb = yy * ksize;
      for (let x = 0; x < sw; x++) {
        let r = HALF, g = HALF, b = HALF;
        for (let y = 0; y < n; y++) { const s = ((ymin + y) * sw + x) * 3, c = kk[kb + y]; r += src[s] * c; g += src[s + 1] * c; b += src[s + 2] * c; }
        const o = (yy * sw + x) * 3; out[o] = clip8(r); out[o + 1] = clip8(g); out[o + 2] = clip8(b);
      }
    }
    src = out;
  }
  return { w: ow, h: oh, c: 3, data: src === data ? Uint8Array.from(data) : src };
}

/** 320×320 RGB → NCHW 텐서 (torchvision ToTensor + Normalize 와 같음) */
export function sscdInput(img) {
  const small = resizePillowBilinear(img, SIZE, SIZE), plane = SIZE * SIZE, x = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) x[c * plane + i] = (small.data[i * 3 + c] / 255 - MEAN[c]) / STD[c];
  small.data.fill(0);
  return { data: x, dims: [1, 3, SIZE, SIZE] };
}

/** 접수한 사진에서 지문을 만들 조각 15개: [배율, 왼쪽, 위] (사진 크기를 1로 봄).
 *  사진 전체 1 · 가로세로 70% 조각 5(네 모서리와 가운데) · 50% 조각 9(3×3). 잘린 사본은 전체보다 비슷한 조각과 훨씬 잘 맞음 */
export const SSCD_DIM = 512;
export const SSCD_TILES = [[1, 0, 0], [0.7, 0, 0], [0.7, 0.3, 0], [0.7, 0.15, 0.15], [0.7, 0, 0.3], [0.7, 0.3, 0.3],
  ...[0, 0.25, 0.5].flatMap(y => [0, 0.25, 0.5].map(x => [0.5, x, y]))];

/** 접수한 사진 → 조각 지문을 차례로 이은 배열 (맨 앞 512개가 사진 전체의 지문). 모델이 없으면 null
 *  whole: 이미 만든 사진 전체의 지문 · before(k): 조각마다 먼저 부름, false 를 돌려주면 그만두고 null
 *  @param {any} img
 *  @param {{ whole?: Float32Array | null, before?: ((k: number) => boolean | Promise<boolean>) | null }} [options]
 *  @returns {Promise<Float32Array<ArrayBuffer> | null>} */
export async function sscdTiles(img, { whole = null, before = null } = {}) {
  if (!models.has("sscd")) return null;
  const out = new Float32Array(SSCD_TILES.length * SSCD_DIM);
  for (const [k, [s, x, y]] of SSCD_TILES.entries()) {
    if (k === 0 && whole) { out.set(whole); continue; }
    if (before && !(await before(k))) { out.fill(0); return null; }
    const t = s === 1 ? img : crop(img, x * img.w, y * img.h, s * img.w, s * img.h);
    try {
      const d = await sscdDescriptor(t);
      if (!d) { out.fill(0); return null; }
      out.set(d, k * SSCD_DIM); d.fill(0);
    } catch (e) { out.fill(0); throw e; }
    finally { if (t !== img) t.data.fill(0); }
  }
  return out;
}

/** 대조할 사진의 지문 하나 ↔ 조각 지문들 → 가장 높은 유사도 */
export function tilesSimilarity(tiles, d) {
  let best = -1;
  for (let k = 0; k < tiles.length; k += SSCD_DIM) best = Math.max(best, dot(d, tiles.subarray(k, k + SSCD_DIM)));
  return best;
}

/** 사진 전체 → 512차원 지문 (길이 1). SSCD 모델을 불러오지 않았으면 null */
export async function sscdDescriptor(img) {
  if (!models.has("sscd")) return null;
  const inName = (await models.inputNames("sscd"))[0];
  const r = await models.run("sscd", { [inName]: sscdInput(img) });
  try { return l2norm(r.outputs[r.order[0]].data); }
  finally { for (const output of Object.values(r.outputs)) output.data.fill(0); }
}
