## 할 일

- 플랫폼에서 요청의 소유자에게만 진행 상황을 돌려준다.
- 다음 작업　PLJ-31 사건 카드와 경과 보고

## 끝 조건 (이게 되면 Done)

- [ ] Meta · Q1 · 계정 TEST / 접수증 T1 · 처리 완료 → 처리 결과 · T1 · RESOLVED
- [ ] 다른 계정의 요청 번호 조회 → 존재 여부 공개 안 함
- [ ] 다른 접수증이 응답에 섞임 → 기존 처리 상태 유지
- [ ] 응답에 다른 접수 번호나 사건 정보가 섞이면 무효다.
- [ ] 다른 계정의 번호와 없는 번호가 같은 실패 결과를 낸다.
- [ ] 신고 상태 → 본인 확인을 통과한 신고만 원래 접수의 service와 postId를 반환합니다. 보완 항목은 이름만 반환합니다. 타인·미접수에는 위치를 반환하지 않습니다.
- [ ] 상태 조회 응답 → 같은 계정의 요청만 조회합니다. 등록은 현재 enabled, 보완은 field, 거절은 reason을 포함합니다. 상태에는 순번을 붙입니다. 미접수와 타인 번호는 모두 NOT_FOUND만, 일시 장애는 LOOKUP_FAILED만 반환합니다. 둘 다 기존 상태를 유지합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["상태 조회 · Meta · Q1 · 계정 TEST"] --> C{"같은 계정의 요청인가요?"}
    B["운영자 처리 기록 · 접수증 T1 · 처리 완료"] --> C
    C -->|예| D{"응답 항목이 맞나요?"}
    C -->|아니요| E["존재 여부 공개 안 함"]
    D -->|예| F["처리 결과 · T1 · RESOLVED"] --> G["사건 카드"]
    D -->|아니요| H["기존 처리 상태 유지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　상태 응답과 타인 조회 차단
- 제외　새 요청 생성
- 경로 제안　`apps/sites/inbox/` · `feat/plj-36-status`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 호출 본문 | `requestId` | Q1 |
| PLJ-27 | 접수증 | `site · requestId · receiptId · code` | Meta · Q1 · T1 · 처리 대기 |
| PLJ-27 | 상태 순번 · 서비스 · 대상 번호 | `revision · service · postId` | 1 · Facebook · 17 |
| PLJ-29 | 처리 기록 | `site · requestId · receiptId · code` | Meta · Q1 · T1 · 처리 완료 |
| PLJ-29 | 상태 순번 · 서비스 · 대상 번호 | `revision · service · postId` | 2 · Facebook · 17 |
| 사이트 | 연결에 쓰는 플랫폼 계정 | `account` | TEST |
| 사이트 | 응답 또는 요청이 시작된 플랫폼 | `originSite` | Meta |

### 처리 결과 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 조회 출처 유지 |
| `requestId` | 요청 번호 | `Q1` | 조회한 번호 대조 |
| `receiptId` | 접수 번호 | `T1` | 기존 접수증 조회 |
| `code` | 처리 상태 | `RESOLVED` | 운영자 변경 반영 |
| `revision` | 상태 순번 | `2` | 같은 요청의 서버 순번 |
| `service` | 서비스 | `FACEBOOK` | 원래 접수의 서비스 |
| `postId` | 대상 번호 | `17` | 검증한 글 번호 |

본인 신고는 서비스와 글 번호를 포함해 응답합니다. 보완은 항목 이름, 거절은 사유 코드만 덧붙입니다. 타인과 없는 번호에는 같은 NOT_FOUND를 돌려줍니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| PLJ-33 | 후속 안내 | 보완·거절·미조치에 맞춰 다음 행동을 제시한다. |
| PLJ-38 | 해지 대조 | QC1의 결과에서 Z1 · enabled=false를 확인합니다. |
| PLJ-33 | 신고 위치 | 본인의 원래 신고에서 service와 postId를 돌려줍니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "13": {
    "requestId": "Q1"
  },
  "27": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "PENDING",
    "revision": 1,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "29": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "RESOLVED",
    "revision": 2,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "extra": {
    "account": "TEST",
    "originSite": "META"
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
  },
  "unknown": {
    "code": "LOOKUP_FAILED"
  },
  "absent": {
    "code": "NOT_FOUND"
  },
  "stale": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "PENDING",
    "revision": 1,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "later": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "RESOLVED",
    "revision": 3,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "readMeta": {
    "site": "META",
    "requestId": "QH1",
    "receiptId": "TH1",
    "code": "PENDING",
    "revision": 1
  },
  "readReddit": {
    "site": "REDDIT",
    "requestId": "QH2",
    "receiptId": "TH2",
    "code": "PENDING",
    "revision": 1
  },
  "readEnroll": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "receiptId": "TP1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": true,
    "revision": 1
  },
  "readCancel": {
    "site": "YOUTUBE",
    "requestId": "QC1",
    "receiptId": "TC1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": false,
    "revision": 1
  },
  "readFirst": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "PENDING",
    "revision": 1,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "inactive": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "receiptId": "TP1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": false,
    "revision": 2
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-36 가상 사이트 상태 응답
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-13 도구 호출과 정보 제한 · PLJ-27 모의 접수와 중복 요청 방지 · PLJ-29 사이트 운영자의 처리 상태 변경 · PLJ-31 사건 카드와 경과 보고

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 가상 플랫폼·접수함 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-19, PLJ-31 |
| 기능별 | 이성빈 · 사건·접수 | 후보·신청 | 후보·신청 → PLJ-19, PLJ-33, PLJ-34, PLJ-38, PLJ-40 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.
