# PLJ-08　사본 지문 만들기와 폐기

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/local/copy/ · feat/plj-08-hash-ref

## 구현 범위와 판정

COPY의 localRef를 기기 안에서만 쓰고 동일 사건의 HASH 위임, 가상 자료 권리, hasCopy·consent·nonConsent가 모두 true일 때만 HASH_DEMO를 만든다. 거절하면 USER_DENIED다. 성공·실패 모두 임시 자료를 해제하고 discarded=true로 표시한다. 실제 지문과 특징 추출은 이 시험 범위 밖이다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-05 | 단서 입력과 경로 선택 | caseId, kind, localRef |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | hasCopy, consent, nonConsent |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-05": {
      "caseId": "C2",
      "kind": "COPY",
      "localRef": "L2"
    },
    "PLJ-04": {
      "caseId": "C2",
      "grant": "GH",
      "sites": [
        "META",
        "REDDIT"
      ],
      "purposes": [
        "HASH",
        "STATUS"
      ],
      "active": true
    },
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "hasCopy": true,
      "consent": true,
      "nonConsent": true
    }
  },
  "expected": {
    "caseId": "C2",
    "kind": "HASH",
    "hashRef": "HASH_DEMO",
    "discarded": true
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
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "hasCopy": "boolean",
      "consent": "boolean",
      "nonConsent": "boolean"
    }
  },
  "output": {
    "caseId": "string",
    "kind": "string",
    "hashRef": "string",
    "discarded": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-25 지문·보호 등록 초안 만들기 | 기본 입력 | 기본 시험 입력 (caseId, kind, hashRef, discarded) |
| 전달 | CORE-06 PDQ 선행 분기 경계 재현 | 코어 검증 | 거리 30 · 31 · 32 |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 사건 C2 · 기기 자료 L2 / 위임 GH · 가상 자료만 | 가상 지문 · HASH_DEMO |
| 사본이나 사용 동의가 없음 | 지문 제출 중지 |
| 사본 읽기에 실패 | 임시 자료 해제 |
| 예외 처리 | 읽기 실패나 동의 철회 시 임시 자료를 버리고 제출을 막는다. |
| 완료 기준 | 기기 내 사본을 해제하고 합성 시험용 별칭만 전달한다. |
| 합성물 사본과 지문 목적 GX | 사건 C3의 L3도 탭 안에서 해제합니다. 두 사이트에 허용한 가상 별칭만 씁니다. 지문 처리 거절 시 원본 폐기 후 이미 아는 위치로 안내합니다. |
| 정승희 · 두 모델 교차검증 | 내부 PDQ 선행 검사와 사본 지문 제출은 다릅니다. 거리 31의 경계는 미확인입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-08","cases":[
{"name":"정상 기준","input":{"PLJ-05":{"caseId":"C2","kind":"COPY","localRef":"L2"},"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"hasCopy":true,"consent":true,"nonConsent":true}},"expected":{"caseId":"C2","kind":"HASH","hashRef":"HASH_DEMO","discarded":true}},
{"name":"처리 거절","input":{"PLJ-05":{"caseId":"C2","kind":"COPY","localRef":"L2"},"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"hasCopy":true,"consent":false,"nonConsent":true}},"expected":{"code":"USER_DENIED","discarded":true}},
{"name":"사본 없음","input":{"PLJ-05":{"caseId":"C2","kind":"COPY","localRef":"L2"},"PLJ-04":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"hasCopy":false,"consent":true,"nonConsent":true}},"expected":{"code":"USER_DENIED","discarded":true}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-05":{"caseId":"C2","kind":"COPY","localRef":"L2"},"PLJ-04":{"caseId":"OTHER","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"hasCopy":true,"consent":true,"nonConsent":true}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-08.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-08.md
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
"copyFake":{"caseId":"C3","kind":"HASH","hashRef":"HASH_DEMO","discarded":true},
"no":{"code":"USER_DENIED","discarded":true}
}
```
