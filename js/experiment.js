// 실험 분석 — 등록 방식에 따라 얼굴 검색 성능이 어떻게 달라지는지 측정 (experiment.py 와 같은 계산)
//   실험 1: 정면 한 장 / 세 장 특징 평균 / 세 장 각각 비교 → 추천 3장 안에 ±90° 옆얼굴이 드는가
//   실험 2: '세 장 평균' 기준 본인·타인 점수 분포와 임계값
//   실험 4: 잘라 내거나 화질을 바꾼 사본을 PDQ·SSCD 가 찾는가 (SSCD 모델이 있을 때만)
//   실험 5: 5점으로 옆얼굴을 가려내고, 옆얼굴이라 놓칠 사진을 '사람 확인'으로 돌릴 수 있는가
// 임베딩은 메모리에서만 쓰고 끝나면 버림. 결과에는 점수와 이름표만 남음.
import { dot } from "./face.js";
import { hamming } from "./pdq.js";
import { tilesSimilarity, SSCD_DIM } from "./sscd.js";

const POSE = { Img_33: "정면", Img_23: "사선 −45°", Img_43: "사선 +45°", Img_13: "옆얼굴 −90°", Img_53: "옆얼굴 +90°" };
const ENROLL = ["정면", "사선 −45°", "사선 +45°"], PROFILE = ["옆얼굴 −90°", "옆얼굴 +90°"];
export const STRATEGIES = [["front", "정면 한 장"], ["mean3", "세 장의 특징 평균"], ["each3", "세 장과 각각 비교"]];
export const MODELS = [["auraface", "AuraFace"], ["sface", "SFace"], ["both", "두 모델 평균"]];
const TOP_K = 3;

/** 주소 → [사람, 사진 종류] */
export function identify(url) {
  let p = new URL(url).pathname;
  try { p = decodeURIComponent(p); } catch (_) {}
  let m;
  if ((m = p.match(/\/cropped\/mugshots\/(\d+)\//))) return [m[1], "얼굴 크롭"];
  if ((m = p.match(/\/original\/(\d+)\/(\d+)_Mugshots_Smiling\//))) return [m[1], "미소"];
  if ((m = p.match(/\/original\/(\d+)\/\d+_Mugshots\/(Img_\d+)\./i))) return [m[1], POSE[m[2]] || m[2]];
  if ((m = p.match(/\/original\/(\d+)\/\d+\.jpe?g$/i))) return [m[1], "조명 변경"];
  if ((m = p.match(/public sample\/(\d+)\/selfies\/([^/]+)$/))) return [`셀카 묶음 ${m[1]}`, "셀카"];
  if ((m = p.match(/\/(Caucasians|African|Asians?)\/([^/]+)\/([^/]+)$/))) return [m[2], "셀카"];
  const parts = p.split("/").filter(Boolean);
  return [parts.length > 1 ? parts[parts.length - 2] : "?", "기타"];
}

const score = (model, a, b) => model === "both" ? (dot(a.auraface, b.auraface) + dot(a.sface, b.sface)) / 2 : dot(a[model], b[model]);
const unit = v => { let s = 0; for (const x of v) s += x * x; const n = Math.sqrt(s) || 1; return Float32Array.from(v, x => x / n); };
const meanOf = vs => { const m = new Float64Array(vs[0].length); for (const v of vs) for (let i = 0; i < m.length; i++) m[i] += v[i] / vs.length; return unit(m); };
function templates(enroll, strategy) {
  if (strategy === "front") return enroll.filter(e => e.pose === "정면");
  if (strategy === "mean3") return [{ auraface: meanOf(enroll.map(e => e.auraface)), sface: meanOf(enroll.map(e => e.sface)) }];
  return enroll;
}
const match = (model, tpl, x) => Math.max(...tpl.map(t => score(model, t, x)));
const r4 = x => Math.round(x * 1e4) / 1e4;
const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
function quantile(a, q) {   // numpy 기본(linear)
  const s = [...a].sort((x, y) => x - y), pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** 얼굴 방향 점수 → 옆으로 돌린 얼굴인가 (rule: {gap}). 판정은 바꾸지 않고 표시만 함 */
export const isTurned = (fp, rule) => !!fp && !!rule && fp.gap <= rule.gap;
/** 옆얼굴이라 놓쳤을 수 있어 사람이 다시 볼 불일치인가: 옆으로 돌린 얼굴이고 SFace 점수가 바닥값 이상 (확실히 다른 사람은 뺌) */
export const needsRecheck = (verdict, fp, sface, rule) => verdict === "no_match" && isTurned(fp, rule) && sface >= rule.floor_sface;

/** 두 얼굴 점수 → 판정. th: {auraface, sface, sface_sure} · turned: 옆으로 돌린 얼굴인가
 *  후보: 두 모델 모두 기준을 넘고 SFace 가 확실한 점수(sface_sure) 이상
 *  사람 확인: 두 모델 모두 기준을 넘었지만 확실하지 않음, 또는 옆얼굴이고 SFace 가 기준을 넘음 · 나머지는 불일치
 *  정면 쪽 본인은 두 모델 점수가 모두 높아 한 모델만 넘는 일이 없었고, 옆얼굴 본인은 AuraFace 만 떨어졌음 (2026-12-24, 39명) */
export function faceVerdict(sa, sb, th, turned) {
  const a = sa >= th.auraface, b = sb >= th.sface;
  return a && b && sb >= th.sface_sure ? "candidate" : (b && (a || turned) ? "human_review" : "no_match");
}

/** items: [{url, label, person, pose, auraface, sface, facePose, again?}] (얼굴이 하나 잡힌 이미지만). again = 옆얼굴을 여러 번 다시 잰 {auraface, sface}
 *  turnRule: {gap, floor_sface} — 옆으로 돌린 얼굴 판별 기준 */
export function evaluate(items, thA = 0.31, thB = 0.40, turnRule = null, sureB = 0.53) {
  const byPerson = new Map();
  for (const it of items) { if (!byPerson.has(it.person)) byPerson.set(it.person, []); byPerson.get(it.person).push(it); }
  const subjects = [...byPerson.keys()].filter(p => ENROLL.every(e => byPerson.get(p).some(i => i.pose === e))).sort();
  const enrollOf = p => ENROLL.map(e => byPerson.get(p).find(i => i.pose === e));

  // ---- 실험 1
  const exp1 = {}, ranks = {};
  for (const [m] of MODELS) { exp1[m] = {}; ranks[m] = {}; for (const [s] of STRATEGIES) { exp1[m][s] = { hits: 0, total: 0, found: [], persons: {} }; ranks[m][s] = []; } }
  for (const p of subjects) {
    const enroll = enrollOf(p);
    const gallery = items.filter(i => !(i.person === p && ENROLL.includes(i.pose)));
    const targets = byPerson.get(p).filter(i => PROFILE.includes(i.pose));
    for (const [m] of MODELS) for (const [s] of STRATEGIES) {
      const tpl = templates(enroll, s);
      const scored = gallery.map(x => [x, match(m, tpl, x)]);
      scored.sort((a, b) => b[1] - a[1]);   // 안정 정렬: 점수가 같으면 원래 순서 (파이썬 sorted 와 같음)
      const pos = new Map(scored.map(([x], k) => [x, k + 1])), top = new Set(scored.slice(0, TOP_K).map(([x]) => x));
      const r = exp1[m][s]; let hits = 0;
      for (const t of targets) {
        const rank = pos.get(t), ok = top.has(t);
        ranks[m][s].push(rank); r.total++; if (ok) { r.hits++; hits++; }
        r.found.push({ person: p, pose: t.pose, found: ok, rank, score: r4(match(m, tpl, t)) });
      }
      r.persons[p] = { hits, of: targets.length,
        top3: scored.slice(0, TOP_K).map(([x, sc]) => ({ label: x.label, person: x.person, pose: x.pose, score: r4(sc) })) };
    }
  }
  for (const [m] of MODELS) for (const [s] of STRATEGIES) {
    const rk = ranks[m][s];
    exp1[m][s].median_rank = rk.length ? median(rk) : null;
    exp1[m][s].worst_rank = rk.length ? Math.max(...rk) : null;
  }

  // ---- 실험 2·3
  const genuine = {}, impostor = {};
  for (const [m] of MODELS) { genuine[m] = []; impostor[m] = []; }
  const genDetail = [], verdicts = { genuine: { candidate: 0, human_review: 0, no_match: 0 }, impostor: { candidate: 0, human_review: 0, no_match: 0 } };
  const probes = [];   // 실험 5 용: 비교 한 건마다 사진 종류·방향 점수·두 모델 점수
  for (const p of subjects) {
    const tpl = templates(enrollOf(p), "mean3");
    for (const x of items) {
      if (x.person === p && ENROLL.includes(x.pose)) continue;
      const same = x.person === p, sc = {};
      for (const [m] of MODELS) { sc[m] = match(m, tpl, x); (same ? genuine : impostor)[m].push(sc[m]); }
      const turned = !turnRule || isTurned(x.facePose, turnRule);
      let v = faceVerdict(sc.auraface, sc.sface, { auraface: thA, sface: thB, sface_sure: sureB }, turned), up = false;
      const pr = { same, person: p, pose: x.pose, fp: x.facePose, a: sc.auraface, b: sc.sface };
      if (x.again && needsRecheck(v, x.facePose, sc.sface, turnRule)) {   // service.js compareBytes 와 같은 규칙
        const ra = match("auraface", tpl, x.again), rb = match("sface", tpl, x.again);
        if (rb >= thB) { v = "human_review"; up = true; Object.assign(pr, { a: ra, b: rb }); }
      }
      verdicts[same ? "genuine" : "impostor"][v]++;
      probes.push({ ...pr, verdict: v, up });
      if (same) genDetail.push({ person: p, pose: x.pose, auraface: r4(pr.a), sface: r4(pr.b), verdict: v });
    }
  }
  function stats(g, im, th) {
    if (!g.length || !im.length) return null;
    const cand = [...new Set([...g, ...im])].sort((a, b) => a - b);
    let best = 0, bestDiff = Infinity, far = [], frr = [];
    cand.forEach((t, k) => {
      far[k] = im.filter(x => x >= t).length / im.length; frr[k] = g.filter(x => x < t).length / g.length;
      const d = Math.abs(far[k] - frr[k]); if (d < bestDiff) { bestDiff = d; best = k; }
    });
    const gmin = Math.min(...g), imax = Math.max(...im), zero = imax + 1e-4;
    return {
      genuine_n: g.length, impostor_n: im.length, genuine_min: r4(gmin), genuine_median: r4(median(g)),
      impostor_max: r4(imax), impostor_p99: r4(quantile(im, 0.99)), gap: r4(gmin - imax),
      eer: r4((far[best] + frr[best]) / 2), eer_threshold: r4(cand[best]),
      zero_far_threshold: r4(zero), recall_at_zero_far: r4(g.filter(x => x >= zero).length / g.length),
      at_current: th == null ? null : { threshold: th, far: r4(im.filter(x => x >= th).length / im.length), frr: r4(g.filter(x => x < th).length / g.length) },
      genuine: g.map(r4), impostor: im.map(r4),
    };
  }
  const thOf = { auraface: thA, sface: thB };
  const exp2 = {}; for (const [m] of MODELS) exp2[m] = stats(genuine[m], impostor[m], thOf[m]);

  const exp5 = turnStudy(items, probes, turnRule);
  return { exp5, subjects, top_k: TOP_K, strategies: STRATEGIES.map(([id, name]) => ({ id, name })), models: MODELS.map(([id, name]) => ({ id, name })),
           exp1, exp2, verdicts, genuine_detail: genDetail, thresholds: { auraface: thA, sface: thB, sface_sure: sureB } };
}

// ---- 실험 5: 옆으로 돌린 얼굴 표시
// 사진 종류별로 몇 장이 '옆으로 돌린 얼굴'로 표시되는지, 불일치 판정 중 몇 건이 그 표시를 달고 나오는지(= 놓쳤을 수 있다고 알려 주는 건수)
function turnStudy(items, probes, rule) {
  if (!rule) return null;
  const rng = a => a.length ? [r4(Math.min(...a)), r4(median(a)), r4(Math.max(...a))] : null;
  const pose_stats = [...new Set(items.map(i => i.pose))].map(pose => {
    const fs = items.filter(i => i.pose === pose && i.facePose).map(i => i.facePose);
    return { pose, n: fs.length, turned: fs.filter(f => isTurned(f, rule)).length,
             gap: rng(fs.map(f => f.gap)), crossed: fs.filter(f => f.crossed).length };
  });
  const nm = k => probes.filter(pr => pr.same === k && pr.verdict === "no_match");
  const gen = nm(true), imp = nm(false), again = pr => needsRecheck(pr.verdict, pr.fp, pr.b, rule);
  return { rule, pose_stats,
           genuine_no_match: gen.length, genuine_recheck: gen.filter(again).length,
           impostor_no_match: imp.length, impostor_recheck: imp.filter(again).length,
           genuine_raised: probes.filter(pr => pr.same && pr.up).map(pr => ({ person: pr.person, pose: pr.pose, auraface: r4(pr.a), sface: r4(pr.b) })),
           impostor_raised: probes.filter(pr => !pr.same && pr.up).length,
           missed: gen.map(pr => ({ person: pr.person, pose: pr.pose, auraface: r4(pr.a), sface: r4(pr.b), recheck: again(pr) })) };
}

// ---- 실험 4: 사본 찾기 (PDQ vs SSCD)
// 사진마다 사본 5가지를 만들어 원본의 조각 지문과의 SSCD 유사도·PDQ 거리를 보고, 사본이 아닌 사진 쌍의 SSCD 유사도와 비교.
// 자르는 자리는 사진마다 다르게(정해진 난수) 골라, 등록해 둔 조각과 일부러 똑같이 자르지 않음
export const COPY_VARIANTS = [
  // 이름의 숫자는 남은 넓이. 실제 조건: 가로·세로를 각각 70% · 60% · 50% 만 남김(JPEG 품질 70) / 가로·세로 절반 + JPEG 품질 50 / 긴 변의 15% 만큼 흰 여백
  ["crop70", "아무 데나 잘라 냄 (사진의 약 절반이 남음)"],
  ["crop60", "아무 데나 잘라 냄 (약 3분의 1만 남음)"],
  ["crop50", "아무 데나 많이 잘라 냄 (4분의 1만 남음)"],
  ["small_jpeg", "자르지 않고 작게 줄이고 화질을 낮춤 (내용은 전부 남음)"],
  ["border", "자르지 않고 둘레에 흰 테두리를 붙임 (내용은 전부 남음)"],
];

/** rows: [{label, person, pose, tiles, pdq(hex), vars: {id: {sscds: [지문, 테두리를 뗀 지문?], pdq_distance}}}] */
export function evaluateCopies(rows, th, pdqSame = 30) {
  // 원본끼리 이미 같은 사진(PDQ 거리 ≤ 30)이거나 같은 사람의 얼굴 크롭이면 사본 관계를 알 수 없으므로 '사본 아님' 쌍에서 뺌
  const related = (i, j) => hamming(rows[i].pdq, rows[j].pdq) <= pdqSame ||
    (rows[i].person === rows[j].person && (rows[i].pose === "얼굴 크롭" || rows[j].pose === "얼굴 크롭"));
  const sim = (v, r) => Math.max(...v.sscds.map(d => tilesSimilarity(r.tiles, d))), whole = r => r.tiles.subarray(0, SSCD_DIM);
  const other = [], same = [];
  let otherTop = null, sameTop = null;
  const push = (i, j, s, kind) => {
    const sp = rows[i].person === rows[j].person;
    (sp ? same : other).push(s);
    const top = { score: r4(s), a: `${rows[i].label}${kind ? ` (${kind})` : ""}`, b: rows[j].label };
    if (sp) { if (!sameTop || s > sameTop.score) sameTop = top; } else if (!otherTop || s > otherTop.score) otherTop = top;
  };
  for (let i = 0; i < rows.length; i++) for (let j = 0; j < rows.length; j++) if (i !== j && !related(i, j)) push(i, j, tilesSimilarity(rows[j].tiles, whole(rows[i])), "");
  const variants = [];
  let copyMin = Infinity;
  for (const [id, name] of COPY_VARIANTS) {
    const scores = rows.map(r => sim(r.vars[id], r)), pdqHit = rows.map(r => r.vars[id].pdq_distance <= pdqSame);
    copyMin = Math.min(copyMin, ...scores);
    variants.push({ id, name, n: rows.length, pdq_found: pdqHit.filter(Boolean).length,
                    whole_found: rows.filter(r => dot(r.vars[id].sscds[0], whole(r)) >= th).length, sscd_found: scores.filter(s => s >= th).length,
                    found: scores.filter((s, k) => s >= th || pdqHit[k]).length, sscd_min: r4(Math.min(...scores)), sscd_median: r4(median(scores)) });
    for (let i = 0; i < rows.length; i++) for (let j = 0; j < rows.length; j++) if (i !== j && !related(i, j)) push(i, j, sim(rows[i].vars[id], rows[j]), name);
  }
  const mx = a => a.length ? r4(a.reduce((x, y) => Math.max(x, y), -1)) : null;
  return {
    threshold: th, n_images: rows.length, n_tiles: rows[0].tiles.length / SSCD_DIM, variants,
    copy_min: r4(copyMin), other_n: other.length, other_max: mx(other), other_top: otherTop, other_over: other.filter(s => s >= th).length,
    same_n: same.length, same_max: mx(same), same_top: sameTop, same_over: same.filter(s => s >= th).length,
  };
}
