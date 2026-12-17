# PLJ-29　사이트 운영자의 처리 상태 변경

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/operator/ · feat/plj-29-transition

## 구현 범위와 판정

인증된 가상 운영자(operator=true)만 PENDING에서 RESOLVED, NEEDS_INFO, REJECTED 또는 NO_ACTION으로 바꾼다. 이전 접수 정보를 유지하고 code를 교체하며 revision을 1 올린다. NEEDS_INFO에는 extra.field의 항목 이름만, 거절에는 extra.reason의 사유 코드만 추가한다. 종료 상태를 뒤집거나 실제 삭제를 단정하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-27 | 모의 접수와 중복 요청 방지 | site, requestId, receiptId, code, revision, service, postId |
| extra | 별도 시험 입력과 사용자 답 | operator, transition |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-27": {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "PENDING",
      "revision": 1,
      "service": "FACEBOOK",
      "postId": "17"
    },
    "extra": {
      "operator": true,
      "transition": "RESOLVED"
    }
  },
  "expected": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "RESOLVED",
    "revision": 2,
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
    "PLJ-27": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "revision": "integer",
      "service": "string",
      "postId": "string"
    },
    "extra": {
      "operator": "boolean",
      "transition": "string"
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
| 전달 | PLJ-36 가상 사이트 상태 응답 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, revision, service, postId) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Q1 · 접수증 T1 · 대기 / 처리 완료로 변경 | 처리 완료 · RESOLVED |
| 운영자 권한이 없는 계정 | 상태 변경 거부 |
| 완료된 요청을 임의로 변경 | 이전 상태 유지 |
| 예외 처리 | 다른 계정이나 완료된 건의 임의 변경은 거절한다. |
| 완료 기준 | 대기 중인 건을 보완·거절·조치 없음·처리 완료로 각각 바꿀 수 있다. |
| 상태 변경 | Q1의 서비스와 글 번호는 변경하지 않습니다. 승인한 상태 전이만 순번을 1씩 올립니다. |
| 상태를 바꾸는 운영자 | 같은 요청마다 서버가 revision을 올립니다. 보완 시 요청 항목 이름, 거절 시 허용된 사유 코드를 기록합니다. 허용되지 않은 전이나 잘못된 보완 항목이면 이전 상태를 유지합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-29","cases":[
{"name":"정상 기준","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"extra":{"operator":true,"transition":"RESOLVED"}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":2,"service":"FACEBOOK","postId":"17"}},
{"name":"보완","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"extra":{"operator":true,"transition":"NEEDS_INFO","field":"capacity"}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"field":"capacity","service":"FACEBOOK","postId":"17"}},
{"name":"거절","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"extra":{"operator":true,"transition":"REJECTED","reason":"SCOPE"}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"REJECTED","revision":2,"reason":"SCOPE","service":"FACEBOOK","postId":"17"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"extra":{"operator":false,"transition":"RESOLVED"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-29.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-29.md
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
"need":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"field":"capacity","service":"FACEBOOK","postId":"17"},
"reject":{"site":"META","requestId":"Q1","receiptId":"T1","code":"REJECTED","revision":2,"reason":"SCOPE","service":"FACEBOOK","postId":"17"},
"untouched":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"service":"FACEBOOK","postId":"17"}
}
```
