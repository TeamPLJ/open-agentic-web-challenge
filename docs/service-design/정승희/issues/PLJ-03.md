## 할 일

- 미성년자와 대리 요청을 안전하게 접수해 필요한 설명을 먼저 보여 준다.
- 다음 작업　PLJ-31 사건 카드와 경과 보고

## 끝 조건 (이게 되면 Done)

- [ ] 미성년자 · MINOR / 보호 안내 · SAFE → 보호 안내 · 업로드 0건
- [ ] 성인 본인으로 확인 → 일반 상담으로 복귀
- [ ] 이용 가능한 채널이 없음 → 자료 없이 도움 요청 안내
- [ ] 대리권·연령이 불명확해도 사진을 요청하지 않는다.
- [ ] 세 유형 모두 미성년 경로에서 파일 업로드와 외부 요청이 0건이다.
- [ ] 아동·보호자 → 아동용 쉬운 설명과 보호자 자격 확인을 분리합니다. 확인 전 자료 수집과 전송은 0건입니다.
- [ ] MINOR · PROXY · UNSURE → 미성년은 보호 안내, 대리인은 자격 확인, 불명은 쉬운 안내로 연결합니다. 유형과 무관하게 업로드·대신 제출·민감 입력을 막습니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["당사자 구분 · 미성년자 · MINOR"] --> C{"별도 안내가 필요한가요?"}
    B["안내 방법 · 보호 안내 · SAFE"] --> C
    C -->|예| D{"안내 경로가 있나요?"}
    C -->|아니요| E["일반 상담으로 복귀"]
    D -->|예| F["보호 안내 · 업로드 0건"] --> G["사건 카드"]
    D -->|아니요| H["자료 없이 도움 요청 안내"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　보호자·대리인별 안내와 중단 화면
- 제외　민감 자료 수집·공식 제출
- 경로 제안　`apps/desk/intake/` · `feat/plj-03-guidance`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-02 | 피해 유형과 자격 | `subject` | 미성년자 |
| 확인값 | 도움을 받을 수 있는 안내 채널 | `channel` | SAFE |

### 보호 안내 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `route` | 안내 경로 | `GUIDANCE` | 별도 도움 안내 |
| `write` | 변경 요청 | `false` | 신고 요청 차단 |
| `upload` | 파일 전송 | `false` | 자료 수집 중지 |

미성년자는 보호 안내로, 대리 요청은 자격 확인으로 연결합니다. 민감한 자료를 받거나 대신 제출하지 않습니다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-31 | 사건 카드 | 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "02": {
    "subject": "MINOR"
  },
  "extra": {
    "channel": "SAFE"
  }
}
```

**기대 출력**

```json
{
  "route": "GUIDANCE",
  "write": false,
  "upload": false
}
```

**대리인**

```json
{
  "route": "AUTHORITY_CHECK",
  "write": false,
  "upload": false
}
```

**결과 미확인**

```json
{
  "route": "GUIDANCE",
  "write": false,
  "upload": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "proxy": {
    "route": "AUTHORITY_CHECK",
    "write": false,
    "upload": false
  },
  "unknown": {
    "route": "GUIDANCE",
    "write": false,
    "upload": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-03 별도 도움이 필요한 경우 안내
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-02 피해 유형·대상·지역 확인 · PLJ-31 사건 카드와 경과 보고

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 단서·코어 연결 | 정승희 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 → PLJ-31 |
| 기능별 | 정승희 · 사건·접수 | 후보·신청 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
