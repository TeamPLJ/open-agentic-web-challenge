import { longestSide } from "./contracts.ts";

/** This transform is shared by the builder and the on-device copy check.
 * Compare only equal, complete derivatives, never scores or filenames.
 * Other formats and ambiguous orientation are not evidence of equality. */
export async function normalizeCopy(bytes: Uint8Array, signal?: AbortSignal) {
  if (bytes.length > 10 * 1024 * 1024 || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return;
  const { decode, encode } = await import("jpeg-js");
  signal?.throwIfAborted();
  const raw = decode(bytes, { useTArray: true, tolerantDecoding: false, maxResolutionInMP: 12, maxMemoryUsageInMB: 128 });
  let pixels: Uint8Array | undefined;
  try {
    if ("exifBuffer" in raw && raw.exifBuffer !== undefined) return;
    const scale = Math.min(1, longestSide.SMALL / Math.max(raw.width, raw.height));
    const width = Math.max(1, Math.round(raw.width * scale));
    const height = Math.max(1, Math.round(raw.height * scale));
    pixels = new Uint8Array(4 * width * height);
    // Integer box averaging gives identical pixels on the build and tab paths.
    for (let y = 0; y < height; y++) {
      const bottom = Math.floor((y + 1) * raw.height / height);
      for (let x = 0; x < width; x++) {
        const right = Math.floor((x + 1) * raw.width / width);
        let r = 0, g = 0, b = 0, count = 0;
        for (let v = Math.floor(y * raw.height / height); v < bottom; v++) {
          for (let u = Math.floor(x * raw.width / width); u < right; u++) {
            const pos = (v * raw.width + u) * 4;
            r += raw.data[pos]; g += raw.data[pos + 1]; b += raw.data[pos + 2]; count++;
          }
        }
        const offset = 4 * (y * width + x);
        pixels[offset] = Math.round(r / count);
        pixels[offset + 1] = Math.round(g / count);
        pixels[offset + 2] = Math.round(b / count);
        pixels[offset + 3] = 255;
      }
    }
    return encode({ width, height, data: pixels }, 76).data as Uint8Array;
  } finally {
    raw.data.fill(0);
    pixels?.fill(0);
  }
}
