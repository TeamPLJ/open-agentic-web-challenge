# PLJ-07　화면 캡처에서 글자만 인계

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/intake/ · feat/plj-07-capture-text

## 구현 범위와 판정

SCREEN과 유효한 같은 사건의 위임이 있어야 한다. extra.confirmedText는 당사자가 최종 확인한 글자다. 공백을 정리하고 https://로 시작하면 URL과 url, 그 외는 ACCOUNT와 alias로 05와 같은 형태를 만든다. 거절·빈 답은 USER_DENIED, attempted=false다. 원본, 추출 중간값, 자동 추측을 보내지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-05 | 단서 입력과 경로 선택 | caseId, kind, localRef |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| extra | 별도 시험 입력과 사용자 답 | confirmedText |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-05": {
      "caseId": "C1",
      "kind": "SCREEN",
      "localRef": "L1"
    },
    "PLJ-04": {
      "caseId": "C1",
      "grant": "G1",
      "sites": [
        "META",
        "YOUTUBE",
        "REDDIT"
      ],
      "purposes": [
        "ACCOUNT",
        "PUBLIC",
        "REPORT",
        "STATUS"
      ],
      "active": true
    },
    "extra": {
      "confirmedText": "demo"
    }
  },
  "expected": {
    "caseId": "C1",
    "kind": "ACCOUNT",
    "alias": "demo"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-05": {
      "caseId": "string",
      "kind": "string",
      "localRef": "string"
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
    "extra": {
      "confirmedText": "string"
    }
  },
  "output": {
    "caseId": "string",
    "kind": "string",
    "alias": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 조건부 경로 | 캡처에서 읽고 당사자가 수정한 글자만 사용 |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 기기 안의 이미지 L1 / 위임 G1 · 확인한 글자 demo | 계정 별명 · demo |
| 글자를 읽지 못함 | 직접 입력 안내 |
| 인식한 이름을 수정 중 | 수정 전까지 검색 중지 |
| 예외 처리 | 읽지 못했거나 확인하지 않았다면 검색하지 않는다. |
| 완료 기준 | 오인식한 글자를 고친 뒤 확인한 값만 남는다. |
| 사용자가 고친 캡처 글자 | 계정명 demo는 검색으로, 확인한 주소는 kind=URL과 url을 붙여 주소 검사로 넘깁니다. 오인식·미확정·거절 시 중단하고 캡처와 중간값을 해제합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-07","cases":[
{"name":"정상 기준","input":{"PLJ-05":{"caseId":"C1","kind":"SCREEN","localRef":"L1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"confirmedText":"demo"}},"expected":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"}},
{"name":"주소 확인","input":{"PLJ-05":{"caseId":"C1","kind":"SCREEN","localRef":"L1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"confirmedText":"https://meta.example/facebook/17"}},"expected":{"caseId":"C1","kind":"URL","url":"https://meta.example/facebook/17"}},
{"name":"거절","input":{"PLJ-05":{"caseId":"C1","kind":"SCREEN","localRef":"L1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"confirmedText":""}},"expected":{"code":"USER_DENIED","attempted":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-07.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-07.md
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
"url":{"caseId":"C1","kind":"URL","url":"https://meta.example/facebook/17"},
"no":{"code":"USER_DENIED","attempted":false}
}
```
