// R03-04: 받은 정의 파일은 JSON 데이터로만 읽습니다. eval·import 없이 JSON.parse만 씁니다.

/**
 * @param {Response} response 리디렉션이 아닌 정의 파일 응답
 * @returns {Promise<{ state: "STOP" | "INVALID", reason: string } | { body: unknown }>}
 */
export async function checkDefinition(response) {
  // 404·500 같은 응답의 본문은 정의 파일이 아니라 읽지 않습니다.
  if (!response.ok) return { state: "STOP", reason: "DEFINITION_HTTP_ERROR" };
  const text = await response.text();
  // include는 다른 파일을 끌어오는 HOCON 토큰입니다. JSON에서는 키로만 남을 수 있어 모든 깊이의 키를 봅니다.
  let included = false;
  let body;
  try {
    body = JSON.parse(text, (key, value) => {
      included ||= key === "include";
      return value;
    });
  } catch {
    return { state: "INVALID", reason: "DEFINITION_NOT_JSON" };
  }
  if (included) return { state: "INVALID", reason: "DEFINITION_HAS_INCLUDE" };
  return { body };
}
