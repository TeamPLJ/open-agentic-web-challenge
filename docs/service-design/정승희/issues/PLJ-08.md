## 할 일

- 유포물 사본에서 같은 자료를 찾는 단서를 준비한다.
- 다음 작업　PLJ-25 지문·보호 등록 초안 만들기

## 끝 조건 (이게 되면 Done)

- [ ] 사건 C2 · 기기 자료 L2 / 위임 GH · 가상 자료만 → 가상 지문 · HASH_DEMO
- [ ] 사본이나 사용 동의가 없음 → 지문 제출 중지
- [ ] 사본 읽기에 실패 → 임시 자료 해제
- [ ] 읽기 실패나 동의 철회 시 임시 자료를 버리고 제출을 막는다.
- [ ] 기기 내 사본을 해제하고 합성 시험용 별칭만 전달한다.
- [ ] 합성물 사본과 지문 목적 GX → 사건 C3의 L3도 탭 안에서 해제합니다. 두 사이트에 허용한 가상 별칭만 씁니다. 지문 처리 거절 시 원본 폐기 후 이미 아는 위치로 안내합니다.
- [ ] 정승희 · 두 모델 교차검증 → 내부 PDQ 선행 검사와 사본 지문 제출은 다릅니다. 거리 31의 경계는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["유포물 사본 · 사건 C2 · 기기 자료 L2"] --> C{"사본과 동의가 있나요?"}
    B["지문 처리 동의 · 위임 GH · 가상 자료만"] --> C
    C -->|예| D{"사본을 읽었나요?"}
    C -->|아니요| E["지문 제출 중지"]
    D -->|예| F["가상 지문 · HASH_DEMO"] --> G["지문 요청 초안"]
    D -->|아니요| H["임시 자료 해제"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　지문 준비·폐기와 읽기 실패 시험
- 제외　알고리즘·기준값 확정
- 경로 제안　`packages/local/copy/` · `feat/plj-08-hash-ref`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-05 | 사용자가 준 단서 | `caseId · kind · localRef` | C2 · 사본 · L2 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C2 · GH · Meta / Reddit · 사본 지문 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 사용자 | 당사자가 사본을 가지고 있는지 | `hasCopy` | true |
| 사용자 | 이번 목적의 동의 | `consent` | true |
| 사용자 | 동의 없는 유포에 대한 당사자 진술 | `nonConsent` | true |

### 가상 지문 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C2` | 사본의 사건 유지 |
| `kind` | 종류 | `HASH` | 지문 처리 선택 |
| `hashRef` | 지문 별칭 | `HASH_DEMO` | 가상 지문에 연결 |
| `discarded` | 임시 자료 폐기 | `true` | 원본 해제 후 기록 |

가상 지문 HASH_DEMO는 시험 사이트가 미리 아는 별칭입니다. 사본 지문만으로 얼굴이나 동의 여부를 판단하지 않습니다. PDQ 거리 30·31·32의 차이는 코어를 정한 뒤 확인합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-25 | 등록 초안 | 사본 지문과 향후 보호를 서로 다른 요청으로 작성한다. |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "05": {
    "caseId": "C2",
    "kind": "COPY",
    "localRef": "L2"
  },
  "04": {
    "caseId": "C2",
    "grant": "GH",
    "sites": [
      "META",
      "REDDIT"
    ],
    "purposes": [
      "HASH",
      "STATUS"
    ],
    "active": true
  },
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "hasCopy": true,
    "consent": true,
    "nonConsent": true
  }
}
```

**기대 출력**

```json
{
  "caseId": "C2",
  "kind": "HASH",
  "hashRef": "HASH_DEMO",
  "discarded": true
}
```

**합성물 사본**

```json
{
  "caseId": "C3",
  "kind": "HASH",
  "hashRef": "HASH_DEMO",
  "discarded": true
}
```

**거절 또는 제외**

```json
{
  "code": "USER_DENIED",
  "discarded": true
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "copyFake": {
    "caseId": "C3",
    "kind": "HASH",
    "hashRef": "HASH_DEMO",
    "discarded": true
  },
  "no": {
    "code": "USER_DENIED",
    "discarded": true
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-08 사본 지문 만들기와 폐기
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-05 단서 입력과 경로 선택 · PLJ-25 지문·보호 등록 초안 만들기

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 데스크·에이전트 통합 | 데스크·에이전트 통합 → PLJ-11, PLJ-13 |
| 기능별 | 조사·실행 | 후보·신청 | 같은 역할에서 확인 |

PLJ-43에서 해당 자료와 기능의 사용 범위를 확인하기 전에는 합성 예시로만 시험합니다.
