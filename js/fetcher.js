// 04 주소로 일괄 대조 — 허용한 주소에서만, 브라우저 CORS 규칙 안에서 이미지 받기
// 허용 주소 (위키 '실제 SNS 자동 수집 제외' 원칙): GitHub 위키 · raw.githubusercontent.com · huggingface.co
// 브라우저는 CORS 를 허용하지 않는 사이트의 이미지를 읽을 수 없음 → 서버 없이 할 수 있는 범위가 곧 이 목록

const PAGE_HOSTS = ["github.com", "raw.githubusercontent.com", "huggingface.co"];
const IMAGE_HOST_SUFFIXES = ["raw.githubusercontent.com", "huggingface.co", "hf.co",
  "user-images.githubusercontent.com", "private-user-images.githubusercontent.com"];
const IMAGE_EXT = /\.(jpe?g|png|webp|bmp)$/i;
export const MAX_PAGE_BYTES = 2 * 1024 * 1024, MAX_IMAGE_BYTES = 10 * 1024 * 1024, MAX_IMAGES = 200;

export class FetchError extends Error {}

export function hostOk(host, suffixes) {
  host = (host || "").toLowerCase().replace(/\.$/, "");
  return suffixes.some(s => host === s || host.endsWith("." + s));
}

/** github.com/<owner>/<repo>/wiki/<page> → raw.githubusercontent.com/wiki/<owner>/<repo>/<page>.md */
export function normalizePageUrl(url) {
  let u;
  try { u = new URL(String(url).trim()); } catch (_) { throw new FetchError("주소 형식이 올바르지 않습니다"); }
  if (u.protocol !== "https:" || !PAGE_HOSTS.includes(u.hostname.toLowerCase()))
    throw new FetchError("GitHub 위키, raw.githubusercontent.com, huggingface.co 주소만 받습니다");
  if (u.hostname.toLowerCase() === "github.com") {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/wiki\/?(.*)$/);
    if (!m) throw new FetchError("github.com 은 위키 페이지 주소(…/wiki/페이지)만 받습니다");
    return `https://raw.githubusercontent.com/wiki/${m[1]}/${m[2]}/${m[3] || "Home"}.md`;
  }
  return u.href;
}

/** github.com/…/raw/… · /blob/… 처럼 CORS 가 없는 주소는 같은 파일의 raw 주소로 바꿈 */
export function toCorsImageUrl(url) {
  const u = new URL(url);
  if (u.hostname === "github.com") {
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:raw|blob)\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return u.href;
}

async function getLimited(url, suffixes, limit, signal) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !hostOk(u.hostname, suffixes)) throw new FetchError(`허용하지 않은 주소입니다: ${u.hostname}`);
  let r;
  try {
    r = await fetch(u.href, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer", redirect: "follow", signal });
  } catch (e) {
    if (signal && signal.aborted) throw e;
    throw new FetchError("내려받기 실패 (사이트가 CORS 를 허용하지 않거나 연결 오류): " + u.hostname);
  }
  // 넘어간 최종 주소도 허용 목록인지 다시 확인
  const fin = new URL(r.url || u.href);
  if (fin.protocol !== "https:" || !hostOk(fin.hostname, suffixes)) throw new FetchError(`허용하지 않은 주소로 넘어가서 막았습니다: ${fin.hostname}`);
  if (!r.ok) throw new FetchError(`내려받기 실패: HTTP ${r.status}`);
  const len = Number(r.headers.get("content-length") || 0);
  if (len > limit) throw new FetchError(`파일이 너무 큽니다 (${Math.round(limit / 1048576)}MB 초과)`);
  const reader = r.body.getReader(), chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) { reader.cancel(); throw new FetchError(`파일이 너무 큽니다 (${Math.round(limit / 1048576)}MB 초과)`); }
    chunks.push(value);
  }
  const out = new Uint8Array(total); let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.byteLength; }
  return out;
}

export async function fetchPage(url, signal) {
  const raw = normalizePageUrl(url);
  const data = await getLimited(raw, PAGE_HOSTS, MAX_PAGE_BYTES, signal);
  return { rawUrl: raw, text: new TextDecoder().decode(data) };
}

const unescapeHtml = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** 마크다운 링크·이미지, HTML src/href, 맨 주소에서 이미지 주소를 순서대로 중복 없이 모음 */
export function extractImageLinks(text, baseUrl) {
  const cands = [];
  for (const m of text.matchAll(/\]\(\s*<?(https?:\/\/[^)\s>]+)>?/g)) cands.push(m[1]);
  for (const m of text.matchAll(/(?:src|href)\s*=\s*["']([^"']+)["']/gi)) cands.push(m[1]);
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) cands.push(m[0]);
  const out = [], seen = new Set();
  for (let c of cands) {
    try { c = new URL(unescapeHtml(c).trim(), baseUrl).href; } catch (_) { continue; }
    const u = new URL(c);
    if (!IMAGE_EXT.test(u.pathname)) continue;
    if (!hostOk(u.hostname, IMAGE_HOST_SUFFIXES)) continue;
    if (!seen.has(c)) { seen.add(c); out.push(c); }
  }
  return out.slice(0, MAX_IMAGES);
}

export const fetchImage = (url, signal) => getLimited(toCorsImageUrl(url), IMAGE_HOST_SUFFIXES, MAX_IMAGE_BYTES, signal);

/** 화면 표시용 이름: 주소 끝 3단계 */
export function shortLabel(url) {
  const parts = new URL(url).pathname.split("/").filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (_) { return p; } });
  return parts.slice(-3).join("/");
}
