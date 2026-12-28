// 01 품질 확인 — intake.py 의 quality_check 와 같은 기준
import { toGray, resizeArea } from "./imgops.js";

const imageMinimum = 200, faceMinimum = 80, detectionMinimum = 0.6;

function faceSize({ bbox: [x1, y1, x2, y2] }) {
  return Math.min(x2 - x1, y2 - y1);
}

// A comparison may have many faces. Reuse the intake measurements without
// treating a plain background, a side pose or a missing face as low quality.
export function comparisonRetry(img, faces) {
  if (faces.some(face => faceSize(face) < faceMinimum)) return "SMALL_FACE";
  if (Math.min(img.w, img.h) < imageMinimum || faces.some(face => face.det_score < detectionMinimum)) return "LOW_QUALITY";
}

/** cv2.Laplacian(ksize=1) 분산 — 가장자리는 BORDER_REFLECT_101 */
export function laplacianVar(gray) {
  const { w, h, data } = gray;
  const at = (x, y) => {
    if (x < 0) x = -x; if (y < 0) y = -y;
    if (x >= w) x = 2 * w - 2 - x; if (y >= h) y = 2 * h - 2 - y;
    return data[y * w + x];
  };
  let s = 0, s2 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) - 4 * data[y * w + x];
    s += v; s2 += v * v;
  }
  const n = w * h, m = s / n;
  return s2 / n - m * m;
}

export function sharpness(img) {
  let gray = toGray(img);
  const scale = 1000 / Math.max(img.w, img.h);
  if (scale < 1) gray = resizeArea(gray, Math.round(img.w * scale), Math.round(img.h * scale));
  return laplacianVar(gray);
}

/** 반환: {checks: [{item, value, status(pass|warn|fail), note}], passed} */
export function qualityCheck(img, faces) {
  const checks = [], add = (item, value, status, note) => checks.push({ item, value, status, note });
  const short = Math.min(img.w, img.h), sharp = sharpness(img);
  add("해상도", `${img.w}×${img.h}`, short >= imageMinimum ? "pass" : "fail", short >= imageMinimum ? "짧은 변 200px 이상" : "너무 작습니다 (짧은 변 200px 미만)");
  // 배경이 단색이거나 작은 사진은 값이 낮게 나오므로 선명도는 거절하지 않고 주의만 표시
  add("선명도", sharp.toFixed(0), sharp >= 60 ? "pass" : "warn", sharp >= 60 ? "선명함" : "흐리거나 단순한 사진 — 정확도가 떨어질 수 있음");
  const n = faces.length;
  add("얼굴 수", String(n), n === 1 ? "pass" : "fail", n === 1 ? "본인 얼굴 1개" : (n === 0 ? "얼굴을 찾지 못했습니다" : "본인만 나온 사진이어야 합니다"));
  if (n === 1) {
    const fs = faceSize(faces[0]);
    add("얼굴 크기", `${fs}px`, fs >= faceMinimum ? "pass" : "warn", fs >= faceMinimum ? "충분함" : "얼굴이 작습니다 (80px 미만)");
    const ds = faces[0].det_score;
    add("탐지 신뢰도", ds.toFixed(2), ds >= detectionMinimum ? "pass" : "fail", ds >= detectionMinimum ? "정상" : "얼굴이 불확실합니다");
  }
  return { checks, passed: checks.every(c => c.status !== "fail") };
}
