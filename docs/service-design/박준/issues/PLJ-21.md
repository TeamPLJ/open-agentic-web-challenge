## 할 일

- 각 후보마다 해당 피해를 뒷받침하는 자료를 묶는다.
- 다음 작업　PLJ-22 플랫폼에서 후보별 확인과 제외

## 끝 조건 (이게 되면 Done)

- [ ] 글 17 · 허위 소개 · V1 / 사칭 · 위임 G1 → 사칭 근거 · FALSE_BIO
- [ ] 다른 사건의 후보가 섞임 → 다른 대상의 근거 제외
- [ ] 글 19는 이름만 같음 → 이름만 같으면 보류
- [ ] 글 변경·다른 사건·근거 누락·형식 오류를 승인 대상으로 올리지 않는다.
- [ ] 각각 근거가 있는 두 건을 모두 남기고 이름만 같은 건을 보류한다.
- [ ] 사칭과 합성 정황 → 근거를 사유별로 저장합니다. Facebook 글 19에 이름 일치만 따로 준비하면 보류합니다.
- [ ] 사유별로 확인하기 → 허위 소개와 본인 행세는 별개의 사칭 근거입니다. 비동의 진술과 합성 변경 설명도 대상별로 묶습니다. 이름만 같거나 버전이 다른 경우 보류합니다.
- [ ] 박준 · 브라우저 특징 추출 → 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. 영상 51의 변경 설명이 따로 필요합니다.
- [ ] C4 · 세 게시물 신고 → 같은 피해 설명을 써도 각 글의 정황과 버전을 확인합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["후보 K1 · 글 17 · 허위 소개 · V1"] --> C{"같은 사건과 대상인가요?"}
    B["사건 C1 · 사칭 · 위임 G1"] --> C
    C -->|예| D{"사칭 정황이 있나요?"}
    C -->|아니요| E["다른 대상의 근거 제외"]
    D -->|예| F["사칭 근거 · FALSE_BIO"] --> G["당사자 확인"]
    D -->|아니요| H["이름만 같으면 보류"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　유형별 근거표와 여러 후보 시험
- 제외　신고 여부 자동 결정
- 경로 제안　`packages/agent/evidence/` · `feat/plj-21-evidence`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-02 | 피해 유형과 자격 | `caseId · type · region · subject` | C1 · 사칭 · 한국 · 성인 본인 |
| PLJ-18 | 후보 | `site · service · postId · caseId` | Meta · Facebook · 17 · C1 |
| PLJ-18 | 후보 번호 · 확인 경로 | `candidate · via` | K1 · SEARCH |
| PLJ-45 | 공개된 정황 | `site · service · postId · signal` | Meta · Facebook · 17 · 허위 소개 |
| PLJ-45 | 버전 | `version` | V1 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| 확인값 | 사용자가 의심하는 도용 정황이 있는지 | `suspectedMisuse` | true |
| 확인값 | 기준 버전 | `version` | V1 |

### 사칭 근거 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 조회 출처 유지 |
| `service` | 서비스 | `FACEBOOK` | 공개 정보와 대조 |
| `postId` | 대상 번호 | `17` | 같은 대상인지 확인 |
| `caseId` | 사건 번호 | `C1` | 후보의 사건 유지 |
| `candidate` | 후보 번호 | `K1` | 선택한 후보 유지 |
| `type` | 피해 유형 | `IMPERSONATION` | 사건 분류와 대조 |
| `basis` | 피해 근거 | `FALSE_BIO` | 허위 소개 확인 |
| `version` | 버전 | `V1` | 근거 확인 시점 |

비동의는 해당 대상과 비동의 진술, 합성은 대상과 변경 부분 설명, 사칭은 해당 계정과 허위 소개·행세 등 구체적 정황을 확인한다. 한 문구나 얼굴 점수를 공통 필수값으로 두지 않는다. 사본 지문 접수는 PLJ-25부터 별도로 진행한다. 피해·진위 확정은 하지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-22 | 대상 확인 | 후보를 하나씩 선택·제외하거나 모두 보류할 수 있게 한다. |
| PLJ-23 | 양식 | 서비스·사유·지역·자격에 맞는 후보 양식을 찾는다. |
| PLJ-24 | 신고 초안 | 선택한 글마다 신고 초안을 만들고 부족한 칸만 다시 묻는다. |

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
  "18": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "via": [
      "SEARCH"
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
    "suspectedMisuse": true,
    "version": "V1"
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
  "basis": "FALSE_BIO",
  "version": "V1"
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
  "basis": "CHANGE_DESCRIPTION",
  "version": "V1"
}
```

**비동의 성적 이미지**

```json
{
  "site": "REDDIT",
  "service": "REDDIT",
  "postId": "62",
  "caseId": "C2",
  "candidate": "N1",
  "type": "NCII",
  "basis": "NO_CONSENT",
  "version": "V1"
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
    "basis": "CHANGE_DESCRIPTION",
    "version": "V1"
  },
  "copy": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C2",
    "candidate": "N1",
    "type": "NCII",
    "basis": "NO_CONSENT",
    "version": "V1"
  },
  "hold": {
    "caseId": "C1",
    "candidate": "K3",
    "review": "HOLD"
  },
  "second": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "18",
    "caseId": "C1",
    "candidate": "K2",
    "type": "IMPERSONATION",
    "basis": "FALSE_ACCOUNT",
    "version": "V1"
  },
  "F1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C2",
    "candidate": "N2",
    "type": "NCII",
    "basis": "NO_CONSENT",
    "version": "V1"
  },
  "I1": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C3",
    "candidate": "D4",
    "type": "SYNTHETIC",
    "basis": "CHANGE_DESCRIPTION",
    "version": "V1"
  },
  "I2": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K5",
    "type": "IMPERSONATION",
    "basis": "FALSE_ACCOUNT",
    "version": "V1"
  },
  "R1": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C3",
    "candidate": "D5",
    "type": "SYNTHETIC",
    "basis": "CHANGE_DESCRIPTION",
    "version": "V1"
  },
  "insta": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K5",
    "type": "IMPERSONATION",
    "basis": "FALSE_ACCOUNT",
    "version": "V1"
  },
  "mixed": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "type": "IMPERSONATION",
    "basis": "FALSE_BIO",
    "version": "V1",
    "reasons": [
      "IMPERSONATION",
      "SYNTHETIC"
    ],
    "evidence": [
      "FALSE_BIO",
      "CHANGE_DESCRIPTION"
    ]
  },
  "multiF1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C4",
    "candidate": "K41",
    "type": "SYNTHETIC",
    "basis": "CHANGE_DESCRIPTION",
    "version": "V1"
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C4",
    "candidate": "K42",
    "type": "SYNTHETIC",
    "basis": "CHANGE_DESCRIPTION",
    "version": "V1"
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C4",
    "candidate": "K43",
    "type": "SYNTHETIC",
    "basis": "CHANGE_DESCRIPTION",
    "version": "V1"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-21 세 유형별 근거와 후보 연결
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-45 공개 글·프로필의 단서 확인 · PLJ-22 플랫폼에서 후보별 확인과 제외

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 데스크·에이전트 통합 | 단서·코어 연결 | 단서·코어 연결 → PLJ-22 · 박준 · 가상 플랫폼·접수함 → PLJ-23, PLJ-24, PLJ-40 |
| 기능별 | 후보·신청 | 박준 · 사건·접수 | 박준 · 사건·접수 → PLJ-31 |

근거·대상·사유·버전이 다른 예시를 차단해야 신청 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
