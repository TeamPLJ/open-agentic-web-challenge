// R03-03: 정의 파일 요청은 리디렉션을 따르지 않습니다. 같은 출처 안이어도 멈춥니다.

// reason이 REDIRECT_REPORTED·REDIRECT_RESPONSE일 때 화면에 보일 문구.
export const REDIRECT_MESSAGE =
  "Stopped because a redirect occurred. The destination address cannot be seen in this browser.";

const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

/**
 * @param {URL} url 주소 검사를 통과한 정의 파일 주소
 * @param {typeof fetch} request
 * @returns {Promise<{ redirected: true } | { redirected: false, response: Response }>}
 */
export async function requestWithoutRedirect(url, request) {
  const response = await request(url, { redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer" });
  // 브라우저는 상태 0의 opaqueredirect를, Node는 3xx를 그대로 줍니다.
  const redirected =
    response.type === "opaqueredirect" || response.redirected || REDIRECT_STATUSES.includes(response.status);
  return redirected ? { redirected: true } : { redirected: false, response };
}
