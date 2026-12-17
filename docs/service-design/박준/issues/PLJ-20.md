## 할 일

- photos[].faceDescriptor.status가 ok여도 비교기나 판정 기준이 없으면 HOLD입니다. no_face는 얼굴 없음, unmeasured는 측정 실패입니다. 여러 얼굴이나 얼굴 수 미확인도 재입력을 요청합니다.
- 다음 작업　PLJ-19 실패 분류와 다음 행동 선택

## 끝 조건 (이게 되면 Done)

- [ ] 추출 ok · 기준 없음 → review=HOLD · PLJ-18 후보 0건
- [ ] 강제로 선택 값을 참으로 변경 → 위치 비공개
- [ ] 상태 미상·추가 필드 → INVALID
- [ ] 철회·버전 변경 → 응답 폐기
- [ ] 직접 제공한 주소 → 별도 동의로 PLJ-06을 거쳐 확인합니다.
- [ ] 박준 · 브라우저 특징 추출 → 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["가상 내부 작업 · YouTube · J1 · V1"] --> C{"작업과 권한이 유효한가요?"}
    B["특징 추출 · ok · 비교 기준 없음"] --> C
    C -->|예| D{"비교 기준이 없나요?"}
    C -->|아니요| E["응답 폐기 · 위치 비공개"]
    D -->|예| F["판정 보류 · HOLD"] --> G["다음 행동"]
    D -->|아니요| H["새 비교기 별도 검증"]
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
| PLJ-46 | 플랫폼 내부 작업 | `site · job · localItem · localTemplate` | YouTube · J1 · L51 · DEMO_AURA |
| PLJ-46 | 버전 | `version` | V1 |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 사이트 | 비교 결과 | `result` | faceDescriptor status ok · comparatorReady false · criteriaReady false |
| 사이트 | 플랫폼에서 사용자가 해당 후보를 골랐는지 | `selectedOnSite` | false |
| 사이트 | 현재 자료 버전 | `currentVersion` | V1 |
| 사이트 | 위임의 목적과 유효 기간이 맞는지 | `grantValid` | true |
| 사이트 | 플랫폼 안에서만 쓰는 대조 작업 번호 | `job` | J1 |

### 판정 보류 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `YOUTUBE` | 작업 출처 유지 |
| `review` | 검토 상태 | `HOLD` | 비교 기능 또는 기준 없음 |

photos[].faceDescriptor.status가 ok여도 비교기나 판정 기준이 없으면 HOLD입니다. no_face는 얼굴 없음, unmeasured는 측정 실패입니다. 여러 얼굴이나 얼굴 수 미확인도 재입력을 요청합니다. 기준 확정 전에는 MATCH를 만들지 않습니다. 권한·작업·버전 불일치 시 결과를 폐기합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-19 | 보류 안내 | 위치 없이 다른 단서를 안내합니다. |
| PLJ-18 | 후보 통합 | 이 경로의 후보는 0건입니다. |
| PLJ-06 | 주소 확인 | 당사자가 별도로 제공한 영상 주소만 확인합니다. |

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
    "localTemplate": "DEMO_AURA",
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
      "faceDescriptor": {
        "status": "ok"
      },
      "comparatorReady": false,
      "criteriaReady": false
    },
    "selectedOnSite": false,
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
  "review": "HOLD"
}
```

**형식 오류**

```json
{
  "site": "YOUTUBE",
  "code": "INVALID"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "error": {
    "site": "YOUTUBE",
    "code": "INVALID"
  },
  "pastFacebook": {
    "site": "META",
    "review": "HOLD"
  },
  "pastInstagram": {
    "site": "META",
    "review": "HOLD"
  },
  "pastYoutube": {
    "site": "YOUTUBE",
    "review": "HOLD"
  },
  "pastReddit": {
    "site": "REDDIT",
    "review": "HOLD"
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
| 역할별 | 단서·코어 연결 | 박준 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 → PLJ-18, PLJ-19, PLJ-21, PLJ-31, PLJ-39 |
| 기능별 | 조사·실행 | 후보·신청 | 후보·신청 → PLJ-18, PLJ-19, PLJ-21 · 박준 · 사건·접수 → PLJ-31, PLJ-39 |

PLJ-43에서 해당 자료와 기능의 사용 범위를 확인하기 전에는 합성 예시로만 시험합니다.
