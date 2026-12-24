// 에이전트 도구 공개 (WebMCP) — schemas/tools.json 의 정의대로 document.modelContext.registerTool 로 등록
// 서버·새 전송 방식·중앙 등록소 없이, 이 페이지가 열려 있는 동안 브라우저 안의 에이전트가 도구를 부름
// 브라우저는 입력을 검사해 주지 않으므로 여기서 JSON Schema 로 직접 검사함
import * as svc from "./service.js";
import * as models from "./models.js";
import { fetchImage } from "./fetcher.js";

// ---------------------------------------------------------------- JSON Schema (이 프로젝트에서 쓰는 만큼)
export function resolveRefs(node, defs) {
  if (Array.isArray(node)) return node.map(n => resolveRefs(n, defs));
  if (node && typeof node === "object") {
    if (typeof node.$ref === "string") {
      const key = node.$ref.replace(/^#\/\$defs\//, "");
      if (!(key in defs)) throw new Error("정의되지 않은 $ref: " + node.$ref);
      const { $ref, ...rest } = node;
      return { ...resolveRefs(defs[key], defs), ...resolveRefs(rest, defs) };
    }
    return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, resolveRefs(v, defs)]));
  }
  return node;
}

const typeOf = v => v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
const typeOk = (v, t) => { const a = typeOf(v); return t === a || (t === "number" && a === "integer"); };

/** 오류 목록을 돌려줌 (빈 배열이면 통과) */
export function validate(v, s, path = "입력") {
  const errs = [];
  if (!s || typeof s !== "object") return errs;
  if (s.anyOf && !s.anyOf.some(b => validate(v, b, path).length === 0)) {
    const req = s.anyOf.map(b => b.required && b.required.join("+")).filter(Boolean);
    errs.push(req.length ? `${path}: ${req.join(" 또는 ")} 중 하나가 필요합니다` : `${path}: 형식이 맞지 않습니다`);
  }
  if (s.type) {
    const ts = Array.isArray(s.type) ? s.type : [s.type];
    if (!ts.some(t => typeOk(v, t))) { errs.push(`${path}: ${ts.join("/")} 형식이어야 합니다`); return errs; }
  }
  if ("const" in s && v !== s.const) errs.push(`${path}: ${JSON.stringify(s.const)} 이어야 합니다`);
  if (s.enum && !s.enum.includes(v)) errs.push(`${path}: ${s.enum.join(", ")} 중 하나여야 합니다`);
  if (typeof v === "string") {
    if (s.maxLength != null && v.length > s.maxLength) errs.push(`${path}: 너무 깁니다 (최대 ${s.maxLength}자)`);
    if (s.minLength != null && v.length < s.minLength) errs.push(`${path}: 너무 짧습니다`);
    if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${path}: 형식이 맞지 않습니다`);
  }
  if (typeof v === "number") {
    if (s.minimum != null && v < s.minimum) errs.push(`${path}: ${s.minimum} 이상이어야 합니다`);
    if (s.maximum != null && v > s.maximum) errs.push(`${path}: ${s.maximum} 이하여야 합니다`);
  }
  if (Array.isArray(v)) {
    if (s.minItems != null && v.length < s.minItems) errs.push(`${path}: 항목이 부족합니다`);
    if (s.maxItems != null && v.length > s.maxItems) errs.push(`${path}: 항목이 너무 많습니다`);
    if (s.items) v.forEach((x, i) => errs.push(...validate(x, s.items, `${path}[${i}]`)));
  }
  if (typeOf(v) === "object") {
    for (const r of s.required || []) if (!(r in v)) errs.push(`${path}.${r}: 꼭 필요합니다`);
    const props = s.properties || {};
    for (const [k, x] of Object.entries(v)) {
      if (k in props) errs.push(...validate(x, props[k], `${path}.${k}`));
      else if (s.additionalProperties === false) errs.push(`${path}.${k}: 알 수 없는 항목입니다`);
      else if (typeof s.additionalProperties === "object") errs.push(...validate(x, s.additionalProperties, `${path}.${k}`));
    }
  }
  return errs;
}
function withDefaults(input, s) {
  const out = { ...(input || {}) };
  for (const [k, p] of Object.entries(s.properties || {})) if (!(k in out) && "default" in p) out[k] = p.default;
  return out;
}

// ---------------------------------------------------------------- 도구 구현
async function imageFromInput(input) {
  if (input.image_url) return fetchImage(input.image_url);
  const b64 = input.image_base64.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  let bin;
  try { bin = atob(b64); } catch (_) { throw new Error("image_base64 를 읽을 수 없습니다"); }
  if (bin.length > svc.MAX_BYTES) throw new Error("10MB 이하만 가능합니다");
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

function makeImpl(hooks) {
  return {
    async face_models_status() {
      const st = models.status();
      return { ready: models.ready(), runtime: "브라우저 (서버 없음 · onnxruntime-web)",
               models: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, { label: v.label, loaded: v.loaded, optional: v.optional }])),
               thresholds: { auraface: svc.TH.auraface, sface: svc.TH.sface, sface_sure: svc.TH.sface_sure, sscd: svc.TH.sscd } };
    },
    async face_case_create(input, { signal }) {
      if (!hooks.requestConsent) return { error: "이 화면에서는 동의를 받을 수 없습니다" };
      const cid = await hooks.requestConsent(input.purpose || "", signal);   // 사람이 화면에서 동의하고 '사건 시작'을 눌러야 끝남
      if (!cid) return { error: "사람이 동의하지 않았거나 시간이 지났습니다" };
      return { case_id: cid, ttl_sec: svc.CASE_TTL_SEC };
    },
    async face_intake_image(input) {
      let bytes = await imageFromInput(input);
      const r = await svc.intake(input.case_id, new Blob([bytes]), input.file_name || (input.image_url ? input.image_url.split("/").pop() : "image"), input.role);
      bytes.fill(0); bytes = null;
      hooks.onIntake && hooks.onIntake(r);
      if (r.tiles_pending) await svc.tilesReady(input.case_id);   // 원본까지 지워진 뒤에 답함
      const m = r.steps.metadata.before;
      return { accepted: r.accepted, record_id: r.accepted ? r.record.id : null, det_score: r.accepted ? r.det_score : null,
               quality: r.steps.quality.checks, metadata_removed: m.exif_tags.length + m.other.length, original_destroyed: true };
    },
    async face_build_template(input) {
      const info = await svc.makeRecord(input.case_id);
      hooks.onTemplate && hooks.onTemplate(info);
      return { from_records: info.template.from_records, cipher_bytes: info.template.cipher_bytes };
    },
    async face_compare_image(input) {
      let bytes = await imageFromInput(input);
      const r = await svc.compareBytes(input.case_id, bytes, { withCrops: false });
      bytes.fill(0);
      return { verdict: r.verdict, basis: r.basis, reason: r.reason, pdq_distance: r.pdq_distance, sscd_similarity: r.sscd_similarity, face_count: r.face_count,
               faces: r.faces.map(({ crop, ...f }) => f) };
    },
    async face_batch_compare(input, { signal }) {
      const { job_id } = await svc.startBatch(input.case_id, { url: input.page_url });
      hooks.onBatch && hooks.onBatch(job_id);
      const st = await svc.waitBatch(input.case_id, job_id, signal);
      const order = { candidate: 0, human_review: 1, no_match: 2, no_face: 3, error: 4 };
      const items = st.items.slice().sort((a, b) => order[a.verdict] - order[b.verdict])
        .slice(0, input.max_results)
        .map(it => ({ url: it.url, label: it.label, verdict: it.verdict, basis: it.basis || "none", reason: it.reason || "", pdq_distance: it.pdq_distance ?? null, sscd_similarity: it.sscd_similarity ?? null,
                      auraface: it.faces && it.faces[0] ? it.faces[0].auraface : null, sface: it.faces && it.faces[0] ? it.faces[0].sface : null,
                      turned: !!(it.faces && it.faces.some(f => f.turned)), recheck: it.verdict === "no_match" && !!(it.faces && it.faces.some(f => f.recheck)), remeasured: !!(it.faces && it.faces[0] && it.faces[0].remeasured),
                      face_count: it.face_count || 0 }));
      return { status: st.status, total: st.total, counts: st.counts, items, ...(st.error ? { error_detail: st.error } : {}) };
    },
    async face_case_status(input) { return svc.caseInfo(input.case_id); },
    async face_audit_log(input) {
      const j = await svc.caseLog(input.case_id);
      const v = input.verify ? await svc.verifyLog(input.case_id) : null;
      return { algorithm: j.algorithm, public_key: j.public_key,
               entries: j.entries.map(e => ({ seq: e.seq, time: e.time, event: e.event, detail: e.detail, hash: e.hash })),
               verified: v ? { ok: v.ok, broken_at: v.broken_at } : null };
    },
    async face_case_destroy(input) {
      const r = await svc.destroy(input.case_id, "에이전트 요청");
      hooks.onDestroy && hooks.onDestroy(input.case_id);
      return r;
    },
    async face_run_experiment(input, { signal }) {
      const { job_id } = svc.startExperiment({ url: input.page_url });
      const st = await svc.waitExperiment(job_id, signal);
      if (st.status === "error") return { error: st.error };
      const R = st.result, found = {}, gap = {};
      for (const m of R.models) {
        found[m.id] = Object.fromEntries(R.strategies.map(s => [s.id, `${R.exp1[m.id][s.id].hits}/${R.exp1[m.id][s.id].total}`]));
        const x = R.exp2[m.id]; gap[m.id] = x ? { genuine_min: x.genuine_min, impostor_max: x.impostor_max, gap: x.gap } : null;
      }
      const C = R.copies;
      return { n_images: R.n_images, n_used: R.n_used, subjects: R.subjects, top3_profiles_found: found, score_gap: gap,
               verdicts: R.verdicts, thresholds: R.thresholds,
               turned_faces: R.exp5 ? { rule: R.exp5.rule, by_pose: Object.fromEntries(R.exp5.pose_stats.map(p => [p.pose, `${p.turned}/${p.n}`])),
                                        missed_marked: `${R.exp5.genuine_recheck}/${R.exp5.genuine_no_match}`,
                                        impostor_no_match_marked: `${R.exp5.impostor_recheck}/${R.exp5.impostor_no_match}`,
                                        raised_by_remeasure: { genuine: R.exp5.genuine_raised.length, impostor: R.exp5.impostor_raised } } : null,
               copies: C ? { threshold: C.threshold, copy_min: C.copy_min, other_max: C.other_max, same_max: C.same_max,
                             false_copies: { other: `${C.other_over}/${C.other_n}`, same_person: `${C.same_over}/${C.same_n}` },
                             found: Object.fromEntries(C.variants.map(v => [v.id, { pdq: `${v.pdq_found}/${v.n}`, sscd: `${v.sscd_found}/${v.n}`, either: `${v.found}/${v.n}` }])) } : null };
    },
  };
}

// ---------------------------------------------------------------- 등록
let controller = null;
export async function registerTools(hooks = {}) {
  const spec = await (await fetch(new URL("../schemas/tools.json", import.meta.url))).json();
  const impl = makeImpl(hooks);
  const tools = spec.tools.map(t => {
    const inputSchema = resolveRefs(t.inputSchema, spec.$defs), outputSchema = resolveRefs(t.outputSchema, spec.$defs);
    const fn = impl[t.name];
    if (!fn) throw new Error("구현이 없는 도구: " + t.name);
    return {
      name: t.name, description: t.description, annotations: t.annotations, inputSchema, outputSchema,
      async execute(input, ctx = {}) {
        const signal = ctx.signal;
        try {
          if (typeof input === "string") input = JSON.parse(input || "{}");
          const errs = validate(input ?? {}, inputSchema);
          if (errs.length) return { error: "입력 오류 — " + errs.join(" / ") };
          return await fn(withDefaults(input, inputSchema), { signal });
        } catch (e) {
          if (signal && signal.aborted) throw e;
          return { error: e.message || String(e) };
        }
      },
    };
  });

  // 테스트·다른 에이전트 연결용 창구 (WebMCP 를 지원하지 않는 브라우저에서도 같은 도구를 부를 수 있음)
  globalThis.faceTools = {
    list: () => tools.map(({ execute, ...rest }) => rest),
    call: (name, input = {}, opts = {}) => {
      const t = tools.find(x => x.name === name);
      if (!t) return Promise.resolve({ error: "없는 도구입니다: " + name });
      return t.execute(input, opts);
    },
  };

  const mc = (typeof document !== "undefined" && document.modelContext) || (typeof navigator !== "undefined" && navigator.modelContext) || null;
  let api = null, registered = 0;
  if (mc && typeof mc.registerTool === "function") {
    if (controller) controller.abort();
    controller = new AbortController();
    api = document.modelContext ? "document.modelContext" : "navigator.modelContext";
    for (const t of tools) {
      try {
        await mc.registerTool({ name: t.name, description: t.description, inputSchema: t.inputSchema, outputSchema: t.outputSchema,
                                annotations: t.annotations, execute: t.execute }, { signal: controller.signal });
        registered++;
      } catch (e) {   // outputSchema 를 모르는 이전 버전 브라우저는 빼고 다시 시도
        try { await mc.registerTool({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations, execute: t.execute }, { signal: controller.signal }); registered++; }
        catch (e2) { console.warn("[webmcp] 등록 실패", t.name, e2); }
      }
    }
  }
  return { api, registered, total: tools.length, tools: tools.map(t => t.name) };
}
