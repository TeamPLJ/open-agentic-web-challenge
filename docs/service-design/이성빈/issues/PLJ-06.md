## 할 일

- 당사자가 준 주소에서 가상 서비스와 글 번호만 읽는다.
- 다음 작업　PLJ-11 데스크의 조사 계획 만들기

## 끝 조건 (이게 되면 Done)

- [ ] meta.example/facebook/17 / 기능 켬 · 사용자 확인 → 글 위치 · Facebook · 17
- [ ] 허용하지 않은 주소 입력 → 방문 없이 중단
- [ ] 사용자가 위치를 확인하지 않음 → 위치 다시 확인
- [ ] 출처·서비스·형식 불일치는 방문 없이 종료한다.
- [ ] 사이트가 다른 같은 번호와 허용하지 않은 주소를 구별한다.
- [ ] Reddit 주소 /post/62 → 주소에서 REDDIT·62만 남깁니다. C2의 별도 공개 확인 권한 GN으로 후보 N1을 생성합니다. 사이트·서비스·경로 중 하나가 다르면 네트워크 접촉 0회입니다.
- [ ] C4 → 서로 다른 서비스의 글 번호가 같아도 별개입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["받은 주소 · meta.example/facebook/17"] --> C{"허용한 주소 형식인가요?"}
    B["주소 사용 · 기능 켬 · 사용자 확인"] --> C
    C -->|예| D{"위치를 확인했나요?"}
    C -->|아니요| E["방문 없이 중단"]
    D -->|예| F["글 위치 · Facebook · 17"] --> G["상세 조회 계획"]
    D -->|아니요| H["위치 다시 확인"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　주소 해석기와 거절 예시
- 제외　외부 링크 열기
- 경로 제안　`apps/desk/intake/` · `feat/plj-06-post-url`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-05 | 사용자가 준 단서 | `caseId · kind · url` | C1 · URL · https://meta.example/facebook/17 |
| 사용자 | 사용 여부 | `enabled` | true |
| 사용자 | 사용자가 해당 내용을 확인했는지 | `confirmed` | true |

### 글 위치 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 허용한 주소에서 확인 |
| `service` | 서비스 | `FACEBOOK` | 주소 경로를 해석 |
| `postId` | 대상 번호 | `17` | 추적값 없이 추출 |
| `caseId` | 사건 번호 | `C1` | 기존 사건 유지 |
| `via` | 확인 경로 | `URL` | 주소로 확인한 기록 |

주소 실험을 켰을 때만 작동한다. 추적 값과 추가 경로는 버린다. 직접 단서도 상세 조회 전에 출처와 목적을 확인한다. 자동 이동은 하지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-13 | 도구 본문 | 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| PLJ-18 | 후보 | 같은 대상을 합치고 다른 글을 따로 남긴다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "05": {
    "caseId": "C1",
    "kind": "URL",
    "url": "https://meta.example/facebook/17"
  },
  "extra": {
    "enabled": true,
    "confirmed": true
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
  "via": "URL"
}
```

**알고 있는 게시물**

```json
{
  "site": "REDDIT",
  "service": "REDDIT",
  "postId": "62",
  "caseId": "C2",
  "via": "URL"
}
```

**잘못된 요청**

```json
{
  "code": "INVALID",
  "attempted": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "direct": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C2",
    "via": "URL"
  },
  "bad": {
    "code": "INVALID",
    "attempted": false
  },
  "fakeUrl": {
    "caseId": "C3",
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "via": "URL"
  },
  "multiF1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C4",
    "via": "URL"
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C4",
    "via": "URL"
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C4",
    "via": "URL"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-06 링크에서 글 번호 읽기
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-05 단서 입력과 경로 선택 · PLJ-07 화면 캡처에서 글자만 인계 · PLJ-18 출처별 후보 통합과 중복 제거

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 가상 플랫폼·접수함 | 이성빈 · 데스크·에이전트 통합 → PLJ-11, PLJ-13, PLJ-18 |
| 기능별 | 조사·실행 | 이성빈 · 사건·접수 | 후보·신청 → PLJ-18 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
