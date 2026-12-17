# PLJ-15　가상 Meta 조회 구현

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/meta/ · feat/plj-15-profile

## 구현 범위와 판정

META 서버의 공개 계정 검색이다. originSite와 service를 확인한다. 13.alias가 14.alias와 같으면 해당 서비스의 posts를 순서대로 반환하고 빈 결과는 NO_MATCH다. publicLookup=false 또는 가상 장애면 LOOKUP_FAILED다. 다른 서비스 결과와 섞지 않는다. 과거 대조는 별도 경로다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | alias |
| PLJ-14 | 가상 게시물과 계정 데이터 준비 | sites, alias, byService, emptyAlias, mockQueries |
| extra | 별도 시험 입력과 사용자 답 | originSite, service, publicLookup |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "alias": "demo"
    },
    "PLJ-14": {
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
    },
    "extra": {
      "originSite": "META",
      "service": "FACEBOOK",
      "publicLookup": true
    }
  },
  "expected": {
    "site": "META",
    "service": "FACEBOOK",
    "code": "MATCH",
    "posts": [
      "17",
      "18",
      "19",
      "20"
    ]
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-13": {
      "alias": "string"
    },
    "PLJ-14": {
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
    },
    "extra": {
      "originSite": "string",
      "service": "string",
      "publicLookup": "boolean"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "code": "string",
    "posts": [
      "string"
    ]
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-18 출처별 후보 통합과 중복 제거 | 기본 입력 | 기본 시험 입력 (site, service, code, posts) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 별명 demo / Facebook 글 17~20 | 글 4건 · 17 · 18 · 19 · 20 |
| Facebook 조회 중 오류 | 조회 실패 · 재확인 |
| 별명 empty 검색 | 일치 없음 · NO_MATCH |
| 예외 처리 | 읽기 실패를 후보 0건으로 바꾸지 않는다. |
| 완료 기준 | Facebook에서 4건을 받고 빈 별명에는 NO_MATCH가 나온다. |
| Meta 도구 | 공개 계정·글, 신고·조회, 지문, 사칭·합성 보호와 해지, 조건부 과거 대조를 시험합니다. 다른 서비스의 같은 번호를 합치지 않습니다. |
| Meta에서 같은 번호 17 두 건 | Facebook의 F2와 Instagram의 I2는 요청과 후보를 각각 분리합니다. 같은 번호만으로 합치거나 다른 서비스에 접수하지 않습니다. |
| 박준 · 브라우저 특징 추출 |  Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-15","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"alias":"demo"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"originSite":"META","service":"FACEBOOK","publicLookup":true}},"expected":{"site":"META","service":"FACEBOOK","code":"MATCH","posts":["17","18","19","20"]}},
{"name":"검색 결과 없음","input":{"PLJ-13":{"alias":"empty"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"originSite":"META","service":"FACEBOOK","publicLookup":true}},"expected":{"site":"META","code":"NO_MATCH"}},
{"name":"조회 불가","input":{"PLJ-13":{"alias":"demo"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"originSite":"META","service":"FACEBOOK","publicLookup":false}},"expected":{"site":"META","code":"LOOKUP_FAILED"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-13":{"alias":"demo"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"originSite":"UNKNOWN","service":"FACEBOOK","publicLookup":true}},"expected":{"code":"INVALID","write":false}},
{"name":"서비스 구분","input":{"PLJ-13":{"alias":"demo"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"originSite":"META","service":"INSTAGRAM","publicLookup":true}},"expected":{"site":"META","service":"INSTAGRAM","code":"MATCH","posts":["17"]}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-15.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-15.md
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
"none":{"site":"META","code":"NO_MATCH"},
"failed":{"site":"META","code":"LOOKUP_FAILED"},
"insta":{"site":"META","service":"INSTAGRAM","code":"MATCH","posts":["17"]}
}
```
