# PLJ-10　사이트와 기능 목록 선언

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

config/networks/ · feat/plj-10-capabilities

## 구현 범위와 판정

43.mockAllowed, public, HOCON + JSON 형식과 네 역할 이름을 검증한다. 역할 중복·누락 또는 잘못된 공개 정의면 INVALID와 ready=false를 반환한다. 성공 시 기본 출력의 network, sites, version 및 여덟 도구를 그대로 선언한다. 도구 목록은 가능한 기능의 합집합이다. 실제 호출 직전 출처별 허용 범위와 준비 여부를 다시 확인한다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

front 한 장이 필수다. left와 right를 각각 한 장까지 더한다. 얼굴 수가 하나일 때만 AuraFace 추출 상태를 확인한다. 비교기와 판정 기준 미비로 실제 과거 대조 계획은 0건이다. result는 faceDescriptor(키 status만), comparatorReady=false, criteriaReady=false다. status가 ok, no_face, unmeasured 중 하나면 선택 여부와 무관하게 HOLD다. 그 밖은 INVALID다. 강제 MATCH는 절대 허용하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","ready":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | agents, public, format |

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
      "agents": [
        "intake",
        "planner",
        "normalizer",
        "drafter"
      ],
      "public": true,
      "format": "HOCON + JSON"
    }
  },
  "expected": {
    "network": "desk",
    "sites": {
      "META": "meta_mock",
      "YOUTUBE": "youtube_mock",
      "REDDIT": "reddit_mock"
    },
    "version": 1,
    "tools": [
      "lookup_profile",
      "get_post_public",
      "submit_hash",
      "enroll_protection",
      "report_status",
      "match_past",
      "submit_report",
      "cancel_protection"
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
      "agents": [
        "string"
      ],
      "public": "boolean",
      "format": "string"
    }
  },
  "output": {
    "network": "string",
    "sites": {
      "META": "string",
      "YOUTUBE": "string",
      "REDDIT": "string"
    },
    "version": "integer",
    "tools": [
      "string"
    ]
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 기본 입력 | 기본 시험 입력 (network, sites, version, tools) |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 기본 입력 | 기본 시험 입력 (network, sites, version, tools) |
| 전달 | PLJ-37 브라우저 실행과 기본 라우터 | 기본 입력 | 기본 시험 입력 (network, sites, version, tools) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) · REDDIT · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 가상 자료 demo / 에이전트 4개 · 사이트 3곳 | 데스크 정의 · desk · 버전 1 |
| 네트워크 이름이 중복됨 | 잘못된 정의 제외 |
| 정의에 없는 도구가 섞임 | 미등록 도구 사용 중지 |
| 예외 처리 | 빠진 정의·중복 이름·선언하지 않은 도구는 로드하지 않는다. |
| 완료 기준 | 두 에이전트 이상과 사이트별 지원 도구를 같은 기준에서 읽는다. |
| 공개 파일 | agent-manifest.json과 전개한 JSON을 검사합니다. 심볼 연결은 links.json을 읽고 사용자 변경은 해당 출처에만 둡니다. |
| 공개 네트워크 문서 열기 | 진입 이름·에이전트·허용 호출·입력 스키마를 해석한 뒤 모델을 엽니다. 미해결 참조·중복·선언 밖 호출·임의 코드는 모델 호출 전에 중단합니다. |
| 박준 · 브라우저 특징 추출 | 사이트별로 match_past 지원 여부와 비교 준비 상태를 확인합니다. 비교기와 기준이 없는 상태에서는 실제 과거 대조 호출이 0회입니다. J1 내부 대조는 합성 자료로 경계를 확인하는 독립 시험입니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-10","cases":[
{"name":"정상 기준","input":{"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"agents":["intake","planner","normalizer","drafter"],"public":true,"format":"HOCON + JSON"}},"expected":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]}},
{"name":"비공개","input":{"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"agents":["intake","planner","normalizer","drafter"],"public":false,"format":"HOCON + JSON"}},"expected":{"code":"INVALID","ready":false}},
{"name":"역할 누락","input":{"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"agents":["planner"],"public":true,"format":"HOCON + JSON"}},"expected":{"code":"INVALID","ready":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-10.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-10.md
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
"bad":{"code":"INVALID","ready":false},
"pastFacebook":{"site":"META","service":"FACEBOOK","tool":"match_past","supported":true,"ready":false},
"pastInstagram":{"site":"META","service":"INSTAGRAM","tool":"match_past","supported":true,"ready":false},
"pastYoutube":{"site":"YOUTUBE","service":"YOUTUBE","tool":"match_past","supported":true,"ready":false},
"pastReddit":{"site":"REDDIT","service":"REDDIT","tool":"match_past","supported":true,"ready":false}
}
```
