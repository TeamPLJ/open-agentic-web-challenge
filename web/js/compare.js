// Pairwise comparison and candidate decisions. A candidate is something a person must confirm.
import { hammingDistance } from './pdq.js';

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const round = v => Math.round(v * 1000) / 1000;

const unmeasured = reason => ({ status: 'unmeasured', reason });

function facePair(a, b, threshold) {
  for (const p of [a, b]) if (p.faceStatus.status === 'unmeasured') return unmeasured(p.faceStatus.reason);
  if (a.faceStatus.status === 'no_face' || b.faceStatus.status === 'no_face') return { status: 'no_face' };
  const similarity = round(dot(a.face, b.face));
  return { status: 'ok', similarity, candidate: threshold === null ? null : similarity > threshold };
}

function imagePair(a, b, threshold) {
  for (const p of [a, b]) if (!p.image) return unmeasured(p.imageReason);
  const similarity = round(dot(a.image, b.image));
  return { status: 'ok', similarity, candidate: threshold === null ? null : similarity > threshold };
}

function hashPair(a, b, threshold) {
  const distance = hammingDistance(a.hash.bits, b.hash.bits);
  return { status: 'ok', distance, candidate: threshold === null ? null : distance <= threshold };
}

export function comparePair(a, b, thresholds) {
  return {
    face: facePair(a, b, thresholds.faceSimilarity),
    image: imagePair(a, b, thresholds.imageSimilarity),
    hash: hashPair(a, b, thresholds.hashDistance),
  };
}
