## 할 일

- 실패와 일치 없음, 거절과 결과 유실을 구분한다.
- 다음 작업　PLJ-11 데스크의 조사 계획 만들기

## 끝 조건 (이게 되면 Done)

- [ ] ORIGIN_DENIED / 다른 허용 경로 있음 → 계획 변경 · REPLAN
- [ ] 출처 거절 대신 응답 유실 → 오류 종류별로 처리
- [ ] 대체할 사이트가 없음 → 부분 결과와 이유 보고
- [ ] 차단된 출처를 다시 접촉하거나 같은 쓰기를 재시도하지 않는다.
- [ ] 동의 거절과 처리 결과 불명이 서로 다른 다음 행동을 만든다.
- [ ] 진행 중인 대상 → IN_PROGRESS는 기존 건 확인을 안내합니다. 새 접수나 응답 유실로 기록하지 않습니다. INVALID는 해당 연결을 중단합니다.
- [ ] 출처 거절 또는 조회 실패 → 거절 코드는 PLJ-12, C1은 PLJ-11의 탭 내부 계획에서 읽습니다. 조회 장애는 미사용 이력 확인과 새 동의 후 1회만 재시도합니다. 이력 불명은 추가 0회입니다. 두 번째 실패는 해당 경로 제외 후 재계획합니다. 접수 여부도 불명이면 확인 메일·직접 지원으로 끝내고 쓰기를 반복하지 않습니다.
- [ ] 박준 · 브라우저 특징 추출 → 비교기 없는 상태에서 선택 여부와 관계없이 위치는 0건입니다. 보류와 처리 오류를 일치 없음으로 기록하지 않습니다.
- [ ] PLJ-20에서 review=HOLD → 위치를 만들지 않고 다른 단서를 안내합니다. 재신고나 자동 재조회는 0회입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["Meta 연결 거절 · ORIGIN_DENIED"] --> C{"출처가 거절됐나요?"}
    B["남은 방법 · 다른 허용 경로 있음"] --> C
    C -->|예| D{"다른 방법이 있나요?"}
    C -->|아니요| E["오류 종류별로 처리"]
    D -->|예| F["계획 변경 · REPLAN"] --> G["조사 계획"]
    D -->|아니요| H["부분 결과와 이유 보고"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　결과별 분기·오류 메시지
- 제외　자동 재전송
- 경로 제안　`packages/agent/errors/` · `feat/plj-19-errors`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-12 | 출처 거절 | `site · code` | Meta · ORIGIN_DENIED |
| PLJ-11 | 호출 당시 사건 | `caseId · site · action` | C1 · Meta · lookup_profile |
| 조사 계획 | 다른 경로가 남았는지 | `alternative` | true |
| PLJ-20 | 판단 보류 | `site · review` | YouTube · HOLD |

### 계획 변경 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 진행하던 사건 |
| `site` | 플랫폼 | `META` | 거절된 출처 |
| `code` | 처리 상태 | `ORIGIN_DENIED` | 거절 사유 유지 |
| `next` | 다음 행동 | `REPLAN` | 다른 경로로 재계획 |

읽기 장애는 이력이 확인되고 새 동의를 받은 경우에만 한 번 더 시도합니다. 이력 불명은 추가 0회, 진행 중이면 기존 건 확인만 안내합니다. PLJ-20의 추출 성공은 보류로 받고, 직접 받은 주소는 PLJ-06에서 별도로 확인합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-05 | 단서 | 가진 자료에 따라 가능한 수단을 제시한다. |
| PLJ-30 | 조회 요청 | 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| PLJ-31 | CHECK_ON_SITE | 이미 진행 중인 경우 기존 카드에 확인 방법만 표시합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "12": {
    "site": "META",
    "code": "ORIGIN_DENIED"
  },
  "11": {
    "caseId": "C1",
    "site": "META",
    "action": "lookup_profile",
    "remaining": 6
  },
  "extra": {
    "alternative": true
  }
}
```

**기대 출력**

```json
{
  "caseId": "C1",
  "site": "META",
  "code": "ORIGIN_DENIED",
  "next": "REPLAN"
}
```

**횟수 소진**

```json
{
  "code": "OVER_BUDGET",
  "next": "PARTIAL"
}
```

**잘못된 요청**

```json
{
  "code": "INVALID",
  "next": "STOP"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "budget": {
    "code": "OVER_BUDGET",
    "next": "PARTIAL"
  },
  "bad": {
    "code": "INVALID",
    "next": "STOP"
  },
  "unknown": {
    "code": "UNKNOWN_OUTCOME",
    "next": "STATUS_ONLY"
  },
  "retry": {
    "code": "LOOKUP_FAILED",
    "next": "RETRY_ONCE"
  },
  "spent": {
    "code": "LOOKUP_FAILED",
    "next": "REPLAN"
  },
  "absent": {
    "code": "NOT_FOUND",
    "next": "CHECK_MAIL"
  },
  "stop": {
    "code": "UNKNOWN_OUTCOME",
    "next": "ASSIST"
  },
  "loop": {
    "code": "CYCLE",
    "next": "STOP"
  },
  "progress": {
    "code": "IN_PROGRESS",
    "next": "CHECK_ON_SITE"
  },
  "noHistory": {
    "code": "LOOKUP_FAILED",
    "next": "ASSIST"
  },
  "reviewHold": {
    "review": "HOLD",
    "next": "GUIDANCE"
  },
  "pastFacebook": {
    "caseId": "C3",
    "site": "META",
    "review": "HOLD",
    "next": "GUIDANCE"
  },
  "pastInstagram": {
    "caseId": "C3",
    "site": "META",
    "review": "HOLD",
    "next": "GUIDANCE"
  },
  "pastYoutube": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "review": "HOLD",
    "next": "GUIDANCE"
  },
  "pastReddit": {
    "caseId": "C3",
    "site": "REDDIT",
    "review": "HOLD",
    "next": "GUIDANCE"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-19 실패 분류와 다음 행동 선택
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-12 다른 출처의 에이전트 열기 · PLJ-30 처리 현황과 접수 여부 조회 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 단서·코어 연결 | 단서·코어 연결 → PLJ-05 |
| 기능별 | 후보·신청 | 박준 · 사건·접수 | 조사·실행 → PLJ-05, PLJ-11 · 박준 · 사건·접수 → PLJ-30, PLJ-31 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
