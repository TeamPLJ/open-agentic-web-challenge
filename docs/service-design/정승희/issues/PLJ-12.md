## 할 일

- 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다.
- 다음 작업　PLJ-13 도구 호출과 정보 제한

## 끝 조건 (이게 되면 Done)

- [ ] Meta · meta_mock / 위임 G1 · 정의 읽기와 탐색 → 연결 S1 · 계정 TEST
- [ ] 출처 읽기를 거절 → 거절한 접촉 차단
- [ ] 실제 연결 이름이 다름 → 연결 거부 · INVALID
- [ ] 이름·출처·응답 형식이 다르면 INVALID, 거절은 ORIGIN_DENIED로 알린다.
- [ ] 거절한 곳은 첫 네트워크 요청조차 없고 다른 이름도 열지 않는다.
- [ ] 연결 거부 → 이름·정의가 맞지 않으면 INVALID를 반환합니다. 해당 도구를 호출하지 않고 중단 이유를 알립니다.
- [ ] 주소가 다른 출처로 바뀜 → 공개 GET은 자격을 싣지 않습니다. 새 출처와 목적을 제시하고 동의받은 뒤에만 읽습니다. 출처 거절·잘못된 이름·CORS 실패 시 대상 호출을 멈추고 이유를 표시합니다.
- [ ] 정승희 · 두 모델 교차검증 → C3 단일 영상 예시는 GD·SD입니다. 다른 서비스는 해당 출처의 동의와 세션을 다시 확인합니다. 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.
- [ ] C4 · 세 게시물 신고 → 가상 Meta와 Reddit의 출처 허용은 서로 대체할 수 없습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["조회 대상 · Meta · meta_mock"] --> C{"출처와 탐색을 허용했나요?"}
    B["브라우저의 동의 · 위임 G1 · 정의 읽기와 탐색"] --> C
    C -->|예| D{"이름과 출처가 맞나요?"}
    C -->|아니요| E["거절한 접촉 차단"]
    D -->|예| F["연결 S1 · 계정 TEST"] --> G["도구 호출"]
    D -->|아니요| H["연결 거부 · INVALID"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　출처별 승인과 세션 검사
- 제외　상대 서버에서 에이전트 실행
- 경로 제안　`packages/agent/session/` · `feat/plj-12-origin`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-11 | 선택한 도구 | `caseId · site · action · remaining` | C1 · Meta · lookup_profile · 6 |
| PLJ-37 | 실행 환경 | `network · router · ready · context` | desk · default · true · private |
| PLJ-10 | 사이트와 도구 | `network · sites · version` | desk · META meta_mock · YOUTUBE youtube_mock · REDDIT reddit_mock · 1 |
| 확인값 | 사이트의 공개 정의를 읽는 데 동의했는지 | `manifestConsent` | true |
| 확인값 | 다른 출처의 에이전트 탐색을 허용했는지 | `discoverConsent` | true |
| 확인값 | 실제 연결할 네트워크의 정확한 이름 | `exact` | meta_mock |
| 확인값 | 허용한 사이트의 정확한 출처 주소 | `origin` | https://meta.example |
| PLJ-10 | 허용 도구 목록 | `tools` | 8개 · 도구별 허용 여부 재확인 |

### 연결 S1 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 연결할 사건 유지 |
| `grant` | 위임 번호 | `G1` | 현재 권한 확인 |
| `site` | 플랫폼 | `META` | 계획의 사이트 |
| `origin` | 출처 주소 | `https://meta.example` | 승인한 주소 확인 |
| `network` | 연결 이름 | `meta_mock` | 정의와 대조 |
| `session` | 연결 번호 | `S1` | 새 연결에 부여 |
| `account` | 접속 계정 | `TEST` | 사이트에서 확인 |
| `remaining` | 남은 횟수 | `6` | 이전 횟수 유지 |

매니페스트를 받기 전 출처 동의, MCP 탐색 전 별도 동의, 실제 호출은 PLJ-13에서 재확인한다. 정의 파일을 포함해 추가 접촉마다 승인 범위를 다시 확인한다. 세션은 사건·위임·출처·계정·정확한 이름에 묶인다. 상대는 라우터와 키를 바꿀 수 없다. 복원·해지는 새 세션을 쓴다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-18 | 후보 | 같은 대상을 합치고 다른 글을 따로 남긴다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| PLJ-19 | INVALID | 응답 형식이나 이름이 다르면 도구를 열지 않습니다. |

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
    "action": "lookup_profile",
    "remaining": 6
  },
  "37": {
    "network": "desk",
    "router": "default",
    "ready": true,
    "context": "private"
  },
  "10": {
    "network": "desk",
    "sites": {
      "META": "meta_mock",
      "YOUTUBE": "youtube_mock",
      "REDDIT": "reddit_mock"
    },
    "version": 1,
    "tools": [
      "lookup_profile",
      "get_post_public",
      "submit_hash",
      "enroll_protection",
      "report_status",
      "match_past",
      "submit_report",
      "cancel_protection"
    ]
  },
  "extra": {
    "manifestConsent": true,
    "discoverConsent": true,
    "exact": "meta_mock",
    "origin": "https://meta.example"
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
  "network": "meta_mock",
  "session": "S1",
  "account": "TEST",
  "remaining": 6
}
```

**사본 지문**

```json
{
  "caseId": "C2",
  "grant": "GH",
  "site": "META",
  "origin": "https://meta.example",
  "network": "meta_mock",
  "session": "SH",
  "account": "TEST",
  "remaining": 6
}
```

**과거 찾기**

```json
{
  "caseId": "C3",
  "grant": "GD",
  "site": "YOUTUBE",
  "origin": "https://youtube.example",
  "network": "youtube_mock",
  "session": "SD",
  "account": "TEST",
  "remaining": 6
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
    "network": "meta_mock",
    "session": "SH",
    "account": "TEST",
    "remaining": 6
  },
  "past": {
    "caseId": "C3",
    "grant": "GD",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SD",
    "account": "TEST",
    "remaining": 6
  },
  "protect": {
    "caseId": "C3",
    "grant": "GP",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SP",
    "account": "TEST",
    "remaining": 6
  },
  "cancel": {
    "caseId": "C3",
    "grant": "GC",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SC",
    "account": "TEST",
    "remaining": 5
  },
  "denied": {
    "site": "META",
    "code": "ORIGIN_DENIED"
  },
  "redditHash": {
    "caseId": "C2",
    "grant": "GH",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SRH",
    "account": "TEST",
    "remaining": 5
  },
  "direct": {
    "caseId": "C2",
    "grant": "GN",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SN",
    "account": "TEST",
    "remaining": 6
  },
  "second": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S1",
    "account": "TEST",
    "remaining": 2
  },
  "metaProtect": {
    "caseId": "C1",
    "grant": "GMP",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SMP",
    "account": "TEST",
    "remaining": 6
  },
  "readMeta": {
    "caseId": "C2",
    "grant": "GSQH1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SSQH1",
    "account": "TEST",
    "remaining": 1
  },
  "readReddit": {
    "caseId": "C2",
    "grant": "GSQH2",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SSQH2",
    "account": "TEST",
    "remaining": 1
  },
  "readEnroll": {
    "caseId": "C3",
    "grant": "GSQP1",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SSQP1",
    "account": "TEST",
    "remaining": 1
  },
  "readCancel": {
    "caseId": "C3",
    "grant": "GSQC1",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SSQC1",
    "account": "TEST",
    "remaining": 1
  },
  "readFirst": {
    "caseId": "C1",
    "grant": "GSQ1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SSQ1",
    "account": "TEST",
    "remaining": 1
  },
  "queryFakeHash": {
    "caseId": "C3",
    "grant": "GX",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SX",
    "account": "TEST",
    "remaining": 6
  },
  "notice": {
    "caseId": "C3",
    "grant": "GZ",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SZ",
    "account": "TEST",
    "remaining": 0
  },
  "lookupYT": {
    "caseId": "C1",
    "grant": "GY",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SY",
    "account": "TEST",
    "remaining": 5
  },
  "lookupR": {
    "caseId": "C1",
    "grant": "GR",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SR",
    "account": "TEST",
    "remaining": 4
  },
  "readAgain": {
    "caseId": "C2",
    "grant": "GAR",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SAR",
    "account": "TEST",
    "remaining": 1
  },
  "checkMeta": {
    "caseId": "C1",
    "grant": "G2M",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S2M",
    "account": "TEST",
    "remaining": 6
  },
  "invalid": {
    "site": "META",
    "code": "INVALID"
  },
  "revokeOnce": {
    "caseId": "C3",
    "grant": "GC2",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SC2",
    "account": "TEST",
    "remaining": 1
  },
  "readyFirst": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S1",
    "account": "TEST",
    "remaining": 4
  },
  "readySecond": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S1",
    "account": "TEST",
    "remaining": 2
  },
  "readyDirect": {
    "caseId": "C2",
    "grant": "GN",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SN",
    "account": "TEST",
    "remaining": 5
  },
  "readyFake": {
    "caseId": "C3",
    "grant": "GD",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SD",
    "account": "TEST",
    "remaining": 4
  },
  "readyIG": {
    "caseId": "C1",
    "grant": "G2M",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S2M",
    "account": "TEST",
    "remaining": 4
  },
  "fromIG": {
    "caseId": "C1",
    "grant": "G2M",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S2M",
    "account": "TEST",
    "remaining": 5
  },
  "multiF1": {
    "caseId": "C4",
    "grant": "G41",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "S41",
    "network": "meta_mock",
    "remaining": 6
  },
  "multiF1Write": {
    "caseId": "C4",
    "grant": "G41",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "S41",
    "network": "meta_mock",
    "remaining": 3
  },
  "multiY1": {
    "caseId": "C4",
    "grant": "G42",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "S42",
    "network": "youtube_mock",
    "remaining": 5
  },
  "multiY1ReadyWrite": {
    "caseId": "C4",
    "grant": "G42",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "account": "TEST",
    "session": "S42",
    "network": "youtube_mock",
    "remaining": 1
  },
  "multiR2": {
    "caseId": "C4",
    "grant": "G43",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "account": "TEST",
    "session": "S43",
    "network": "reddit_mock",
    "remaining": 4
  },
  "multiR2Write": {
    "caseId": "C4",
    "grant": "G43",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "account": "TEST",
    "session": "S43",
    "network": "reddit_mock",
    "remaining": 2
  },
  "pastFacebook": {
    "caseId": "C3",
    "grant": "GFP",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SFP",
    "account": "TEST",
    "remaining": 6
  },
  "pastInstagram": {
    "caseId": "C3",
    "grant": "GIP",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SIP",
    "account": "TEST",
    "remaining": 6
  },
  "pastYoutube": {
    "caseId": "C3",
    "grant": "GDP",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SDP",
    "account": "TEST",
    "remaining": 6
  },
  "pastReddit": {
    "caseId": "C3",
    "grant": "GRP",
    "site": "REDDIT",
    "origin": "https://reddit.example",
    "network": "reddit_mock",
    "session": "SRP",
    "account": "TEST",
    "remaining": 6
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-12 다른 출처의 에이전트 열기
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-13 도구 호출과 정보 제한 · PLJ-37 브라우저 실행과 기본 라우터

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 단서·코어 연결 | 단서·코어 연결 → PLJ-25, PLJ-26 · 정승희 · 가상 플랫폼·접수함 → PLJ-38 |
| 기능별 | 조사·실행 | 정승희 · 사건·접수 | 후보·신청 → PLJ-18, PLJ-19, PLJ-26, PLJ-38 · 정승희 · 사건·접수 → PLJ-30 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
