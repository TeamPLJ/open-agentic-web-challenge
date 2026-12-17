# PLJ-46　플랫폼 서버의 대조 대상 연결

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/match/resolve/ · feat/plj-46-site-match

## 구현 범위와 판정

허용된 13.query와 filter를 14의 가상 자료에만 연결한다. 43.mockAllowed, verified, scope=TEST, purpose=FACE_PAST, current, limitAvailable을 먼저 확인한다. 만료는 INVALID, 허용되지 않은 자료나 누락은 site와 review=HOLD다. 작업·내부 위치·버전·가상 기준표는 이 출처 안에서만 20에 넘긴다. 다른 서버로 넘기지 않는다. 비교기 없는 안은 외부 도구 호출 없이 격리된 합성 시험만 한다.

시연용 서로 다른 본인 사진 두 장 이상을 가정한다. SCRFD-10GF, LVFace-B, AdaFace R100을 분리한다. extra.storageDisabled=false이면 시작하지 않는다. PDQ 거리 31은 미확정이다. result는 lvFace, adaFace 두 키다. 둘 다 PASS면 일치, 둘 다 FAIL이면 제외, 서로 다르면 HOLD다. ERROR·누락·다른 값은 INVALID다.

서버 내부 합성 시험표는 site / service / postId / job / localItem / localTemplate / version 순이다. 영상 51은 하나의 예시다.

- META / FACEBOOK / 17 / J2 / LF17 / DEMO_DUAL / V1
- META / INSTAGRAM / 17 / J3 / LI17 / DEMO_DUAL / V1
- YOUTUBE / YOUTUBE / 51 / J1 / L51 / DEMO_DUAL / V1
- REDDIT / REDDIT / 62 / J6 / LR62 / DEMO_DUAL / V1

20의 입력은 PLJ-46과 PLJ-43 및 extra다. 46의 필드는 한 행과 정확히 일치해야 하며 job, currentVersion은 extra와 대조한다. extra.selectedOnSite가 true일 때 extra.selected가 있으면 {site,service,postId}가 정확히 해당 위치와 같아야 한다. 없으면 시험표 행이 서버가 이미 검증한 선택이다. 다른 위치나 철회·만료는 INVALID로 위치를 숨긴다. 서버 내부 MATCH 개수는 extra.count(양의 정수, 기본 2)다. 46의 filter는 YouTube VIDEO, 다른 서비스는 대문자 service 뒤에 _POST를 붙인다. 46은 위 합성 시험표에서만 작업을 생성한다. 비교기 미준비 안의 46은 경계 검사 전용이며 호출 권한을 뜻하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | query, filter |
| PLJ-14 | 가상 게시물과 계정 데이터 준비 | sites, alias, byService, emptyAlias, mockQueries |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | site, scope, verified, version, purpose, current, limitAvailable |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "query": "PAST_DEMO",
      "filter": "VIDEO"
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
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "site": "YOUTUBE",
      "scope": "TEST",
      "verified": true,
      "version": "V1",
      "purpose": "FACE_PAST",
      "current": true,
      "limitAvailable": true
    }
  },
  "expected": {
    "site": "YOUTUBE",
    "job": "J1",
    "localItem": "L51",
    "localTemplate": "DEMO_DUAL",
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
      "query": "string",
      "filter": "string"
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
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "site": "string",
      "scope": "string",
      "verified": "boolean",
      "version": "string",
      "purpose": "string",
      "current": "boolean",
      "limitAvailable": "boolean"
    }
  },
  "output": {
    "site": "string",
    "job": "string",
    "localItem": "string",
    "localTemplate": "string",
    "version": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | CORE-01 선정 구현을 고정해 한 건 재현 | 코어 검증 | 성공·실패 응답 대조 (internal.localTemplate) |
| 받음 | CORE-06 PDQ 선행 분기 경계 재현 | 코어 검증 | 판본별 다음 경로 확인 (internal.localItem) |
| 받음 | PLJ-13 도구 호출과 정보 제한 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (query, filter) · INSTAGRAM · 동의·기능·한도 충족 (query, filter) · YOUTUBE · 동의·기능·한도 충족 (query, filter) · REDDIT · 동의·기능·한도 충족 (query, filter) |
| 전달 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 기본 입력 | 기본 시험 입력 (site, job, localItem, localTemplate, version) |
| 전달 | CORE-02 플랫폼 안에서 실제 계산기 구동 | 코어 검증 | 플랫폼 시험표 DEMO_DUAL |
| 전달 | CORE-04 두 모델의 실제 결과 분리 | 코어 검증 | 동일 후보의 두 모델 응답 |
| 전달 | CORE-07 두 결과를 합치는 규칙 대조 | 코어 검증 | PASS / PASS · PASS / FAIL · FAIL / FAIL · ERROR |
| 전달 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (site, job, localItem, localTemplate, version) · INSTAGRAM · 동의·기능·한도 충족 (site, job, localItem, localTemplate, version) · YOUTUBE · 동의·기능·한도 충족 (site, job, localItem, localTemplate, version) · REDDIT · 동의·기능·한도 충족 (site, job, localItem, localTemplate, version) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| PAST_DEMO · 동영상 / 후보 L51 · 버전 V1 | 내부 작업 J1 · L51 · V1 |
| 대조 권한 또는 횟수 소진 | 대조 호출 0회 |
| 대상 버전 만료 | 작업 폐기 · 반환 없음 |
| 예외 처리 | 사건·세션·목적·사이트·버전이 바뀌면 작업 결과를 폐기한다. |
| 완료 기준 | 대상 누락·잘못된 목적·만료 토큰이면 비교 호출이 0회다. |
| J1 · L51 · DEMO_DUAL | 플랫폼 안에서 SCRFD-10GF 검출 뒤 LVFace-B와 AdaFace R100을 각각 대조합니다. 보관을 끌 수 없으면 시작하지 않습니다. PDQ 선행 분기는 거리 30·31·32 재현 전까지 미확인입니다. |
| 정승희 · 두 모델 교차검증 | 둘 다 통과하면 후보, 한쪽만 통과하면 보류, 두 모델 모두 유효하게 미달하면 제외합니다. 계산 실패·누락은 INVALID입니다. 실제 응답 형식은 미확인입니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-46","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"query":"PAST_DEMO","filter":"VIDEO"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"YOUTUBE","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":true,"limitAvailable":true}},"expected":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_DUAL","version":"V1"}},
{"name":"만료","input":{"PLJ-13":{"query":"PAST_DEMO","filter":"VIDEO"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"YOUTUBE","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":false,"limitAvailable":true}},"expected":{"code":"INVALID"}},
{"name":"자료 없음","input":{"PLJ-13":{"query":"NOT_FOUND","filter":"VIDEO"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"YOUTUBE","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":true,"limitAvailable":true}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"서버별 pastFacebook","input":{"PLJ-13":{"query":"PAST_DEMO","filter":"FACEBOOK_POST"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"META","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":true,"limitAvailable":true}},"expected":{"site":"META","job":"J2","localItem":"LF17","localTemplate":"DEMO_DUAL","version":"V1"}},
{"name":"서버별 pastInstagram","input":{"PLJ-13":{"query":"PAST_DEMO","filter":"INSTAGRAM_POST"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"META","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":true,"limitAvailable":true}},"expected":{"site":"META","job":"J3","localItem":"LI17","localTemplate":"DEMO_DUAL","version":"V1"}},
{"name":"서버별 pastYoutube","input":{"PLJ-13":{"query":"PAST_DEMO","filter":"VIDEO"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"YOUTUBE","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":true,"limitAvailable":true}},"expected":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_DUAL","version":"V1"}},
{"name":"서버별 pastReddit","input":{"PLJ-13":{"query":"PAST_DEMO","filter":"REDDIT_POST"},"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"site":"REDDIT","scope":"TEST","verified":true,"version":"V1","purpose":"FACE_PAST","current":true,"limitAvailable":true}},"expected":{"site":"REDDIT","job":"J6","localItem":"LR62","localTemplate":"DEMO_DUAL","version":"V1"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-46.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-46.md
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
"missing":{"site":"YOUTUBE","review":"HOLD"},
"expired":{"code":"INVALID"},
"pastFacebook":{"site":"META","job":"J2","localItem":"LF17","localTemplate":"DEMO_DUAL","version":"V1"},
"pastInstagram":{"site":"META","job":"J3","localItem":"LI17","localTemplate":"DEMO_DUAL","version":"V1"},
"pastYoutube":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_DUAL","version":"V1"},
"pastReddit":{"site":"REDDIT","job":"J6","localItem":"LR62","localTemplate":"DEMO_DUAL","version":"V1"}
}
```
