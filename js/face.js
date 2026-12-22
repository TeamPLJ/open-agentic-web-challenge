// 02-1 얼굴 찾기(YuNet) → 5점 정렬(112×112) → 02-2 임베딩 2종(AuraFace, SFace)
// OpenCV cv2.FaceDetectorYN · cv2.FaceRecognizerSF, insightface ArcFace 와 같은 계산 (tools/make_reference.py 로 확인)
import { padConstant, meanColor, resizeLinear, warpAffine } from "./imgops.js";
import * as models from "./models.js";

export const ARCFACE_DST = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
// 점수 0.6 · 겹침 0.3 — OpenCV FaceDetectorYN 기본값과 같음
const DET_SIZE = 640, DET_THRESH = 0.6, NMS_THRESH = 0.3, TOP_K = 5000, MIN_DET_SCORE = 0.6;
const YUNET_STRIDES = [8, 16, 32];

// ---------------------------------------------------------------- YuNet 전처리·후처리
/** 비율 유지 축소 → 640×640 왼쪽 위에 붙임(나머지 0) → BGR, 0~255 그대로(정규화 없음), NCHW */
export function yunetInput(img) {
  const ratio = img.h / img.w;
  let nw, nh;
  if (ratio > 1) { nh = DET_SIZE; nw = Math.trunc(DET_SIZE / ratio); } else { nw = DET_SIZE; nh = Math.trunc(DET_SIZE * ratio); }
  const scale = nh / img.h;
  const small = resizeLinear(img, nw, nh);
  const plane = DET_SIZE * DET_SIZE, x = new Float32Array(3 * plane);
  for (let y = 0; y < nh; y++) for (let xx = 0; xx < nw; xx++) {
    const s = (y * nw + xx) * 3, d = y * DET_SIZE + xx;
    x[d] = small.data[s + 2]; x[plane + d] = small.data[s + 1]; x[2 * plane + d] = small.data[s];   // RGB → BGR
  }
  return { tensor: { data: x, dims: [1, 3, DET_SIZE, DET_SIZE] }, scale };
}

const clamp01 = v => Math.min(Math.max(v, 0), 1);

/** 이름별 출력 12개(cls·obj·bbox·kps × stride 8·16·32) → 원본 좌표의 얼굴 목록. OpenCV FaceDetectorYN::postProcess 와 같음 */
export function yunetDecode(out, scale, scoreThresh = DET_THRESH) {
  const cand = [];
  for (const s of YUNET_STRIDES) {
    const cls = out[`cls_${s}`], obj = out[`obj_${s}`], bbox = out[`bbox_${s}`], kps = out[`kps_${s}`];
    if (!cls || !obj || !bbox || !kps) throw new Error(`YuNet 출력 ${s} 이(가) 없습니다 (face_detection_yunet_2023mar.onnx 가 필요합니다)`);
    const cols = DET_SIZE / s, rows = DET_SIZE / s;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const score = Math.fround(Math.sqrt(clamp01(cls[idx]) * clamp01(obj[idx])));
      if (score < scoreThresh) continue;
      const cx = (c + bbox[idx * 4]) * s, cy = (r + bbox[idx * 4 + 1]) * s;
      const w = Math.exp(bbox[idx * 4 + 2]) * s, h = Math.exp(bbox[idx * 4 + 3]) * s;
      const x1 = cx - w / 2, y1 = cy - h / 2;
      const k = [];
      for (let n = 0; n < 5; n++) k.push([(kps[idx * 10 + 2 * n] + c) * s, (kps[idx * 10 + 2 * n + 1] + r) * s]);
      cand.push({ x1, y1, w, h, score, kps: k });
    }
  }
  // cv::dnn::NMSBoxes 와 같게: 정수로 자른 상자(Rect2i)로 겹침 계산, 점수 높은 순, 겹침 > 0.3 이면 버림
  const order = cand.map((c, i) => i).sort((a, b) => cand[b].score - cand[a].score).slice(0, TOP_K);
  const keep = [];
  const rect = c => [Math.trunc(c.x1), Math.trunc(c.y1), Math.trunc(c.w), Math.trunc(c.h)];
  const iou = (a, b) => {
    const iw = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
    const ih = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
    if (iw <= 0 || ih <= 0) return 0;
    const inter = iw * ih;
    return inter / (a[2] * a[3] + b[2] * b[3] - inter);
  };
  for (const i of order) {
    const ri = rect(cand[i]);
    if (keep.every(j => iou(ri, rect(cand[j])) <= NMS_THRESH)) keep.push(i);
  }
  return keep.map(i => {
    const c = cand[i];
    return { box: [c.x1 / scale, c.y1 / scale, (c.x1 + c.w) / scale, (c.y1 + c.h) / scale], score: c.score,
             kps: c.kps.map(([u, v]) => [u / scale, v / scale]) };
  });
}

async function detectRaw(img) {
  const { tensor, scale } = yunetInput(img);
  const inName = (await models.inputNames("det"))[0];
  const r = await models.run("det", { [inName]: tensor });
  const out = Object.fromEntries(r.order.map(k => [k, r.outputs[k].data]));
  return yunetDecode(out, scale);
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

/** 두 눈·두 입꼬리가 옆으로 벌어진 정도 ÷ 눈 가운데~입 가운데 거리 (사진이 기울어져도 같은 값).
 *  정면 1 안팎, 옆으로 돌수록 작아지고, 90도를 넘으면 좌우 점이 뒤바뀌어 음수가 됨 */
function sideGaps([le, re, , lm, rm]) {
  const vx = (lm[0] + rm[0] - le[0] - re[0]) / 2, vy = (lm[1] + rm[1] - le[1] - re[1]) / 2, h2 = vx * vx + vy * vy || 1e-6;
  const gap = (p, q) => ((q[0] - p[0]) * vy - (q[1] - p[1]) * vx) / h2;   // 얼굴 세로축에 직각인 방향으로 잰 간격
  return { eye: gap(le, re), mouth: gap(lm, rm) };
}

/** 얼굴 방향 점수: gap = 눈 간격과 입 간격의 평균, crossed = 좌우 점이 뒤바뀌었는가 */
export function facePose(kps) {
  const { eye, mouth } = sideGaps(kps);
  return { gap: (eye + mouth) / 2, crossed: eye < 0 || mouth < 0 };
}

/** 90도 가까운 옆얼굴에서 YuNet 이 두 눈이나 두 입꼬리의 좌우를 뒤바꿔 찍은 것을 바로잡음.
 *  그대로 정면 틀에 맞추면 얼굴이 잘못 펴져 본인 점수가 크게 떨어짐. 뒤바뀌지 않은 얼굴은 그대로 둠 */
export function uncrossKps(kps) {
  const { eye, mouth } = sideGaps(kps), [le, re, no, lm, rm] = kps;
  return [...(eye < 0 ? [re, le] : [le, re]), no, ...(mouth < 0 ? [rm, lm] : [lm, rm])];
}

export function normCrop(img, kps) {
  return warpAffine(img, similarityTransform(uncrossKps(kps), ARCFACE_DST), 112, 112);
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
/** 정렬된 112×112 RGB → NCHW 텐서. (값 − mean) / std */
function faceTensor(aligned, mean, std) {
  const plane = 112 * 112, x = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++)
    for (let k = 0; k < 3; k++) x[k * plane + i] = (aligned.data[i * 3 + k] - mean) / std;
  return { data: x, dims: [1, 3, 112, 112] };
}
export function l2norm(v) {
  let s = 0; for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1;
  return Float32Array.from(v, x => x / n);
}
async function embedWith(name, tensor) {
  const inName = (await models.inputNames(name))[0];
  const r = await models.run(name, { [inName]: tensor });
  return l2norm(r.outputs[r.order[0]].data);
}
/** AuraFace v1 (512차원): RGB, (x − 127.5) / 127.5 — insightface ArcFaceONNX 와 같음 */
export const embedAuraFace = aligned => embedWith("auraface", faceTensor(aligned, 127.5, 127.5));
/** SFace (128차원): RGB, 0~255 그대로 (정규화는 모델 안에 있음) — cv2.FaceRecognizerSF.feature 와 같음 */
export const embedSFace = aligned => embedWith("sface", faceTensor(aligned, 0, 1));

/** 이미지 속 모든 얼굴 → 두 모델 임베딩 (탐지 점수 0.6 미만은 버림) */
export async function extract(img) {
  const out = [];
  for (const f of await detectAndAlign(img)) {
    if (f.det_score < MIN_DET_SCORE) continue;
    out.push({ bbox: f.bbox, kps: f.kps, det_score: f.det_score, aligned: f.aligned, pose: facePose(f.kps),
               auraface: await embedAuraFace(f.aligned), sface: await embedSFace(f.aligned) });
  }
  return out;
}

export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
