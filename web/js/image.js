// Pixel helpers. All functions work on tightly packed 8-bit RGB.

export async function decode(blob) {
  // EXIF orientation is applied; ICC conversion is off to match the reference libraries.
  return createImageBitmap(blob, { imageOrientation: 'from-image', colorSpaceConversion: 'none' });
}

export function canvas2d(width, height) {
  const canvas = new OffscreenCanvas(width, height);
  return canvas.getContext('2d', { willReadFrequently: true });
}

export function rgbOf(ctx) {
  const { width, height } = ctx.canvas;
  const d = ctx.getImageData(0, 0, width, height).data;
  const rgb = new Uint8ClampedArray(width * height * 3);
  for (let i = 0, j = 0; i < d.length; i += 4, j += 3) {
    rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2];
  }
  return rgb;
}

export function toRgb(bitmap) {
  const ctx = canvas2d(bitmap.width, bitmap.height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, bitmap.width, bitmap.height);
  ctx.drawImage(bitmap, 0, 0);
  return rgbOf(ctx);
}

// RGB -> NCHW float32. `order` picks the channel order, `f` maps each 8-bit value.
export function toPlanes(rgb, pixels, order, f) {
  const out = new Float32Array(3 * pixels);
  for (let i = 0; i < pixels; i++) {
    for (let c = 0; c < 3; c++) out[c * pixels + i] = f(rgb[i * 3 + order[c]], c);
  }
  return out;
}

export function normalize(vector) {
  const n = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, v => v / n);
}
