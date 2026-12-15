// AuraFace glintr100: aligned 112x112 RGB face -> normalized 512-d face descriptor.
import { normalize, toPlanes } from './image.js';

export async function faceDescriptor(ort, session, alignedRgb) {
  const planes = toPlanes(alignedRgb, 112 * 112, [0, 1, 2], v => (v - 127.5) / 127.5);
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', planes, [1, 3, 112, 112]) });
  return normalize(out[session.outputNames[0]].data);
}
