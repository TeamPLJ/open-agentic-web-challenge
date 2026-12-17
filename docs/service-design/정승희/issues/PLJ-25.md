## 할 일

- 지문 제출 또는 보호 등록 시 PLJ-13에 kind, ref, requestId를 전달합니다.

- 사본 지문과 향후 보호를 서로 다른 요청으로 작성한다.
- 다음 작업　PLJ-26 목적지와 본문을 건별 승인

## 끝 조건 (이게 되면 Done)

- [ ] 가상 별칭 HASH_DEMO / 위임 GH · 연결 SH → 지문 초안 · 요청 QH1
- [ ] 과거 찾기에만 동의 → 목적별 동의 재확인
- [ ] YouTube에 사본 지문 제출 요청 → 미지원 요청 제외
- [ ] 과거 조회 위임이나 지원하지 않는 조합으로 쓰기 초안을 만들지 않는다.
- [ ] Meta와 Reddit 지문 요청 번호가 다르고 보호 등록은 새 동의를 받는다.
- [ ] 사본 제출과 보호 등록 분리 → 위임 GH는 Meta·Reddit의 HASH_DEMO에, GP는 YouTube의 FUTURE_DEMO에만 씁니다. Meta 보호는 GMP로 따로 요청합니다. Reddit 보호·YouTube 지문·사칭의 YouTube 보호는 승인 전에 중단합니다.
- [ ] 정승희 · 두 모델 교차검증 → 향후 보호는 새 동의와 건별 승인을 받습니다. 시연 기준 2장 이상은 과거 대조 예시이며 보호 등록에 재사용하지 않습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["사본 지문 · 가상 별칭 HASH_DEMO"] --> C{"지문 제출에 동의했나요?"}
    B["Meta 지문 요청 · 위임 GH · 연결 SH"] --> C
    C -->|예| D{"지원하는 사이트인가요?"}
    C -->|아니요| E["목적별 동의 재확인"]
    D -->|예| F["지문 초안 · 요청 QH1"] --> G["건별 승인"]
    D -->|아니요| H["미지원 요청 제외"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　사이트별 등록 본문과 거절 예시
- 제외　실제 지문·사진 전송
- 경로 제안　`packages/local/drafts/` · `feat/plj-25-registration`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-08 | 사본 지문 | `caseId · kind · hashRef · discarded` | C2 · 사본 지문 · HASH_DEMO · true |
| PLJ-11 | 선택한 도구 | `caseId · site · action · remaining` | C2 · Meta · submit_hash · 6 |
| PLJ-12 | 연결한 계정과 출처 | `site · origin · session · account` | Meta · https://meta.example · SH · TEST |
| PLJ-12 | 연결 이름 | `network` | meta_mock |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C2 · GH · Meta / Reddit · 사본 지문 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 확인값 | 이번 목적의 동의 | `consent` | 사본 지문 |

### 지문 초안 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `kind` | 종류 | `HASH` | 지문 제출 선택 |
| `ref` | 참조값 | `HASH_DEMO` | 허용된 지문 별칭 |
| `requestId` | 요청 번호 | `QH1` | 사이트마다 새로 발급 |

submit_hash는 Meta·Reddit, enroll_protection은 Meta·YouTube에 한한다. 사칭 계정 보호는 Meta만 쓴다. 기기 전용 번호가 아닌 사전에 약속한 가상 별칭만 쓴다. 실제 사진과 지문은 전송하지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-26 | 한 번의 승인 | 사용자가 받을 곳·목적·보낼 내용을 보고 한 건씩 결정하게 한다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "08": {
    "caseId": "C2",
    "kind": "HASH",
    "hashRef": "HASH_DEMO",
    "discarded": true
  },
  "11": {
    "caseId": "C2",
    "site": "META",
    "action": "submit_hash",
    "remaining": 6
  },
  "12": {
    "caseId": "C2",
    "grant": "GH",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SH",
    "account": "TEST",
    "remaining": 6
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
    "consent": "HASH"
  }
}
```

**기대 출력**

```json
{
  "kind": "HASH",
  "ref": "HASH_DEMO",
  "requestId": "QH1"
}
```

**향후 보호**

```json
{
  "kind": "PROTECT",
  "ref": "FUTURE_DEMO",
  "requestId": "QP1"
}
```

**Reddit 지문 제출**

```json
{
  "kind": "HASH",
  "ref": "HASH_DEMO",
  "requestId": "QH2"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "protect": {
    "kind": "PROTECT",
    "ref": "FUTURE_DEMO",
    "requestId": "QP1"
  },
  "redditHash": {
    "kind": "HASH",
    "ref": "HASH_DEMO",
    "requestId": "QH2"
  },
  "metaProtect": {
    "kind": "PROTECT",
    "ref": "FUTURE_DEMO",
    "requestId": "QP2"
  },
  "queryFakeHash": {
    "kind": "HASH",
    "ref": "HASH_DEMO",
    "requestId": "QX1"
  },
  "blocked": {
    "code": "USER_DENIED",
    "write": false
  },
  "bad": {
    "code": "INVALID",
    "write": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-25 지문·보호 등록 초안 만들기
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-08 사본 지문 만들기와 폐기 · PLJ-09 과거 찾기와 향후 보호 선택 · PLJ-12 다른 출처의 에이전트 열기 · PLJ-26 목적지와 본문을 건별 승인

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 정승희 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 → PLJ-13, PLJ-19 |
| 기능별 | 조사·실행 | 후보·신청 | 후보·신청 → PLJ-19, PLJ-26 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
