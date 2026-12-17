# PLJ-09　과거 찾기와 향후 보호 선택

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/intake/ · feat/plj-09-protection

## 구현 범위와 판정

05와 02의 사건이 같아야 한다. extra.choice가 PAST면 과거 찾기, PROTECT면 별도 향후 보호, STOP이면 둘 다 중단한다. 한 선택으로 두 가지를 실행하지 않는다. caseId와 kind만 반환하고 위임은 04에서 새로 검사한다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-05 | 단서 입력과 경로 선택 | caseId, kind |
| PLJ-02 | 피해 유형·대상·지역 확인 | caseId, type, region, subject |
| extra | 별도 시험 입력과 사용자 답 | choice |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-05": {
      "caseId": "C3",
      "kind": "NONE"
    },
    "PLJ-02": {
      "caseId": "C3",
      "type": "SYNTHETIC",
      "region": "KR",
      "subject": "SELF_ADULT"
    },
    "extra": {
      "choice": "PAST"
    }
  },
  "expected": {
    "caseId": "C3",
    "kind": "PAST"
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
      "kind": "string"
    },
    "PLJ-02": {
      "caseId": "string",
      "type": "string",
      "region": "string",
      "subject": "string"
    },
    "extra": {
      "choice": "string"
    }
  },
  "output": {
    "caseId": "string",
    "kind": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 찾기 선택 · 이미 올라간 글과 앞으로 올라올 글의 처리를 분리한다. |
| 전달 | PLJ-44 기기에서 기준 자료 준비와 해제 | 기본 입력 | 기본 시험 입력 (caseId, kind) |
| 전달 | PLJ-04 목적별 동의와 위임 범위 관리 | 문서 참조 | 위임 · 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 계정·사본 없음 / 딥페이크·합성물 | 과거 찾기 · PAST |
| 추가 조사를 원하지 않음 | 현재 기록만 남기기 |
| 과거 찾기를 거절하고 향후 보호만 선택 | 향후 보호를 따로 제안 |
| 예외 처리 | 보호를 거절해도 기존 사건과 접수 번호를 보존한다. |
| 완료 기준 | 후보 0건이나 선택 0건이어도 등록을 거절할 수 있다. |
| 후보 전부 보류 | 향후 보호만 별도로 선택할 수 있습니다. 사칭은 Meta, 합성물은 Meta·YouTube입니다. 거절하면 원래 사건을 보존하고 등록 0회입니다. |
| 박준 · 브라우저 특징 추출 | 정면 한 장을 먼저 받고 옆얼굴은 두 장까지 선택합니다. 브라우저에서 analyze(files)의 models와 photos[]를 읽습니다. 얼굴 수가 하나인지 별도로 확인합니다. 거절 시 향후 보호에 자동 등록하지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-09","cases":[
{"name":"정상 기준","input":{"PLJ-05":{"caseId":"C3","kind":"NONE"},"PLJ-02":{"caseId":"C3","type":"SYNTHETIC","region":"KR","subject":"SELF_ADULT"},"extra":{"choice":"PAST"}},"expected":{"caseId":"C3","kind":"PAST"}},
{"name":"향후 보호","input":{"PLJ-05":{"caseId":"C3","kind":"NONE"},"PLJ-02":{"caseId":"C3","type":"SYNTHETIC","region":"KR","subject":"SELF_ADULT"},"extra":{"choice":"PROTECT"}},"expected":{"caseId":"C3","kind":"PROTECT"}},
{"name":"선택 중단","input":{"PLJ-05":{"caseId":"C3","kind":"NONE"},"PLJ-02":{"caseId":"C3","type":"SYNTHETIC","region":"KR","subject":"SELF_ADULT"},"extra":{"choice":"STOP"}},"expected":{"caseId":"C3","kind":"STOP"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-05":{"caseId":"OTHER","kind":"NONE"},"PLJ-02":{"caseId":"C3","type":"SYNTHETIC","region":"KR","subject":"SELF_ADULT"},"extra":{"choice":"PAST"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-09.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-09.md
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
"protect":{"caseId":"C3","kind":"PROTECT"},
"no":{"caseId":"C3","kind":"STOP"}
}
```
