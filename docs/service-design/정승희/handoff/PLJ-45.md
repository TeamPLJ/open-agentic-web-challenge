# PLJ-45　공개 글·프로필의 단서 확인

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/posts/ · feat/plj-45-public-post

## 구현 범위와 판정

13.service와 postId를 14.byService에서 확인하고 extra.site를 대조한다. 가상 게시물 표에서 현재 공개된 signal과 version만 읽는다. extra.publicRecord가 주어지면 같은 서비스·글인지 검증하고 그 값을 우선한다. 이름 일치만으로 사칭을 확정하지 않는다. 본문·개인정보는 제외한다.

기본 및 다른 경로 출력의 site, service, postId를 공개 기록 표의 복합 키로 쓴다. 공개 기록이 없는 위치는 INVALID다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | service, postId |
| PLJ-14 | 가상 게시물과 계정 데이터 준비 | sites, alias, byService, emptyAlias, mockQueries |
| extra | 별도 시험 입력과 사용자 답 | site |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "service": "FACEBOOK",
      "postId": "17"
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
      "site": "META"
    }
  },
  "expected": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "signal": "FALSE_BIO",
    "version": "V1"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-13": {
      "service": "string",
      "postId": "string"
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
      "site": "string"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "postId": "string",
    "signal": "string",
    "version": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-13 도구 호출과 정보 제한 | 통합 접수 | C4 · F1 · 공개 글 조회 (service, postId) · C4 · Y1 · 공개 글 조회 (service, postId) · C4 · R2 · 공개 글 조회 (service, postId) |
| 전달 | PLJ-21 세 유형별 근거와 후보 연결 | 기본 입력 | 기본 시험 입력 (site, service, postId, signal, version) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 기본 입력 | 기본 시험 입력 (site, service, postId, signal, version) |
| 전달 | PLJ-21 세 유형별 근거와 후보 연결 | 통합 접수 | C4 · F1 · 버전과 변경 근거 확인 (site, service, postId, signal, version) · C4 · Y1 · 버전과 변경 근거 확인 (site, service, postId, signal, version) · C4 · R2 · 버전과 변경 근거 확인 (site, service, postId, signal, version) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · F1 · 공개 근거 확인 (site, service, postId, signal, version) · C4 · Y1 · 공개 근거 확인 (site, service, postId, signal, version) · C4 · R2 · 공개 근거 확인 (site, service, postId, signal, version) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Facebook 글 17 / Meta · 글 17 · V1 | 허위 소개 · FALSE_BIO |
| 다른 서비스의 글 17을 받음 | 다른 글의 정보 제외 |
| 이전 버전의 글이 도착 | 검증 전까지 보류 |
| 예외 처리 | 허용 밖 필드·이전 버전·다른 글은 확인 후보로 만들지 않는다. |
| 완료 기준 | 이름뿐인 경우와 서로 다른 사칭 정황 두 건을 구분한다. |
| 공개 위치 재확인 | FACEBOOK 17·18, REDDIT 62, YOUTUBE 51을 각각 service와 postId로 조회한 뒤 현재 버전을 비교합니다. 같은 번호라도 다른 서비스이거나 버전이 바뀌면 이전 확인과 승인을 폐기합니다. |
| C4 | 공개 정보로 게시물 버전을 확인합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-45","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"service":"FACEBOOK","postId":"17"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"}},
{"name":"공개 글 second","input":{"PLJ-13":{"service":"FACEBOOK","postId":"18"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META"}},"expected":{"site":"META","service":"FACEBOOK","postId":"18","signal":"FALSE_ACCOUNT","version":"V1"}},
{"name":"공개 글 weak","input":{"PLJ-13":{"service":"FACEBOOK","postId":"19"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META"}},"expected":{"site":"META","service":"FACEBOOK","postId":"19","signal":"NAME_ONLY","version":"V1"}},
{"name":"공개 글 fake","input":{"PLJ-13":{"service":"YOUTUBE","postId":"51"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"YOUTUBE"}},"expected":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"}},
{"name":"공개 글 direct","input":{"PLJ-13":{"service":"REDDIT","postId":"62"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"REDDIT"}},"expected":{"site":"REDDIT","service":"REDDIT","postId":"62","signal":"CONTEXT","version":"V1"}},
{"name":"공개 글 insta","input":{"PLJ-13":{"service":"INSTAGRAM","postId":"17"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META"}},"expected":{"site":"META","service":"INSTAGRAM","postId":"17","signal":"FALSE_ACCOUNT","version":"V1"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-13":{"service":"FACEBOOK","postId":"404"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"extra":{"site":"META"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-45.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-45.md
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
"second":{"site":"META","service":"FACEBOOK","postId":"18","signal":"FALSE_ACCOUNT","version":"V1"},
"weak":{"site":"META","service":"FACEBOOK","postId":"19","signal":"NAME_ONLY","version":"V1"},
"fake":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},
"direct":{"site":"REDDIT","service":"REDDIT","postId":"62","signal":"CONTEXT","version":"V1"},
"insta":{"site":"META","service":"INSTAGRAM","postId":"17","signal":"FALSE_ACCOUNT","version":"V1"},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","signal":"CONTEXT","version":"V1"},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","signal":"CONTEXT","version":"V1"},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","signal":"CONTEXT","version":"V1"}
}
```
