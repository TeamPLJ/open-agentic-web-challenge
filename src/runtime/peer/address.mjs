// 정의 위치(hocon)를 승인한 출처 기준으로 검사합니다. 접촉 전에 문자열만 봅니다.

/**
 * @param {string} hocon 고른 항목의 정의 위치
 * @param {string} origin 승인까지 확인한 출처
 * @returns {{ url: URL } | { state: "STOP" | "INVALID", reason: string }} 통과하면 검사한 주소 url. 요청에는 이 값을 씁니다.
 */
export function checkDefinitionAddress(hocon, origin) {
  // URL 해석기가 읽는 모양으로 맞춘 뒤 접두사를 봅니다. 앞 공백·제어 문자와 탭·개행은 버리고 \는 /입니다.
  const written = hocon.replace(/[\t\n\r]/g, "").replace(/^[\x00-\x20]+/, "").replaceAll("\\", "/");
  if (written.startsWith("//")) return { state: "STOP", reason: "DEFINITION_PROTOCOL_RELATIVE" };
  if (written.startsWith("/")) return { state: "INVALID", reason: "DEFINITION_ROOT_RELATIVE" };
  const base = `${origin}/`;
  if (!URL.canParse(hocon, base)) return { state: "INVALID", reason: "DEFINITION_BAD_URL" };
  const url = new URL(hocon, base);
  if (url.protocol !== "https:") return { state: "STOP", reason: "DEFINITION_NOT_HTTPS" };
  if (url.origin !== origin) return { state: "STOP", reason: "DEFINITION_CROSS_ORIGIN" };
  // 주소에 든 user:pw@는 인증 정보를 싣는 것이라 요청하지 않습니다.
  if (url.username || url.password) return { state: "STOP", reason: "DEFINITION_HAS_CREDENTIALS" };
  return { url };
}
