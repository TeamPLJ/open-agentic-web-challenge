// 02-1 얼굴 찾기(SCRFD-10GF) → 5점 정렬(112×112) → 02-2 임베딩 2종(LVFace-B, AdaFace R100)
// 파이썬 scrfd.py · face_embedding.py 와 같은 계산
import { padConstant, meanColor, resizeLinear, warpAffine } from "./imgops.js";
import * as models from "./models.js";

export const ARCFACE_DST = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
const DET_SIZE = 640, DET_THRESH = 0.5, NMS_THRESH = 0.4, MIN_DET_SCORE = 0.6;

// ---------------------------------------------------------------- SCRFD 전처리·후처리
/** 비율 유지 축소 → 640×640 왼쪽 위에 붙임 → (x−127.5)/128, RGB, NCHW */
export function scrfdInput(img) {
  const ratio = img.h / img.w;
  let nw, nh;
  if (ratio > 1) { nh = DET_SIZE; nw = Math.trunc(DET_SIZE / ratio); } else { nw = DET_SIZE; nh = Math.trunc(DET_SIZE * ratio); }
  const scale = nh / img.h;
  const small = resizeLinear(img, nw, nh);
  const plane = DET_SIZE * DET_SIZE, x = new Float32Array(3 * plane).fill((0 - 127.5) / 128);
  for (let y = 0; y < nh; y++) for (let xx = 0; xx < nw; xx++) {
    const s = (y * nw + xx) * 3, d = y * DET_SIZE + xx;
    x[d] = (small.data[s] - 127.5) / 128; x[plane + d] = (small.data[s + 1] - 127.5) / 128; x[2 * plane + d] = (small.data[s + 2] - 127.5) / 128;
  }
  return { tensor: { data: x, dims: [1, 3, DET_SIZE, DET_SIZE] }, scale };
}

/** 모델 출력 9개(점수 3 · 상자 3 · 5점 3) → 원본 좌표의 얼굴 목록 */
export function scrfdDecode(outs, scale) {
  const fmc = 3, strides = [8, 16, 32], A = 2;
  let cand = [];
  strides.forEach((stride, i) => {
    const scores = outs[i], bbox = outs[i + fmc], kps = outs[i + 2 * fmc];
    const fw = DET_SIZE / stride;
    const n = scores.length;
    for (let j = 0; j < n; j++) {
      const s = scores[j];
      if (s < DET_THRESH) continue;
      const cell = Math.floor(j / A), cx = (cell % fw) * stride, cy = Math.floor(cell / fw) * stride;
      const b = [cx - bbox[j * 4] * stride, cy - bbox[j * 4 + 1] * stride, cx + bbox[j * 4 + 2] * stride, cy + bbox[j * 4 + 3] * stride];
      const k = [];
      for (let p = 0; p < 5; p++) k.push([cx + kps[j * 10 + p * 2] * stride, cy + kps[j * 10 + p * 2 + 1] * stride]);
      cand.push({ box: b.map(v => v / scale), score: s, kps: k.map(([u, v]) => [u / scale, v / scale]) });
    }
  });
  cand.sort((a, b) => b.score - a.score);
  const keep = [];
  const area = b => (b[2] - b[0] + 1) * (b[3] - b[1] + 1);
  for (const c of cand) {
    let ok = true;
    for (const k of keep) {
      const iw = Math.max(0, Math.min(c.box[2], k.box[2]) - Math.max(c.box[0], k.box[0]) + 1);
      const ih = Math.max(0, Math.min(c.box[3], k.box[3]) - Math.max(c.box[1], k.box[1]) + 1);
      const inter = iw * ih;
      if (inter / (area(c.box) + area(k.box) - inter) > NMS_THRESH) { ok = false; break; }
    }
    if (ok) keep.push(c);
  }
  return keep;
}

async function detectRaw(img) {
  const { tensor, scale } = scrfdInput(img);
  const inName = (await models.inputNames("det"))[0];
  const r = await models.run("det", { [inName]: tensor });
  const outs = r.order.map(k => r.outputs[k].data);
  if (outs.length !== 9) throw new Error("SCRFD 출력이 9개가 아닙니다 (5점이 있는 det_10g.onnx 가 필요합니다)");
  return scrfdDecode(outs, scale);
}

// ---------------------------------------------------------------- 정렬
/** 5점 → ArcFace 기준점으로 가는 닮음변환(회전·균등배율·이동) 2×3 행렬. Umeyama(반사 없음)와 같은 해 */
export function similarityTransform(src, dst) {
  const n = src.length;
  let msx = 0, msy = 0, mdx = 0, mdy = 0;
  for (let i = 0; i < n; i++) { msx += src[i][0]; msy += src[i][1]; mdx += dst[i][0]; mdy += dst[i][1]; }
  msx /= n; msy /= n; mdx /= n; mdy /= n;
  let sxx = 0, sab = 0, scr = 0;
  for (let i = 0; i < n; i++) {
    const ax = src[i][0] - msx, ay = src[i][1] - msy, bx = dst[i][0] - mdx, by = dst[i][1] - mdy;
    sxx += ax * ax + ay * ay; sab += ax * bx + ay * by; scr += ax * by - ay * bx;
  }
  const a = sab / sxx, b = scr / sxx;
  return [a, -b, mdx - (a * msx - b * msy), b, a, mdy - (b * msx + a * msy)];
}

export function normCrop(img, kps) {
  return warpAffine(img, similarityTransform(kps, ARCFACE_DST), 112, 112);
}

/** 얼굴 찾기 + 정렬. 얼굴만 꽉 차게 자른 사진은 둘레에 여백을 붙여 한 번 더 찾음 */
export async function detectAndAlign(img) {
  let dets = await detectRaw(img), src = img, off = 0;
  if (!dets.length) {
    const pad = Math.trunc(Math.max(img.w, img.h) * 0.4);
    const padded = padConstant(img, pad, meanColor(img));
    dets = await detectRaw(padded);
    if (dets.length) {
      src = padded; off = pad;
      dets = dets.map(d => ({ ...d, box: [Math.min(Math.max(d.box[0] - pad, 0), img.w), Math.min(Math.max(d.box[1] - pad, 0), img.h),
                                          Math.min(Math.max(d.box[2] - pad, 0), img.w), Math.min(Math.max(d.box[3] - pad, 0), img.h)] }));
    }
  }
  return dets.map(d => ({
    aligned: normCrop(src, d.kps),   // 여백을 붙였으면 여백 붙인 좌표 그대로 정렬
    bbox: d.box.map(v => Math.trunc(v)),
    det_score: d.score,
    kps: d.kps.map(([x, y]) => [x - off, y - off]),
  }));
}

// ---------------------------------------------------------------- 임베딩
function faceTensor(aligned, bgr) {
  const plane = 112 * 112, x = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    const r = aligned.data[i * 3], g = aligned.data[i * 3 + 1], b = aligned.data[i * 3 + 2];
    const c = bgr ? [b, g, r] : [r, g, b];
    for (let k = 0; k < 3; k++) x[k * plane + i] = (c[k] / 255 - 0.5) / 0.5;
  }
  return { data: x, dims: [1, 3, 112, 112] };
}
export function l2norm(v) {
  let s = 0; for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return Float32Array.from(v, x => x / n);
}
async function embedWith(name, aligned, bgr) {
  const inName = (await models.inputNames(name))[0];
  const r = await models.run(name, { [inName]: faceTensor(aligned, bgr) });
  return l2norm(r.outputs[r.order[0]].data.subarray(0, 512));
}
/** LVFace-B: RGB 입력 (bytedance/LVFace inference_onnx.py 와 같음) */
export const embedLVFace = aligned => embedWith("lvface", aligned, false);
/** AdaFace R100: BGR 입력 (mk-minchul/AdaFace inference.py 와 같음) */
export const embedAdaFace = aligned => embedWith("adaface", aligned, true);

/** 이미지 속 모든 얼굴 → 두 모델 임베딩 (탐지 점수 0.6 미만은 버림) */
export async function extract(img) {
  const out = [];
  for (const f of await detectAndAlign(img)) {
    if (f.det_score < MIN_DET_SCORE) continue;
    out.push({ bbox: f.bbox, det_score: f.det_score, aligned: f.aligned,
               lvface: await embedLVFace(f.aligned), adaface: await embedAdaFace(f.aligned) });
  }
  return out;
}

export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
