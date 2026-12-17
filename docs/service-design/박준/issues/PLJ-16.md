## 할 일

- 가상 YouTube의 공개 채널과 영상 단서를 구분한다.
- 다음 작업　PLJ-18 출처별 후보 통합과 중복 제거

## 끝 조건 (이게 되면 Done)

- [ ] 별명 demo / 영상 51 · 52 → 영상 2건 · 51 · 52
- [ ] 공개 채널을 읽지 못함 → 조회 실패 · 재확인
- [ ] 별명 empty 검색 → 일치 없음 · NO_MATCH
- [ ] 지원하지 않는 지문 제출을 요청하면 호출 전에 막는다.
- [ ] 같은 계정에서 두 영상을 따로 반환한다.
- [ ] YouTube 도구 → 공개 계정·영상, 신고·조회, 과거 대조, 합성 보호와 해지를 시험합니다. 지문과 사칭 보호는 거부합니다.
- [ ] YouTube 공개 검색 → 연결된 YouTube 서버가 alias=demo를 받아 공개 목록 51·52를 반환합니다. 얼굴 대조와 세션 목적을 분리합니다. 얼굴 대조 중 이름 검색으로 우회하지 않습니다. 읽기 실패는 재확인, 빈 목록은 재계획입니다.
- [ ] 박준 · 브라우저 특징 추출 → 공개 채널명 검색은 얼굴 대조와 별개입니다. 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["공개 채널 검색 · 별명 demo"] --> C{"공개 조회에 성공했나요?"}
    B["가상 YouTube · 영상 51 · 52"] --> C
    C -->|예| D{"일치한 영상이 있나요?"}
    C -->|아니요| E["조회 실패 · 재확인"]
    D -->|예| F["영상 2건 · 51 · 52"] --> G["후보 통합"]
    D -->|아니요| H["일치 없음 · NO_MATCH"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　YouTube 조회와 지원 범위
- 제외　실제 영상 다운로드
- 경로 제안　`apps/sites/youtube/` · `feat/plj-16-channel`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 호출 본문 | `alias` | demo |
| PLJ-14 | 가상 게시물 | `byService.YOUTUBE` | YouTube · 51, 52 |
| 사이트 | 응답 또는 요청이 시작된 플랫폼 | `originSite` | YouTube |
| 사이트 | 플랫폼 안의 개별 서비스 | `service` | YouTube |
| 사이트 | 공개 자료를 조회할 수 있는지 | `publicLookup` | true |

### 영상 2건 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `YOUTUBE` | 요청한 사이트 유지 |
| `service` | 서비스 | `YOUTUBE` | 선택한 채널 범위 |
| `code` | 처리 상태 | `MATCH` | 일치한 영상 존재 |
| `posts` | 후보 번호 | `51 / 52` | 두 영상을 따로 유지 |

공개 이름 검색과 얼굴 대조는 별개다. 영상 위치와 AI 변경 설명은 해당 양식을 택할 때만 받는다. 얼굴 검색 도중 이름 검색으로 후보를 우회 공개하지 않는다.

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
    "originSite": "YOUTUBE",
    "service": "YOUTUBE",
    "publicLookup": true
  }
}
```

**기대 출력**

```json
{
  "site": "YOUTUBE",
  "service": "YOUTUBE",
  "code": "MATCH",
  "posts": [
    "51",
    "52"
  ]
}
```

**일치 없음**

```json
{
  "site": "YOUTUBE",
  "code": "NO_MATCH"
}
```

**조회 실패**

```json
{
  "site": "YOUTUBE",
  "code": "LOOKUP_FAILED"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "none": {
    "site": "YOUTUBE",
    "code": "NO_MATCH"
  },
  "failed": {
    "site": "YOUTUBE",
    "code": "LOOKUP_FAILED"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-16 가상 YouTube 조회 구현
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-13 도구 호출과 정보 제한 · PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-20 플랫폼 안에서 비교 결과 변환

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 박준 · 가상 플랫폼·접수함 | 단서·코어 연결 | 데스크·에이전트 통합 → PLJ-18, PLJ-19 |
| 기능별 | 후보·신청 | 박준 · 사건·접수 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
