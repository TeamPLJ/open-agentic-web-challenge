import type { Progress } from "./device.ts";
import { models, packetDigests, partSize, wirePart, wireSize, type ModelName } from "./model-versions.ts";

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
export async function readModelPart(response: Response, expected: number, received?: (bytes: number) => void) {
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
      if (value.byteLength) received?.(value.byteLength);
    }
    if (offset !== expected) throw Error("Incomplete model part");
    return bytes.buffer;
  } finally { reader.releaseLock(); }
}

// The response is a gzip member of four consecutive byte lanes. Its
// decoded length is fixed by the approved model, never by HTTP headers.
// A short last block is not necessarily a multiple of four bytes.
export async function unpackTransfer(response: Response, target: Uint8Array, signal: AbortSignal, received: (n:number)=>void) {
  const header = response.headers.get("content-length");
  const declared = header === null ? undefined : Number(header);
  const limit = Math.min(wireSize, target.length + 64 * 1024);
  if (!response.body || !target.length || target.length>wireSize ||
      (declared!==undefined && (!Number.isSafeInteger(declared) || declared<=0 || declared>limit || String(declared)!==header))) {
    await response.body?.cancel();
    throw Error("Unexpected transfer length");
  }
  let read=0;
  const meter = new TransformStream<Uint8Array<ArrayBuffer>,Uint8Array<ArrayBuffer>>({
    transform(chunk, writer) {
      signal.throwIfAborted();
      read+=chunk.byteLength;
      if (read>(declared ?? limit)) throw Error("Oversized transfer");
      if (chunk.byteLength) received(chunk.byteLength);
      writer.enqueue(chunk);
    },
    flush() {
      if (!read || (declared!==undefined && read!==declared)) throw Error("Incomplete transfer");
    }
  });
  const decoded=response.body.pipeThrough(meter,{signal}).pipeThrough(new DecompressionStream("gzip"));
  const bytes=new Uint8Array(await readModelPart(new Response(decoded),target.length));
  signal.throwIfAborted();
  let src=0;
  for(let lane=0;lane<4;lane++) {
    for(let i=lane;i<target.length;i+=4) target[i]=bytes[src++];
  }
}

const directoryName = "public-models";
async function modelDirectory() {
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(directoryName, { create: true });
  } catch { return undefined; }
}

// Inspect metadata only. A user can remove the listed parts of this build,
// never an arbitrary path, another site's data or a whole directory.
export async function savedModels() {
  const root = await navigator.storage.getDirectory();
  const missing = (e: unknown) => e instanceof DOMException && e.name === "NotFoundError";
  let dir: FileSystemDirectoryHandle;
  try { dir = await root.getDirectoryHandle(directoryName); }
  catch (e) {
    if (missing(e)) return { count: 0, bytes: 0 };
    throw e;
  }
  const files: FileSystemFileHandle[] = [];
  let bytes = 0;
  for (const {id,parts,size} of Object.values(models)) {
    for (const i of parts.keys()) {
      const key=id+"-"+i;
      const count=Math.ceil(Math.min(partSize,size-i*partSize)/wireSize);
      // Older releases saved whole parts. Include both formats, even if
      // a damaged old file and a partial replacement coexist.
      const keys=[key];
      if (count>1) for (let p=0;p<count;p++) keys.push(key+"-"+p);
      for (const name of keys) {
        try {
          const handle = await dir.getFileHandle(name);
          bytes += (await handle.getFile()).size;
          files.push(handle);
        } catch (e) { if (!missing(e)) throw e; }
      }
    }
  }
  return { count: files.length, bytes, async remove() {
    for (const file of files) {
      try {
        if (await file.isSameEntry(await dir.getFileHandle(file.name))) await dir.removeEntry(file.name);
      } catch (e) { if (!missing(e)) throw e; }
    }
  }};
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
  let received=0, pending=0;
  const total=wanted.reduce((sum,name)=>sum+models[name].size,0);
  // One aggregate across parallel readers and model files. Receiving a
  // chunk never advances the verified count or makes its contents usable.
  function report() {
    if (downloading && verified<total) permit.progress?.("DOWNLOAD",verified,total,{received, pending:pending>0});
    else permit.progress?.("MODELS",verified,total);
  }
  const dir = await modelDirectory();
  // Keep the detector as the small fail-fast probe. Then share the six
  // download slots across both encoders, including their short last parts.
  // No model is installed until it passes the same checks as the raw build.
  const groups: ModelName[][] = wanted[0]==="det" ? [["det"],wanted.slice(1)] : [wanted];
  for (const group of groups) {
    check();
    const abort = new AbortController();
    const batch = AbortSignal.any([signal,abort.signal]);
    const validate = () => { batch.throwIfAborted(); check(); };
    const buffers = new Map<ModelName,Uint8Array<ArrayBuffer>>();
    const tasks: (()=>Promise<void>)[] = [];
    try {
      for (const name of group) {
        const { size, id, parts } = models[name];
        const all = new Uint8Array(size);
        buffers.set(name, all);
        for (const [i,digest] of parts.entries()) {
          const key = id + "-" + i;
          const start = i * partSize;
          const length = Math.min(size - start, partSize);
          const packets = Math.ceil(length / wireSize);
          let remaining = packets;
          // All packets join one read of the existing verified cache entry.
          // Only keep the boolean in the task queue, not a second model copy.
          let hit:Promise<boolean>|undefined;
          const reuse = async () => {
            const bytes = dir && await cached(dir,key,length,digest);
            if (!bytes) return false;
            validate();
            all.set(new Uint8Array(bytes), start);
            verified+=length;
            report();
            return true;
          };
          for (let packet=0;packet*wireSize<length;packet++) tasks.push(async()=>{
            validate();
            if (await (hit ??= reuse())) return;
            validate();
            const offset=start+packet*wireSize;
            const target=all.subarray(offset,Math.min(offset+wireSize,start+length));
            const expected=packets===1 ? digest : packetDigests[name]?.[offset/wireSize];
            if (!expected) throw Error("Missing packet digest");
            const entry=packets===1 ? key : key+"-"+packet;
            const saved=dir && packets>1 && await cached(dir,entry,target.length,expected);
            validate();
            if (saved) target.set(new Uint8Array(saved));
            else {
              const url = new URL("/" + wirePart(name,i,packet), location.origin);
              downloading=true;
              pending++;
              report();
              validate();
              const response = await fetch(url,{signal:batch,credentials:"omit",redirect:"error",
                cache:"no-store",referrerPolicy:"no-referrer"});
              if (response.url !== url.href || response.redirected || response.status !== 200) {
                await response.body?.cancel();
                throw Error("Missing model part");
              }
              await unpackTransfer(response,target,batch,count=>{ received+=count; report(); });
              pending--;
              validate();
              const bytes=target.slice().buffer;
              if (await hash(bytes)!==expected) throw Error("Damaged model part");
              validate();
              if (dir) await remember(dir,entry,bytes);
            }
            validate();
            verified+=target.length;
            report();
            if (!--remaining && packets>1 && await hash(all.slice(start,start+length).buffer)!==digest)
              throw Error("Damaged model part");
          });
        }
      }
      let next=0;
      async function worker() {
        try {
          while (next < tasks.length) await tasks[next++]();
        } catch (error) {
          abort.abort(error);
        }
      }
      // Drain all readers before releasing the model buffer, even on failure.
      // At most 30 MiB of decoded packets in flight. Each verified packet
      // survives interruption independently of slower neighbours.
      await Promise.all(Array.from({length:Math.min(6,tasks.length)},worker));
      validate();
      for (const [name,all] of buffers) {
        if (await hash(all.buffer) !== models[name].id) throw Error("Wrong model");
        validate();
        await load(name, all.buffer);
        validate();
      }
    } finally {
      // The inference worker may have taken ownership via transfer.
      for(const all of buffers.values()) if (all.byteLength) all.fill(0);
    }
  }
}
