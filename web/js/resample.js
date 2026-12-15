// Resampling that follows OpenCV, so results do not depend on the browser's canvas smoothing.
// All images are tightly packed 8-bit RGB.

// Source pixels and weights for each output pixel, as in cv2.INTER_AREA.
function areaTable(srcSize, dstSize, scale) {
  const table = [];
  for (let d = 0; d < dstSize; d++) {
    const from = d * scale, to = from + scale, cell = Math.min(scale, srcSize - from);
    const last = Math.min(Math.floor(to), srcSize - 1), first = Math.min(Math.ceil(from), last);
    const entries = [];
    if (first - from > 1e-3) entries.push([first - 1, (first - from) / cell]);
    for (let s = first; s < last; s++) entries.push([s, 1 / cell]);
    if (to - last > 1e-3) entries.push([last, Math.min(to - last, 1, cell) / cell]);
    table.push(entries);
  }
  return table;
}

function shrinkArea(src, width, height, outWidth, outHeight, scaleX, scaleY) {
  const columns = areaTable(width, outWidth, scaleX), rows = areaTable(height, outHeight, scaleY);
  const out = new Uint8ClampedArray(outWidth * outHeight * 3);
  const row = new Float32Array(outWidth * 3), sum = new Float32Array(outWidth * 3);
  let cached = -1;
  for (let y = 0; y < outHeight; y++) {
    sum.fill(0);
    for (const [sy, wy] of rows[y]) {
      if (sy !== cached) {
        row.fill(0);
        for (let x = 0; x < outWidth; x++) {
          for (const [sx, wx] of columns[x]) {
            const s = (sy * width + sx) * 3;
            row[x * 3] += src[s] * wx; row[x * 3 + 1] += src[s + 1] * wx; row[x * 3 + 2] += src[s + 2] * wx;
          }
        }
        cached = sy;
      }
      for (let i = 0; i < sum.length; i++) sum[i] += row[i] * wy;
    }
    out.set(sum, y * outWidth * 3); // Uint8ClampedArray rounds
  }
  return out;
}

// Bilinear sample at pixel-centre coordinates. Outside pixels are black, or the edge when `clamp` is set.
function sample(src, width, height, x, y, clamp, out, o) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  let r = 0, g = 0, b = 0;
  for (let k = 0; k < 4; k++) {
    let px = x0 + (k & 1), py = y0 + (k >> 1);
    if (clamp) {
      px = Math.min(width - 1, Math.max(0, px)); py = Math.min(height - 1, Math.max(0, py));
    } else if (px < 0 || py < 0 || px >= width || py >= height) continue;
    const w = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy), s = (py * width + px) * 3;
    r += src[s] * w; g += src[s + 1] * w; b += src[s + 2] * w;
  }
  out[o] = r; out[o + 1] = g; out[o + 2] = b;
}

/** Resizes to the given size: area averaging when shrinking, bilinear when enlarging. */
export function resize(src, width, height, outWidth, outHeight, scaleX = width / outWidth, scaleY = height / outHeight) {
  if (scaleX >= 1 && scaleY >= 1) return shrinkArea(src, width, height, outWidth, outHeight, scaleX, scaleY);
  const out = new Uint8ClampedArray(outWidth * outHeight * 3);
  for (let y = 0; y < outHeight; y++) {
    for (let x = 0; x < outWidth; x++) {
      sample(src, width, height, (x + 0.5) * scaleX - 0.5, (y + 0.5) * scaleY - 0.5, true, out, (y * outWidth + x) * 3);
    }
  }
  return out;
}

/** cv2.warpAffine for the similarity transform u = a*x - b*y + tx, v = b*x + a*y + ty. */
export function warpSimilarity(src, width, height, { a, b, tx, ty }, size) {
  const out = new Uint8ClampedArray(size * size * 3), d = a * a + b * b;
  for (let v = 0; v < size; v++) {
    for (let u = 0; u < size; u++) {
      const p = u - tx, q = v - ty;
      sample(src, width, height, (a * p + b * q) / d, (a * q - b * p) / d, false, out, (v * size + u) * 3);
    }
  }
  return out;
}
