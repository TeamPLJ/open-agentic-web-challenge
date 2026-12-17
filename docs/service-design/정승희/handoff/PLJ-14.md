# PLJ-14　가상 게시물과 계정 데이터 준비

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/fixtures/ · feat/plj-14-seed

## 구현 범위와 판정

권리 확인된 가상 fixture만 허용한다. 별칭이 43.fixture와 같고 mockAllowed=true면 기본 출력의 고정 시험 데이터를 만든다. 매번 새 목록으로 초기화하고 실패하면 INVALID와 빈 sites다. 같은 번호의 Facebook과 Instagram 글을 별개로 취급한다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","sites":[]}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | fixture |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "fixture": "demo"
    }
  },
  "expected": {
    "sites": [
      "META",
      "YOUTUBE",
      "REDDIT"
    ],
    "alias": "demo",
    "byService": {
      "FACEBOOK": [
        "17",
        "18",
        "19",
        "20"
      ],
      "INSTAGRAM": [
        "17"
      ],
      "YOUTUBE": [
        "51",
        "52"
      ],
      "REDDIT": [
        "17",
        "62"
      ]
    },
    "emptyAlias": "empty",
    "mockQueries": [
      "HASH_DEMO",
      "PAST_DEMO",
      "FUTURE_DEMO"
    ]
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "fixture": "string"
    }
  },
  "output": {
    "sites": [
      "string"
    ],
    "alias": "string",
    "byService": {
      "FACEBOOK": [
        "string"
      ],
      "INSTAGRAM": [
        "string"
      ],
      "YOUTUBE": [
        "string"
      ],
      "REDDIT": [
        "string"
      ]
    },
    "emptyAlias": "string",
    "mockQueries": [
      "string"
    ]
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-15 가상 Meta 조회 구현 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |
| 전달 | PLJ-16 가상 YouTube 조회 구현 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |
| 전달 | PLJ-17 가상 Reddit 조회 구현 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |
| 전달 | PLJ-27 모의 접수와 중복 요청 방지 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |
| 전달 | PLJ-45 공개 글·프로필의 단서 확인 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |
| 전달 | PLJ-46 플랫폼 서버의 대조 대상 연결 | 기본 입력 | 기본 시험 입력 (sites, alias, byService, emptyAlias, mockQueries) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 가상 자료만 허용 / demo · 빈 결과용 empty | 사이트 3곳 · 서비스별 글 목록 |
| 목록에 없는 자료 선택 | 자료 준비 중단 |
| 실계정 자료가 포함됨 | 실제 자료 제외 후 재확인 |
| 예외 처리 | 허용 기록이 없거나 실제 자료가 섞이면 세팅을 중단한다. |
| 완료 기준 | 없는 별명·같은 번호의 다른 서비스·여러 후보를 구분한다. |
| 시험마다 새 접수함 준비 | 빈 상태·기존 접수·저장 직후 응답 유실을 각기 초기화하고 시험 계정과 저장 수를 남깁니다. 앞 시험 결과가 남거나 실계정이 섞이면 초기화 전까지 중지합니다. |
| 정승희 · 두 모델 교차검증 | DEMO_DUAL는 플랫폼 내부 시험표입니다. YouTube에 가상 영상 51·52를 준비하고 권한과 사건을 매번 초기화합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-14","cases":[
{"name":"정상 기준","input":{"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"fixture":"demo"}},"expected":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]}},
{"name":"없는 자료","input":{"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"fixture":"other"}},"expected":{"code":"INVALID","sites":[]}},
{"name":"권리 없음","input":{"PLJ-43":{"fixture":"demo","mockAllowed":false,"realAllowed":false,"release":"HOLD"},"extra":{"fixture":"demo"}},"expected":{"code":"INVALID","sites":[]}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-14.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-14.md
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
"none":{"code":"INVALID","sites":[]}
}
```
