## 할 일

- 세 유형을 반복해서 확인할 수 있는 가상 플랫폼 자료를 준비한다.
- 다음 작업　PLJ-15 가상 Meta 조회 구현

## 끝 조건 (이게 되면 Done)

- [ ] 가상 자료만 허용 / demo · 빈 결과용 empty → 사이트 3곳 · 서비스별 글 목록
- [ ] 목록에 없는 자료 선택 → 자료 준비 중단
- [ ] 실계정 자료가 포함됨 → 실제 자료 제외 후 재확인
- [ ] 허용 기록이 없거나 실제 자료가 섞이면 세팅을 중단한다.
- [ ] 없는 별명·같은 번호의 다른 서비스·여러 후보를 구분한다.
- [ ] 시험마다 새 접수함 준비 → 빈 상태·기존 접수·저장 직후 응답 유실을 각기 초기화하고 시험 계정과 저장 수를 남깁니다. 앞 시험 결과가 남거나 실계정이 섞이면 초기화 전까지 중지합니다.
- [ ] 정승희 · 두 모델 교차검증 → DEMO_DUAL는 플랫폼 내부 시험표입니다. YouTube에 가상 영상 51·52를 준비하고 권한과 사건을 매번 초기화합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["허용 범위 · 가상 자료만 허용"] --> C{"허용 목록에 있나요?"}
    B["시험용 계정 · demo · 빈 결과용 empty"] --> C
    C -->|예| D{"가상 자료로만 구성됐나요?"}
    C -->|아니요| E["자료 준비 중단"]
    D -->|예| F["사이트 3곳 · 서비스별 글 목록"] --> G["Meta 조회"]
    D -->|아니요| H["실제 자료 제외 후 재확인"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　사이트별 가상 계정·자료 목록
- 제외　실제 피해물
- 경로 제안　`apps/sites/fixtures/` · `feat/plj-14-seed`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 시험 자료 | 선택한 시험 자료 | `fixture` | demo |

### 사이트 3곳 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `sites` | 대상 사이트 | `META / YOUTUBE / REDDIT` | 가상 사이트만 포함 |
| `alias` | 계정 별명 | `demo` | 결과가 있는 계정 |
| `byService` | 서비스별 글 | `FACEBOOK 17 / 18 / 19 / 20 · INSTAGRAM 17 · YOUTUBE 51 / 52 · REDDIT 17 / 62` | 같은 번호도 따로 저장 |
| `emptyAlias` | 결과 없는 별명 | `empty` | 빈 결과 시험용 |
| `mockQueries` | 시험용 별칭 | `HASH_DEMO / PAST_DEMO / FUTURE_DEMO` | 미리 정한 자료만 사용 |

Facebook 17·18은 서로 다른 사칭 정황, 19는 이름만 유사, 20은 사용자가 제외할 예시다. YouTube 51·52는 플랫폼 안에서 고르는 후보, Reddit 62는 직접 단서 예시다. 사람 사진이나 실계정은 넣지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-15 | Meta 목록 | 가상 Meta 안에서 서비스별 공개 계정 후보를 찾는다. |
| PLJ-16 | YouTube 목록 | 가상 YouTube의 공개 채널과 영상 단서를 구분한다. |
| PLJ-17 | Reddit 목록 | 가상 Reddit의 공개 사용자와 글 단서를 찾는다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "fixture": "demo"
  }
}
```

**기대 출력**

```json
{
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
}
```

**일치 없음**

```json
{
  "code": "INVALID",
  "sites": []
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "none": {
    "code": "INVALID",
    "sites": []
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-14 가상 게시물과 계정 데이터 준비
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-15 가상 Meta 조회 구현 · PLJ-16 가상 YouTube 조회 구현 · PLJ-17 가상 Reddit 조회 구현 · PLJ-40 세 유형과 사건 복원 통합 시험

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 단서·코어 연결 | 단서·코어 연결 → PLJ-46 |
| 기능별 | 정승희 · 사건·접수 | 조사·실행 | 후보·신청 → PLJ-15, PLJ-16, PLJ-17, PLJ-40, PLJ-45 · 조사·실행 → PLJ-46 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
