## 할 일

- 에이전트와 사이트가 스스로 제공하는 기능을 공개 형식으로 선언한다.
- 다음 작업　PLJ-37 브라우저 실행과 기본 라우터

## 끝 조건 (이게 되면 Done)

- [ ] 가상 자료 demo / 에이전트 4개 · 사이트 3곳 → 데스크 정의 · desk · 버전 1
- [ ] 네트워크 이름이 중복됨 → 잘못된 정의 제외
- [ ] 정의에 없는 도구가 섞임 → 미등록 도구 사용 중지
- [ ] 빠진 정의·중복 이름·선언하지 않은 도구는 로드하지 않는다.
- [ ] 두 에이전트 이상과 사이트별 지원 도구를 같은 기준에서 읽는다.
- [ ] 공개 파일 → agent-manifest.json과 전개한 JSON을 검사합니다. 심볼 연결은 links.json을 읽고 사용자 변경은 해당 출처에만 둡니다.
- [ ] 공개 네트워크 문서 열기 → 진입 이름·에이전트·허용 호출·입력 스키마를 해석한 뒤 모델을 엽니다. 미해결 참조·중복·선언 밖 호출·임의 코드는 모델 호출 전에 중단합니다.
- [ ] 이성빈 · 세 방향 비교 → 사이트별로 match_past 지원 여부와 비교 준비 상태를 확인합니다. 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정


<details>
<summary>작업 범위와 전달값</summary>

```mermaid
flowchart LR
    A["허용 자료 · 가상 자료 demo"] --> C{"이름과 형식이 맞나요?"}
    B["공개 정의 · 에이전트 4개 · 사이트 3곳"] --> C
    C -->|예| D{"도구 목록이 일치하나요?"}
    C -->|아니요| E["잘못된 정의 제외"]
    D -->|예| F["데스크 정의 · desk · 버전 1"] --> G["브라우저 실행"]
    D -->|아니요| H["미등록 도구 사용 중지"]
    classDef plain fill:#fff,stroke:#444,color:#111
    class A,B,C,D,E,F,G,H plain
    linkStyle default stroke:#555,color:#111
```

- 산출물　공개 네트워크·기능 목록 명세
- 제외　실제 배포
- 경로 제안　`config/networks/` · `feat/plj-10-capabilities`

### 받는 값

| 출처 | 항목 | 필드 | 예시 |
| --- | --- | --- | --- |
| PLJ-43 | 자료 사용 범위 | `fixture · mockAllowed · realAllowed` | demo · true · false |
| 실행 설정 | 정의에 포함하는 에이전트 이름 목록 | `agents` | intake / planner / normalizer / drafter |
| 실행 설정 | 정의를 공개하는지 | `public` | true |
| 실행 설정 | 배포할 정의 파일의 형식 | `format` | HOCON + JSON |

### 데스크 정의 · 전달값

| 필드 | 뜻 | 예시 | 만드는 방법 |
| --- | --- | --- | --- |
| `network` | 연결 이름 | `desk` | 데스크 정의에서 읽음 |
| `sites` | 대상 사이트 | `META meta_mock · YOUTUBE youtube_mock · REDDIT reddit_mock` | 사이트별 이름 대조 |
| `version` | 버전 | `1` | 정의 버전 유지 |
| `tools` | 지원 도구 | `lookup_profile / get_post_public / submit_hash / enroll_protection / report_status / match_past / submit_report / cancel_protection` | 허용 목록에서 선택 |

네트워크 이름은 정확히 일치해야 한다. HOCON 원본·매니페스트·완전히 펼친 JSON을 같은 원본에서 관리한다. 공개 문서에는 비밀과 개인 자료를 두지 않는다. 9개 양식과 3개 네트워크는 별도 목록이다.

### 전달 경로와 도구

| 연결 작업 | 기능 | 처리 방법 |
| --- | --- | --- |
| PLJ-37 | 브라우저 실행 | 데스크의 기본 라우터로 브라우저 안에서 에이전트를 실행한다. |
| PLJ-11 | 실행 계획 | 단서와 남은 한도로 허용된 기능만 고른다. |
| PLJ-12 | 출처 세션 | 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |

</details>

<details>
<summary>독립 시험 · 가상 입력과 기대 출력</summary>

가상 자료로 정상·실패 결과를 대조하고 변경 파일과 함께 PR에 남깁니다.

**입력**

```json
{
  "43": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  },
  "extra": {
    "agents": [
      "intake",
      "planner",
      "normalizer",
      "drafter"
    ],
    "public": true,
    "format": "HOCON + JSON"
  }
}
```

**기대 출력**

```json
{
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
}
```

**잘못된 요청**

```json
{
  "code": "INVALID",
  "ready": false
}
```

</details>

<details>
<summary>조건별 출력 예시</summary>

```json
{
  "bad": {
    "code": "INVALID",
    "ready": false
  },
  "pastFacebook": {
    "site": "META",
    "service": "FACEBOOK",
    "tool": "match_past",
    "supported": true,
    "ready": true
  },
  "pastInstagram": {
    "site": "META",
    "service": "INSTAGRAM",
    "tool": "match_past",
    "supported": true,
    "ready": true
  },
  "pastYoutube": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "tool": "match_past",
    "supported": true,
    "ready": true
  },
  "pastReddit": {
    "site": "REDDIT",
    "service": "REDDIT",
    "tool": "match_past",
    "supported": true,
    "ready": true
  }
}
```

</details>

<details>
<summary>GitHub 등록 정보</summary>

- 제목　[W번호] PLJ-10 사이트와 기능 목록 선언
- 라벨　작업
- 보드　Todo → In Progress → Done
- 팀 합의 후 주차와 담당자 한 명, 마감을 지정합니다.

</details>

## 연결 작업

PLJ-12 다른 출처의 에이전트 열기 · PLJ-37 브라우저 실행과 기본 라우터 · PLJ-41 공모전 상호운용 7개 검사

- PR에 실제 코드 이슈와 변경 이유, 재현 조건, 정상·실패 결과, 첫 검토자를 남깁니다. PLJ 번호는 설계 식별자입니다.

## 구현과 검토 제안

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 넘기는 작업 |
| --- | --- | --- | --- |
| 역할별 | 가상 플랫폼·접수함 | 이성빈 · 데스크·에이전트 통합 | 이성빈 · 데스크·에이전트 통합 → PLJ-11, PLJ-12, PLJ-37 |
| 기능별 | 조사·실행 | 이성빈 · 사건·접수 | 같은 역할에서 확인 |

가상 입출력으로 독립 개발합니다. 다음 작업에서 정상·거절 결과를 읽고 허용 범위 밖 호출이 0회인지 확인한 뒤 합칩니다.
