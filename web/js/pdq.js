// PDQ perceptual hash, ported to JavaScript from the reference C++ implementation in
// facebook/ThreatExchange (pdq), Copyright (c) Meta Platforms, Inc. and affiliates.
// BSD license: see ../licenses/PDQ-LICENSE.txt

const f = Math.fround;

function lumaOf(rgb, pixels) {
  const luma = new Float32Array(pixels);
  for (let i = 0; i < pixels; i++) {
    luma[i] = f(0.299) * rgb[i * 3] + f(0.587) * rgb[i * 3 + 1] + f(0.114) * rgb[i * 3 + 2];
  }
  return luma;
}

// 1-D box filter with a running sum, in the four phases of the reference code.
function box(input, output, offset, length, stride, window) {
  const half = Math.floor((window + 2) / 2);
  let li = offset, ri = offset, oi = offset, sum = 0, size = 0;
  for (let i = 0; i < half - 1; i++) { sum = f(sum + input[ri]); size++; ri += stride; }
  for (let i = 0; i < window - half + 1; i++) {
    sum = f(sum + input[ri]); size++;
    output[oi] = sum / size;
    ri += stride; oi += stride;
  }
  for (let i = 0; i < length - window; i++) {
    sum = f(sum + input[ri]);
    sum = f(sum - input[li]);
    output[oi] = sum / size;
    li += stride; ri += stride; oi += stride;
  }
  for (let i = 0; i < half - 1; i++) {
    sum = f(sum - input[li]); size--;
    output[oi] = sum / size;
    li += stride; oi += stride;
  }
}

function blur(luma, width, height) {
  const windowRows = Math.floor((width + 127) / 128), windowCols = Math.floor((height + 127) / 128);
  const temp = new Float32Array(luma.length);
  for (let rep = 0; rep < 2; rep++) {
    for (let y = 0; y < height; y++) box(luma, temp, y * width, width, 1, windowRows);
    for (let x = 0; x < width; x++) box(temp, luma, x, height, width, windowCols);
  }
}

function decimate(luma, width, height) {
  const out = new Float32Array(64 * 64);
  for (let i = 0; i < 64; i++) {
    const y = Math.floor((i + 0.5) * height / 64);
    for (let j = 0; j < 64; j++) out[i * 64 + j] = luma[y * width + Math.floor((j + 0.5) * width / 64)];
  }
  return out;
}

function quality(a) {
  let sum = 0;
  for (let i = 0; i < 63; i++) {
    for (let j = 0; j < 64; j++) sum += Math.abs(Math.trunc(f((a[i * 64 + j] - a[(i + 1) * 64 + j]) * 100) / 255));
  }
  for (let i = 0; i < 64; i++) {
    for (let j = 0; j < 63; j++) sum += Math.abs(Math.trunc(f((a[i * 64 + j] - a[i * 64 + j + 1]) * 100) / 255));
  }
  return Math.min(100, Math.floor(sum / 90));
}

const DCT = new Float32Array(16 * 64);
for (let i = 0; i < 16; i++) {
  for (let j = 0; j < 64; j++) DCT[i * 64 + j] = Math.sqrt(2 / 64) * Math.cos((Math.PI / 2 / 64) * (i + 1) * (2 * j + 1));
}

function dct(a) {
  const t = new Float32Array(16 * 64), out = new Float32Array(16 * 16);
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 64; j++) {
      let s = 0;
      for (let k = 0; k < 64; k++) s = f(s + f(DCT[i * 64 + k] * a[k * 64 + j]));
      t[i * 64 + j] = s;
    }
  }
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      let s = 0;
      for (let k = 0; k < 64; k++) s = f(s + f(t[i * 64 + k] * DCT[j * 64 + k]));
      out[i * 16 + j] = s;
    }
  }
  return out;
}

function threshold(coefficients) {
  const median = Float32Array.from(coefficients).sort()[127];
  return Uint8Array.from(coefficients, v => (v > median ? 1 : 0));
}

// Returns 256-bit hashes (Uint8Array of 0/1, bit k = row*16+column) and the quality 0..100.
// Mirroring left to right negates the odd horizontal frequencies, which are the even columns here.
export function pdqHash(rgb, width, height) {
  const luma = lumaOf(rgb, width * height);
  blur(luma, width, height);
  const small = decimate(luma, width, height);
  const coefficients = dct(small);
  return {
    bits: threshold(coefficients),
    mirroredBits: threshold(coefficients.map((v, k) => (k % 2 === 0 ? -v : v))),
    quality: quality(small),
  };
}

// 64 hex digits, most significant bit first, as the reference tools print it.
export function toHex(bits) {
  let hex = '';
  for (let k = 252; k >= 0; k -= 4) hex += (bits[k] | bits[k + 1] << 1 | bits[k + 2] << 2 | bits[k + 3] << 3).toString(16);
  return hex;
}

export function hammingDistance(a, b) {
  let n = 0;
  for (let i = 0; i < a.length; i++) n += a[i] ^ b[i];
  return n;
}
