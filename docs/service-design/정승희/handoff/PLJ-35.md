# PLJ-35　위임 철회와 종료 정리

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/consent/ · feat/plj-35-revoke

## 구현 범위와 판정

revoke=true인 04의 위임만 철회한다. 같은 사건의 44 참조와 해당 위임에 연결된 임시 작업·승인을 해제하고 active=false, localRefs=0, approvals=0을 반환한다. 기존 신고 접수증과 장기 보호 등록은 별개다. 다른 위임, 다른 사건을 지우지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-44 | 기기에서 기준 자료 준비와 해제 | caseId, kind, query, discarded |
| extra | 별도 시험 입력과 사용자 답 | revoke |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-04": {
      "caseId": "C3",
      "grant": "GD",
      "sites": [
        "YOUTUBE"
      ],
      "purposes": [
        "FACE_PAST",
        "PUBLIC",
        "REPORT",
        "STATUS"
      ],
      "active": true
    },
    "PLJ-44": {
      "caseId": "C3",
      "kind": "PAST",
      "query": "PAST_DEMO",
      "discarded": true
    },
    "extra": {
      "revoke": true
    }
  },
  "expected": {
    "caseId": "C3",
    "grant": "GD",
    "active": false,
    "localRefs": 0,
    "approvals": 0
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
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
    "PLJ-44": {
      "caseId": "string",
      "kind": "string",
      "query": "string",
      "discarded": "boolean"
    },
    "extra": {
      "revoke": "boolean"
    }
  },
  "output": {
    "caseId": "string",
    "grant": "string",
    "active": "boolean",
    "localRefs": "integer",
    "approvals": "integer"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | CORE-05 서버 보관 없이 대조 가능한지 시험 | 코어 검증 | 종료·철회 뒤 잔류 0건 (localRefs) |
| 전달 | PLJ-38 사이트 보호 등록 해지 | 기본 입력 | 기본 시험 입력 (caseId, grant, active, localRefs, approvals) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 중단 | 위임을 철회한 경로 중단 |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 전달 | PLJ-04 목적별 동의와 위임 범위 관리 | 문서 참조 | 위임 · 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| 전달 | PLJ-34 보호 등록 알림 수신 | 문서 참조 | 알림 단서 · 보호 등록이 유효할 때 새 게시물 알림을 다음 확인으로 잇는다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 사건 C3 · 위임 GD / 과거 대조용 임시 참조 | 위임 종료 · 참조·승인 0건 |
| 기존 위임을 유지함 | 이전 상태 유지 |
| 다른 사건의 위임을 선택 | 다른 사건은 유지 |
| 예외 처리 | 철회 전에 시도한 쓰기는 취소된 것으로 표시하지 않는다. |
| 완료 기준 | 철회 도중 도착한 후보·알림을 무시하고 이전 접수 번호는 구별한다. |
| 보호 동의 철회 | GP 종료 시 데스크의 승인·임시 참조·알림 수신을 없앱니다. 사이트 해지는 별도 동의입니다. 철회 후 GP나 SP로 등록 해지 및 새 조사를 할 수 없습니다. |
| 정승희 · 두 모델 교차검증 | 기기 참조와 DEMO_DUAL에 연결된 임시 작업을 해제합니다. 장기 등록의 해지 여부는 별도로 확인합니다. |
| C4 · 세 게시물 신고 | 철회한 목적의 공통 답을 지우고 해당 초안과 승인도 폐기합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-35","cases":[
{"name":"정상 기준","input":{"PLJ-04":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-44":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true},"extra":{"revoke":true}},"expected":{"caseId":"C3","grant":"GD","active":false,"localRefs":0,"approvals":0}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-04":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-44":{"caseId":"OTHER","kind":"PAST","query":"PAST_DEMO","discarded":true},"extra":{"revoke":true}},"expected":{"code":"INVALID","write":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-04":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-44":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true},"extra":{"revoke":false}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-35.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-35.md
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
"protect":{"caseId":"C3","grant":"GP","active":false,"localRefs":0,"approvals":0},
"multiF1Revoke":{"caseId":"C4","grant":"G41","active":false,"localRefs":0,"approvals":0},
"multiY1Revoke":{"caseId":"C4","grant":"G42","active":false,"localRefs":0,"approvals":0},
"multiR2Revoke":{"caseId":"C4","grant":"G43","active":false,"localRefs":0,"approvals":0}
}
```
