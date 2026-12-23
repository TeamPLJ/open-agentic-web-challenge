// R02 변환 함수: R01이 넘긴 공개 목록(networks)과 읽은 정의(definitions)를 판정 함수 입력으로 바꿉니다.
//
//   R01 result       { networks: [{ name, front_man, hocon }] }   또는 { state: "INVALID" }
//   R01 definitions  { [hocon]: <정의 JSON> }                      (배포 오류면 {})
//   R02 입력         { front, agents, tools, references, peers, resolved, code }
//
// 이 파일은 판단하지 않습니다. 정의에 적힌 것을 칸에 맞게 옮기기만 하고,
// 중복·미선언 참조·잘못된 이름도 지우거나 고치지 않고 그대로 옮겨 판정 함수가 거절하게 합니다.
// 정의를 직접 내려받지 않습니다(명세 exclude). R01이 넘긴 definitions만 씁니다.
// 같은 폴더의 schema.mjs와 judge.mjs만 가져오고 네트워크 호출·저장·로그 출력이 없어 브라우저에서도 그대로 돌아갑니다.

import { isToolEntry } from "./schema.mjs";
import { NAME_PATTERN } from "./judge.mjs";
//
// 자리만 남긴 값 (R03 incoming): R03은 network(단수)와 definition을 넘깁니다.
// "상대 정의도 같은 검증을 통과한 뒤 조합"하므로, R03이 생기면 그 값을
// toDefinitionInput({ name: network, front_man: <R03이 정한 진입점>, hocon: <키> }, { [키]: definition })
// 형태로 같은 변환과 판정을 거치게 할 예정입니다. 지금은 R03 필드를 만들지 않습니다.

// 정의에 문자열이 아닌 이름이나 알 수 없는 항목이 있을 때 넣는 표시입니다.
// "#"은 이름 규칙에 맞지 않으므로 판정 함수가 반드시 거절합니다. 값을 지우지 않고 남기기 위한 장치입니다.
export const MALFORMED_PREFIX = "#malformed:";

// 정의가 서버 전용 파일이나 설정을 가리키는 키입니다 (Neuro SAN 최상위 키). 남아 있으면 전개되지 않은 정의입니다.
const PUBLISHER_FILE_KEYS = new Set(["llm_info_file", "toolbox_info_file"]);

// 순환 객체 등으로 끝없이 내려가지 않도록 둔 깊이 한도입니다. 넘으면 전개를 확인하지 못한 것으로 봅니다.
export const MAX_DEPTH = 64;

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

function malformed(value) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    text = undefined;
  }
  return `${MALFORMED_PREFIX}${text ?? typeof value}`;
}

const asName = (value) => (typeof value === "string" ? value : malformed(value));

// HOCON include 문장: include "a.conf", include required("a.conf"), include file(...)/url(...)/classpath(...)
const INCLUDE_TEXT = /^\s*include\s+(?:required\s*\(|file\s*\(|url\s*\(|classpath\s*\(|")/i;

// 값 전체가 file: 주소인 문자열. "File: …"처럼 공백이 있는 지시문은 세지 않습니다.
const FILE_URI = /^\s*file:\S+\s*$/i;

function isUnresolvedText(text) {
  return text.includes("${") || INCLUDE_TEXT.test(text) || FILE_URI.test(text);
}

// 정의 전체를 훑어 환경 치환·include·서버 전용 파일 키가 남았는지 봅니다. 사실만 확인하고 판정하지 않습니다.
function findsUnresolved(value, depth = 0, seen = new Set()) {
  if (typeof value === "string") return isUnresolvedText(value);
  if (value === null || typeof value !== "object") return false;
  if (depth > MAX_DEPTH || seen.has(value)) return true;
  seen.add(value);
  const entries = Array.isArray(value) ? value.map((item) => ["", item]) : Object.entries(value);
  for (const [key, child] of entries) {
    if (key !== "") {
      const lowered = key.toLowerCase();
      // 남은 include는 파일 이름을 가리킵니다. 이름이 include일 뿐인 인자(값이 스키마 객체)는 세지 않습니다.
      const namesFile = typeof child === "string" || Array.isArray(child);
      if ((lowered === "include" && namesFile) || lowered.startsWith("include ")) return true;
      if (PUBLISHER_FILE_KEYS.has(key) || isUnresolvedText(key)) return true;
    }
    if (findsUnresolved(child, depth + 1, seen)) return true;
  }
  seen.delete(value);
  return false;
}

// MCP 서버 주소 규칙
//   Neuro SAN mcp_tools: 경로가 비었거나 경로 조각 중 "mcp"가 있음
//   대회 검사기 N8: 주소에 "//mcp."나 ".mcp."가 있음 (https://mcp.example/search)
function isMcpUrl(url) {
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((segment) => segment.toLowerCase() === "mcp")) return true;
  const address = `//${url.host}${url.pathname}`.toLowerCase();
  return address.includes("//mcp.") || address.includes(".mcp.");
}

// 에이전트의 tools 목록 항목 하나를 분류합니다.
//   내부 이름          → references (links·link_slots에 선언한 심볼은 뒤에서 뺌)
//   "/이름"            → peers (links.json으로 주소를 찾는 협력 네트워크 이름)
//   http(s) 네트워크   → peers (경로의 마지막 조각이 공개 네트워크 이름, 규격 3.2)
//   MCP 서버           → mcp (R02 입력 칸에는 없으므로 따로 돌려줌)
//   서버 파일 경로     → 전개 안 된 로컬 참조 (resolved = false)
//   그 밖의 값         → references에 표시를 넣어 판정 함수가 거절하게 함
function classifyReference(entry, out) {
  if (isPlainObject(entry) && typeof entry.url === "string") {
    out.mcp.push({ url: entry.url, tools: Array.isArray(entry.tools) ? [...entry.tools] : undefined });
    return;
  }
  if (typeof entry !== "string") {
    out.references.push(malformed(entry));
    return;
  }

  // "action:이름"은 주소가 아니라 사이트 동작 이름입니다. 내부 이름으로 옮겨 이름 규칙이 거절하게 합니다.
  if (/^[a-z][a-z0-9+.-]*:/i.test(entry) && !entry.startsWith("action:")) {
    let url;
    try {
      url = new URL(entry);
    } catch {
      out.references.push(entry);
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      // file: 등은 게시자 컴퓨터의 경로입니다. 공개 정의에 남으면 안 됩니다.
      out.localRefs.push(entry);
      return;
    }
    if (isMcpUrl(url)) {
      out.mcp.push({ url: entry, tools: undefined });
      return;
    }
    const segments = url.pathname.split("/").filter(Boolean);
    const name = segments[segments.length - 1];
    out.peers.push(name);
    out.peerRefs.push({ name, ref: entry });
    return;
  }

  if (entry.startsWith("/")) {
    const path = entry.slice(1);
    if (path === "" || path.includes("/") || /\.(?:json|hocon|conf)$/i.test(path)) {
      // /opt/nets/a.hocon 같은 서버 파일 경로입니다. "/my.transit"처럼 점만 있는 이름은 협력 네트워크입니다.
      out.localRefs.push(entry);
      return;
    }
    out.peers.push(path);
    out.peerRefs.push({ name: path, ref: entry });
    return;
  }

  out.references.push(entry);
}

// 정의 항목 하나가 에이전트인지 도구인지는 대회 검사기와 같은 기준으로 나눕니다 (schema.mjs isToolEntry).
//   class(코드 도구)나 toolbox(툴박스 도구)가 있으면 도구, 그 밖의 객체는 instructions가 없어도 에이전트입니다.

// links.json 심볼은 정의에도 선언합니다: links(이름 → 주소) 또는 link_slots (대회 검사기 network.references).
// 주소 해석은 R02 범위 밖이므로 이름만 모읍니다.
function linkSymbols(definition) {
  const symbols = new Set();
  if (!isPlainObject(definition)) return symbols;
  const { links, link_slots: slots } = definition;
  if (isPlainObject(links)) {
    for (const [name, url] of Object.entries(links)) if (typeof url === "string") symbols.add(name);
  }
  if (isPlainObject(slots)) for (const name of Object.keys(slots)) symbols.add(name);
  return symbols;
}

// 공개 목록 항목의 hocon 값으로 R01 definitions에서 정의를 찾습니다. 없으면 undefined입니다.
export function lookupDefinition(network, definitions) {
  const hocon = isPlainObject(network) ? network.hocon : undefined;
  if (typeof hocon !== "string" || !isPlainObject(definitions) || !hasOwn(definitions, hocon)) return undefined;
  return definitions[hocon];
}

// 공개 목록의 네트워크 항목 하나와 R01의 definitions로 판정 함수 입력을 만듭니다.
// 반환 { input, peerRefs, mcp, localRefs }
//   input      판정 함수에 그대로 넣을 명세 입력
//   peerRefs   협력 네트워크 이름과 정의에 적힌 원래 참조 (R03 이름 조회용)
//   mcp        MCP 서버 참조 (R02 입력 칸 밖, 뒤 작업용)
//   localRefs  전개 안 된 로컬 참조 원문 (resolved = false의 근거)
export function toDefinitionInput(network, definitions) {
  const out = { references: [], peers: [], peerRefs: [], mcp: [], localRefs: [] };
  const agents = [];
  const tools = [];
  let code = false;

  const front = isPlainObject(network) ? asName(network.front_man) : malformed(network);
  const hocon = isPlainObject(network) ? network.hocon : undefined;
  const found =
    typeof hocon === "string" && isPlainObject(definitions) && hasOwn(definitions, hocon);
  const definition = lookupDefinition(network, definitions);

  // 정의를 받지 못했으면 전개 여부를 확인할 수 없으므로 resolved = false입니다.
  let resolved = found && !findsUnresolved(definition);

  const entries = isPlainObject(definition) && Array.isArray(definition.tools) ? definition.tools : [];
  if (found && !(isPlainObject(definition) && Array.isArray(definition.tools))) {
    // tools 배열이 없는 정의는 에이전트를 하나도 옮길 수 없습니다. 표시를 넣어 판정 함수가 거절하게 합니다.
    agents.push(malformed(isPlainObject(definition) ? definition.tools : definition));
  }

  for (const entry of entries) {
    if (!isPlainObject(entry)) {
      agents.push(malformed(entry));
      continue;
    }
    if (hasOwn(entry, "class")) code = true;
    (isToolEntry(entry) ? tools : agents).push(asName(entry.name));

    if (hasOwn(entry, "tools")) {
      if (Array.isArray(entry.tools)) {
        for (const reference of entry.tools) classifyReference(reference, out);
      } else {
        out.references.push(malformed(entry.tools));
      }
    }
  }

  if (out.localRefs.length > 0) resolved = false;

  // 선언된 심볼은 내부 참조가 아니므로 references에서 뺍니다. 이름 규칙에 어긋나면 남겨 거절합니다.
  const symbols = linkSymbols(definition);
  const declared = new Set([...agents, ...tools]);
  const references = out.references.filter(
    (name) => declared.has(name) || !symbols.has(name) || !NAME_PATTERN.test(name),
  );

  return {
    input: {
      front,
      agents,
      tools,
      references,
      peers: out.peers,
      resolved,
      code,
    },
    peerRefs: out.peerRefs,
    mcp: out.mcp,
    localRefs: out.localRefs,
  };
}

// R01 결과 전체를 네트워크마다 변환합니다. R01이 배포 오류({ state: "INVALID" })면 빈 배열입니다.
// 반환 [{ name, hocon, front_man, definition, input, peerRefs, mcp, localRefs }]
//   definition은 R01이 넘긴 정의 그대로(복사하지 않음)이며 스키마 검증에 씁니다.
export function fromPublicList(result, definitions) {
  if (!isPlainObject(result) || !Array.isArray(result.networks)) return [];
  return result.networks.map((network) => ({
    name: isPlainObject(network) ? network.name : undefined,
    hocon: isPlainObject(network) ? network.hocon : undefined,
    front_man: isPlainObject(network) ? network.front_man : undefined,
    definition: lookupDefinition(network, definitions),
    ...toDefinitionInput(network, definitions),
  }));
}
