## 할 일

- 기존 신고 보완 · field 선택 시 PLJ-24에 previous, service, postId, next, transfer, field를 전달합니다.

- 보완·거절·미조치에 맞춰 다음 행동을 제시한다.
- 다음 작업　PLJ-31 사건 카드와 경과 보고

## 끝 조건 (이게 되면 Done)

- [ ] Meta · Q1 · 조치 없음 / Facebook 글 17 → 지원 안내 · 자동 전달 없음
- [ ] 다른 요청의 결과를 받음 → 기존 상태 유지
- [ ] 보완 요청 또는 거절을 받음 → 보완·거절별로 안내
- [ ] 거절·미조치·결과 불명에 같은 신고를 자동 반복하지 않는다.
- [ ] 보완은 다시 검토하고 조치가 없으면 선택한 위치의 지원 안내가 열린다.
- [ ] 신고 위치 대조 → Q1의 service와 postId를 사용자가 재선택한 대상과 대조합니다. 둘 중 하나라도 없거나 다르면 report_link를 만들지 않습니다.
- [ ] 보완·거절·미조치 → NEEDS_INFO의 field와 REJECTED의 reason은 사이트 응답에서만 읽습니다. 미조치는 지원 안내와 직접 신고 화면을 선택할 수 있습니다. 항목이나 사유가 없으면 추정하지 않고 사이트에서 확인합니다. 새 전송은 없습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["처리 결과 · Meta · Q1 · 조치 없음"] --> C{"이전 요청과 일치하나요?"}
    B["선택한 대상 · Facebook 글 17"] --> C
    C -->|예| D{"조치가 없었나요?"}
    C -->|아니요| E["기존 상태 유지"]
    D -->|예| F["지원 안내 · 자동 전달 없음"] --> G["사건 카드"]
    D -->|아니요| H["보완·거절별로 안내"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　후속 조치별 화면과 별도 인계
- 제외　지원기관 자동 전송
- 경로 제안　`apps/desk/followup/` · `feat/plj-33-supplement`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-36 | 상태 응답 | `site · requestId · receiptId · code` | Meta · Q1 · T1 · 조치 없음 |
| PLJ-36 | 상태 순번 · 서비스 · 대상 번호 | `revision · service · postId` | 2 · Facebook · 17 |
| PLJ-22 | 대상 확인 | `caseId · site · service · postId` | C1 · Meta · Facebook · 17 |
| PLJ-22 | 이전 요청 · 대상 확인 | `previous · confirmed` | Q1 · true |
| 사용자 | 당사자가 직접 선택한 신고 사유 또는 대상 확인 여부 | `selected` | true |

### 지원 안내 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `previous` | 이전 요청 | `Q1` | 이전 접수와 연결 |
| `next` | 다음 행동 | `SUPPORT_OFFER` | 지원 방법 제안 |
| `transfer` | 대신 전달 | `false` | 대신 보내지 않음 |
| `service` | 서비스 | `FACEBOOK` | 본인 신고의 서비스 |
| `postId` | 대상 번호 | `17` | 다시 확인한 글 번호 |

신청 자격 보완과 미조치 안내는 원래 번호, 서비스, 글을 대조합니다. 당사자가 확인한 뒤에만 기존 사이트 화면을 엽니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| PLJ-24 | 신고 초안 | 선택한 글마다 신고 초안을 만들고 부족한 칸만 다시 묻는다. |
| PLJ-40 | 사건 시험 | 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다. |
| PLJ-36 | 요청별 항목 | field와 reason은 사이트 회신에서만 읽습니다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "36": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "NO_ACTION",
    "revision": 2,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "22": {
    "caseId": "C1",
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "previous": "Q1",
    "confirmed": true
  },
  "extra": {
    "selected": true
  }
}
```

**기대 출력**

```json
{
  "previous": "Q1",
  "next": "SUPPORT_OFFER",
  "transfer": false,
  "service": "FACEBOOK",
  "postId": "17"
}
```

**보완 필요**

```json
{
  "previous": "Q1",
  "field": "capacity",
  "next": "report_link",
  "transfer": false,
  "service": "FACEBOOK",
  "postId": "17"
}
```

**거절**

```json
{
  "previous": "Q1",
  "reason": "SCOPE",
  "next": "REVIEW_REASON",
  "transfer": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "need": {
    "previous": "Q1",
    "field": "capacity",
    "next": "report_link",
    "transfer": false,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "rejected": {
    "previous": "Q1",
    "reason": "SCOPE",
    "next": "REVIEW_REASON",
    "transfer": false
  },
  "screen": {
    "previous": "Q1",
    "next": "report_link",
    "transfer": false,
    "service": "FACEBOOK",
    "postId": "17"
  },
  "bad": {
    "previous": "Q1",
    "next": "CHECK_ON_SITE",
    "transfer": false
  },
  "noTarget": {
    "previous": "Q1",
    "next": "CHECK_ON_SITE",
    "transfer": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-33 보완·거절·미조치와 지원 안내
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-24 신고 초안 작성과 누락 검사 · PLJ-31 사건 카드와 경과 보고 · PLJ-36 가상 사이트 상태 응답

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 단서·코어 연결 | 데스크·에이전트 통합 → PLJ-31 |
| 기능별 | 후보·신청 | 조사·실행 | 정승희 · 사건·접수 → PLJ-31 |

요청 소유 확인과 늦은 응답·중복 차단을 재현한 뒤 합칩니다.
