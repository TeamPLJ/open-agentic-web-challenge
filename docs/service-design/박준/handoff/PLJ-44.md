# PLJ-44　기기에서 기준 자료 준비와 해제

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/local/references/ · feat/plj-44-references

## 구현 범위와 판정

09의 PAST, 04의 유효한 FACE_PAST 위임과 같은 caseId, 43.mockAllowed, faceConsent와 fixtureOnly를 검사한다. 아래 코어의 사진 수·방향 조건을 충족하면 PAST_DEMO 별칭만 만든다. 조건 미달은 caseId와 review=HOLD다. 기기 원본은 항상 해제하며 실제 특징값을 전송하지 않는다.

directions는 front·left·right 중 중복 없는 문자열 배열이다. 성공·실패에서 실제 얼굴과 특징값은 남기지 않는다.

front 한 장이 필수다. left와 right를 각각 한 장까지 더한다. 얼굴 수가 하나일 때만 AuraFace 추출 상태를 확인한다. 비교기와 판정 기준 미비로 실제 과거 대조 계획은 0건이다. result는 faceDescriptor(키 status만), comparatorReady=false, criteriaReady=false다. status가 ok, no_face, unmeasured 중 하나면 선택 여부와 무관하게 HOLD다. 그 밖은 INVALID다. 강제 MATCH는 절대 허용하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"caseId":"C3","review":"HOLD"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-09 | 과거 찾기와 향후 보호 선택 | caseId, kind |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | faceConsent, fixtureOnly, directions |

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
    "PLJ-09": {
      "caseId": "C3",
      "kind": "PAST"
    },
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "faceConsent": true,
      "fixtureOnly": true,
      "directions": [
        "front"
      ]
    }
  },
  "expected": {
    "caseId": "C3",
    "kind": "PAST",
    "query": "PAST_DEMO",
    "discarded": true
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
    "PLJ-09": {
      "caseId": "string",
      "kind": "string"
    },
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "faceConsent": "boolean",
      "fixtureOnly": "boolean",
      "directions": [
        "string"
      ]
    }
  },
  "output": {
    "caseId": "string",
    "kind": "string",
    "query": "string",
    "discarded": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-35 위임 철회와 종료 정리 | 기본 입력 | 기본 시험 입력 (caseId, kind, query, discarded) |
| 전달 | CORE-04 여러 얼굴과 측정 실패 구별 | 코어 검증 | 얼굴 없음 · 하나 · 여럿 · 측정 불가 |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) · REDDIT · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 정면 우선 1~3장 · FACE_PAST 동의 | 가상 별칭 PAST_DEMO 준비 후 기기 원본 해제 |
| 여러 얼굴 또는 정면 누락 | HOLD · 도구 호출 0회 |
| 동의 거절·철회 | 임시 자료 폐기 · 조회 중단 |
| 탭 종료 또는 위임 철회 | 기기의 파생값과 이전 승인을 폐기합니다. |
| 가상 자료 범위 밖 | 실자료 전송 금지 |
| 박준 · 브라우저 특징 추출 | 비교기와 기준이 없는 상태에서는 실제 과거 대조 호출이 0회입니다. J1 내부 대조는 합성 자료로 경계를 확인하는 독립 시험입니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-44","cases":[
{"name":"정상 기준","input":{"PLJ-04":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-09":{"caseId":"C3","kind":"PAST"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"faceConsent":true,"fixtureOnly":true,"directions":["front"]}},"expected":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true}},
{"name":"동의 거절","input":{"PLJ-04":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-09":{"caseId":"C3","kind":"PAST"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"faceConsent":false,"fixtureOnly":true,"directions":["front"]}},"expected":{"caseId":"C3","review":"HOLD"}},
{"name":"방향 없음","input":{"PLJ-04":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-09":{"caseId":"C3","kind":"PAST"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"faceConsent":true,"fixtureOnly":true,"directions":[]}},"expected":{"caseId":"C3","review":"HOLD"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-44.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-44.md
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
"blocked":{"caseId":"C3","review":"HOLD"},
"pastFacebook":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true},
"pastInstagram":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true},
"pastYoutube":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true},
"pastReddit":{"caseId":"C3","kind":"PAST","query":"PAST_DEMO","discarded":true}
}
```
