## 할 일

- 같은 대상을 합치고 다른 글을 따로 남긴다.
- 다음 작업　PLJ-11 데스크의 조사 계획 만들기

## 끝 조건 (이게 되면 Done)

- [ ] 사건 C1 · Meta 연결 S1 / Facebook 글 17 선택 → 후보 K1 · Facebook · 17
- [ ] 다른 사건의 응답 도착 → 다른 사건의 응답 제외
- [ ] 같은 글을 주소와 검색으로 찾음 → 기존 후보에 출처 추가
- [ ] 얼굴 대조에서 플랫폼이 선택을 확인하기 전에는 위치를 받지 않는다.
- [ ] 같은 글의 두 단서는 한 후보, 다른 서비스의 같은 번호는 두 후보가 된다.
- [ ] 주소·검색·알림·직접 선택 병합 → 호출 시 묶은 사건과 세션을 확인하고 site·service·postId가 같을 때만 via를 중복 없는 목록으로 모읍니다. 다른 사건·철회된 위임·늦은 세션의 응답이면 후보를 추가하지 않습니다.
- [ ] 정승희 · 두 모델 교차검증 → 가상 PASS 두 개와 유효한 선택이 있어야 영상 51이 후보 D1이 됩니다. MATCH에 수량만 있으면 후보를 만들지 않습니다.
- [ ] C4 · 세 게시물 신고 → C4에서 세 위치는 별도 후보로 보존합니다. 같은 영상이라도 다른 출처의 위치는 합치지 않습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["현재 사건 · 사건 C1 · Meta 연결 S1"] --> C{"사건과 출처가 맞나요?"}
    B["조회 결과 · Facebook 글 17 선택"] --> C
    C -->|예| D{"처음 본 글인가요?"}
    C -->|아니요| E["다른 사건의 응답 제외"]
    D -->|예| F["후보 K1 · Facebook · 17"] --> G["상세 확인 계획"]
    D -->|아니요| H["기존 후보에 출처 추가"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　후보별 단서 묶음과 중복 검사
- 제외　사진 재전송
- 경로 제안　`packages/agent/candidates/` · `feat/plj-18-dedupe`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-15 | Meta 목록 | `site · service · code · posts` | Meta · Facebook · MATCH · 17 / 18 / 19 / 20 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-12 | 연결한 계정과 출처 | `site · origin · session · account` | Meta · https://meta.example · S1 · TEST |
| PLJ-12 | 연결 이름 | `network` | meta_mock |
| 확인값 | 진행 중인 사건 | `current` | C1 |
| 확인값 | 목록에서 사용자가 고른 대상 번호 | `selectedRow` | 17 |
| PLJ-12 | 탭에서 대조할 값 | `caseId · grant` | 사건 C1 · 동의 G1 |

### 후보 K1 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 연결한 사이트 |
| `service` | 서비스 | `FACEBOOK` | 결과의 서비스 |
| `postId` | 대상 번호 | `17` | 선택한 글 번호 |
| `caseId` | 사건 번호 | `C1` | 현재 사건 확인 |
| `candidate` | 후보 번호 | `K1` | 새 후보에 부여 |
| `via` | 확인 경로 | `SEARCH` | 검색 경로 보존 |

사건·사이트·서비스·글 번호를 키로 쓴다. 얼굴 경로는 PLJ-20의 선택된 결과만 허용한다. 이미 알고 있는 글과 공개 검색은 각각 출처를 남긴다. 알림은 새 단서로만 사용한다. 후보마다 PLJ-11에서 상세 확인을 계획한다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| PLJ-21 | 후보 근거 | 선택한 글과 확인된 정황을 사건별로 연결합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "15": {
    "site": "META",
    "service": "FACEBOOK",
    "code": "MATCH",
    "posts": [
      "17",
      "18",
      "19",
      "20"
    ]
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
  "12": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S1",
    "account": "TEST",
    "remaining": 6
  },
  "extra": {
    "current": "C1",
    "selectedRow": "17"
  }
}
```

**기대 출력**

```json
{
  "site": "META",
  "service": "FACEBOOK",
  "postId": "17",
  "caseId": "C1",
  "candidate": "K1",
  "via": [
    "SEARCH"
  ]
}
```

**합성물**

```json
{
  "site": "YOUTUBE",
  "service": "YOUTUBE",
  "postId": "51",
  "caseId": "C3",
  "candidate": "D1",
  "via": [
    "PLATFORM_CHOICE"
  ]
}
```

**중복 통합**

```json
{
  "site": "META",
  "service": "FACEBOOK",
  "postId": "17",
  "caseId": "C1",
  "candidate": "K1",
  "via": [
    "URL",
    "SEARCH"
  ]
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "fake": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C3",
    "candidate": "D1",
    "via": [
      "PLATFORM_CHOICE"
    ]
  },
  "merged": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "via": [
      "URL",
      "SEARCH"
    ]
  },
  "more": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "18",
    "caseId": "C1",
    "candidate": "K2",
    "via": [
      "SEARCH"
    ]
  },
  "notice": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "52",
    "caseId": "C3",
    "candidate": "D2",
    "via": [
      "NOTICE"
    ]
  },
  "direct": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C2",
    "candidate": "N1",
    "via": [
      "URL"
    ]
  },
  "insta": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K5",
    "via": [
      "SEARCH"
    ]
  },
  "video": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C1",
    "candidate": "K6",
    "via": [
      "SEARCH"
    ]
  },
  "forum": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C1",
    "candidate": "K7",
    "via": [
      "SEARCH"
    ]
  },
  "url": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "via": [
      "URL"
    ]
  },
  "fakeUrl": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C3",
    "candidate": "D1",
    "via": [
      "URL"
    ]
  },
  "multiF1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C4",
    "candidate": "K41",
    "via": [
      "URL"
    ]
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C4",
    "candidate": "K42",
    "via": [
      "URL"
    ]
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C4",
    "candidate": "K43",
    "via": [
      "URL"
    ]
  },
  "F1": {
    "caseId": "C2",
    "candidate": "N2",
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "via": [
      "URL"
    ]
  },
  "I1": {
    "caseId": "C3",
    "candidate": "D4",
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "via": [
      "URL"
    ]
  },
  "R1": {
    "caseId": "C3",
    "candidate": "D5",
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "via": [
      "URL"
    ]
  },
  "pastFacebook": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C3",
    "candidate": "D2",
    "via": [
      "PLATFORM_CHOICE"
    ]
  },
  "pastInstagram": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C3",
    "candidate": "D3",
    "via": [
      "PLATFORM_CHOICE"
    ]
  },
  "pastYoutube": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C3",
    "candidate": "D1",
    "via": [
      "PLATFORM_CHOICE"
    ]
  },
  "pastReddit": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C3",
    "candidate": "D6",
    "via": [
      "PLATFORM_CHOICE"
    ]
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-18 출처별 후보 통합과 중복 제거
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-06 링크에서 글 번호 읽기 · PLJ-15 가상 Meta 조회 구현 · PLJ-16 가상 YouTube 조회 구현 · PLJ-17 가상 Reddit 조회 구현 · PLJ-20 플랫폼 안에서 비교 결과 변환 · PLJ-34 보호 등록 알림 수신

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 단서·코어 연결 | 같은 역할에서 확인 |
| 기능별 | 후보·신청 | 정승희 · 사건·접수 | 조사·실행 → PLJ-11, PLJ-13 · 정승희 · 사건·접수 → PLJ-31 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
