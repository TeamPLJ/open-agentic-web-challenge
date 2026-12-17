# PLJ-30　처리 현황과 접수 여부 조회

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/recovery/ · feat/plj-30-status

## 구현 범위와 판정

28의 원래 번호가 04.requestIds 안에 있고 STATUS 전용의 새 위임, 일치하는 11·12와 recheck=true가 있어야 한다. 남은 한도가 없거나 추가 조회 이력이 불명이면 OVER_BUDGET, 거절은 USER_DENIED로 attempted=false를 반환한다. 성공은 requestId 하나다. 추가 시도는 같은 탭에서 이력이 있고 새 동의를 받은 조회 실패 한 번만 허용한다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

## 복원 조회의 허용 범위

report_status는 원래 사이트 하나와 STATUS 목적 하나로 새로 위임한다. requestIds는 공백 없는 문자열을 담은 비어 있지 않은 배열이어야 한다. 목록 누락·빈 목록·번호 불일치·출처 혼합·목적 혼합이면 INVALID다. 04는 agree=true인 STATUS 단독 발급에 이 조건을 적용한다. 30은 28의 원래 번호를 검사한다. 13은 30의 결과를 그대로 받은 extra.body.requestId를 전송 직전에 다시 대조하고 실패 시 attempted=false를 반환한다. 복원 파일에서 권한이나 한도를 복구하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-28 | 응답 유실과 중복 방지 | site, requestId, code |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, requestIds, active |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| PLJ-11 | 데스크의 조사 계획 만들기 | caseId, site, action, remaining |
| extra | 별도 시험 입력과 사용자 답 | recheck |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-28": {
      "site": "META",
      "requestId": "Q1",
      "code": "UNKNOWN_OUTCOME"
    },
    "PLJ-04": {
      "caseId": "C1",
      "grant": "GSQ1",
      "sites": [
        "META"
      ],
      "purposes": [
        "STATUS"
      ],
      "requestIds": [
        "Q1"
      ],
      "active": true
    },
    "PLJ-12": {
      "caseId": "C1",
      "grant": "GSQ1",
      "site": "META",
      "origin": "https://meta.example",
      "network": "meta_mock",
      "session": "SSQ1",
      "account": "TEST",
      "remaining": 1
    },
    "PLJ-11": {
      "caseId": "C1",
      "site": "META",
      "action": "report_status",
      "remaining": 1
    },
    "extra": {
      "recheck": true
    }
  },
  "expected": {
    "requestId": "Q1"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-28": {
      "site": "string",
      "requestId": "string",
      "code": "string"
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
      "requestIds": [
        "string"
      ],
      "active": "boolean"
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
    "PLJ-11": {
      "caseId": "string",
      "site": "string",
      "action": "string",
      "remaining": "integer"
    },
    "extra": {
      "recheck": "boolean"
    }
  },
  "output": {
    "requestId": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-28 응답 유실과 중복 방지 | 조건부 경로 | 응답 유실 시 기존 번호 조회만 허용 |
| 받음 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 조건부 경로 | 새 탭에서 기존 번호만 복원 |
| 받음 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | report_status · 조회 동의를 확인한 뒤 요청 번호 Q1 하나로 접수 여부를 묻습니다. |
| 받음 | PLJ-27 모의 접수와 중복 요청 방지 | 문서 참조 | report_status · 원래 요청 번호 Q1로 가상 사이트의 처리 상태를 확인합니다. |
| 받음 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 조회 요청 · 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| 받음 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 조회 요청 · 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| 받음 | PLJ-38 사이트 보호 등록 해지 | 문서 참조 | 응답 유실 · 쓰기 권한은 폐기하고 STATUS로 QC1만 재확인합니다. |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 기본 입력 | 기본 시험 입력 (requestId) |
| 전달 | PLJ-36 가상 사이트 상태 응답 | 조건부 경로 | 소유자와 새 읽기 권한 확인 |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 문서 참조 | 출처 세션 · 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| 전달 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 문서 참조 | 복원한 요청 · 기존 사이트·요청 번호만 읽고 계정과 새 조회 권한은 별도로 다시 확인합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta · Q1 / 새 위임 GSQ1 · 계정 TEST | 조회 본문 · 요청 번호 Q1 |
| 원래 요청 번호가 없음 | 새 번호 없이 안내 |
| 조회 권한 만료 | 새 연결과 동의 요청 |
| 예외 처리 | 번호 누락·세션 만료·재승인 실패 시 조회를 중단한다. |
| 완료 기준 | 재개 뒤 이전 번호로 조회하고 전송 횟수는 늘리지 않는다. |
| 이력을 알 수 없는 새 탭 | 기존 번호는 새 조회 동의로 1회 읽습니다. 조회 장애 후 시도 이력이 불명확하면 추가 시도 0회입니다. |
| 기존 번호를 다시 확인 | 복원한 사이트·번호와 새 로그인·조회 전용 위임을 대조합니다. 외부 본문은 requestId 한 항목입니다. 결과를 확인할 수 없을 때 자동 요청은 0회입니다. 읽기 장애와 미사용 이력을 확인하고 다시 동의받은 경우만 1회 더 읽습니다. 이력이 불명이면 추가 시도 0회입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-30","cases":[
{"name":"정상 기준","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q1"],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"requestId":"Q1"}},
{"name":"조회 거부","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q1"],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":false}},"expected":{"code":"USER_DENIED","attempted":false}},
{"name":"조회 소진","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q1"],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":0},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"code":"OVER_BUDGET","attempted":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-28":{"site":"META","requestId":"NOT_OWNED","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q1"],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"code":"INVALID","write":false}},
{"name":"조회 범위 · 누락","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"code":"INVALID","write":false}},
{"name":"조회 범위 · 빈 목록","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":[],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"code":"INVALID","write":false}},
{"name":"조회 범위 · 빈 번호","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":[" "],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"code":"INVALID","write":false}},
{"name":"조회 범위 · 다른 번호","input":{"PLJ-28":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"},"PLJ-04":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q9"],"active":true},"PLJ-12":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},"PLJ-11":{"caseId":"C1","site":"META","action":"report_status","remaining":1},"extra":{"recheck":true}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-30.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-30.md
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
"readMeta":{"requestId":"QH1"},
"readReddit":{"requestId":"QH2"},
"readEnroll":{"requestId":"QP1"},
"readCancel":{"requestId":"QC1"},
"readFirst":{"requestId":"Q1"},
"blocked":{"code":"USER_DENIED","attempted":false},
"noHistory":{"code":"OVER_BUDGET","attempted":false}
}
```
