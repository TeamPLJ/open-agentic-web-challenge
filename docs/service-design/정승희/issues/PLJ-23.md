## 할 일

- 공통 질문은 사건·사람·목적·사실·유형이 같을 때만 한 번 묻습니다. 각 대상의 답과 부족한 항목을 구분해 24로 넘깁니다.

- 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
- 다음 작업　PLJ-24 신고 초안 작성과 누락 검사

## 끝 조건 (이게 되면 Done)

- [ ] Facebook 글 17 · 사칭 / 성인 본인 · 한국 → 사칭 양식 F2 · 필수 항목 3개
- [ ] 자격 또는 지역이 미확인 → 자격 확인 안내
- [ ] 서비스에 맞는 양식이 없음 → 직접 신고 방법 안내
- [ ] 불명확한 지역·미성년·제한 대상은 자동 접수에서 제외한다.
- [ ] 다섯 서비스의 아홉 양식을 대조하고 미지원 조합은 안내한다.
- [ ] 복합 사유 중 사칭 선택 → 한국 성인 본인이 Facebook 글 17에서 사칭을 선택하면 F2만 준비합니다. 다른 사유를 자동으로 추가하지 않습니다.
- [ ] 서비스·지역·사유를 함께 확인 → 가상 초안 7개와 구글 안내 2개를 구분합니다. 검색결과 제외는 원문 삭제를 뜻하지 않습니다. 미성년·대리·지역 불명·미지원 조합이면 자동 접수하지 않습니다.
- [ ] 정승희 · 두 모델 교차검증 → 사칭 신고에 YouTube의 Y1을 사용하지 않습니다. 영상 51은 AI 변조 근거를 확인합니다.
- [ ] C4 · 세 게시물 신고 → 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
- [ ] Y1 · 영상 위치만 확인 → Y1의 position은 신고할 매체 위치입니다. 영상 속 특정 부분을 신고할 때는 timeRange도 필요합니다. C3은 00:12를 확인한 예시이고 C4는 그 답만 빠진 상태에서 시작합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["확인한 신고 대상 · Facebook 글 17 · 사칭"] --> C{"지역과 자격이 맞나요?"}
    B["신청 자격 · 성인 본인 · 한국"] --> C
    C -->|예| D{"지원 양식이 있나요?"}
    C -->|아니요| E["자격 확인 안내"]
    D -->|예| F["사칭 양식 F2 · 필수 항목 3개"] --> G["신고 초안"]
    D -->|아니요| H["직접 신고 방법 안내"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　양식 선택표와 누락 안내
- 제외　실제 정책 보장
- 경로 제안　`packages/contracts/forms/` · `feat/plj-23-forms`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-02 | 피해 유형과 자격 | `caseId · type · region · subject` | C1 · 사칭 · 한국 · 성인 본인 |
| PLJ-21 | 유형별 근거 | `caseId · candidate · postId · type` | C1 · K1 · 17 · 사칭 |
| PLJ-21 | 피해 근거 · 버전 | `basis · version` | 허위 소개 · V1 |
| PLJ-22 | 대상 확인 | `site · service · postId · caseId` | Meta · Facebook · 17 · C1 |
| PLJ-22 | 후보 번호 · 대상 확인 · 버전 | `candidate · confirmed · version` | K1 · true · V1 |
| 확인값 | 해당 서비스에 맞는 양식이 있는지 | `supported` | true |

### 사칭 양식 F2 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 후보의 플랫폼 |
| `service` | 서비스 | `FACEBOOK` | 서비스별 양식 선택 |
| `postId` | 대상 번호 | `17` | 확인한 글 번호 |
| `caseId` | 사건 번호 | `C1` | 기존 사건 유지 |
| `candidate` | 후보 번호 | `K1` | 기존 후보 유지 |
| `type` | 피해 유형 | `IMPERSONATION` | 신청 사유 확인 |
| `formId` | 양식 번호 | `F2` | 사칭 양식 선택 |
| `fields` | 필수 항목 | `displayName / profile / capacity` | 양식에서 필요한 칸 |

가상 Meta 안에서도 Facebook과 Instagram을 구분한다. 검색결과 제외는 게시물 삭제와 다르다. 이름·설명 등의 실제 내용은 현재 화면에서만 쓰며 필요한 칸을 늦게 묻는다. 예시의 service는 플랫폼 안의 실제 서비스 구분이다. 신고자 이름과 사칭 이름, 현재 나이와 제작 당시 연령, 거주지와 권리 주장 국가는 별도 항목입니다. 서명·신분증은 사이트에서 본인이 처리합니다. 한 항목을 고치면 그 답을 쓰는 초안과 승인만 폐기합니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-24 | 신고 초안 | 선택한 글마다 신고 초안을 만들고 부족한 칸만 다시 묻는다. |
| PLJ-03 | 보호 안내 | 미성년자와 대리 요청을 안전하게 접수해 필요한 설명을 먼저 보여 준다. |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "02": {
    "caseId": "C1",
    "type": "IMPERSONATION",
    "region": "KR",
    "subject": "SELF_ADULT"
  },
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
  "extra": {
    "supported": true
  }
}
```

**기대 출력**

```json
{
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
}
```

**합성물**

```json
{
  "site": "YOUTUBE",
  "service": "YOUTUBE",
  "postId": "51",
  "caseId": "C3",
  "candidate": "D1",
  "type": "SYNTHETIC",
  "formId": "Y1",
  "fields": [
    "medium",
    "change",
    "position",
    "timeRange"
  ]
}
```

**직접 신고**

```json
{
  "route": "GUIDANCE",
  "write": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "fake": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C3",
    "candidate": "D1",
    "type": "SYNTHETIC",
    "formId": "Y1",
    "fields": [
      "medium",
      "change",
      "position",
      "timeRange"
    ]
  },
  "manual": {
    "route": "GUIDANCE",
    "write": false
  },
  "direct": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C2",
    "candidate": "N1",
    "type": "NCII",
    "formId": "R2",
    "fields": [
      "consent",
      "kind",
      "position"
    ]
  },
  "second": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "18",
    "caseId": "C1",
    "candidate": "K2",
    "type": "IMPERSONATION",
    "formId": "F2",
    "fields": [
      "displayName",
      "profile",
      "capacity"
    ]
  },
  "F1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C2",
    "candidate": "N2",
    "type": "NCII",
    "formId": "F1",
    "fields": [
      "consent",
      "kind",
      "ageAtCreation"
    ]
  },
  "I1": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C3",
    "candidate": "D4",
    "type": "SYNTHETIC",
    "formId": "I1",
    "fields": [
      "subject",
      "relationship",
      "position"
    ]
  },
  "I2": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K5",
    "type": "IMPERSONATION",
    "formId": "I2",
    "fields": [
      "profile",
      "userName",
      "capacity"
    ]
  },
  "R1": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C3",
    "candidate": "D5",
    "type": "SYNTHETIC",
    "formId": "R1",
    "fields": [
      "region",
      "violation",
      "position"
    ]
  },
  "G1": {
    "formId": "G1",
    "route": "GUIDANCE",
    "write": false,
    "service": "GOOGLE_SEARCH"
  },
  "G2": {
    "formId": "G2",
    "route": "GUIDANCE",
    "write": false,
    "service": "GOOGLE_SEARCH"
  },
  "mixed": {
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
    ],
    "reasons": [
      "IMPERSONATION",
      "SYNTHETIC"
    ],
    "selected": "IMPERSONATION"
  },
  "multiF1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C4",
    "candidate": "K41",
    "formId": "F1",
    "type": "SYNTHETIC",
    "fields": [
      "capacity",
      "kind",
      "consent",
      "ageAtCreation"
    ]
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C4",
    "candidate": "K42",
    "formId": "Y1",
    "type": "SYNTHETIC",
    "fields": [
      "capacity",
      "description",
      "position",
      "medium",
      "change",
      "timeRange"
    ]
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C4",
    "candidate": "K43",
    "formId": "R2",
    "type": "SYNTHETIC",
    "fields": [
      "capacity",
      "kind",
      "consent",
      "description",
      "position",
      "rightsCountry",
      "published"
    ]
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-23 서비스별 양식 9개와 지원 범위
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-02 피해 유형·대상·지역 확인 · PLJ-21 세 유형별 근거와 후보 연결 · PLJ-22 플랫폼에서 후보별 확인과 제외 · PLJ-24 신고 초안 작성과 누락 검사

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 단서·코어 연결 | 단서·코어 연결 → PLJ-03 · 데스크·에이전트 통합 → PLJ-31 |
| 기능별 | 후보·신청 | 정승희 · 사건·접수 | 정승희 · 사건·접수 → PLJ-03, PLJ-31 |

근거·대상·사유·버전이 다른 예시를 차단해야 신청 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
