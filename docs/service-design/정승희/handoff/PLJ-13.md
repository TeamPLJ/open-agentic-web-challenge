# PLJ-13　도구 호출과 정보 제한

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/tools/ · feat/plj-13-dispatch

## 구현 범위와 판정

11.action에 따라 허용한 도구 본문 하나만 반환한다. 쓰기는 26의 approved와 once가 모두 true이며 현재 위임·사건·사이트·origin·network·계정·session·action·초안·버전이 전부 맞아야 한다. submit_report는 22의 확정과 24 원본을 대조하고 다른 쓰기는 해당 25 또는 38 초안을 쓴다. 읽기는 04·11·12와 extra.body만 필요하다. callConsent=false면 USER_DENIED, 다른 불일치나 한도 부족은 INVALID로 attempted=false다. 실제 시도 직전 승인 소진과 차감을 한 번에 기록한다. extra.phase=LEDGER이면 본문 대신 site·requestId·attempted=true·remaining을 돌려준다. 미시도는 차감하지 않고 유실은 28로 넘긴다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

기본 phase는 BODY다. 이미 소진된 승인(extra.used=true), 유효하지 않은 동일 요청의 중복 전송, 한도 0은 시도하지 않는다.

### 지문·보호·해지의 정확한 경계

신고에만 PLJ-22와 PLJ-24 및 승인 version이 필요하다. 다른 쓰기에서는 둘을 빼고 PLJ-25 또는 PLJ-38 하나를 준다. 이 객체는 kind, ref, requestId 세 문자열로 끝나며 body 래퍼, category, version은 없다. 신고 외 쓰기의 승인에는 version을 넣지 않는다. HASH는 HASH_DEMO, PROTECT는 FUTURE_DEMO, CANCEL은 04.registration과 같은 ref가 필수다. 25가 지문·보호의 목적과 별칭을, 38이 소유권과 활성 상태를 먼저 확인한다. 승인과 전송은 이 입력의 정확한 키, 값, 사이트와 변경 여부를 다시 대조한다. extra.changed 또는 extra.used가 true면 INVALID다. 기본값은 모두 false다. 보호는 이 시험에서 합성물만 취급한다. 쓰기 권한은 04.purposes의 해당 목적이 필요하다.

META는 FACEBOOK과 INSTAGRAM, YOUTUBE와 REDDIT은 site와 같은 service만 허용한다. F1·F2는 FACEBOOK, I1·I2는 INSTAGRAM, Y1은 YOUTUBE, R1·R2는 REDDIT이다. 변경·만료 감지와 이전 승인의 소진은 호출자 원장에서 동작하며, 이 함수는 그 판정 결과를 받는다. 조회는 26 없이 extra.body를 사용한다. match_past는 기본값으로 비활성화하며 기능·기준·동의 모두 확인된 별도 계획에만 허용한다. LEDGER는 별도 시도가 아니며 본문 번호가 없는 읽기는 extra.requestId로 탭 내부 추적 번호를 받는다. extra.duplicate=true는 이미 시도한 쓰기를 의미한다.

시연용 서로 다른 본인 사진 두 장 이상을 가정한다. SCRFD-10GF, LVFace-B, AdaFace R100을 분리한다. extra.storageDisabled=false이면 시작하지 않는다. PDQ 거리 31은 미확정이다. result는 lvFace, adaFace 두 키다. 둘 다 PASS면 일치, 둘 다 FAIL이면 제외, 서로 다르면 HOLD다. ERROR·누락·다른 값은 INVALID다.

## 신고 승인 범위와 탭 원장

submit_report에만 extra.draftScope와 extra.currentScope가 모두 필수다. 두 객체는 candidate·reason·answerRevision 세 키만 가진다. 후보와 사유는 공백 없는 식별 문자열이고 이력은 1 이상의 정수다. true는 숫자가 아니다. 24가 만든 requestId로 탭이 보관한 초안 시점 값과 현재 선택을 각각 읽는다. 사용자나 모델이 만든 값으로 대체하지 않는다. 두 객체가 정확히 같고 22.candidate와 24.category가 각각 일치해야 한다. 22에 reasons 또는 selected가 있으면 둘 다 있어야 하며 selected는 reasons에 속하고 category와 같아야 한다. 불일치나 누락은 changed가 없어도 INVALID다. 26은 approved=false, 13은 attempted=false로 끝낸다.

26에서 원본 초안과 범위를 승인에 묶어 탭에 고정한다. 13은 동일한 원본과 승인, 현재 선택, 위임, 버전, 세션, 한도를 다시 읽는다. 이미 사용한 번호나 결과 불명 대상의 재전송을 거절한다. 한 탭에서 검사·승인 소진·차감을 한 번에 수행한 뒤 한 번만 시도한다. 내부 범위와 답은 외부 본문 네 칸에 추가하지 않는다.

## 복원 조회의 허용 범위

report_status는 원래 사이트 하나와 STATUS 목적 하나로 새로 위임한다. requestIds는 공백 없는 문자열을 담은 비어 있지 않은 배열이어야 한다. 목록 누락·빈 목록·번호 불일치·출처 혼합·목적 혼합이면 INVALID다. 04는 agree=true인 STATUS 단독 발급에 이 조건을 적용한다. 30은 28의 원래 번호를 검사한다. 13은 30의 결과를 그대로 받은 extra.body.requestId를 전송 직전에 다시 대조하고 실패 시 attempted=false를 반환한다. 복원 파일에서 권한이나 한도를 복구하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","attempted":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-11 | 데스크의 조사 계획 만들기 | caseId, site, action, remaining |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| PLJ-22 | 플랫폼에서 후보별 확인과 제외 | site, service, postId, caseId, candidate, confirmed, version |
| PLJ-24 | 신고 초안 작성과 누락 검사 | postId, formId, category, requestId |
| PLJ-26 | 목적지와 본문을 건별 승인 | caseId, grant, site, origin, account, session, network, action, body, once, approved, version |
| extra | 별도 시험 입력과 사용자 답 | callConsent, draftScope, currentScope |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-04": {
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
    "PLJ-11": {
      "caseId": "C1",
      "site": "META",
      "action": "submit_report",
      "remaining": 4
    },
    "PLJ-12": {
      "caseId": "C1",
      "grant": "G1",
      "site": "META",
      "origin": "https://meta.example",
      "network": "meta_mock",
      "session": "S1",
      "account": "TEST",
      "remaining": 4
    },
    "PLJ-22": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "caseId": "C1",
      "candidate": "K1",
      "confirmed": true,
      "version": "V1"
    },
    "PLJ-24": {
      "postId": "17",
      "formId": "F2",
      "category": "IMPERSONATION",
      "requestId": "Q1"
    },
    "PLJ-26": {
      "caseId": "C1",
      "grant": "G1",
      "site": "META",
      "origin": "https://meta.example",
      "account": "TEST",
      "session": "S1",
      "network": "meta_mock",
      "action": "submit_report",
      "body": {
        "postId": "17",
        "formId": "F2",
        "category": "IMPERSONATION",
        "requestId": "Q1"
      },
      "once": true,
      "approved": true,
      "version": "V1"
    },
    "extra": {
      "callConsent": true,
      "draftScope": {
        "candidate": "K1",
        "reason": "IMPERSONATION",
        "answerRevision": 1
      },
      "currentScope": {
        "candidate": "K1",
        "reason": "IMPERSONATION",
        "answerRevision": 1
      }
    }
  },
  "expected": {
    "postId": "17",
    "formId": "F2",
    "category": "IMPERSONATION",
    "requestId": "Q1"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-04": {
      "caseId": "string",
      "grant": "string",
      "sites": [
        "string"
      ],
      "purposes": [
        "string"
      ],
      "active": "boolean"
    },
    "PLJ-11": {
      "caseId": "string",
      "site": "string",
      "action": "string",
      "remaining": "integer"
    },
    "PLJ-12": {
      "caseId": "string",
      "grant": "string",
      "site": "string",
      "origin": "string",
      "network": "string",
      "session": "string",
      "account": "string",
      "remaining": "integer"
    },
    "PLJ-22": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "caseId": "string",
      "candidate": "string",
      "confirmed": "boolean",
      "version": "string"
    },
    "PLJ-24": {
      "postId": "string",
      "formId": "string",
      "category": "string",
      "requestId": "string"
    },
    "PLJ-26": {
      "caseId": "string",
      "grant": "string",
      "site": "string",
      "origin": "string",
      "account": "string",
      "session": "string",
      "network": "string",
      "action": "string",
      "body": {
        "postId": "string",
        "formId": "string",
        "category": "string",
        "requestId": "string"
      },
      "once": "boolean",
      "approved": "boolean",
      "version": "string"
    },
    "extra": {
      "callConsent": "boolean",
      "draftScope": {
        "candidate": "string",
        "reason": "string",
        "answerRevision": "integer"
      },
      "currentScope": {
        "candidate": "string",
        "reason": "string",
        "answerRevision": "integer"
      }
    }
  },
  "output": {
    "postId": "string",
    "formId": "string",
    "category": "string",
    "requestId": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-12 다른 출처의 에이전트 열기 | 통합 접수 | C4 · F1 · 출처와 세션 검증 (caseId, grant, site, origin, account, session, network, remaining) · C4 · Y1 · 출처와 세션 검증 (caseId, grant, site, origin, account, session, network, remaining) · C4 · R2 · 출처와 세션 검증 (caseId, grant, site, origin, account, session, network, remaining) · C4 · F1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, grant, site, origin, account, session, network, remaining) · C4 · Y1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, grant, site, origin, account, session, network, remaining) · C4 · R2 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, grant, site, origin, account, session, network, remaining) |
| 받음 | PLJ-26 목적지와 본문을 건별 승인 | 통합 접수 | C4 · F1 · 해당 본문 한 번 승인 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) · C4 · Y1 · 해당 본문 한 번 승인 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) · C4 · R2 · 해당 본문 한 번 승인 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) |
| 받음 | PLJ-12 다른 출처의 에이전트 열기 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) · INSTAGRAM · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) · YOUTUBE · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) · REDDIT · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) |
| 받음 | PLJ-06 링크에서 글 번호 읽기 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 받음 | PLJ-07 화면 캡처에서 글자만 인계 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 받음 | PLJ-08 사본 지문 만들기와 폐기 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 받음 | PLJ-09 과거 찾기와 향후 보호 선택 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 받음 | PLJ-18 출처별 후보 통합과 중복 제거 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 받음 | PLJ-25 지문·보호 등록 초안 만들기 | 조건부 경로 | 지문 제출 또는 보호 등록 (kind, ref, requestId) |
| 받음 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 받음 | PLJ-38 사이트 보호 등록 해지 | 조건부 경로 | 보호 해지 (kind, ref, requestId) |
| 받음 | PLJ-44 기기에서 기준 자료 준비와 해제 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 전달 | PLJ-15 가상 Meta 조회 구현 | 기본 입력 | 기본 시험 입력 (alias) |
| 전달 | PLJ-16 가상 YouTube 조회 구현 | 기본 입력 | 기본 시험 입력 (alias) |
| 전달 | PLJ-17 가상 Reddit 조회 구현 | 기본 입력 | 기본 시험 입력 (alias) |
| 전달 | PLJ-27 모의 접수와 중복 요청 방지 | 기본 입력 | 기본 시험 입력 (postId, formId, category, requestId) |
| 전달 | PLJ-28 응답 유실과 중복 방지 | 기본 입력 | 기본 시험 입력 (site, requestId, attempted, remaining) |
| 전달 | PLJ-36 가상 사이트 상태 응답 | 기본 입력 | 기본 시험 입력 (requestId) |
| 전달 | PLJ-39 개인정보와 권한 경계 검사 | 기본 입력 | 기본 시험 입력 (alias) |
| 전달 | PLJ-45 공개 글·프로필의 단서 확인 | 기본 입력 | 기본 시험 입력 (service, postId) |
| 전달 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 기본 입력 | 기본 시험 입력 (query, filter) |
| 전달 | PLJ-45 공개 글·프로필의 단서 확인 | 통합 접수 | C4 · F1 · 공개 글 조회 (service, postId) · C4 · Y1 · 공개 글 조회 (service, postId) · C4 · R2 · 공개 글 조회 (service, postId) |
| 전달 | PLJ-27 모의 접수와 중복 요청 방지 | 통합 접수 | C4 · F1 · 승인한 쓰기 (postId, formId, category, requestId) · C4 · Y1 · 승인한 쓰기 (postId, formId, category, requestId) · C4 · R2 · 승인한 쓰기 (postId, formId, category, requestId) |
| 전달 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (query, filter) · INSTAGRAM · 동의·기능·한도 충족 (query, filter) · YOUTUBE · 동의·기능·한도 충족 (query, filter) · REDDIT · 동의·기능·한도 충족 (query, filter) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | report_status · 조회 동의를 확인한 뒤 요청 번호 Q1 하나로 접수 여부를 묻습니다. |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 다음 계획 · 실제 시도 후 줄어든 잔여량만 계획에서 사용합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Q1과 승인 내용 일치 · 잔여 4회 | 본문 네 항목 전송 1회 · 잔여 3회 |
| 글 18로 변경하거나 이름 필드 추가 | INVALID · 전송 0회 |
| 사용자가 이번 호출을 거절 | USER_DENIED · 전송 0회 |
| 같은 승인을 다시 제시 | 두 번째 호출 차단 |
| 남은 횟수가 0회 | 전송 없이 확인된 결과만 보고 |
| 전송 직후 응답이 끊김 | Q1 보존 · 재전송 없이 조회로 전환 |
| 사이트별 범위 | Meta·Reddit에서만 지문을, Meta·YouTube에서만 보호를 허용합니다. 과거 대조는 세 곳 모두 기능과 별도 동의를 확인합니다. 읽기도 매 시도마다 1회 차감합니다. |
| 동시에 같은 승인을 두 번 사용 | 승인 소진·시도 기록·한도 차감을 함께 처리합니다. 사이트에는 도구 본문만 보냅니다. 다른 대상·권한·계정·세션·버전 또는 소진된 한도면 전송 0회입니다. |
| 정승희 · 두 모델 교차검증 | match_past의 허용 본문은 query와 filter뿐입니다. 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |
| C4 · 세 게시물 신고 | 공통 답 전체를 보내지 않습니다. 승인한 서비스의 본문 네 칸만 한 번 보냅니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-13","cases":[
{"name":"정상 기준","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"}},
{"name":"동의 거부","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":false,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"USER_DENIED","attempted":false}},
{"name":"승인 철회","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":false,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"초안 변경","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"18","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"한 번 차감","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"phase":"LEDGER","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"site":"META","requestId":"Q1","attempted":true,"remaining":3}},
{"name":"hash 원본 초안","input":{"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-25":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},"PLJ-26":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","account":"TEST","session":"SH","network":"meta_mock","action":"submit_hash","body":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},"once":true,"approved":true},"extra":{"callConsent":true}},"expected":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"}},
{"name":"hash 참조 변경","input":{"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-25":{"kind":"HASH","ref":"OTHER","requestId":"QH1"},"PLJ-26":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","account":"TEST","session":"SH","network":"meta_mock","action":"submit_hash","body":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},"once":true,"approved":true},"extra":{"callConsent":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"protect 원본 초안","input":{"PLJ-04":{"caseId":"C3","grant":"GP","sites":["YOUTUBE"],"purposes":["PROTECT","STATUS"],"active":true},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"enroll_protection","remaining":6},"PLJ-12":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SP","account":"TEST","remaining":6},"PLJ-25":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},"PLJ-26":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SP","network":"youtube_mock","action":"enroll_protection","body":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},"once":true,"approved":true},"extra":{"callConsent":true}},"expected":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"}},
{"name":"protect 참조 변경","input":{"PLJ-04":{"caseId":"C3","grant":"GP","sites":["YOUTUBE"],"purposes":["PROTECT","STATUS"],"active":true},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"enroll_protection","remaining":6},"PLJ-12":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SP","account":"TEST","remaining":6},"PLJ-25":{"kind":"PROTECT","ref":"OTHER","requestId":"QP1"},"PLJ-26":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SP","network":"youtube_mock","action":"enroll_protection","body":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},"once":true,"approved":true},"extra":{"callConsent":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"cancel 원본 초안","input":{"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":5},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-38":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"PLJ-26":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SC","network":"youtube_mock","action":"cancel_protection","body":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"once":true,"approved":true},"extra":{"callConsent":true}},"expected":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"}},
{"name":"cancel 참조 변경","input":{"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":5},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-38":{"kind":"CANCEL","ref":"OTHER","requestId":"QC1"},"PLJ-26":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SC","network":"youtube_mock","action":"cancel_protection","body":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"once":true,"approved":true},"extra":{"callConsent":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"조회 lookup_profile","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":6},"extra":{"body":{"alias":"demo"},"callConsent":true}},"expected":{"alias":"demo"}},
{"name":"조회 report_status","input":{"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q1"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"extra":{"body":{"requestId":"Q1"},"callConsent":true}},"expected":{"requestId":"Q1"}},
{"name":"후보 교체","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K9","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"선택 사유 충돌","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"selected":"SYNTHETIC"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"답 수정","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":2}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"원장 누락","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"잘못된 이력 타입","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"callConsent":true,"draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":true}}},"expected":{"code":"INVALID","attempted":false}},
{"name":"조회 범위 · 누락","input":{"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"extra":{"body":{"requestId":"Q1"},"callConsent":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"조회 범위 · 빈 목록","input":{"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":[],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"extra":{"body":{"requestId":"Q1"},"callConsent":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"조회 범위 · 빈 번호","input":{"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":[" "],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"extra":{"body":{"requestId":"Q1"},"callConsent":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"조회 범위 · 다른 번호","input":{"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q9"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"extra":{"body":{"requestId":"Q1"},"callConsent":true}},"expected":{"code":"INVALID","attempted":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-13.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-13.md
import copy, json, pathlib, sys
from solution import solve
text=pathlib.Path(sys.argv[1]).read_text(encoding="utf8")
data=json.loads(text.split("<!-- CASES -->",1)[1].split("```json",1)[1].split("```",1)[0])
def canon(v):
    return json.dumps(v,sort_keys=True,ensure_ascii=False,allow_nan=False)
failed=[]
for c in data["cases"]:
    x=copy.deepcopy(c["input"])
    try:
        got=solve(x)
        if canon(x)!=canon(c["input"]) or canon(got)!=canon(c["expected"]):
            failed.append(c["name"])
    except Exception as exc:
        failed.append(c["name"]+" "+type(exc).__name__)
print(data["ticket"],len(data["cases"])-len(failed),"/",len(data["cases"]),failed)
sys.exit(int(bool(failed)))
```

## 다른 경로에서 쓰이는 출력 예시

아래는 후속 티켓과 대조하는 가상 값이다. 각 키는 사례 이름이다. 입력에 추가하는 필드가 아니며 실제 식별자를 고정하지 않는다.

```json
{
"lookup_profile":{"alias":"demo"},
"get_post_public":{"service":"FACEBOOK","postId":"17"},
"submit_hash":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},
"enroll_protection":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},
"report_status":{"requestId":"Q1"},
"match_past":{"query":"PAST_DEMO","filter":"VIDEO"},
"submit_report":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},
"cancel_protection":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},
"attempt":{"site":"META","requestId":"Q1","attempted":true,"remaining":3},
"denied":{"code":"USER_DENIED","attempted":false},
"invalid":{"code":"INVALID","attempted":false},
"redditHash":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH2"},
"direct":{"postId":"62","formId":"R2","category":"NCII","requestId":"QN1"},
"second":{"postId":"18","formId":"F2","category":"IMPERSONATION","requestId":"Q2"},
"fake":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"QD1"},
"post62":{"service":"REDDIT","postId":"62"},
"post51":{"service":"YOUTUBE","postId":"51"},
"post18":{"service":"FACEBOOK","postId":"18"},
"notSent":{"code":"OVER_BUDGET","attempted":false},
"metaProtect":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP2"},
"readMeta":{"requestId":"QH1"},
"readReddit":{"requestId":"QH2"},
"readEnroll":{"requestId":"QP1"},
"readCancel":{"requestId":"QC1"},
"readFirst":{"requestId":"Q1"},
"sendHashmeta":{"site":"META","requestId":"QH1","attempted":true,"remaining":5},
"sendHashreddit":{"site":"REDDIT","requestId":"QH2","attempted":true,"remaining":4},
"sendDirect":{"site":"REDDIT","requestId":"QN1","attempted":true,"remaining":4},
"sendFake":{"site":"YOUTUBE","requestId":"QD1","attempted":true,"remaining":3},
"sendFirst":{"site":"META","requestId":"Q1","attempted":true,"remaining":3},
"sendSecond":{"site":"META","requestId":"Q2","attempted":true,"remaining":1},
"sendProtect":{"site":"YOUTUBE","requestId":"QP1","attempted":true,"remaining":5},
"sendCancel":{"site":"YOUTUBE","requestId":"QC1","attempted":true,"remaining":4},
"queryFakeHash":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QX1"},
"I2":{"postId":"17","formId":"I2","category":"IMPERSONATION","requestId":"QDI2"},
"postIG":{"service":"INSTAGRAM","postId":"17"},
"revokeOnce":{"site":"YOUTUBE","requestId":"QC1","attempted":true,"remaining":0},
"sendIG":{"site":"META","requestId":"QDI2","attempted":true,"remaining":3},
"multiF1Read":{"service":"FACEBOOK","postId":"17"},
"multiF1":{"postId":"17","formId":"F1","category":"SYNTHETIC","requestId":"Q41"},
"multiY1Read":{"service":"YOUTUBE","postId":"51"},
"multiY1Ready":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q42"},
"multiR2Read":{"service":"REDDIT","postId":"62"},
"multiR2":{"postId":"62","formId":"R2","category":"SYNTHETIC","requestId":"Q43"},
"pastFacebook":{"query":"PAST_DEMO","filter":"FACEBOOK_POST"},
"pastInstagram":{"query":"PAST_DEMO","filter":"INSTAGRAM_POST"},
"pastYoutube":{"query":"PAST_DEMO","filter":"VIDEO"},
"pastReddit":{"query":"PAST_DEMO","filter":"REDDIT_POST"}
}
```
