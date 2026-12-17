## 할 일

- 시연 영상·설명·접근 방법과 공개 범위를 빠짐없이 대조한다.
- 다음 작업　팀 재검토

## 끝 조건 (이게 되면 Done)

- [ ] 배포본 demo1 · 공개 권한 및 제출 증거 미확인 → 제출 보류 · HOLD
- [ ] 제출 목록을 확인하지 않음 → 제출 목록부터 대조
- [ ] 공개 권리와 필수 증거 확인 완료 → 팀에 제출 검토 요청
- [ ] 권리·키·접근·제출물 중 미확인이 있으면 공개를 보류한다.
- [ ] 기술 결과와 제출물을 분리하고 영문 설명·실제 영상·화면·무료 접근을 확인한다.
- [ ] 출품 자료 인계 → 공개 URL·네트워크 JSON·실행기·화면·설명·참가자 시연과 공개 YouTube 링크·캡처·영어 자료·심사 접근을 대조합니다. 미확인 권리·접근 불가·미완성 자료 또는 해당하는 Otari 항목 누락 시 HOLD를 유지합니다.
- [ ] 이성빈 · 세 방향 비교 → 세 방향 비교의 가상 결과와 실제 실행 영상·출품 권리를 나눠 기록합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["기술 검사와 권리 · 7건 미확인 · 공개 보류"] --> C{"제출 항목을 대조했나요?"}
    B["시연과 제출 자료 · demo1 · 제출 증거 없음"] --> C
    C -->|예| D{"미확인 항목이 남았나요?"}
    C -->|아니요| E["제출 목록부터 대조"]
    D -->|예| F["제출 보류 · HOLD"] --> G["팀 재검토"]
    D -->|아니요| H["팀에 제출 검토 요청"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　제출물 목록과 영문 시연 인계
- 제외　실제 업로드·결제
- 경로 제안　`docs/demo/` · `docs/plj-42-handover`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-31 | 사건별 처리 내역 | `caseId · entries` | C1 · site Meta · requestId Q1 · receiptId T1 · code 처리 대기 · next 상태 조회 · revision 1 · service Facebook · postId 17 |
| PLJ-39 | 경계 검사 | `leaks · routerChanged` | 0 · false |
| PLJ-40 | 사건 시험 | `caseId · writes · receipts · recovered` | C2 · 2 · 2 · true |
| PLJ-40 | 재전송 | `resends` | 0 |
| PLJ-41 | 공식 점검 | `build · passed · pending` | demo1 · 0 · 7 |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 시험 자료 | 제출 요건별로 확인한 증거 목록 | `submissionEvidence` | 없음 |
| PLJ-43 | 자료 공개 판정 | `release` | HOLD |

### 공개 여부 판단

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `build` | 배포본 | `demo1` | 검사한 배포본 유지 |
| `release` | 공개 여부 | `HOLD` | 증거 누락으로 보류 |

2분 미만을 시연 목표로 두고 실제 작동 구간과 가상 데이터를 밝힌다. 기술 점검과 별개로 제출 요건·심사 기간 운영·팀 승인·크레딧을 검토한다. 팀의 외부 반응 기록은 별도다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| 팀 재검토 | 공개 전 검토 | 누락된 근거와 공개 범위를 확인합니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "31": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1,
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
  },
  "39": {
    "leaks": 0,
    "routerChanged": false
  },
  "40": {
    "caseId": "C2",
    "writes": 2,
    "receipts": 2,
    "recovered": true,
    "resends": 0
  },
  "41": {
    "build": "demo1",
    "passed": 0,
    "pending": 7
  },
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "submissionEvidence": []
  }
}
```

**기대 출력**

```json
{
  "build": "demo1",
  "release": "HOLD"
}
```

**대상 누락**

```json
{
  "build": "demo1",
  "release": "HOLD",
  "missing": [
    "video",
    "screenshots"
  ]
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "missing": {
    "build": "demo1",
    "release": "HOLD",
    "missing": [
      "video",
      "screenshots"
    ]
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-42 공모전 제출물과 시연 인계
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-41 공모전 상호운용 7개 검사 · PLJ-43 개발 전 사용 권한과 공개 범위 점검

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 이성빈 · 데스크·에이전트 통합 | 단서·코어 연결 | 같은 역할에서 확인 |
| 기능별 | 조사·실행 | 후보·신청 | 같은 역할에서 확인 |

배포본과 기술 실증·권리 증거가 없으면 공개를 보류합니다.
