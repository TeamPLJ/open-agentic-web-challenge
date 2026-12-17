# CORE-05　재검사 함수와 판정 기준 대조

**이성빈 · 세 방향 비교 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/match/views/core-05/ · feat/core-05-g

## 구현 범위와 판정

46의 내부 작업에 속한 첫 판정 first가 keep 또는 out이면 second=false로 끝낸다. hold이면 같은 내용의 다른 크기를 재검사한다. sameDigest와 resampled가 true이고 retry가 keep 또는 out일 때만 그 결과를 채택한다. 그 외의 재검사 실패는 hold와 second=true로 유지한다. 이 두 필드만 20의 extra.result에 넣는다.

PLJ-46에서 확인한 값과 extra의 가상 관측치를 사용한다. PLJ-20에서 점검할 항목은 result.status, result.second이다. 내부 검증 보고서를 외부 전송 본문에 덧붙이지 않는다. 실모델이 필요한 작업은 어댑터와 판정 로직까지만 독립 시험하며 실측 증거가 있어야 통합 완료다.

front, left, right를 순서와 무관하게 정확히 한 번씩 받는다. 두 장 또는 방향 중복은 보류한다. YuNet과 KP-RPE ViT-B + DFA를 가정한다. result는 status와 불리언 second 두 키다. keep은 일치, hold는 보류, out은 제외다. second는 재검사 시도 표시다. 1은 true가 아니다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-46 | 플랫폼 서버의 대조 대상 연결 | site, job, localItem, localTemplate, version |
| extra | 별도 시험 입력과 사용자 답 | first, retry, sameDigest, resampled |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-46": {
      "site": "YOUTUBE",
      "job": "J1",
      "localItem": "L51",
      "localTemplate": "DEMO_3V",
      "version": "V1"
    },
    "extra": {
      "first": "hold",
      "retry": "keep",
      "sameDigest": true,
      "resampled": true
    }
  },
  "expected": {
    "status": "keep",
    "second": true
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-46": {
      "site": "string",
      "job": "string",
      "localItem": "string",
      "localTemplate": "string",
      "version": "string"
    },
    "extra": {
      "first": "string",
      "retry": "string",
      "sameDigest": "boolean",
      "resampled": "boolean"
    }
  },
  "output": {
    "status": "string",
    "second": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 코어 검증 | 같은 후보의 다른 크기와 같은 내용 식별값 |
| 전달 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 코어 검증 | status와 second 분리 (result.status, result.second) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 같은 후보의 다른 크기와 같은 내용 식별값 | status와 second 분리 |
| 재검사에 첫 벡터 재사용 | 재검사 자료가 없거나 재사용된 경우를 포함한다. PLJ-20의 반환 형식 검사와 구분한다. |
| 통합 증빙 | 같은 사진의 다른 크기만 재검사에 쓰고 조정용 입력에서 보류 구간과 second의 의미를 확인한다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"CORE-05","cases":[
{"name":"재검사","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_3V","version":"V1"},"extra":{"first":"hold","retry":"keep","sameDigest":true,"resampled":true}},"expected":{"status":"keep","second":true}},
{"name":"첫 판정","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_3V","version":"V1"},"extra":{"first":"out","retry":"keep","sameDigest":true,"resampled":true}},"expected":{"status":"out","second":false}},
{"name":"원 벡터 재사용","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_3V","version":"V1"},"extra":{"first":"hold","retry":"keep","sameDigest":true,"resampled":false}},"expected":{"status":"hold","second":true}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py CORE-05.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py CORE-05.md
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
