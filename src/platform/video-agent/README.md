# P03 · Frame 채널과 영상 한 편의 조회 도구 선택

[이슈 #25](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/25) · [D06 변경 배경](https://github.com/TeamPLJ/open-agentic-web-challenge/pull/72) · [VideoAgent 공개 정의](video.network.json)

사용자가 처음에 demo 채널을 알려 주고 나중에 영상 52번을 지정하면, D06은 두 번째 계획에 영상 위치만 넣는다. 브라우저의 `selectVideoTool(plan, runtime)`은 현재 허용된 도구를 Frame 에이전트에 제시하고, 제안이 같은 대상을 가리키는지 확인한다.

| 단계 | 채널 검색 | 영상 한 편 |
|---|---|---|
| D06 계획 | `{ site: "VIDEO", purpose: "ACCOUNT", alias: "demo", remaining: 3 }` | `{ site: "VIDEO", purpose: "PUBLIC", service: "VIDEO", postId: "52", remaining: 3 }` |
| 제안 요청의 target | `{ alias: "demo" }` | `{ service: "VIDEO", postId: "52" }` |
| 허용되는 제안 예 | `{ action: "lookup_profile", args: { alias: "demo" } }` | `{ action: "get_post_public", args: { service: "VIDEO", postId: "52" } }` |

채널에는 `lookup_profile`, 영상에는 `get_post_public`이 필요하다. 필요한 도구가 없으면 모델을 호출하기 전에 `UNSUPPORTED`와 `NO_TOOL`을 반환한다. 채널명과 영상 위치를 섞거나 시각·피해자 답변을 붙이면 중단한다. 사본 지문 제출과 사칭 보호는 제공하지 않는다. 공개 조회에서 쓰기 작업은 모두 제외한다.

## 연결할 때

- R02·R03이 확인한 VideoAgent와 신뢰하는 Frame 주소를 사용한다. 로컬 정의의 주소는 `http://127.0.0.1:4312/mcp`다. 실제 공개 주소는 배포할 때 설정과 함께 바꾼다.
- [P02의 runtime 필드와 중단 사유](../social-agent/README.md)와 같은 규칙을 쓴다. R05가 제공한 `propose`에는 지시문, 대상, 허용 도구 목록만 넘긴다. `current()`는 이번 사건·세션·권한·대상이 여전히 유효할 때만 참이다.
- R07·R08이 제안과 원래 위임을 다시 대조한다. 실행 직전 한도 확인과 차감, P05의 실제 영상 조회는 별도 단계다. 제안 보류나 실패를 조회 결과 없음으로 표시하지 않는다.

## 시험

저장소 루트에서 Node.js 24로 `node --test src/platform/video-agent/index.test.ts`를 실행한다. [기존 예시 5건](index.test.ts)은 `solve`로만 재현한다. 4번의 이전 별명은 버리고 영상 51번만 반환한다. 5번의 공백 번호에는 기존 기대값 `UNSUPPORTED`를 유지한다.

실제 호출용 함수는 D06의 목적과 대상을 받는다. 예전 action 입력, 두 대상이 섞인 계획, 공백 번호는 `INVALID_INPUT`으로 거절한다. 시험은 실제 D06과 공개 JSON을 사용하고 모델 제안은 모의 함수로 대체한다.
