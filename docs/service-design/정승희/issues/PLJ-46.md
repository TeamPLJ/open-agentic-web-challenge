## 할 일

- 플랫폼 안에서 SCRFD-10GF 검출 뒤 LVFace-B와 AdaFace R100을 각각 대조합니다. 보관을 끌 수 없으면 시작하지 않습니다. PDQ 선행 분기는 거리 30·31·32 재현 전까지 미확인입니다.
- 다음 작업　PLJ-20 플랫폼 안에서 비교 결과 변환

## 끝 조건 (이게 되면 Done)

- [ ] PAST_DEMO · 동영상 / 후보 L51 · 버전 V1 → 내부 작업 J1 · L51 · V1
- [ ] 대조 권한 또는 횟수 소진 → 대조 호출 0회
- [ ] 대상 버전 만료 → 작업 폐기 · 반환 없음
- [ ] 사건·세션·목적·사이트·버전이 바뀌면 작업 결과를 폐기한다.
- [ ] 대상 누락·잘못된 목적·만료 토큰이면 비교 호출이 0회다.
- [ ] J1 · L51 · DEMO_DUAL → 플랫폼 안에서 SCRFD-10GF 검출 뒤 LVFace-B와 AdaFace R100을 각각 대조합니다. 보관을 끌 수 없으면 시작하지 않습니다. PDQ 선행 분기는 거리 30·31·32 재현 전까지 미확인입니다.
- [ ] 정승희 · 두 모델 교차검증 → 둘 다 통과하면 후보, 한쪽만 통과하면 보류, 두 모델 모두 유효하게 미달하면 제외합니다. 계산 실패·누락은 INVALID입니다. 실제 응답 형식은 미확인입니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["가상 대조 요청 · PAST_DEMO · 동영상"] --> C{"목적과 한도가 맞나요?"}
    B["해당 서버 내부 자료 · DEMO_DUAL · V1"] --> C
    C -->|예| D{"대상과 버전이 유효한가요?"}
    C -->|아니요| E["대조 호출 0회"]
    D -->|예| F["내부 작업 J1 · L51 · V1"] --> G["플랫폼 내부 비교"]
    D -->|아니요| H["작업 폐기 · 반환 없음"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　서버 내부 대조 작업표와 격리 시험
- 제외　실제 얼굴 전송·복호화
- 경로 제안　`packages/match/resolve/` · `feat/plj-46-site-match`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 호출 본문 | `query · filter` | PAST_DEMO · VIDEO |
| PLJ-14 | 가상 게시물 | `byService.YOUTUBE` | YouTube · 51, 52 |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 사이트 | 확인할 플랫폼 | `site` | YouTube |
| 사이트 | 허용된 사용 범위 | `scope` | TEST |
| 사이트 | 본인과 대상에 대한 확인을 마쳤는지 | `verified` | true |
| 사이트 | 기준 버전 | `version` | V1 |
| 사이트 | 이번 요청에 한정한 사용 목적 | `purpose` | FACE_PAST |
| 사이트 | 대상의 유효 여부 | `current` | true |
| 사이트 | 허용된 조회 횟수가 남아 있는지 | `limitAvailable` | true |

### 플랫폼 안에서만 쓰는 값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `YOUTUBE` | 선택한 사이트 |
| `job` | 대조 작업 | `J1` | 내부에서 새로 발급 |
| `localItem` | 내부 후보 | `L51` | 사이트 자료와 연결 |
| `localTemplate` | 내부 기준표 | `DEMO_DUAL` | 가상 기준표만 사용 |
| `version` | 버전 | `V1` | 비교 시점의 버전 |

대조 작업 번호·내부 자료 번호·합성 기준표는 서버 밖으로 나가지 않는다. 가상 자료에서만 허용된 조회와 조건 필터를 쓴다. 대상 확인·본인 확인·조회 한도와 임시 자료 만료를 검사한다. 기기 참조나 사진을 받아 풀지 않는다. 내부 실패도 PLJ-20에서 공개 가능한 결과만 골라 PLJ-19에 넘긴다. 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-20 | 대조 결과 | 플랫폼 안에서 후보별 판정을 해석하고 선택한 대상만 돌려준다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "13": {
    "query": "PAST_DEMO",
    "filter": "VIDEO"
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
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "site": "YOUTUBE",
    "scope": "TEST",
    "verified": true,
    "version": "V1",
    "purpose": "FACE_PAST",
    "current": true,
    "limitAvailable": true
  }
}
```

**기대 출력**

```json
{
  "site": "YOUTUBE",
  "job": "J1",
  "localItem": "L51",
  "localTemplate": "DEMO_DUAL",
  "version": "V1"
}
```

**대상 누락**

```json
{
  "site": "YOUTUBE",
  "review": "HOLD"
}
```

**확인 기한 만료**

```json
{
  "code": "INVALID"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "missing": {
    "site": "YOUTUBE",
    "review": "HOLD"
  },
  "expired": {
    "code": "INVALID"
  },
  "pastFacebook": {
    "site": "META",
    "job": "J2",
    "localItem": "LF17",
    "localTemplate": "DEMO_DUAL",
    "version": "V1"
  },
  "pastInstagram": {
    "site": "META",
    "job": "J3",
    "localItem": "LI17",
    "localTemplate": "DEMO_DUAL",
    "version": "V1"
  },
  "pastYoutube": {
    "site": "YOUTUBE",
    "job": "J1",
    "localItem": "L51",
    "localTemplate": "DEMO_DUAL",
    "version": "V1"
  },
  "pastReddit": {
    "site": "REDDIT",
    "job": "J6",
    "localItem": "LR62",
    "localTemplate": "DEMO_DUAL",
    "version": "V1"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-46 플랫폼 서버의 대조 대상 연결
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-13 도구 호출과 정보 제한 · PLJ-20 플랫폼 안에서 비교 결과 변환 · PLJ-44 기기에서 기준 자료 준비와 해제

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 정승희 · 가상 플랫폼·접수함 | 같은 역할에서 확인 |
| 기능별 | 조사·실행 | 정승희 · 사건·접수 | 같은 역할에서 확인 |

PLJ-43에서 해당 자료와 기능의 사용 범위를 확인하기 전에는 합성 예시로만 시험합니다.
