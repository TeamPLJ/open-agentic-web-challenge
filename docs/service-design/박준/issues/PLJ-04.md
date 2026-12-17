## 할 일

- 복원용 STATUS 위임에는 사이트 하나와 조회할 요청 번호 목록이 필수입니다.

- 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다.
- 다음 작업　PLJ-05 단서 입력과 경로 선택

## 끝 조건 (이게 되면 Done)

- [ ] 사칭 · 성인 본인 / 세 사이트 · 신고 등 네 목적 → 위임 G1 · 선택한 범위만
- [ ] 목적을 고르지 않음 → 범위를 먼저 선택
- [ ] 신고만 거절 → 거절한 방법은 제외
- [ ] 거절·만료·철회한 범위에서는 이전 승인을 사용하지 않는다.
- [ ] 과거 조회 동의만으로 보호 등록이나 전송이 열리지 않는다.
- [ ] 동의 화면 → 국·영문에서 모든 항목은 미리 체크하지 않습니다. 항목·목적·전달처·보관 기간·거절 영향을 알리고 AI 직접 호출과 중계, 국외 이전을 구분합니다. 아동용 쉬운 설명과 보호자 확인을 제공합니다.
- [ ] AI 전달 거절 · 공개 확인만 선택 → GM은 Meta의 PUBLIC만 열고 AI를 거치지 않는 직접 안내를 남깁니다. AI·생체·국외 이전 등 미동의 경로는 호출 0회입니다. 철회 즉시 기존 승인을 없앱니다.
- [ ] 박준 · 브라우저 특징 추출 → 정면 한 장을 먼저 받고 옆얼굴은 두 장까지 선택합니다. 브라우저에서 analyze(files)의 models와 photos[]를 읽습니다. 얼굴 수가 하나인지 별도로 확인합니다. 과거 대조는 별도 동의입니다. 거절해도 직접 준 주소는 따로 확인할 수 있습니다.
- [ ] C4 · 세 게시물 신고 → 같은 답의 재사용과 각 사이트로 보낼 항목을 구분해 동의받습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["사건 C1 · 사칭 · 성인 본인"] --> C{"대상과 목적을 골랐나요?"}
    B["선택한 범위 · 세 사이트 · 신고 등 네 목적"] --> C
    C -->|예| D{"해당 범위에 동의했나요?"}
    C -->|아니요| E["범위를 먼저 선택"]
    D -->|예| F["위임 G1 · 선택한 범위만"] --> G["단서 선택"]
    D -->|아니요| H["거절한 방법은 제외"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　위임 범위표와 철회 기록
- 제외　쓰기 자동 승인
- 경로 제안　`apps/desk/consent/` · `feat/plj-04-grant`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-02 | 피해 유형과 자격 | `caseId · type · region · subject` | C1 · 사칭 · 한국 · 성인 본인 |
| 사용자 | 위임한 목적 목록 | `purposes` | 계정 / 공개 조회 / 신고 / 상태 조회 |
| 사용자 | 대상 플랫폼 목록 또는 플랫폼별 연결 이름 | `sites` | Meta / YouTube / Reddit |
| 사용자 | 선택한 목적과 범위에 동의했는지 | `agree` | true |

### 위임 G1 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 현재 사건 유지 |
| `grant` | 위임 번호 | `G1` | 동의한 범위에 발급 |
| `sites` | 대상 사이트 | `META / YOUTUBE / REDDIT` | 선택한 곳만 포함 |
| `purposes` | 허용 목적 | `ACCOUNT / PUBLIC / REPORT / STATUS` | 체크한 목적만 포함 |
| `active` | 위임 유효 | `true` | 동의 시 활성화 |

사본·얼굴 대조·보호·AI 전달은 각각 선택합니다. 출처 연결과 실제 전송에는 별도 승인이 필요합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-05 | 단서 | 가진 자료에 따라 가능한 수단을 제시한다. |
| PLJ-07 | 확인한 글자 | 캡처에서 기기 안에서 읽은 글자만 다시 확인받는다. |
| PLJ-08 | 사본 지문 | 유포물 사본에서 같은 자료를 찾는 단서를 준비한다. |
| PLJ-30 | 기존 요청 확인 | 재개 후 STATUS와 requestIds로 한 요청만 조회합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "02": {
    "caseId": "C1",
    "type": "IMPERSONATION",
    "region": "KR",
    "subject": "SELF_ADULT"
  },
  "extra": {
    "purposes": [
      "ACCOUNT",
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "sites": [
      "META",
      "YOUTUBE",
      "REDDIT"
    ],
    "agree": true
  }
}
```

**기대 출력**

```json
{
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
}
```

**비동의 성적 이미지**

```json
{
  "caseId": "C2",
  "grant": "GH",
  "sites": [
    "META",
    "REDDIT"
  ],
  "purposes": [
    "HASH",
    "STATUS"
  ],
  "active": true
}
```

**합성물**

```json
{
  "caseId": "C3",
  "grant": "GD",
  "sites": [
    "YOUTUBE"
  ],
  "purposes": [
    "FACE_PAST",
    "PUBLIC",
    "REPORT",
    "STATUS"
  ],
  "active": true
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "copy": {
    "caseId": "C2",
    "grant": "GH",
    "sites": [
      "META",
      "REDDIT"
    ],
    "purposes": [
      "HASH",
      "STATUS"
    ],
    "active": true
  },
  "fake": {
    "caseId": "C3",
    "grant": "GD",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "FACE_PAST",
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "protect": {
    "caseId": "C3",
    "grant": "GP",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "PROTECT",
      "STATUS"
    ],
    "active": true
  },
  "cancel": {
    "caseId": "C3",
    "grant": "GC",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "CANCEL"
    ],
    "active": true,
    "registration": "Z1"
  },
  "denied": {
    "caseId": "C1",
    "active": false
  },
  "direct": {
    "caseId": "C2",
    "grant": "GN",
    "sites": [
      "REDDIT"
    ],
    "purposes": [
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "noAI": {
    "caseId": "C1",
    "grant": "GM",
    "sites": [
      "META"
    ],
    "purposes": [
      "PUBLIC"
    ],
    "active": true
  },
  "copyFake": {
    "caseId": "C3",
    "grant": "GX",
    "sites": [
      "META",
      "REDDIT"
    ],
    "purposes": [
      "HASH",
      "STATUS"
    ],
    "active": true
  },
  "metaProtect": {
    "caseId": "C1",
    "grant": "GMP",
    "sites": [
      "META"
    ],
    "purposes": [
      "PROTECT",
      "STATUS"
    ],
    "active": true
  },
  "readMeta": {
    "caseId": "C2",
    "grant": "GSQH1",
    "sites": [
      "META"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "QH1"
    ],
    "active": true
  },
  "readReddit": {
    "caseId": "C2",
    "grant": "GSQH2",
    "sites": [
      "REDDIT"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "QH2"
    ],
    "active": true
  },
  "readEnroll": {
    "caseId": "C3",
    "grant": "GSQP1",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "QP1"
    ],
    "active": true
  },
  "readCancel": {
    "caseId": "C3",
    "grant": "GSQC1",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "QC1"
    ],
    "active": true,
    "registration": "Z1"
  },
  "readFirst": {
    "caseId": "C1",
    "grant": "GSQ1",
    "sites": [
      "META"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "Q1"
    ],
    "active": true
  },
  "notify": {
    "caseId": "C3",
    "grant": "GZ",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "NOTICE"
    ],
    "registration": "Z1",
    "active": true
  },
  "notifyOff": {
    "caseId": "C3",
    "grant": "GZ",
    "active": false
  },
  "directFake": {
    "caseId": "C3",
    "grant": "GA",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "forum": {
    "caseId": "C1",
    "grant": "GR",
    "sites": [
      "REDDIT"
    ],
    "purposes": [
      "ACCOUNT",
      "PUBLIC"
    ],
    "active": true
  },
  "video": {
    "caseId": "C1",
    "grant": "GY",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "ACCOUNT",
      "PUBLIC"
    ],
    "active": true
  },
  "readAgain": {
    "caseId": "C2",
    "grant": "GAR",
    "sites": [
      "REDDIT"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "QH2"
    ],
    "active": true
  },
  "no": {
    "caseId": "C3",
    "active": false
  },
  "checkMeta": {
    "caseId": "C1",
    "grant": "G2M",
    "sites": [
      "META"
    ],
    "purposes": [
      "ACCOUNT",
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "restoreBlock": {
    "active": false,
    "caseId": "C2"
  },
  "revokeOnce": {
    "caseId": "C3",
    "grant": "GC2",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "CANCEL"
    ],
    "active": true,
    "registration": "Z1",
    "requestIds": [
      "QC1"
    ]
  },
  "multiF1": {
    "caseId": "C4",
    "grant": "G41",
    "sites": [
      "META"
    ],
    "active": true,
    "purposes": [
      "PUBLIC",
      "REPORT",
      "STATUS"
    ]
  },
  "multiY1": {
    "caseId": "C4",
    "grant": "G42",
    "sites": [
      "YOUTUBE"
    ],
    "active": true,
    "purposes": [
      "PUBLIC",
      "REPORT",
      "STATUS"
    ]
  },
  "multiR2": {
    "caseId": "C4",
    "grant": "G43",
    "sites": [
      "REDDIT"
    ],
    "active": true,
    "purposes": [
      "PUBLIC",
      "REPORT",
      "STATUS"
    ]
  },
  "pastFacebook": {
    "caseId": "C3",
    "grant": "GFP",
    "sites": [
      "META"
    ],
    "purposes": [
      "FACE_PAST"
    ],
    "active": true
  },
  "pastInstagram": {
    "caseId": "C3",
    "grant": "GIP",
    "sites": [
      "META"
    ],
    "purposes": [
      "FACE_PAST"
    ],
    "active": true
  },
  "pastYoutube": {
    "caseId": "C3",
    "grant": "GDP",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "FACE_PAST"
    ],
    "active": true
  },
  "pastReddit": {
    "caseId": "C3",
    "grant": "GRP",
    "sites": [
      "REDDIT"
    ],
    "purposes": [
      "FACE_PAST"
    ],
    "active": true
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-04 목적별 동의와 위임 범위 관리
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-12 다른 출처의 에이전트 열기 · PLJ-26 목적지와 본문을 건별 승인 · PLJ-35 위임 철회와 종료 정리

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 데스크·에이전트 통합 | 데스크·에이전트 통합 → PLJ-11, PLJ-12, PLJ-13, PLJ-18, PLJ-21, PLJ-30, PLJ-31 · 박준 · 가상 플랫폼·접수함 → PLJ-24, PLJ-34, PLJ-38 |
| 기능별 | 박준 · 사건·접수 | 조사·실행 | 조사·실행 → PLJ-05, PLJ-07, PLJ-08, PLJ-11, PLJ-12, PLJ-13, PLJ-25, PLJ-44 · 후보·신청 → PLJ-18, PLJ-21, PLJ-22, PLJ-24, PLJ-26, PLJ-34, PLJ-38 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
