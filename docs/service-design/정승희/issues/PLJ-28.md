## 할 일

- 전송을 시도했지만 답이 없을 때 원래 번호를 보존한다.
- 다음 작업　PLJ-30 처리 현황과 접수 여부 조회

## 끝 조건 (이게 되면 Done)

- [ ] Meta · 요청 Q1 / 전송 1회 · 응답 없음 → 결과 불명 · Q1 보존
- [ ] 승인만 받고 전송하지 않음 → 승인만 한 건은 제외
- [ ] 유효한 접수증 T1을 받음 → 받은 접수증 검증
- [ ] 원래 번호가 없으면 재발송 없이 확인 방법만 보여 준다.
- [ ] 승인만 받은 건은 결과 불명으로 만들지 않고 실제 시도만 조회한다.
- [ ] 시도 후 연결이 끊김 → 시도한 QH2 또는 QC1을 사이트와 함께 보존하고 상태 조회만 엽니다. 번호를 바꾼 재신고도 막습니다. 시도 기록이 없으면 결과 불명으로 만들지 않습니다. 기존 접수증도 삭제하지 않습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["승인한 신고 · Meta · 요청 Q1"] --> C{"실제로 보냈나요?"}
    B["시도 기록 · 전송 1회 · 응답 없음"] --> C
    C -->|예| D{"응답이 끊겼나요?"}
    C -->|아니요| E["승인만 한 건은 제외"]
    D -->|예| F["결과 불명 · Q1 보존"] --> G["접수 여부 조회"]
    D -->|아니요| H["받은 접수증 검증"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　유실 상태와 원래 요청 번호
- 제외　쓰기 자동 재시도
- 경로 제안　`packages/agent/recovery/` · `feat/plj-28-lost-reply`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-13 | 호출 본문 | `site · requestId · attempted · remaining` | Meta · Q1 · true · 3 |
| PLJ-26 | 건별 승인 | `site · account · action · body` | Meta · TEST · submit_report · postId 17 · formId F2 · category 사칭 · requestId Q1 |
| PLJ-26 | approved | `approved` | true |
| 확인값 | 사이트가 보낸 결과 | `response` | 응답 없음 |

### 결과 불명 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 전송한 위치 유지 |
| `requestId` | 요청 번호 | `Q1` | 처음 보낸 번호 |
| `code` | 처리 상태 | `UNKNOWN_OUTCOME` | 시도 후 응답 유실 |

응답 누락·시간 초과·불완전한 접수증은 UNKNOWN_OUTCOME으로 둔다. 먼저 저장된 접수 번호를 지우지 않는다. 번호를 바꾼 동일 요청도 막는다. 누락된 접수증은 같은 사이트에서만 확인한다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-30 | 조회 요청 | 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| PLJ-19 | 다음 행동 | 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "13": {
    "site": "META",
    "requestId": "Q1",
    "attempted": true,
    "remaining": 3
  },
  "26": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "account": "TEST",
    "session": "S1",
    "network": "meta_mock",
    "action": "submit_report",
    "body": {
      "postId": "17",
      "formId": "F2",
      "category": "IMPERSONATION",
      "requestId": "Q1"
    },
    "once": true,
    "approved": true,
    "version": "V1"
  },
  "extra": {
    "response": null
  }
}
```

**기대 출력**

```json
{
  "site": "META",
  "requestId": "Q1",
  "code": "UNKNOWN_OUTCOME"
}
```

**지문 요청 응답 유실**

```json
{
  "site": "REDDIT",
  "requestId": "QH2",
  "code": "UNKNOWN_OUTCOME"
}
```

**해지 응답 유실**

```json
{
  "site": "YOUTUBE",
  "requestId": "QC1",
  "code": "UNKNOWN_OUTCOME"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "hashLost": {
    "site": "REDDIT",
    "requestId": "QH2",
    "code": "UNKNOWN_OUTCOME"
  },
  "cancelLost": {
    "site": "YOUTUBE",
    "requestId": "QC1",
    "code": "UNKNOWN_OUTCOME"
  },
  "enrollLost": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "code": "UNKNOWN_OUTCOME"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-28 응답 유실과 중복 방지
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-13 도구 호출과 정보 제한 · PLJ-30 처리 현황과 접수 여부 조회 · PLJ-32 여러 요청을 담은 사건 파일 복원

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 정승희 · 가상 플랫폼·접수함 | 정승희 · 가상 플랫폼·접수함 → PLJ-40 |
| 기능별 | 후보·신청 | 정승희 · 사건·접수 | 정승희 · 사건·접수 → PLJ-30, PLJ-31 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.
