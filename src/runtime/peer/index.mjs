// R03 진입점: "동의한 곳의, 요청한 이름과 똑같은 네트워크인가요?"
// 브라우저에서 import할 수 있게 Node 전용 API를 쓰지 않습니다.
// 입출력 형식과 reason 코드, 뒤 티켓이 검사를 붙일 자리는 README.md에 적었습니다.

import { checkDefinitionAddress } from "./address.mjs";
import { checkDefinition } from "./definition.mjs";
import { requestWithoutRedirect } from "./redirect.mjs";

const invalid = (reason) => ({ result: { state: "INVALID" }, reason });
const stop = (reason) => ({ result: { state: "STOP", calls: 0 }, reason });

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isFilled = (value) => typeof value === "string" && value.trim() !== "";
// 경로나 끝 슬래시가 없는 출처 문자열만 받습니다. 예: "https://social.example"
const isOrigin = (value) => isFilled(value) && URL.canParse(value) && new URL(value).origin === value;

const isNetwork = (value) =>
  isObject(value) && [value.name, value.front_man, value.hocon].every(isFilled);

const isInput = (input) =>
  isObject(input) &&
  Array.isArray(input.networks) &&
  input.networks.every(isNetwork) &&
  isFilled(input.requested) &&
  typeof input.consent === "boolean" &&
  typeof input.cookies === "boolean" &&
  isOrigin(input.origin) &&
  // 빈 approved는 형식 오류가 아니라 "아직 승인 없음"이라 STOP입니다.
  typeof input.approved === "string" &&
  typeof input.redirect === "string";

/**
 * @param {unknown} input 이슈 #30의 입력 객체
 * @param {{ request?: typeof fetch }} [options] 접촉에 쓸 요청 함수. 기본은 fetch입니다.
 */
export async function lookupPeerNetwork(input, options = {}) {
  if (!isInput(input)) return invalid("BAD_INPUT");
  const { networks, requested, consent, cookies, origin, approved } = input;
  if (new Set(networks.map(({ name }) => name)).size !== networks.length) {
    return invalid("DUPLICATE_NAME");
  }

  if (!consent) return stop("NO_CONSENT");
  if (cookies) return stop("COOKIES_REQUESTED");
  if (approved !== origin) return stop("ORIGIN_NOT_APPROVED");

  const network = networks.find(({ name }) => name === requested);
  if (!network) return invalid("NAME_NOT_FOUND");
  const rejected = checkDefinitionAddress(network.hocon, origin);
  if (rejected) return (rejected.state === "STOP" ? stop : invalid)(rejected.reason);
  if (input.redirect !== "") return stop("REDIRECT_REPORTED");
  const url = new URL(network.hocon, `${origin}/`);
  try {
    const { redirected, response } = await requestWithoutRedirect(url, options.request ?? globalThis.fetch);
    if (redirected) return stop("REDIRECT_RESPONSE");
    const refused = await checkDefinition(response);
    if (refused) return (refused.state === "STOP" ? stop : invalid)(refused.reason);
  } catch {
    // 연결·CORS 오류나 본문이 끊긴 경우. 브라우저는 원인을 구별해 주지 않습니다.
    return stop("DEFINITION_FETCH_FAILED");
  }
  return { result: { network: network.name, definition: network.hocon } };
}
