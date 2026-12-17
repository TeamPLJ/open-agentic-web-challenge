# PLJ-24　신고 초안 작성과 누락 검사

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/draft/ · feat/plj-24-report

## 구현 범위와 판정

신고 대상 하나를 한 번에 처리한다. 필수 답이 모이면 건별 승인용 본문을 만들고, 빠진 답은 해당 대상만 대기시킨다. PLJ-26이 승인하고 PLJ-13이 전송한다. 여기서 직접 전송하거나 신분증을 받지 않는다.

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

## 호출 계약과 판정 순서

1. 일반 신고 한 건은 PLJ-04·21·22·23·45와 extra로 구성한다. extra.mode는 MOCK이다. 양식의 각 답은 **extra 바로 아래**에 있다. answers, common, extra.local 같은 별도 형식을 추측하지 않는다. 23이 같은 의미로 확인한 답을 펼쳐서 호출하며 24는 개별 대상에만 적용한다. 직접 제출 보완은 아래 별도 경로를 따른다.
2. 04.active와 22.confirmed는 실제 불리언 true여야 한다. 04에 비어 있지 않은 grant, 해당 site와 REPORT 목적이 있어야 한다. 04·21·22·23의 caseId, 21·22·23의 candidate, 21·22·23·45의 site·service·postId, 21·22·45의 version, 21·23의 type을 각각 대조한다. 잘못된 결합은 INVALID다. 위임 철회와 대상·권한·답 변경 시 이전 승인·미발송 초안 폐기는 26과 탭 원장의 책임이다.
3. 사칭은 21.basis와 45.signal이 같은 FALSE_BIO 또는 FALSE_ACCOUNT여야 한다. NCII는 NO_CONSENT, SYNTHETIC은 CHANGE_DESCRIPTION이고 45.signal은 CONTEXT다. 복합 피해는 reasons와 evidence를 같은 순서로 확인한다. 22와 23의 selected가 모두 같고 선택한 type과 일치할 때만 하나 만든다. 미선택은 GUIDANCE, 상충은 INVALID다. 24는 얼굴 대조를 다시 실행하지 않는다.
4. 형식 불일치, 임의 본문 주입(extra.body), 모르는 양식, 필드 목록 변조는 {"code":"INVALID","write":false}로 중단한다. 미지원·권한 확인 안내는 {"write":false,"next":"GUIDANCE"}다. extra.requiresSignature 또는 extra.requiresId가 true면 service·postId·route=report_link·write=false만 반환한다. 신분증·서명을 수집하지 않는다.
5. 필수 답의 키 누락, null, 공백 문자열은 그 항목만 missing에 넣는다. false는 유효한 공유 비동의다. 대기는 site·service·postId·formId·write=false·state=NEED_INPUT·reuse·required·missing만 반환한다. reuse는 통합형의 공통 필드 이름, required는 대상별 필드 이름, missing은 표 순서다. 일반형은 reuse가 빈 배열이다. 이 단계에서는 번호 없이 PLJ-31에 표시한다.
6. 답은 비어 있지 않은 문자열이고 consent와 published만 불리언이다. 영상은 position=VIDEO이며 timeRange는 ASCII 숫자 두 자리 이상 분, 콜론, 00~59초 전체 일치다. 00:65, 0:7, 음수는 INVALID다. medium은 IMAGE 또는 VOICE다. profile은 해당 postId다. kind는 type과 같아야 한다. capacity=SELF, ageAtCreation=ADULT, consent=false, rightsCountry=US, published=true를 해당 칸이 있는 경우에만 검사한다. 보호·자격 재검토가 필요하면 GUIDANCE로 전환한다. 그 외 잘못된 자료형은 INVALID다.
7. 완성 시 postId와 formId, category=type, requestId 네 키만 반환한다. 이름·사건·후보·설명·시간대·승인 여부는 본문에 넣지 않는다. 요청 번호는 유효한 새 초안에만 발급한다. 승인 전 기존 번호를 사이트에 전송하지 않는다.
8. 보완은 PLJ-33과 PLJ-22, extra만 사용한다. 33.next=report_link, transfer=false, 22.confirmed=true이고 previous, service, postId가 양쪽에서 일치해야 한다. 새 번호 없이 previous·service·postId·route=report_link·write=false를 반환한다. 33.field가 있으면 항목 이름만 추가한다. 불일치는 INVALID다.

**번호 발급**　새 requestId가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedRequestId(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 여러 대상의 공통 질문과 개별 답

PLJ-23은 단일 양식 선택과 일괄 접수를 모두 담당한다. 일괄 호출은 최상위 extra.batch에 대상 배열만 받는다. 각 행의 source는 PLJ-02·21·22와 extra를 담은 단일 입력이며 integrated=true다. person은 당사자, purpose는 목적, facts는 동일 사실임을 확인한 탭 내부 식별자다. 모두 공백 아닌 문자열이다. answers는 그 대상에 이미 확인된 양식 답이다. 추가 정보가 필요하면 해당 행의 answers에 더해 다시 계산한다. 지문·보호·상태 조회와는 답을 공유하지 않는다.

1. 사건·후보·서비스·위치·버전과 선택 사유를 확인한다. 중복 후보 또는 동일 사건의 중복 위치, 비어 있는 배열, 양식 외 답, 공유 답 충돌은 INVALID다. 자격이나 동의가 불명확한 행은 먼저 안내로 분리하고 나머지를 다시 호출한다. 선택한 가상 규칙에서 미국 성인 본인의 성적 피해는 F1·R2, 한국 성인의 해당 Reddit 피해는 R1을 쓴다. 판정 근거가 없는 지역은 보류한다.
2. 공통 칸만 caseId·person·purpose·facts·type·필드명이 모두 같은 경우에 묶는다. 그 외 칸은 후보별로 유지한다. false는 유효한 답이다. 미입력·null·공백은 빈칸이다. consent와 published는 불리언, 나머지는 문자열이다. 먼저 받은 답을 해당하는 모든 대상에 배분하고 남은 빈칸만 질문한다.
3. 결과 questions는 필드와 수신 후보 배열을 담은 {field,candidates} 목록이다. 입력 행과 양식 필드가 처음 나타난 순서를 지킨다. targets는 입력 순서대로 {PLJ-23,extra}를 담는다. extra는 mode=MOCK와 해당 양식의 확인된 답만 담는다. 호출자는 같은 후보의 04·21·22·45를 결합해 24에 각 한 건씩 준다. 한 건의 누락으로 다른 건의 초안 생성을 막지 않는다. 23은 요청 번호와 승인을 만들지 않는다.
4. 대상별 유효 답의 변경 이력을 탭에서 양의 정수 answerRevision으로 관리한다. 최초 1, 변경 시 해당 후보만 1씩 증가한다. 답이 원래 값으로 돌아와도 과거 승인을 되살리지 않는다. 발송한 건은 조회만 한다. 원본 답과 내부 식별자는 외부 본문이나 복원 파일에 넣지 않는다.

## 신고 승인 범위와 탭 원장

submit_report에만 extra.draftScope와 extra.currentScope가 모두 필수다. 두 객체는 candidate·reason·answerRevision 세 키만 가진다. 후보와 사유는 공백 없는 식별 문자열이고 이력은 1 이상의 정수다. true는 숫자가 아니다. 24가 만든 requestId로 탭이 보관한 초안 시점 값과 현재 선택을 각각 읽는다. 사용자나 모델이 만든 값으로 대체하지 않는다. 두 객체가 정확히 같고 22.candidate와 24.category가 각각 일치해야 한다. 22에 reasons 또는 selected가 있으면 둘 다 있어야 하며 selected는 reasons에 속하고 category와 같아야 한다. 불일치나 누락은 changed가 없어도 INVALID다. 26은 approved=false, 13은 attempted=false로 끝낸다.

26에서 원본 초안과 범위를 승인에 묶어 탭에 고정한다. 13은 동일한 원본과 승인, 현재 선택, 위임, 버전, 세션, 한도를 다시 읽는다. 이미 사용한 번호나 결과 불명 대상의 재전송을 거절한다. 한 탭에서 검사·승인 소진·차감을 한 번에 수행한 뒤 한 번만 시도한다. 내부 범위와 답은 외부 본문 네 칸에 추가하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-21 | 세 유형별 근거와 후보 연결 | site, service, postId, caseId, candidate, type, basis, version |
| PLJ-22 | 플랫폼에서 후보별 확인과 제외 | site, service, postId, caseId, candidate, confirmed, version |
| PLJ-23 | 서비스별 양식 9개와 지원 범위 | site, service, postId, caseId, candidate, type, formId, fields |
| PLJ-45 | 공개 글·프로필의 단서 확인 | site, service, postId, signal, version |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| extra | 별도 시험 입력과 사용자 답 | displayName, profile, capacity, mode, issuedRequestId |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-21": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "caseId": "C1",
      "candidate": "K1",
      "type": "IMPERSONATION",
      "basis": "FALSE_BIO",
      "version": "V1"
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
    "PLJ-23": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "caseId": "C1",
      "candidate": "K1",
      "type": "IMPERSONATION",
      "formId": "F2",
      "fields": [
        "displayName",
        "profile",
        "capacity"
      ]
    },
    "PLJ-45": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "signal": "FALSE_BIO",
      "version": "V1"
    },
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
    "extra": {
      "displayName": "demo",
      "profile": "17",
      "capacity": "SELF",
      "mode": "MOCK",
      "issuedRequestId": "Q1"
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
    "PLJ-21": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "caseId": "string",
      "candidate": "string",
      "type": "string",
      "basis": "string",
      "version": "string"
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
    "PLJ-23": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "caseId": "string",
      "candidate": "string",
      "type": "string",
      "formId": "string",
      "fields": [
        "string"
      ]
    },
    "PLJ-45": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "signal": "string",
      "version": "string"
    },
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
    "extra": {
      "displayName": "string",
      "profile": "string",
      "capacity": "string",
      "mode": "string",
      "issuedRequestId": "string"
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
| 받음 | PLJ-23 서비스별 양식 9개와 지원 범위 | 통합 접수 | C4 · F1 · 양식과 공통 답 결합 (site, service, postId, caseId, candidate, formId, type, fields) · C4 · Y1 · 양식과 공통 답 결합 (site, service, postId, caseId, candidate, formId, type, fields) · C4 · R2 · 양식과 공통 답 결합 (site, service, postId, caseId, candidate, formId, type, fields) |
| 받음 | PLJ-04 목적별 동의와 위임 범위 관리 | 통합 접수 | C4 · F1 · 위임과 신청 목적 (caseId, grant, sites, active, purposes) · C4 · Y1 · 위임과 신청 목적 (caseId, grant, sites, active, purposes) · C4 · R2 · 위임과 신청 목적 (caseId, grant, sites, active, purposes) |
| 받음 | PLJ-21 세 유형별 근거와 후보 연결 | 통합 접수 | C4 · F1 · 변경 근거 (site, service, postId, caseId, candidate, type, basis, version) · C4 · Y1 · 변경 근거 (site, service, postId, caseId, candidate, type, basis, version) · C4 · R2 · 변경 근거 (site, service, postId, caseId, candidate, type, basis, version) |
| 받음 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 통합 접수 | C4 · F1 · 대상과 버전 확인 (site, service, postId, caseId, candidate, version, confirmed) · C4 · Y1 · 대상과 버전 확인 (site, service, postId, caseId, candidate, version, confirmed) · C4 · R2 · 대상과 버전 확인 (site, service, postId, caseId, candidate, version, confirmed) |
| 받음 | PLJ-45 공개 글·프로필의 단서 확인 | 통합 접수 | C4 · F1 · 공개 근거 확인 (site, service, postId, signal, version) · C4 · Y1 · 공개 근거 확인 (site, service, postId, signal, version) · C4 · R2 · 공개 근거 확인 (site, service, postId, signal, version) |
| 받음 | PLJ-26 목적지와 본문을 건별 승인 | 재검토 | 답변 또는 대상이 바뀌면 승인 폐기 후 다시 작성 |
| 받음 | PLJ-33 보완·거절·미조치와 지원 안내 | 조건부 경로 | 기존 신고 보완 · field 선택 (previous, service, postId, next, transfer, field) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 기본 입력 | 기본 시험 입력 (postId, formId, category, requestId) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 기본 입력 | 기본 시험 입력 (postId, formId, category, requestId) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 통합 접수 | C4 · F1 · 필수 답변 완료 (postId, formId, category, requestId) · C4 · Y1 · 필수 답변 완료 (postId, formId, category, requestId) · C4 · R2 · 필수 답변 완료 (postId, formId, category, requestId) |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 통합 접수 | C4 · 시간대 미입력 시 탭에 대기 표시 (site, service, postId, write, state, formId, reuse, required, missing) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 글 17과 양식 F2가 일치하고 필수 칸을 채움 | 네 필드만 담은 초안을 건별 승인으로 전달 |
| 신청 자격을 입력하지 않음 | 신청 자격만 다시 묻고 전송 중지 |
| 확인한 글이나 버전이 바뀜 | 기존 초안과 승인을 폐기하고 대상 재확인 |
| 본문에 이름이나 내부 후보 번호가 섞임 | 전송을 차단하고 허용 필드만 다시 구성 |
| 사이트에서 서명이나 신분증을 요구함 | 사이트 신고 화면으로 이동 · 자동 전송 없음 |
| 박준 · 브라우저 특징 추출 | Facebook 글 17의 F2와 영상 51의 Y1은 별개입니다. 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. 근거와 대상이 일치하면 Y1에 QD1을 발급합니다. |
| 복합 피해와 보완 | 사칭을 고르면 F2 한 건에만 번호를 붙입니다. 보완은 원래 Q1의 서비스와 글 번호를 다시 확인해 사이트로 연결합니다. |
| Facebook 글 17의 Q1 보완 | Q1의 Facebook 글 17에 field=capacity를 연결합니다. 보완은 사이트 화면에서 본인이 확인하고 원래 네 항목은 바꾸지 않습니다. 이름·자격을 전송하거나 같은 신고를 새 번호로 반복하지 않습니다. |
| C4 · 세 게시물 신고 | 시간대가 빠진 Y1만 보류합니다. F1·R2는 서로 다른 요청 번호로 초안을 만듭니다. |
| Y1 · 영상 위치만 확인 | Y1의 position은 신고할 매체 위치입니다. 영상 속 특정 부분을 신고할 때는 timeRange도 필요합니다. C3은 00:12를 확인한 예시이고 C4는 그 답만 빠진 상태에서 시작합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-24","cases":[
{"name":"정상 기준","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK","issuedRequestId":"Q1"}},"expected":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"}},
{"name":"철회","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":false},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK"}},"expected":{"code":"INVALID","write":false}},
{"name":"근거 버전 변경","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V2"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK"}},"expected":{"code":"INVALID","write":false}},
{"name":"문자열 확인값","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":"false","version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK"}},"expected":{"code":"INVALID","write":false}},
{"name":"근거 부족","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"NAME_ONLY","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK"}},"expected":{"code":"INVALID","write":false}},
{"name":"필수 칸 축소","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["profile"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK"}},"expected":{"code":"INVALID","write":false}},
{"name":"자격만 미입력","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":" ","mode":"MOCK"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","formId":"F2","state":"NEED_INPUT","write":false,"reuse":[],"required":["displayName","profile","capacity"],"missing":["capacity"]}},
{"name":"서명은 본인이 처리","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK","requiresSignature":true}},"expected":{"service":"FACEBOOK","postId":"17","route":"report_link","write":false}},
{"name":"복합 피해 한 사유 확정","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"evidence":["FALSE_BIO","CHANGE_DESCRIPTION"]},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"selected":"IMPERSONATION"},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"],"reasons":["IMPERSONATION","SYNTHETIC"],"selected":"IMPERSONATION"},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK","issuedRequestId":"QM1"}},"expected":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"QM1"}},
{"name":"사유 선택 보류","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"evidence":["FALSE_BIO","CHANGE_DESCRIPTION"]},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"selected":null},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"],"reasons":["IMPERSONATION","SYNTHETIC"],"selected":"IMPERSONATION"},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"displayName":"demo","profile":"17","capacity":"SELF","mode":"MOCK"}},"expected":{"write":false,"next":"GUIDANCE"}},
{"name":"통합 접수 F1","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","version":"V1","confirmed":true},"PLJ-23":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","formId":"F1","type":"SYNTHETIC","fields":["capacity","kind","consent","ageAtCreation"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G41","sites":["META"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","kind":"SYNTHETIC","consent":false,"ageAtCreation":"ADULT","mode":"MOCK","issuedRequestId":"Q41"}},"expected":{"postId":"17","formId":"F1","category":"SYNTHETIC","requestId":"Q41"}},
{"name":"통합 접수 Y1","input":{"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"PLJ-23":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]},"PLJ-45":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","description":"같은 얼굴 합성 영상","position":"VIDEO","medium":"IMAGE","change":"얼굴이 바뀜","mode":"MOCK"}},"expected":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","write":false,"state":"NEED_INPUT","formId":"Y1","reuse":["capacity","description"],"required":["position","medium","change","timeRange"],"missing":["timeRange"]}},
{"name":"보완 후 Y1","input":{"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"PLJ-23":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]},"PLJ-45":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","description":"같은 얼굴 합성 영상","position":"VIDEO","medium":"IMAGE","change":"얼굴이 바뀜","mode":"MOCK","timeRange":"00:12","issuedRequestId":"Q42"}},"expected":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q42"}},
{"name":"초 범위 오류","input":{"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"PLJ-23":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]},"PLJ-45":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","description":"같은 얼굴 합성 영상","position":"VIDEO","medium":"IMAGE","change":"얼굴이 바뀜","mode":"MOCK","timeRange":"03:78"}},"expected":{"code":"INVALID","write":false}},
{"name":"별도 사건에도 같은 규칙","input":{"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"CASE-OTHER","candidate":"TARGET-OTHER","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"CASE-OTHER","candidate":"TARGET-OTHER","version":"V1","confirmed":true},"PLJ-23":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"CASE-OTHER","candidate":"TARGET-OTHER","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]},"PLJ-45":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"CASE-OTHER","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","description":"같은 얼굴 합성 영상","position":"VIDEO","medium":"IMAGE","change":"얼굴이 바뀜","mode":"MOCK","timeRange":"10:02","issuedRequestId":"Q-other"}},"expected":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q-other"}},
{"name":"통합 접수 R2","input":{"PLJ-21":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","version":"V1","confirmed":true},"PLJ-23":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","formId":"R2","type":"SYNTHETIC","fields":["capacity","kind","consent","description","position","rightsCountry","published"]},"PLJ-45":{"site":"REDDIT","service":"REDDIT","postId":"62","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G43","sites":["REDDIT"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","kind":"SYNTHETIC","consent":false,"description":"같은 얼굴 합성 영상","position":"POST","rightsCountry":"US","published":true,"mode":"MOCK","issuedRequestId":"Q43"}},"expected":{"postId":"62","formId":"R2","category":"SYNTHETIC","requestId":"Q43"}},
{"name":"기존 신고 보완","input":{"PLJ-22":{"caseId":"C1","site":"META","service":"FACEBOOK","postId":"17","previous":"Q1","confirmed":true},"PLJ-33":{"previous":"Q1","field":"capacity","next":"report_link","transfer":false,"service":"FACEBOOK","postId":"17"},"extra":{}},"expected":{"previous":"Q1","route":"report_link","field":"capacity","write":false,"service":"FACEBOOK","postId":"17"}},
{"name":"원본 시간대만으로 진행","input":{"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"NCII","basis":"NO_CONSENT","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"PLJ-23":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"NCII","fields":["capacity","description","position","medium","timeRange"]},"PLJ-45":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","description":"원본 유포","position":"VIDEO","medium":"IMAGE","mode":"MOCK","timeRange":"00:12","issuedRequestId":"Q42"}},"expected":{"postId":"51","formId":"Y1","category":"NCII","requestId":"Q42"}},
{"name":"합성 영상 변경 설명 대기","input":{"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"PLJ-23":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]},"PLJ-45":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"extra":{"capacity":"SELF","description":"같은 얼굴 합성 영상","position":"VIDEO","medium":"IMAGE","mode":"MOCK","timeRange":"00:12"}},"expected":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","write":false,"state":"NEED_INPUT","formId":"Y1","reuse":["capacity","description"],"required":["position","medium","change","timeRange"],"missing":["change"]}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-24.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-24.md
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
"screen":{"service":"FACEBOOK","route":"report_link","write":false,"previous":"Q1","postId":"17"},
"fake":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"QD1"},
"copy":{"postId":"62","formId":"R2","category":"NCII","requestId":"QN1"},
"second":{"postId":"18","formId":"F2","category":"IMPERSONATION","requestId":"Q2"},
"F1":{"postId":"17","formId":"F1","category":"NCII","requestId":"QDF1"},
"I1":{"postId":"17","formId":"I1","category":"SYNTHETIC","requestId":"QDI1"},
"I2":{"postId":"17","formId":"I2","category":"IMPERSONATION","requestId":"QDI2"},
"R1":{"postId":"62","formId":"R1","category":"SYNTHETIC","requestId":"QDR1"},
"supplement":{"previous":"Q1","route":"report_link","field":"capacity","write":false,"service":"FACEBOOK","postId":"17"},
"blocked":{"code":"INVALID","write":false},
"mixed":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"QM1"},
"holdMix":{"write":false,"next":"GUIDANCE"},
"multiF1":{"postId":"17","formId":"F1","category":"SYNTHETIC","requestId":"Q41"},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","write":false,"state":"NEED_INPUT","formId":"Y1","reuse":["capacity","description"],"required":["position","medium","change","timeRange"],"missing":["timeRange"]},
"multiY1Ready":{"postId":"51","formId":"Y1","category":"SYNTHETIC","requestId":"Q42"},
"multiR2":{"postId":"62","formId":"R2","category":"SYNTHETIC","requestId":"Q43"}
}
```
