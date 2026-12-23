// R02 판정 함수: "선언된 위임만 존재하나요?"
//
// 입력  { front, agents, tools, references, peers, resolved, code }   (명세 exampleTypes.input)
// 출력  성공 → { start, available }                                    (진입점과 협력 사이트)
//       실패 → { state: "INVALID" }                                     (정의 거절)
//
// 이 함수는 순수 함수입니다. 같은 폴더의 objects.mjs만 가져오고, 네트워크 호출·모델 호출·저장·로그 출력을 하지 않습니다.
// 입력은 누가 만들었든(R01 변환 결과, R03, 시험 자료) 신뢰하지 않고 이 함수가 모두 검증합니다.
// 명세에 함수 이름이 정해져 있지 않아 담당자가 checkNetworkDefinition으로 정했습니다.

import { isPlainObject } from "./objects.mjs";

export const INPUT_FIELDS = Object.freeze([
  "front",
  "agents",
  "tools",
  "references",
  "peers",
  "resolved",
  "code",
]);

// Neuro SAN HOCON 규칙: 이름은 영문자·숫자이고 "-"나 "_"로만 단어를 나눕니다. 공백과 다른 문장부호는 안 됩니다.
export const NAME_PATTERN = /^[A-Za-z0-9]+(?:[-_]+[A-Za-z0-9]+)*$/;

// 협력 사이트 이름은 주소에 쓰는 공개 네트워크 이름이라 대회 규칙대로 "."도 받습니다.
// ".."처럼 점으로 시작하는 이름과 정의 파일 이름(.json, .hocon)은 네트워크 이름이 아니므로 거절합니다.
const PEER_NAME_PATTERN = /^(?!.*\.(?:json|hocon)$)[A-Za-z0-9_-][A-Za-z0-9._-]*$/i;

// 사이트 동작 이름 형식은 명세에 없어 허용하지 않습니다. 대회 검사기가 받는 접두사는 따로 사유를 냅니다.
const SITE_ACTION_PATTERN = /^(?:website_|action:|site_action[:_])/;

// 선언한 에이전트·도구가 아닌 참조에만 씁니다.
const referenceRule = (name, otherwise) =>
  typeof name === "string" && SITE_ACTION_PATTERN.test(name) ? "reference.site_action" : otherwise;

const isName = (value) => typeof value === "string" && NAME_PATTERN.test(value);

const isPeerName = (value) => typeof value === "string" && PEER_NAME_PATTERN.test(value);

// 처음 어긴 규칙과 위치를 돌려주고, 모두 지키면 null입니다.
// 위치는 입력 7칸 안의 자리(input.agents[2] 등)이며 값은 담지 않습니다.
export function findRejection(input) {
  const reject = (rule, path) => ({ rule, path });
  if (!isPlainObject(input)) return reject("input.shape", "input");

  const { front, agents, tools, references, peers, resolved, code } = input;

  // 1. 정의 전개와 실행 코드: 정확히 resolved === true, code === false 일 때만 통과합니다.
  //    "true" 같은 문자열이나 빠진 값은 확인하지 못한 것으로 보고 거절합니다.
  if (resolved !== true) return reject("definition.unresolved", "input.resolved");
  if (code !== false) return reject("definition.code", "input.code");

  // 2. 형식: 모든 이름 칸은 이름 규칙에 맞는 문자열이어야 합니다. 기본값으로 채우지 않습니다.
  if (!isName(front)) return reject("name.format", "input.front");
  for (const [field, list, accepts] of [
    ["agents", agents, isName],
    ["tools", tools, isName],
    ["references", references, isName],
    ["peers", peers, isPeerName],
  ]) {
    if (!Array.isArray(list)) return reject("input.shape", `input.${field}`);
    const index = list.findIndex((value) => !accepts(value));
    if (index !== -1) {
      const rule = field === "references" ? referenceRule(list[index], "name.format") : "name.format";
      return reject(rule, `input.${field}[${index}]`);
    }
  }
  if (agents.length === 0) return reject("agents.empty", "input.agents");

  // 3. 고유 이름: 에이전트끼리, 도구끼리, 에이전트와 도구 사이에 같은 이름이 있으면 거절합니다.
  //    중복을 지우고 진행하지 않습니다.
  const declared = new Set();
  for (const [field, list] of [["agents", agents], ["tools", tools]]) {
    for (const [index, name] of list.entries()) {
      if (declared.has(name)) return reject("name.duplicate", `input.${field}[${index}]`);
      declared.add(name);
    }
  }

  // 4. 진입점: front는 도구가 아니라 선언된 에이전트여야 합니다.
  if (!agents.includes(front)) return reject("front.not_agent", "input.front");

  // 5. 선언된 위임만: 정의 안에서 부르는 이름은 모두 선언된 에이전트나 도구여야 합니다.
  //    같은 이름을 여러 에이전트가 부르는 것은 정상입니다.
  const unknown = references.findIndex((name) => !declared.has(name));
  if (unknown !== -1) {
    return reject(referenceRule(references[unknown], "reference.undeclared"), `input.references[${unknown}]`);
  }

  return null;
}

export function checkNetworkDefinition(input) {
  if (findRejection(input) !== null) return { state: "INVALID" };

  // 협력 사이트는 여러 에이전트가 같은 곳을 부를 수 있어 처음 나온 순서대로 한 번씩만 냅니다.
  // 명세의 두 필드만 새 값으로 만들어 넘깁니다. 입력에 섞여 온 다른 값은 내보내지 않습니다.
  return { start: input.front, available: [...new Set(input.peers)] };
}
