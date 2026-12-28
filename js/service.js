// 시연 기능 묶음 — 예전 server.py 의 API 와 같은 입력·출력을 브라우저 안에서 그대로 처리
// 화면(index.html)과 에이전트 도구(webmcp.js)가 모두 이 함수들을 부름 → 기능은 하나, 입구는 둘
import { decodeImage, encodePng, toDataUrl, crop, trimBorder, padConstant, resizeArea, reencodeJpeg } from "./imgops.js";
import { readMetadata } from "./metadata.js";
import { qualityCheck } from "./quality.js";
import { extract, remeasure, dot } from "./face.js";
import { pdqHash, pdqVariants, pdqMatch, PDQ_SAME } from "./pdq.js";
import { sscdDescriptor, sscdTiles, tilesSimilarity, SSCD_TILES } from "./sscd.js";
import { AuditLog, CaseVault, sha256hex } from "./vault.js";
import { fetchPage, fetchImage, extractImageLinks, shortLabel, normalizePageUrl, FetchError } from "./fetcher.js";
import { evaluate, evaluateCopies, faceVerdict, identify, isTurned, needsRecheck, COPY_VARIANTS } from "./experiment.js";
import * as models from "./models.js";

// 테스트 데이터셋 67장 실험(2026-12-18)으로 정한 값: 두 모델 모두 타인 최고 점수(0.306 / 0.457)보다 낮지만
// 둘 다 넘어야 '후보'라서 타인 484건 중 후보 0건 · 사람 확인 4건, 본인 28건 중 후보 24 · 사람 확인 4 · 놓침 0 (옆얼굴 다시 재기 포함)
// SSCD 0.75: 공식 저장소 값(DISC2021 정밀도 90%). 같은 67장 실험 4(2026-12-21)에서 다른 사람 22,572쌍 중 0.75 이상 0쌍(최고 0.733),
// 가로·세로를 70% 만 남기고 잘라 낸 사본 51/67 · 흰 테두리를 붙인 사본 13/67 을 찾음 (PDQ 는 둘 다 0)
// 2026-12-23: 퍼진 사진의 원본은 조각 15개의 지문을 만들고 테두리를 뗀 사진도 함께 비교 (임계값은 그대로). 67장에서 아무 데나 자른 사본을 찾은 비율:
// 가로·세로 70% 남김 46 → 100% · 60% 1 → 99% · 50% 0 → 77%, 테두리를 붙인 사본 100%. 다른 사람 73,872쌍 중 0.75 이상 0쌍(최고 0.739)
// 2026-12-24: 기준을 정할 때 쓰지 않은 31명(187장)으로 재니 타인 5,610건 중 47건이 후보로 잘못 올라감.
// 그래서 두 모델이 기준을 넘어도 SFace 가 sface_sure(0.53) 이상일 때만 '후보'로 하고, 그 사이는 '사람 확인'으로 보냄.
// 2026-12-28 에 한 번 뺐다가, 피해자 데스크(PR 202)와 판정이 같도록 다시 넣음
export const TH = { auraface: 0.31, sface: 0.40, sface_sure: 0.53, sscd: 0.75,
  // 옆으로 돌린 얼굴 표시 (실험 5, 2026-12-22): 두 눈·두 입꼬리가 옆으로 벌어진 정도(평균)가 눈~입 거리의 0.5배 이하.
  // 등록하는 ±45° 는 빼고 ±90° 만 고르려는 기준: 67장에서 정면 쪽 35장은 0장, ±45° 16장은 4장, ±90° 16장은 15장 표시.
  // '다시 보기'는 옆으로 돌린 얼굴의 불일치 중 SFace 0.25 이상에만 붙임: 다른 사람 불일치 480건 중 130 → 24건.
  // 등록 사진을 줄여 놓침을 늘린 5가지 경우(놓침 9건, 서로 다른 사진 3장)에서도 모두 붙음 (놓친 사진의 최저 SFace 0.32)
  // 이 얼굴들만 여러 번 다시 재고(face.js remeasure), SFace 가 임계값을 넘으면 '사람 확인'으로 올림 ('후보'로는 올리지 않음).
  // 2026-12-23 같은 67장: 본인 28건 중 놓침 1 → 0, 타인 484건은 그대로(후보 0 · 사람 확인 4)
  turned: { gap: 0.5, floor_sface: 0.25 } };
export const TH_PROVISIONAL = false;
export const CASE_TTL_SEC = 3600, MAX_BYTES = 10 * 1024 * 1024;

const log = new AuditLog();
const vault = new CaseVault(CASE_TTL_SEC, cid => log.append(cid, "자동 파기", { "사유": "보관 시간 초과" }));
const jobs = new Map(), exps = new Map();
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, "0")).join("");
setInterval(() => vault.purgeExpired(), 5000);

export const verdictOf = (sa, sb, turned) => faceVerdict(sa, sb, TH, turned);

export async function health() {
  await log.ready;
  return { ok: models.ready(), models: models.status(), th_auraface: TH.auraface, th_sface: TH.sface, th_sface_sure: TH.sface_sure, th_sscd: TH.sscd, th_provisional: TH_PROVISIONAL,
           sign_public_key: log.publicHex, sign_algorithm: log.algName, runtime: "브라우저 (서버 없음)" };
}

// ---------------------------------------------------------------- 01 동의 → 사건
export async function createCase({ consent }) {
  if (consent !== true) throw new Error("얼굴 특징값(민감정보) 처리 동의가 필요합니다");
  const cid = await vault.create();
  await log.append(cid, "시작", { "동의": "확인함", "보관 시간": `${CASE_TTL_SEC / 60}분` });
  return { case_id: cid, ttl_sec: CASE_TTL_SEC };
}

function needModels() { if (!models.ready()) throw new Error("모델이 아직 준비되지 않았습니다. 화면 위쪽에서 모델 파일을 불러오세요"); }

// ---------------------------------------------------------------- 01 접수 → 02 추출 → 03 레코드
// 사진의 쓰임: original = 퍼진 사진의 원본(잘린 사본까지 찾도록 조각 지문 15개) · face = 얼굴을 알려 주는 사진(사진 전체의 지문 1개만)
export const ROLES = { original: "퍼진 사진의 원본", face: "얼굴을 알려 주는 사진" };

// 조각 지문은 시간이 걸려(한 장에 14번 더 계산) 접수를 끝낸 뒤 뒤에서 만듦. 접수·대조 같은 급한 일이 있으면 조각 사이에서 비켜 줌
const pendingTiles = new Map();   // 사건 → Set(진행 중인 약속)
let urgent = 0, tileQueue = Promise.resolve(), onTiles = null;
/** 조각 지문 진행 알림: ({case_id, record, done, total, state: running | done | stopped | error}) */
export function onTileProgress(cb) { onTiles = cb; }
const urgently = async fn => { urgent++; try { return await fn(); } finally { urgent--; } };
const alive = cid => { vault.purgeExpired(); return vault.cases.has(cid); };

/** img 는 이 함수가 넘겨받아 조각 지문을 다 만들면(또는 파기하면) 지움 */
function tilesLater(cid, recId, img, whole) {
  const total = SSCD_TILES.length, tell = (state, done) => { try { onTiles && onTiles({ case_id: cid, record: recId, done, total, state }); } catch (_) {} };
  const job = tileQueue = tileQueue.then(async () => {
    let tiles = null, state = "stopped";
    try {
      tiles = await sscdTiles(img, { whole, before: async k => {
        while (urgent > 0 && alive(cid)) await new Promise(r => setTimeout(r, 50));
        tell("running", k);
        return alive(cid);
      } });
      if (tiles && await vault.setSscd(cid, recId, tiles)) state = "done";
    } catch (_) { state = "error"; }
    finally { img.data.fill(0); whole.fill(0); if (tiles) tiles.fill(0); }
    if (alive(cid)) await log.append(cid, state === "done" ? "조각 지문 완성" : "조각 지문 실패",
      { "레코드": recId, "사본 지문": state === "done" ? `SSCD 조각 ${total}개` : "SSCD 1개 (사진 전체)", "원본": "파기" });
    tell(state, state === "done" ? total : 1);
    return state === "done";
  });
  const set = pendingTiles.get(cid) || new Set(); pendingTiles.set(cid, set); set.add(job);
  job.finally(() => { set.delete(job); if (!set.size) pendingTiles.delete(cid); });
  return job;
}
/** 만들고 있는 조각 지문을 모두 기다림 (대조 전에 불러 잘린 사본을 놓치지 않게 함) */
export async function tilesReady(cid) { while (pendingTiles.has(cid)) await Promise.all(pendingTiles.get(cid)); }

export function intake(cid, blob, fileName = "image", role = "original") { return urgently(() => intakeNow(cid, blob, fileName, role)); }
async function intakeNow(cid, blob, fileName, role) {
  vault.get(cid); needModels();
  if (!Object.hasOwn(ROLES, role)) throw new Error("사진의 쓰임은 original 또는 face 여야 합니다");
  let data = new Uint8Array(await blob.arrayBuffer());
  if (data.byteLength > MAX_BYTES) throw new Error(`${fileName}: 10MB 이하만 가능합니다`);
  const steps = {};
  let img = null, cleaned = null, faces = [];
  try {
    // 01-1 메타데이터 확인 → 픽셀만 PNG로 다시 인코딩해 제거
    const before = readMetadata(data);
    img = await decodeImage(new Blob([data]));
    cleaned = new Uint8Array(await (await encodePng(img)).arrayBuffer());
    const after = readMetadata(cleaned);
    steps.metadata = { before, after };
    // 02 얼굴 찾기 + 임베딩 (메타데이터를 지운 픽셀로)
    faces = await extract(img);
    // 01-2 품질 확인
    const q = qualityCheck(img, faces);
    steps.quality = q;
    const result = { file: fileName, accepted: q.passed, steps };
    if (q.passed) {
      const f = faces[0];
      const pdq = pdqHash(img);   // 02 이미지 지문 1: PDQ (그대로 복사·회전·반전한 사본)
      const sscd = await sscdDescriptor(img);   // 02 이미지 지문 2: SSCD 사진 전체의 지문 (크기·화질을 바꾼 사본, 모델이 없으면 null)
      const later = sscd !== null && role === "original";   // 나머지 조각 14개(잘린 사본용)는 접수 뒤에 만듦
      const rec = await vault.addRecord(cid, f.auraface, f.sface, pdq.hex, sscd);   // 03 암호화 레코드
      const ctHash = await sha256hex(rec.ct);
      Object.assign(result, {
        crop: await toDataUrl(f.aligned), det_score: Math.round(f.det_score * 1000) / 1000, bbox: f.bbox,
        auraface: Array.from(f.auraface, v => Math.round(v * 1e4) / 1e4), sface: Array.from(f.sface, v => Math.round(v * 1e4) / 1e4),
        pdq, sscd: sscd ? Array.from(sscd, v => Math.round(v * 1e4) / 1e4) : null,
        role, tiles_pending: later,
        record: { id: rec.id, cipher_bytes: rec.ct.byteLength, cipher_sha256: ctHash },
      });
      await log.append(cid, "사진 접수", { "레코드": rec.id, "쓰임": ROLES[role], "품질": "통과", "제거한 메타데이터": before.exif_tags.length + before.other.length,
                                          "사본 지문": sscd ? "PDQ + SSCD 1개" + (later ? " (조각은 이어서 만듦)" : "") : "PDQ",
                                          "암호문 SHA-256": ctHash.slice(0, 16) + "…", "원본": later ? "조각 지문을 만든 뒤 파기" : "파기" });
      if (later) { const keep = img; img = null; tilesLater(cid, rec.id, keep, sscd); }   // 픽셀은 조각 지문을 다 만들 때까지만 메모리에 둠
      else if (sscd) sscd.fill(0);
      steps.original_destroyed = !later;
    } else {
      await log.append(cid, "사진 거절", { "사유": q.checks.filter(c => c.status === "fail").map(c => c.item), "원본": "파기" });
    }
    return result;
  } finally {
    // 01-3 원본 파기: 받은 파일·디코드한 픽셀·재인코딩본을 지우고 참조를 끊음
    data.fill(0); if (img) img.data.fill(0); if (cleaned) cleaned.fill(0);
    faces.forEach(f => f.aligned && f.aligned.data.fill(0));
    data = img = cleaned = null;
    steps.original_destroyed ??= true;
  }
}

export async function makeRecord(cid) {
  const t = await vault.buildTemplate(cid);
  await log.append(cid, "템플릿 생성", { "사용 레코드 수": t.n, "암호문 SHA-256": (await sha256hex(t.ct)).slice(0, 16) + "…" });
  return caseInfo(cid);
}
export const caseInfo = cid => ({ ...vault.info(cid), originals_pending: pendingTiles.has(cid) ? pendingTiles.get(cid).size : 0 });
export async function caseLog(cid) { await log.ready; return { public_key: log.publicHex, algorithm: log.algName, entries: log.get(cid) }; }
export const verifyLog = cid => log.verify(cid);

export async function destroy(cid, reason = "사용자 요청") {
  for (const [jid, j] of jobs) if (j.case === cid) { j.cancel = true; j.ctrl.abort(); jobs.delete(jid); }   // 일괄 대조 결과도 함께 삭제
  const n = vault.destroy(cid);
  if (n !== null) await log.append(cid, "특징값 파기", { "사유": reason, "삭제한 암호문": n, "암호 키": "삭제" });
  return { destroyed: n !== null };
}

// ---------------------------------------------------------------- 04 대조 (사진 한 장)
const ORDER = { candidate: 0, human_review: 1, no_match: 2, no_face: 3, error: 4 };

/** 접수한 사진의 사본인가: 사진 그대로와 둘레 테두리를 뗀 사진을 모두 비교해 더 가까운 쪽을 씀.
 *  → {dist, how, cut, sim}. PDQ 로 이미 같은 사진이면 SSCD 는 건너뜀 (sim = null) */
async function matchCopy(img, pdqs, tiles) {
  const cutImg = trimBorder(img);
  try {
    let [dist, how] = pdqs.length ? pdqMatch(pdqVariants(img), pdqs) : [null, null], cut = false, sim = null;
    if (cutImg && pdqs.length) { const [d, h] = pdqMatch(pdqVariants(cutImg), pdqs); if (d < dist) { dist = d; how = h; cut = true; } }
    if (!(dist !== null && dist <= PDQ_SAME) && tiles.length && models.has("sscd")) {
      for (const im of cutImg ? [img, cutImg] : [img]) {
        const d = await sscdDescriptor(im);
        sim = Math.max(sim ?? -1, ...tiles.map(t => tilesSimilarity(t, d)));
        d.fill(0);
        if (sim >= TH.sscd) break;
      }
    }
    return { dist, how, cut, sim };
  } finally { if (cutImg) cutImg.data.fill(0); }
}

/** 이미지 → 1차 사본 지문(PDQ → SSCD) · 2차 얼굴 대조 (일괄 대조와 에이전트 도구가 같이 씀) */
export async function compareBytes(cid, bytes, opt = {}) {
  needModels();
  await tilesReady(cid);   // 조각 지문이 덜 만들어졌으면 기다림
  return urgently(() => compareNow(cid, bytes, opt));
}
async function compareNow(cid, bytes, { withCrops = true }) {
  const m = await vault.matcher(cid);
  let img = await decodeImage(new Blob([bytes]));
  try {
    const { dist, how, cut, sim } = await matchCopy(img, m.pdqs, m.sscds);
    const pdqSame = dist !== null && dist <= PDQ_SAME;
    const faces = await extract(img);
    const fl = [];
    for (const f of faces) {
      const sa = dot(m.a, f.auraface), sb = dot(m.b, f.sface), turned = isTurned(f.pose, TH.turned), v = verdictOf(sa, sb, turned);
      fl.push({ bbox: f.bbox, det_score: Math.round(f.det_score * 1000) / 1000, crop: withCrops ? await toDataUrl(f.aligned) : undefined,
                auraface: Math.round(sa * 1e4) / 1e4, sface: Math.round(sb * 1e4) / 1e4, verdict: v, turned,
                recheck: needsRecheck(v, f.pose, sb, TH.turned), remeasured: false });
      const o = fl[fl.length - 1];
      if (o.recheck && !pdqSame && !(sim !== null && sim >= TH.sscd)) {   // 옆얼굴이라 놓쳤을 수 있는 얼굴만 꼼꼼히 다시 재기
        const r = await remeasure(img, f), ra = dot(m.a, r.auraface), rb = dot(m.b, r.sface);
        if (verdictOf(ra, rb, true) !== "no_match") Object.assign(o, { verdict: "human_review", recheck: false, remeasured: true, auraface: Math.round(ra * 1e4) / 1e4, sface: Math.round(rb * 1e4) / 1e4 });
        r.auraface.fill(0); r.sface.fill(0);
      }
      f.aligned.data.fill(0);
    }
    fl.sort((a, b) => (ORDER[a.verdict] - ORDER[b.verdict]) || ((b.auraface + b.sface) - (a.auraface + a.sface)));
    const item = { pdq_distance: dist, sscd_similarity: sim === null ? null : Math.round(sim * 1e4) / 1e4, face_count: fl.length, faces: fl.slice(0, 5) };
    // basis = 판정 근거 종류 (K04 가 지문 단서와 얼굴 단서를 나눌 때 씀): pdq · sscd = 접수 사진의 사본, face = 얼굴 교차 대조, none = 근거 없음
    if (pdqSame) Object.assign(item, { verdict: "candidate", basis: "pdq", reason: `1차 지문: 접수한 사진과 같은 사진 (거리 ${dist}` + (cut ? ", 테두리를 떼고 비교" : "") + (how === "원본" ? "" : `, ${how}해서 일치`) + ")" });
    else if (sim !== null && sim >= TH.sscd) Object.assign(item, { verdict: "candidate", basis: "sscd", reason: `1차 지문: 접수한 사진을 잘라 내거나 크기·화질을 바꾼 사본 (SSCD 유사도 ${sim.toFixed(3)})` });
    else if (fl.length) Object.assign(item, { verdict: fl[0].verdict, basis: "face",
      reason: "2차 얼굴 대조" + (fl[0].verdict === "no_match" && fl.some(f => f.recheck) ? " · 옆으로 돌린 얼굴이라 놓쳤을 수 있음, 다시 보기"
        : (fl[0].remeasured ? " · 옆얼굴을 여러 번 다시 재어 SFace 가 임계값을 넘음"
        : (fl[0].verdict === "human_review" && fl[0].auraface >= TH.auraface && fl[0].sface >= TH.sface ? " · 두 모델 모두 닮았다고 하지만 확실하지 않음" : ""))) });
    else Object.assign(item, { verdict: "no_face", basis: "none", reason: "얼굴을 찾지 못함" });
    return item;
  } finally { img.data.fill(0); img = null; m.a.fill(0); m.b.fill(0); m.sscds.forEach(s => s.fill(0)); }
}

// ---------------------------------------------------------------- 04 주소로 일괄 대조
async function runBatch(jid, cid, url) {
  const job = jobs.get(jid);
  try {
    const { rawUrl, text } = await fetchPage(url, job.ctrl.signal);
    const links = extractImageLinks(text, rawUrl);
    if (!links.length) throw new FetchError("페이지에서 이미지 링크를 찾지 못했습니다");
    Object.assign(job, { total: links.length, status: "waiting" });
    await tilesReady(cid);
    if (job.cancel || !vault.cases.has(cid)) { job.status = "cancelled"; return; }
    job.status = "running";
    const u = new URL(url);
    await log.append(cid, "일괄 대조 시작", { "주소": (u.hostname + decodeURIComponent(u.pathname)).slice(0, 80), "이미지 수": links.length });
    for (let i = 0; i < links.length; i++) {
      if (job.cancel) break;
      const link = links[i], item = { url: link, label: shortLabel(link) };
      try {
        let bytes = await fetchImage(link, job.ctrl.signal);
        Object.assign(item, await compareBytes(cid, bytes));
        bytes.fill(0); bytes = null;
      } catch (e) {
        if (job.cancel || !vault.cases.has(cid)) { job.status = "stopped"; return; }
        Object.assign(item, { verdict: "error", basis: "none", reason: e.message });
      }
      job.items.push(item); job.done = i + 1;
    }
    const counts = Object.fromEntries(Object.keys(ORDER).map(k => [k, job.items.filter(it => it.verdict === k).length]));
    Object.assign(job, { status: job.cancel ? "cancelled" : "done", counts });
    if (vault.cases.has(cid)) await log.append(cid, "일괄 대조 완료", { "후보": counts.candidate, "사람 확인": counts.human_review,
      "불일치": counts.no_match, "얼굴 없음": counts.no_face, "실패": counts.error, "이미지": "저장 안 함" });
  } catch (e) { Object.assign(job, { status: job.cancel ? "cancelled" : "error", error: e.message }); }
}

export async function startBatch(cid, { url }) {
  await vault.matcher(cid).then(m => { m.a.fill(0); m.b.fill(0); m.sscds.forEach(s => s.fill(0)); });   // 템플릿이 있는지 먼저 확인
  needModels();
  for (const j of jobs.values()) if (j.case === cid && ["starting", "waiting", "running"].includes(j.status)) throw new Error("이미 일괄 대조가 진행 중입니다");
  normalizePageUrl(url);
  const jid = rid();
  jobs.set(jid, { case: cid, status: "starting", total: 0, done: 0, items: [], cancel: false, ctrl: new AbortController() });
  runBatch(jid, cid, url);
  return { job_id: jid };
}
export function batchStatus(cid, jid, since = 0) {
  const j = jobs.get(jid);
  if (!j || j.case !== cid) throw new Error("일괄 대조 작업이 없거나 파기되었습니다");
  return { status: j.status, total: j.total, done: j.done, error: j.error || null, counts: j.counts || null, items: j.items.slice(since), next: j.items.length };
}
export function cancelBatch(cid, jid) {
  const j = jobs.get(jid);
  if (!j || j.case !== cid) throw new Error("일괄 대조 작업이 없습니다");
  j.cancel = true; j.ctrl.abort();
  return { cancelled: true };
}
/** 끝날 때까지 기다림 (에이전트 도구용) */
export async function waitBatch(cid, jid, signal) {
  for (;;) {
    const j = jobs.get(jid);
    if (!j) throw new Error("일괄 대조 작업이 없거나 파기되었습니다");
    if (!["starting", "waiting", "running"].includes(j.status)) return batchStatus(cid, jid, 0);
    if (signal && signal.aborted) { cancelBatch(cid, jid); throw new DOMException("취소됨", "AbortError"); }
    await new Promise(r => setTimeout(r, 300));
  }
}

// ---------------------------------------------------------------- 실험 분석
// 실험 4 의 사본 만들기 (experiment.js COPY_VARIANTS 와 같은 순서). rnd: 사진마다 정해진 난수 0~1
const cropAt = async (img, s, rnd) => reencodeJpeg(crop(img, rnd() * (1 - s) * img.w, rnd() * (1 - s) * img.h, s * img.w, s * img.h), 0.7);
const COPY_MAKERS = {
  crop70: (img, rnd) => cropAt(img, 0.7, rnd),
  crop60: (img, rnd) => cropAt(img, 0.6, rnd),
  crop50: (img, rnd) => cropAt(img, 0.5, rnd),
  small_jpeg: img => reencodeJpeg(resizeArea(img, Math.max(1, Math.round(img.w / 2)), Math.max(1, Math.round(img.h / 2))), 0.5),
  border: img => padConstant(img, Math.round(Math.max(img.w, img.h) * 0.15), [255, 255, 255]),
};
const COPY_EVERY = 3;   // 조각 지문은 한 장에 15번 계산하므로 실험 4 는 사진 3장 중 1장으로만 함
async function copyProbe(img, seed) {
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pdq = pdqHash(img).hex, row = { tiles: await sscdTiles(img), pdq, vars: {} };
  for (const [id] of COPY_VARIANTS) {
    const v = await COPY_MAKERS[id](img, rnd), c = trimBorder(v), sscds = [await sscdDescriptor(v)];
    let dist = pdqMatch(pdqVariants(v), [pdq])[0];
    if (c) { sscds.push(await sscdDescriptor(c)); dist = Math.min(dist, pdqMatch(pdqVariants(c), [pdq])[0]); c.data.fill(0); }
    row.vars[id] = { sscds, pdq_distance: dist };
    v.data.fill(0);
  }
  return row;
}

async function runExperiment(jid, url) {
  const job = exps.get(jid);
  try {
    const { rawUrl, text } = await fetchPage(url, job.ctrl.signal);
    const links = extractImageLinks(text, rawUrl);
    if (!links.length) throw new FetchError("페이지에서 이미지 링크를 찾지 못했습니다");
    Object.assign(job, { total: links.length, status: "running" });
    let items = [], copies = models.has("sscd") ? [] : null; const skipped = [];
    for (let i = 0; i < links.length; i++) {
      if (job.cancel) throw new Error("중지됨");
      const link = links[i], label = shortLabel(link), [person, pose] = identify(link);
      try {
        let bytes = await fetchImage(link, job.ctrl.signal);
        let img = await decodeImage(new Blob([bytes])); bytes = null;
        const faces = await extract(img);
        if (copies && i % COPY_EVERY === 0) copies.push({ label, person, pose, ...(await copyProbe(img, 1000 + i * 7919)) });
        if (!faces.length) skipped.push({ label, person, pose, reason: "얼굴을 찾지 못함" });
        else {
          const f = faces.reduce((a, b) => ((b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]) > (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]) ? b : a));
          const again = isTurned(f.pose, TH.turned) ? await remeasure(img, f) : null;
          items.push({ url: link, label, person, pose, auraface: f.auraface, sface: f.sface, facePose: f.pose, again });
        }
        img.data.fill(0); img = null;
      } catch (e) { if (job.cancel) throw e; skipped.push({ label, person, pose, reason: e.message }); }
      job.done = i + 1;
    }
    const result = evaluate(items, TH.auraface, TH.sface, TH.turned, TH.sface_sure);
    result.copies = copies && copies.length > 1 ? evaluateCopies(copies, TH.sscd, PDQ_SAME) : null;
    Object.assign(result, { page: url, n_images: links.length, n_used: items.length, skipped,
                            images: items.map(it => ({ label: it.label, person: it.person, pose: it.pose })) });
    items = null;   // 임베딩·지문 버림
    if (copies) for (const r of copies) { r.tiles.fill(0); for (const v of Object.values(r.vars)) v.sscds.forEach(d => d.fill(0)); }
    copies = null;
    Object.assign(job, { status: "done", result });
  } catch (e) { Object.assign(job, { status: "error", error: e.message }); }
}
export function startExperiment({ url }) {
  needModels();
  for (const j of exps.values()) if (["starting", "running"].includes(j.status)) throw new Error("이미 실험이 진행 중입니다");
  normalizePageUrl(url);
  exps.clear();   // 지난 실험 결과는 버림
  const jid = rid();
  exps.set(jid, { status: "starting", total: 0, done: 0, ctrl: new AbortController() });
  runExperiment(jid, url);
  return { job_id: jid };
}
export function experimentStatus(jid) {
  const j = exps.get(jid);
  if (!j) throw new Error("실험이 없습니다");
  return { status: j.status, total: j.total, done: j.done, error: j.error || null, result: j.result || null };
}
export async function waitExperiment(jid, signal) {
  for (;;) {
    const j = exps.get(jid);
    if (!j) throw new Error("실험이 없습니다");
    if (!["starting", "running"].includes(j.status)) return experimentStatus(jid);
    if (signal && signal.aborted) { j.cancel = true; j.ctrl.abort(); throw new DOMException("취소됨", "AbortError"); }
    await new Promise(r => setTimeout(r, 500));
  }
}

// ---------------------------------------------------------------- 04 미리보기: 비교 사진 → 얼굴별 임베딩 (저장 안 함)
export async function embedFiles(files) {
  needModels();
  if (files.length > 30) throw new Error("한 번에 30장까지 가능합니다");
  const items = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) throw new Error(`${f.name}: 10MB 이하만 가능합니다`);
    let faces = [];
    try { let img = await decodeImage(f); faces = await extract(img); img.data.fill(0); img = null; } catch (_) { faces = []; }
    if (!faces.length) items.push({ file: f.name, face: null });
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i];
      items.push({ file: f.name, face: i, bbox: face.bbox, det_score: Math.round(face.det_score * 1000) / 1000, crop: await toDataUrl(face.aligned), turned: isTurned(face.pose, TH.turned),
                   auraface: Array.from(face.auraface, v => Math.round(v * 1e4) / 1e4), sface: Array.from(face.sface, v => Math.round(v * 1e4) / 1e4) });
    }
  }
  return { items };
}

export const _internal = { vault, log, jobs, exps };
