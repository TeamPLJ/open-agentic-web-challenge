## 할 일

- 가상 사이트가 신고 Q1을 한 번만 저장하고 접수 번호 T1을 돌려줍니다. 접수 뒤에는 처리 결과를 기다립니다.
- 다음 작업　PLJ-31 사건 카드와 경과 보고

## 끝 조건 (이게 되면 Done)

- [ ] TEST 계정에서 글 17 신고 Q1 도착 → 접수증 T1 발급 · PENDING · 저장 1건
- [ ] 같은 계정·번호·본문이 동시에 도착 → 저장 1건 · 같은 T1 반환
- [ ] Q1에 다른 글이나 다른 계정을 사용 → INVALID · 추가 저장과 기존 접수증 반환 금지
- [ ] 다른 탭이 진행 중인 같은 건을 새 번호로 요청 → 진행 중이라고만 표시 · 추가 저장과 접수 번호 공유 없음
- [ ] 다른 글 18을 새 번호 Q2로 신고 → 별도 접수증 T2 발급 · Q1 기록 유지
- [ ] 첫 상태와 중복 → 저장하면 revision=1입니다. 신고 결과에는 formId에 맞는 service와 postId를 붙입니다. 다른 번호로 진행 중인 건을 요청하면 IN_PROGRESS만 반환합니다.
- [ ] 같은 글 번호와 다른 서비스 → 접수처는 formId로 서비스를 확인해 사이트·사유·대상을 검증합니다. 계정·동작·요청 번호별 원본과 비교합니다. 진행 중인 같은 대상에 새 번호가 오면 IN_PROGRESS만 반환합니다. 기존 접수증은 숨깁니다.
- [ ] C4 · 세 게시물 신고 → 한 사건의 별개 요청은 각각 접수합니다. 같은 번호·같은 본문에는 접수증을 추가하지 않습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["신고 요청 Q1 · 글 17 · F2 · 사칭"] --> C{"계정과 본문이 유효한가요?"}
    B["가상 Meta 접수함 · 계정 TEST · Facebook"] --> C
    C -->|예| D{"새로 접수할 건인가요?"}
    C -->|아니요| E["요청 거절 · 저장 안 함"]
    D -->|예| F["접수증 T1 · Q1 · 처리 대기"] --> G["사건 카드"]
    D -->|아니요| H["중복 저장 없이 상태 확인"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　가상 접수함 · 동시 요청의 중복 검사 · 접수증 반환
- 제외　실제 사이트 신고 · 삭제 여부 확정
- 경로 제안　`apps/sites/inbox/` · `feat/plj-27-receipt`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 신고 대상과 양식 | `postId · formId` | 글 17 · Facebook 양식 F2 |
| PLJ-13 | 사유와 요청 번호 | `category · requestId` | 사칭 · Q1 |
| PLJ-14 | 가상 게시물 목록 | `sites · byService` | Meta의 Facebook 글 17 포함 |
| 가상 사이트 | 접속 계정과 도구 | `site · account · action` | META · TEST · submit_report |

### 사건 카드에 돌려주는 값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 접수처 | `META` | 요청을 받은 사이트 |
| `requestId` | 요청 번호 | `Q1` | 신고 초안의 번호 유지 |
| `receiptId` | 접수 번호 | `T1` | 첫 접수 때 한 번 발급 |
| `code` | 처리 상태 | `PENDING` | 접수 후 처리 대기 |
| `revision` | 상태 순번 | `1` | 첫 저장에서 시작 |
| `service` | 대상 서비스 | `FACEBOOK` | F2의 가상 서비스 |
| `postId` | 글 번호 | `17` | 검증한 글에만 연결 |

Q1은 보낼 때 정한 번호이고 T1은 접수처가 발급한 번호입니다. 응답을 잃어 T1을 모를 때는 Q1로 조회합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-31 | 사건 카드 | Meta의 Q1에 접수 번호 T1과 처리 대기 상태를 기록합니다. |
| PLJ-28 | 응답 유실 | 접수증을 받지 못하면 결과를 미확인으로 두고 같은 요청을 다시 보내지 않습니다. |
| PLJ-30 · PLJ-36 | report_status | 원래 요청 번호 Q1로 가상 사이트의 처리 상태를 확인합니다. |
| PLJ-23 | 서비스별 양식 확인 | 허용 목록에서 formId에 대응한 서비스와 실제 대상이 맞는지 확인합니다. |
| PLJ-19 | IN_PROGRESS | 새 접수증을 발급하지 않고 확인 안내로 연결합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "13": {
    "postId": "17",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q1"
  },
  "14": {
    "sites": [
      "META",
      "YOUTUBE",
      "REDDIT"
    ],
    "alias": "demo",
    "byService": {
      "FACEBOOK": [
        "17",
        "18",
        "19",
        "20"
      ],
      "INSTAGRAM": [
        "17"
      ],
      "YOUTUBE": [
        "51",
        "52"
      ],
      "REDDIT": [
        "17",
        "62"
      ]
    },
    "emptyAlias": "empty",
    "mockQueries": [
      "HASH_DEMO",
      "PAST_DEMO",
      "FUTURE_DEMO"
    ]
  },
  "extra": {
    "site": "META",
    "account": "TEST",
    "action": "submit_report"
  }
}
```

**기대 출력**

```json
{
  "site": "META",
  "requestId": "Q1",
  "receiptId": "T1",
  "code": "PENDING",
  "revision": 1,
  "service": "FACEBOOK",
  "postId": "17"
}
```

**같은 번호로 다른 내용을 보낸 경우**

```json
{
  "code": "INVALID"
}
```

**글 18을 따로 접수한 경우**

```json
{
  "site": "META",
  "requestId": "Q2",
  "receiptId": "T2",
  "code": "PENDING",
  "revision": 1,
  "service": "FACEBOOK",
  "postId": "18"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "hash": {
    "site": "META",
    "requestId": "QH1",
    "receiptId": "TH1",
    "code": "PENDING",
    "revision": 1
  },
  "protect": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "receiptId": "TP1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": true,
    "revision": 1
  },
  "cancel": {
    "site": "YOUTUBE",
    "requestId": "QC1",
    "receiptId": "TC1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": false,
    "revision": 1
  },
  "conflict": {
    "code": "INVALID"
  },
  "direct": {
    "site": "REDDIT",
    "requestId": "QN1",
    "receiptId": "TN1",
    "code": "PENDING",
    "revision": 1,
    "service": "REDDIT",
    "postId": "62"
  },
  "second": {
    "site": "META",
    "requestId": "Q2",
    "receiptId": "T2",
    "code": "PENDING",
    "revision": 1,
    "service": "FACEBOOK",
    "postId": "18"
  },
  "fake": {
    "site": "YOUTUBE",
    "requestId": "QD1",
    "receiptId": "TD1",
    "code": "PENDING",
    "revision": 1,
    "service": "YOUTUBE",
    "postId": "51"
  },
  "metaProtect": {
    "site": "META",
    "requestId": "QP2",
    "receiptId": "TP2",
    "registration": "Z2",
    "enabled": true,
    "code": "RESOLVED",
    "revision": 1
  },
  "progress": {
    "code": "IN_PROGRESS"
  },
  "saved": {
    "site": "REDDIT",
    "requestId": "QH2",
    "receiptId": "TH2",
    "code": "PENDING",
    "revision": 1
  },
  "queryFakeHash": {
    "site": "META",
    "requestId": "QX1",
    "receiptId": "TX1",
    "code": "PENDING",
    "revision": 1
  },
  "I2": {
    "site": "META",
    "requestId": "QDI2",
    "receiptId": "TI2",
    "code": "PENDING",
    "revision": 1,
    "service": "INSTAGRAM",
    "postId": "17"
  },
  "absent": {
    "code": "NOT_FOUND"
  },
  "multiF1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "requestId": "Q41",
    "receiptId": "T41",
    "code": "PENDING",
    "revision": 1
  },
  "multiY1Ready": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "requestId": "Q42",
    "receiptId": "T42",
    "code": "PENDING",
    "revision": 1
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "requestId": "Q43",
    "receiptId": "T43",
    "code": "PENDING",
    "revision": 1
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-27 모의 접수와 중복 요청 방지
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-14 가상 게시물과 계정 데이터 준비 · PLJ-23 서비스별 양식 9개와 지원 범위 · PLJ-28 응답 유실과 중복 방지 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 가상 플랫폼·접수함 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-19, PLJ-28, PLJ-30, PLJ-31, PLJ-39 |
| 기능별 | 이성빈 · 사건·접수 | 후보·신청 | 후보·신청 → PLJ-19, PLJ-28, PLJ-29, PLJ-34, PLJ-38 |

동일 계정·세션·본문과 1회 승인 차단 시험을 통과해야 쓰기 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
