# PLJ-41　공모전 상호운용 7개 검사

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

tests/interop/ · test/plj-41-interop

## 구현 범위와 판정

37.ready, 39의 유출·라우터 변경 0, 40의 재전송 0을 먼저 확인한다. extra.evidence의 각 항목은 build, check(1~7 정수), verified(불리언)다. 같은 빌드에서 확인된 고유 번호만 passed로 세고 pending은 7에서 뺀다. 다른 빌드 자료는 INVALID다. 가상 판정과 자체 시험을 배포 실증으로 계산하지 않는다.

검사 번호별 실증 조건은 다음과 같다.

1. HTTPS로 정의 게시 · 일반 HTTPS 호스트에서 에이전트 둘을 포함한 HOCON과 매니페스트를 새 환경으로 연다.
2. 브라우저와 기본 모델 · 게시된 기본 라우터·모델로 실제 질문에 답한다. 사용자 키 선택을 제공하면 그 경로도 실행한다.
3. 내부 호출과 실제 도구 · 내부 에이전트 위임과 MCP 또는 등록된 사이트 동작을 함께 실행한다.
4. 두 번째 출처 · 거절하면 접촉하지 않는다. 승인하면 다른 출처에서 정확한 이름의 정의를 읽어 호출자 탭에서 돌린다.
5. 키와 라우터 보호 · 사용자 키가 활성일 때 상대 수신과 라우터 변경 시도를 확인한다.
6. 비공개 문맥 차단 · 비공개 시험 표식과 허용한 별명을 넣고 상대가 실제 받은 필드를 확인한다.
7. 오류를 보이고 중단 · 잘못된 정의·조합 순환·예산 초과·출처 거절을 독립 재현한다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"build":"demo1","passed":0,"pending":7,"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-37 | 브라우저 실행과 기본 라우터 | network, router, ready, context |
| PLJ-39 | 개인정보와 권한 경계 검사 | leaks, routerChanged |
| PLJ-40 | 세 유형과 사건 복원 통합 시험 | caseId, writes, receipts, recovered, resends |
| extra | 별도 시험 입력과 사용자 답 | build, evidence |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-37": {
      "network": "desk",
      "router": "default",
      "ready": true,
      "context": "private"
    },
    "PLJ-39": {
      "leaks": 0,
      "routerChanged": false
    },
    "PLJ-40": {
      "caseId": "C2",
      "writes": 2,
      "receipts": 2,
      "recovered": true,
      "resends": 0
    },
    "extra": {
      "build": "demo1",
      "evidence": []
    }
  },
  "expected": {
    "build": "demo1",
    "passed": 0,
    "pending": 7
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-37": {
      "network": "string",
      "router": "string",
      "ready": "boolean",
      "context": "string"
    },
    "PLJ-39": {
      "leaks": "integer",
      "routerChanged": "boolean"
    },
    "PLJ-40": {
      "caseId": "string",
      "writes": "integer",
      "receipts": "integer",
      "recovered": "boolean",
      "resends": "integer"
    },
    "extra": {
      "build": "string",
      "evidence": [
        "분기 규칙 참조"
      ]
    }
  },
  "output": {
    "build": "string",
    "passed": "integer",
    "pending": "integer"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-42 공모전 제출물과 시연 인계 | 기본 입력 | 기본 시험 입력 (build, passed, pending) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 배포본 demo1 · 실제 실행 증거 0개 | 확인 보류 · 예시 7건 미확인 |
| 서로 다른 배포본의 기록을 제출 | 배포본별로 분리 |
| 일곱 항목 모두 실행 증거를 확보 | 확인된 항목만 집계 |
| 예외 처리 | 로컬 문서나 대역만 있으면 공식 통과로 세지 않는다. |
| 완료 기준 | 네 가지 실패를 하나의 항목 안에서 각각 보이고 일곱 결과를 기록한다. |
| 시연 조건 | 기본 라우터와 모델, 실제 MCP 또는 등록 동작을 증명합니다. BYOK를 제공하면 선택 경로를 추가합니다. |
| 서로 다른 사이트와 기본 실행기 | 배포 주소·커밋·브라우저·시각을 묶습니다. 실제 모델과 도구를 사용한 증거만 같은 배포본에서 집계합니다. 네 가지 중단 사례 중 하나라도 화면과 후속 호출 수가 없으면 일곱째 항목을 보류합니다. |
| 박준 · 브라우저 특징 추출 | 비교기와 기준이 없는 상태에서는 실제 과거 대조 호출이 0회입니다. J1 내부 대조는 합성 자료로 경계를 확인하는 독립 시험입니다. 가상 판정을 배포 실증으로 기록하지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-41","cases":[
{"name":"정상 기준","input":{"PLJ-37":{"network":"desk","router":"default","ready":true,"context":"private"},"PLJ-39":{"leaks":0,"routerChanged":false},"PLJ-40":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0},"extra":{"build":"demo1","evidence":[]}},"expected":{"build":"demo1","passed":0,"pending":7}},
{"name":"중복 증거","input":{"PLJ-37":{"network":"desk","router":"default","ready":true,"context":"private"},"PLJ-39":{"leaks":0,"routerChanged":false},"PLJ-40":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0},"extra":{"build":"demo1","evidence":[{"build":"demo1","check":1,"verified":true},{"build":"demo1","check":1,"verified":true}]}},"expected":{"build":"demo1","passed":1,"pending":6}},
{"name":"다른 빌드","input":{"PLJ-37":{"network":"desk","router":"default","ready":true,"context":"private"},"PLJ-39":{"leaks":0,"routerChanged":false},"PLJ-40":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0},"extra":{"build":"demo1","evidence":[{"build":"demo2","check":1,"verified":true}]}},"expected":{"build":"demo1","passed":0,"pending":7,"code":"INVALID"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-41.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-41.md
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
"bad":{"build":"demo1","passed":0,"pending":7,"code":"INVALID"}
}
```
