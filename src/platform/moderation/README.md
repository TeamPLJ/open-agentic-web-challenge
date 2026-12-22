# P09 · 원신고의 상태와 보완 요청 관리

[이슈 #42](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/42) · [공유 명세 9건](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/bc3298ab6552bd2d67c4aa9ea7112180ce40bb22/docs/service-design/current/작업별/P09.md) · [P08 접수함](../inbox/README.md)

Frame에 접수된 51번 영상 신고에서 운영자가 피해 설명을 다시 요청하는 예시입니다. 접수증 번호는 그대로이고 처리 순번만 올라갑니다.

```mermaid
flowchart LR
  A["처리 중 · 1"] -->|설명 요청| B["보완 대기 · 2"]
  B -->|보완 접수 모의 처리| C["처리 중 · 3"]
  C -->|종결| D["처리 완료 · 거절 · 조치 없음"]
  A -->|종결| D
  C -->|다시 요청| B2["보완 대기 · 4"]
```

## 화면에서 확인하기

[두 사이트 실행](../README.md) 후 가상 계정을 Moderator로 바꿉니다. 계정 메뉴를 다시 열어 **Review reports**를 누릅니다. 처음에는 비어 있습니다. 아래 동작에는 [시청자 세션으로 접수한 신고](../inbox/README.md)가 필요합니다. 브라우저 에이전트의 발송 전 통합 단계이므로 화면 검증 때는 로컬 HTTP로 예시 신고를 먼저 넣었습니다.

1. **Request details**를 열어 **Description**을 고르고 **Request selected fields**를 누릅니다. 사유와 양식에서 허용한 항목 이름만 고를 수 있습니다. 진술과 장면 시각 값은 운영 화면으로 보내지 않습니다.
2. 보완 대기에는 **Simulate receipt of details**를 눌러 운영자가 보완을 받았다고 가정합니다. 이 시연은 실제 답을 입력하거나 전송하지 않습니다. 처리 중으로 돌아와야 종결할 수 있습니다.
3. **Resolve**, **Decline**, **No action** 중 하나로 끝냅니다. 같은 사이트의 다른 운영 탭에서는 **Refresh**로 최신 상태를 확인합니다. 종결해도 글의 공개 상태를 바꾸지 않습니다.

## 검증 경계

- P08과 같은 로컬 메모리 접수함을 사용합니다. 같은 계정의 같은 서비스·글은 처리 중과 보완 대기에 중복 접수를 막습니다. 종결한 건은 최초 접수증과 이전 상태를 유지합니다. 서버를 재시작하면 전체 시연이 초기화됩니다.
- 사이트의 운영자 세션이 `GET /local/{port}/work/queue`에서 받은 ETag를 `POST /local/{port}/work/transition`의 If-Match에 넣습니다. 본문은 `receiptId, revision, transition, missing` 네 항목입니다. 보완 요청 이외에는 빈 배열을 보냅니다. 요청 번호가 같은 두 계정도 서버가 발급한 접수증으로 구분합니다.
- 서버가 세션 역할과 접수증의 현재 순번을 대조하고 원신고에서 서비스·글·양식·사유를 읽습니다. `solve`의 `authorized`와 `original`은 서버에서 구성합니다. 잘못된 상태 변경은 `INVALID`이고, 계정이나 목록이 달라져 이전 ETag를 쓸 수 없으면 HTTP 412로 중단합니다.
- 최신 상태는 사이트·원번호·접수증 번호·상태·순번입니다. 보완 대기에만 `service, postId, missing`을 함께 전달합니다. 명세의 4번 사례는 다섯 필드의 짧은 보완 대기 기록을 사용합니다. 실제 저장된 기록에는 위치와 항목도 남아 있어 복귀 전에 다시 확인합니다.
- P10의 신고자 조회와 실제 사용자 보완 제출은 별도 작업입니다. 신고 사유를 추가하거나 새로운 증거를 자동으로 발송하지 않습니다.

Node.js 24에서 `node --test src/platform/{inbox,moderation}/*.test.ts`로 고정 사례, 항목·권한·순번 거절, 동시 변경, 계정 분리와 후속 조치 판정을 대조합니다.
