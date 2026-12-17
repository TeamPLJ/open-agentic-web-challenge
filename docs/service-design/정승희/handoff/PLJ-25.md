# PLJ-25　지문·보호 등록 초안 만들기

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/local/drafts/ · feat/plj-25-registration

## 구현 범위와 판정

HASH는 08의 해제된 참조와 HASH 위임, submit_hash 계획을 사용한다. PROTECT는 08 대신 별도 09의 PROTECT 선택과 PROTECT 위임, enroll_protection 계획, FUTURE_DEMO만 허용한다. 04·11·12의 사건·출처·grant·한도와 43을 확인한다. extra.consent가 목적과 다르면 USER_DENIED, 위임 또는 출처가 다르면 INVALID로 write=false다. 성공은 kind, ref, requestId 세 필드뿐이다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

**번호 발급**　새 requestId가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedRequestId(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-08 | 사본 지문 만들기와 폐기 | caseId, kind, hashRef, discarded |
| PLJ-11 | 데스크의 조사 계획 만들기 | caseId, site, action, remaining |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | consent, issuedRequestId |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-08": {
      "caseId": "C2",
      "kind": "HASH",
      "hashRef": "HASH_DEMO",
      "discarded": true
    },
    "PLJ-11": {
      "caseId": "C2",
      "site": "META",
      "action": "submit_hash",
      "remaining": 6
    },
    "PLJ-12": {
      "caseId": "C2",
      "grant": "GH",
      "site": "META",
      "origin": "https://meta.example",
      "network": "meta_mock",
      "session": "SH",
      "account": "TEST",
      "remaining": 6
    },
    "PLJ-04": {
      "caseId": "C2",
      "grant": "GH",
      "sites": [
        "META",
        "REDDIT"
      ],
      "purposes": [
        "HASH",
        "STATUS"
      ],
      "active": true
    },
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "consent": "HASH",
      "issuedRequestId": "QH1"
    }
  },
  "expected": {
    "kind": "HASH",
    "ref": "HASH_DEMO",
    "requestId": "QH1"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-08": {
      "caseId": "string",
      "kind": "string",
      "hashRef": "string",
      "discarded": "boolean"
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
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "consent": "string",
      "issuedRequestId": "string"
    }
  },
  "output": {
    "kind": "string",
    "ref": "string",
    "requestId": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-26 목적지와 본문을 건별 승인 | 문서 참조 | 지문·보호 요청 · kind · ref · requestId를 각 위임과 비교합니다. |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 조건부 경로 | 해시 제출 또는 향후 보호 등록을 별도로 승인 |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 조건부 경로 | 지문 제출 또는 보호 등록 (kind, ref, requestId) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 가상 별칭 HASH_DEMO / 위임 GH · 연결 SH | 지문 초안 · 요청 QH1 |
| 과거 찾기에만 동의 | 목적별 동의 재확인 |
| YouTube에 사본 지문 제출 요청 | 미지원 요청 제외 |
| 예외 처리 | 과거 조회 위임이나 지원하지 않는 조합으로 쓰기 초안을 만들지 않는다. |
| 완료 기준 | Meta와 Reddit 지문 요청 번호가 다르고 보호 등록은 새 동의를 받는다. |
| 사본 제출과 보호 등록 분리 | 위임 GH는 Meta·Reddit의 HASH_DEMO에, GP는 YouTube의 FUTURE_DEMO에만 씁니다. Meta 보호는 GMP로 따로 요청합니다. Reddit 보호·YouTube 지문·사칭의 YouTube 보호는 승인 전에 중단합니다. |
| 정승희 · 두 모델 교차검증 | 향후 보호는 새 동의와 건별 승인을 받습니다. 시연 기준 2장 이상은 과거 대조 예시이며 보호 등록에 재사용하지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-25","cases":[
{"name":"정상 기준","input":{"PLJ-08":{"caseId":"C2","kind":"HASH","hashRef":"HASH_DEMO","discarded":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"consent":"HASH","issuedRequestId":"QH1"}},"expected":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH1"}},
{"name":"거절","input":{"PLJ-08":{"caseId":"C2","kind":"HASH","hashRef":"HASH_DEMO","discarded":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"consent":"NONE"}},"expected":{"code":"USER_DENIED","write":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-08":{"caseId":"C2","kind":"HASH","hashRef":"HASH_DEMO","discarded":true},"PLJ-11":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},"PLJ-12":{"caseId":"C2","grant":"OTHER","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"consent":"HASH"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-25.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-25.md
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
"protect":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP1"},
"redditHash":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QH2"},
"metaProtect":{"kind":"PROTECT","ref":"FUTURE_DEMO","requestId":"QP2"},
"queryFakeHash":{"kind":"HASH","ref":"HASH_DEMO","requestId":"QX1"},
"blocked":{"code":"USER_DENIED","write":false},
"bad":{"code":"INVALID","write":false}
}
```
