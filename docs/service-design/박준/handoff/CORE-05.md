# CORE-05　등록과 후보 사이의 비교 구현

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/match/browser/core-05/ · feat/core-05-p

## 구현 범위와 판정

등록과 후보의 역할·번호가 다르고 둘 다 발급한 FACE 특징이며 차원이 같은 양의 정수인지 확인한다. 성공해도 실제 비교기와 기준이 없으므로 comparatorReady=false를 유지한다. 다른 특징이나 같은 자료를 비교하면 INVALID다.

PLJ-46에서 확인한 값과 extra의 가상 관측치를 사용한다. PLJ-20에서 점검할 항목은 result.comparatorReady이다. 내부 검증 보고서를 외부 전송 본문에 덧붙이지 않는다. 실모델이 필요한 작업은 어댑터와 판정 로직까지만 독립 시험하며 실측 증거가 있어야 통합 완료다.

front 한 장이 필수다. left와 right를 각각 한 장까지 더한다. 얼굴 수가 하나일 때만 AuraFace 추출 상태를 확인한다. 비교기와 판정 기준 미비로 실제 과거 대조 계획은 0건이다. result는 faceDescriptor(키 status만), comparatorReady=false, criteriaReady=false다. status가 ok, no_face, unmeasured 중 하나면 선택 여부와 무관하게 HOLD다. 그 밖은 INVALID다. 강제 MATCH는 절대 허용하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-46 | 플랫폼 서버의 대조 대상 연결 | site, job, localItem, localTemplate, version |
| extra | 별도 시험 입력과 사용자 답 | refId, candidateId, refKind, candidateKind, refDim, candidateDim |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-46": {
      "site": "YOUTUBE",
      "job": "J1",
      "localItem": "L51",
      "localTemplate": "DEMO_AURA",
      "version": "V1"
    },
    "extra": {
      "refId": "A",
      "candidateId": "B",
      "refKind": "FACE",
      "candidateKind": "FACE",
      "refDim": 64,
      "candidateDim": 64
    }
  },
  "expected": {
    "comparatorReady": false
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
      "refId": "string",
      "candidateId": "string",
      "refKind": "string",
      "candidateKind": "string",
      "refDim": "integer",
      "candidateDim": "integer"
    }
  },
  "output": {
    "comparatorReady": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 코어 검증 | 등록과 후보의 서로 다른 특징 묶음 |
| 전달 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 코어 검증 | 플랫폼 안에서 비교 가능한 쌍만 계산 (result.comparatorReady) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 등록과 후보의 서로 다른 특징 묶음 | 플랫폼 안에서 비교 가능한 쌍만 계산 |
| 지문을 얼굴 특징으로 대입 | 현재 02의 범위에 없는 새 비교 작업이다. 사본 지문과 얼굴 점수를 서로 대신 쓰지 않는다. |
| 통합 증빙 | 등록과 후보 식별값을 분리하고 비교 가능한 쌍의 점수를 계산한다. 등록 장수와 유효성에 따른 처리를 검증한다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"CORE-05","cases":[
{"name":"역할 구별","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"extra":{"refId":"A","candidateId":"B","refKind":"FACE","candidateKind":"FACE","refDim":64,"candidateDim":64}},"expected":{"comparatorReady":false}},
{"name":"같은 값","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"extra":{"refId":"A","candidateId":"A","refKind":"FACE","candidateKind":"FACE","refDim":64,"candidateDim":64}},"expected":{"code":"INVALID"}},
{"name":"지문 오용","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"extra":{"refId":"A","candidateId":"B","refKind":"HASH","candidateKind":"FACE","refDim":64,"candidateDim":64}},"expected":{"code":"INVALID"}}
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
