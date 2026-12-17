## 할 일

- 가진 자료에 따라 가능한 수단을 제시한다.
- 다음 작업　PLJ-11 데스크의 조사 계획 만들기

## 끝 조건 (이게 되면 Done)

- [ ] 계정 조사 동의 G1 / 계정 별명 demo → 계정 별명 · demo
- [ ] 계정·주소·사본이 없음 → 과거 찾기·보호 선택
- [ ] 별명 대신 사본을 선택 → 사본·주소·캡처로 분기
- [ ] 여러 단서는 각각 보존하고 원하지 않는 수단은 건너뛴다.
- [ ] 계정만 받아도 검색하고 단서가 없으면 별도 선택을 기다린다.
- [ ] 합성물 사본 L3 · 위임 GX → 보유한 사본은 지문 경로, 이미 아는 주소는 공개 글 확인으로 연결합니다. 동의 범위를 벗어나는 새 수단은 선택 전에 다시 묻습니다.
- [ ] C4 → URL마다 서비스와 위치를 유지합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["사건 C1 · 계정 조사 동의 G1"] --> C{"쓸 수 있는 단서가 있나요?"}
    B["사용자가 준 단서 · 계정 별명 demo"] --> C
    C -->|예| D{"계정 단서가 맞나요?"}
    C -->|아니요| E["과거 찾기·보호 선택"]
    D -->|예| F["계정 별명 · demo"] --> G["조사 계획"]
    D -->|아니요| H["사본·주소·캡처로 분기"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　단서별 선택 화면
- 제외　무단 크롤링
- 경로 제안　`apps/desk/intake/` · `feat/plj-05-clue`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-02 | 피해 유형과 자격 | `caseId · type · region · subject` | C1 · 사칭 · 한국 · 성인 본인 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| 사용자 | 자료 종류 | `kind` | 계정 |
| 사용자 | 검색을 허용한 계정 이름이나 아이디 | `alias` | demo |

### 계정 별명 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 소속 사건 유지 |
| `kind` | 종류 | `ACCOUNT` | 계정 검색으로 분류 |
| `alias` | 계정 별명 | `demo` | 직접 입력한 값 |

계정은 조사 계획, 사본은 지문 처리로 이어집니다. 주소와 캡처는 선택 경로입니다. 목적이 바뀌면 동의를 다시 받습니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-03 | 보호 안내 | 미성년자와 대리 요청을 안전하게 접수해 필요한 설명을 먼저 보여 준다. |
| PLJ-06 | 글 위치 | 당사자가 준 주소에서 가상 서비스와 글 번호만 읽는다. |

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
    "kind": "ACCOUNT",
    "alias": "demo"
  }
}
```

**기대 출력**

```json
{
  "caseId": "C1",
  "kind": "ACCOUNT",
  "alias": "demo"
}
```

**비동의 성적 이미지**

```json
{
  "caseId": "C2",
  "kind": "COPY",
  "localRef": "L2"
}
```

**일치 없음**

```json
{
  "caseId": "C3",
  "kind": "NONE"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "copy": {
    "caseId": "C2",
    "kind": "COPY",
    "localRef": "L2"
  },
  "none": {
    "caseId": "C3",
    "kind": "NONE"
  },
  "url": {
    "caseId": "C1",
    "kind": "URL",
    "url": "https://meta.example/facebook/17"
  },
  "screen": {
    "caseId": "C1",
    "kind": "SCREEN",
    "localRef": "L1"
  },
  "copyFake": {
    "caseId": "C3",
    "kind": "COPY",
    "localRef": "L3"
  },
  "direct": {
    "caseId": "C2",
    "kind": "URL",
    "url": "https://reddit.example/post/62"
  },
  "fakeUrl": {
    "caseId": "C3",
    "kind": "URL",
    "url": "https://youtube.example/watch/51"
  },
  "mixed": {
    "caseId": "C1",
    "kind": "ACCOUNT",
    "alias": "demo"
  },
  "multiF1": {
    "caseId": "C4",
    "kind": "URL",
    "url": "https://meta.example/facebook/post/17"
  },
  "multiY1": {
    "caseId": "C4",
    "kind": "URL",
    "url": "https://youtube.example/watch/51"
  },
  "multiR2": {
    "caseId": "C4",
    "kind": "URL",
    "url": "https://reddit.example/post/62"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-05 단서 입력과 경로 선택
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-06 링크에서 글 번호 읽기 · PLJ-07 화면 캡처에서 글자만 인계 · PLJ-08 사본 지문 만들기와 폐기

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 가상 플랫폼·접수함 | 이성빈 · 데스크·에이전트 통합 → PLJ-11, PLJ-13 |
| 기능별 | 이성빈 · 사건·접수 | 조사·실행 | 조사·실행 → PLJ-06, PLJ-07, PLJ-08, PLJ-11, PLJ-13 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
