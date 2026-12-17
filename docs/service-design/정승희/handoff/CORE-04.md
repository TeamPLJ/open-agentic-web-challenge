# CORE-04　두 모델의 실제 결과 분리

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/match/dual/core-04/ · feat/core-04-d

## 구현 범위와 판정

lv와 ada는 같은 46.job에 대한 각 모델의 내부 응답이다. job과 value를 확인한 뒤 PASS, FAIL, ERROR를 구분해 lvFace와 adaFace 두 키로 20의 extra.result를 만든다. 다른 작업의 결과를 합치지 않는다.

PLJ-46에서 확인한 값과 extra의 가상 관측치를 사용한다. PLJ-20에서 점검할 항목은 result.lvFace, result.adaFace이다. 내부 검증 보고서를 외부 전송 본문에 덧붙이지 않는다. 실모델이 필요한 작업은 어댑터와 판정 로직까지만 독립 시험하며 실측 증거가 있어야 통합 완료다.

시연용 서로 다른 본인 사진 두 장 이상을 가정한다. SCRFD-10GF, LVFace-B, AdaFace R100을 분리한다. extra.storageDisabled=false이면 시작하지 않는다. PDQ 거리 31은 미확정이다. result는 lvFace, adaFace 두 키다. 둘 다 PASS면 일치, 둘 다 FAIL이면 제외, 서로 다르면 HOLD다. ERROR·누락·다른 값은 INVALID다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-46 | 플랫폼 서버의 대조 대상 연결 | site, job, localItem, localTemplate, version |
| extra | 별도 시험 입력과 사용자 답 | lv, ada |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-46": {
      "site": "YOUTUBE",
      "job": "J1",
      "localItem": "L51",
      "localTemplate": "DEMO_DUAL",
      "version": "V1"
    },
    "extra": {
      "lv": {
        "job": "J1",
        "value": "PASS"
      },
      "ada": {
        "job": "J1",
        "value": "FAIL"
      }
    }
  },
  "expected": {
    "lvFace": "PASS",
    "adaFace": "FAIL"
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
      "lv": {
        "job": "string",
        "value": "string"
      },
      "ada": {
        "job": "string",
        "value": "string"
      }
    }
  },
  "output": {
    "lvFace": "string",
    "adaFace": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 코어 검증 | 동일 후보의 두 모델 응답 |
| 전달 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 코어 검증 | 각 계산의 성공과 실패를 따로 기록 (result.lvFace, result.adaFace) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 동일 후보의 두 모델 응답 | 각 계산의 성공과 실패를 따로 기록 |
| 한 계산 결과 누락 | 공1은 실행 재현이다. 여기서는 두 계산 분기와 한쪽 실패를 확인한다. 구현을 받지 못하면 진행하지 않는다. |
| 통합 증빙 | 두 모델의 유효성·각 점수·실패를 분리한다. 실제 응답과 장표의 대응을 고정한다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"CORE-04","cases":[
{"name":"각 응답","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_DUAL","version":"V1"},"extra":{"lv":{"job":"J1","value":"PASS"},"ada":{"job":"J1","value":"FAIL"}}},"expected":{"lvFace":"PASS","adaFace":"FAIL"}},
{"name":"연산 실패","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_DUAL","version":"V1"},"extra":{"lv":{"job":"J1","value":"PASS"},"ada":{"job":"J1","value":"ERROR"}}},"expected":{"lvFace":"PASS","adaFace":"ERROR"}},
{"name":"작업 바뀜","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_DUAL","version":"V1"},"extra":{"lv":{"job":"J1","value":"PASS"},"ada":{"job":"J2","value":"PASS"}}},"expected":{"code":"INVALID"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py CORE-04.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py CORE-04.md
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
