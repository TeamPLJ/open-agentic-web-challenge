# P02 · Weave에서 공개 조회 도구 선택

[이슈 #24](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/24) · [D06 #11](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/11) · [기존 입출력](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/bc3298ab6552bd2d67c4aa9ea7112180ce40bb22/docs/service-design/current/작업별/P02.md) · [용어집](../../../GLOSSARY.md#조사-계획)

기존 예시에서는 D06이 조회 도구 이름을 먼저 정하고 P02가 그 이름으로 인자를 만들었다. 이 변경에서는 Planner가 조사할 대상과 목적을 정하고, 방문자의 브라우저에서 실행하는 Weave 에이전트가 공개 정의를 바탕으로 조회 방법을 제안한다. 후속 조사 여부는 결과를 받은 Planner가 정한다.

## 계정과 사진 한 건

| 단계 | 계정 demo | 사진 17번 |
|---|---|---|
| D06에 들어온 단서 | `ACCOUNT` | `URL` 또는 같은 사건의 후보 참조 |
| D06이 반환하는 공개 조회 계획 | `{ site: "SOCIAL", purpose: "ACCOUNT", alias: "demo", remaining: 3 }` | `{ site: "SOCIAL", purpose: "PUBLIC", service: "PHOTO", postId: "17", remaining: 3 }` |
| 공개 에이전트에 전달할 대상 | `{ alias: "demo" }` | `{ service: "PHOTO", postId: "17" }` |
| P02가 검사한 제안의 예 | `{ action: "lookup_profile", args: { alias: "demo" } }` | `{ action: "get_post_public", args: { service: "PHOTO", postId: "17" } }` |

D06의 함수명과 입력, 권한·한도·후보 검사, `REPLAN`·`OVER_BUDGET`은 유지한다. D06은 입력에 없는 계정명이나 글 번호를 만들어 내지 않는다. 대상이 빠진 계획은 P02가 모델에 보내기 전에 멈춘다. 기기 안에서 처리하는 과거 대조 `match_past`는 이 흐름에 들어오지 않는다.

## 브라우저에서 연결하는 순서

1. R02·R03은 사용자 동의와 출처를 먼저 확인하고 공개 정의의 진입점과 인자 형식을 검증한다. [social.network.json](social.network.json)은 로컬 시험용 정의다. 로컬 공개 경로와 MCP 서버는 [P04](../social-mcp/README.md)에서 확인한다.
2. 호출자는 `selectSocialTool(plan, runtime)`에 D06의 공개 조회 계획과 아래 실행 문맥을 제공한다. 탭이 가진 원본 권한과 현재 대상을 같은 조사 요청에 묶는다.
3. P02는 출처를 확인한 도구 주소와 선언된 목록을 검사한다. 공개 목록과 실제 발견·허용한 도구가 겹치는 범위만 제공한다. 지문 제출, 보호 등록, 해지, 신고는 포함하지 않는다.
4. R05의 `propose`는 지시문·공개 대상·도구 이름만 받아 해당 도구의 검증된 스키마로 모델에 제안을 요청한다. 모델에게 위임 원본, 사건 번호, 로그인 정보, 잔여 횟수나 진술을 보내지 않는다. 실행할 수 없는 경우 `null`로 거절할 수 있다.
5. P02는 응답의 도구·인자를 이번 호출의 원래 대상과 대조한다. R07·R08은 성공한 `action`과 `args`를 다시 검사하고 실행 직전 권한과 한도를 확인한다. P02는 MCP를 직접 호출하거나 횟수를 차감하지 않는다.

| runtime 필드 | 호출자가 제공할 값 |
|---|---|
| `agent` | 검증한 네트워크의 SocialAgent 한 개. 예시 파일의 `tools[0]` |
| `mcpUrl` | 신뢰한 사이트 설정에서 얻은 정확한 주소. 예시 파일은 로컬 4311 포트를 사용한다. |
| `available` | 해당 주소에서 발견하고 이번 위임이 허용하는 도구 이름 목록 |
| `current()` | 현재 사건·사이트·계정·세션·목적·대상에 대한 유효 여부. 제안 전과 응답 후 다시 읽는다. |
| `propose(request)` | R05가 주입하는 비동기 함수. `{ instructions, target, tools }`를 받아 제안 한 건 또는 `null`을 반환한다. |

## 중단과 오류

| 반환값 | 호출자가 구분할 상황 |
|---|---|
| `INVALID_INPUT` | 대상 누락·혼합, 잘못된 번호, 이전 action 형식 등. 입력을 보완한다. |
| `DENIED` | 권한이 없거나 도중에 철회됐다. |
| `OVER_BUDGET` | 이번 계획의 남은 횟수가 없다. |
| `UNSUPPORTED` | `reason`이 DEFINITION이면 정의·주소 불일치, NO_TOOL이면 현재 목적에 맞는 도구가 없어 모델 요청 전 중단, NO_PROPOSAL이면 에이전트가 제안을 보류했다. |
| `MODEL_FAILED` | 제안을 요청하다 오류가 났다. 모델의 원시 오류 문구는 반환하지 않는다. |
| `INVALID_PROPOSAL` | 대상 교체, 추가 인자, 쓰기 도구 등 허용 밖의 제안이다. |

호출자는 위 중단을 실제 조회 결과와 구분한다. 형식 오류만으로 출처를 시도한 것으로 기록하지 않는다. P04의 `EMPTY`는 실제로 조회했으나 공개 결과가 없는 경우다. D07의 재계획 규칙과 D08의 후보 처리 정책은 바꾸지 않았다.

## 연결 전 확인할 사항

- [P03](../video-agent/README.md)도 D06의 VIDEO 계획에서 `purpose`와 대상을 받는다. R05·R07·R08의 실제 모델 및 도구 연결은 별도 작업이다.
- 브라우저에서 주소를 바꿀 때는 신뢰한 설정과 공개 정의를 함께 맞춘다. 상대 응답에서 받은 주소로 허용 목록을 만들지 않는다.
- [기존 사례 5건](index.test.ts)의 입력은 `solve`로만 재현한다. 원본 4번은 계정 조회에 이전 게시물 필드가 남아 있어도 별명만 사용한다. 실제 흐름은 `selectSocialTool`을 사용하며 두 대상이 섞인 요청은 거절한다.
- Node.js 24에서 저장소 루트의 `node --test src/platform/social-agent/index.test.ts`로 실행한다. 공개 JSON과 D06 코드를 읽고 모의 제안을 주입한다. 실제 모델·서버 호출이나 배포 검사 결과는 포함하지 않는다.
