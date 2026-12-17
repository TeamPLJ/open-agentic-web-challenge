## 할 일

- 새 조회 위임의 사이트와 원래 번호를 대조합니다. 허용 목록이 없으면 중단합니다.

- 기존 접수와 유실·복원 건을 원래 번호로 재확인한다.
- 다음 작업　PLJ-13 도구 호출과 정보 제한

## 끝 조건 (이게 되면 Done)

- [ ] Meta · Q1 / 새 위임 GSQ1 · 계정 TEST → 조회 본문 · 요청 번호 Q1
- [ ] 원래 요청 번호가 없음 → 새 번호 없이 안내
- [ ] 조회 권한 만료 → 새 연결과 동의 요청
- [ ] 번호 누락·세션 만료·재승인 실패 시 조회를 중단한다.
- [ ] 재개 뒤 이전 번호로 조회하고 전송 횟수는 늘리지 않는다.
- [ ] 이력을 알 수 없는 새 탭 → 기존 번호는 새 조회 동의로 1회 읽습니다. 조회 장애 후 시도 이력이 불명확하면 추가 시도 0회입니다.
- [ ] 기존 번호를 다시 확인 → 복원한 사이트·번호와 새 로그인·조회 전용 위임을 대조합니다. 외부 본문은 requestId 한 항목입니다. 결과를 확인할 수 없을 때 자동 요청은 0회입니다. 읽기 장애와 미사용 이력을 확인하고 다시 동의받은 경우만 1회 더 읽습니다. 이력이 불명이면 추가 시도 0회입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["응답을 잃은 요청 · Meta · Q1"] --> C{"기존 번호가 있나요?"}
    B["조회 권한 · 위임 GSQ1 · 계정 TEST"] --> C
    C -->|예| D{"조회 권한이 유효한가요?"}
    C -->|아니요| E["새 번호 없이 안내"]
    D -->|예| F["조회 본문 · 요청 번호 Q1"] --> G["도구 호출"]
    D -->|아니요| H["새 연결과 동의 요청"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　상태 조회 계획과 복원 경로
- 제외　접수 재실행
- 경로 제안　`packages/agent/recovery/` · `feat/plj-30-status`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-28 | 결과 불명 | `site · requestId · code` | Meta · Q1 · 결과 불명 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · GSQ1 · Meta · 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-12 | 연결한 계정과 출처 | `site · origin · session · account` | Meta · https://meta.example · SSQ1 · TEST |
| PLJ-12 | 연결 이름 | `network` | meta_mock |
| PLJ-11 | 선택한 도구 | `caseId · site · action · remaining` | C1 · Meta · report_status · 1 |
| 사용자 | 기존 요청으로 다시 읽을지 확인 | `recheck` | true |
| PLJ-04 | 조회 전용 요청 | `requestIds` | Q1 |
| PLJ-12 | 조회 가능 횟수 | `remaining` | 이 번호에 한해 1회 |

### 조회 본문 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `requestId` | 요청 번호 | `Q1` | 잃어버린 응답의 원래 번호 |

새 동의는 지정한 번호 1회에만 씁니다. 같은 탭에서 읽기 장애와 미사용 이력을 확인하고 다시 동의받은 경우에만 한 번 더 시도합니다. 복원해 이력을 모르면 추가 0회입니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-12 | 출처 세션 | 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| PLJ-36 | 상태 응답 | 같은 사이트와 요청 번호로만 처리 상태를 읽습니다. |
| PLJ-32 | 복원한 요청 | 기존 사이트·요청 번호만 읽고 계정과 새 조회 권한은 별도로 다시 확인합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "28": {
    "site": "META",
    "requestId": "Q1",
    "code": "UNKNOWN_OUTCOME"
  },
  "04": {
    "caseId": "C1",
    "grant": "GSQ1",
    "sites": [
      "META"
    ],
    "purposes": [
      "STATUS"
    ],
    "requestIds": [
      "Q1"
    ],
    "active": true
  },
  "12": {
    "caseId": "C1",
    "grant": "GSQ1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "SSQ1",
    "account": "TEST",
    "remaining": 1
  },
  "11": {
    "caseId": "C1",
    "site": "META",
    "action": "report_status",
    "remaining": 1
  },
  "extra": {
    "recheck": true
  }
}
```

**기대 출력**

```json
{
  "requestId": "Q1"
}
```

**Meta QH1 재조회**

```json
{
  "requestId": "QH1"
}
```

**Reddit QH2 재조회**

```json
{
  "requestId": "QH2"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "readMeta": {
    "requestId": "QH1"
  },
  "readReddit": {
    "requestId": "QH2"
  },
  "readEnroll": {
    "requestId": "QP1"
  },
  "readCancel": {
    "requestId": "QC1"
  },
  "readFirst": {
    "requestId": "Q1"
  },
  "blocked": {
    "code": "USER_DENIED",
    "attempted": false
  },
  "noHistory": {
    "code": "OVER_BUDGET",
    "attempted": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-30 처리 현황과 접수 여부 조회
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-12 다른 출처의 에이전트 열기 · PLJ-28 응답 유실과 중복 방지 · PLJ-32 여러 요청을 담은 사건 파일 복원 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 이성빈 · 데스크·에이전트 통합 | 가상 플랫폼·접수함 | 같은 역할에서 확인 |
| 기능별 | 이성빈 · 사건·접수 | 후보·신청 | 조사·실행 → PLJ-11, PLJ-12, PLJ-13 · 후보·신청 → PLJ-19 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.
