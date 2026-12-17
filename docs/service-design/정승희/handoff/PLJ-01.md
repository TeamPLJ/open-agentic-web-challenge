# PLJ-01　사건 시작과 재개

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/intake/ · feat/plj-01-entry

## 구현 범위와 판정

extra.entry의 NEW와 RESTORE만 허용하고 선택한 문자열을 그대로 돌려준다. 새 사건의 번호는 02가 만든다. 재개는 32에서 파일을 검증할 때까지 사용자 답, 승인, 호출 한도, 로그인 상태를 복원하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| extra | 별도 시험 입력과 사용자 답 | entry |

### 기준 입력과 출력

```json
{
  "input": {
    "extra": {
      "entry": "NEW"
    }
  },
  "expected": {
    "entry": "NEW"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "extra": {
      "entry": "string"
    }
  },
  "output": {
    "entry": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 문서 참조 | 접수 경로 · 처음 상담하는 사람과 진행 상황을 보러 온 사람을 구분한다. |
| 전달 | PLJ-02 피해 유형·대상·지역 확인 | 기본 입력 | 기본 시험 입력 (entry) |
| 전달 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 문서 참조 | 사건 파일 · 이전의 모든 요청 번호를 선택 저장하고 다시 연다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 사용자가 처음 방문해 새 상담을 선택 | 신규 접수 · NEW |
| 경로를 고르지 않음 | 선택 화면 유지 |
| 저장한 사건을 선택 | 저장 파일 검사로 이동 |
| 예외 처리 | 손상 파일이면 새 사건을 만들지 않고 선택을 다시 받는다. |
| 완료 기준 | 복원 선택 시 새 사건 수가 늘지 않는다. |
| 이전 사건 열기 | 저장 파일에서 사건과 사이트별 요청 번호만 읽습니다. 철회한 권한·승인·쿠키는 복원하지 않고 새로 동의받습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-01","cases":[
{"name":"정상 기준","input":{"extra":{"entry":"NEW"}},"expected":{"entry":"NEW"}},
{"name":"기존 파일로 재개","input":{"extra":{"entry":"RESTORE"}},"expected":{"entry":"RESTORE"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"extra":{"entry":"AUTO"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-01.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-01.md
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
"resume":{"entry":"RESTORE"}
}
```
