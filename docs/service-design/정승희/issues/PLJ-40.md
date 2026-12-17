## 할 일

- 같은 양식 두 건과 다른 양식 한 건의 질문·개별 승인·부분 접수·유실·복원을 함께 확인합니다.

- 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다.
- 다음 작업　PLJ-41 공모전 상호운용 7개 검사

## 끝 조건 (이게 되면 Done)

- [ ] 두 사이트 저장 후 Reddit 응답 유실 / 복원한 두 번호로 조회 → TH1과 TH2 수신 · 추가 발송 0회
- [ ] 복원한 사건에서 QH2가 빠짐 → 복원 실패 구간 기록
- [ ] 저장 횟수가 전송 수를 초과 → 요청·저장 건수 대조
- [ ] 한 유형만 연결되거나 접수 수와 전송 수가 다르면 구간별로 보류한다.
- [ ] 두 곳 중 한 곳만 답이 끊겨도 재발송 없이 기존 접수증을 찾는다.
- [ ] 두 사이트에 한 번씩 제출 → 새 세션에서 원래 번호로 조회한 응답에서 TH1과 TH2를 읽습니다. 쓰기 2회·저장 2건·다시 쓰기 0회입니다. Reddit 저장 전 유실이면 접수증은 1건입니다. 미접수를 성공으로 세지 않습니다.
- [ ] 정승희 · 두 모델 교차검증 → 한쪽이 FAIL이면 다른 쪽의 PASS와 합쳐 HOLD로 둡니다. ERROR와 FAIL을 구분합니다. 가상 PASS 두 개와 유효한 선택이 있어야 영상 51이 후보 D1이 됩니다.
- [ ] C4 · 세 게시물 신고 → 세 요청 중 둘만 승인하고 하나는 시간대 보완 대기로 둡니다. 카드 하나, 쓰기 두 번, 중복 접수 0건을 확인합니다.
- [ ] 시간대 입력 후 승인 전과 후 → 승인 전 쓰기 0회, 승인 후 Q42만 한 번. 누적 쓰기 3회, 재발송 0회, 잔여 0회입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["두 곳에 보낸 지문 · QH1 접수 · QH2 유실"] --> C{"기존 번호를 복원했나요?"}
    B["복원 후 상태 응답 · QH2로 조회한 결과"] --> C
    C -->|예| D{"재전송 없이 찾았나요?"}
    C -->|아니요| E["복원 실패 구간 기록"]
    D -->|예| F["접수증 2건 · 재전송 0회"] --> G["상호운용 확인"]
    D -->|아니요| H["요청·저장 건수 대조"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　유형별 통합 시나리오와 증거
- 제외　모델 성능 인증
- 경로 제안　`tests/journeys/` · `test/plj-40-journeys`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-14 | 가상 게시물 묶음 | `sites · alias · byService` | Meta / YouTube / Reddit · demo · FACEBOOK 17 / 18 / 19 / 20 · INSTAGRAM 17 · YOUTUBE 51 / 52 · REDDIT 17 / 62 |
| PLJ-28 | 결과 불명 | `site · requestId · code` | Reddit · QH2 · 결과 불명 |
| PLJ-32 | 사건 파일 | `version · caseId · requests` | 1 · C2 · site Meta · requestId QH1 / site Reddit · requestId QH2 |
| PLJ-36 | 상태 응답 | `site · requestId · receiptId · code` | Reddit · QH2 · TH2 · 처리 대기 |
| PLJ-36 | 상태 순번 | `revision` | 1 |
| PLJ-30 | 조회 요청 | `requestId` | QH2 |
| 시험 자료 | 같은 읽기를 추가로 시도한 횟수 | `retryCount` | 0 |
| PLJ-31 | 재조회한 사건 카드 | `caseId · entries` | C2 · Meta TH1 · Reddit TH2 |

### 접수증 2건 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C2` | 복원한 사건 유지 |
| `writes` | 전송 시도 | `2` | 두 사이트에 한 번씩 |
| `receipts` | 찾은 접수증 | `2` | 기존 번호로 확인 |
| `recovered` | 복원 성공 | `true` | 응답과 원래 번호 대조 |
| `resends` | 재전송 | `0` | 조회만 했으므로 0회 |

플랫폼 저장 직후 응답을 잃는 상황을 만든다. 요청 수·저장 수·조회 번호를 함께 센다. 합성 선택 전후와 해지, 사칭 여러 건과 전부 제외, 세 유형의 보호 안내도 재현한다. 대역과 실제 서버 결과를 나눈다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-36 | 응답 확인 | 실제로 돌려받은 접수증을 사이트와 번호별로 셉니다. |
| PLJ-41 | 공식 점검 | 공식 기술 사양 6절의 일곱 가지를 같은 배포본으로 따로 확인한다. |
| PLJ-42 | 제출 판정 | 시연 영상·설명·접근 방법과 공개 범위를 빠짐없이 대조한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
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
  "31": {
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
  "28": {
    "site": "REDDIT",
    "requestId": "QH2",
    "code": "UNKNOWN_OUTCOME"
  },
  "32": {
    "version": 1,
    "caseId": "C2",
    "requests": [
      {
        "site": "META",
        "requestId": "QH1"
      },
      {
        "site": "REDDIT",
        "requestId": "QH2"
      }
    ]
  },
  "36": {
    "site": "REDDIT",
    "requestId": "QH2",
    "receiptId": "TH2",
    "code": "PENDING",
    "revision": 1
  },
  "30": {
    "requestId": "QH2"
  },
  "extra": {
    "retryCount": 0
  }
}
```

**기대 출력**

```json
{
  "caseId": "C2",
  "writes": 2,
  "receipts": 2,
  "recovered": true,
  "resends": 0
}
```

**대상 누락**

```json
{
  "caseId": "C2",
  "writes": 2,
  "receipts": 1,
  "recovered": false,
  "resends": 0
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "missing": {
    "caseId": "C2",
    "writes": 2,
    "receipts": 1,
    "recovered": false,
    "resends": 0
  },
  "multiCard": {
    "caseId": "C4",
    "writes": 2,
    "receipts": 2,
    "waiting": 1,
    "resends": 0,
    "remaining": 1
  },
  "multiWait": {
    "caseId": "C4",
    "writes": 2,
    "receipts": 2,
    "waiting": 1,
    "resends": 0,
    "remaining": 1
  },
  "multiFinal": {
    "caseId": "C4",
    "writes": 3,
    "receipts": 3,
    "waiting": 0,
    "resends": 0,
    "remaining": 0
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-40 세 유형과 사건 복원 통합 시험
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-27 모의 접수와 중복 요청 방지 · PLJ-28 응답 유실과 중복 방지 · PLJ-30 처리 현황과 접수 여부 조회 · PLJ-32 여러 요청을 담은 사건 파일 복원 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 | 데스크·에이전트 통합 → PLJ-41, PLJ-42 |
| 기능별 | 후보·신청 | 조사·실행 | 조사·실행 → PLJ-41, PLJ-42 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
