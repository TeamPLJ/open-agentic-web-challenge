# PLJ-28　응답 유실과 중복 방지

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/recovery/ · feat/plj-28-lost-reply

## 구현 범위와 판정

13의 시도 기록과 26의 승인에서 site와 requestId를 대조한다. 26.approved, 26.once, 13.attempted가 모두 true여야 한다. extra.response=null이면 저장 여부를 추측하지 않고 site·requestId·code=UNKNOWN_OUTCOME만 반환한다. 응답이 있으면 같은 번호와 출처를 확인한 뒤 그 응답을 전달한다. 원래 승인과 번호를 재사용해 쓰지 않는다.

13은 전송 시도 기록이다. attempted=true, requestId와 26.body.requestId, site 일치를 검증한다. 본문을 받은 경로에서는 전체 본문을 대조한다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | site, requestId, attempted, remaining |
| PLJ-26 | 목적지와 본문을 건별 승인 | caseId, grant, site, origin, account, session, network, action, body, once, approved, version |
| extra | 별도 시험 입력과 사용자 답 | response |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "site": "META",
      "requestId": "Q1",
      "attempted": true,
      "remaining": 3
    },
    "PLJ-26": {
      "caseId": "C1",
      "grant": "G1",
      "site": "META",
      "origin": "https://meta.example",
      "account": "TEST",
      "session": "S1",
      "network": "meta_mock",
      "action": "submit_report",
      "body": {
        "postId": "17",
        "formId": "F2",
        "category": "IMPERSONATION",
        "requestId": "Q1"
      },
      "once": true,
      "approved": true,
      "version": "V1"
    },
    "extra": {
      "response": null
    }
  },
  "expected": {
    "site": "META",
    "requestId": "Q1",
    "code": "UNKNOWN_OUTCOME"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-13": {
      "site": "string",
      "requestId": "string",
      "attempted": "boolean",
      "remaining": "integer"
    },
    "PLJ-26": {
      "caseId": "string",
      "grant": "string",
      "site": "string",
      "origin": "string",
      "account": "string",
      "session": "string",
      "network": "string",
      "action": "string",
      "body": {
        "postId": "string",
        "formId": "string",
        "category": "string",
        "requestId": "string"
      },
      "once": "boolean",
      "approved": "boolean",
      "version": "string"
    },
    "extra": {
      "response": "null"
    }
  },
  "output": {
    "site": "string",
    "requestId": "string",
    "code": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-27 모의 접수와 중복 요청 방지 | 문서 참조 | 응답 유실 · 접수증을 받지 못하면 결과를 미확인으로 두고 같은 요청을 다시 보내지 않습니다. |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 기본 입력 | 기본 시험 입력 (site, requestId, code) |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 기본 입력 | 기본 시험 입력 (site, requestId, code) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 조건부 경로 | 응답 유실 시 기존 번호 조회만 허용 |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta · 요청 Q1 / 전송 1회 · 응답 없음 | 결과 불명 · Q1 보존 |
| 승인만 받고 전송하지 않음 | 승인만 한 건은 제외 |
| 유효한 접수증 T1을 받음 | 받은 접수증 검증 |
| 예외 처리 | 원래 번호가 없으면 재발송 없이 확인 방법만 보여 준다. |
| 완료 기준 | 승인만 받은 건은 결과 불명으로 만들지 않고 실제 시도만 조회한다. |
| 시도 후 연결이 끊김 | 시도한 QH2 또는 QC1을 사이트와 함께 보존하고 상태 조회만 엽니다. 번호를 바꾼 재신고도 막습니다. 시도 기록이 없으면 결과 불명으로 만들지 않습니다. 기존 접수증도 삭제하지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-28","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"site":"META","requestId":"Q1","attempted":true,"remaining":3},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"response":null}},"expected":{"site":"META","requestId":"Q1","code":"UNKNOWN_OUTCOME"}},
{"name":"정상 응답","input":{"PLJ-13":{"site":"META","requestId":"Q1","attempted":true,"remaining":3},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"response":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"}}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-13":{"site":"META","requestId":"OTHER","attempted":true,"remaining":3},"PLJ-26":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","account":"TEST","session":"S1","network":"meta_mock","action":"submit_report","body":{"postId":"17","formId":"F2","category":"IMPERSONATION","requestId":"Q1"},"once":true,"approved":true,"version":"V1"},"extra":{"response":null}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-28.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-28.md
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
"hashLost":{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME"},
"cancelLost":{"site":"YOUTUBE","requestId":"QC1","code":"UNKNOWN_OUTCOME"},
"enrollLost":{"site":"YOUTUBE","requestId":"QP1","code":"UNKNOWN_OUTCOME"}
}
```
