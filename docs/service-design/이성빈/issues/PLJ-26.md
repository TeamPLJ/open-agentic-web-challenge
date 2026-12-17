## 할 일

- 초안과 현재 후보·사유·답 이력이 다르면 승인을 중단합니다. 내부 이력은 외부에 보내지 않습니다.

- 글 17의 신고 내용과 받을 곳을 보여 주고, 사용자가 승인한 한 건만 전송 단계로 넘깁니다.
- 다음 작업　PLJ-13 도구 호출과 정보 제한

## 끝 조건 (이게 되면 Done)

- [ ] Meta 신고 Q1을 한 번 승인 → 탭에 승인 1건 생성 · 이 단계의 전송 0회
- [ ] 두 사이트 중 Meta만 선택 → 나머지 사이트는 전송 0회
- [ ] 사용자가 승인을 거절 → USER_DENIED · 승인 발급 없음
- [ ] 글이 V2가 되거나 계정이 바뀜 → 기존 승인 폐기 · 다시 확인
- [ ] 사용·만료·철회한 승인을 제시 → 이전 승인으로 전송 0회
- [ ] 신고·지문·보호·해지 → 종류별로 한 초안만 받습니다. 신고는 대상 확인도 검사하고, 지문·보호는 별칭, 해지는 소유가 확인된 등록과 대조합니다. 승인 본문과 실제 인자·출처·세션 중 하나라도 다르면 실행하지 않습니다.
- [ ] 이성빈 · 세 방향 비교 → 영상 51은 플랫폼에서 선택한 GD·SD와 Y1·QD1의 본문만 승인합니다.
- [ ] C4 · 세 게시물 신고 → F1만 승인하면 R2 전송은 0회입니다. 값을 바꾼 초안의 이전 승인은 무효입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["글 17 · 사칭 신고 · 양식 F2 · 요청 Q1"] --> C{"대상과 권한이 맞나요?"}
    B["가상 Meta 사이트 · 계정 TEST · 세션 S1"] --> C
    C -->|예| D{"이 한 건을 승인했나요?"}
    C -->|아니요| E["대상과 권한 다시 확인"]
    D -->|예| F["한 번만 승인 · Q1 · 본문 네 항목"] --> G["도구 호출"]
    D -->|아니요| H["거절 기록 · 전송 중지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　건별 승인 화면 · 한 번만 쓸 수 있는 승인 기록
- 제외　요청 전송 · 승인 기록 외부 전달
- 경로 제안　`apps/desk/consent/` · `feat/plj-26-approve`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-04 | 신고 권한 | `caseId · grant · purposes · active` | 사건 C1 · G1으로 신고 허용 |
| PLJ-11 | 실행할 작업 | `site · action · remaining` | Meta 신고 접수 · 4회 남음 |
| PLJ-12 | 연결한 사이트 | `origin · network · account · session` | meta.example · meta_mock · TEST · S1 |
| PLJ-22 | 확인한 대상 | `postId · confirmed · version` | 글 17 · 사용자 확인 · V1 |
| PLJ-24 | 신고 본문 | `postId · formId · category · requestId` | 글 17 · F2 · 사칭 · Q1 |
| 사용자 | 선택한 범위 | `consent · version` | V1에 한 번만 허용 |

### 도구 호출 전에 확인할 값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId · grant` | 사건과 위임 | `C1 · G1` | 현재 신고 권한 대조 |
| `site · origin` | 받을 곳 | `META · https://meta.example` | 연결한 출처로 고정 |
| `account · session` | 계정과 세션 | `TEST · S1` | 다른 로그인에 사용 금지 |
| `network · action` | 연결과 도구 | `meta_mock · submit_report` | 승인한 목적지와 도구 |
| `body` | 신고 본문 | `17 · F2 · IMPERSONATION · Q1` | 초안의 네 값을 그대로 보관 |
| `version` | 대상 버전 | `V1` | 확인한 글이 바뀌면 폐기 |
| `approved · once` | 승인과 횟수 | `true · true` | 이 요청에 한 번만 사용 |

승인 화면에서 목적지와 보낼 네 항목을 함께 보여 줍니다. 계정·세션·본문 중 하나라도 바뀌면 다시 승인받습니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-24 | 신고 초안 | 양식의 표시 이름과 신청 자격은 화면에만 남깁니다. |
| PLJ-13 | submit_report | 승인과 대조한 뒤 본문 네 항목만 가상 사이트에 보냅니다. |
| PLJ-19 | USER_DENIED | 사용자가 거절한 요청은 실행 목록에서 뺍니다. |
| PLJ-25 | 지문·보호 요청 | kind · ref · requestId를 각 위임과 비교합니다. |
| PLJ-38 | 해지 요청 | 등록 Z1과 QC1에 한 번만 유효합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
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
  "11": {
    "caseId": "C1",
    "site": "META",
    "action": "submit_report",
    "remaining": 4
  },
  "12": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S1",
    "account": "TEST",
    "remaining": 4
  },
  "22": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "confirmed": true,
    "version": "V1"
  },
  "24": {
    "postId": "17",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q1"
  },
  "extra": {
    "consent": "ONCE",
    "version": "V1",
    "draftScope": {
      "candidate": "K1",
      "reason": "IMPERSONATION",
      "answerRevision": 1
    },
    "currentScope": {
      "candidate": "K1",
      "reason": "IMPERSONATION",
      "answerRevision": 1
    }
  }
}
```

**기대 출력**

```json
{
  "caseId": "C1",
  "grant": "G1",
  "site": "META",
  "origin": "https://meta.example",
  "account": "TEST",
  "session": "S1",
  "network": "meta_mock",
  "action": "submit_report",
  "body": {
    "postId": "17",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q1"
  },
  "once": true,
  "approved": true,
  "version": "V1"
}
```

**사용자가 거절한 경우**

```json
{
  "code": "USER_DENIED",
  "approved": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "hash": {
    "caseId": "C2",
    "grant": "GH",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "SH",
    "network": "meta_mock",
    "action": "submit_hash",
    "body": {
      "kind": "HASH",
      "ref": "HASH_DEMO",
      "requestId": "QH1"
    },
    "once": true,
    "approved": true
  },
  "protect": {
    "caseId": "C3",
    "grant": "GP",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "SP",
    "network": "youtube_mock",
    "action": "enroll_protection",
    "body": {
      "kind": "PROTECT",
      "ref": "FUTURE_DEMO",
      "requestId": "QP1"
    },
    "once": true,
    "approved": true
  },
  "cancel": {
    "caseId": "C3",
    "grant": "GC",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "SC",
    "network": "youtube_mock",
    "action": "cancel_protection",
    "body": {
      "kind": "CANCEL",
      "ref": "Z1",
      "requestId": "QC1"
    },
    "once": true,
    "approved": true
  },
  "no": {
    "code": "USER_DENIED",
    "approved": false
  },
  "fake": {
    "caseId": "C3",
    "grant": "GD",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "SD",
    "network": "youtube_mock",
    "action": "submit_report",
    "body": {
      "postId": "51",
      "formId": "Y1",
      "category": "SYNTHETIC",
      "requestId": "QD1"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "redditHash": {
    "caseId": "C2",
    "grant": "GH",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "account": "TEST",
    "session": "SRH",
    "network": "reddit_mock",
    "action": "submit_hash",
    "body": {
      "kind": "HASH",
      "ref": "HASH_DEMO",
      "requestId": "QH2"
    },
    "once": true,
    "approved": true
  },
  "direct": {
    "caseId": "C2",
    "grant": "GN",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "account": "TEST",
    "session": "SN",
    "network": "reddit_mock",
    "action": "submit_report",
    "body": {
      "postId": "62",
      "formId": "R2",
      "category": "NCII",
      "requestId": "QN1"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "second": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "S1",
    "network": "meta_mock",
    "action": "submit_report",
    "body": {
      "postId": "18",
      "formId": "F2",
      "category": "IMPERSONATION",
      "requestId": "Q2"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "metaProtect": {
    "caseId": "C1",
    "grant": "GMP",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SMP",
    "account": "TEST",
    "once": true,
    "approved": true,
    "action": "enroll_protection",
    "body": {
      "kind": "PROTECT",
      "ref": "FUTURE_DEMO",
      "requestId": "QP2"
    }
  },
  "queryFakeHash": {
    "caseId": "C3",
    "grant": "GX",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "SX",
    "network": "meta_mock",
    "action": "submit_hash",
    "body": {
      "kind": "HASH",
      "ref": "HASH_DEMO",
      "requestId": "QX1"
    },
    "once": true,
    "approved": true
  },
  "I2": {
    "caseId": "C1",
    "grant": "G2M",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "S2M",
    "network": "meta_mock",
    "action": "submit_report",
    "body": {
      "postId": "17",
      "formId": "I2",
      "category": "IMPERSONATION",
      "requestId": "QDI2"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "bad": {
    "approved": false,
    "code": "INVALID"
  },
  "revokeOnce": {
    "caseId": "C3",
    "grant": "GC2",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "SC2",
    "network": "youtube_mock",
    "action": "cancel_protection",
    "body": {
      "kind": "CANCEL",
      "ref": "Z1",
      "requestId": "QC1"
    },
    "once": true,
    "approved": true
  },
  "multiF1": {
    "caseId": "C4",
    "grant": "G41",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "S41",
    "network": "meta_mock",
    "action": "submit_report",
    "body": {
      "postId": "17",
      "formId": "F1",
      "category": "SYNTHETIC",
      "requestId": "Q41"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "multiY1Wait": {
    "caseId": "C4",
    "site": "YOUTUBE",
    "approved": false,
    "once": false
  },
  "multiY1Ready": {
    "caseId": "C4",
    "grant": "G42",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "S42",
    "network": "youtube_mock",
    "action": "submit_report",
    "body": {
      "postId": "51",
      "formId": "Y1",
      "category": "SYNTHETIC",
      "requestId": "Q42"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "multiR2": {
    "caseId": "C4",
    "grant": "G43",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "account": "TEST",
    "session": "S43",
    "network": "reddit_mock",
    "action": "submit_report",
    "body": {
      "postId": "62",
      "formId": "R2",
      "category": "SYNTHETIC",
      "requestId": "Q43"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-26 목적지와 본문을 건별 승인
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-12 다른 출처의 에이전트 열기 · PLJ-24 신고 초안 작성과 누락 검사 · PLJ-25 지문·보호 등록 초안 만들기 · PLJ-38 사이트 보호 등록 해지

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-13, PLJ-19, PLJ-28, PLJ-39 |
| 기능별 | 후보·신청 | 조사·실행 | 조사·실행 → PLJ-13 · 이성빈 · 사건·접수 → PLJ-39 |

동일 계정·세션·본문과 1회 승인 차단 시험을 통과해야 쓰기 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
