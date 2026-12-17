## 할 일

- 복원 파일은 사건과 요청 번호만 담습니다. 원래 사이트와 번호로 다시 동의를 받습니다.

- 이전의 모든 요청 번호를 선택 저장하고 다시 연다.
- 다음 작업　PLJ-04 목적별 동의와 위임 범위 관리

## 끝 조건 (이게 되면 Done)

- [ ] Meta QH1 · Reddit QH2 / 버전 1 · 요청 2건 → 복원 목록 · C2 · 요청 2건
- [ ] 지원하지 않는 파일 버전 → 파일 전체 거부
- [ ] 같은 사이트와 번호가 두 번 있음 → 복원 중지 · 중복 안내
- [ ] 중복·추가 필드·지원 밖 출처·잘못된 버전은 파일 전체를 거부한다.
- [ ] 두 요청을 복원하고 필요한 사이트에 새 승인을 받기 전에는 요청하지 않는다.
- [ ] 복원 뒤 대상 확인 → 위치·권한·남은 한도를 파일에서 읽지 않습니다. 본인이 다시 로그인한 사이트에서 원래 번호로만 조회합니다. 이력을 모르면 재시도는 0회입니다.
- [ ] 새 탭에서 사건 복원 → 파일에는 version·caseId·requests만 둡니다. 각 요청의 site와 requestId로 새 로그인 뒤 본인 소유와 상태를 다시 확인합니다. 알 수 없는 잔여 한도는 0입니다. 위임·재시도 권리·접수증·등록 번호를 파일에서 신뢰하지 않습니다.
- [ ] C4 → 접수한 두 번호만 저장합니다. 새 탭에서는 미전송 위치와 답변, 동의와 승인을 다시 확인합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["사건 C2 · Meta QH1 · Reddit QH2"] --> C{"허용한 파일 형식인가요?"}
    B["사용자 저장 · 버전 1 · 요청 2건"] --> C
    C -->|예| D{"중복 없는 요청인가요?"}
    C -->|아니요| E["파일 전체 거부"]
    D -->|예| F["복원 목록 · C2 · 요청 2건"] --> G["권한 재확인"]
    D -->|아니요| H["복원 중지 · 중복 안내"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　검증 가능한 내보내기와 복원
- 제외　인증 정보 보관
- 경로 제안　`apps/desk/restore/` · `feat/plj-32-restore`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-31 | 사건별 처리 내역 | `caseId · entries` | C2 · site Meta · requestId QH1 · receiptId TH1 · code 처리 대기 · next 상태 조회 · revision 1 / site Reddit · requestId QH2 · code 결과 불명 · next STATUS_ONLY |
| 사용자 | 사용자가 사건 파일 저장을 선택했는지 | `save` | true |
| 사용자 | 기준 버전 | `version` | 1 |

### 복원 목록 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `version` | 버전 | `1` | 허용한 파일 형식 |
| `caseId` | 사건 번호 | `C2` | 기존 사건만 복원 |
| `requests` | 복원할 요청 | `site META · requestId QH1 / site REDDIT · requestId QH2` | 사이트와 번호만 저장 |

파일은 version·caseId·requests만 담는다. 각 행은 site·requestId만 갖는다. 이전 권한·별명·주소·원문·키·접수 결과는 복원하지 않는다. 사용자가 직접 보관하고 새 로그인 뒤 서버의 소유 확인으로 상태를 새로 읽는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-04 | 위임 | 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| PLJ-01 | 접수 경로 | 처음 상담하는 사람과 진행 상황을 보러 온 사람을 구분한다. |
| PLJ-12 | 출처 세션 | 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| PLJ-36 | 대상 복구 | 새 동의와 원래 번호를 거쳐 본인 신고의 대상만 다시 확인합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "31": {
    "caseId": "C2",
    "entries": [
      {
        "site": "META",
        "requestId": "QH1",
        "receiptId": "TH1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1
      },
      {
        "site": "REDDIT",
        "requestId": "QH2",
        "code": "UNKNOWN_OUTCOME",
        "next": "STATUS_ONLY"
      }
    ],
    "deletionVerified": false
  },
  "extra": {
    "save": true,
    "version": 1
  }
}
```

**기대 출력**

```json
{
  "version": 1,
  "caseId": "C2",
  "requests": [
    {
      "site": "META",
      "requestId": "QH1"
    },
    {
      "site": "REDDIT",
      "requestId": "QH2"
    }
  ]
}
```

**복원한 사건**

```json
{
  "caseId": "C2",
  "site": "REDDIT",
  "requestId": "QH2"
}
```

**등록 확인**

```json
{
  "version": 1,
  "caseId": "C3",
  "requests": [
    {
      "site": "YOUTUBE",
      "requestId": "QP1"
    }
  ]
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "restored": {
    "caseId": "C2",
    "site": "REDDIT",
    "requestId": "QH2"
  },
  "enrolled": {
    "version": 1,
    "caseId": "C3",
    "requests": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1"
      }
    ]
  },
  "cancelLost": {
    "version": 1,
    "caseId": "C3",
    "requests": [
      {
        "site": "YOUTUBE",
        "requestId": "QP1"
      },
      {
        "site": "YOUTUBE",
        "requestId": "QC1"
      }
    ]
  },
  "bad": {
    "code": "INVALID"
  },
  "restoredList": {
    "caseId": "C2",
    "requests": [
      {
        "site": "META",
        "requestId": "QH1"
      },
      {
        "site": "REDDIT",
        "requestId": "QH2"
      }
    ]
  },
  "q1": {
    "version": 1,
    "caseId": "C1",
    "requests": [
      {
        "site": "META",
        "requestId": "Q1"
      }
    ]
  },
  "multiCard": {
    "version": 1,
    "caseId": "C4",
    "requests": [
      {
        "site": "META",
        "requestId": "Q41"
      },
      {
        "site": "REDDIT",
        "requestId": "Q43"
      }
    ]
  },
  "multiWait": {
    "version": 1,
    "caseId": "C4",
    "requests": [
      {
        "site": "META",
        "requestId": "Q41"
      },
      {
        "site": "REDDIT",
        "requestId": "Q43"
      }
    ]
  },
  "multiFinal": {
    "version": 1,
    "caseId": "C4",
    "requests": [
      {
        "site": "META",
        "requestId": "Q41"
      },
      {
        "site": "REDDIT",
        "requestId": "Q43"
      },
      {
        "site": "YOUTUBE",
        "requestId": "Q42"
      }
    ]
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-32 여러 요청을 담은 사건 파일 복원
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-01 사건 시작과 재개 · PLJ-04 목적별 동의와 위임 범위 관리 · PLJ-11 데스크의 조사 계획 만들기 · PLJ-30 처리 현황과 접수 여부 조회

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-12, PLJ-30, PLJ-31, PLJ-39 · 가상 플랫폼·접수함 → PLJ-40 |
| 기능별 | 이성빈 · 사건·접수 | 조사·실행 | 조사·실행 → PLJ-12 · 후보·신청 → PLJ-40 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
