## 할 일

- 같은 양식 두 건도 후보별로 분리합니다. YouTube 원본 영상에는 변조 설명이 필요 없고 합성물에만 필요합니다. 기존 신고 보완 · field 선택 시 PLJ-33 입력이 필요합니다.

- 사용자가 확인한 게시물마다 신고 초안을 하나 만들고, 빠진 항목만 다시 묻습니다.
- 다음 작업　PLJ-26 목적지와 본문을 건별 승인

## 끝 조건 (이게 되면 Done)

- [ ] 글 17과 양식 F2가 일치하고 필수 칸을 채움 → 네 필드만 담은 초안을 건별 승인으로 전달
- [ ] 신청 자격을 입력하지 않음 → 신청 자격만 다시 묻고 전송 중지
- [ ] 확인한 글이나 버전이 바뀜 → 기존 초안과 승인을 폐기하고 대상 재확인
- [ ] 본문에 이름이나 내부 후보 번호가 섞임 → 전송을 차단하고 허용 필드만 다시 구성
- [ ] 사이트에서 서명이나 신분증을 요구함 → 사이트 신고 화면으로 이동 · 자동 전송 없음
- [ ] 박준 · 브라우저 특징 추출 → Facebook 글 17의 F2와 영상 51의 Y1은 별개입니다. 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. 근거와 대상이 일치하면 Y1에 QD1을 발급합니다.
- [ ] 복합 피해와 보완 → 사칭을 고르면 F2 한 건에만 번호를 붙입니다. 보완은 원래 Q1의 서비스와 글 번호를 다시 확인해 사이트로 연결합니다.
- [ ] Facebook 글 17의 Q1 보완 → Q1의 Facebook 글 17에 field=capacity를 연결합니다. 보완은 사이트 화면에서 본인이 확인하고 원래 네 항목은 바꾸지 않습니다. 이름·자격을 전송하거나 같은 신고를 새 번호로 반복하지 않습니다.
- [ ] C4 · 세 게시물 신고 → 시간대가 빠진 Y1만 보류합니다. F1·R2는 서로 다른 요청 번호로 초안을 만듭니다.
- [ ] Y1 · 영상 위치만 확인 → Y1의 position은 신고할 매체 위치입니다. 영상 속 특정 부분을 신고할 때는 timeRange도 필요합니다. C3은 00:12를 확인한 예시이고 C4는 그 답만 빠진 상태에서 시작합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
  A["글 17 · 사칭 신고 양식 F2"] --> B{"대상과 사유 일치?"}
  B -->|예| C{"필수 항목 완료?"}
  B -->|아니요| D["초안과 이전 승인 폐기"]
  C -->|예| E["초안 생성 후 건별 승인 요청"]
  C -->|아니요| F["누락 항목만 다시 확인"]
  classDef plain fill:#fff,stroke:#444,color:#111
  class A,B,C,D,E,F plain
  linkStyle default stroke:#555,color:#111
```

### 작업 범위

- 산출물　초안 생성 함수, 필수 항목 검사, 신고 화면 인계 미리보기
- 제외　실제 전송, 신분증 수집, 서명 대행
- 경로 제안　`apps/desk/draft/` · `feat/plj-24-report`

### 입력

- PLJ-04 조사·신고 동의　위임 G1 유효 · Meta 신고 허용
- PLJ-45 공개 정보　Facebook 글 17 · 허위 소개
- PLJ-21 신고 근거　사건 C1 · 후보 K1 · 사칭
- PLJ-22 대상 확인　사용자가 글 17의 V1 버전 확인
- PLJ-23 필수 항목　F2 양식 · 표시 이름, 프로필, 신청 자격
- 신청자 입력　demo · 프로필 17 · 본인 신청

### 승인용 출력

- `postId`　글 번호 · 확인한 글 번호 유지
- `formId`　신고 양식 · Facebook 사칭 신고 양식
- `category`　신고 사유 · 피해 유형을 신고 사유로 사용
- `requestId`　요청 번호 · 새 초안에 발급한 번호

PLJ-26에서 목적지와 본문을 확인한다. 승인 후 PLJ-13이 `submit_report`로 모의 접수한다. PLJ-31은 경과를 기록하고 PLJ-33은 보완할 항목을 돌려준다. `report_link`는 해당 사이트의 신고 화면으로 연결한다.

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 입력으로만 실행하고 정상·실패 결과와 변경 파일을 PR에 남긴다.

```json
{
  "21": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "type": "IMPERSONATION",
    "basis": "FALSE_BIO",
    "version": "V1"
  },
  "22": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "confirmed": true,
    "version": "V1"
  },
  "23": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "type": "IMPERSONATION",
    "formId": "F2",
    "fields": [
      "displayName",
      "profile",
      "capacity"
    ]
  },
  "45": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "signal": "FALSE_BIO",
    "version": "V1"
  },
  "04": {
    "caseId": "C1",
    "grant": "G1",
    "sites": [
      "META",
      "YOUTUBE",
      "REDDIT"
    ],
    "purposes": [
      "ACCOUNT",
      "PUBLIC",
      "REPORT",
      "STATUS"
    ],
    "active": true
  },
  "extra": {
    "displayName": "demo",
    "profile": "17",
    "capacity": "SELF",
    "mode": "MOCK"
  }
}
```

기대 출력

```json
{
  "postId": "17",
  "formId": "F2",
  "category": "IMPERSONATION",
  "requestId": "Q1"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "screen": {
    "service": "FACEBOOK",
    "route": "report_link",
    "write": false,
    "previous": "Q1",
    "postId": "17"
  },
  "fake": {
    "postId": "51",
    "formId": "Y1",
    "category": "SYNTHETIC",
    "requestId": "QD1"
  },
  "copy": {
    "postId": "62",
    "formId": "R2",
    "category": "NCII",
    "requestId": "QN1"
  },
  "second": {
    "postId": "18",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q2"
  },
  "F1": {
    "postId": "17",
    "formId": "F1",
    "category": "NCII",
    "requestId": "QDF1"
  },
  "I1": {
    "postId": "17",
    "formId": "I1",
    "category": "SYNTHETIC",
    "requestId": "QDI1"
  },
  "I2": {
    "postId": "17",
    "formId": "I2",
    "category": "IMPERSONATION",
    "requestId": "QDI2"
  },
  "R1": {
    "postId": "62",
    "formId": "R1",
    "category": "SYNTHETIC",
    "requestId": "QDR1"
  },
  "supplement": {
    "previous": "Q1",
    "route": "report_link",
    "field": "capacity",
    "write": false,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "blocked": {
    "code": "INVALID",
    "write": false
  },
  "mixed": {
    "postId": "17",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "QM1"
  },
  "holdMix": {
    "write": false,
    "next": "GUIDANCE"
  },
  "multiF1": {
    "postId": "17",
    "formId": "F1",
    "category": "SYNTHETIC",
    "requestId": "Q41"
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "write": false,
    "state": "NEED_INPUT",
    "formId": "Y1",
    "reuse": [
      "capacity",
      "description"
    ],
    "required": [
      "position",
      "medium",
      "change",
      "timeRange"
    ],
    "missing": [
      "timeRange"
    ]
  },
  "multiY1Ready": {
    "postId": "51",
    "formId": "Y1",
    "category": "SYNTHETIC",
    "requestId": "Q42"
  },
  "multiR2": {
    "postId": "62",
    "formId": "R2",
    "category": "SYNTHETIC",
    "requestId": "Q43"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-24 신고 초안 작성과 누락 검사
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-23 서비스별 양식 9개와 지원 범위 · PLJ-26 목적지와 본문을 건별 승인 · PLJ-33 보완·거절·미조치와 지원 안내

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 박준 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 | 데스크·에이전트 통합 → PLJ-13, PLJ-31 · 단서·코어 연결 → PLJ-26 |
| 기능별 | 후보·신청 | 조사·실행 | 조사·실행 → PLJ-13 · 박준 · 사건·접수 → PLJ-31 |

근거·대상·사유·버전이 다른 예시를 차단해야 신청 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
