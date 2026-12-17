# PLJ-38　사이트 보호 등록 해지

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/protection/ · feat/plj-38-cancel

## 구현 범위와 판정

27과 36이 같은 사이트·등록 번호인지 확인하고 35의 데스크 위임 종료와 분리한다. ownsRegistration=false이면 VERIFY_OWNER, 이미 disabled면 DONE이다. 활성 등록과 별도 CANCEL 권한, 새 12 세션이 일치할 때만 kind=CANCEL, ref=등록 번호, 새 requestId를 반환한다. 승인과 전송은 26과 13을 거친다. 해지 완료는 활성 상태 재조회로만 판단한다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

**번호 발급**　새 requestId가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedRequestId(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-27 | 모의 접수와 중복 요청 방지 | site, requestId, receiptId, code, registration, enabled, revision |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active, registration |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| PLJ-35 | 위임 철회와 종료 정리 | caseId, grant, active, localRefs, approvals |
| PLJ-36 | 가상 사이트 상태 응답 | site, requestId, receiptId, code, registration, enabled, revision |
| extra | 별도 시험 입력과 사용자 답 | ownsRegistration, enabled, issuedRequestId |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-27": {
      "site": "YOUTUBE",
      "requestId": "QP1",
      "receiptId": "TP1",
      "code": "RESOLVED",
      "registration": "Z1",
      "enabled": true,
      "revision": 1
    },
    "PLJ-04": {
      "caseId": "C3",
      "grant": "GC",
      "sites": [
        "YOUTUBE"
      ],
      "purposes": [
        "CANCEL"
      ],
      "active": true,
      "registration": "Z1"
    },
    "PLJ-12": {
      "caseId": "C3",
      "grant": "GC",
      "site": "YOUTUBE",
      "origin": "https://youtube.example",
      "network": "youtube_mock",
      "session": "SC",
      "account": "TEST",
      "remaining": 5
    },
    "PLJ-35": {
      "caseId": "C3",
      "grant": "GP",
      "active": false,
      "localRefs": 0,
      "approvals": 0
    },
    "PLJ-36": {
      "site": "YOUTUBE",
      "requestId": "QP1",
      "receiptId": "TP1",
      "code": "RESOLVED",
      "registration": "Z1",
      "enabled": true,
      "revision": 1
    },
    "extra": {
      "ownsRegistration": true,
      "enabled": true,
      "issuedRequestId": "QC1"
    }
  },
  "expected": {
    "kind": "CANCEL",
    "ref": "Z1",
    "requestId": "QC1"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-27": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "registration": "string",
      "enabled": "boolean",
      "revision": "integer"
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
      "active": "boolean",
      "registration": "string"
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
    "PLJ-35": {
      "caseId": "string",
      "grant": "string",
      "active": "boolean",
      "localRefs": "integer",
      "approvals": "integer"
    },
    "PLJ-36": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "registration": "string",
      "enabled": "boolean",
      "revision": "integer"
    },
    "extra": {
      "ownsRegistration": "boolean",
      "enabled": "boolean",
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
| 받음 | PLJ-26 목적지와 본문을 건별 승인 | 문서 참조 | 해지 요청 · 등록 Z1과 QC1에 한 번만 유효합니다. |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 조건부 경로 | 기존 등록 해지의 목적지와 본문만 승인 |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 조건부 경로 | 보호 해지 (kind, ref, requestId) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 응답 유실 · 쓰기 권한은 폐기하고 STATUS로 QC1만 재확인합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| YouTube · Z1 · 이전 위임 종료 / 위임 GC · 새 연결 SC | 해지 초안 · Z1 · 요청 QC1 |
| 다른 계정의 등록을 선택 | 소유권 확인 전 중지 |
| 이미 해지한 등록 | 추가 요청 없이 종료 |
| 예외 처리 | 해지 응답이 유실되면 조회만 하며 성공으로 처리하지 않는다. |
| 완료 기준 | 해지 전용 권한으로 검색이나 다른 등록을 건드리지 못한다. |
| 복원 뒤 해지 | 기존 조사 권한은 0입니다. 본인 등록과 활성 상태를 확인하고 새 해지 전용 동의 GC2로 QC1을 한 번만 승인합니다. |
| 해지 결과를 확인할 때 | 같은 탭의 GC 또는 복원 뒤 새로 받은 GC2는 Z1 해지 한 번에만 씁니다. 응답 유실 시 새 위임 GSQC1과 연결 SSQC1으로 QC1만 조회합니다. 등록·계정·번호가 일치하고 enabled=false일 때만 완료합니다. 확인 전에는 재발송도 알림도 없습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-38","cases":[
{"name":"정상 기준","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-35":{"caseId":"C3","grant":"GP","active":false,"localRefs":0,"approvals":0},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"extra":{"ownsRegistration":true,"enabled":true,"issuedRequestId":"QC1"}},"expected":{"kind":"CANCEL","ref":"Z1","requestId":"QC1"}},
{"name":"미소유","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-35":{"caseId":"C3","grant":"GP","active":false,"localRefs":0,"approvals":0},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"extra":{"ownsRegistration":false,"enabled":true}},"expected":{"write":false,"next":"VERIFY_OWNER"}},
{"name":"비활성","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-35":{"caseId":"C3","grant":"GP","active":false,"localRefs":0,"approvals":0},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"extra":{"ownsRegistration":true,"enabled":false}},"expected":{"write":false,"next":"DONE"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"OTHER"},"PLJ-12":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},"PLJ-35":{"caseId":"C3","grant":"GP","active":false,"localRefs":0,"approvals":0},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"extra":{"ownsRegistration":true,"enabled":true}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-38.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-38.md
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
"off":{"write":false,"next":"DONE"},
"blocked":{"write":false,"next":"VERIFY_OWNER"}
}
```
