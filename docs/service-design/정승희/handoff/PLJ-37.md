# PLJ-37　브라우저 실행과 기본 라우터

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/runtime/ · feat/plj-37-bootstrap

## 구현 범위와 판정

정의가 검증된 desk 네트워크만 private 탭에서 연다. 검증 실패는 INVALID, 재귀 진입은 CYCLE, 한도 소진은 OVER_BUDGET과 ready=false다. 가상 기본은 default 라우터 하나다. 모델 키·개인 답·위임을 다른 출처로 넘기지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","ready":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-10 | 사이트와 기능 목록 선언 | network, sites, version, tools |
| extra | 별도 시험 입력과 사용자 답 | verifiedDefinition |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-10": {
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
    },
    "extra": {
      "verifiedDefinition": true
    }
  },
  "expected": {
    "network": "desk",
    "router": "default",
    "ready": true,
    "context": "private"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-10": {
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
    },
    "extra": {
      "verifiedDefinition": "boolean"
    }
  },
  "output": {
    "network": "string",
    "router": "string",
    "ready": "boolean",
    "context": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 기본 입력 | 기본 시험 입력 (network, router, ready, context) |
| 전달 | PLJ-41 공모전 상호운용 7개 검사 | 기본 입력 | 기본 시험 입력 (network, router, ready, context) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| desk · 사이트 3곳 / 기본 라우터 · 정의 확인 | 실행 준비 · desk · default |
| 순환하는 실행 정의 | 오류 표시 후 중단 |
| 기본 모델을 시작할 수 없음 | 미실행으로 표시 |
| 예외 처리 | 기본 모델을 시작할 수 없으면 미실행으로 표시한다. |
| 완료 기준 | 순환·잘못된 정의를 멈추고 상대가 라우터를 바꾸지 못한다. |
| 실행기 점검 | 스트리밍, 도구와 위임, 오류 전달, 대화 길이 제한을 시험합니다. 같은 사이트 등록 동작은 이름·목적·인자 스키마·효과·핸들러를 확인합니다. |
| 브라우저의 실행 범위 | 기본 모델로 위임과 도구를 실행합니다. 가상 예산 안의 정상 반복은 허용하고 조합 순환과 다섯 한도 초과를 각각 구분합니다. 라우터 교체·임의 코드·잘못된 정의·한도 초과는 화면에 이유를 표시하고 멈춥니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-37","cases":[
{"name":"정상 기준","input":{"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"verifiedDefinition":true}},"expected":{"network":"desk","router":"default","ready":true,"context":"private"}},
{"name":"검사 실패","input":{"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"verifiedDefinition":false}},"expected":{"code":"INVALID","ready":false}},
{"name":"순환","input":{"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"verifiedDefinition":true,"cycle":true}},"expected":{"code":"CYCLE","ready":false}},
{"name":"잔여 없음","input":{"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"verifiedDefinition":true,"remaining":0}},"expected":{"code":"OVER_BUDGET","ready":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-37.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-37.md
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
"invalid":{"code":"INVALID","ready":false},
"loop":{"code":"CYCLE","ready":false},
"budget":{"code":"OVER_BUDGET","ready":false}
}
```
