// 이미지 연산 — OpenCV(cv2)에서 쓰던 처리를 브라우저 JavaScript로 옮긴 것
// 모든 이미지는 {w, h, c, data} 형태 (c=3 이면 RGB 순서, data 는 Uint8Array 또는 Float32Array)

/** 파일·Blob·ArrayBuffer → RGB 이미지. EXIF 회전은 반영하고 색 변환은 하지 않음 (cv2.imdecode 와 같게) */
export async function decodeImage(src) {
  const blob = src instanceof Blob ? src : new Blob([src]);
  let bmp;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: "from-image", colorSpaceConversion: "none", premultiplyAlpha: "none" });
  } catch (_) {
    throw new Error("이미지를 읽을 수 없습니다");
  }
  const cv = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const rgba = ctx.getImageData(0, 0, cv.width, cv.height).data;
  return fromRGBA(rgba, cv.width, cv.height);
}

export function fromRGBA(rgba, w, h) {
  const out = new Uint8Array(w * h * 3);
  for (let p = 0, q = 0; q < out.length; p += 4, q += 3) {
    // 투명 픽셀은 검정 배경 위에 놓인 것으로 계산 (cv2 IMREAD_COLOR 는 알파를 버림)
    out[q] = rgba[p]; out[q + 1] = rgba[p + 1]; out[q + 2] = rgba[p + 2];
  }
  return { w, h, c: 3, data: out };
}

export function toRGBA(img) {
  const out = new Uint8ClampedArray(img.w * img.h * 4);
  for (let p = 0, q = 0; q < img.data.length; p += 4, q += 3) {
    out[p] = img.data[q]; out[p + 1] = img.data[q + 1]; out[p + 2] = img.data[q + 2]; out[p + 3] = 255;
  }
  return out;
}

/** 픽셀만 PNG로 다시 인코딩 → 메타데이터(EXIF·GPS 등)는 모두 빠짐 */
export async function encodePng(img) {
  const cv = new OffscreenCanvas(img.w, img.h);
  cv.getContext("2d").putImageData(new ImageData(toRGBA(img), img.w, img.h), 0, 0);
  return cv.convertToBlob({ type: "image/png" });
}

/** 화면 표시용 data URL (112×112 얼굴 등 작은 이미지) */
export async function toDataUrl(img) {
  const blob = await encodePng(img);
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return "data:image/png;base64," + btoa(s);
}

// ---------------------------------------------------------------- 크기 바꾸기
/** cv2.resize(INTER_LINEAR) 와 같은 좌표 규칙의 쌍선형 보간 */
export function resizeLinear(img, nw, nh) {
  const { w, h, c, data } = img;
  if (data instanceof Uint8Array) return resizeLinearU8(img, nw, nh);
  const out = new (data instanceof Float32Array || data instanceof Float64Array ? Float32Array : Uint8Array)(nw * nh * c);
  const round = out instanceof Uint8Array;
  const sx = w / nw, sy = h / nh;
  const x0 = new Int32Array(nw), x1 = new Int32Array(nw), fx = new Float32Array(nw);
  for (let x = 0; x < nw; x++) {
    let s = (x + 0.5) * sx - 0.5;
    let i = Math.floor(s), f = s - i;
    if (i < 0) { i = 0; f = 0; }
    if (i >= w - 1) { i = w - 1; f = 0; }
    x0[x] = i; x1[x] = Math.min(i + 1, w - 1); fx[x] = f;
  }
  for (let y = 0; y < nh; y++) {
    let s = (y + 0.5) * sy - 0.5;
    let j = Math.floor(s), fy = s - j;
    if (j < 0) { j = 0; fy = 0; }
    if (j >= h - 1) { j = h - 1; fy = 0; }
    const r0 = j * w * c, r1 = Math.min(j + 1, h - 1) * w * c;
    for (let x = 0; x < nw; x++) {
      const a = x0[x] * c, b = x1[x] * c, f = fx[x], o = (y * nw + x) * c;
      for (let k = 0; k < c; k++) {
        const top = data[r0 + a + k] * (1 - f) + data[r0 + b + k] * f;
        const bot = data[r1 + a + k] * (1 - f) + data[r1 + b + k] * f;
        const v = top * (1 - fy) + bot * fy;
        out[o + k] = round ? Math.round(v) : v;
      }
    }
  }
  return { w: nw, h: nh, c, data: out };
}

/** 8비트 이미지: OpenCV 와 같은 고정소수점(가중치 11비트) 계산 → 결과 픽셀이 cv2.resize 와 거의 같음 */
function resizeLinearU8(img, nw, nh) {
  const { w, h, c, data } = img, B = 2048;
  const out = new Uint8Array(nw * nh * c);
  const sx = w / nw, sy = h / nh;
  const x0 = new Int32Array(nw), x1 = new Int32Array(nw), ax = new Int32Array(nw), ax0 = new Int32Array(nw);
  for (let x = 0; x < nw; x++) {
    const s = (x + 0.5) * sx - 0.5;
    let i = Math.floor(s), f = s - i;
    if (i < 0) { i = 0; f = 0; }
    if (i >= w - 1) { i = w - 1; f = 0; }
    x0[x] = i; x1[x] = Math.min(i + 1, w - 1); ax[x] = Math.round(f * B); ax0[x] = Math.round((1 - f) * B);
  }
  const rowBuf = (j, buf) => {
    const r = j * w * c;
    for (let x = 0; x < nw; x++) {
      const a = x0[x] * c, b = x1[x] * c, f1 = ax[x], f0 = ax0[x], o = x * c;
      for (let k = 0; k < c; k++) buf[o + k] = data[r + a + k] * f0 + data[r + b + k] * f1;
    }
  };
  const t0 = new Int32Array(nw * c), t1 = new Int32Array(nw * c);
  for (let y = 0; y < nh; y++) {
    const s = (y + 0.5) * sy - 0.5;
    let j = Math.floor(s), fy = s - j;
    if (j < 0) { j = 0; fy = 0; }
    if (j >= h - 1) { j = h - 1; fy = 0; }
    const b1 = Math.round(fy * B), b0 = Math.round((1 - fy) * B);
    rowBuf(j, t0); rowBuf(Math.min(j + 1, h - 1), t1);
    const o = y * nw * c;
    // OpenCV 의 SIMD 경로와 같은 순서: (S>>4)*β 의 상위 16비트를 더하고 +2 >> 2
    for (let i = 0; i < nw * c; i++) {
      const v = (Math.floor((t0[i] >> 4) * b0 / 65536) + Math.floor((t1[i] >> 4) * b1 / 65536) + 2) >> 2;
      out[o + i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  return { w: nw, h: nh, c, data: out };
}

function areaWeights(src, dst) {
  // 출력 칸마다 겹치는 입력 칸과 비율 (cv2 INTER_AREA 축소와 같은 방식)
  const scale = src / dst, tab = [];
  for (let d = 0; d < dst; d++) {
    const f0 = d * scale, f1 = f0 + scale, items = [];
    for (let s = Math.floor(f0); s < Math.min(src, Math.ceil(f1 - 1e-9)); s++) {
      const ov = Math.min(f1, s + 1) - Math.max(f0, s);
      if (ov > 1e-9) items.push([s, ov / scale]);
    }
    tab.push(items);
  }
  return tab;
}

/** cv2.resize(INTER_AREA): 축소할 때 넓이 평균. 확대가 필요하면 쌍선형으로 대신함 */
export function resizeArea(img, nw, nh) {
  const { w, h, c, data } = img;
  if (nw > w || nh > h) return resizeLinear(img, nw, nh);
  const isU8 = data instanceof Uint8Array;
  const tx = areaWeights(w, nw), ty = areaWeights(h, nh);
  const tmp = new Float64Array(h * nw * c);
  for (let y = 0; y < h; y++) {
    const r = y * w * c, o = y * nw * c;
    for (let x = 0; x < nw; x++) for (const [s, wt] of tx[x]) for (let k = 0; k < c; k++) tmp[o + x * c + k] += data[r + s * c + k] * wt;
  }
  const out = isU8 ? new Uint8Array(nw * nh * c) : new Float32Array(nw * nh * c);
  const acc = new Float64Array(nw * c);
  for (let y = 0; y < nh; y++) {
    const o = y * nw * c;
    acc.fill(0);
    for (const [s, wt] of ty[y]) { const r = s * nw * c; for (let i = 0; i < nw * c; i++) acc[i] += tmp[r + i] * wt; }
    for (let i = 0; i < nw * c; i++) out[o + i] = isU8 ? Math.min(255, Math.max(0, Math.round(acc[i]))) : acc[i];
  }
  return { w: nw, h: nh, c, data: out };
}

// ---------------------------------------------------------------- 변환
/** cv2.warpAffine(INTER_LINEAR, 바깥은 0) — M 은 원본→결과 2×3 행렬 */
export function warpAffine(img, M, ow, oh) {
  const { w, h, c, data } = img;
  const [a, b, tx, d, e, ty] = M;
  const det = a * e - b * d;
  const ia = e / det, ib = -b / det, id = -d / det, ie = a / det;
  const itx = -(ia * tx + ib * ty), ity = -(id * tx + ie * ty);
  const out = new Uint8Array(ow * oh * c);
  const px = (x, y, k) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : data[(y * w + x) * c + k];
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const sx = ia * x + ib * y + itx, sy = id * x + ie * y + ity;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    if (x0 < -1 || y0 < -1 || x0 >= w || y0 >= h) continue;
    const o = (y * ow + x) * c;
    for (let k = 0; k < c; k++) {
      const v = (px(x0, y0, k) * (1 - fx) + px(x0 + 1, y0, k) * fx) * (1 - fy) +
                (px(x0, y0 + 1, k) * (1 - fx) + px(x0 + 1, y0 + 1, k) * fx) * fy;
      out[o + k] = Math.round(v);
    }
  }
  return { w: ow, h: oh, c, data: out };
}

/** 사각형 부분만 잘라 냄 (좌표는 정수로 내림) */
export function crop(img, x, y, cw, ch) {
  const { w, c, data } = img;
  x = Math.trunc(x); y = Math.trunc(y); cw = Math.trunc(cw); ch = Math.trunc(ch);
  const out = new Uint8Array(cw * ch * c);
  for (let r = 0; r < ch; r++) out.set(data.subarray(((y + r) * w + x) * c, ((y + r) * w + x + cw) * c), r * cw * c);
  return { w: cw, h: ch, c, data: out };
}

/** JPEG 로 다시 저장했다가 읽기 (게시물로 다시 올릴 때처럼 화질이 떨어진 사본 만들기) */
export async function reencodeJpeg(img, quality) {
  const cv = new OffscreenCanvas(img.w, img.h);
  cv.getContext("2d").putImageData(new ImageData(toRGBA(img), img.w, img.h), 0, 0);
  return decodeImage(await cv.convertToBlob({ type: "image/jpeg", quality }));
}

/** 둘레의 한 가지 색 테두리를 떼어 냄 (캡처·꾸미기로 붙은 테두리). 뗄 것이 없으면 null.
 *  바깥 줄의 가운데 색과 거의 같은(±14) 칸이 98.5% 이상인 줄을 네 변에서 안쪽으로 떼어 냄.
 *  배경이 한 가지 색인 사진은 배경까지 떼어질 수 있으므로, 떼지 않은 사진과 함께 비교해야 함 */
export function trimBorder(img) {
  const { w, h, data } = img, TOL = 14, FRAC = 0.985;
  const run = (lines, len, at) => {   // at(줄 번호, 줄 안의 자리) → 화소 시작 위치
    const ref = [0, 1, 2].map(k => { const v = new Uint8Array(len); for (let i = 0; i < len; i++) v[i] = data[at(0, i) + k]; v.sort(); return (v[(len - 1) >> 1] + v[len >> 1]) / 2; });
    let n = 0;
    for (; n < lines; n++) {
      let same = 0;
      for (let i = 0; i < len; i++) { const p = at(n, i); if (Math.abs(data[p] - ref[0]) <= TOL && Math.abs(data[p + 1] - ref[1]) <= TOL && Math.abs(data[p + 2] - ref[2]) <= TOL) same++; }
      if (same / len < FRAC) break;
    }
    return n;
  };
  const top = run(Math.trunc(h * 0.45), w, (n, i) => (n * w + i) * 3), bottom = run(Math.trunc(h * 0.45), w, (n, i) => ((h - 1 - n) * w + i) * 3);
  const mh = h - top - bottom;
  const left = run(Math.trunc(w * 0.45), mh, (n, i) => ((top + i) * w + n) * 3), right = run(Math.trunc(w * 0.45), mh, (n, i) => ((top + i) * w + w - 1 - n) * 3);
  const mw = w - left - right;
  if (top + bottom + left + right === 0 || mw < 32 || mh < 32) return null;
  return crop(img, left, top, mw, mh);
}

/** 둘레에 단색 여백 붙이기 (cv2.copyMakeBorder BORDER_CONSTANT) */
export function padConstant(img, pad, color) {
  const { w, h, c, data } = img, nw = w + 2 * pad, nh = h + 2 * pad;
  const out = new Uint8Array(nw * nh * c);
  for (let i = 0; i < nw * nh; i++) for (let k = 0; k < c; k++) out[i * c + k] = color[k];
  for (let y = 0; y < h; y++) out.set(data.subarray(y * w * c, (y + 1) * w * c), ((y + pad) * nw + pad) * c);
  return { w: nw, h: nh, c, data: out };
}

export function meanColor(img) {
  const s = [0, 0, 0], n = img.w * img.h;
  for (let i = 0; i < img.data.length; i += 3) { s[0] += img.data[i]; s[1] += img.data[i + 1]; s[2] += img.data[i + 2]; }
  return s.map(v => Math.floor(v / n));
}

/** RGB → 회색 (cv2.COLOR_BGR2GRAY 와 같은 가중치, 정수로 반올림) */
export function toGray(img) {
  const out = new Uint8Array(img.w * img.h);
  for (let i = 0, q = 0; i < out.length; i++, q += 3) out[i] = Math.round(0.299 * img.data[q] + 0.587 * img.data[q + 1] + 0.114 * img.data[q + 2]);
  return { w: img.w, h: img.h, c: 1, data: out };
}

/** 90도 단위 회전·반전 (rot: 시계방향 90도 횟수, flip: 좌우 반전 먼저) — 단일 채널 Float 배열용 */
export function dihedral(img, rot, flip) {
  let { w, h, data } = img;
  let cur = data;
  if (flip) {
    const o = new cur.constructor(cur.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = cur[y * w + (w - 1 - x)];
    cur = o;
  }
  for (let r = 0; r < rot; r++) {
    const o = new cur.constructor(cur.length), nw = h, nh = w;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[x * nw + (nw - 1 - y)] = cur[y * w + x];
    cur = o; w = nw; h = nh;
  }
  return { w, h, c: 1, data: cur };
}
