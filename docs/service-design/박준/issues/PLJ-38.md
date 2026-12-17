## 할 일

- 보호 해지 시 PLJ-13에 kind, ref, requestId를 전달합니다.

- 기존 위임이 끝나도 본인 등록을 별도로 해지할 수 있게 한다.
- 다음 작업　PLJ-26 목적지와 본문을 건별 승인

## 끝 조건 (이게 되면 Done)

- [ ] YouTube · Z1 · 이전 위임 종료 / 위임 GC · 새 연결 SC → 해지 초안 · Z1 · 요청 QC1
- [ ] 다른 계정의 등록을 선택 → 소유권 확인 전 중지
- [ ] 이미 해지한 등록 → 추가 요청 없이 종료
- [ ] 해지 응답이 유실되면 조회만 하며 성공으로 처리하지 않는다.
- [ ] 해지 전용 권한으로 검색이나 다른 등록을 건드리지 못한다.
- [ ] 복원 뒤 해지 → 기존 조사 권한은 0입니다. 본인 등록과 활성 상태를 확인하고 새 해지 전용 동의 GC2로 QC1을 한 번만 승인합니다.
- [ ] 해지 결과를 확인할 때 → 같은 탭의 GC 또는 복원 뒤 새로 받은 GC2는 Z1 해지 한 번에만 씁니다. 응답 유실 시 새 위임 GSQC1과 연결 SSQC1으로 QC1만 조회합니다. 등록·계정·번호가 일치하고 enabled=false일 때만 완료합니다. 확인 전에는 재발송도 알림도 없습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["해지할 등록 · YouTube · Z1 · 이전 위임 종료"] --> C{"본인 등록이 맞나요?"}
    B["해지 전용 권한 · 위임 GC · 새 연결 SC"] --> C
    C -->|예| D{"등록이 활성인가요?"}
    C -->|아니요| E["소유권 확인 전 중지"]
    D -->|예| F["해지 초안 · Z1 · 요청 QC1"] --> G["건별 승인"]
    D -->|아니요| H["추가 요청 없이 종료"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　등록별 해지와 결과 유실 예시
- 제외　일괄 해지
- 경로 제안　`apps/desk/protection/` · `feat/plj-38-cancel`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-27 | 접수증 | `site · requestId · receiptId · code` | YouTube · QP1 · TP1 · 처리 완료 |
| PLJ-27 | registration · enabled · 상태 순번 | `registration · enabled · revision` | Z1 · true · 1 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C3 · GC · YouTube · CANCEL |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-12 | 연결한 계정과 출처 | `site · origin · session · account` | YouTube · https://youtube.example · SC · TEST |
| PLJ-12 | 연결 이름 | `network` | youtube_mock |
| PLJ-35 | 위임 종료 | `caseId · grant · active · localRefs` | C3 · GP · false · 0 |
| PLJ-35 | 남은 승인 | `approvals` | 0 |
| PLJ-36 | 상태 응답 | `site · requestId · receiptId · code` | YouTube · QP1 · TP1 · 처리 완료 |
| PLJ-36 | registration · enabled · 상태 순번 | `registration · enabled · revision` | Z1 · true · 1 |
| 사이트 | 본인이 해지할 수 있는 등록인지 | `ownsRegistration` | true |
| 사이트 | 사용 여부 | `enabled` | true |
| PLJ-04 | 해지 동의 대상 | `registration` | Z1 |
| PLJ-36 | 현재 보호 상태 | `registration · enabled` | Z1 · true |

### 해지 초안 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `kind` | 종류 | `CANCEL` | 해지 목적만 허용 |
| `ref` | 참조값 | `Z1` | 소유를 확인한 등록 |
| `requestId` | 요청 번호 | `QC1` | 해지 전용 번호 발급 |

기존 GP·SP를 재사용하지 않는다. GC와 SC로 해당 사이트 Z1의 소유를 확인한 뒤 QC1을 만들고 PLJ-26·PLJ-13에서 별도 승인한다. PLJ-27 또는 PLJ-36의 비활성 확인 뒤에만 플랫폼 해지 완료로 표시한다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-26 | 한 번의 승인 | 사용자가 받을 곳·목적·보낼 내용을 보고 한 건씩 결정하게 한다. |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-30 | 응답 유실 | 쓰기 권한은 폐기하고 STATUS로 QC1만 재확인합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "27": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "receiptId": "TP1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": true,
    "revision": 1
  },
  "04": {
    "caseId": "C3",
    "grant": "GC",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "CANCEL"
    ],
    "active": true,
    "registration": "Z1"
  },
  "12": {
    "caseId": "C3",
    "grant": "GC",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SC",
    "account": "TEST",
    "remaining": 5
  },
  "35": {
    "caseId": "C3",
    "grant": "GP",
    "active": false,
    "localRefs": 0,
    "approvals": 0
  },
  "36": {
    "site": "YOUTUBE",
    "requestId": "QP1",
    "receiptId": "TP1",
    "code": "RESOLVED",
    "registration": "Z1",
    "enabled": true,
    "revision": 1
  },
  "extra": {
    "ownsRegistration": true,
    "enabled": true
  }
}
```

**기대 출력**

```json
{
  "kind": "CANCEL",
  "ref": "Z1",
  "requestId": "QC1"
}
```

**해지 이후**

```json
{
  "write": false,
  "next": "DONE"
}
```

**진행 중지**

```json
{
  "write": false,
  "next": "VERIFY_OWNER"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "off": {
    "write": false,
    "next": "DONE"
  },
  "blocked": {
    "write": false,
    "next": "VERIFY_OWNER"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-38 사이트 보호 등록 해지
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-27 모의 접수와 중복 요청 방지 · PLJ-35 위임 철회와 종료 정리 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 박준 · 가상 플랫폼·접수함 | 단서·코어 연결 | 데스크·에이전트 통합 → PLJ-11, PLJ-13 · 단서·코어 연결 → PLJ-26 |
| 기능별 | 후보·신청 | 박준 · 사건·접수 | 조사·실행 → PLJ-11, PLJ-13 |

동일 계정·세션·본문과 1회 승인 차단 시험을 통과해야 쓰기 경로를 합칩니다.
