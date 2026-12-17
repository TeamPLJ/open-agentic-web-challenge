## 할 일

- 둘 다 통과하면 후보, 한쪽만 통과하면 보류, 두 모델 모두 유효하게 미달하면 제외합니다. 계산 실패·누락은 INVALID입니다. 실제 응답 형식은 미확인입니다.
- 다음 작업　PLJ-18 출처별 후보 통합과 중복 제거

## 끝 조건 (이게 되면 Done)

- [ ] 두 모델 PASS · 선택 → 선택된 영상 51만 공개
- [ ] 권한 철회 또는 보류 판정 → 보류·제외 · 위치 비공개
- [ ] 두 후보 모두 선택하지 않음 → 플랫폼 안에만 표시
- [ ] 한쪽이 FAIL이면 다른 쪽의 PASS와 합쳐 HOLD로 둡니다. ERROR와 FAIL을 구분합니다.
- [ ] 두 후보에서 선택 전 위치 0건, 선택한 뒤 해당 위치만 돌아온다.
- [ ] 서버의 작업 J1과 현재 선택 → 요청 당시의 탭 연결과 작업·버전·권한을 양쪽에서 확인합니다. 당사자가 선택하면 YouTube 영상 51만 돌려줍니다. 취소·만료·보류·다른 작업의 응답이면 위치와 내부 번호를 반환하지 않습니다.
- [ ] 정승희 · 두 모델 교차검증 → 가상 PASS 두 개와 유효한 선택이 있어야 영상 51이 후보 D1이 됩니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["내부 대조 작업 · YouTube · J1 · 버전 V1"] --> C{"권한과 판정이 유효한가요?"}
    B["대조 판정 · 두 모델 PASS · 선택"] --> C
    C -->|예| D{"직접 고른 후보인가요?"}
    C -->|아니요| E["보류·제외 · 위치 비공개"]
    D -->|예| F["영상 위치 · YouTube · 51"] --> G["후보 통합"]
    D -->|아니요| H["플랫폼 안에만 표시"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　판정 변환기와 플랫폼 선택 결과
- 제외　얼굴 모델 선정·실제 암호화
- 경로 제안　`packages/match/decision/` · `feat/plj-20-decision`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-46 | 플랫폼 내부 작업 | `site · job · localItem · localTemplate` | YouTube · J1 · L51 · DEMO_DUAL |
| PLJ-46 | 버전 | `version` | V1 |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 사이트 | 비교 결과 | `result` | lvFace PASS · adaFace PASS |
| 사이트 | 플랫폼에서 사용자가 해당 후보를 골랐는지 | `selectedOnSite` | true |
| 사이트 | 현재 자료 버전 | `currentVersion` | V1 |
| 사이트 | 위임의 목적과 유효 기간이 맞는지 | `grantValid` | true |
| 사이트 | 플랫폼 안에서만 쓰는 대조 작업 번호 | `job` | J1 |

### 영상 위치 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `YOUTUBE` | 작업 출처 유지 |
| `service` | 서비스 | `YOUTUBE` | 선택한 서비스 |
| `postId` | 대상 번호 | `51` | 선택한 영상만 공개 |
| `via` | 확인 경로 | `PLATFORM_CHOICE` | 사이트 안에서 선택 |
| `code` | 처리 상태 | `MATCH` | 선택과 권한 확인 |

둘 다 통과하면 후보, 한쪽만 통과하면 보류, 두 모델 모두 유효하게 미달하면 제외합니다. 계산 실패·누락은 INVALID입니다. 실제 응답 형식은 미확인입니다. 위임·계정·세션·작업·버전과 선택 위치 전체를 대조합니다. J1·L51은 영상 51에만 유효합니다. 철회·만료·불일치면 응답을 버립니다. 선택 전에는 수량만, 선택 후에는 고른 위치만 공개합니다. 원본·특징·점수·내부 번호는 공개하지 않습니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-18 | 후보 | 같은 대상을 합치고 다른 글을 따로 남긴다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| PLJ-21 | 유형별 근거 | 각 후보마다 해당 피해를 뒷받침하는 자료를 묶는다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "46": {
    "site": "YOUTUBE",
    "job": "J1",
    "localItem": "L51",
    "localTemplate": "DEMO_DUAL",
    "version": "V1"
  },
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "result": {
      "lvFace": "PASS",
      "adaFace": "PASS"
    },
    "selectedOnSite": true,
    "currentVersion": "V1",
    "grantValid": true,
    "job": "J1"
  }
}
```

**기대 출력**

```json
{
  "site": "YOUTUBE",
  "service": "YOUTUBE",
  "postId": "51",
  "via": "PLATFORM_CHOICE",
  "code": "MATCH"
}
```

**선택 전**

```json
{
  "site": "YOUTUBE",
  "code": "MATCH",
  "count": 2
}
```

**판단 보류**

```json
{
  "site": "YOUTUBE",
  "review": "HOLD"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "masked": {
    "site": "YOUTUBE",
    "code": "MATCH",
    "count": 2
  },
  "hold": {
    "site": "YOUTUBE",
    "review": "HOLD"
  },
  "out": {
    "site": "YOUTUBE",
    "code": "NO_MATCH"
  },
  "error": {
    "site": "YOUTUBE",
    "code": "INVALID"
  },
  "pastFacebook": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "via": "PLATFORM_CHOICE",
    "code": "MATCH"
  },
  "pastInstagram": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "via": "PLATFORM_CHOICE",
    "code": "MATCH"
  },
  "pastYoutube": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "via": "PLATFORM_CHOICE",
    "code": "MATCH"
  },
  "pastReddit": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "via": "PLATFORM_CHOICE",
    "code": "MATCH"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-20 플랫폼 안에서 비교 결과 변환
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-46 플랫폼 서버의 대조 대상 연결 · PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-35 위임 철회와 종료 정리

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 정승희 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 → PLJ-18, PLJ-19, PLJ-21, PLJ-31, PLJ-39 |
| 기능별 | 조사·실행 | 후보·신청 | 후보·신청 → PLJ-18, PLJ-19, PLJ-21 · 정승희 · 사건·접수 → PLJ-31, PLJ-39 |

PLJ-43에서 해당 자료와 기능의 사용 범위를 확인하기 전에는 합성 예시로만 시험합니다.
