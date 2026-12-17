## 할 일

- 상황을 한 번 듣고 피해 유형·당사자·지역을 최소한으로 좁힌다.
- 다음 작업　PLJ-04 목적별 동의와 위임 범위 관리

## 끝 조건 (이게 되면 Done)

- [ ] 신규 접수 · NEW / 사칭 · 성인 본인 · 한국 → 사건 C1 · 사칭 · 한국
- [ ] 적용 지역을 모름 → 모르는 항목만 다시 질문
- [ ] 미성년자 또는 대리 신청 → 보호·대리 안내
- [ ] 유형이나 지역이 불명확하면 추가 질문만 한다.
- [ ] 세 유형을 각각 시작하고 미성년·대리·불명은 안내로 분기한다.
- [ ] 복합 피해 → 한 글의 사칭과 합성 정황을 각각 보존합니다. 최종 선택 전까지 접수는 0건입니다.
- [ ] 한 글에 사칭과 합성 정황이 함께 있음 → C1에서 사유를 따로 확인하고 같은 위치는 한 번만 선택합니다. 자격 불명은 안내로, 둘 다 미선택이면 쓰기 0회입니다.
- [ ] C4 · 세 게시물 신고 → 유형·지역·본인 여부를 사건 안에서 한 번 확인합니다. 게시물 주소는 서비스마다 분리합니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["새 상담 · 신규 접수 · NEW"] --> C{"유형과 지역을 확인했나요?"}
    B["사용자 답변 · 사칭 · 성인 본인 · 한국"] --> C
    C -->|예| D{"성인 본인인가요?"}
    C -->|아니요| E["모르는 항목만 다시 질문"]
    D -->|예| F["사건 C1 · 사칭 · 한국"] --> G["목적별 동의"]
    D -->|아니요| H["보호·대리 안내"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　세 유형 선택과 보호 분기
- 제외　진위·위법성 판정
- 경로 제안　`apps/desk/intake/` · `feat/plj-02-case-type`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-01 | 접수 경로 | `entry` | 처음 상담 |
| 사용자 | 사건에서 확인한 피해 유형 | `type` | 사칭 |
| 사용자 | 당사자 구분 | `subject` | 성인 본인 |
| 사용자 | 적용할 지역 | `region` | 한국 |

### 사건 C1 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `caseId` | 사건 번호 | `C1` | 새 사건에 부여 |
| `type` | 피해 유형 | `IMPERSONATION` | 선택한 사칭 유형 |
| `region` | 적용 지역 | `KR` | 사용자 답변 |
| `subject` | 당사자 구분 | `SELF_ADULT` | 성인 본인 확인 |

NCII는 비동의 성적 이미지, SYNTHETIC은 딥페이크·합성물, IMPERSONATION은 사칭이다. 복합 피해는 같은 사건에서 해당 사유를 각각 검토한다. 한 글에 중복 신고하지 않는다. 이름·신분증·생년월일은 여기서 받지 않는다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-04 | 위임 | 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| PLJ-03 | 보호 안내 | 미성년자와 대리 요청을 안전하게 접수해 필요한 설명을 먼저 보여 준다. |
| PLJ-05 | 단서 | 가진 자료에 따라 가능한 수단을 제시한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "01": {
    "entry": "NEW"
  },
  "extra": {
    "type": "IMPERSONATION",
    "subject": "SELF_ADULT",
    "region": "KR"
  }
}
```

**기대 출력**

```json
{
  "caseId": "C1",
  "type": "IMPERSONATION",
  "region": "KR",
  "subject": "SELF_ADULT"
}
```

**비동의 성적 이미지**

```json
{
  "caseId": "C2",
  "type": "NCII",
  "region": "US",
  "subject": "SELF_ADULT"
}
```

**합성물**

```json
{
  "caseId": "C3",
  "type": "SYNTHETIC",
  "region": "KR",
  "subject": "SELF_ADULT"
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "copy": {
    "caseId": "C2",
    "type": "NCII",
    "region": "US",
    "subject": "SELF_ADULT"
  },
  "fake": {
    "caseId": "C3",
    "type": "SYNTHETIC",
    "region": "KR",
    "subject": "SELF_ADULT"
  },
  "minor": {
    "subject": "MINOR"
  },
  "proxy": {
    "subject": "PROXY"
  },
  "unknown": {
    "subject": "UNSURE"
  },
  "mixed": {
    "caseId": "C1",
    "type": "IMPERSONATION",
    "region": "KR",
    "subject": "SELF_ADULT",
    "reasons": [
      "IMPERSONATION",
      "SYNTHETIC"
    ]
  },
  "multi": {
    "caseId": "C4",
    "type": "SYNTHETIC",
    "region": "US",
    "subject": "SELF_ADULT"
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-02 피해 유형·대상·지역 확인
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-03 별도 도움이 필요한 경우 안내 · PLJ-21 세 유형별 근거와 후보 연결 · PLJ-22 플랫폼에서 후보별 확인과 제외

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 정승희 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 → PLJ-21 · 정승희 · 가상 플랫폼·접수함 → PLJ-23 |
| 기능별 | 정승희 · 사건·접수 | 후보·신청 | 조사·실행 → PLJ-05 · 후보·신청 → PLJ-21, PLJ-23 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.

미국 성인 본인의 비동의 성적 합성물 사건 C4입니다. Facebook 글 17과 YouTube 영상 51, Reddit 글 62를 각각 확인했습니다. 영상 시간대가 빠져도 F1과 R2는 따로 승인할 수 있습니다. 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다.
