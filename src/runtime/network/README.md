# R02 네트워크 정의와 내부 참조 검증

명세: [test/fixtures/R02.json](test/fixtures/R02.json) (`sbleeedu1-ai/service-design` 브랜치 `docs/service-design/current/작업별/R02.json` 원본 그대로, 위키 R02 절의 JSON과 같음)
담당 정승희 · 실행 위치 사용자 브라우저 · Node ESM, 외부 패키지 없음

## 입력은 누가 검증하나

| 단계 | 파일 | 하는 일 | 검증 |
|---|---|---|---|
| R01 | `../public` | 매니페스트와 정의를 읽음, `networks` 형식·HTTPS·CORS 확인 | R01 범위만. R02는 이 결과를 믿지 않음 |
| 스키마 검증 | `schema.mjs` | `checkDefinitionSchema(definition, { front })`: 정의 JSON의 지시문·허용 규칙(`allow`)·입출력 스키마·MCP 서술자 모양 | 정의 원본을 검사. 명세 입력 7칸으로 표현할 수 없는 부분 |
| 변환 | `from-public-list.mjs` | `networks` 항목마다 `hocon`으로 정의를 찾아 R02 입력 7칸으로 옮김 | **하지 않음.** 중복·미선언 참조·잘못된 이름도 그대로 옮김 |
| 판정 | `judge.mjs` | `checkNetworkDefinition(input)` (명세 입출력 그대로) | 7칸 전부. 변환 결과든 R03이든 시험 자료든 같은 기준 |

`checkPublicNetworks`는 스키마 검증과 판정을 **모두** 통과해야 `{ start, available }`를 내고, 하나라도 실패하면 `{ state: "INVALID" }`입니다. 변환 함수가 문자열이 아닌 이름이나 알 수 없는 항목을 만나면 지우지 않고 `#malformed:…` 표시로 옮기며, 이 표시는 이름 규칙에 맞지 않아 판정 함수가 반드시 거절합니다.

## 스키마 검증 기준

대회 검사 프로그램(`conformance/check_site.mjs`)의 network 검사를 따릅니다. 검사기가 FAIL로 보는 것과 런타임이 실행할 수 없는 것만 거절하고, 검사기가 WARN으로 보는 것은 `problems`에 기록만 합니다. 검사기를 통과하는 상대 정의를 R02가 더 엄격하게 거절하지 않기 위해서입니다. `problems`에는 위치와 규칙만 남기고 정의 속 값은 남기지 않습니다. 인자 이름도 정의 속 값이라 `properties[1]`처럼 순번으로 적습니다.

| 수준 | 규칙 |
|---|---|
| FAIL | 정의가 `tools` 배열을 가진 객체가 아님 · `instructions`가 문자열이 아님 · 지시문 있는 에이전트가 하나도 없음(검사기 N7) · 진입 에이전트에 지시문 없음(런타임이 모델로 실행함) |
| FAIL | `function`이 객체가 아님 · `function.description`이 문자열이 아님 · `parameters`가 객체가 아니거나 `type`이 `"object"`가 아님 · JSON Schema 모양 오류(`type`·`properties`·`required`·`items`·`enum`·`anyOf`·`oneOf`·`allOf`, 깊이 64 초과) |
| FAIL | `allow`가 객체가 아님 · `sly_data` 규칙이 `true`·`"*"`·그 밖의 잘못된 값(검사기 N11) |
| FAIL | `tools` 목록 안 객체(MCP 서술자)의 `url`이 없거나 http(s)·경로가 아님, 서술자의 `tools`가 문자열 배열이 아님(검사기 N8) |
| WARN | 함수 설명 없음 · 진입점이 아닌 에이전트에 지시문 없음 · `parameters.type` 없음 · `required`에 `properties`에 없는 이름 · 툴박스 도구가 `tools`를 가짐 |

## 변환 규칙 (정의 JSON → R02 입력)

| 칸 | 값 |
|---|---|
| `front` | 공개 목록의 `front_man` 그대로 |
| `agents` | 정의 `tools[]` 항목 중 `class`·`toolbox`가 없는 것의 `name` (검사기와 같은 분류, 순서·중복 그대로) |
| `tools` | 정의 `tools[]` 항목 중 `class`(코드 도구)나 `toolbox`(툴박스 도구)가 있는 것의 `name` |
| `references` | 모든 항목의 `tools` 목록에 적힌 내부 이름 (순서·중복 그대로). 정의의 `links`(이름 → 주소)나 `link_slots`에 선언한 심볼은 해석하지 않고 뺍니다 |
| `peers` | `"/이름"` 참조와 `https://…/이름` 참조의 네트워크 이름. MCP 주소는 제외(경로가 비었거나 경로에 `mcp` 조각이 있음, 주소에 `//mcp.`나 `.mcp.`가 있음) |
| `resolved` | 정의가 있고, 어디에도 `${`·파일을 가리키는 include·`llm_info_file`·`toolbox_info_file`·도구 목록의 서버 파일 경로(`/a/b.hocon`)·어디에 있든 `file:` 주소 값이 없으면 `true` |
| `code` | `tools[]` 항목 중 하나라도 `class`가 있으면 `true` |

`networks`는 입력에 넣지 않습니다. R03의 `network`, `definition`은 자리만 남겼습니다(`from-public-list.mjs` 머리말).

## 판정 규칙

정확히 `resolved === true`, `code === false` · 에이전트·도구·참조 이름은 Neuro SAN 이름 규칙(`NAME_PATTERN`) · 협력 사이트 이름은 대회 네트워크 이름 규칙(`PEER_NAME_PATTERN`, `.` 허용, `.json`·`.hocon`으로 끝나면 거절) · 에이전트 1개 이상 · 에이전트·도구 이름 전체에서 중복 없음 · `front`는 에이전트 · `references`는 모두 선언된 에이전트나 도구. 통과하면 `{ start, available }`(협력 사이트는 처음 나온 순서로 한 번씩), 아니면 `{ state: "INVALID" }`.

`checkPublicNetworks`는 통과에 영향이 없는 경고도 `problems`에 `{ level: "WARN", rule, path }`로 덧붙입니다: `front.not_first`(`front_man`이 정의의 첫 항목이 아님) · `peer.same_site`(`/이름` 형식) · `peer.duplicate`(같은 협력 사이트 이름이 다시 나옴).

`checkPublicNetworks`는 거절 사유를 `problems`에 `{ level: "FAIL", rule, path }`로 덧붙입니다. 처음 어긴 규칙 하나이며 위치는 입력 7칸 기준입니다. 규칙: `input.shape` · `definition.unresolved` · `definition.code` · `name.format` · `agents.empty` · `name.duplicate` · `front.not_agent` · `reference.undeclared`.

## 파일

- `judge.mjs`, `from-public-list.mjs`, `schema.mjs`, `index.mjs`: 브라우저와 Node 공용, import는 같은 폴더 파일만
- `site.mjs`: Node 전용 연결 코드. `checkSitePublicList(url)` → `checkPublicNetworks(result, definitions)`. R01 `index.mjs`가 `node:url`을 가져와 브라우저에서 import되지 않습니다. 실행: `node src/runtime/network/site.mjs <HTTPS 주소> [--origin <다른 출처>]`. 표준 출력은 네트워크별 명세 출력만이고, 거절 사유와 경고는 `<네트워크> <FAIL|WARN> <규칙> <위치>` 줄로 표준 오류에 냅니다. R01 문제 기록의 `detail`(fetch 오류 문장)은 주소 속 계정 정보가 실릴 수 있어 내지 않습니다
- `network.test.ts`: 저장소의 `npm test`가 `test/*.test.mjs`를 함께 돌리게 하는 진입 파일

## 시험

```
node --test "src/runtime/network/test/*.test.mjs"
```

브라우저: 저장소 루트를 정적 서버로 띄우고 `src/runtime/network/test/browser.html`을 엽니다.

`test/platform.test.mjs`는 저장소에 있는 실제 정의 `social.network.json`, `video.network.json`을 읽어 판정합니다. DESK는 가상 정의로 시험합니다. 저장소에는 `desk.network.json`이 아직 없습니다(R01은 DESK 매니페스트만 있음).

`test/connection.test.mjs`는 R01 → R02 → 다음 단계 연결을 가짜 응답으로 확인합니다. R05는 만들지 않았고, `start`가 있을 때만 모델을 부르는 가짜 다음 단계를 씁니다.

대회 검사기 `conformance/check_site.mjs`는 이 저장소에 없어 R02 판정과 직접 비교하지 않았습니다. 위 규칙과 아래 항목의 검사기 동작은 문서·소스 조사에 근거한 것이며 실행 결과가 아닙니다.

## 정해야 할 것

1. Neuro SAN은 `tools[0]`을 front man으로 봅니다. `front_man`과 첫 항목이 달라도 거절하지 않고 경고만 남깁니다.
2. `llm_config.class`는 실행 코드로 세지 않고, `commondefs`가 남아 있어도 미전개로 보지 않습니다.
3. `available`은 정의에 적힌 협력 사이트 전부입니다. 실제 지원 여부는 R03 연결 뒤 걸러야 합니다.
4. `peers`에 같은 이름이 여러 번 오면 한 번씩만 내고 경고와 함께 통과시킵니다.
5. links.json에만 있고 정의의 `links`·`link_slots`에 선언하지 않은 심볼은 선언되지 않은 참조로 거절합니다. 받으려면 R01이 links.json을 함께 넘겨야 합니다. 통과한 심볼도 주소를 해석하지 않아 `available`에는 들어가지 않습니다.
6. 사이트 동작: 검사기는 `website_<이름>`, `action:<이름>`, `site_action:<이름>`, `site_action_<이름>`과 매니페스트가 선언한 이름을 받습니다. R02는 지금 이를 선언되지 않은 참조로 보고 거절합니다.
7. `lookup_profile` 같은 플랫폼 도구를 정의에 어떻게 적을지: 툴박스 도구(`toolbox`)로 적으면 `tools`에 들어가고, MCP 서술자로 적으면 `tools`·`references` 밖에서 처리됩니다. 시험은 두 모양 모두 통과합니다.
8. 진입 에이전트에 지시문이 없으면 거절합니다. 검사기는 지시문 있는 에이전트가 하나라도 있으면 통과시키므로 이 항목만 검사기보다 엄격합니다.
