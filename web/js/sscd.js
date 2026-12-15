// SSCD image fingerprint. The model expects Pillow-style antialiased bilinear resizing to 320x320.
import { normalize, toPlanes } from './image.js';

const SIZE = 320;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

// One horizontal pass, rounding to 8 bits like Pillow does between passes.
function resizeWidth(src, width, height, outWidth) {
  const scale = width / outWidth, support = Math.max(scale, 1);
  const dst = new Uint8ClampedArray(outWidth * height * 3);
  for (let x = 0; x < outWidth; x++) {
    const center = (x + 0.5) * scale;
    const from = Math.max(0, Math.floor(center - support + 0.5));
    const to = Math.min(width, Math.floor(center + support + 0.5));
    const weights = [];
    let total = 0;
    for (let i = from; i < to; i++) {
      const w = Math.max(0, 1 - Math.abs((i - center + 0.5) / support));
      weights.push(w);
      total += w;
    }
    for (let y = 0; y < height; y++) {
      for (let c = 0; c < 3; c++) {
        let v = 0;
        for (let k = 0; k < weights.length; k++) v += src[(y * width + from + k) * 3 + c] * weights[k];
        dst[(y * outWidth + x) * 3 + c] = Math.round(v / total);
      }
    }
  }
  return dst;
}

function transpose(src, width, height) {
  const dst = new Uint8ClampedArray(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) dst[(x * height + y) * 3 + c] = src[(y * width + x) * 3 + c];
    }
  }
  return dst;
}

export async function imageDescriptor(ort, session, rgb, width, height) {
  const narrow = resizeWidth(rgb, width, height, SIZE);
  const square = resizeWidth(transpose(narrow, SIZE, height), height, SIZE, SIZE);
  const small = transpose(square, SIZE, SIZE);
  const planes = toPlanes(small, SIZE * SIZE, [0, 1, 2], (v, c) => (v / 255 - MEAN[c]) / STD[c]);
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', planes, [1, 3, SIZE, SIZE]) });
  return normalize(out[session.outputNames[0]].data);
}
