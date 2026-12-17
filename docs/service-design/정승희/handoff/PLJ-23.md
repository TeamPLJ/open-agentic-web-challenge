# PLJ-23　서비스별 양식 9개와 지원 범위

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/contracts/forms/ · feat/plj-23-forms

## 구현 범위와 판정

02의 자격·지역과 21·22의 후보, 사유, 버전, 확정을 먼저 확인한다. supported=false, 해당 없는 서비스 또는 자격 미확인이면 GUIDANCE로 보류한다. 화면 안내 G1·G2는 write=false다. 양식표에 따라 formId와 fields를 보내며 후보와 type을 유지한다. extra.integrated=true로 동일인·동일 목적의 여러 대상을 함께 처리할 때만 통합 필드 집합을 사용한다. 의미·사건·사람·목적이 모두 같은 답만 재사용하고 누락된 항목은 한 번만 묻는다. 사칭 이름과 신청자 이름, 현재 연령과 제작 당시 연령, 거주지와 권리 주장 국가는 분리한다.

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

동의하지 않은 성적 이미지 해당 여부는 extra.intimate=true로 확인한다. 선택하지 않은 22.confirmed=false는 GUIDANCE, 동일 대상 식별자 불일치는 INVALID다.

## 여러 대상의 공통 질문과 개별 답

PLJ-23은 단일 양식 선택과 일괄 접수를 모두 담당한다. 일괄 호출은 최상위 extra.batch에 대상 배열만 받는다. 각 행의 source는 PLJ-02·21·22와 extra를 담은 단일 입력이며 integrated=true다. person은 당사자, purpose는 목적, facts는 동일 사실임을 확인한 탭 내부 식별자다. 모두 공백 아닌 문자열이다. answers는 그 대상에 이미 확인된 양식 답이다. 추가 정보가 필요하면 해당 행의 answers에 더해 다시 계산한다. 지문·보호·상태 조회와는 답을 공유하지 않는다.

1. 사건·후보·서비스·위치·버전과 선택 사유를 확인한다. 중복 후보 또는 동일 사건의 중복 위치, 비어 있는 배열, 양식 외 답, 공유 답 충돌은 INVALID다. 자격이나 동의가 불명확한 행은 먼저 안내로 분리하고 나머지를 다시 호출한다. 선택한 가상 규칙에서 미국 성인 본인의 성적 피해는 F1·R2, 한국 성인의 해당 Reddit 피해는 R1을 쓴다. 판정 근거가 없는 지역은 보류한다.
2. 공통 칸만 caseId·person·purpose·facts·type·필드명이 모두 같은 경우에 묶는다. 그 외 칸은 후보별로 유지한다. false는 유효한 답이다. 미입력·null·공백은 빈칸이다. consent와 published는 불리언, 나머지는 문자열이다. 먼저 받은 답을 해당하는 모든 대상에 배분하고 남은 빈칸만 질문한다.
3. 결과 questions는 필드와 수신 후보 배열을 담은 {field,candidates} 목록이다. 입력 행과 양식 필드가 처음 나타난 순서를 지킨다. targets는 입력 순서대로 {PLJ-23,extra}를 담는다. extra는 mode=MOCK와 해당 양식의 확인된 답만 담는다. 호출자는 같은 후보의 04·21·22·45를 결합해 24에 각 한 건씩 준다. 한 건의 누락으로 다른 건의 초안 생성을 막지 않는다. 23은 요청 번호와 승인을 만들지 않는다.
4. 대상별 유효 답의 변경 이력을 탭에서 양의 정수 answerRevision으로 관리한다. 최초 1, 변경 시 해당 후보만 1씩 증가한다. 답이 원래 값으로 돌아와도 과거 승인을 되살리지 않는다. 발송한 건은 조회만 한다. 원본 답과 내부 식별자는 외부 본문이나 복원 파일에 넣지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-02 | 피해 유형·대상·지역 확인 | caseId, type, region, subject |
| PLJ-21 | 세 유형별 근거와 후보 연결 | site, service, postId, caseId, candidate, type, basis, version |
| PLJ-22 | 플랫폼에서 후보별 확인과 제외 | site, service, postId, caseId, candidate, confirmed, version |
| extra | 별도 시험 입력과 사용자 답 | supported |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-02": {
      "caseId": "C1",
      "type": "IMPERSONATION",
      "region": "KR",
      "subject": "SELF_ADULT"
    },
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
    "extra": {
      "supported": true
    }
  },
  "expected": {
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
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-02": {
      "caseId": "string",
      "type": "string",
      "region": "string",
      "subject": "string"
    },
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
    "extra": {
      "supported": "boolean"
    }
  },
  "output": {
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
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 통합 접수 | C4 · F1 · 신고할 대상 선택 (site, service, postId, caseId, candidate, version, confirmed) · C4 · Y1 · 신고할 대상 선택 (site, service, postId, caseId, candidate, version, confirmed) · C4 · R2 · 신고할 대상 선택 (site, service, postId, caseId, candidate, version, confirmed) |
| 받음 | PLJ-27 모의 접수와 중복 요청 방지 | 문서 참조 | 서비스별 양식 확인 · 허용 목록에서 formId에 대응한 서비스와 실제 대상이 맞는지 확인합니다. |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, type, formId, fields) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · F1 · 양식과 공통 답 결합 (site, service, postId, caseId, candidate, formId, type, fields) · C4 · Y1 · 양식과 공통 답 결합 (site, service, postId, caseId, candidate, formId, type, fields) · C4 · R2 · 양식과 공통 답 결합 (site, service, postId, caseId, candidate, formId, type, fields) |
| 전달 | PLJ-03 별도 도움이 필요한 경우 안내 | 문서 참조 | 보호 안내 · 미성년자와 대리 요청을 안전하게 접수해 필요한 설명을 먼저 보여 준다. |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Facebook 글 17 · 사칭 / 성인 본인 · 한국 | 사칭 양식 F2 · 필수 항목 3개 |
| 자격 또는 지역이 미확인 | 자격 확인 안내 |
| 서비스에 맞는 양식이 없음 | 직접 신고 방법 안내 |
| 예외 처리 | 불명확한 지역·미성년·제한 대상은 자동 접수에서 제외한다. |
| 완료 기준 | 다섯 서비스의 아홉 양식을 대조하고 미지원 조합은 안내한다. |
| 복합 사유 중 사칭 선택 | 한국 성인 본인이 Facebook 글 17에서 사칭을 선택하면 F2만 준비합니다. 다른 사유를 자동으로 추가하지 않습니다. |
| 서비스·지역·사유를 함께 확인 | 가상 초안 7개와 구글 안내 2개를 구분합니다. 검색결과 제외는 원문 삭제를 뜻하지 않습니다. 미성년·대리·지역 불명·미지원 조합이면 자동 접수하지 않습니다. |
| 정승희 · 두 모델 교차검증 | 사칭 신고에 YouTube의 Y1을 사용하지 않습니다. 영상 51은 AI 변조 근거를 확인합니다. |
| C4 · 세 게시물 신고 | 선택한 양식의 필수 칸과 해당하는 조건부 칸을 모읍니다. 같은 사건·사람·의미·목적으로 확인한 답만 재사용합니다. 이미 확인한 칸은 건너뛰고, 추가 질문은 그 값이 필요한 대상에만 연결합니다. |
| Y1 · 영상 위치만 확인 | Y1의 position은 신고할 매체 위치입니다. 영상 속 특정 부분을 신고할 때는 timeRange도 필요합니다. C3은 00:12를 확인한 예시이고 C4는 그 답만 빠진 상태에서 시작합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-23","cases":[
{"name":"정상 기준","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"extra":{"supported":true}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]}},
{"name":"지원 없음","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"},"extra":{"supported":false}},"expected":{"route":"GUIDANCE","write":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"OTHER","confirmed":true,"version":"V1"},"extra":{"supported":true}},"expected":{"code":"INVALID","write":false}},
{"name":"확인된 통합 양식 multiF1","input":{"PLJ-02":{"caseId":"C4","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","formId":"F1","type":"SYNTHETIC","fields":["capacity","kind","consent","ageAtCreation"]}},
{"name":"확인된 통합 양식 multiY1","input":{"PLJ-02":{"caseId":"C4","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"expected":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]}},
{"name":"확인된 통합 양식 multiR2","input":{"PLJ-02":{"caseId":"C4","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"expected":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","formId":"R2","type":"SYNTHETIC","fields":["capacity","kind","consent","description","position","rightsCountry","published"]}},
{"name":"원본 영상은 변조 설명 제외","input":{"PLJ-02":{"caseId":"C4","type":"NCII","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"NCII","basis":"NO_CONSENT","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"expected":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"NCII","fields":["capacity","description","position","medium","timeRange"]}},
{"name":"같은 설명 한 번과 두 번째 영상 시간대","input":{"extra":{"batch":[{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"capacity":"SELF","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true}}]}},"expected":{"questions":[{"field":"description","candidates":["K42","K52","K43"]},{"field":"timeRange","candidates":["K52"]}],"targets":[{"PLJ-23":{"caseId":"C5","candidate":"K42","site":"YOUTUBE","service":"YOUTUBE","postId":"51","type":"SYNTHETIC","formId":"Y1","fields":["capacity","description","position","medium","change","timeRange"]},"extra":{"mode":"MOCK","capacity":"SELF","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10"}},{"PLJ-23":{"caseId":"C5","candidate":"K52","site":"YOUTUBE","service":"YOUTUBE","postId":"52","type":"SYNTHETIC","formId":"Y1","fields":["capacity","description","position","medium","change","timeRange"]},"extra":{"mode":"MOCK","capacity":"SELF","position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"PLJ-23":{"caseId":"C5","candidate":"K43","site":"REDDIT","service":"REDDIT","postId":"62","type":"SYNTHETIC","formId":"R2","fields":["capacity","kind","consent","description","position","rightsCountry","published"]},"extra":{"mode":"MOCK","capacity":"SELF","kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true}}]}},
{"name":"필요한 양식에만 답 배분","input":{"extra":{"batch":[{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"capacity":"SELF","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10","description":"동일 피해"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true}}]}},"expected":{"questions":[{"field":"timeRange","candidates":["K52"]}],"targets":[{"PLJ-23":{"caseId":"C5","candidate":"K42","site":"YOUTUBE","service":"YOUTUBE","postId":"51","type":"SYNTHETIC","formId":"Y1","fields":["capacity","description","position","medium","change","timeRange"]},"extra":{"mode":"MOCK","capacity":"SELF","description":"동일 피해","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10"}},{"PLJ-23":{"caseId":"C5","candidate":"K52","site":"YOUTUBE","service":"YOUTUBE","postId":"52","type":"SYNTHETIC","formId":"Y1","fields":["capacity","description","position","medium","change","timeRange"]},"extra":{"mode":"MOCK","capacity":"SELF","description":"동일 피해","position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"PLJ-23":{"caseId":"C5","candidate":"K43","site":"REDDIT","service":"REDDIT","postId":"62","type":"SYNTHETIC","formId":"R2","fields":["capacity","kind","consent","description","position","rightsCountry","published"]},"extra":{"mode":"MOCK","capacity":"SELF","description":"동일 피해","kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true}}]}},
{"name":"다른 당사자와 답 분리","input":{"extra":{"batch":[{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"capacity":"SELF","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10","description":"동일 피해"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U2","purpose":"REPORT","facts":"SAME","answers":{"position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true}}]}},"expected":{"questions":[{"field":"capacity","candidates":["K52"]},{"field":"description","candidates":["K52"]},{"field":"timeRange","candidates":["K52"]}],"targets":[{"PLJ-23":{"caseId":"C5","candidate":"K42","site":"YOUTUBE","service":"YOUTUBE","postId":"51","type":"SYNTHETIC","formId":"Y1","fields":["capacity","description","position","medium","change","timeRange"]},"extra":{"mode":"MOCK","capacity":"SELF","description":"동일 피해","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10"}},{"PLJ-23":{"caseId":"C5","candidate":"K52","site":"YOUTUBE","service":"YOUTUBE","postId":"52","type":"SYNTHETIC","formId":"Y1","fields":["capacity","description","position","medium","change","timeRange"]},"extra":{"mode":"MOCK","position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"PLJ-23":{"caseId":"C5","candidate":"K43","site":"REDDIT","service":"REDDIT","postId":"62","type":"SYNTHETIC","formId":"R2","fields":["capacity","kind","consent","description","position","rightsCountry","published"]},"extra":{"mode":"MOCK","capacity":"SELF","description":"동일 피해","kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true}}]}},
{"name":"공유 답 충돌 차단","input":{"extra":{"batch":[{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C5","candidate":"K42","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"capacity":"SELF","position":"VIDEO","medium":"IMAGE","change":"얼굴 변경","timeRange":"00:10","description":"동일 피해"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C5","candidate":"K52","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U2","purpose":"REPORT","facts":"SAME","answers":{"position":"VIDEO","medium":"IMAGE","change":"다른 장면"}},{"source":{"PLJ-02":{"caseId":"C5","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"},"PLJ-21":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},"PLJ-22":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C5","candidate":"K43","version":"V1","confirmed":true},"extra":{"supported":true,"integrated":true,"intimate":true}},"person":"U1","purpose":"REPORT","facts":"SAME","answers":{"kind":"SYNTHETIC","consent":false,"position":"POST","rightsCountry":"US","published":true,"description":"다른 답"}}]}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-23.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-23.md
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
"fake":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C3","candidate":"D1","type":"SYNTHETIC","formId":"Y1","fields":["medium","change","position","timeRange"]},
"manual":{"route":"GUIDANCE","write":false},
"direct":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C2","candidate":"N1","type":"NCII","formId":"R2","fields":["consent","kind","position"]},
"second":{"site":"META","service":"FACEBOOK","postId":"18","caseId":"C1","candidate":"K2","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"]},
"F1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C2","candidate":"N2","type":"NCII","formId":"F1","fields":["consent","kind","ageAtCreation"]},
"I1":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C3","candidate":"D4","type":"SYNTHETIC","formId":"I1","fields":["subject","relationship","position"]},
"I2":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C1","candidate":"K5","type":"IMPERSONATION","formId":"I2","fields":["profile","userName","capacity"]},
"R1":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C3","candidate":"D5","type":"SYNTHETIC","formId":"R1","fields":["region","violation","position"]},
"G1":{"formId":"G1","route":"GUIDANCE","write":false,"service":"GOOGLE_SEARCH"},
"G2":{"formId":"G2","route":"GUIDANCE","write":false,"service":"GOOGLE_SEARCH"},
"mixed":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","formId":"F2","fields":["displayName","profile","capacity"],"reasons":["IMPERSONATION","SYNTHETIC"],"selected":"IMPERSONATION"},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","formId":"F1","type":"SYNTHETIC","fields":["capacity","kind","consent","ageAtCreation"]},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","formId":"Y1","type":"SYNTHETIC","fields":["capacity","description","position","medium","change","timeRange"]},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","formId":"R2","type":"SYNTHETIC","fields":["capacity","kind","consent","description","position","rightsCountry","published"]}
}
```
