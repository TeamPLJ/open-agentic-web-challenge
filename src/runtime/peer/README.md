# R03 협력 사이트 동의와 정확한 이름 조회

협력 사이트에 접속하기 전에 동의를 확인하고, 요청한 이름과 정확히 같은 네트워크만 고릅니다.
이슈의 구현 경로 `runtime/peer`를 저장소 구조에 맞춰 `src/runtime/peer`에 두었습니다. 브라우저에서 바로 import합니다.

| 파일 | 역할 |
|---|---|
| `index.mjs` | 진입점 `lookupPeerNetwork(input, options)` |
| `session.mjs` | `createPeerSession()`. 진입점을 감싸 승인 폐기·재동의를 맡고, 멈춘 이유의 영어 문구를 줌 |
| `test/session.test.mjs` | 승인 폐기·재동의·이유 문구 시험. `npm test`에 포함 |
| `test/lookup.test.mjs` | 진입점 입출력과 접촉 횟수 시험. `npm test`에 포함 |

## 진입점

```js
const { result, reason } = await lookupPeerNetwork(input, { request });
```

- `input`: `{ networks: [{ name, front_man, hocon }], requested, consent, cookies, origin, approved, redirect }`
- `options.request`: 접촉에 쓸 `fetch` 모양의 함수 `(url, init) => Promise<Response>`. 시험은 가짜 함수를 넣어 접촉 횟수를 셉니다. 지금은 어떤 입력에도 호출하지 않습니다.
- `result`: 이슈의 출력 그대로입니다. 성공 `{ network, definition }`, 멈춤 `{ state: "STOP", calls: 0 }`, 형식 오류 `{ state: "INVALID" }`. `definition`은 고른 항목의 `hocon` 값 그대로입니다.
- `reason`: 멈추거나 실패한 이유 코드. 성공이면 없습니다. 화면 문구(영어)는 표시하는 쪽에서 정합니다.

검사는 위에서부터 순서대로 하고, 처음 걸린 것에서 끝냅니다.

| `reason` | `result.state` | 조건 |
|---|---|---|
| `BAD_INPUT` | `INVALID` | 필드가 없거나 형이 다름. `name`·`front_man`·`hocon`·`requested`가 공백. `origin`이 출처 문자열이 아님(경로, 끝 슬래시 포함) |
| `DUPLICATE_NAME` | `INVALID` | `networks`에 같은 이름이 두 번 이상 (대소문자 구분) |
| `NO_CONSENT` | `STOP` | `consent`가 `false` |
| `COOKIES_REQUESTED` | `STOP` | `cookies`가 `true` |
| `ORIGIN_NOT_APPROVED` | `STOP` | `approved`가 `origin`과 문자열로 다름. 빈 문자열 포함 |
| `NAME_NOT_FOUND` | `INVALID` | 이름이 정확히 같은 항목이 없음. 다른 항목으로 대체하지 않음 |

## 뒤 티켓이 붙일 자리

- 주소 검사(R03-02): 이름을 고른 뒤, 성공을 돌려주기 전에 `network.hocon`을 `origin` 기준으로 검사합니다.
- 리디렉션과 정의 파일 받기(R03-03·04): 입력 `redirect` 검사와 `options.request` 호출은 주소 검사 뒤에 둡니다. **지금은 `redirect` 값을 형만 보고 STOP으로 만들지 않습니다.**
- 승인 폐기와 재동의(R03-05): 진입점은 상태를 저장하지 않습니다. 아래 `session.mjs`가 맡습니다.

## 승인 폐기와 재동의 (`session.mjs`)

화면과 다른 모듈은 진입점 대신 이 세션을 씁니다. 세션은 탭 메모리에만 있습니다.

```js
const session = createPeerSession();
session.approve(origin); // 사용자가 동의 화면에서 승인했을 때만
const { result, reason, message } = await session.lookup(input, { request });
session.changeSettings(); // 설정을 바꿨을 때
session.withdrawConsent(); // 동의를 거뒀을 때
```

`input`과 `result`의 형식은 진입점과 같습니다. 입력의 `consent`·`approved`만으로는 통과하지 못하고, 세션에 살아 있는 승인이 `origin`과 같아야 합니다. 승인은 한 번에 한 출처입니다.

승인은 다음 경우에 폐기하며, `approve`를 다시 부를 때까지 `STOP`입니다. 이전 출처로 돌아가도 되살아나지 않습니다.

| `reason` | 폐기하는 때 |
|---|---|
| `SETTINGS_CHANGED` | `changeSettings()`, 또는 입력의 `cookies`가 `true` |
| `CONSENT_WITHDRAWN` | `withdrawConsent()`, 또는 입력의 `consent`가 `false` |
| `ORIGIN_CHANGED` | 승인한 것과 다른 `origin`으로 조회하거나 다른 출처를 `approve` |

- `consent: false`와 `cookies: true`인 그 호출의 `reason`은 진입점 그대로(`NO_CONSENT`, `COOKIES_REQUESTED`)이고, 위 코드는 그 뒤 호출에 붙습니다.
- 형식 오류(`BAD_INPUT`, `DUPLICATE_NAME`)는 승인을 폐기하지 않습니다. 같은 출처를 다시 `approve`해도 변경이 아닙니다.
- 조회 중에 승인이 폐기되면 `options.request`를 보내지 않고, 이미 받은 결과도 버리고 `STOP`을 돌려줍니다.
- `message`는 화면에 그대로 보일 영어 문구입니다. 성공이면 `reason`과 `message`가 없습니다. 뒤 티켓이 `reason`을 더하면 `MESSAGES`에도 문구를 더합니다.

**아직 연결하지 않은 것**: R03 화면이 없어 `message`를 그리는 곳이 없고, 설정 화면과 동의 화면이 위 메서드를 부르지 않습니다.

```sh
node --test "src/runtime/peer/**/*.test.mjs"
```
