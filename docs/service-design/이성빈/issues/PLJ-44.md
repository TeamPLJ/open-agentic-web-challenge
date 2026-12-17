## 할 일

- 이성빈 코어를 가정합니다. 서로 다른 정면·왼쪽·오른쪽 사진을 한 장씩 받습니다. 두 장이나 중복 방향이면 다시 요청하고 대조를 멈춥니다.
- 다음 작업　PLJ-11 데스크의 조사 계획 만들기

## 끝 조건 (이게 되면 Done)

- [ ] 정면·좌·우 각 1장 · FACE_PAST 동의 → 가상 별칭 PAST_DEMO 준비 후 기기 원본 해제
- [ ] 두 장 또는 중복 방향 → HOLD · 도구 호출 0회
- [ ] 동의 거절·철회 → 임시 자료 폐기 · 조회 중단
- [ ] 탭 종료 또는 위임 철회 → 기기의 파생값과 이전 승인을 폐기합니다.
- [ ] 가상 자료 범위 밖 → 실자료 전송 금지
- [ ] 이성빈 · 세 방향 비교 → 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["과거 찾기 · 사건 C3 · 얼굴 대조 동의"] --> C{"사용 목적이 맞나요?"}
    B["가상 기준 자료 · 정면·좌·우 각 1장"] --> C
    C -->|예| D{"입력 조건을 갖췄나요?"}
    C -->|아니요| E["대조 요청 중단"]
    D -->|예| F["조회 별칭 · PAST_DEMO"] --> G["조사 계획"]
    D -->|아니요| H["임시 자료 해제"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　기기 내 준비·동의·해제 경계
- 제외　모델 훈련
- 경로 제안　`packages/local/references/` · `feat/plj-44-references`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C3 · GD · YouTube · FACE_PAST / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-09 | 찾기 선택 | `caseId · kind` | C3 · 과거 찾기 |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 확인값 | 얼굴 대조 목적에 별도로 동의했는지 | `faceConsent` | true |
| 확인값 | 가상 시험 자료만 사용하도록 제한했는지 | `fixtureOnly` | true |
| 확인값 | 기준으로 준비한 사진의 얼굴 방향 | `directions` | front / left / right |

### 조회 별칭 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C3` | 허용된 사건만 사용 |
| `kind` | 종류 | `PAST` | 과거 찾기 선택 |
| `query` | 조회 별칭 | `PAST_DEMO` | 가상 기준표에 연결 |
| `discarded` | 임시 자료 폐기 | `true` | 기기 원본 해제 |

실험의 PAST_DEMO는 플랫폼이 미리 가진 합성 대조표의 별칭이다. 기기 파일 번호가 아니다. 실제 특징값 전달·암호 방식은 미정이다. 탭에서 원본을 처리한 뒤 바로 해제하고 종료·철회 시 파생값도 폐기한다. YuNet 검출 뒤 KP-RPE ViT-B + DFA로 기준 특징 3개와 후보 특징 1개를 준비합니다. 플랫폼 내부의 가상 표로 guarded(refs, q, band, fetch)를 시험합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-35 | 위임 종료 | 사건의 새 조사를 멈추고 남은 자료와 승인을 정리한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "04": {
    "caseId": "C3",
    "grant": "GD",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "FACE_PAST",
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "09": {
    "caseId": "C3",
    "kind": "PAST"
  },
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "faceConsent": true,
    "fixtureOnly": true,
    "directions": [
      "front",
      "left",
      "right"
    ]
  }
}
```

**기대 출력**

```json
{
  "caseId": "C3",
  "kind": "PAST",
  "query": "PAST_DEMO",
  "discarded": true
}
```

**입력 보류**

```json
{
  "caseId": "C3",
  "review": "HOLD"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "blocked": {
    "caseId": "C3",
    "review": "HOLD"
  },
  "pastFacebook": {
    "caseId": "C3",
    "kind": "PAST",
    "query": "PAST_DEMO",
    "discarded": true
  },
  "pastInstagram": {
    "caseId": "C3",
    "kind": "PAST",
    "query": "PAST_DEMO",
    "discarded": true
  },
  "pastYoutube": {
    "caseId": "C3",
    "kind": "PAST",
    "query": "PAST_DEMO",
    "discarded": true
  },
  "pastReddit": {
    "caseId": "C3",
    "kind": "PAST",
    "query": "PAST_DEMO",
    "discarded": true
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-44 기기에서 기준 자료 준비와 해제
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-09 과거 찾기와 향후 보호 선택 · PLJ-46 플랫폼 서버의 대조 대상 연결

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-11, PLJ-13 |
| 기능별 | 조사·실행 | 후보·신청 | 이성빈 · 사건·접수 → PLJ-35 |

PLJ-43에서 해당 자료와 기능의 사용 범위를 확인하기 전에는 합성 예시로만 시험합니다.
