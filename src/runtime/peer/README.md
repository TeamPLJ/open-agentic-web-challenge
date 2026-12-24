# R03 협력 사이트 동의와 정확한 이름 조회

협력 사이트에 접속하기 전에 동의를 확인하고, 요청한 이름과 정확히 같은 네트워크만 고릅니다.
이슈의 구현 경로 `runtime/peer`를 저장소 구조에 맞춰 `src/runtime/peer`에 두었습니다. 브라우저에서 바로 import합니다.

| 파일 | 역할 |
|---|---|
| `index.mjs` | 진입점 `lookupPeerNetwork(input, options)`와 이유 코드를 함께 주는 `lookupPeerNetworkWithReason` |
| `address.mjs` | 정의 위치 검사 `checkDefinitionAddress(hocon, origin)`. 통과하면 검사한 주소를 돌려줌 |
| `outcome.mjs` | 멈춤·거부 결과를 만드는 `refusal`, `stop`, `invalid` |
| `redirect.mjs` | 리디렉션을 따르지 않는 요청 `requestWithoutRedirect(url, request)`와 안내 문구 `REDIRECT_MESSAGE` |
| `session.mjs` | `createPeerSession()`. 진입점을 감싸 승인 폐기·재동의를 맡고, 멈춘 이유의 영어 문구를 줌 |
| `definition.mjs` | 받은 정의 파일 검사 `checkDefinition(response)` |
| `test/session.test.mjs` | 승인 폐기·재동의·이유 문구 시험. `npm test`에 포함 |
| `test/lookup.test.mjs` | 진입점 입출력과 접촉 횟수 시험. `npm test`에 포함 |

## 리디렉션

요청은 `redirect: "manual"`로 보냅니다. 브라우저는 대상 주소를 가린 `opaqueredirect` 응답을 주므로 새 주소를 보여 줄 수 없습니다. 화면에는 `REDIRECT_MESSAGE`를 그대로 보이고, 입력의 `redirect` 값도 보여 주지 않습니다.

## 진입점

```js
const output = await lookupPeerNetwork(input, { request });
const { result, reason } = await lookupPeerNetworkWithReason(input, { request }); // 이유 코드가 필요할 때
```

- `input`: `{ networks: [{ name, front_man, hocon }], requested, consent, cookies, origin, approved, redirect }`
- `options.request`: 접촉에 쓸 `fetch` 모양의 함수 `(url, init) => Promise<Response>`. 시험은 가짜 함수를 넣어 접촉 횟수를 셉니다. 기본은 `fetch`입니다. 접속 전 검사를 모두 통과했을 때만 한 번 부릅니다. 요청이 실패해도 예외를 던지지 않고 `STOP`을 돌려줍니다.
- `lookupPeerNetwork`의 반환값과 `lookupPeerNetworkWithReason`의 `result`: 이슈의 출력 그대로입니다. 성공 `{ network, definition }`, 멈춤 `{ state: "STOP", calls: 0 }`(`calls`는 새 출처 접촉 횟수라, 승인 출처에 요청한 뒤 멈춰도 0), 형식 오류 `{ state: "INVALID" }`. `definition`은 고른 항목의 `hocon` 값 그대로입니다.
- `reason`: 멈추거나 실패한 이유 코드. `lookupPeerNetworkWithReason`만 주며 성공이면 없습니다. 화면 문구(영어)는 아래 `session.mjs`가 붙입니다.

검사는 위에서부터 순서대로 하고, 처음 걸린 것에서 끝냅니다. `REDIRECT_RESPONSE`부터는 요청을 한 번 보낸 뒤의 검사입니다.

| `reason` | `result.state` | 조건 |
|---|---|---|
| `BAD_INPUT` | `INVALID` | 필드가 없거나 형이 다름. `name`·`front_man`·`hocon`·`requested`가 공백. `origin`이 출처 문자열이 아님(경로, 끝 슬래시 포함) |
| `DUPLICATE_NAME` | `INVALID` | `networks`에 같은 이름이 두 번 이상 (대소문자 구분) |
| `NO_CONSENT` | `STOP` | `consent`가 `false` |
| `COOKIES_REQUESTED` | `STOP` | `cookies`가 `true` |
| `ORIGIN_NOT_APPROVED` | `STOP` | `approved`가 `origin`과 문자열로 다름. 빈 문자열 포함 |
| `NAME_NOT_FOUND` | `INVALID` | 이름이 정확히 같은 항목이 없음. 다른 항목으로 대체하지 않음 |
| `DEFINITION_PROTOCOL_RELATIVE` | `STOP` | 정의 위치가 `//`로 시작함. 승인 출처를 가리켜도 멈춤 |
| `DEFINITION_ROOT_RELATIVE` | `INVALID` | 정의 위치가 `/`로 시작함. 출처 루트 기준인지 사이트 폴더 기준인지 애매함 |
| `DEFINITION_BAD_URL` | `INVALID` | 정의 위치를 URL로 해석할 수 없음 |
| `DEFINITION_NOT_HTTPS` | `STOP` | 계산한 주소가 `https`가 아님. loopback 예외 없음 |
| `DEFINITION_CROSS_ORIGIN` | `STOP` | 계산한 주소의 출처(scheme, host, port)가 `origin`과 다름 |
| `DEFINITION_HAS_CREDENTIALS` | `STOP` | 정의 주소에 사용자 이름이나 비밀번호(`user:pw@`)가 있음 |
| `REDIRECT_REPORTED` | `STOP` | 입력 `redirect`가 빈 문자열이 아님. 요청하지 않음 |
| `REDIRECT_RESPONSE` | `STOP` | 정의 주소 요청의 응답이 리디렉션. 같은 출처 안이어도 멈춤. 요청 1회 |
| `DEFINITION_HTTP_ERROR` | `STOP` | 응답 상태가 2xx가 아님. 본문을 읽지 않음 |
| `DEFINITION_NOT_JSON` | `INVALID` | 본문이 JSON이 아님. HOCON 문법(주석, `include` 문 등)도 여기 |
| `DEFINITION_HAS_INCLUDE` | `INVALID` | 어느 깊이든 키가 정확히 `include`인 항목이 있음. 값 속의 단어는 상관없음 |
| `DEFINITION_FETCH_FAILED` | `STOP` | 연결·CORS 오류 또는 본문 읽기 실패 |

정의 위치는 `origin + "/"`를 기준 주소로 WHATWG URL 규칙에 따라 계산합니다. `//`와 `/`는 URL 해석기가 읽는 모양으로 봅니다(앞 공백과 탭·개행은 버리고 `\`는 `/`). 주소 검사는 고른 항목에만 합니다.

## 정의 파일 받기

요청의 init은 `{ redirect: "manual", credentials: "omit", referrerPolicy: "no-referrer" }`뿐입니다. 헤더를 더하지 않아 쿠키, HTTP 인증, 모델 제공자 키가 실리지 않고, 요청한 페이지 주소(Referer)도 보내지 않으며, 이 모듈은 키를 받지도 로그를 남기지도 않습니다.

본문은 `JSON.parse`로만 읽고 어떤 내용도 실행하지 않습니다. 출력은 이슈 형식 그대로라 `definition`은 `hocon` 값이고, **읽은 정의 내용은 돌려주지 않습니다.** 내용을 검증해야 하는 호출자는 `options.request`에서 받은 본문을 잡아 R02(`checkPublicNetworks`)에 넘깁니다. 같은 파일을 다시 받지 않습니다 (`src/desk/executor/public-peer.ts`).

진입점은 상태를 저장하지 않습니다. 승인 폐기와 재동의는 아래 `session.mjs`가 맡습니다.

## 승인 폐기와 재동의 (`session.mjs`)

화면과 다른 모듈은 진입점 대신 이 세션을 씁니다. 세션은 탭 메모리에만 있습니다.

```js
const session = createPeerSession();
session.approve(origin); // 사용자가 동의 화면에서 승인했을 때만
const { result, reason, message } = await session.lookup(input, { request });
session.changeSettings(); // 설정을 바꿨을 때
session.withdrawConsent(); // 동의를 거뒀을 때
```

`input`과 `result`의 형식은 `lookupPeerNetworkWithReason`과 같습니다. 입력의 `consent`·`approved`만으로는 통과하지 못하고, 세션에 살아 있는 승인이 `origin`과 같아야 합니다. 승인은 한 번에 한 출처입니다.

승인은 다음 경우에 폐기하며, `approve`를 다시 부를 때까지 `STOP`입니다. 이전 출처로 돌아가도 되살아나지 않습니다.

| `reason` | 폐기하는 때 |
|---|---|
| `SETTINGS_CHANGED` | `changeSettings()`, 또는 입력의 `cookies`가 `true` |
| `CONSENT_WITHDRAWN` | `withdrawConsent()`, 또는 입력의 `consent`가 `false` |
| `ORIGIN_CHANGED` | 승인한 것과 다른 `origin`으로 조회하거나 다른 출처를 `approve` |

- `consent: false`와 `cookies: true`인 그 호출의 `reason`은 진입점 그대로(`NO_CONSENT`, `COOKIES_REQUESTED`)이고, 위 코드는 그 뒤 호출에 붙습니다.
- 형식 오류(`BAD_INPUT`, `DUPLICATE_NAME`)는 승인을 폐기하지 않습니다. 같은 출처를 다시 `approve`해도 변경이 아닙니다.
- 조회 중에 승인이 폐기되면 요청(`options.request`, 생략하면 `fetch`)을 보내지 않고, 이미 받은 결과도 버리고 `STOP`을 돌려줍니다.
- 늦게 끝난 조회의 결과(`ORIGIN_CHANGED`, `NO_CONSENT`, `COOKIES_REQUESTED`)는 그 조회를 시작한 뒤에 받은 승인을 폐기하지 않습니다.
- `message`는 화면에 그대로 보일 영어 문구입니다. 성공이면 `reason`과 `message`가 없습니다. 뒤 티켓이 `reason`을 더하면 `MESSAGES`에도 문구를 더합니다.

**아직 연결하지 않은 것**: R03 화면이 없어 `message`를 그리는 곳이 없고, 설정 화면과 동의 화면이 위 메서드를 부르지 않습니다.

```sh
node --test "src/runtime/peer/**/*.test.mjs"
```
