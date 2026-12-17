## 할 일

- 후보를 하나씩 선택·제외하거나 모두 보류할 수 있게 한다.
- 다음 작업　PLJ-23 서비스별 양식 9개와 지원 범위

## 끝 조건 (이게 되면 Done)

- [ ] 글 17 · 허위 소개 · V1 / 위임 G1 · 대상 확인 → 확인된 글 · 17 · V1
- [ ] 확인 중 글의 버전이 바뀜 → 이전 확인 무효화
- [ ] 이 글을 신고 대상에서 뺌 → 해당 글 제외 · 전송 없음
- [ ] 후보·버전·근거가 바뀌면 확인을 무효화한다.
- [ ] 여러 건 선택과 모두 제외를 구별하고 자동 제출하지 않는다.
- [ ] 같은 위치에 사유 두 개 → 작업 중인 글과 버전을 확인하고 당사자가 고른 사유를 고정합니다. 확인을 철회하면 두 사유 모두 전송하지 않습니다.
- [ ] 두 후보 중 선택 0건 → confirmed=false이면 사건에 보류와 지원 선택지만 남깁니다. 후보가 없거나 모두 제외하면 초안·승인·신고가 모두 0건입니다.
- [ ] 박준 · 브라우저 특징 추출 → 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. 신고 전 매체·근거·버전을 다시 확인합니다.
- [ ] C4 · 세 게시물 신고 → 신고할 대상과 사유를 하나씩 확인합니다. 제외한 대상만 목록에서 뺍니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["후보 K1 · 글 17 · 허위 소개 · V1"] --> C{"근거와 버전이 같은가요?"}
    B["사용자 선택 · 위임 G1 · 대상 확인"] --> C
    C -->|예| D{"이 글을 선택했나요?"}
    C -->|아니요| E["이전 확인 무효화"]
    D -->|예| F["확인된 글 · 17 · V1"] --> G["양식 찾기"]
    D -->|아니요| H["해당 글 제외 · 전송 없음"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　대상별 선택과 취소 화면
- 제외　쓰기 승인
- 경로 제안　`apps/desk/confirm/` · `feat/plj-22-masked-choice`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-21 | 유형별 근거 | `caseId · candidate · postId · type` | C1 · K1 · 17 · 사칭 |
| PLJ-21 | 피해 근거 · 버전 | `basis · version` | 허위 소개 · V1 |
| PLJ-04 | 동의한 범위 | `caseId · grant · sites · purposes` | C1 · G1 · Meta / YouTube / Reddit · 계정 / 공개 조회 / 신고 / 상태 조회 |
| PLJ-04 | 위임 유효 | `active` | true |
| 사용자 | 사용자가 고른 처리 방법이나 확인 결과 | `choice` | YES |

### 확인된 글 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `site` | 플랫폼 | `META` | 후보가 속한 곳 |
| `service` | 서비스 | `FACEBOOK` | 후보의 서비스 |
| `postId` | 대상 번호 | `17` | 확인한 글 번호 |
| `caseId` | 사건 번호 | `C1` | 현재 사건 대조 |
| `candidate` | 후보 번호 | `K1` | 선택한 후보 |
| `confirmed` | 대상 확인 | `true` | 당사자가 확인 |
| `version` | 버전 | `V1` | 확인한 버전 고정 |

얼굴 후보는 PLJ-20에서 플랫폼 안의 흐린 화면을 보고 위치 공개를 고른다. PLJ-22는 그 뒤 사유와 대상을 확인한다. 사칭은 공개 계정과 관련 맥락을 확인한다. 어느 확인도 PLJ-26의 전송 승인을 대신하지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-23 | 양식 | 서비스·사유·지역·자격에 맞는 후보 양식을 찾는다. |
| PLJ-05 | 단서 | 가진 자료에 따라 가능한 수단을 제시한다. |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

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
    "choice": "YES"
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
  "confirmed": true,
  "version": "V1"
}
```

**거절 또는 제외**

```json
{
  "site": "META",
  "service": "FACEBOOK",
  "postId": "17",
  "caseId": "C1",
  "candidate": "K1",
  "confirmed": false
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
  "confirmed": true,
  "version": "V1"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "no": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "confirmed": false
  },
  "fake": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C3",
    "candidate": "D1",
    "confirmed": true,
    "version": "V1"
  },
  "direct": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C2",
    "candidate": "N1",
    "confirmed": true,
    "version": "V1"
  },
  "second": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "18",
    "caseId": "C1",
    "candidate": "K2",
    "confirmed": true,
    "version": "V1"
  },
  "allNo": {
    "caseId": "C1",
    "confirmed": false,
    "next": "GUIDANCE"
  },
  "F1": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C2",
    "candidate": "N2",
    "confirmed": true,
    "version": "V1"
  },
  "I1": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C3",
    "candidate": "D4",
    "confirmed": true,
    "version": "V1"
  },
  "I2": {
    "site": "META",
    "service": "INSTAGRAM",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K5",
    "confirmed": true,
    "version": "V1"
  },
  "R1": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C3",
    "candidate": "D5",
    "confirmed": true,
    "version": "V1"
  },
  "reselect": {
    "caseId": "C1",
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "previous": "Q1",
    "confirmed": true
  },
  "mixed": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "confirmed": true,
    "version": "V1",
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
    "version": "V1",
    "confirmed": true
  },
  "multiY1": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "51",
    "caseId": "C4",
    "candidate": "K42",
    "version": "V1",
    "confirmed": true
  },
  "multiR2": {
    "site": "REDDIT",
    "service": "REDDIT",
    "postId": "62",
    "caseId": "C4",
    "candidate": "K43",
    "version": "V1",
    "confirmed": true
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-22 플랫폼에서 후보별 확인과 제외
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-18 출처별 후보 통합과 중복 제거 · PLJ-21 세 유형별 근거와 후보 연결 · PLJ-31 사건 카드와 경과 보고

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 데스크·에이전트 통합 | 데스크·에이전트 통합 → PLJ-11, PLJ-31 · 박준 · 가상 플랫폼·접수함 → PLJ-23, PLJ-24, PLJ-33, PLJ-40 |
| 기능별 | 후보·신청 | 조사·실행 | 조사·실행 → PLJ-05, PLJ-11 · 박준 · 사건·접수 → PLJ-31 |

근거·대상·사유·버전이 다른 예시를 차단해야 신청 경로를 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
