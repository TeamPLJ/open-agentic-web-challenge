## 할 일

- 단서와 남은 한도로 허용된 기능만 고른다.
- 다음 작업　PLJ-12 다른 출처의 에이전트 열기

## 끝 조건 (이게 되면 Done)

- [ ] demo · 위임 G1 / Meta 계정 조회 · 잔여 6회 → Meta 조회 · lookup_profile
- [ ] 위임 범위 밖의 사이트 선택 → 다른 방법 선택
- [ ] 남은 횟수 0회 → 현재까지의 결과만 보고
- [ ] 남은 수단이 없거나 예산이 소진되면 결과와 미확인 이유를 남긴다.
- [ ] 한 곳이 거절해도 다른 허용 경로만 남는다.
- [ ] 첫 글과 다음 글 → 검색 6→5, 글 17 확인 5→4, Q1 전송 4→3, 글 18 확인 3→2, Q2 전송 2→1입니다. 같은 조사에서는 한도가 늘지 않습니다.
- [ ] 글 17 전송 후 글 18을 계획 → 글 17 신고 후 3회, 글 18 확인과 신고 후 1회가 남습니다. 재계획도 같은 잔여량을 읽습니다. 재개 시 이전 조사는 0회입니다. 상태 확인과 본인 등록 해지는 각각 새 권한을 확인합니다.
- [ ] 이성빈 · 세 방향 비교 → 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.
- [ ] C4 · 세 게시물 신고 → 필요한 양식만 모으고 미완료된 영상 요청과 보낼 수 있는 요청을 분리합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["검색할 계정 · demo · 위임 G1"] --> C{"허용된 검색 방법인가요?"}
    B["허용한 도구 · Meta 계정 조회 · 잔여 6회"] --> C
    C -->|예| D{"남은 횟수가 있나요?"}
    C -->|아니요| E["다른 방법 선택"]
    D -->|예| F["Meta 조회 · lookup_profile"] --> G["출처 연결"]
    D -->|아니요| H["현재까지의 결과만 보고"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　상황별 계획과 종료 조건표
- 제외　동의 판단 대행
- 경로 제안　`packages/agent/plan/` · `feat/plj-11-plan`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-05 | 사용자가 준 단서 | `caseId · kind · alias` | C1 · 계정 · demo |
| PLJ-10 | 사이트와 도구 | `network · sites · version` | desk · META meta_mock · YOUTUBE youtube_mock · REDDIT reddit_mock · 1 |
| 실행 설정 | 허용한 최대 시도 횟수 | `budget` | 6 |
| PLJ-10 | 허용 도구 목록 | `tools` | 8개 · 도구별 허용 여부 재확인 |

### Meta 조회 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 현재 사건 유지 |
| `site` | 플랫폼 | `META` | 허용한 곳 중 선택 |
| `action` | 호출 도구 | `lookup_profile` | 계정 단서로 결정 |
| `remaining` | 남은 횟수 | `6` | 사건 전체 한도 적용 |

계정 검색 → 공개 글 상세, 사본 → 지문 제출, 얼굴 → 과거 대조, 향후 보호 → 등록을 나눈다. 같은 목적·출처·단서를 되풀이하지 않는다. 예산은 사건 전체에서 차감하며 재계획이나 새 세션으로 초기화하지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-12 | 출처 세션 | 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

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
  "05": {
    "caseId": "C1",
    "kind": "ACCOUNT",
    "alias": "demo"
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
    "budget": 6
  }
}
```

**기대 출력**

```json
{
  "caseId": "C1",
  "site": "META",
  "action": "lookup_profile",
  "remaining": 6
}
```

**사본 지문**

```json
{
  "caseId": "C2",
  "site": "META",
  "action": "submit_hash",
  "remaining": 6
}
```

**글 조회**

```json
{
  "caseId": "C1",
  "site": "META",
  "action": "get_post_public",
  "remaining": 5
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "hash": {
    "caseId": "C2",
    "site": "META",
    "action": "submit_hash",
    "remaining": 6
  },
  "post": {
    "caseId": "C1",
    "site": "META",
    "action": "get_post_public",
    "remaining": 5
  },
  "report": {
    "caseId": "C1",
    "site": "META",
    "action": "submit_report",
    "remaining": 4
  },
  "past": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "match_past",
    "remaining": 6
  },
  "protect": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "enroll_protection",
    "remaining": 6
  },
  "cancel": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "cancel_protection",
    "remaining": 5
  },
  "status": {
    "caseId": "C1",
    "site": "META",
    "action": "report_status",
    "remaining": 1
  },
  "redditHash": {
    "caseId": "C2",
    "site": "REDDIT",
    "action": "submit_hash",
    "remaining": 5
  },
  "budget": {
    "caseId": "C1",
    "remaining": 0,
    "code": "OVER_BUDGET"
  },
  "second": {
    "caseId": "C1",
    "site": "META",
    "action": "submit_report",
    "remaining": 2
  },
  "metaProtect": {
    "caseId": "C1",
    "site": "META",
    "action": "enroll_protection",
    "remaining": 6
  },
  "readMeta": {
    "caseId": "C2",
    "site": "META",
    "action": "report_status",
    "remaining": 1
  },
  "readReddit": {
    "caseId": "C2",
    "site": "REDDIT",
    "action": "report_status",
    "remaining": 1
  },
  "readEnroll": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "report_status",
    "remaining": 1
  },
  "readCancel": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "report_status",
    "remaining": 1
  },
  "readFirst": {
    "caseId": "C1",
    "site": "META",
    "action": "report_status",
    "remaining": 1
  },
  "sendHashmeta": {
    "caseId": "C2",
    "site": "META",
    "action": "submit_hash",
    "remaining": 6
  },
  "sendHashreddit": {
    "caseId": "C2",
    "site": "REDDIT",
    "action": "submit_hash",
    "remaining": 5
  },
  "sendDirect": {
    "caseId": "C2",
    "site": "REDDIT",
    "action": "submit_report",
    "remaining": 5
  },
  "sendFake": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "submit_report",
    "remaining": 4
  },
  "sendFirst": {
    "caseId": "C1",
    "site": "META",
    "action": "submit_report",
    "remaining": 4
  },
  "sendSecond": {
    "caseId": "C1",
    "site": "META",
    "action": "submit_report",
    "remaining": 2
  },
  "sendProtect": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "enroll_protection",
    "remaining": 6
  },
  "sendCancel": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "cancel_protection",
    "remaining": 5
  },
  "queryFakeHash": {
    "caseId": "C3",
    "site": "META",
    "action": "submit_hash",
    "remaining": 6
  },
  "lookupYT": {
    "caseId": "C1",
    "site": "YOUTUBE",
    "action": "lookup_profile",
    "remaining": 5
  },
  "lookupR": {
    "caseId": "C1",
    "site": "REDDIT",
    "action": "lookup_profile",
    "remaining": 4
  },
  "lock": {
    "caseId": "C3",
    "remaining": 0,
    "code": "OVER_BUDGET"
  },
  "lockedC2": {
    "caseId": "C2",
    "remaining": 0,
    "code": "OVER_BUDGET"
  },
  "revokeOnce": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "cancel_protection",
    "remaining": 1
  },
  "readyIG": {
    "caseId": "C1",
    "site": "META",
    "action": "submit_report",
    "remaining": 4
  },
  "getIG": {
    "caseId": "C1",
    "site": "META",
    "action": "get_post_public",
    "remaining": 5
  },
  "multiF1": {
    "caseId": "C4",
    "site": "META",
    "action": "get_post_public",
    "remaining": 6
  },
  "multiF1Write": {
    "caseId": "C4",
    "site": "META",
    "action": "submit_report",
    "remaining": 3
  },
  "multiY1": {
    "caseId": "C4",
    "site": "YOUTUBE",
    "action": "get_post_public",
    "remaining": 5
  },
  "multiY1ReadyWrite": {
    "caseId": "C4",
    "site": "YOUTUBE",
    "action": "submit_report",
    "remaining": 1
  },
  "multiR2": {
    "caseId": "C4",
    "site": "REDDIT",
    "action": "get_post_public",
    "remaining": 4
  },
  "multiR2Write": {
    "caseId": "C4",
    "site": "REDDIT",
    "action": "submit_report",
    "remaining": 2
  },
  "pastFacebook": {
    "caseId": "C3",
    "site": "META",
    "action": "match_past",
    "remaining": 6
  },
  "pastInstagram": {
    "caseId": "C3",
    "site": "META",
    "action": "match_past",
    "remaining": 6
  },
  "pastYoutube": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "action": "match_past",
    "remaining": 6
  },
  "pastReddit": {
    "caseId": "C3",
    "site": "REDDIT",
    "action": "match_past",
    "remaining": 6
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-11 데스크의 조사 계획 만들기
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-12 다른 출처의 에이전트 열기 · PLJ-13 도구 호출과 정보 제한 · PLJ-32 여러 요청을 담은 사건 파일 복원

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 이성빈 · 데스크·에이전트 통합 | 단서·코어 연결 | 단서·코어 연결 → PLJ-25, PLJ-26 |
| 기능별 | 조사·실행 | 이성빈 · 사건·접수 | 후보·신청 → PLJ-19, PLJ-26 · 이성빈 · 사건·접수 → PLJ-31 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
