# PLJ-27　모의 접수와 중복 요청 방지

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/inbox/ · feat/plj-27-receipt

## 구현 범위와 판정

13의 정확한 허용 본문과 출처·도구·계정을 검사한다. 원장 키는 site, account, action, requestId다. extra.previous에 같은 키와 body, receipt가 있으면 기존 접수증을 반환하며 본문이 다르면 INVALID다. 같은 대상 처리 중이면 IN_PROGRESS다. 신고는 formId로 서비스를 결정해 14의 공개 글 번호를 확인하고 처음에 PENDING과 revision=1을 발급한다. 지문·등록·해지는 각각 별도로 기록한다. 저장 후 응답이 끊겨도 새 접수증을 발급하지 않는다.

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

extra.inProgress=true면 기존 번호의 동일 요청 검사를 먼저 하고, 다른 번호의 진행 중인 대상이면 접수증을 만들지 않는다. 가상 등록은 extra.registration으로 발급받은 등록 번호를 사용한다.

**번호 발급**　새 receiptId가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedReceiptId(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | postId, formId, category, requestId |
| PLJ-14 | 가상 게시물과 계정 데이터 준비 | sites, alias, byService, emptyAlias, mockQueries |
| extra | 별도 시험 입력과 사용자 답 | site, account, action, issuedReceiptId |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "postId": "17",
      "formId": "F2",
      "category": "IMPERSONATION",
      "requestId": "Q1"
    },
    "PLJ-14": {
      "sites": [
        "META",
        "YOUTUBE",
        "REDDIT"
      ],
      "alias": "demo",
      "byService": {
        "FACEBOOK": [
          "17",
          "18",
          "19",
          "20"
        ],
        "INSTAGRAM": [
          "17"
        ],
        "YOUTUBE": [
          "51",
          "52"
        ],
        "REDDIT": [
          "17",
          "62"
        ]
      },
      "emptyAlias": "empty",
      "mockQueries": [
        "HASH_DEMO",
        "PAST_DEMO",
        "FUTURE_DEMO"
      ]
    },
    "extra": {
      "site": "META",
      "account": "TEST",
      "action": "submit_report",
      "issuedReceiptId": "T1"
    }
  },
  "expected": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "PENDING",
    "revision": 1,
    "service": "FACEBOOK",
    "postId": "17"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-13": {
      "postId": "string",
      "formId": "string",
      "category": "string",
      "requestId": "string"
    },
    "PLJ-14": {
      "sites": [
        "string"
      ],
      "alias": "string",
      "byService": {
        "FACEBOOK": [
          "string"
        ],
        "INSTAGRAM": [
          "string"
        ],
        "YOUTUBE": [
          "string"
        ],
        "REDDIT": [
          "string"
        ]
      },
      "emptyAlias": "string",
      "mockQueries": [
        "string"
      ]
    },
    "extra": {
      "site": "string",
      "account": "string",
      "action": "string",
      "issuedReceiptId": "string"
    }
  },
  "output": {
    "site": "string",
    "requestId": "string",
    "receiptId": "string",
    "code": "string",
    "revision": "integer",
    "service": "string",
    "postId": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-13 도구 호출과 정보 제한 | 통합 접수 | C4 · F1 · 승인한 쓰기 (postId, formId, category, requestId) · C4 · Y1 · 승인한 쓰기 (postId, formId, category, requestId) · C4 · R2 · 승인한 쓰기 (postId, formId, category, requestId) |
| 전달 | PLJ-29 사이트 운영자의 처리 상태 변경 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, revision, service, postId) |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, revision, service, postId) |
| 전달 | PLJ-34 보호 등록 알림 수신 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, registration, enabled, revision) |
| 전달 | PLJ-36 가상 사이트 상태 응답 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, revision, service, postId) |
| 전달 | PLJ-38 사이트 보호 등록 해지 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, registration, enabled, revision) |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 통합 접수 | C4 · F1 · 접수증 수신 (site, service, postId, requestId, receiptId, code, revision) · C4 · Y1 · 접수증 수신 (site, service, postId, requestId, receiptId, code, revision) · C4 · R2 · 접수증 수신 (site, service, postId, requestId, receiptId, code, revision) |
| 전달 | PLJ-28 응답 유실과 중복 방지 | 문서 참조 | 응답 유실 · 접수증을 받지 못하면 결과를 미확인으로 두고 같은 요청을 다시 보내지 않습니다. |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | report_status · 원래 요청 번호 Q1로 가상 사이트의 처리 상태를 확인합니다. |
| 전달 | PLJ-23 서비스별 양식 9개와 지원 범위 | 문서 참조 | 서비스별 양식 확인 · 허용 목록에서 formId에 대응한 서비스와 실제 대상이 맞는지 확인합니다. |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | IN_PROGRESS · 새 접수증을 발급하지 않고 확인 안내로 연결합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| TEST 계정에서 글 17 신고 Q1 도착 | 접수증 T1 발급 · PENDING · 저장 1건 |
| 같은 계정·번호·본문이 동시에 도착 | 저장 1건 · 같은 T1 반환 |
| Q1에 다른 글이나 다른 계정을 사용 | INVALID · 추가 저장과 기존 접수증 반환 금지 |
| 다른 탭이 진행 중인 같은 건을 새 번호로 요청 | 진행 중이라고만 표시 · 추가 저장과 접수 번호 공유 없음 |
| 다른 글 18을 새 번호 Q2로 신고 | 별도 접수증 T2 발급 · Q1 기록 유지 |
| 첫 상태와 중복 | 저장하면 revision=1입니다. 신고 결과에는 formId에 맞는 service와 postId를 붙입니다. 다른 번호로 진행 중인 건을 요청하면 IN_PROGRESS만 반환합니다. |
| 같은 글 번호와 다른 서비스 | 접수처는 formId로 서비스를 확인해 사이트·사유·대상을 검증합니다. 계정·동작·요청 번호별 원본과 비교합니다. 진행 중인 같은 대상에 새 번호가 오면 IN_PROGRESS만 반환합니다. 기존 접수증은 숨깁니다. |
| C4 · 세 게시물 신고 | 한 사건의 별개 요청은 각각 접수합니다. 같은 번호·같은 본문에는 접수증을 추가하지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-27","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META","account":"TEST","action":"submit_report","issuedReceiptId":"T1"}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"}},
{"name":"기존 요청 확인","input":{"PLJ-13":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META","account":"TEST","action":"submit_report","previous":{"site":"META","account":"TEST","action":"submit_report","requestId":"Q1","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"receipt":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"}},"issuedReceiptId":"T1"}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"}},
{"name":"같은 번호 다른 내용","input":{"PLJ-13":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META","account":"TEST","action":"submit_report","previous":{"site":"META","account":"TEST","action":"submit_report","requestId":"Q1","body":{"postId":"18","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"receipt":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"}}}},"expected":{"code":"INVALID"}},
{"name":"이미 처리 중","input":{"PLJ-13":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META","account":"TEST","action":"submit_report","inProgress":true}},"expected":{"code":"IN_PROGRESS"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-27.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-27.md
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
"hash":{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","revision":1},
"protect":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},
"cancel":{"site":"YOUTUBE","requestId":"QC1","receiptId":"TC1","code":"RESOLVED","registration":"Z1","enabled":false,"revision":1},
"conflict":{"code":"INVALID"},
"direct":{"site":"REDDIT","requestId":"QN1","receiptId":"TN1","code":"PENDING","revision":1,"service":"REDDIT","postId":"62"},
"second":{"site":"META","requestId":"Q2","receiptId":"T2","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"18"},
"fake":{"site":"YOUTUBE","requestId":"QD1","receiptId":"TD1","code":"PENDING","revision":1,"service":"YOUTUBE","postId":"51"},
"metaProtect":{"site":"META","requestId":"QP2","receiptId":"TP2","registration":"Z2","enabled":true,"code":"RESOLVED","revision":1},
"progress":{"code":"IN_PROGRESS"},
"saved":{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1},
"queryFakeHash":{"site":"META","requestId":"QX1","receiptId":"TX1","code":"PENDING","revision":1},
"I2":{"site":"META","requestId":"QDI2","receiptId":"TI2","code":"PENDING","revision":1,"service":"INSTAGRAM","postId":"17"},
"absent":{"code":"NOT_FOUND"},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1},
"multiY1Ready":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","requestId":"Q42","receiptId":"T42","code":"PENDING","revision":1},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1}
}
```
