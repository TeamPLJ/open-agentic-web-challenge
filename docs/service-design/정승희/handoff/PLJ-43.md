# PLJ-43　개발 전 사용 권한과 공개 범위 점검

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

docs/rights/ · docs/plj-43-data-scope

## 구현 범위와 판정

listed=demo이고 kind=SYNTHETIC_FIXTURE인 자료만 fixture=demo와 mockAllowed=true를 부여한다. 그 외는 blocked다. 실제 사진·모델 소스·가중치·평가 데이터의 사용 허가와 공개 허가는 별도 근거가 있어야 한다. 이 시험에서는 항상 realAllowed=false, release=HOLD다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"mockAllowed":false,"realAllowed":false,"release":"HOLD"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| extra | 별도 시험 입력과 사용자 답 | listed, kind |

### 기준 입력과 출력

```json
{
  "input": {
    "extra": {
      "listed": "demo",
      "kind": "SYNTHETIC_FIXTURE"
    }
  },
  "expected": {
    "fixture": "demo",
    "mockAllowed": true,
    "realAllowed": false,
    "release": "HOLD"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "extra": {
      "listed": "string",
      "kind": "string"
    }
  },
  "output": {
    "fixture": "string",
    "mockAllowed": "boolean",
    "realAllowed": "boolean",
    "release": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-08 사본 지문 만들기와 폐기 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-10 사이트와 기능 목록 선언 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-14 가상 게시물과 계정 데이터 준비 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-25 지문·보호 등록 초안 만들기 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-39 개인정보와 권한 경계 검사 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-42 공모전 제출물과 시연 인계 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-44 기기에서 기준 자료 준비와 해제 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 기본 입력 | 기본 시험 입력 (fixture, mockAllowed, realAllowed, release) |
| 전달 | CORE-01 선정 구현을 고정해 한 건 재현 | 코어 검증 | 허용된 시험 입력 하나 |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 허용 목록의 demo / 합성 예시 · 실제 자료 제외 | 시험만 허용 · 공개 보류 |
| 허용 목록에 없는 자료 | 사용 근거부터 확인 |
| 실제 사진으로 대체 | 실제 자료 사용 중지 |
| 예외 처리 | 출처·이용·재배포가 불명확하면 해당 자료와 공개를 보류한다. |
| 완료 기준 | 모델·사진 권리가 미확인이어도 허용한 합성 자료로만 작업할 수 있다. |
| 공개할 수 있는 범위 | 출처·버전·허가·표시 조건과 공개 제외 목록을 대조합니다. 무시 설정뿐 아니라 추적 파일과 커밋 이력도 봅니다. 사진·식별값·키·무단 모델이 포함되거나 재배포 조건이 불명이면 공개를 멈춥니다. |
| 정승희 · 두 모델 교차검증 | SCRFD-10GF·LVFace-B·AdaFace R100의 소스·가중치·시험 자료마다 이용과 공개 권리를 구분합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-43","cases":[
{"name":"정상 기준","input":{"extra":{"listed":"demo","kind":"SYNTHETIC_FIXTURE"}},"expected":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"}},
{"name":"실자료 금지","input":{"extra":{"listed":"demo","kind":"REAL"}},"expected":{"mockAllowed":false,"realAllowed":false,"release":"HOLD"}},
{"name":"목록 밖","input":{"extra":{"listed":"unlisted","kind":"SYNTHETIC_FIXTURE"}},"expected":{"mockAllowed":false,"realAllowed":false,"release":"HOLD"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-43.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-43.md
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
"blocked":{"mockAllowed":false,"realAllowed":false,"release":"HOLD"}
}
```
