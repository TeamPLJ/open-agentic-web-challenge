// 모델 실행 전용 워커 — onnxruntime-web(WASM)을 화면과 다른 스레드에서 돌려 화면이 멈추지 않게 함
// 모델 파일은 메인 화면에서 넘겨받고, 사진·임베딩은 이 탭 밖으로 나가지 않음
const CANDIDATES = [
  "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/",
  "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/",
];
let ort = null;
const sessions = {};

async function loadOrt() {
  if (ort) return ort;
  let lastErr;
  for (const base of CANDIDATES) {
    for (const file of ["ort.min.mjs", "ort.wasm.min.mjs", "ort.all.min.mjs"]) {
      try {
        const mod = await import(base + file);
        const o = mod.default && mod.default.InferenceSession ? mod.default : mod;
        o.env.wasm.wasmPaths = base;
        o.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
        ort = o;
        return ort;
      } catch (e) { lastErr = e; }
    }
  }
  throw new Error("onnxruntime-web 을 불러오지 못했습니다: " + (lastErr && lastErr.message));
}

self.onmessage = async ({ data: msg }) => {
  const reply = (ok, payload, transfer = []) => self.postMessage({ id: msg.id, ok, ...payload }, transfer);
  try {
    if (msg.type === "load") {
      const o = await loadOrt();
      const s = await o.InferenceSession.create(new Uint8Array(msg.bytes), { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
      sessions[msg.name] = s;
      reply(true, { inputs: s.inputNames, outputs: s.outputNames });
    } else if (msg.type === "run") {
      const s = sessions[msg.name];
      if (!s) throw new Error(`${msg.name} 모델이 아직 없습니다`);
      const feeds = {};
      for (const [k, v] of Object.entries(msg.feeds)) feeds[k] = new ort.Tensor("float32", v.data, v.dims);
      const res = await s.run(feeds);
      const out = {}, transfer = [];
      for (const k of s.outputNames) {
        const t = res[k];
        const arr = new Float32Array(t.data);
        out[k] = { data: arr, dims: t.dims };
        transfer.push(arr.buffer);
        t.dispose && t.dispose();
      }
      reply(true, { outputs: out, order: s.outputNames }, transfer);
    } else if (msg.type === "unload") {
      for (const k of Object.keys(sessions)) { try { await sessions[k].release(); } catch (_) {} delete sessions[k]; }
      reply(true, {});
    } else if (msg.type === "ping") {
      await loadOrt();
      reply(true, { version: ort.env.versions ? ort.env.versions.web : "?" });
    }
  } catch (e) {
    reply(false, { error: String(e && e.message || e) });
  }
};
