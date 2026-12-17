## 할 일

- 보호 등록이 유효할 때 새 게시물 알림을 다음 확인으로 잇는다.
- 다음 작업　PLJ-18 출처별 후보 통합과 중복 제거

## 끝 조건 (이게 되면 Done)

- [ ] YouTube · 등록 Z1 / 영상 52 · 수신 위임 GZ → 새 단서 · YouTube · 52
- [ ] 등록과 다른 곳에서 알림 도착 → 알림 제외
- [ ] 해지 완료 뒤 늦게 알림 도착 → 해지·철회 후 반영 안 함
- [ ] 등록·계정·출처 불일치 또는 해지 완료 뒤에는 반영하지 않는다.
- [ ] 철회 후 늦은 알림이 사건 카드에 추가되지 않는다.
- [ ] 다시 연 등록 Z1의 새 알림 → 새 로그인 후 QP1 상태를 읽고 등록·계정·출처·현재 수신 동의를 확인합니다. 통과한 영상 52만 단서에 추가합니다. 상태 불명·위임 철회·해지 대기·비활성이면 수신과 노출 모두 0건입니다.
- [ ] 정승희 · 두 모델 교차검증 → 새 알림은 독립된 단서입니다. 두 모델 교차검증 결과나 신고 승인으로 바꾸지 않습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["보호 등록 · YouTube · 등록 Z1"] --> C{"등록과 출처가 맞나요?"}
    B["새 게시물 알림 · 영상 52 · 위임 GZ"] --> C
    C -->|예| D{"등록과 동의가 유효한가요?"}
    C -->|아니요| E["알림 제외"]
    D -->|예| F["새 단서 · YouTube · 52"] --> G["후보 통합"]
    D -->|아니요| H["해지·철회 후 반영 안 함"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　등록 확인과 새 단서 수신
- 제외　상시 브라우저 감시
- 경로 제안　`apps/sites/notices/` · `feat/plj-34-notice`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-27 | 접수증 | `site · requestId · receiptId · code` | YouTube · QP1 · TP1 · 처리 완료 |
| PLJ-27 | registration · enabled · 상태 순번 | `registration · enabled · revision` | Z1 · true · 1 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C3 · GZ · YouTube · NOTICE |
| PLJ-04 | 위임 유효 | `active` | true |
| PLJ-36 | 상태 응답 | `site · requestId · receiptId · code` | YouTube · QP1 · TP1 · 처리 완료 |
| PLJ-36 | registration · enabled · 상태 순번 | `registration · enabled · revision` | Z1 · true · 1 |
| PLJ-12 | 연결한 계정과 출처 | `site · origin · session · account` | YouTube · https://youtube.example · SZ · TEST |
| PLJ-12 | 연결 이름 | `network` | youtube_mock |
| 알림 | 사이트에서 본인 보호 등록에 붙인 번호 | `registration` | Z1 |
| 알림 | 알림을 보낸 플랫폼 | `sender` | YouTube |
| 알림 | 사용 여부 | `enabled` | true |
| 알림 | 대상 글·영상·프로필 번호 | `postId` | 52 |
| PLJ-04 | 수신 동의 대상 | `registration` | Z1 |
| PLJ-36 | 현재 보호 상태 | `registration · enabled` | Z1 · true |

### 새 단서 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `YOUTUBE` | 발신 사이트 대조 |
| `service` | 서비스 | `YOUTUBE` | 등록한 서비스 |
| `postId` | 대상 번호 | `52` | 알림 속 새 영상 |
| `caseId` | 사건 번호 | `C3` | 등록된 사건 대조 |
| `via` | 확인 경로 | `NOTICE` | 알림에서 발견 |

사이트 알림은 데스크에 새 수신 동의를 준 경우에만 새 단서로 엽니다. QP1을 다시 읽어 등록 상태를 확인합니다. 새 조사나 접수는 별도 동의가 필요합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-18 | 후보 | 같은 대상을 합치고 다른 글을 따로 남긴다. |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| PLJ-40 | 사건 시험 | 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다. |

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
    "grant": "GZ",
    "sites": [
      "YOUTUBE"
    ],
    "purposes": [
      "NOTICE"
    ],
    "registration": "Z1",
    "active": true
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
  "12": {
    "caseId": "C3",
    "grant": "GZ",
    "site": "YOUTUBE",
    "origin": "https://youtube.example",
    "network": "youtube_mock",
    "session": "SZ",
    "account": "TEST",
    "remaining": 0
  },
  "extra": {
    "registration": "Z1",
    "sender": "YOUTUBE",
    "enabled": true,
    "postId": "52"
  }
}
```

**기대 출력**

```json
{
  "site": "YOUTUBE",
  "service": "YOUTUBE",
  "postId": "52",
  "caseId": "C3",
  "via": "NOTICE"
}
```

**해지 이후**

```json
{
  "accepted": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "off": {
    "accepted": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-34 보호 등록 알림 수신
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-36 가상 사이트 상태 응답 · PLJ-38 사이트 보호 등록 해지

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 단서·코어 연결 | 데스크·에이전트 통합 → PLJ-18, PLJ-31 |
| 기능별 | 후보·신청 | 조사·실행 | 정승희 · 사건·접수 → PLJ-31 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.
