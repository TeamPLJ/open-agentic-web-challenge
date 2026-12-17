# PLJ-26　목적지와 본문을 건별 승인

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/consent/ · feat/plj-26-approve

## 구현 범위와 판정

04·11·12의 caseId, 출처·grant·권한, network·origin·계정·세션과 남은 한도를 확인한다. submit_report는 22의 confirmed, service와 postId, extra.version 및 24 본문을 대조한다. 다른 쓰기는 22·24 대신 해당 25 또는 38을 쓴다. extra.consent=ONCE인 경우만 승인한다. 거절은 USER_DENIED, 잘못된 대상 또는 만료·본문 변경은 INVALID다. 둘 다 approved=false다. 성공 시 12에서 remaining을 제외하고 action·body·once=true·approved=true·version을 붙인다. 승인 소진은 13의 책임이다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

## 양식과 답변 규칙

이 설계는 가상 제출용이다. 하나의 사건에 여러 신고 대상을 둔다. 선택한 대상마다 23이 양식을 정하고 같은 사건·사람·목적의 공통 답을 한 번만 묻는다. 24는 원본 PLJ-23.fields의 집합으로 일반형과 통합형을 식별한다. C4 같은 사건 번호, 특정 게시물 번호, 플랫폼 이름만으로 분기를 고정하지 않는다. 아래는 정확한 필수 필드다. 순서만 다른 경우 허용하고 중복·임의 축소를 거부한다. 23은 아래 순서를 사용한다.

|양식|서비스|유형|일반형|통합형 공통 답 / 대상별 답|
|---|---|---|---|---|
|F2|FACEBOOK|IMPERSONATION|displayName profile capacity|일반형 유지|
|I2|INSTAGRAM|IMPERSONATION|profile userName capacity|일반형 유지|
|F1|FACEBOOK|NCII 또는 SYNTHETIC|consent kind ageAtCreation|capacity kind consent / ageAtCreation|
|I1|INSTAGRAM|NCII 또는 SYNTHETIC|subject relationship position|일반형 유지|
|Y1|YOUTUBE|NCII|medium position timeRange|capacity description / position medium timeRange|
|Y1|YOUTUBE|SYNTHETIC|medium change position timeRange|capacity description / position medium change timeRange|
|R1|REDDIT|NCII 또는 SYNTHETIC|region violation position|일반형 유지|
|R2|REDDIT|NCII 또는 SYNTHETIC|consent kind position|capacity kind consent description / position rightsCountry published|

G1·G2는 구글 검색 결과 제외 안내로 write=false다. 원문 신고용 번호를 만들지 않는다. 미국 본인의 비동의 성적 이미지 또는 성적 합성물에 F1과 R2, 그 외 Reddit에는 적용 가능할 때 R1을 검토한다. 자격이나 적용 범위가 불명확하면 GUIDANCE다. 가상 Y1은 영상의 특정 구간을 신고하는 경우다. 원문 위치 position과 구간 timeRange를 구별한다. 권리 주장 국가와 거주지는 별개다.

사이트가 다르면 거절한다. 대표 시험 계정은 TEST다. extra.used=true, extra.changed=true면 이전 승인은 INVALID다. 다른 쓰기는 별도 준비 단계에서 유효성을 확인한다.

### 지문·보호·해지의 정확한 경계

신고에만 PLJ-22와 PLJ-24 및 승인 version이 필요하다. 다른 쓰기에서는 둘을 빼고 PLJ-25 또는 PLJ-38 하나를 준다. 이 객체는 kind, ref, requestId 세 문자열로 끝나며 body 래퍼, category, version은 없다. 신고 외 쓰기의 승인에는 version을 넣지 않는다. HASH는 HASH_DEMO, PROTECT는 FUTURE_DEMO, CANCEL은 04.registration과 같은 ref가 필수다. 25가 지문·보호의 목적과 별칭을, 38이 소유권과 활성 상태를 먼저 확인한다. 승인과 전송은 이 입력의 정확한 키, 값, 사이트와 변경 여부를 다시 대조한다. extra.changed 또는 extra.used가 true면 INVALID다. 기본값은 모두 false다. 보호는 이 시험에서 합성물만 취급한다. 쓰기 권한은 04.purposes의 해당 목적이 필요하다.

META는 FACEBOOK과 INSTAGRAM, YOUTUBE와 REDDIT은 site와 같은 service만 허용한다. F1·F2는 FACEBOOK, I1·I2는 INSTAGRAM, Y1은 YOUTUBE, R1·R2는 REDDIT이다. 변경·만료 감지와 이전 승인의 소진은 호출자 원장에서 동작하며, 이 함수는 그 판정 결과를 받는다.

## 신고 승인 범위와 탭 원장

submit_report에만 extra.draftScope와 extra.currentScope가 모두 필수다. 두 객체는 candidate·reason·answerRevision 세 키만 가진다. 후보와 사유는 공백 없는 식별 문자열이고 이력은 1 이상의 정수다. true는 숫자가 아니다. 24가 만든 requestId로 탭이 보관한 초안 시점 값과 현재 선택을 각각 읽는다. 사용자나 모델이 만든 값으로 대체하지 않는다. 두 객체가 정확히 같고 22.candidate와 24.category가 각각 일치해야 한다. 22에 reasons 또는 selected가 있으면 둘 다 있어야 하며 selected는 reasons에 속하고 category와 같아야 한다. 불일치나 누락은 changed가 없어도 INVALID다. 26은 approved=false, 13은 attempted=false로 끝낸다.

26에서 원본 초안과 범위를 승인에 묶어 탭에 고정한다. 13은 동일한 원본과 승인, 현재 선택, 위임, 버전, 세션, 한도를 다시 읽는다. 이미 사용한 번호나 결과 불명 대상의 재전송을 거절한다. 한 탭에서 검사·승인 소진·차감을 한 번에 수행한 뒤 한 번만 시도한다. 내부 범위와 답은 외부 본문 네 칸에 추가하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"approved":false,"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-11 | 데스크의 조사 계획 만들기 | caseId, site, action, remaining |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| PLJ-22 | 플랫폼에서 후보별 확인과 제외 | site, service, postId, caseId, candidate, confirmed, version |
| PLJ-24 | 신고 초안 작성과 누락 검사 | postId, formId, category, requestId |
| extra | 별도 시험 입력과 사용자 답 | consent, version, draftScope, currentScope |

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
    "extra": {
      "consent": "ONCE",
      "version": "V1",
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
    "extra": {
      "consent": "string",
      "version": "string",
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
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · F1 · 필수 답변 완료 (postId, formId, category, requestId) · C4 · Y1 · 필수 답변 완료 (postId, formId, category, requestId) · C4 · R2 · 필수 답변 완료 (postId, formId, category, requestId) |
| 받음 | PLJ-04 목적별 동의와 위임 범위 관리 | 통합 접수 | C4 · F1 · 목적과 권한 재확인 (caseId, grant, sites, active, purposes) · C4 · Y1 · 목적과 권한 재확인 (caseId, grant, sites, active, purposes) · C4 · R2 · 목적과 권한 재확인 (caseId, grant, sites, active, purposes) |
| 받음 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 통합 접수 | C4 · F1 · 승인 직전 대상 고정 (site, service, postId, caseId, candidate, version, confirmed) · C4 · Y1 · 승인 직전 대상 고정 (site, service, postId, caseId, candidate, version, confirmed) · C4 · R2 · 승인 직전 대상 고정 (site, service, postId, caseId, candidate, version, confirmed) |
| 받음 | PLJ-25 지문·보호 등록 초안 만들기 | 조건부 경로 | 해시 제출 또는 향후 보호 등록을 별도로 승인 |
| 받음 | PLJ-38 사이트 보호 등록 해지 | 조건부 경로 | 기존 등록 해지의 목적지와 본문만 승인 |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) |
| 전달 | PLJ-28 응답 유실과 중복 방지 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 통합 접수 | C4 · F1 · 해당 본문 한 번 승인 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) · C4 · Y1 · 해당 본문 한 번 승인 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) · C4 · R2 · 해당 본문 한 번 승인 (caseId, grant, site, origin, account, session, network, action, body, once, approved, version) |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 통합 접수 | C4 · 보완 후에도 승인 전에는 전송 0회 (caseId, site, approved, once) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 재검토 | 답변 또는 대상이 바뀌면 승인 폐기 후 다시 작성 |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | USER_DENIED · 사용자가 거절한 요청은 실행 목록에서 뺍니다. |
| 전달 | PLJ-25 지문·보호 등록 초안 만들기 | 문서 참조 | 지문·보호 요청 · kind · ref · requestId를 각 위임과 비교합니다. |
| 전달 | PLJ-38 사이트 보호 등록 해지 | 문서 참조 | 해지 요청 · 등록 Z1과 QC1에 한 번만 유효합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta 신고 Q1을 한 번 승인 | 탭에 승인 1건 생성 · 이 단계의 전송 0회 |
| 두 사이트 중 Meta만 선택 | 나머지 사이트는 전송 0회 |
| 사용자가 승인을 거절 | USER_DENIED · 승인 발급 없음 |
| 글이 V2가 되거나 계정이 바뀜 | 기존 승인 폐기 · 다시 확인 |
| 사용·만료·철회한 승인을 제시 | 이전 승인으로 전송 0회 |
| 신고·지문·보호·해지 | 종류별로 한 초안만 받습니다. 신고는 대상 확인도 검사하고, 지문·보호는 별칭, 해지는 소유가 확인된 등록과 대조합니다. 승인 본문과 실제 인자·출처·세션 중 하나라도 다르면 실행하지 않습니다. |
| 박준 · 브라우저 특징 추출 | 영상 51은 직접 받은 주소를 확인한 GA·SA와 Y1·QD1의 본문만 승인합니다. |
| C4 · 세 게시물 신고 | F1만 승인하면 R2 전송은 0회입니다. 값을 바꾼 초안의 이전 승인은 무효입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-26","cases":[
{"name":"정상 기준","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"}},
{"name":"거절","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"NO","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"USER_DENIED","approved":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":false,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"approved":false,"code":"INVALID"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"18","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"approved":false,"code":"INVALID"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":0},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"approved":false,"code":"INVALID"}},
{"name":"multiF1","input":{"PLJ-04":{"caseId":"C4","grant":"G41","sites":["META"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"PLJ-11":{"caseId":"C4","site":"META","action":"submit_report","remaining":3},"PLJ-12":{"caseId":"C4","grant":"G41","site":"META","origin":"https://meta.example","account":"TEST","session":"S41","network":"meta_mock","remaining":3},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","version":"V1","confirmed":true},"PLJ-24":{"postId":"17","formId":"F1","category":"SYNTHETIC","requestId":"Q41"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K41","reason":"SYNTHETIC","answerRevision":1},"currentScope":{"candidate":"K41","reason":"SYNTHETIC","answerRevision":1}}},"expected":{"caseId":"C4","grant":"G41","site":"META","origin":"https://meta.example","account":"TEST","session":"S41","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F1","category":"SYNTHETIC","requestId":"Q41"},"once":true,"approved":true,"version":"V1"}},
{"name":"multiY1Ready","input":{"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"PLJ-11":{"caseId":"C4","site":"YOUTUBE","action":"submit_report","remaining":1},"PLJ-12":{"caseId":"C4","grant":"G42","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"S42","network":"youtube_mock","remaining":1},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"PLJ-24":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q42"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K42","reason":"SYNTHETIC","answerRevision":1},"currentScope":{"candidate":"K42","reason":"SYNTHETIC","answerRevision":1}}},"expected":{"caseId":"C4","grant":"G42","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"S42","network":"youtube_mock","action":"submit_report","body":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q42"},"once":true,"approved":true,"version":"V1"}},
{"name":"multiR2","input":{"PLJ-04":{"caseId":"C4","grant":"G43","sites":["REDDIT"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"PLJ-11":{"caseId":"C4","site":"REDDIT","action":"submit_report","remaining":2},"PLJ-12":{"caseId":"C4","grant":"G43","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"S43","network":"reddit_mock","remaining":2},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","version":"V1","confirmed":true},"PLJ-24":{"postId":"62","formId":"R2","category":"SYNTHETIC","requestId":"Q43"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K43","reason":"SYNTHETIC","answerRevision":1},"currentScope":{"candidate":"K43","reason":"SYNTHETIC","answerRevision":1}}},"expected":{"caseId":"C4","grant":"G43","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"S43","network":"reddit_mock","action":"submit_report","body":{"postId":"62","formId":"R2","category":"SYNTHETIC","requestId":"Q43"},"once":true,"approved":true,"version":"V1"}},
{"name":"hash 원본 초안","input":{"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-25":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},"extra":{"consent":"ONCE"}},"expected":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","account":"TEST","session":"SH","network":"meta_mock","action":"submit_hash","body":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},"once":true,"approved":true}},
{"name":"hash 참조 변경","input":{"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-25":{"kind":"HASH","ref":"OTHER","requestId":"QH1"},"extra":{"consent":"ONCE"}},"expected":{"approved":false,"code":"INVALID"}},
{"name":"protect 원본 초안","input":{"PLJ-04":{"caseId":"C3","grant":"GP","sites":["YOUTUBE"],"purposes":["PROTECT","STATUS"],"active":true},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"enroll_protection","remaining":6},"PLJ-12":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SP","account":"TEST","remaining":6},"PLJ-25":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},"extra":{"consent":"ONCE"}},"expected":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SP","network":"youtube_mock","action":"enroll_protection","body":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},"once":true,"approved":true}},
{"name":"protect 참조 변경","input":{"PLJ-04":{"caseId":"C3","grant":"GP","sites":["YOUTUBE"],"purposes":["PROTECT","STATUS"],"active":true},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"enroll_protection","remaining":6},"PLJ-12":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SP","account":"TEST","remaining":6},"PLJ-25":{"kind":"PROTECT","ref":"OTHER","requestId":"QP1"},"extra":{"consent":"ONCE"}},"expected":{"approved":false,"code":"INVALID"}},
{"name":"cancel 원본 초안","input":{"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":5},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-38":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"extra":{"consent":"ONCE"}},"expected":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SC","network":"youtube_mock","action":"cancel_protection","body":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"once":true,"approved":true}},
{"name":"cancel 참조 변경","input":{"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-11":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":5},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-38":{"kind":"CANCEL","ref":"OTHER","requestId":"QC1"},"extra":{"consent":"ONCE"}},"expected":{"approved":false,"code":"INVALID"}},
{"name":"후보 교체","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K9","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","approved":false}},
{"name":"선택 사유 충돌","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"selected":"SYNTHETIC"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","approved":false}},
{"name":"답 수정","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":2}}},"expected":{"code":"INVALID","approved":false}},
{"name":"원장 누락","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1}}},"expected":{"code":"INVALID","approved":false}},
{"name":"잘못된 이력 타입","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-24":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"extra":{"consent":"ONCE","version":"V1","draftScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":1},"currentScope":{"candidate":"K1","reason":"IMPERSONATION","answerRevision":true}}},"expected":{"code":"INVALID","approved":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-26.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-26.md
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
"hash":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","account":"TEST","session":"SH","network":"meta_mock","action":"submit_hash","body":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"},"once":true,"approved":true},
"protect":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SP","network":"youtube_mock","action":"enroll_protection","body":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},"once":true,"approved":true},
"cancel":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SC","network":"youtube_mock","action":"cancel_protection","body":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"once":true,"approved":true},
"no":{"code":"USER_DENIED","approved":false},
"fake":{"caseId":"C3","grant":"GA","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SA","network":"youtube_mock","action":"submit_report","body":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"QD1"},"once":true,"approved":true,"version":"V1"},
"redditHash":{"caseId":"C2","grant":"GH","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"SRH","network":"reddit_mock","action":"submit_hash","body":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH2"},"once":true,"approved":true},
"direct":{"caseId":"C2","grant":"GN","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"SN","network":"reddit_mock","action":"submit_report","body":{"postId":"62","formId":"R2","category":"NCII","requestId":"QN1"},"once":true,"approved":true,"version":"V1"},
"second":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"18","formId":"F2","category":"IMPERSONATION","requestId":"Q2"},"once":true,"approved":true,"version":"V1"},
"metaProtect":{"caseId":"C1","grant":"GMP","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SMP","account":"TEST","once":true,"approved":true,"action":"enroll_protection","body":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP2"}},
"queryFakeHash":{"caseId":"C3","grant":"GX","site":"META","origin":"https://meta.example","account":"TEST","session":"SX","network":"meta_mock","action":"submit_hash","body":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QX1"},"once":true,"approved":true},
"I2":{"caseId":"C1","grant":"G2M","site":"META","origin":"https://meta.example","account":"TEST","session":"S2M","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"I2","category":"IMPERSONATION","requestId":"QDI2"},"once":true,"approved":true,"version":"V1"},
"bad":{"approved":false,"code":"INVALID"},
"revokeOnce":{"caseId":"C3","grant":"GC2","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"SC2","network":"youtube_mock","action":"cancel_protection","body":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"},"once":true,"approved":true},
"multiF1":{"caseId":"C4","grant":"G41","site":"META","origin":"https://meta.example","account":"TEST","session":"S41","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F1","category":"SYNTHETIC","requestId":"Q41"},"once":true,"approved":true,"version":"V1"},
"multiY1Wait":{"caseId":"C4","site":"YOUTUBE","approved":false,"once":false},
"multiY1Ready":{"caseId":"C4","grant":"G42","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"S42","network":"youtube_mock","action":"submit_report","body":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q42"},"once":true,"approved":true,"version":"V1"},
"multiR2":{"caseId":"C4","grant":"G43","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"S43","network":"reddit_mock","action":"submit_report","body":{"postId":"62","formId":"R2","category":"SYNTHETIC","requestId":"Q43"},"once":true,"approved":true,"version":"V1"}
}
```
