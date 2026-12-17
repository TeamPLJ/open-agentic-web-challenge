## 할 일

- 가상 신고 전 승인한 후보·사유·답 이력을 대조하고, 상태 조회는 원래 사이트와 허용 번호로 제한합니다. 지문 제출 또는 보호 등록 시 PLJ-25 입력이 필요합니다. 보호 해지 시 PLJ-38 입력이 필요합니다.

- 조회는 해당 출처의 권한과 한도를 확인합니다. 쓰기는 목적지와 본문을 승인한 요청에 한해 한 번 실행합니다. 아래 기본 예시는 Meta 신고입니다.
- 다음 작업　PLJ-27 모의 접수와 중복 요청 방지

## 끝 조건 (이게 되면 Done)

- [ ] Q1과 승인 내용 일치 · 잔여 4회 → 본문 네 항목 전송 1회 · 잔여 3회
- [ ] 글 18로 변경하거나 이름 필드 추가 → INVALID · 전송 0회
- [ ] 사용자가 이번 호출을 거절 → USER_DENIED · 전송 0회
- [ ] 같은 승인을 다시 제시 → 두 번째 호출 차단
- [ ] 남은 횟수가 0회 → 전송 없이 확인된 결과만 보고
- [ ] 전송 직후 응답이 끊김 → Q1 보존 · 재전송 없이 조회로 전환
- [ ] 사이트별 범위 → Meta·Reddit에서만 지문을, Meta·YouTube에서만 보호를 허용합니다. 과거 대조는 세 곳 모두 기능과 별도 동의를 확인합니다. 읽기도 매 시도마다 1회 차감합니다.
- [ ] 동시에 같은 승인을 두 번 사용 → 승인 소진·시도 기록·한도 차감을 함께 처리합니다. 사이트에는 도구 본문만 보냅니다. 다른 대상·권한·계정·세션·버전 또는 소진된 한도면 전송 0회입니다.
- [ ] 박준 · 브라우저 특징 추출 → match_past의 허용 본문은 query와 filter뿐입니다. 비교기와 기준이 없는 상태에서는 실제 과거 대조 호출이 0회입니다. J1 내부 대조는 합성 자료로 경계를 확인하는 독립 시험입니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.
- [ ] C4 · 세 게시물 신고 → 공통 답 전체를 보내지 않습니다. 승인한 서비스의 본문 네 칸만 한 번 보냅니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["한 번 승인한 Q1 · 글 17 · F2 · 사칭 · V1"] --> C{"승인과 요청이 같은가요?"}
    B["현재 전송 요청 · Meta · 세션 S1 · 잔여 4회"] --> C
    C -->|예| D{"승인과 횟수가 남았나요?"}
    C -->|아니요| E["불일치 · 전송 0회"]
    D -->|예| F["네 항목 전송 · 요청 Q1 · 1회 시도"] --> G["모의 접수"]
    D -->|아니요| H["전송 중지 · 사유 표시"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　도구별 전송 항목 검사 · 승인 사용과 호출 횟수 기록
- 제외　사건 전체 전송 · 응답 유실 시 재전송
- 경로 제안　`packages/agent/tools/` · `feat/plj-13-dispatch`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-04 | 현재 신고 권한 | `caseId · grant · active` | 사건 C1 · G1 유효 |
| PLJ-11 | 도구와 남은 횟수 | `action · remaining` | submit_report · 4회 |
| PLJ-12 | 실제 연결 | `origin · network · session · account` | meta.example · meta_mock · S1 · TEST |
| PLJ-22 | 확인한 대상 | `postId · version` | 글 17 · V1 |
| PLJ-24 | 지금 보낼 본문 | `postId · formId · category · requestId` | 글 17 · F2 · 사칭 · Q1 |
| PLJ-26 | 한 번만 쓸 승인 | `approved · once · body · version` | Q1 승인 · 미사용 · V1 |
| 사용자 | 호출 동의 | `callConsent` | 이 호출을 허용 |

### 가상 접수함에 보내는 값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `postId` | 글 번호 | `17` | 승인한 대상과 대조 |
| `formId` | 신고 양식 | `F2` | 서비스와 양식 확인 |
| `category` | 신고 사유 | `IMPERSONATION` | 승인한 사유 유지 |
| `requestId` | 요청 번호 | `Q1` | 초안 번호 그대로 사용 |

승인 사용과 시도 기록, 남은 횟수 변경을 함께 처리합니다. 검색과 글 확인 뒤 남은 4회에서 전송 후 3회가 됩니다. 승인 기록은 탭에만 남습니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-27 | submit_report | 가상 접수 시험용으로 제안한 도구입니다. 신고 본문만 보냅니다. |
| PLJ-28 | UNKNOWN_OUTCOME | 시도 후 응답이 끊기면 Q1을 보존하고 재전송을 막습니다. |
| PLJ-30 | report_status | 조회 동의를 확인한 뒤 요청 번호 Q1 하나로 접수 여부를 묻습니다. |
| PLJ-11 | 다음 계획 | 실제 시도 후 줄어든 잔여량만 계획에서 사용합니다. |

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
  "26": {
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
  },
  "extra": {
    "callConsent": true,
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
  "postId": "17",
  "formId": "F2",
  "category": "IMPERSONATION",
  "requestId": "Q1"
}
```

**탭에만 남는 시도 기록**

```json
{
  "site": "META",
  "requestId": "Q1",
  "attempted": true,
  "remaining": 3
}
```

**본문이 달라진 경우**

```json
{
  "code": "INVALID",
  "attempted": false
}
```

**호출을 거절한 경우**

```json
{
  "code": "USER_DENIED",
  "attempted": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "lookup_profile": {
    "alias": "demo"
  },
  "get_post_public": {
    "service": "FACEBOOK",
    "postId": "17"
  },
  "submit_hash": {
    "kind": "HASH",
    "ref": "HASH_DEMO",
    "requestId": "QH1"
  },
  "enroll_protection": {
    "kind": "PROTECT",
    "ref": "FUTURE_DEMO",
    "requestId": "QP1"
  },
  "report_status": {
    "requestId": "Q1"
  },
  "match_past": {
    "query": "PAST_DEMO",
    "filter": "VIDEO"
  },
  "submit_report": {
    "postId": "17",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q1"
  },
  "cancel_protection": {
    "kind": "CANCEL",
    "ref": "Z1",
    "requestId": "QC1"
  },
  "attempt": {
    "site": "META",
    "requestId": "Q1",
    "attempted": true,
    "remaining": 3
  },
  "denied": {
    "code": "USER_DENIED",
    "attempted": false
  },
  "invalid": {
    "code": "INVALID",
    "attempted": false
  },
  "redditHash": {
    "kind": "HASH",
    "ref": "HASH_DEMO",
    "requestId": "QH2"
  },
  "direct": {
    "postId": "62",
    "formId": "R2",
    "category": "NCII",
    "requestId": "QN1"
  },
  "second": {
    "postId": "18",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q2"
  },
  "fake": {
    "postId": "51",
    "formId": "Y1",
    "category": "SYNTHETIC",
    "requestId": "QD1"
  },
  "post62": {
    "service": "REDDIT",
    "postId": "62"
  },
  "post51": {
    "service": "YOUTUBE",
    "postId": "51"
  },
  "post18": {
    "service": "FACEBOOK",
    "postId": "18"
  },
  "notSent": {
    "code": "OVER_BUDGET",
    "attempted": false
  },
  "metaProtect": {
    "kind": "PROTECT",
    "ref": "FUTURE_DEMO",
    "requestId": "QP2"
  },
  "readMeta": {
    "requestId": "QH1"
  },
  "readReddit": {
    "requestId": "QH2"
  },
  "readEnroll": {
    "requestId": "QP1"
  },
  "readCancel": {
    "requestId": "QC1"
  },
  "readFirst": {
    "requestId": "Q1"
  },
  "sendHashmeta": {
    "site": "META",
    "requestId": "QH1",
    "attempted": true,
    "remaining": 5
  },
  "sendHashreddit": {
    "site": "REDDIT",
    "requestId": "QH2",
    "attempted": true,
    "remaining": 4
  },
  "sendDirect": {
    "site": "REDDIT",
    "requestId": "QN1",
    "attempted": true,
    "remaining": 4
  },
  "sendFake": {
    "site": "YOUTUBE",
    "requestId": "QD1",
    "attempted": true,
    "remaining": 4
  },
  "sendFirst": {
    "site": "META",
    "requestId": "Q1",
    "attempted": true,
    "remaining": 3
  },
  "sendSecond": {
    "site": "META",
    "requestId": "Q2",
    "attempted": true,
    "remaining": 1
  },
  "sendProtect": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "attempted": true,
    "remaining": 5
  },
  "sendCancel": {
    "site": "YOUTUBE",
    "requestId": "QC1",
    "attempted": true,
    "remaining": 4
  },
  "queryFakeHash": {
    "kind": "HASH",
    "ref": "HASH_DEMO",
    "requestId": "QX1"
  },
  "I2": {
    "postId": "17",
    "formId": "I2",
    "category": "IMPERSONATION",
    "requestId": "QDI2"
  },
  "postIG": {
    "service": "INSTAGRAM",
    "postId": "17"
  },
  "revokeOnce": {
    "site": "YOUTUBE",
    "requestId": "QC1",
    "attempted": true,
    "remaining": 0
  },
  "sendIG": {
    "site": "META",
    "requestId": "QDI2",
    "attempted": true,
    "remaining": 3
  },
  "multiF1Read": {
    "service": "FACEBOOK",
    "postId": "17"
  },
  "multiF1": {
    "postId": "17",
    "formId": "F1",
    "category": "SYNTHETIC",
    "requestId": "Q41"
  },
  "multiY1Read": {
    "service": "YOUTUBE",
    "postId": "51"
  },
  "multiY1Ready": {
    "postId": "51",
    "formId": "Y1",
    "category": "SYNTHETIC",
    "requestId": "Q42"
  },
  "multiR2Read": {
    "service": "REDDIT",
    "postId": "62"
  },
  "multiR2": {
    "postId": "62",
    "formId": "R2",
    "category": "SYNTHETIC",
    "requestId": "Q43"
  },
  "pastFacebook": {
    "site": "META",
    "attempted": false,
    "remaining": 6
  },
  "pastInstagram": {
    "site": "META",
    "attempted": false,
    "remaining": 6
  },
  "pastYoutube": {
    "site": "YOUTUBE",
    "attempted": false,
    "remaining": 6
  },
  "pastReddit": {
    "site": "REDDIT",
    "attempted": false,
    "remaining": 6
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-13 도구 호출과 정보 제한
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-11 데스크의 조사 계획 만들기 · PLJ-26 목적지와 본문을 건별 승인 · PLJ-28 응답 유실과 중복 방지

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 박준 · 가상 플랫폼·접수함 | 박준 · 가상 플랫폼·접수함 → PLJ-15, PLJ-16, PLJ-17, PLJ-27, PLJ-36, PLJ-45 · 단서·코어 연결 → PLJ-46 |
| 기능별 | 조사·실행 | 박준 · 사건·접수 | 후보·신청 → PLJ-15, PLJ-16, PLJ-17, PLJ-19, PLJ-28, PLJ-45 · 박준 · 사건·접수 → PLJ-27, PLJ-36, PLJ-39 |

동일 계정·세션·본문과 1회 승인 차단 시험을 통과해야 쓰기 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
