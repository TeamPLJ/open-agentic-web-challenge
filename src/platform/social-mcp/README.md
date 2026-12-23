# P04 · Weave의 공개 게시물 조회

[이슈 #26](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/26) · [화면과 흐름](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/26#issuecomment-7943317928) · [P02의 도구 제안](../social-agent/README.md)

[Weave 화면](../README.md)과 같은 서버에서 공개 자료를 읽는다. 호출자가 게시물 목록을 보내지 않는다. 요청을 받을 때마다 서버가 P01의 공개 목록을 읽고, 공개 필드만 새로 구성한다.

| 도구 | 인자 예 | 초기 결과 |
|---|---|---|
| `lookup_profile` | `{"alias":"demo"}` | `posts`에 프로필 17번과 사진 14번 |
| `get_post_public` | `{"service":"PROFILE","postId":"17"}` | demo의 프로필 17번 |
| `get_post_public` | `{"service":"PHOTO","postId":"17"}` | tide의 사진 17번 |

## 로컬에서 확인하기

Node.js 24로 저장소 루트에서 `npm ci` 후 `node scripts/p01.ts`를 실행한다. 기본 MCP 주소는 `http://127.0.0.1:4311/mcp`다. 공개 정의는 같은 사이트의 `/agent-manifest.json`과 `/social.network.json`에서 읽는다. 브라우저 요청은 Weave 자체와 로컬 데스크 `http://127.0.0.1:4320`에서 받는다. 실제 배포 주소와 접근 정책은 배포 때 확인한다.

다른 터미널에서 아래 명령으로 사진 한 건을 확인한다. 이 예시는 세션 없는 로컬 서버에 도구 요청 한 건을 직접 보낸다.

```sh
curl -sS http://127.0.0.1:4311/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2025-11-25' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_post_public","arguments":{"service":"PHOTO","postId":"17"}}}'
```

Weave에서 Moderator로 사진 17번을 비공개로 바꾸고 같은 요청을 다시 보낸다. `result.structuredContent`가 `MATCH`에서 `EMPTY`로 바뀐다. 프로필 17번은 계속 보인다. 다시 공개하면 사진의 버전이 올라간다. 서버 재시작 시 가상 자료가 초기화된다.

## 결과 해석과 연결

- 목록의 `site`와 `code`는 모든 항목에 적용한다. 단건은 위치와 버전을 최상위에 반환한다. 별명·표시 이름·소개가 공개된 경우에만 함께 보낸다. 내부 작성자 키와 시험 표식은 내보내지 않는다.
- 공개 결과 없음은 `EMPTY`다. 비공개·삭제·존재하지 않는 번호를 구별해 알리지 않는다. 자료를 읽는 도중 실패하면 `LOOKUP_FAILED`와 `isError: true`를 반환한다. 통신 자체가 끊겼을 때의 처리는 호출자가 맡는다.
- 실제 요청은 도구별 인자만 허용한다. 두 대상 혼합·목록 주입·영상·쓰기 요청은 JSON-RPC 오류 `-32602`로 거절한다. [원본 6건](cases.json)을 재현하는 `solve`에서는 4번의 별명을 우선하고 2번의 영상에는 기존 값 `UNSUPPORTED`를 유지한다.
- R07·R08이 실행 직전에 위임·권한·한도를 확인한다. D08은 결과를 후보로 관리하고, D07은 실패 시 다음 단서를 검토한다. 게시물 속 글은 공개 자료로만 취급한다. 실제 모델과 브라우저 런타임의 전체 연결은 통합 시험에서 확인한다.

공개 조회 서버는 MCP `2025-11-25`와 `2025-06-18`로 한 요청에 메시지 한 건을 처리한다. [일괄 수신이 필수인 2025-03-26](https://modelcontextprotocol.io/specification/2025-03-26/basic#batching)은 협상 대상에서 제외한다.

## 시험

`node --test "src/platform/social-mcp/*.test.ts"`로 [입출력·D07·D08](index.test.ts)과 [HTTP MCP·모의 P02 제안·공개 상태 변경](server.test.ts)을 확인한다. HTTP 시험은 127.0.0.1의 4621~4640 중 빈 포트 하나를 사용한다.

통신 기준은 MCP 2025-11-25의 [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)와 [도구 호출](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)이다. 로컬 Weave는 JSON 응답을 사용하며 별도 이벤트 스트림을 열지 않는다.
