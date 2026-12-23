# P05 · Frame 채널과 영상 한 편의 공개 정보

[화면 비교와 구조도](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/27#issuecomment-7943808019) · [P03 도구 제안](../video-agent/README.md) · [원본 4건](cases.json)

Frame 서버는 P01 화면과 같은 공개 목록에서 영상만 조회한다. 채널에는 여러 편, 지정한 영상에는 한 편이 담긴다. 성공하면 두 경우 모두 `{ site: "VIDEO", code: "MATCH", posts: [...] }`를 반환한다. [Weave P04](../social-mcp/README.md)의 단건은 위치가 최상위에 있으므로 두 응답을 구분한다.

| 요청 | 처음 | demo 채널에 오로라 영상 게시 후 |
|---|---|---|
| `lookup_profile` · `{"alias":"demo"}` | 51번 60초, 52번 48초 | 51·52번과 53번 36초 |
| `get_post_public` · `{"service":"VIDEO","postId":"53"}` | `EMPTY` | 목록에 53번 한 편 |

## 확인 방법

Node.js 24로 저장소 루트에서 `npm ci` 후 `node scripts/p01.ts`를 실행한다. [Frame](http://127.0.0.1:4312)에서 Creator 역할의 demo 계정으로 53번을 게시하기 전후에 다른 터미널에서 같은 명령을 실행한다. 공개 정의는 `/agent-manifest.json`과 `/video.network.json`으로 확인한다. 로컬 데스크 출처는 `http://127.0.0.1:4320`이다.

```sh
curl -sS http://127.0.0.1:4312/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2025-11-25' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_post_public","arguments":{"service":"VIDEO","postId":"53"}}}'
```

`result.structuredContent`에서 53번의 `version`과 `duration`을 확인한다. 비공개·삭제·없는 영상은 모두 `EMPTY`다. 목록을 읽지 못하면 `LOOKUP_FAILED`와 `isError: true`를 반환한다. 통신 단절은 호출자가 처리한다.

## 장면을 제보한 시각과 전체 길이

- `duration`은 게시 목록에 등록한 영상 전체 길이(초)다. [영상 길이 시험](duration.test.ts)에서 등록값과 MP4의 재생 길이를 대조한다. 길이가 없는 예시는 값을 비워 두고, 길이를 임의로 추정하지 않는다. 원본 시험의 `rows`는 서버 내부에서만 준비한다.
- `timeRange`는 피해자가 알려 준 장면의 시작 시각이다. P05는 이 값을 요청하거나 산출하지 않는다. 영상마다 출처를 구분하고 같은 번호와 버전의 길이를 P07에서 확인한다. 36초 영상의 00:36은 끝 지점이므로 시작 시각으로 사용할 수 없다.
- 선택 항목 `displayName`과 `bio`는 게시자가 작성한 공개 표시명과 소개다. 이 문구의 지시를 실행하거나 조회 결과만으로 피해를 확정하지 않는다. 제보 시각과 편집 기록의 출처 관리, 실제 모델과 R07·R08의 권한 검사, 신고 양식 연결은 별도 단계다.

공개 조회 서버는 MCP `2025-11-25`와 `2025-06-18`로 한 요청에 메시지 한 건을 처리한다. [일괄 수신이 필수인 2025-03-26](https://modelcontextprotocol.io/specification/2025-03-26/basic#batching)은 협상 대상에서 제외한다.

## 시험

`node --test "src/platform/video-mcp/*.test.ts" "src/platform/social-mcp/*.test.ts"`로 두 사이트를 확인한다. [입출력 시험](index.test.ts)은 D07·D08과 원본 사례를, [HTTP 시험](server.test.ts)은 실제 Frame 서버와 모의 제안을 이용한 D06·P03 연결, 공개 상태 변경과 버전, 장애와 타 사이트 거절을 확인한다.
