import type { Progress } from "./device.ts";
import { models, partSize, publicPart, type ModelName } from "./model-versions.ts";

type Permit = {
  purpose: "FACE_PAST" | "COPY" | "PROTECT" | "HASH"; ready: boolean; modelVersion: string; installed: string;
  current: () => boolean; signal: AbortSignal; needSSCD?: boolean; progress?: Progress;
};
type Load = (name: ModelName, bytes: ArrayBuffer) => Promise<void>;

async function hash(data: ArrayBuffer) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
}

// HTTP/2 and HTTP/3 responses can omit Content-Length. Never allocate according
// to the server's header, and stop on the first byte beyond the manifest size.
export async function readModelPart(response: Response, expected: number) {
  const declared = response.headers.get("content-length");
  if (!response.body || !Number.isSafeInteger(expected) || expected <= 0 || expected > partSize ||
      (declared !== null && declared !== String(expected))) {
    await response.body?.cancel();
    throw Error("Unexpected model part length");
  }
  const reader = response.body.getReader();
  const bytes = new Uint8Array(expected);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > expected - offset) {
        await reader.cancel();
        throw Error("Oversized model part");
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== expected) throw Error("Incomplete model part");
    return bytes.buffer;
  } finally { reader.releaseLock(); }
}

async function modelDirectory() {
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle("public-models", { create: true });
  } catch { return undefined; }
}

async function cached(dir: FileSystemDirectoryHandle, key: string, size: number, expected: string) {
  try {
    const file = await (await dir.getFileHandle(key)).getFile();
    if (file.size !== size) return;
    const bytes = await file.arrayBuffer();
    if (await hash(bytes) === expected) return bytes;
  } catch { /* storage is optional */ }
}

async function remember(dir: FileSystemDirectoryHandle, key: string, bytes: ArrayBuffer) {
  try {
    const handle = await dir.getFileHandle(key, { create: true });
    const writer = await handle.createWritable();
    try { await writer.write(bytes); await writer.close(); }
    catch { await writer.abort(); }
  } catch { /* memory-only execution */ }
}

/** The manifest is part of the trusted build. Callers have no URL, bytes,
 * OPFS name or expected digest parameter. A worker receives only complete models. */
export async function preparePublicModels(permit: Permit, load: Load) {
  const { purpose, needSSCD, signal, modelVersion } = permit;
  const wanted: ModelName[] = (purpose === "FACE_PAST" || purpose === "PROTECT") ? ["det", "auraface", "sface"] :
    (purpose === "COPY" || purpose === "HASH") && needSSCD === true ? ["sscd"] : [];
  const check = () => {
    signal.throwIfAborted();
    if ((purpose !== "COPY" && purpose !== "FACE_PAST" && purpose !== "HASH" && purpose !== "PROTECT") || !modelVersion || permit.purpose !== purpose ||
        permit.modelVersion !== modelVersion || permit.installed !== modelVersion || permit.ready !== true ||
        permit.needSSCD !== needSSCD || !permit.current()) throw Error("Model not authorized");
  };
  check();
  if (!wanted.length) return; // PDQ is code. It never requires a face model.
  let verified=0;
  let downloading=false;
  const total=wanted.reduce((sum,name)=>sum+models[name].size,0);
  const dir = await modelDirectory();
  for (const name of wanted) {
    check();
    const { size, id, parts } = models[name];
    const all = new Uint8Array(size);
    try {
      const abort = new AbortController();
      const batch = AbortSignal.any([signal,abort.signal]);
      let next = 0;
      async function worker() {
        try {
          while (next < parts.length) {
            batch.throwIfAborted();
            check();
            const i = next++;
            const digest = parts[i];
            const key = id + "-" + i;
            const length = Math.min(size - i * partSize, partSize);
            let bytes = dir && await cached(dir,key,length,digest);
            if (!bytes) {
              const url = new URL("/" + publicPart(name,i), location.origin);
              batch.throwIfAborted();
              check();
              downloading=true;
              permit.progress?.("DOWNLOAD",verified,total);
              batch.throwIfAborted();
              check();
              const response = await fetch(url,{signal:batch,credentials:"omit",redirect:"error",
                cache:"no-store",referrerPolicy:"no-referrer"});
              if (response.url !== url.href || response.redirected || response.status !== 200) {
                await response.body?.cancel();
                throw Error("Missing model part");
              }
              bytes = await readModelPart(response,length);
              if (bytes.byteLength!==length || await hash(bytes)!==digest) throw Error("Damaged model part");
              batch.throwIfAborted();
              check();
              if (dir) await remember(dir,key,bytes);
            }
            batch.throwIfAborted();
            check();
            all.set(new Uint8Array(bytes), i * partSize);
            verified+=length;
            permit.progress?.(downloading && verified<total ? "DOWNLOAD" : "MODELS",verified,total);
          }
        } catch (error) {
          abort.abort(error);
        }
      }
      // Drain all readers before releasing the model buffer, even on failure.
      await Promise.all(Array.from({length:Math.min(3,parts.length)},worker));
      batch.throwIfAborted();
      if (await hash(all.buffer) !== id) throw Error("Wrong model");
      check();
      await load(name, all.buffer);
      check();
    } finally {
      // The inference worker may have taken ownership via transfer.
      if (all.byteLength) all.fill(0);
    }
  }
}
