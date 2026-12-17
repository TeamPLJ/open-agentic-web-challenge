## 할 일

- 선택된 글이나 공개 프로필의 맥락을 해당 대상에 묶는다.
- 다음 작업　PLJ-21 세 유형별 근거와 후보 연결

## 끝 조건 (이게 되면 Done)

- [ ] Facebook 글 17 / Meta · 글 17 · V1 → 허위 소개 · FALSE_BIO
- [ ] 다른 서비스의 글 17을 받음 → 다른 글의 정보 제외
- [ ] 이전 버전의 글이 도착 → 검증 전까지 보류
- [ ] 허용 밖 필드·이전 버전·다른 글은 확인 후보로 만들지 않는다.
- [ ] 이름뿐인 경우와 서로 다른 사칭 정황 두 건을 구분한다.
- [ ] 공개 위치 재확인 → FACEBOOK 17·18, REDDIT 62, YOUTUBE 51을 각각 service와 postId로 조회한 뒤 현재 버전을 비교합니다. 같은 번호라도 다른 서비스이거나 버전이 바뀌면 이전 확인과 승인을 폐기합니다.
- [ ] C4 → 공개 정보로 게시물 버전을 확인합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["공개 글 조회 · Facebook 글 17"] --> C{"서비스와 글이 같은가요?"}
    B["가상 게시물 · Meta · 글 17 · V1"] --> C
    C -->|예| D{"공개한 최신 정보인가요?"}
    C -->|아니요| E["다른 글의 정보 제외"]
    D -->|예| F["허위 소개 · FALSE_BIO"] --> G["피해 근거 대조"]
    D -->|아니요| H["검증 전까지 보류"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　서비스·글별 단서 응답
- 제외　플랫폼 사진 전송
- 경로 제안　`apps/sites/posts/` · `feat/plj-45-public-post`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 호출 본문 | `service · postId` | Facebook · 17 |
| PLJ-14 | 가상 게시물 | `byService.FACEBOOK` | Facebook · 17, 18, 19, 20 |
| 사이트 | 확인할 플랫폼 | `site` | Meta |

### 허위 소개 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 응답 출처 확인 |
| `service` | 서비스 | `FACEBOOK` | 요청한 서비스 확인 |
| `postId` | 대상 번호 | `17` | 같은 글인지 대조 |
| `signal` | 공개 정황 | `FALSE_BIO` | 공개된 허위 소개 |
| `version` | 버전 | `V1` | 조회 시점의 버전 |

공개 정보의 가상 분류만 반환한다. FALSE_BIO는 허위 소개, FALSE_ACCOUNT는 본인을 자처한 계정, NAME_ONLY는 동명이인 가능성이다. 얼굴 경로의 위치는 먼저 PLJ-20의 선택을 거친다. 사진 키나 점수는 반환하지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-21 | 유형별 근거 | 각 후보마다 해당 피해를 뒷받침하는 자료를 묶는다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| PLJ-24 | 신고 초안 | 선택한 글마다 신고 초안을 만들고 부족한 칸만 다시 묻는다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "13": {
    "service": "FACEBOOK",
    "postId": "17"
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
    "site": "META"
  }
}
```

**기대 출력**

```json
{
  "site": "META",
  "service": "FACEBOOK",
  "postId": "17",
  "signal": "FALSE_BIO",
  "version": "V1"
}
```

**둘째 대상**

```json
{
  "site": "META",
  "service": "FACEBOOK",
  "postId": "18",
  "signal": "FALSE_ACCOUNT",
  "version": "V1"
}
```

**이름만 일치**

```json
{
  "site": "META",
  "service": "FACEBOOK",
  "postId": "19",
  "signal": "NAME_ONLY",
  "version": "V1"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "second": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "18",
    "signal": "FALSE_ACCOUNT",
    "version": "V1"
  },
  "weak": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "19",
    "signal": "NAME_ONLY",
    "version": "V1"
  },
  "fake": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "signal": "CONTEXT",
    "version": "V1"
  },
  "direct": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "signal": "CONTEXT",
    "version": "V1"
  },
  "insta": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "signal": "FALSE_ACCOUNT",
    "version": "V1"
  },
  "multiF1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "signal": "CONTEXT",
    "version": "V1"
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "signal": "CONTEXT",
    "version": "V1"
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "signal": "CONTEXT",
    "version": "V1"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-45 공개 글·프로필의 단서 확인
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-13 도구 호출과 정보 제한 · PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-21 세 유형별 근거와 후보 연결

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 가상 플랫폼·접수함 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-19, PLJ-21 |
| 기능별 | 후보·신청 | 조사·실행 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
