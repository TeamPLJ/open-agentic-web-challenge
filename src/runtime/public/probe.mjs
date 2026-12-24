// R01 검사 모듈: 실제 공개 GET으로 판정 함수의 입력(networks, https, cors)을 계산합니다.
//
// 명세의 예시에서 https와 cors는 독립 시험용 가상 입력입니다. 실제 배포에서는
// 바깥에서 넘겨받은 참·거짓을 믿지 않고, 이 모듈이 직접 요청을 보내 계산합니다.
//
//   https  매니페스트와 각 정의에 이르는 모든 주소(리디렉션 단계 포함)가 https인가
//   cors   다른 출처의 탭이 쿠키 없이 매니페스트와 각 정의를 끝까지 읽을 수 있는가
//          (모든 응답 단계에 Access-Control-Allow-Origin, 2xx 응답, JSON 파싱 성공)
//
// 지키는 규칙
//   - 쿠키와 인증 정보를 보내지 않습니다 (credentials: "omit", Cookie·Authorization 헤더 없음).
//   - 리디렉션은 자동으로 따라가지 않고 한 단계씩 CORS를 검사합니다.
//   - 받은 내용은 JSON.parse만 하고 실행하지 않습니다. 외부 정의를 신뢰하지 않습니다.
//   - 문제 기록에는 쿼리와 해시를 뺀 주소만 남깁니다 (키가 URL에 섞여 와도 남기지 않음).

import { MAX_NETWORKS } from "./judge.mjs";

export const DEFAULT_PROBE_ORIGIN = "https://r01-probe.invalid";
export const MANIFEST_FILE = "agent-manifest.json";
export const LINKS_FILE = "links.json";
// 대회 검사기와 같은 한도: 리디렉션 5번까지.
export const MAX_REDIRECTS = 5;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

// 대회 검사 F1: 공개 파일에 모델 제공자 키나 Bearer 토큰이 있으면 실패합니다.
// 찾은 값은 기록하지 않고 "있다"는 사실만 남깁니다.
const SECRET_PATTERNS = [
  /\bsk-ant-[A-Za-z0-9_-]{16,}/, // Anthropic
  /\bsk-or-v1-[A-Za-z0-9]{16,}/, // OpenRouter
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/, // OpenAI
  /\bAIza[0-9A-Za-z_-]{35}\b/, // Google
  /\bgsk_[A-Za-z0-9]{20,}/, // Groq
  /\bhf_[A-Za-z0-9]{20,}/, // Hugging Face
  /\bxai-[A-Za-z0-9]{20,}/, // xAI
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/, // GitHub
  /\bBearer\s+[A-Za-z0-9._~+/-]{20,}/i,
];

export const containsSecret = (text) => SECRET_PATTERNS.some((pattern) => pattern.test(text));

// 대회 검사기: 공개 사이트에서 루프백 주소로 가는 리디렉션은 실패입니다.
function isLoopbackHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\./.test(host);
}

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

// 기록용 주소: 계정 정보, 쿼리, 해시를 지웁니다.
// "user:password@host"처럼 스킴 없이 적은 값은 출처가 "null"이고 경로에 비밀번호가 남아 통째로 버립니다.
export function redactUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.origin === "null") return "(잘못된 주소)";
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "(잘못된 주소)";
  }
}

function allowsOrigin(headerValue, origin) {
  if (typeof headerValue !== "string") return false;
  const value = headerValue.trim();
  return value === "*" || value === origin;
}

// 주소 하나를 다른 출처의 브라우저처럼 읽습니다.
// 반환 { ok, data, finalUrl, https, problem }
async function readPublicJson(url, { origin, fetchImpl, maxRedirects, allowLoopback }) {
  let current;
  try {
    current = new URL(url);
  } catch {
    return { ok: false, https: true, problem: { kind: "bad-url", url: "(잘못된 주소)" } };
  }

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const where = redactUrl(current.href);
    if (current.protocol !== "https:") {
      return { ok: false, https: false, problem: { kind: "not-https", url: where, hop } };
    }
    if (!allowLoopback && isLoopbackHost(current.hostname)) {
      return { ok: false, https: true, problem: { kind: "loopback", url: where, hop } };
    }

    let response;
    try {
      response = await fetchImpl(current.href, {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { Origin: origin, Accept: "application/json" },
      });
    } catch (error) {
      // 오류 문장에는 계정 정보가 든 주소가 실릴 수 있어 오류 코드나 이름만 남깁니다.
      const detail = String(error?.cause?.code ?? error?.name);
      return {
        ok: false,
        https: true,
        problem: { kind: "network-error", url: where, hop, detail },
      };
    }

    // 리디렉션 중간 응답에도 CORS 헤더가 있어야 브라우저가 따라갑니다.
    if (!allowsOrigin(response.headers.get("access-control-allow-origin"), origin)) {
      return {
        ok: false,
        https: true,
        problem: { kind: "cors-blocked", url: where, hop, status: response.status },
      };
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (!location) {
        return { ok: false, https: true, problem: { kind: "redirect-without-location", url: where, hop } };
      }
      try {
        current = new URL(location, current);
      } catch {
        return { ok: false, https: true, problem: { kind: "bad-redirect", url: where, hop } };
      }
      continue;
    }

    if (!response.ok) {
      // 401·403은 대개 쿠키나 로그인을 요구한다는 뜻입니다. 쿠키 없는 접근 실패로 봅니다.
      return {
        ok: false,
        https: true,
        problem: { kind: "http-status", url: where, hop, status: response.status },
      };
    }

    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, https: true, problem: { kind: "bad-json", url: where, hop } };
    }
    return { ok: true, https: true, data, finalUrl: current.href, secret: containsSecret(text) };
  }

  return { ok: false, https: true, problem: { kind: "too-many-redirects", url: redactUrl(url) } };
}

// links.json은 협력 네트워크 이름을 주소에 잇는 선택 파일입니다 (규격 §3). 대회 검사기처럼 없거나 읽지 못해도
// 배포 오류로 보지 않고 빈 값으로 둡니다. 없는 것(404)은 알리지 않고, 읽지 못한 것은 warnings에 남깁니다.
// 읽었는데 키가 들어 있으면 다른 공개 파일처럼 배포 오류입니다 (규격 F1).
async function readLinks(manifestUrl, options, problems, warnings) {
  const file = await readPublicJson(new URL(LINKS_FILE, manifestUrl).href, options);
  if (!file.ok) {
    if (file.problem.status !== 404) warnings.push(file.problem);
    return {};
  }
  if (file.secret) {
    problems.push({ kind: "secret-in-public-file", url: redactUrl(file.finalUrl) });
    return {};
  }
  if (!isPlainObject(file.data) || !isPlainObject(file.data.networks)) {
    warnings.push({ kind: "bad-links", url: redactUrl(file.finalUrl) });
    return {};
  }
  return file.data.networks;
}

// 사이트 주소나 매니페스트 주소를 받아 판정 함수 입력을 만듭니다.
// 반환 { input: { networks, https, cors }, problems, definitions, links, warnings }
export async function probeSite(
  siteOrManifestUrl,
  {
    origin = DEFAULT_PROBE_ORIGIN,
    fetchImpl = globalThis.fetch,
    maxRedirects = MAX_REDIRECTS,
    maxNetworks = MAX_NETWORKS,
    allowLoopback = false,
  } = {},
) {
  const options = { origin, fetchImpl, maxRedirects, allowLoopback };
  const problems = [];
  // 읽은 정의 JSON을 매니페스트에 적힌 hocon 값 그대로를 키로 모읍니다.
  // R02는 원격 정의를 직접 내려받지 않으므로 이 값을 넘겨받아 씁니다.
  // 키가 외부 값(hocon)이므로 "__proto__" 같은 키가 와도 안전하도록 프로토타입 없는 객체를 씁니다.
  const definitions = Object.create(null);
  const warnings = [];
  let links = {};
  let https = true;
  let cors = true;

  const record = (result) => {
    if (result.ok) {
      if (result.secret) {
        problems.push({ kind: "secret-in-public-file", url: redactUrl(result.finalUrl) });
      }
      return;
    }
    problems.push(result.problem);
    if (result.https === false) https = false;
    else cors = false;
  };

  const manifestUrl = toManifestUrl(siteOrManifestUrl);
  const manifest = await readPublicJson(manifestUrl, options);
  record(manifest);

  let networks = [];
  if (manifest.ok) {
    if (isPlainObject(manifest.data) && Array.isArray(manifest.data.networks)) {
      networks = manifest.data.networks;
    } else {
      problems.push({ kind: "no-networks", url: redactUrl(manifest.finalUrl) });
    }
  }

  if (networks.length > maxNetworks) {
    problems.push({ kind: "too-many-networks", count: networks.length, limit: maxNetworks });
    cors = false;
  } else {
    // 각 정의(hocon이 가리키는 공개 네트워크 JSON)도 같은 방식으로 읽습니다.
    // 필드 형식 검사는 판정 함수가 하므로, 여기서는 읽을 수 있는 주소만 시도합니다.
    const seen = new Map();
    for (const network of networks) {
      const hocon = isPlainObject(network) ? network.hocon : undefined;
      if (typeof hocon !== "string" || hocon.trim() === "") continue;

      let definitionUrl;
      try {
        definitionUrl = new URL(hocon, manifest.finalUrl).href;
      } catch {
        problems.push({ kind: "bad-url", url: "(잘못된 주소)" });
        cors = false;
        continue;
      }
      if (seen.has(definitionUrl)) {
        if (seen.get(definitionUrl) !== undefined) definitions[hocon] = seen.get(definitionUrl);
        continue;
      }
      const definition = await readPublicJson(definitionUrl, options);
      record(definition);
      seen.set(definitionUrl, definition.ok ? definition.data : undefined);
      if (definition.ok) definitions[hocon] = definition.data;
    }
    if (networks.length > 0) links = await readLinks(manifest.finalUrl, options, problems, warnings);
  }

  return { input: { networks, https, cors }, problems, definitions, links, warnings };
}

// 사이트 주소만 주면 그 아래의 agent-manifest.json을 읽습니다.
export function toManifestUrl(siteOrManifestUrl) {
  try {
    const parsed = new URL(siteOrManifestUrl);
    if (parsed.pathname.endsWith(".json")) return parsed.href;
    if (!parsed.pathname.endsWith("/")) parsed.pathname += "/";
    return new URL(MANIFEST_FILE, parsed).href;
  } catch {
    return siteOrManifestUrl;
  }
}
