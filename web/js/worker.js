// All heavy work runs here so the page stays responsive.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs';
import { MODELS, ORT_BASE } from './config.js';
import { fetchModel } from './models.js';
import { decode, toRgb } from './image.js';
import { alignFace, detectFace } from './detect.js';
import { faceDescriptor } from './embed.js';
import { imageDescriptor } from './sscd.js';
import { pdqHash, toHex } from './pdq.js';

ort.env.wasm.wasmPaths = ORT_BASE;
ort.env.wasm.numThreads = 1;

const sessions = new Map(); // name -> Promise<{session} | {reason}>

function loadModel(name, spec, report) {
  const key = `${name} ${spec.url}`;
  if (!sessions.has(key)) {
    sessions.set(key, (async () => {
      try {
        const bytes = await fetchModel(spec, (loaded, total) => report({ stage: 'download', model: name, loaded, total }));
        report({ stage: 'start', model: name });
        return { session: await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] }) };
      } catch (error) {
        sessions.delete(key); // allow a retry on the next run
        return { reason: `${name}: ${error.message || error}` };
      }
    })());
  }
  return sessions.get(key);
}

async function loadAll(overrides, report) {
  const models = {};
  for (const name of Object.keys(MODELS)) {
    models[name] = await loadModel(name, { ...MODELS[name], ...overrides?.[name] }, report);
  }
  return models;
}

// Everything computed from one photo.
async function extract(blob, models, { faces = true } = {}) {
  const bitmap = await decode(blob);
  const { width, height } = bitmap;
  const rgb = toRgb(bitmap);
  const photo = { width, height, hash: pdqHash(rgb, width, height), face: null, image: null };

  if (models.sscd.session) photo.image = await imageDescriptor(ort, models.sscd.session, rgb, width, height);
  else photo.imageReason = models.sscd.reason;

  if (!faces) {
    photo.faceStatus = { status: 'skipped' };
  } else if (!models.yunet.session) {
    photo.faceStatus = { status: 'unmeasured', reason: models.yunet.reason };
  } else {
    const found = await detectFace(ort, models.yunet.session, rgb, width, height);
    if (!found) photo.faceStatus = { status: 'no_face' };
    else {
      photo.faceStatus = {
        status: 'ok', score: Math.round(found.score * 1000) / 1000,
        box: found.box.map(Math.round), landmarks: found.points.map(p => p.map(Math.round)),
      };
      if (models.auraface.session) {
        photo.face = await faceDescriptor(ort, models.auraface.session, alignFace(rgb, width, height, found.points));
      } else {
        photo.faceReason = models.auraface.reason;
      }
    }
  }
  bitmap.close();
  return photo;
}

// Input: photos. Output: a face descriptor and an image fingerprint for each.
async function analyze({ files, models: overrides }, report) {
  const models = await loadAll(overrides, report);
  const photos = [];
  for (const [index, file] of files.entries()) {
    report({ stage: 'photo', index, count: files.length });
    const p = await extract(file, models);
    const faceReason = p.faceReason ?? p.faceStatus.reason ?? (p.faceStatus.status === 'no_face' ? 'no face found' : undefined);
    photos.push({
      index, width: p.width, height: p.height,
      face: p.faceStatus,
      faceDescriptor: p.face ? { status: 'ok', values: [...p.face] } : { status: p.faceStatus.status === 'no_face' ? 'no_face' : 'unmeasured', reason: faceReason },
      fingerprint: {
        pdq: { status: 'ok', hash: toHex(p.hash.bits), mirroredHash: toHex(p.hash.mirroredBits), quality: p.hash.quality },
        sscd: p.image ? { status: 'ok', values: [...p.image] } : { status: 'unmeasured', reason: p.imageReason },
      },
    });
  }
  return {
    models: Object.fromEntries(Object.entries(models).map(([name, m]) => [name,
      { source: { ...MODELS[name], ...overrides?.[name] }.url, ...(m.session ? { status: 'ok' } : { status: 'unmeasured', reason: m.reason }) }])),
    photos,
  };
}

// Raw values for the local measurement and parity pages only.
async function raw({ files, faces }, report) {
  const models = await loadAll(undefined, report);
  const out = [];
  for (const [index, file] of files.entries()) {
    report({ stage: 'photo', index, count: files.length });
    const p = await extract(file, models, { faces });
    out.push({
      faceStatus: p.faceStatus, face: p.face && [...p.face], image: p.image && [...p.image],
      hash: [...p.hash.bits], mirroredHash: [...p.hash.mirroredBits], quality: p.hash.quality,
    });
  }
  return out;
}

const handlers = { analyze, raw };

let queue = Promise.resolve();
onmessage = ({ data: { id, type, payload } }) => {
  queue = queue.then(async () => {
    try {
      const report = progress => postMessage({ id, progress });
      postMessage({ id, result: await handlers[type](payload, report) });
    } catch (error) {
      postMessage({ id, error: String(error?.message || error) });
    }
  });
};
