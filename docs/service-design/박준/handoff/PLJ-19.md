# PLJ-19　실패 분류와 다음 행동 선택

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/errors/ · feat/plj-19-errors

## 구현 범위와 판정

11과 12가 가리키는 현재 사건·출처를 대조한다. ORIGIN_DENIED는 alternative=true일 때만 REPLAN, 아니면 STOP이다. OVER_BUDGET은 PARTIAL, INVALID·CYCLE은 STOP, UNKNOWN_OUTCOME은 STATUS_ONLY, NOT_FOUND는 CHECK_MAIL로 연결한다. LOOKUP_FAILED는 같은 탭의 이력, 추가 동의, 남은 한도와 재시도 0회를 모두 확인한 경우에만 RETRY_ONCE다. HOLD는 GUIDANCE로 돌리고 자동 재호출하지 않는다.

오류 값은 PLJ-12.code로 정규화한다. extra.historyKnown, extra.freshConsent, extra.retryCount는 선택 입력이다. 이력 미확인 시 ASSIST다. IN_PROGRESS는 CHECK_ON_SITE다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","next":"STOP"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-12 | 다른 출처의 에이전트 열기 | site, code |
| PLJ-11 | 데스크의 조사 계획 만들기 | caseId, site, action, remaining |
| extra | 별도 시험 입력과 사용자 답 | alternative |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-12": {
      "site": "META",
      "code": "ORIGIN_DENIED"
    },
    "PLJ-11": {
      "caseId": "C1",
      "site": "META",
      "action": "lookup_profile",
      "remaining": 6
    },
    "extra": {
      "alternative": true
    }
  },
  "expected": {
    "caseId": "C1",
    "site": "META",
    "code": "ORIGIN_DENIED",
    "next": "REPLAN"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-12": {
      "site": "string",
      "code": "string"
    },
    "PLJ-11": {
      "caseId": "string",
      "site": "string",
      "action": "string",
      "remaining": "integer"
    },
    "extra": {
      "alternative": "boolean"
    }
  },
  "output": {
    "caseId": "string",
    "site": "string",
    "code": "string",
    "next": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-11 데스크의 조사 계획 만들기 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) · REDDIT · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) |
| 받음 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (site, review) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (site, review) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (site, review) · REDDIT · 비교기 미준비 · 대조 호출 없음 (site, review) |
| 받음 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 조건부 경로 | 보류·오류 시 위치 없이 안내 |
| 받음 | PLJ-26 목적지와 본문을 건별 승인 | 문서 참조 | USER_DENIED · 사용자가 거절한 요청은 실행 목록에서 뺍니다. |
| 받음 | PLJ-27 모의 접수와 중복 요청 방지 | 문서 참조 | IN_PROGRESS · 새 접수증을 발급하지 않고 확인 안내로 연결합니다. |
| 받음 | PLJ-15 가상 Meta 조회 구현 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-16 가상 YouTube 조회 구현 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-17 가상 Reddit 조회 구현 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-18 출처별 후보 통합과 중복 제거 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-25 지문·보호 등록 초안 만들기 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-28 응답 유실과 중복 방지 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-36 가상 사이트 상태 응답 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 받음 | PLJ-45 공개 글·프로필의 단서 확인 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 재검토 | 재계획 가능하고 잔여 한도가 있을 때만 |
| 전달 | PLJ-05 단서 입력과 경로 선택 | 문서 참조 | 단서 · 가진 자료에 따라 가능한 수단을 제시한다. |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 조회 요청 · 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | CHECK_ON_SITE · 이미 진행 중인 경우 기존 카드에 확인 방법만 표시합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| ORIGIN_DENIED / 다른 허용 경로 있음 | 계획 변경 · REPLAN |
| 출처 거절 대신 응답 유실 | 오류 종류별로 처리 |
| 대체할 사이트가 없음 | 부분 결과와 이유 보고 |
| 예외 처리 | 차단된 출처를 다시 접촉하거나 같은 쓰기를 재시도하지 않는다. |
| 완료 기준 | 동의 거절과 처리 결과 불명이 서로 다른 다음 행동을 만든다. |
| 진행 중인 대상 | IN_PROGRESS는 기존 건 확인을 안내합니다. 새 접수나 응답 유실로 기록하지 않습니다. INVALID는 해당 연결을 중단합니다. |
| 출처 거절 또는 조회 실패 | 거절 코드는 PLJ-12, C1은 PLJ-11의 탭 내부 계획에서 읽습니다. 조회 장애는 미사용 이력 확인과 새 동의 후 1회만 재시도합니다. 이력 불명은 추가 0회입니다. 두 번째 실패는 해당 경로 제외 후 재계획합니다. 접수 여부도 불명이면 확인 메일·직접 지원으로 끝내고 쓰기를 반복하지 않습니다. |
| 박준 · 브라우저 특징 추출 | 비교기 없는 상태에서 선택 여부와 관계없이 위치는 0건입니다. 보류와 처리 오류를 일치 없음으로 기록하지 않습니다. |
| PLJ-20에서 review=HOLD | 위치를 만들지 않고 다른 단서를 안내합니다. 재신고나 자동 재조회는 0회입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-19","cases":[
{"name":"정상 기준","input":{"PLJ-12":{"site":"META","code":"ORIGIN_DENIED"},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"extra":{"alternative":true}},"expected":{"caseId":"C1","site":"META","code":"ORIGIN_DENIED","next":"REPLAN"}},
{"name":"잘못된 정의","input":{"PLJ-12":{"site":"META","code":"INVALID"},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"extra":{"alternative":true}},"expected":{"code":"INVALID","next":"STOP"}},
{"name":"유실","input":{"PLJ-12":{"site":"META","code":"UNKNOWN_OUTCOME"},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"extra":{"alternative":true}},"expected":{"code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}},
{"name":"추가 이력 불명","input":{"PLJ-12":{"site":"META","code":"LOOKUP_FAILED"},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"extra":{"alternative":true}},"expected":{"code":"LOOKUP_FAILED","next":"ASSIST"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-19.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-19.md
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
"budget":{"code":"OVER_BUDGET","next":"PARTIAL"},
"bad":{"code":"INVALID","next":"STOP"},
"unknown":{"code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"},
"retry":{"code":"LOOKUP_FAILED","next":"RETRY_ONCE"},
"spent":{"code":"LOOKUP_FAILED","next":"REPLAN"},
"absent":{"code":"NOT_FOUND","next":"CHECK_MAIL"},
"stop":{"code":"UNKNOWN_OUTCOME","next":"ASSIST"},
"loop":{"code":"CYCLE","next":"STOP"},
"progress":{"code":"IN_PROGRESS","next":"CHECK_ON_SITE"},
"noHistory":{"code":"LOOKUP_FAILED","next":"ASSIST"},
"reviewHold":{"review":"HOLD","next":"GUIDANCE"},
"pastFacebook":{"caseId":"C3","site":"META","review":"HOLD","next":"GUIDANCE"},
"pastInstagram":{"caseId":"C3","site":"META","review":"HOLD","next":"GUIDANCE"},
"pastYoutube":{"caseId":"C3","site":"YOUTUBE","review":"HOLD","next":"GUIDANCE"},
"pastReddit":{"caseId":"C3","site":"REDDIT","review":"HOLD","next":"GUIDANCE"}
}
```
