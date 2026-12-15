// Downloads a model once, keeps it in the browser cache, and reports progress.
import { CACHE_NAME } from './config.js';

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

async function openCache() {
  try { return await caches.open(CACHE_NAME); } catch { return null; }
}

async function download(spec, onProgress) {
  const res = await fetch(spec.url);
  if (!res.ok) throw new Error(`download failed (HTTP ${res.status})`);
  const total = +res.headers.get('content-length') || spec.bytes;
  const reader = res.body.getReader();
  let bytes = new Uint8Array(total), loaded = 0, reported = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (loaded + value.length > bytes.length) {
      const bigger = new Uint8Array(Math.max(bytes.length * 2, loaded + value.length));
      bigger.set(bytes.subarray(0, loaded));
      bytes = bigger;
    }
    bytes.set(value, loaded);
    loaded += value.length;
    if (loaded - reported > total / 100 || loaded === total) { reported = loaded; onProgress(loaded, total); }
  }
  return bytes.subarray(0, loaded);
}

export async function fetchModel(spec, onProgress) {
  const cache = await openCache();
  const cached = await cache?.match(spec.url);
  if (cached) return new Uint8Array(await cached.arrayBuffer());
  const bytes = await download(spec, onProgress);
  if (spec.sha256 && crypto.subtle) {
    const actual = hex(await crypto.subtle.digest('SHA-256', bytes));
    if (actual !== spec.sha256) throw new Error('downloaded file does not match the expected SHA-256');
  }
  try {
    await cache?.put(spec.url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
  } catch {
    // Not enough storage: keep going without caching.
  }
  return bytes;
}
