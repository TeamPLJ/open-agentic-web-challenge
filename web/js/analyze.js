// The single entry point used by the page, the site action and the tests.
import { THRESHOLDS } from './config.js';

// Front photo is required (first); up to two side views are optional.
export const MIN_PHOTOS = 1;
export const MAX_PHOTOS = 3;

let worker = null, nextId = 0;
const waiting = new Map();

function fail(message) {
  for (const { reject } of waiting.values()) reject(new Error(message));
  waiting.clear();
  worker?.terminate();
  worker = null;
}

function call(type, payload, onProgress) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const pending = waiting.get(data.id);
      if (!pending) return;
      if (data.progress) return pending.onProgress?.(data.progress);
      waiting.delete(data.id);
      if (data.error) pending.reject(new Error(data.error));
      else pending.resolve(data.result);
    };
    worker.onerror = event => {
      event.preventDefault();
      fail(event.message || 'The analysis worker stopped. This device may not have enough memory.');
    };
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject, onProgress });
    worker.postMessage({ id, type, payload });
  });
}

export function unsupportedReason() {
  for (const name of ['Worker', 'OffscreenCanvas', 'createImageBitmap', 'WebAssembly']) {
    if (!(name in globalThis)) return `This browser does not support ${name}.`;
  }
  return null;
}

/**
 * Compares one to three photos (the first is the front view) in this browser. Resolves to a JSON-serializable report without
 * face descriptors or hashes. `thresholds` and `models` override the settings (used by tests).
 */
export async function analyze(files, { thresholds, models, onProgress } = {}) {
  const list = [...files];
  if (list.length < MIN_PHOTOS || list.length > MAX_PHOTOS) {
    throw new Error(`Choose 1 to ${MAX_PHOTOS} photos (front first).`);
  }
  return call('analyze', { files: list, thresholds: { ...THRESHOLDS, ...thresholds }, models }, onProgress);
}

/** Raw descriptors for the local measurement and parity pages. Not exposed to agents. */
export function extractRaw(files, { onProgress, faces = true } = {}) {
  return call('raw', { files: [...files], faces }, onProgress);
}
