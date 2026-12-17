## 할 일

- 사건의 새 조사를 멈추고 남은 자료와 승인을 정리한다.
- 다음 작업　PLJ-31 사건 카드와 경과 보고

## 끝 조건 (이게 되면 Done)

- [ ] 사건 C3 · 위임 GD / 과거 대조용 임시 참조 → 위임 종료 · 참조·승인 0건
- [ ] 기존 위임을 유지함 → 이전 상태 유지
- [ ] 다른 사건의 위임을 선택 → 다른 사건은 유지
- [ ] 철회 전에 시도한 쓰기는 취소된 것으로 표시하지 않는다.
- [ ] 철회 도중 도착한 후보·알림을 무시하고 이전 접수 번호는 구별한다.
- [ ] 보호 동의 철회 → GP 종료 시 데스크의 승인·임시 참조·알림 수신을 없앱니다. 사이트 해지는 별도 동의입니다. 철회 후 GP나 SP로 등록 해지 및 새 조사를 할 수 없습니다.
- [ ] 이성빈 · 세 방향 비교 → 기기 참조와 DEMO_3V에 연결된 임시 작업을 해제합니다. 장기 등록의 해지 여부는 별도로 확인합니다.
- [ ] C4 · 세 게시물 신고 → 철회한 목적의 공통 답을 지우고 해당 초안과 승인도 폐기합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["철회할 위임 · 사건 C3 · 위임 GD"] --> C{"철회 요청이 맞나요?"}
    B["기기 내 자료 · 과거 대조용 임시 참조"] --> C
    C -->|예| D{"현재 사건의 위임인가요?"}
    C -->|아니요| E["이전 상태 유지"]
    D -->|예| F["위임 종료 · 참조·승인 0건"] --> G["사건 카드"]
    D -->|아니요| H["다른 사건은 유지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　철회·임시 자료 해제 시험
- 제외　기존 접수 자동 취소
- 경로 제안　`apps/desk/consent/` · `feat/plj-35-revoke`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C3 · GD · YouTube · FACE_PAST / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-44 | 가상 조회 별칭 | `caseId · kind · query · discarded` | C3 · 과거 찾기 · PAST_DEMO · true |
| 사용자 | 사용자가 위임을 철회했는지 | `revoke` | true |

### 위임 종료 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C3` | 철회할 사건 확인 |
| `grant` | 위임 번호 | `GD` | 종료할 위임 확인 |
| `active` | 위임 유효 | `false` | 위임 비활성화 |
| `localRefs` | 남은 자료 | `0` | 임시 참조 해제 |
| `approvals` | 남은 승인 | `0` | 미사용 승인 폐기 |

탭의 참조와 임시 자료·캐시·승인을 해제한다. 플랫폼 임시 대조 작업은 종료·만료 규칙을 둔다. 실제 폐기는 검증 전이다. 기존 보호 해지는 별도 권한과 PLJ-38의 확인이 필요하다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| PLJ-04 | 위임 | 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| PLJ-34 | 알림 단서 | 보호 등록이 유효할 때 새 게시물 알림을 다음 확인으로 잇는다. |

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
  "44": {
    "caseId": "C3",
    "kind": "PAST",
    "query": "PAST_DEMO",
    "discarded": true
  },
  "extra": {
    "revoke": true
  }
}
```

**기대 출력**

```json
{
  "caseId": "C3",
  "grant": "GD",
  "active": false,
  "localRefs": 0,
  "approvals": 0
}
```

**향후 보호**

```json
{
  "caseId": "C3",
  "grant": "GP",
  "active": false,
  "localRefs": 0,
  "approvals": 0
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "protect": {
    "caseId": "C3",
    "grant": "GP",
    "active": false,
    "localRefs": 0,
    "approvals": 0
  },
  "multiF1Revoke": {
    "caseId": "C4",
    "grant": "G41",
    "active": false,
    "localRefs": 0,
    "approvals": 0
  },
  "multiY1Revoke": {
    "caseId": "C4",
    "grant": "G42",
    "active": false,
    "localRefs": 0,
    "approvals": 0
  },
  "multiR2Revoke": {
    "caseId": "C4",
    "grant": "G43",
    "active": false,
    "localRefs": 0,
    "approvals": 0
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-35 위임 철회와 종료 정리
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-34 보호 등록 알림 수신 · PLJ-38 사이트 보호 등록 해지

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-31, PLJ-39 · 가상 플랫폼·접수함 → PLJ-34, PLJ-38, PLJ-40 |
| 기능별 | 이성빈 · 사건·접수 | 조사·실행 | 후보·신청 → PLJ-34, PLJ-38, PLJ-40 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
