// 02 이미지 지문 — PDQ 방식 256비트 (intake.py 의 pdq_hash 와 같은 계산)
// Meta가 공개한 PDQ 계산 방식을 옮긴 참고 구현. 공식 라이브러리와 비트 단위로 똑같지는 않을 수 있음.
import { resizeArea, dihedral } from "./imgops.js";

export const PDQ_SAME = 30;   // 기획서 02-3: 해밍 거리 30 이하이면 같은 사진

const D = [];   // 16×64 DCT 행렬 (직류 성분 제외)
for (let i = 0; i < 16; i++) { const row = []; for (let j = 0; j < 64; j++) row.push(Math.sqrt(2 / 64) * Math.cos(Math.PI / 128 * (i + 1) * (2 * j + 1))); D.push(row); }

function luminance(img) {
  const out = new Float64Array(img.w * img.h);
  for (let i = 0, q = 0; i < out.length; i++, q += 3) out[i] = 0.299 * img.data[q] + 0.587 * img.data[q + 1] + 0.114 * img.data[q + 2];
  return { w: img.w, h: img.h, c: 1, data: out };
}

function hashSmall(small) {   // small: 64×64 밝기
  const S = small.data, T = new Float64Array(16 * 64), B = new Float64Array(256);
  for (let i = 0; i < 16; i++) for (let c = 0; c < 64; c++) { let s = 0; for (let k = 0; k < 64; k++) s += D[i][k] * S[k * 64 + c]; T[i * 64 + c] = s; }
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) { let s = 0; for (let k = 0; k < 64; k++) s += T[i * 64 + k] * D[j][k]; B[i * 16 + j] = s; }
  const sorted = Float64Array.from(B).sort(), med = (sorted[127] + sorted[128]) / 2;
  const bits = Array.from(B, v => (v > med ? 1 : 0));
  const flat = bits.slice().reverse();
  let hex = "";
  for (let i = 0; i < 256; i += 4) hex += ((flat[i] << 3) | (flat[i + 1] << 2) | (flat[i + 2] << 1) | flat[i + 3]).toString(16);
  return { hex, bits };
}

/** 반환: {hex (64자), bits (16×16), quality (0~100, 무늬가 많을수록 높음 · 참고값)} */
export function pdqHash(img) {
  const small = resizeArea(luminance(img), 64, 64);
  const { hex, bits } = hashSmall(small);
  let gy = 0, gx = 0;
  for (let y = 0; y < 63; y++) for (let x = 0; x < 64; x++) gy += Math.abs(small.data[(y + 1) * 64 + x] - small.data[y * 64 + x]);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 63; x++) gx += Math.abs(small.data[y * 64 + x + 1] - small.data[y * 64 + x]);
  const grad = gy / (63 * 64) + gx / (64 * 63);
  const grid = []; for (let i = 0; i < 16; i++) grid.push(bits.slice(i * 16, i * 16 + 16));
  return { hex, bits: grid, quality: Math.trunc(Math.min(100, grad * 10)) };
}

export const DIHEDRAL = [
  ["원본", 0, false], ["90도 회전", 1, false], ["180도 회전", 2, false], ["270도 회전", 3, false],
  ["좌우 반전", 0, true], ["좌우 반전 + 90도", 1, true], ["상하 반전", 2, true], ["좌우 반전 + 270도", 3, true],
];

/** 회전 4방향 × 반전 2가지 = 8개 해시 (64×64로 줄인 밝기를 돌려서 계산) */
export function pdqVariants(img) {
  const small = resizeArea(luminance(img), 64, 64);
  return DIHEDRAL.map(([name, rot, flip]) => [name, hashSmall(dihedral(small, rot, flip)).hex]);
}

export function hamming(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
}

/** 후보 이미지의 8방향 해시 vs 접수한 사진 해시들 → [가장 가까운 거리, 그때의 변환 이름] */
export function pdqMatch(variants, stored) {
  let best = [257, null];
  for (const [name, h] of variants) for (const s of stored) { const d = hamming(h, s); if (d < best[0]) best = [d, name]; }
  return best;
}
