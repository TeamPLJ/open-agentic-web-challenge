## 할 일

- 데스크의 기본 라우터로 브라우저 안에서 에이전트를 실행한다.
- 다음 작업　PLJ-12 다른 출처의 에이전트 열기

## 끝 조건 (이게 되면 Done)

- [ ] desk · 사이트 3곳 / 기본 라우터 · 정의 확인 → 실행 준비 · desk · default
- [ ] 순환하는 실행 정의 → 오류 표시 후 중단
- [ ] 기본 모델을 시작할 수 없음 → 미실행으로 표시
- [ ] 기본 모델을 시작할 수 없으면 미실행으로 표시한다.
- [ ] 순환·잘못된 정의를 멈추고 상대가 라우터를 바꾸지 못한다.
- [ ] 실행기 점검 → 스트리밍, 도구와 위임, 오류 전달, 대화 길이 제한을 시험합니다. 같은 사이트 등록 동작은 이름·목적·인자 스키마·효과·핸들러를 확인합니다.
- [ ] 브라우저의 실행 범위 → 기본 모델로 위임과 도구를 실행합니다. 가상 예산 안의 정상 반복은 허용하고 조합 순환과 다섯 한도 초과를 각각 구분합니다. 라우터 교체·임의 코드·잘못된 정의·한도 초과는 화면에 이유를 표시하고 멈춥니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["공개 실행 정의 · desk · 사이트 3곳"] --> C{"정의와 한도가 유효한가요?"}
    B["브라우저 설정 · 기본 라우터 · 정의 확인"] --> C
    C -->|예| D{"기본 경로가 준비됐나요?"}
    C -->|아니요| E["오류 표시 후 중단"]
    D -->|예| F["실행 준비 · desk · default"] --> G["출처 연결"]
    D -->|아니요| H["미실행으로 표시"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　기본 실행기와 중단 화면
- 제외　운영 키 배포
- 경로 제안　`packages/agent/runtime/` · `feat/plj-37-bootstrap`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-10 | 사이트와 도구 | `network · sites · version` | desk · META meta_mock · YOUTUBE youtube_mock · REDDIT reddit_mock · 1 |
| 실행 설정 | 네트워크 정의 검사를 통과했는지 | `verifiedDefinition` | true |
| PLJ-10 | 허용 도구 목록 | `tools` | 8개 · 도구별 허용 여부 재확인 |

### 실행 준비 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `network` | 연결 이름 | `desk` | 공개 정의에서 읽음 |
| `router` | 호출 경로 | `default` | 기본 경로로 시작 |
| `ready` | 실행 준비 | `true` | 정의 검사 결과 |
| `context` | 실행 환경 | `private` | 브라우저 탭 내부 |

공개된 기본 경로로 시작하고 사용자 키 선택은 제공 여부를 명시한다. 상대의 지시를 신뢰 설정으로 사용하지 않는다. 모의 응답과 실제 모델 실행은 별도로 기록한다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-12 | 출처 세션 | 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| PLJ-41 | 공식 점검 | 공식 기술 사양 6절의 일곱 가지를 같은 배포본으로 따로 확인한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "10": {
    "network": "desk",
    "sites": {
      "META": "meta_mock",
      "YOUTUBE": "youtube_mock",
      "REDDIT": "reddit_mock"
    },
    "version": 1,
    "tools": [
      "lookup_profile",
      "get_post_public",
      "submit_hash",
      "enroll_protection",
      "report_status",
      "match_past",
      "submit_report",
      "cancel_protection"
    ]
  },
  "extra": {
    "verifiedDefinition": true
  }
}
```

**기대 출력**

```json
{
  "network": "desk",
  "router": "default",
  "ready": true,
  "context": "private"
}
```

**잘못된 연결 또는 요청**

```json
{
  "code": "INVALID",
  "ready": false
}
```

**조합 순환**

```json
{
  "code": "CYCLE",
  "ready": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "invalid": {
    "code": "INVALID",
    "ready": false
  },
  "loop": {
    "code": "CYCLE",
    "ready": false
  },
  "budget": {
    "code": "OVER_BUDGET",
    "ready": false
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-37 브라우저 실행과 기본 라우터
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-10 사이트와 기능 목록 선언 · PLJ-11 데스크의 조사 계획 만들기 · PLJ-12 다른 출처의 에이전트 열기 · PLJ-39 개인정보와 권한 경계 검사

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 이성빈 · 데스크·에이전트 통합 | 가상 플랫폼·접수함 | 가상 플랫폼·접수함 → PLJ-41 |
| 기능별 | 조사·실행 | 후보·신청 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
