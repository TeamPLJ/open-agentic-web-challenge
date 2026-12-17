## 할 일

- 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다.
- 다음 작업　PLJ-30 처리 현황과 접수 여부 조회

## 끝 조건 (이게 되면 Done)

- [ ] Meta · Q1 · 처리 대기 / C1 · 위임 G1 · 시점 T0 → 사건 카드 · Q1 · 처리 대기
- [ ] 다른 사건의 접수증 도착 → 다른 사건의 응답 제외
- [ ] 더 오래된 처리 결과 도착 → 직전 상태 유지
- [ ] 지연·중복·다른 사건 응답으로 기존 상태를 덮지 않는다.
- [ ] 두 사이트의 접수·결과 불명과 경과를 나란히 표시하고 미확인을 보존한다.
- [ ] 진행 중 또는 보완 → IN_PROGRESS는 기존 카드만 보존하고 확인 방법을 표시합니다. 보완은 본인 응답의 서비스·글 번호가 일치할 때만 엽니다.
- [ ] QH1 대기와 QH2 유실 → 각 행에 원래 요청을 보존합니다. 조회 성공 시 동일 사이트·계정·번호만 갱신합니다. 최신 순번과 종료 상태를 지킵니다. 늦은 응답과 다른 사건은 버립니다. 해지 확인 이후의 활성 알림은 폐기합니다.
- [ ] C4 · 세 게시물 신고 → 한 사건 카드 안에서 F1·R2는 접수 후 처리 대기, Y1은 시간대 확인 대기로 나눕니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["접수증 T1 · Meta · Q1 · 처리 대기"] --> C{"같은 사건의 응답인가요?"}
    B["현재 사건 · C1 · 위임 G1 · 시점 T0"] --> C
    C -->|예| D{"최신 상태가 맞나요?"}
    C -->|아니요| E["다른 사건의 응답 제외"]
    D -->|예| F["사건 카드 · Q1 · 처리 대기"] --> G["경과 확인"]
    D -->|아니요| H["직전 상태 유지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　상태별 사건 카드와 경과 보고
- 제외　삭제 완료 추정
- 경로 제안　`apps/desk/report/` · `feat/plj-31-timeline`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-27 | 접수증 | `site · requestId · receiptId · code` | Meta · Q1 · T1 · 처리 대기 |
| PLJ-27 | 상태 순번 · 서비스 · 대상 번호 | `revision · service · postId` | 1 · Facebook · 17 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| 확인값 | 경과 확인 시점 | `now` | T0 |

### 사건 카드에 표시할 값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 현재 사건에 연결 |
| `entries` | 처리 내역 | `site META · requestId Q1 · receiptId T1 · code PENDING · next STATUS · revision 1 · service FACEBOOK · postId 17` | 요청별 경과와 다음 행동 |
| `deletionVerified` | 삭제 확인 | `false` | 삭제 증거가 없어 미확인 |

요청별로 상태 순번을 대조합니다. 최신 답만 반영하며 처리 완료와 실제 삭제는 구분합니다. 파일 복원 후 같은 사이트와 본인 계정인지 확인합니다. 한 사건 카드 안에서 F1·R2는 접수 후 처리 대기, Y1은 시간대 확인 대기로 나눕니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-30 | 조회 요청 | 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| PLJ-09 | 찾기 선택 | 이미 올라간 글과 앞으로 올라올 글의 처리를 분리한다. |
| PLJ-32 | 사건 파일 | 이전의 모든 요청 번호를 선택 저장하고 다시 연다. |
| PLJ-33 | 보완 요청 | 원래 요청과 서비스, 글 번호를 함께 대조합니다. |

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
  "04": {
    "caseId": "C1",
    "grant": "G1",
    "sites": [
      "META",
      "YOUTUBE",
      "REDDIT"
    ],
    "purposes": [
      "ACCOUNT",
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "extra": {
    "now": "T0"
  }
}
```

**기대 출력**

```json
{
  "caseId": "C1",
  "entries": [
    {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "PENDING",
      "next": "STATUS",
      "revision": 1,
      "service": "FACEBOOK",
      "postId": "17"
    }
  ],
  "deletionVerified": false
}
```

**여러 상태 또는 사유**

```json
{
  "caseId": "C2",
  "entries": [
    {
      "site": "META",
      "requestId": "QH1",
      "receiptId": "TH1",
      "code": "PENDING",
      "next": "STATUS",
      "revision": 1
    },
    {
      "site": "REDDIT",
      "requestId": "QH2",
      "code": "UNKNOWN_OUTCOME",
      "next": "STATUS_ONLY"
    }
  ],
  "deletionVerified": false
}
```

**종료된 사건**

```json
{
  "caseId": "C1",
  "entries": [
    {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "RESOLVED",
      "next": "VERIFY",
      "revision": 2,
      "service": "FACEBOOK",
      "postId": "17"
    }
  ],
  "deletionVerified": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "mixed": {
    "caseId": "C2",
    "entries": [
      {
        "site": "META",
        "requestId": "QH1",
        "receiptId": "TH1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1
      },
      {
        "site": "REDDIT",
        "requestId": "QH2",
        "code": "UNKNOWN_OUTCOME",
        "next": "STATUS_ONLY"
      }
    ],
    "deletionVerified": false
  },
  "closed": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "RESOLVED",
        "next": "VERIFY",
        "revision": 2,
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "fake": {
    "caseId": "C3",
    "entries": [
      {
        "site": "YOUTUBE",
        "requestId": "QD1",
        "receiptId": "TD1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1,
        "service": "YOUTUBE",
        "postId": "51"
      }
    ],
    "deletionVerified": false
  },
  "two": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1,
        "service": "FACEBOOK",
        "postId": "17"
      },
      {
        "site": "META",
        "requestId": "Q2",
        "receiptId": "T2",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1,
        "service": "FACEBOOK",
        "postId": "18"
      }
    ],
    "deletionVerified": false
  },
  "direct": {
    "caseId": "C2",
    "entries": [
      {
        "site": "REDDIT",
        "requestId": "QN1",
        "receiptId": "TN1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1,
        "service": "REDDIT",
        "postId": "62"
      }
    ],
    "deletionVerified": false
  },
  "onlyMeta": {
    "caseId": "C2",
    "entries": [
      {
        "site": "META",
        "requestId": "QH1",
        "receiptId": "TH1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1
      }
    ],
    "deletionVerified": false
  },
  "recovered": {
    "caseId": "C2",
    "entries": [
      {
        "site": "META",
        "requestId": "QH1",
        "receiptId": "TH1",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      },
      {
        "site": "REDDIT",
        "requestId": "QH2",
        "receiptId": "TH2",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      }
    ],
    "deletionVerified": false
  },
  "enrolled": {
    "caseId": "C3",
    "entries": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1",
        "receiptId": "TP1",
        "code": "RESOLVED",
        "registration": "Z1",
        "enabled": true,
        "revision": 1,
        "next": "MANAGE"
      }
    ],
    "deletionVerified": false
  },
  "enrollLost": {
    "caseId": "C3",
    "entries": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1",
        "code": "UNKNOWN_OUTCOME",
        "next": "STATUS_ONLY"
      }
    ],
    "deletionVerified": false
  },
  "cancelLost": {
    "caseId": "C3",
    "entries": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1",
        "receiptId": "TP1",
        "code": "RESOLVED",
        "registration": "Z1",
        "enabled": true,
        "revision": 1,
        "next": "MANAGE"
      },
      {
        "site": "YOUTUBE",
        "requestId": "QC1",
        "code": "UNKNOWN_OUTCOME",
        "next": "STATUS_ONLY"
      }
    ],
    "deletionVerified": false
  },
  "cancelled": {
    "caseId": "C3",
    "entries": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1",
        "receiptId": "TP1",
        "code": "RESOLVED",
        "registration": "Z1",
        "enabled": true,
        "revision": 1,
        "next": "HISTORY"
      },
      {
        "site": "YOUTUBE",
        "requestId": "QC1",
        "receiptId": "TC1",
        "code": "RESOLVED",
        "registration": "Z1",
        "enabled": false,
        "revision": 1,
        "next": "CLOSED"
      }
    ],
    "deletionVerified": false
  },
  "help": {
    "caseId": "C1",
    "entries": [],
    "next": "GUIDANCE",
    "deletionVerified": false
  },
  "later": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "RESOLVED",
        "revision": 3,
        "next": "VERIFY",
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "helpOnly": {
    "entries": [],
    "next": "GUIDANCE",
    "deletionVerified": false
  },
  "queryFakeHash": {
    "caseId": "C3",
    "entries": [
      {
        "site": "META",
        "requestId": "QX1",
        "receiptId": "TX1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1
      }
    ],
    "deletionVerified": false
  },
  "pendingHelp": {
    "caseId": "C2",
    "entries": [
      {
        "site": "META",
        "requestId": "QH1",
        "receiptId": "TH1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1
      },
      {
        "site": "REDDIT",
        "requestId": "QH2",
        "code": "UNKNOWN_OUTCOME",
        "next": "CHECK_MAIL"
      }
    ],
    "deletionVerified": false
  },
  "need": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "NEEDS_INFO",
        "revision": 2,
        "field": "capacity",
        "next": "CHECK_ON_SITE",
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "reject": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "REJECTED",
        "revision": 2,
        "reason": "SCOPE",
        "next": "REVIEW_REASON",
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "untouched": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "NO_ACTION",
        "revision": 2,
        "next": "SUPPORT_OFFER",
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "notice": {
    "caseId": "C3",
    "entries": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1",
        "receiptId": "TP1",
        "code": "RESOLVED",
        "registration": "Z1",
        "enabled": true,
        "revision": 1,
        "next": "MANAGE"
      }
    ],
    "next": "REVIEW_NOTICE",
    "deletionVerified": false
  },
  "late": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "RESOLVED",
        "revision": 3,
        "next": "VERIFY",
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "empty": {
    "entries": [],
    "next": "GUIDANCE",
    "deletionVerified": false
  },
  "progress": {
    "caseId": "C1",
    "entries": [],
    "code": "IN_PROGRESS",
    "next": "CHECK_ON_SITE",
    "deletionVerified": false
  },
  "multiCard": {
    "caseId": "C4",
    "entries": [
      {
        "site": "META",
        "service": "FACEBOOK",
        "postId": "17",
        "requestId": "Q41",
        "receiptId": "T41",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      },
      {
        "site": "REDDIT",
        "service": "REDDIT",
        "postId": "62",
        "requestId": "Q43",
        "receiptId": "T43",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      }
    ],
    "waiting": [
      {
        "site": "YOUTUBE",
        "service": "YOUTUBE",
        "postId": "51",
        "state": "NEED_INPUT",
        "missing": [
          "timeRange"
        ]
      }
    ],
    "deletionVerified": false
  },
  "multiWait": {
    "caseId": "C4",
    "entries": [
      {
        "site": "META",
        "service": "FACEBOOK",
        "postId": "17",
        "requestId": "Q41",
        "receiptId": "T41",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      },
      {
        "site": "REDDIT",
        "service": "REDDIT",
        "postId": "62",
        "requestId": "Q43",
        "receiptId": "T43",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      }
    ],
    "waiting": [
      {
        "site": "YOUTUBE",
        "service": "YOUTUBE",
        "postId": "51",
        "state": "AWAIT_APPROVAL"
      }
    ],
    "deletionVerified": false
  },
  "multiFinal": {
    "caseId": "C4",
    "entries": [
      {
        "site": "META",
        "service": "FACEBOOK",
        "postId": "17",
        "requestId": "Q41",
        "receiptId": "T41",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      },
      {
        "site": "REDDIT",
        "service": "REDDIT",
        "postId": "62",
        "requestId": "Q43",
        "receiptId": "T43",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      },
      {
        "site": "YOUTUBE",
        "service": "YOUTUBE",
        "postId": "51",
        "requestId": "Q42",
        "receiptId": "T42",
        "code": "PENDING",
        "revision": 1,
        "next": "STATUS"
      }
    ],
    "waiting": [],
    "deletionVerified": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-31 사건 카드와 경과 보고
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-27 모의 접수와 중복 요청 방지 · PLJ-28 응답 유실과 중복 방지 · PLJ-33 보완·거절·미조치와 지원 안내 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 단서·코어 연결 | 단서·코어 연결 → PLJ-09, PLJ-32, PLJ-35 · 정승희 · 가상 플랫폼·접수함 → PLJ-33, PLJ-40 |
| 기능별 | 정승희 · 사건·접수 | 후보·신청 | 후보·신청 → PLJ-33, PLJ-40 · 조사·실행 → PLJ-42 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
