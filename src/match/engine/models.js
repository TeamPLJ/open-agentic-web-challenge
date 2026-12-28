// 모델 실행 창구 — 데스크가 검증한 모델 바이트만 받아 워커에 넘김. 이 파일은 모델을 내려받거나 저장하지 않음
/** @typedef {"det" | "auraface" | "sface" | "sscd"} ModelName */

/** @type {Worker | null} */
let worker = null;
let seq = 0;
/** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
const pending = new Map();
/** @type {Map<ModelName, { inputs: string[] }>} */
const loaded = new Map();

/** 워커가 멈추면 기다리던 일을 모두 실패로 끝내고 버림. 다음에 모델을 불러올 때 새로 만듦 */
function drop() {
  worker?.terminate();
  worker = null;
  loaded.clear();
  for (const p of pending.values()) p.reject(new Error("Model worker stopped"));
  pending.clear();
}

/** @param {Record<string, unknown>} msg @param {Transferable[]} transfer @returns {Promise<any>} */
function call(msg, transfer = []) {
  if (!worker) {
    worker = new Worker(new URL("./infer-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      data.ok ? p.resolve(data) : p.reject(new Error("Model failed"));
    };
    const active = worker;
    worker.onerror = () => { if (worker === active) drop(); };
    worker.onmessageerror = worker.onerror;
  }
  const target = worker;
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    try { target.postMessage({ id, ...msg }, transfer); }
    catch (error) { pending.delete(id); reject(error); }
  });
}

// The two permissions can overlap. Release WASM memory and pending work
// when the last reference is withdrawn, expires or the case closes.
const owners = new Set();

/** @param {ModelName} name @param {ArrayBuffer} bytes @param {AbortSignal} signal */
export async function loadModel(name, bytes, signal) {
  signal.throwIfAborted();
  if (!owners.has(signal)) {
    owners.add(signal);
    signal.addEventListener("abort", () => {
      owners.delete(signal);
      if (!owners.size) drop();
    }, { once: true });
  }
  loaded.delete(name);
  const r = await call({ type: "load", name, bytes }, [bytes]);
  signal.throwIfAborted();
  loaded.set(name, { inputs: r.inputs });
}
/** @param {ModelName} name */
export const has = name => loaded.has(name);
/** @param {ModelName} name */
export async function inputNames(name) {
  const model = loaded.get(name);
  if (!model) throw new Error("Model not loaded");
  return model.inputs;
}
/** 모델 실행: feeds = {입력이름: {data: Float32Array, dims}} → {outputs, order}
 *  @param {ModelName} name @param {Record<string, { data: Float32Array<ArrayBuffer>, dims: number[] }>} feeds */
export async function run(name, feeds) {
  if (!loaded.has(name)) throw new Error("Model not loaded");
  return call({ type: "run", name, feeds }, Object.values(feeds).map(f => f.data.buffer));
}
