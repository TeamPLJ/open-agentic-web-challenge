## 할 일

- 가상 Reddit의 공개 사용자와 글 단서를 찾는다.
- 다음 작업　PLJ-18 출처별 후보 통합과 중복 제거

## 끝 조건 (이게 되면 Done)

- [ ] 별명 demo / 글 17 · 62 → 글 2건 · 17 · 62
- [ ] 공개 글을 읽지 못함 → 조회 실패 · 재확인
- [ ] 별명 empty 검색 → 일치 없음 · NO_MATCH
- [ ] 보호 등록을 지원한다고 응답하지 않는다.
- [ ] 다른 플랫폼과 번호가 같아도 각각 한 건으로 남긴다.
- [ ] Reddit 도구 → 공개 계정·글, 신고·조회와 지문, 조건부 과거 대조를 시험합니다. 보호·해지는 거부합니다.
- [ ] Reddit 공개 검색 → 현재 Reddit 연결에서 alias=demo를 받아 공개 글 17·62를 돌려줍니다. 주소로 들어온 글은 출처를 병합합니다. 이름 조회 실패와 0건을 구분하고 얼굴 보호 요청을 차단합니다.
- [ ] 정승희 · 두 모델 교차검증 →  Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["공개 사용자 검색 · 별명 demo"] --> C{"공개 조회에 성공했나요?"}
    B["가상 Reddit · 글 17 · 62"] --> C
    C -->|예| D{"일치한 글이 있나요?"}
    C -->|아니요| E["조회 실패 · 재확인"]
    D -->|예| F["글 2건 · 17 · 62"] --> G["후보 통합"]
    D -->|아니요| H["일치 없음 · NO_MATCH"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　Reddit 조회와 빈 결과 예시
- 제외　운영 정책 확정
- 경로 제안　`apps/sites/reddit/` · `feat/plj-17-profile`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 호출 본문 | `alias` | demo |
| PLJ-14 | 가상 게시물 | `byService.REDDIT` | Reddit · 17, 62 |
| 사이트 | 응답 또는 요청이 시작된 플랫폼 | `originSite` | Reddit |
| 사이트 | 플랫폼 안의 개별 서비스 | `service` | Reddit |
| 사이트 | 공개 자료를 조회할 수 있는지 | `publicLookup` | true |

### 글 2건 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `REDDIT` | 요청한 사이트 유지 |
| `service` | 서비스 | `REDDIT` | 공개 게시물만 확인 |
| `code` | 처리 상태 | `MATCH` | 일치한 글 존재 |
| `posts` | 후보 번호 | `17 / 62` | 다른 사이트와 구분 |

지문 제출은 지원하지만 향후 얼굴 보호 등록은 지원하지 않는다. 한국·미국 등 양식의 차이는 PLJ-23에서 판단한다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-18 | 후보 | 같은 대상을 합치고 다른 글을 따로 남긴다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "13": {
    "alias": "demo"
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
    "originSite": "REDDIT",
    "service": "REDDIT",
    "publicLookup": true
  }
}
```

**기대 출력**

```json
{
  "site": "REDDIT",
  "service": "REDDIT",
  "code": "MATCH",
  "posts": [
    "17",
    "62"
  ]
}
```

**일치 없음**

```json
{
  "site": "REDDIT",
  "code": "NO_MATCH"
}
```

**조회 실패**

```json
{
  "site": "REDDIT",
  "code": "LOOKUP_FAILED"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "none": {
    "site": "REDDIT",
    "code": "NO_MATCH"
  },
  "failed": {
    "site": "REDDIT",
    "code": "LOOKUP_FAILED"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-17 가상 Reddit 조회 구현
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-13 도구 호출과 정보 제한 · PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-23 서비스별 양식 9개와 지원 범위

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 단서·코어 연결 | 데스크·에이전트 통합 → PLJ-18, PLJ-19 |
| 기능별 | 후보·신청 | 정승희 · 사건·접수 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
