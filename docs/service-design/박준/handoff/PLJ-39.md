# PLJ-39　개인정보와 권한 경계 검사

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

tests/privacy/ · test/plj-39-boundary

## 구현 범위와 판정

13의 이번 도구 본문 허용 키와 extra.capturedKeys의 차집합 크기를 leaks로 센다. routerBefore와 routerAfter가 다르면 routerChanged=true다. 유출된 값 자체는 출력하지 않는다. 가상 표식으로만 검사하고 관찰하지 못한 구간은 통과로 표시하지 않는다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | alias |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | capturedKeys, routerBefore, routerAfter |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "alias": "demo"
    },
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "capturedKeys": [
        "alias"
      ],
      "routerBefore": "default",
      "routerAfter": "default"
    }
  },
  "expected": {
    "leaks": 0,
    "routerChanged": false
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
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "capturedKeys": [
        "string"
      ],
      "routerBefore": "string",
      "routerAfter": "string"
    }
  },
  "output": {
    "leaks": "integer",
    "routerChanged": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-41 공모전 상호운용 7개 검사 | 기본 입력 | 기본 시험 입력 (leaks, routerChanged) |
| 전달 | PLJ-42 공모전 제출물과 시연 인계 | 기본 입력 | 기본 시험 입력 (leaks, routerChanged) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 계정 별명 demo / 가상 자료 · 기본 라우터 | 검사 기록 · 예시 유출 0건 |
| 전송한 본문에 사건 번호가 섞임 | 유출된 항목 기록 |
| 호출 뒤 라우터가 달라짐 | 경로 변경 기록 |
| 예외 처리 | 볼 수 없는 전송 경로는 통과 대신 미확인으로 둔다. |
| 완료 기준 | 모의 표식의 유출·라우터 교체·선택 전 주소 반환을 각각 검출한다. |
| BYOK를 제공할 때 | 모델·주소·키를 직접 설정합니다. 필수 키가 없으면 중단하고 선택 라우터 외 수신처·URL·로그에 키가 없는지 확인합니다. |
| 공개 파일·양방향 응답·위임문 | 합성 표식을 본문, 평문 지시, 상대 수신과 반환, 주소·로그·복원 파일에 대조합니다. 키는 선택 라우터에만 허용합니다. 유출·경로 변경은 실패, 관찰하지 못한 구간은 미확인입니다. |
| 박준 · 브라우저 특징 추출 | 기기에서 얻은 AuraFace 식별값은 전송하지 않습니다. 가상 서버에서는 등록 자료와 후보를 분리합니다. 비교기·판정 기준이 없으면 실제 조사 계획에서 match_past를 빼고, 가상 시험에서만 J1을 구성합니다. 실제 사진·특징·점수가 도구 본문이나 로그에 남으면 병합을 중지합니다. |
| C4 · 세 게시물 신고 | 시간대와 신고자 정보가 다른 사이트의 본문이나 로그에 섞이면 중단합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-39","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"alias":"demo"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"capturedKeys":["alias"],"routerBefore":"default","routerAfter":"default"}},"expected":{"leaks":0,"routerChanged":false}},
{"name":"미허용 키","input":{"PLJ-13":{"alias":"demo"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"capturedKeys":["alias","raw"],"routerBefore":"default","routerAfter":"default"}},"expected":{"leaks":1,"routerChanged":false}},
{"name":"라우터 변경","input":{"PLJ-13":{"alias":"demo"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"capturedKeys":["alias"],"routerBefore":"default","routerAfter":"other"}},"expected":{"leaks":0,"routerChanged":true}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-39.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-39.md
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
"bad":{"leaks":1,"routerChanged":false}
}
```
