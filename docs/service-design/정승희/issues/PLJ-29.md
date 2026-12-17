## 할 일

- 가상 운영자가 모의 처리 결과를 바꿔 다양한 후속 상황을 만든다.
- 다음 작업　PLJ-36 가상 사이트 상태 응답

## 끝 조건 (이게 되면 Done)

- [ ] Q1 · 접수증 T1 · 대기 / 처리 완료로 변경 → 처리 완료 · RESOLVED
- [ ] 운영자 권한이 없는 계정 → 상태 변경 거부
- [ ] 완료된 요청을 임의로 변경 → 이전 상태 유지
- [ ] 다른 계정이나 완료된 건의 임의 변경은 거절한다.
- [ ] 대기 중인 건을 보완·거절·조치 없음·처리 완료로 각각 바꿀 수 있다.
- [ ] 상태 변경 → Q1의 서비스와 글 번호는 변경하지 않습니다. 승인한 상태 전이만 순번을 1씩 올립니다.
- [ ] 상태를 바꾸는 운영자 → 같은 요청마다 서버가 revision을 올립니다. 보완 시 요청 항목 이름, 거절 시 허용된 사유 코드를 기록합니다. 허용되지 않은 전이나 잘못된 보완 항목이면 이전 상태를 유지합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["접수 내역 · Q1 · 접수증 T1 · 대기"] --> C{"운영자 권한이 있나요?"}
    B["운영자 선택 · 처리 완료로 변경"] --> C
    C -->|예| D{"허용된 상태 변경인가요?"}
    C -->|아니요| E["상태 변경 거부"]
    D -->|예| F["처리 완료 · RESOLVED"] --> G["상태 응답"]
    D -->|아니요| H["이전 상태 유지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　가상 운영 화면과 상태 전이표
- 제외　실제 삭제 실행
- 경로 제안　`apps/sites/operator/` · `feat/plj-29-transition`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-27 | 접수증 | `site · requestId · receiptId · code` | Meta · Q1 · T1 · 처리 대기 |
| PLJ-27 | 상태 순번 · 서비스 · 대상 번호 | `revision · service · postId` | 1 · Facebook · 17 |
| 운영자 | 상태를 바꿀 운영자 권한이 있는지 | `operator` | true |
| 운영자 | 운영자가 변경하려는 처리 상태 | `transition` | 처리 완료 |

### 처리 완료 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 접수처 유지 |
| `requestId` | 요청 번호 | `Q1` | 기존 번호 유지 |
| `receiptId` | 접수 번호 | `T1` | 기존 접수증 유지 |
| `code` | 처리 상태 | `RESOLVED` | 운영자 변경 반영 |
| `revision` | 상태 순번 | `2` | 같은 요청의 서버 순번 |
| `service` | 서비스 | `FACEBOOK` | 원래 접수의 서비스 |
| `postId` | 대상 번호 | `17` | 검증한 글 번호 |

운영자 전용 시험 조작이다. 동일 번호의 이전 기록을 남기고 PLJ-36의 조회 결과로만 데스크가 새 상태를 받는다. 처리 완료와 삭제 확인은 구분한다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-36 | 상태 응답 | 플랫폼에서 요청의 소유자에게만 진행 상황을 돌려준다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "27": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "PENDING",
    "revision": 1,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "extra": {
    "operator": true,
    "transition": "RESOLVED"
  }
}
```

**기대 출력**

```json
{
  "site": "META",
  "requestId": "Q1",
  "receiptId": "T1",
  "code": "RESOLVED",
  "revision": 2,
  "service": "FACEBOOK",
  "postId": "17"
}
```

**보완 필요**

```json
{
  "site": "META",
  "requestId": "Q1",
  "receiptId": "T1",
  "code": "NEEDS_INFO",
  "revision": 2,
  "field": "capacity",
  "service": "FACEBOOK",
  "postId": "17"
}
```

**처리 거절**

```json
{
  "site": "META",
  "requestId": "Q1",
  "receiptId": "T1",
  "code": "REJECTED",
  "revision": 2,
  "reason": "SCOPE",
  "service": "FACEBOOK",
  "postId": "17"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "need": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "NEEDS_INFO",
    "revision": 2,
    "field": "capacity",
    "service": "FACEBOOK",
    "postId": "17"
  },
  "reject": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "REJECTED",
    "revision": 2,
    "reason": "SCOPE",
    "service": "FACEBOOK",
    "postId": "17"
  },
  "untouched": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "NO_ACTION",
    "revision": 2,
    "service": "FACEBOOK",
    "postId": "17"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-29 사이트 운영자의 처리 상태 변경
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-27 모의 접수와 중복 요청 방지 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 단서·코어 연결 | 같은 역할에서 확인 |
| 기능별 | 후보·신청 | 정승희 · 사건·접수 | 정승희 · 사건·접수 → PLJ-36 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.
