// 모델 파일 불러오기 — 서버 없이 세 가지 경로 중 하나로 받음
//   1) 이 브라우저에 저장해 둔 사본 (OPFS, 다음 방문 때 다시 고를 필요 없음)
//   2) 사이트와 같은 곳에 올려 둔 models/ 폴더 (HTTPS 정적 호스팅)
//   3) 사용자가 고른 내 컴퓨터의 파일
// 네 모델 모두 상업적으로 쓸 수 있는 라이선스(MIT · Apache-2.0)지만, 파일이 커서 저장소에는 넣지 않음 (licenses/MODELS.md)
// SSCD 는 선택: 없으면 PDQ 지문과 얼굴 대조만으로 판정함

export const MODEL_DEFS = {
  det:      { label: "YuNet (얼굴 찾기)",       match: /yunet/i,          files: ["face_detection_yunet_2023mar.onnx", "yunet.onnx"] },
  auraface: { label: "AuraFace (주 임베딩)",    match: /auraface|glintr/i, files: ["auraface_glintr100.onnx", "glintr100.onnx", "auraface.onnx"] },
  sface:    { label: "SFace (교차 확인)",       match: /sface/i,          files: ["face_recognition_sface_2021dec.onnx", "sface.onnx"] },
  sscd:     { label: "SSCD (사본 지문 · 선택)", match: /sscd/i,           files: ["sscd_disc_mixup_fp32.onnx", "sscd_disc_mixup.onnx", "sscd.onnx"], optional: true },
};
const MODEL_DIRS = ["../models/", "../../models/"];   // js/ 폴더 기준: 사이트의 models/ → 한 단계 위 models/
const OPFS_DIR = "face-models";

let worker = null, seq = 0;
const pending = new Map();
const state = {};
for (const k of Object.keys(MODEL_DEFS)) state[k] = { loaded: false, from: null, bytes: 0, file: null, error: null };
const listeners = new Set();

export function onStatus(fn) { listeners.add(fn); fn(status()); return () => listeners.delete(fn); }
function emit() { const s = status(); listeners.forEach(fn => fn(s)); }
export function status() {
  return Object.fromEntries(Object.entries(state).map(([k, v]) => [k, { ...v, label: MODEL_DEFS[k].label, optional: !!MODEL_DEFS[k].optional }]));
}
/** 꼭 필요한 모델(얼굴 찾기·임베딩 2종)이 모두 준비됐는가. 선택 모델(SSCD)은 따지지 않음 */
export const ready = () => Object.entries(state).every(([k, s]) => s.loaded || MODEL_DEFS[k].optional);
export const has = name => !!(state[name] && state[name].loaded);

function getWorker() {
  if (worker) return worker;
  const url = globalThis.__FACE_WORKER_URL || new URL("./infer-worker.js", import.meta.url);
  worker = new Worker(url, { type: "module" });
  worker.onmessage = ({ data }) => {
    const p = pending.get(data.id); if (!p) return;
    pending.delete(data.id);
    data.ok ? p.resolve(data) : p.reject(new Error(data.error));
  };
  worker.onerror = e => { for (const p of pending.values()) p.reject(new Error("모델 실행기 오류: " + (e.message || e))); pending.clear(); };
  return worker;
}
function call(msg, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, ...msg }, transfer);
  });
}

/** 모델 실행: feeds = {입력이름: {data: Float32Array, dims}} → {outputs, order} */
export async function run(name, feeds) {
  if (!state[name].loaded) throw new Error(`${MODEL_DEFS[name].label} 모델이 아직 없습니다. 위에서 모델 파일을 불러오세요`);
  const transfer = Object.values(feeds).map(f => f.data.buffer);
  return call({ type: "run", name, feeds }, transfer);
}
export async function inputNames(name) { return state[name].inputs; }

async function loadBytes(name, bytes, from, file) {
  state[name] = { ...state[name], loaded: false, error: null };
  emit();
  const size = bytes.byteLength;
  const r = await call({ type: "load", name, bytes }, [bytes]);
  state[name] = { loaded: true, from, bytes: size, file, error: null, inputs: r.inputs, outputs: r.outputs };
  emit();
}

// ---------------------------------------------------------------- 저장해 둔 사본 (OPFS)
async function opfsDir(create = false) {
  if (!navigator.storage || !navigator.storage.getDirectory) return null;
  const root = await navigator.storage.getDirectory();
  try { return await root.getDirectoryHandle(OPFS_DIR, { create }); } catch (_) { return null; }
}
async function opfsRead(name) {
  const dir = await opfsDir(); if (!dir) return null;
  try { const f = await (await dir.getFileHandle(name + ".onnx")).getFile(); return { bytes: await f.arrayBuffer(), file: f }; } catch (_) { return null; }
}
async function opfsWrite(name, blob) {
  const dir = await opfsDir(true); if (!dir) return false;
  const h = await dir.getFileHandle(name + ".onnx", { create: true });
  const w = await h.createWritable(); await w.write(blob); await w.close();
  return true;
}
export async function clearSaved() {
  if (!navigator.storage || !navigator.storage.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  try { await root.removeEntry(OPFS_DIR, { recursive: true }); } catch (_) {}
}

/** 시작할 때: 저장해 둔 사본 → 같은 사이트의 models/ 순서로 찾아봄 */
export async function autoLoad() {
  for (const name of Object.keys(MODEL_DEFS)) state[name].loading = !state[name].loaded;   // 화면에 '불러오는 중' 표시
  emit();
  for (const name of Object.keys(MODEL_DEFS)) {
    if (state[name].loaded) continue;
    try {
      const saved = await opfsRead(name);
      if (saved) { await loadBytes(name, saved.bytes, "이 브라우저에 저장된 사본", saved.file.name); continue; }
      for (const dir of MODEL_DIRS) {
        let done = false;
        for (const f of MODEL_DEFS[name].files) {
          const url = new URL(dir + f, import.meta.url);
          const head = await fetch(url, { method: "HEAD" }).catch(() => null);
          if (!head || !head.ok) continue;
          const bytes = await (await fetch(url)).arrayBuffer();
          await loadBytes(name, bytes, "사이트의 models 폴더", f); done = true; break;
        }
        if (done) break;
      }
    } catch (e) { state[name].error = e.message; }
    state[name].loading = false; emit();
  }
  return ready();
}

/** 사용자가 고른 파일들 → 이름으로 어느 모델인지 알아내 불러옴 */
export async function loadFromFiles(files, { save = true } = {}) {
  const used = [];
  for (const f of files) {
    const name = Object.keys(MODEL_DEFS).find(k => MODEL_DEFS[k].match.test(f.name));
    if (!name) { used.push({ file: f.name, error: "어느 모델인지 알 수 없는 이름입니다 (yunet / auraface·glintr / sface / sscd 가 이름에 있어야 함)" }); continue; }
    if (!/\.onnx$/i.test(f.name)) { used.push({ file: f.name, error: ".onnx 파일만 됩니다" }); continue; }
    try {
      await loadBytes(name, await f.arrayBuffer(), "내 컴퓨터에서 고른 파일", f.name);
      if (save) await opfsWrite(name, f).catch(() => {});
      used.push({ file: f.name, model: name });
    } catch (e) { state[name].error = e.message; emit(); used.push({ file: f.name, error: e.message }); }
  }
  return used;
}

export function _testSetLoaded(names) {   // 테스트 전용
  for (const n of names) state[n] = { loaded: true, from: "test", bytes: 0, file: n, error: null };
  emit();
}
export { loadBytes as _loadBytes };
