// The single entry point used by the page, the site action and the tests.
import { THRESHOLDS } from './config.js';

export const PHOTO_COUNT = 3;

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
 * Compares three photos in this browser. Resolves to a JSON-serializable report without
 * face descriptors or hashes. `thresholds` and `models` override the settings (used by tests).
 */
export async function analyze(files, { thresholds, models, onProgress } = {}) {
  const list = [...files];
  if (list.length !== PHOTO_COUNT) throw new Error(`Choose exactly ${PHOTO_COUNT} photos.`);
  return call('analyze', { files: list, thresholds: { ...THRESHOLDS, ...thresholds }, models }, onProgress);
}

/** Raw descriptors for the local measurement and parity pages. Not exposed to agents. */
export function extractRaw(files, { onProgress, faces = true } = {}) {
  return call('raw', { files: [...files], faces }, onProgress);
}
