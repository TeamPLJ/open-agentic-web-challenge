# P10 · 요청 소유자 상태 조회

[이슈 #43](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/43) · [고정 사례 10건](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/bc3298ab6552bd2d67c4aa9ea7112180ce40bb22/docs/service-design/current/작업별/P10.json)

[가상 사이트 실행](../README.md) 후 [신고 접수](../inbox/README.md)에 쓴 시청자 계정에서 계정 메뉴 → **Check report status**를 선택합니다. **Original request ID**에 처음 전송한 요청 번호를 넣습니다. 신고가 없으면 미발견입니다. 시연에서는 로컬 HTTP로 예시 신고를 먼저 접수합니다.

```mermaid
flowchart LR
  A["시청자 · QV1"] --> B{"이 사이트와 현재 계정의 기록인가?"}
  B -->|예| C["RV1 · 최신 상태와 순번"]
  B -->|아니요| D["NOT_FOUND"]
  C -->|보완 대기| E["영상 51 · 장면 시각 요청"]
```

- [P08](../inbox/README.md)의 동일 신고 재전송은 최초 접수증을 반환합니다. P10은 [P09](../moderation/README.md)가 바꾼 최신 상태를 읽습니다. 여러 번 확인해도 처리 순번이 오르지 않습니다.
- 원래 요청 번호가 QV1이고 접수증이 RV1이면 QV1으로 조회합니다. 다른 계정이 QV1을 따로 사용했다면 자기 기록만 보입니다. 처리 완료만으로 게시물 삭제를 확정하지 않습니다.
- 서버는 요청 번호 외의 인자를 받지 않습니다. 시청자 계정에서 `GET /local/{port}/work/status-context`로 받은 ETag를 If-Match로 보내고 `POST /local/{port}/work/status`에 `{"requestId":"QV1"}`을 보냅니다. 번호를 URL에 남기지 않는 읽기 동작입니다. 조회용 ETag는 현재 로그인에만 묶입니다. 게시물 변경으로 조회 창이 닫히거나 조회를 다시 실행하지 않습니다. 계정이 바뀌면 창을 닫고 이전 태그를 거절합니다. 세션·사이트·현재 로그인 계정·소유자와 기록은 서버에서 확인합니다. 공개 MCP에 비공개 조회를 노출하지 않습니다.
- 성공에는 사이트와 두 번호, 상태와 순번만 담습니다. 보완 대기에는 위치와 항목 이름만 추가합니다. 타인과 미발견은 같은 NOT_FOUND입니다. 일시 장애는 LOOKUP_FAILED로 구분합니다. HTTP 권한·시점 오류나 단절 시 화면은 조회 불가를 표시하고 자동 재시도하거나 신고를 다시 보내지 않습니다.
- 등록부의 현재 소유자·사이트·등록 번호를 대조하는 규칙은 고정 사례로 시험합니다. 해지한 등록은 예전 접수증을 조회해도 비활성입니다. 과거 활성 기록만 있고 현재 등록 상태를 확인할 수 없으면 조회 실패입니다. [P15](../registry/README.md)의 사이트 내부 시험에서도 같은 조회 함수를 사용합니다. 현재 화면은 신고 조회용이며 보호 등록의 전송과 표시 경로는 연결 전입니다.

Node.js 24에서 `node --test src/platform/{status,inbox}/*.test.ts`로 실행합니다. D05 수동 위임 결과의 번호로 조회하고 D13·D14에 직접 넣는 시험과 로컬 사이트 HTTP 시험은 별개입니다. 실제 R08·R11 위임 소진, 자동 조회, 모델 실행과 방문자별 시연 환경 분리는 포함하지 않습니다.
