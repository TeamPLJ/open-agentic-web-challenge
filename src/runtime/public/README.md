# R01 공개 파일 게시와 브라우저 접근

사이트가 공개한 `agent-manifest.json`과 네트워크 정의를 다른 출처에서 읽을 수 있는지 검사합니다.
읽을 수 있으면 공개 목록 `{ networks: [{ name, front_man, hocon }] }`를, 아니면 `{ state: "INVALID" }`를 반환합니다.
명세의 구현 경로 `runtime/public`을 저장소 구조에 맞춰 `src/runtime/public`에 두었습니다.

| 파일 | 역할 |
|---|---|
| `judge.mjs` | 판정 함수 `checkPublicList(input)`. 네트워크·파일·로그에 접근하지 않는 순수 함수 |
| `probe.mjs` | 검사 모듈 `probeSite(url, options)`. 공개 GET으로 `networks`, `https`, `cors`를 계산 |
| `index.mjs` | `checkSitePublicList(url, options)`와 명령줄 진입점. `{ result, problems, definitions, links, warnings }`를 반환 |
| `site/desk/agent-manifest.json`, `site/desk/desk.network.json` | 제출 사이트(DESK)가 정적 호스팅에 올릴 매니페스트와 네트워크 정의 |
| `site/desk/_headers` | 정적 호스팅용 CORS 헤더 예시 |

`result`가 명세의 출력입니다. `definitions`는 읽은 정의 JSON을 `hocon` 값별로 모은 내부 값이며, 원격 정의를 내려받지 않는 R02에 넘깁니다.

`links`는 매니페스트 옆 `links.json`의 `networks`(네트워크 이름 → 심볼 → 주소)이며 R02에 함께 넘깁니다. 선택 파일이라 없으면 빈 값이고, 읽지 못하거나 `networks` 객체가 없으면 빈 값과 `warnings`만 남깁니다. 키가 들어 있으면 다른 공개 파일처럼 INVALID입니다.

```sh
node src/runtime/public/index.mjs https://<사이트> [--origin https://<데스크 출처>]
node --test "src/runtime/public/test/*.test.mjs"
```

## 협력 사이트의 공개 파일

`SOCIAL`과 `VIDEO`의 매니페스트와 네트워크 정의는 여기 두지 않습니다. `src/platform/server/mcp.ts`가 각 사이트의 `agent-manifest.json`과 `social.network.json`·`video.network.json`을 CORS 헤더와 함께 내보냅니다. 그 매니페스트에는 `allowed_peers`·`peer_policy`가 없으며, 공식 검사에 문제가 없는지는 배포 후 확인합니다.

## 입력은 누가 검증하나

판정 함수가 입력 전체를 검증합니다.

- `https`와 `cors`는 정확히 `true`여야 합니다.
- `networks`는 1~20개이고 `name`이 겹치지 않아야 합니다.
- `name`, `front_man`, `hocon`은 공백이 아닌 문자열이어야 합니다. 빠진 값을 기본값으로 채우지 않습니다.

명세 예시의 `https`와 `cors`는 독립 시험용 가상 입력입니다. 실제 사이트를 검사할 때는 검사 모듈이 직접 계산합니다.

- `https`: 매니페스트와 각 정의의 모든 주소가 리디렉션 단계까지 https인가
- `cors`: 쿠키 없이 끝까지 읽을 수 있는가. 단계마다 `Access-Control-Allow-Origin`이 `*`이거나 요청 출처와 같고, 마지막 응답이 2xx이며 JSON이어야 합니다.

받은 파일은 `JSON.parse`만 하고 실행하지 않습니다. 공개 파일에 모델 제공자 키나 Bearer 토큰이 있으면 INVALID이며, 찾은 키와 주소의 쿼리는 기록하지 않습니다.

## 명세에 없어 담당자가 정한 것

- 함수 이름
- 빈 `networks`는 INVALID
- 중복은 `name`만 비교하고 대소문자를 구분
- 404, 401, JSON이 아닌 응답은 `cors: false`로 계산
- 공개 목록에는 명세의 세 필드만 복사

## 매니페스트 키

대회 규격(`cognizant-ai-labs/agentic-web`의 `docs/worldwide_agentic_web_mvp_spec.md`와 `conformance/README.md`)을 기준으로 했습니다.

| R01 명세 | 규격의 키 |
|---|---|
| 선택 라우터 | 검증된 공개 제공자 주소가 있을 때만 `llm_router.byok_router`에 안내 |
| 상대 정책 | `allowed_peers` 또는 `peer_policy` |
| 모델 | 매니페스트 키가 없음. 네트워크 정의의 `model_name`에 둠 |

`desk.network.json`의 진입점은 `Intake`이고 내부 에이전트는 `Planner`, `Drafter`, `Normalizer`입니다(R02 명세의 구성). `Planner`가 두 협력 네트워크를 부릅니다. 아래 값은 통합 단계에서 정합니다.

- 협력 사이트 주소: `https://social.example`, `https://video.example` (매니페스트의 `allowed_peers`와 `desk.network.json`의 협력 네트워크 URL). 배포할 때는 이 두 파일과 `src/desk/address/check-address.ts`의 `ALLOWED`를 함께 바꿉니다. 데스크의 주소 확인(D04), 승인(D12), 전송(R09)이 이 표를 씁니다. 셋이 다르면 `npm test`가 실패합니다
- 방문자가 확인한 외부 제공자에 직접 연결합니다. 공개 기본 라우터와 공용 키는 제공하지 않습니다.
- `model_name`: 추론 제공자가 정해지지 않아 적지 않았습니다.

## 시험

63개를 실행합니다. 명세 시험 5개는 `R01.json`의 `tests`를 그대로 옮겼고, 나머지는 새 반례와 인계 규칙, 가짜 HTTP 응답을 쓰는 검사 모듈 시험입니다.
저장소의 `npm test`는 `*.test.ts`만 찾으므로 이 시험은 CI에서 실행되지 않습니다. 위 명령으로 따로 실행합니다.

## 아직 확인하지 못한 것

- 실제 사이트 게시와 응답 헤더, `node conformance/check_site.mjs <주소>` 통과
- 데스크 탭에서 직접 읽기. 검사 모듈은 Node 기준이며, 브라우저는 `redirect: "manual"` 응답의 헤더를 보여 주지 않아 리디렉션이 있는 주소를 실패로 처리합니다.
- `src/platform`의 로컬 서버(`http://127.0.0.1`) 검사. https가 아니므로 INVALID입니다.
- 우리 사이트의 `links.json` 게시. 협력 사이트를 전체 HTTPS 주소로 적어 심볼을 쓰지 않습니다.
