# PLJ-42　공모전 제출물과 시연 인계

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

docs/demo/ · docs/plj-42-handover

## 구현 범위와 판정

41의 build를 유지한다. 미확인 항목, 자료 유출, 재전송, 권리 보류 중 하나라도 있으면 release=HOLD다. 제출에 필요한 실행 증거·공개 범위가 모두 확인되어야 팀 검토 단계로 넘긴다. 데모와 가상 예시만으로 공개하지 않는다. 이 작업이 게시·제출을 직접 수행하지 않는다.

선택 배열 extra.required가 있으면 제출한 자료명 배열 submissionEvidence와 비교해 빠진 이름만 원래 순서로 missing에 넣는다. 이 빌드는 HOLD 전용이다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-31 | 사건 카드와 경과 보고 | caseId, entries, deletionVerified |
| PLJ-39 | 개인정보와 권한 경계 검사 | leaks, routerChanged |
| PLJ-40 | 세 유형과 사건 복원 통합 시험 | caseId, writes, receipts, recovered, resends |
| PLJ-41 | 공모전 상호운용 7개 검사 | build, passed, pending |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | submissionEvidence |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-31": {
      "caseId": "C1",
      "entries": [
        {
          "site": "META",
          "requestId": "Q1",
          "receiptId": "T1",
          "code": "PENDING",
          "next": "STATUS",
          "revision": 1,
          "service": "FACEBOOK",
          "postId": "17"
        }
      ],
      "deletionVerified": false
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
    "PLJ-41": {
      "build": "demo1",
      "passed": 0,
      "pending": 7
    },
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "submissionEvidence": []
    }
  },
  "expected": {
    "build": "demo1",
    "release": "HOLD"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-31": {
      "caseId": "string",
      "entries": [
        {
          "site": "string",
          "requestId": "string",
          "receiptId": "string",
          "code": "string",
          "next": "string",
          "revision": "integer",
          "service": "string",
          "postId": "string"
        }
      ],
      "deletionVerified": "boolean"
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
    "PLJ-41": {
      "build": "string",
      "passed": "integer",
      "pending": "integer"
    },
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "submissionEvidence": [
        "분기 규칙 참조"
      ]
    }
  },
  "output": {
    "build": "string",
    "release": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | CORE-03 분리한 표본에서 선택한 버전 평가 | 코어 검증 | 분모와 오탐·누락·보류·오류별 건수 (release) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 배포본 demo1 · 공개 권한 및 제출 증거 미확인 | 제출 보류 · HOLD |
| 제출 목록을 확인하지 않음 | 제출 목록부터 대조 |
| 공개 권리와 필수 증거 확인 완료 | 팀에 제출 검토 요청 |
| 예외 처리 | 권리·키·접근·제출물 중 미확인이 있으면 공개를 보류한다. |
| 완료 기준 | 기술 결과와 제출물을 분리하고 영문 설명·실제 영상·화면·무료 접근을 확인한다. |
| 출품 자료 인계 | 공개 URL·네트워크 JSON·실행기·화면·설명·참가자 시연과 공개 YouTube 링크·캡처·영어 자료·심사 접근을 대조합니다. 미확인 권리·접근 불가·미완성 자료 또는 해당하는 Otari 항목 누락 시 HOLD를 유지합니다. |
| 박준 · 브라우저 특징 추출 | 브라우저 특징 추출의 가상 결과와 실제 실행 영상·출품 권리를 나눠 기록합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-42","cases":[
{"name":"정상 기준","input":{"PLJ-31":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","next":"STATUS","revision":1,"service":"FACEBOOK","postId":"17"}],"deletionVerified":false},"PLJ-39":{"leaks":0,"routerChanged":false},"PLJ-40":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0},"PLJ-41":{"build":"demo1","passed":0,"pending":7},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"submissionEvidence":[]}},"expected":{"build":"demo1","release":"HOLD"}},
{"name":"증거 없음","input":{"PLJ-31":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","next":"STATUS","revision":1,"service":"FACEBOOK","postId":"17"}],"deletionVerified":false},"PLJ-39":{"leaks":0,"routerChanged":false},"PLJ-40":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0},"PLJ-41":{"build":"demo1","passed":0,"pending":7},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"submissionEvidence":[],"required":["video","screenshots"]}},"expected":{"build":"demo1","release":"HOLD","missing":["video","screenshots"]}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-31":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","next":"STATUS","revision":1,"service":"FACEBOOK","postId":"17"}],"deletionVerified":false},"PLJ-39":{"leaks":0,"routerChanged":false},"PLJ-40":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0},"PLJ-41":{"build":"demo1","passed":0,"pending":7},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"submissionEvidence":"not-a-list"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-42.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-42.md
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
"missing":{"build":"demo1","release":"HOLD","missing":["video","screenshots"]}
}
```
