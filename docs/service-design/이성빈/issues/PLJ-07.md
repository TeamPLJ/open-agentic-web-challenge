## 할 일

- 캡처에서 기기 안에서 읽은 글자만 다시 확인받는다.
- 다음 작업　PLJ-11 데스크의 조사 계획 만들기

## 끝 조건 (이게 되면 Done)

- [ ] 기기 안의 이미지 L1 / 위임 G1 · 확인한 글자 demo → 계정 별명 · demo
- [ ] 글자를 읽지 못함 → 직접 입력 안내
- [ ] 인식한 이름을 수정 중 → 수정 전까지 검색 중지
- [ ] 읽지 못했거나 확인하지 않았다면 검색하지 않는다.
- [ ] 오인식한 글자를 고친 뒤 확인한 값만 남는다.
- [ ] 사용자가 고친 캡처 글자 → 계정명 demo는 검색으로, 확인한 주소는 kind=URL과 url을 붙여 주소 검사로 넘깁니다. 오인식·미확정·거절 시 중단하고 캡처와 중간값을 해제합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["캡처 원본 · 기기 안의 이미지 L1"] --> C{"글자를 읽었나요?"}
    B["계정 조사 동의 · 위임 G1 · 확인한 글자 demo"] --> C
    C -->|예| D{"사용자가 확인했나요?"}
    C -->|아니요| E["직접 입력 안내"]
    D -->|예| F["계정 별명 · demo"] --> G["조사 계획"]
    D -->|아니요| H["수정 전까지 검색 중지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　글자 확인 화면과 판독 실패 경로
- 제외　문자 인식 모델 선정
- 경로 제안　`apps/desk/intake/` · `feat/plj-07-capture-text`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-05 | 사용자가 준 단서 | `caseId · kind · localRef` | C1 · 캡처 · L1 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| 사용자 | 캡처에서 읽고 사용자가 확인한 글자 | `confirmedText` | demo |

### 계정 별명 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 기존 사건 유지 |
| `kind` | 종류 | `ACCOUNT` | 계정 검색으로 분류 |
| `alias` | 계정 별명 | `demo` | 사용자가 고친 글자 |

원본과 인식 중간값은 사용 후 해제한다. 추출한 지시문은 실행하지 않는다. 주소면 PLJ-06의 형식 검사를 먼저 거친다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "05": {
    "caseId": "C1",
    "kind": "SCREEN",
    "localRef": "L1"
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
    "confirmedText": "demo"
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

**주소 입력**

```json
{
  "caseId": "C1",
  "kind": "URL",
  "url": "https://meta.example/facebook/17"
}
```

**거절 또는 제외**

```json
{
  "code": "USER_DENIED",
  "attempted": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "url": {
    "caseId": "C1",
    "kind": "URL",
    "url": "https://meta.example/facebook/17"
  },
  "no": {
    "code": "USER_DENIED",
    "attempted": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-07 화면 캡처에서 글자만 인계
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-05 단서 입력과 경로 선택 · PLJ-06 링크에서 글 번호 읽기 · PLJ-11 데스크의 조사 계획 만들기

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-11, PLJ-13 |
| 기능별 | 조사·실행 | 이성빈 · 사건·접수 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
