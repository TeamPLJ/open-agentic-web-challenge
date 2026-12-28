// 모델 실행 전용 워커 — onnxruntime-web(WASM)을 화면과 다른 스레드에서 돌려 화면이 멈추지 않게 함
// 엔진은 데스크와 같은 출처의 /ort 에서만 불러옴 (scripts/build-chat.ts 가 복사). 사진·임베딩은 이 탭 밖으로 나가지 않음
/** @type {any} */
let ort = null;
/** @type {Map<string, any>} */
const sessions = new Map();

async function engine() {
  if (ort) return ort;
  const base = new URL("../../ort/", import.meta.url).href;
  const o = await import(base + "ort.wasm.min.mjs");
  o.env.wasm.wasmPaths = base;
  o.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  return ort = o;
}

self.onmessage = async ({ data: msg }) => {
  /** @param {Record<string, unknown>} value @param {Transferable[]} transfer */
  const reply = (value, transfer = []) => self.postMessage({ id: msg.id, ...value }, { transfer });
  try {
    const o = await engine();
    if (msg.type === "load") {
      const old = sessions.get(msg.name);
      sessions.delete(msg.name);
      await old?.release();
      const s = await o.InferenceSession.create(new Uint8Array(msg.bytes), { executionProviders: ["wasm"],
        graphOptimizationLevel: "all", logSeverityLevel: 3 });   // 모델 형식에 대한 경고는 빼고 오류만 남김
      sessions.set(msg.name, s);
      return reply({ ok: true, inputs: s.inputNames });
    }
    const s = sessions.get(msg.name);
    const feeds = Object.fromEntries(Object.entries(msg.feeds).map(([k, v]) => [k, new o.Tensor("float32", v.data, v.dims)]));
    let res;
    try { res = await s.run(feeds); }
    finally { for (const v of Object.values(msg.feeds)) v.data.fill(0); }
    /** @type {Record<string, { data: Float32Array, dims: number[] }>} */
    const outputs = {};
    /** @type {Transferable[]} */
    const transfer = [];
    for (const k of s.outputNames) {
      const data = new Float32Array(res[k].data);
      outputs[k] = { data, dims: res[k].dims };
      transfer.push(data.buffer);
      res[k].dispose?.();
    }
    reply({ ok: true, outputs, order: s.outputNames }, transfer);
  } catch { reply({ ok: false }); }
};
