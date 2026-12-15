// YuNet face detection and 5-point alignment to 112x112.
import { canvas2d, rgbOf, toPlanes } from './image.js';
import { DETECTION_THRESHOLD } from './config.js';

const SIZE = 640;
// ArcFace alignment template: eyes, nose, mouth corners in a 112x112 crop.
const TEMPLATE = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

export async function detectFace(ort, session, bitmap) {
  const scale = Math.min(SIZE / bitmap.width, SIZE / bitmap.height);
  const ctx = canvas2d(SIZE, SIZE);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, bitmap.width * scale, bitmap.height * scale);
  const planes = toPlanes(rgbOf(ctx), SIZE * SIZE, [2, 1, 0], v => v); // BGR, 0..255
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', planes, [1, 3, SIZE, SIZE]) });

  let best = null;
  for (const stride of [8, 16, 32]) {
    const cls = out[`cls_${stride}`].data, obj = out[`obj_${stride}`].data;
    const kps = out[`kps_${stride}`].data, bbox = out[`bbox_${stride}`].data;
    const cols = SIZE / stride;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.max(0, cls[i]) * Math.max(0, obj[i]));
      if (score < DETECTION_THRESHOLD || (best && score <= best.score)) continue;
      const col = i % cols, row = Math.floor(i / cols);
      const points = [0, 1, 2, 3, 4].map(k => [
        (kps[i * 10 + 2 * k] + col) * stride / scale,
        (kps[i * 10 + 2 * k + 1] + row) * stride / scale,
      ]);
      const w = Math.exp(bbox[i * 4 + 2]) * stride / scale, h = Math.exp(bbox[i * 4 + 3]) * stride / scale;
      const cx = (bbox[i * 4] + col) * stride / scale, cy = (bbox[i * 4 + 1] + row) * stride / scale;
      best = { score, points, box: [cx - w / 2, cy - h / 2, w, h] };
    }
  }
  return best;
}

const mean = points => [0, 1].map(k => points.reduce((s, p) => s + p[k], 0) / points.length);

// Least-squares similarity transform from the 5 landmarks to the template.
export function alignFace(bitmap, points) {
  const from = mean(points), to = mean(TEMPLATE);
  let a = 0, b = 0, d = 0;
  points.forEach((p, i) => {
    const x = p[0] - from[0], y = p[1] - from[1], u = TEMPLATE[i][0] - to[0], v = TEMPLATE[i][1] - to[1];
    a += x * u + y * v;
    b += x * v - y * u;
    d += x * x + y * y;
  });
  a /= d; b /= d;
  const ctx = canvas2d(112, 112);
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(a, b, -b, a, to[0] - (a * from[0] - b * from[1]), to[1] - (b * from[0] + a * from[1]));
  ctx.drawImage(bitmap, 0, 0);
  return rgbOf(ctx);
}
