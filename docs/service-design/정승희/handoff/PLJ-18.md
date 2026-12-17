# PLJ-18　출처별 후보 통합과 중복 제거

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/candidates/ · feat/plj-18-dedupe

## 구현 범위와 판정

기본은 15, 타 출처는 16 또는 17을 하나만 받는다. 04·12의 caseId, grant와 extra.current, 출처·공개 범위를 확인한다. MATCH의 posts에 있는 문자열 selectedRow만 SEARCH로 만든다. 별도 06 주소, 20의 직접 고른 위치, 34 알림은 각각 URL, PLATFORM_CHOICE, NOTICE다. 수량·보류·출처 불일치는 후보를 만들지 않는다. extra.existing은 기존 후보 배열이다. caseId·site·service·postId가 모두 같을 때 candidate를 유지하고 via만 첫 등장 순으로 합친다. 다른 대상은 새 번호를 발급한다.

기존 항목이 있으면 해당 candidate를 반환한다. 선택 위치가 없거나 권한 불일치면 INVALID다. 조건부 경로는 결과의 출처 키로 15 대신 06, 16, 17, 20, 34 중 하나를 사용한다. 04와 12의 유효성은 계속 검사한다.

**번호 발급**　새 candidate가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedCandidate(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-15 | 가상 Meta 조회 구현 | site, service, code, posts |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| extra | 별도 시험 입력과 사용자 답 | current, selectedRow, issuedCandidate |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-15": {
      "site": "META",
      "service": "FACEBOOK",
      "code": "MATCH",
      "posts": [
        "17",
        "18",
        "19",
        "20"
      ]
    },
    "PLJ-04": {
      "caseId": "C1",
      "grant": "G1",
      "sites": [
        "META",
        "YOUTUBE",
        "REDDIT"
      ],
      "purposes": [
        "ACCOUNT",
        "PUBLIC",
        "REPORT",
        "STATUS"
      ],
      "active": true
    },
    "PLJ-12": {
      "caseId": "C1",
      "grant": "G1",
      "site": "META",
      "origin": "https://meta.example",
      "network": "meta_mock",
      "session": "S1",
      "account": "TEST",
      "remaining": 6
    },
    "extra": {
      "current": "C1",
      "selectedRow": "17",
      "issuedCandidate": "K1"
    }
  },
  "expected": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "via": [
      "SEARCH"
    ]
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-15": {
      "site": "string",
      "service": "string",
      "code": "string",
      "posts": [
        "string"
      ]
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
    "PLJ-12": {
      "caseId": "string",
      "grant": "string",
      "site": "string",
      "origin": "string",
      "network": "string",
      "session": "string",
      "account": "string",
      "remaining": "integer"
    },
    "extra": {
      "current": "string",
      "selectedRow": "string",
      "issuedCandidate": "string"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "postId": "string",
    "caseId": "string",
    "candidate": "string",
    "via": [
      "string"
    ]
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-06 링크에서 글 번호 읽기 | 통합 접수 | C4 · F1 · 주소 확인 (site, service, postId, caseId, via) · C4 · Y1 · 주소 확인 (site, service, postId, caseId, via) · C4 · R2 · 주소 확인 (site, service, postId, caseId, via) |
| 받음 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 · 선택한 위치만 (site, service, postId, via, code) · INSTAGRAM · 동의·기능·한도 충족 · 선택한 위치만 (site, service, postId, via, code) · YOUTUBE · 동의·기능·한도 충족 · 선택한 위치만 (site, service, postId, via, code) · REDDIT · 동의·기능·한도 충족 · 선택한 위치만 (site, service, postId, via, code) |
| 받음 | PLJ-16 가상 YouTube 조회 구현 | 조건부 경로 | 허용된 YouTube 조회에서 나온 후보 |
| 받음 | PLJ-17 가상 Reddit 조회 구현 | 조건부 경로 | 허용된 Reddit 조회에서 나온 후보 |
| 받음 | PLJ-34 보호 등록 알림 수신 | 조건부 경로 | 동의한 알림을 새 단서로 확인 |
| 전달 | PLJ-21 세 유형별 근거와 후보 연결 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, via) |
| 전달 | PLJ-21 세 유형별 근거와 후보 연결 | 통합 접수 | C4 · F1 · 출처별 후보 유지 (site, service, postId, caseId, candidate, via) · C4 · Y1 · 출처별 후보 유지 (site, service, postId, caseId, candidate, via) · C4 · R2 · 출처별 후보 유지 (site, service, postId, caseId, candidate, via) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 사건 C1 · Meta 연결 S1 / Facebook 글 17 선택 | 후보 K1 · Facebook · 17 |
| 다른 사건의 응답 도착 | 다른 사건의 응답 제외 |
| 같은 글을 주소와 검색으로 찾음 | 기존 후보에 출처 추가 |
| 예외 처리 | 얼굴 대조에서 플랫폼이 선택을 확인하기 전에는 위치를 받지 않는다. |
| 완료 기준 | 같은 글의 두 단서는 한 후보, 다른 서비스의 같은 번호는 두 후보가 된다. |
| 주소·검색·알림·직접 선택 병합 | 호출 시 묶은 사건과 세션을 확인하고 site·service·postId가 같을 때만 via를 중복 없는 목록으로 모읍니다. 다른 사건·철회된 위임·늦은 세션의 응답이면 후보를 추가하지 않습니다. |
| 정승희 · 두 모델 교차검증 | 가상 PASS 두 개와 유효한 선택이 있어야 영상 51이 후보 D1이 됩니다. MATCH에 수량만 있으면 후보를 만들지 않습니다. |
| C4 · 세 게시물 신고 | C4에서 세 위치는 별도 후보로 보존합니다. 같은 영상이라도 다른 출처의 위치는 합치지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-18","cases":[
{"name":"정상 기준","input":{"PLJ-15":{"site":"META","service":"FACEBOOK","code":"MATCH","posts":["17","18","19","20"]},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":6},"extra":{"current":"C1","selectedRow":"17","issuedCandidate":"K1"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["SEARCH"]}},
{"name":"같은 위치 병합","input":{"PLJ-15":{"site":"META","service":"FACEBOOK","code":"MATCH","posts":["17","18","19","20"]},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":6},"extra":{"current":"C1","selectedRow":"17","existing":[{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["URL"]}],"issuedCandidate":"K1"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["URL","SEARCH"]}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-15":{"site":"META","service":"FACEBOOK","code":"MATCH","posts":["17","18","19","20"]},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-12":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":6},"extra":{"current":"C1","selectedRow":"999"}},"expected":{"code":"INVALID","write":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-15":{"site":"META","service":"FACEBOOK","code":"MATCH","posts":["17","18","19","20"]},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-12":{"caseId":"C1","grant":"G_OTHER","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":6},"extra":{"current":"C1","selectedRow":"17"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-18.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-18.md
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
"fake":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C3","candidate":"D1","via":["PLATFORM_CHOICE"]},
"merged":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["URL","SEARCH"]},
"more":{"site":"META","service":"FACEBOOK","postId":"18","caseId":"C1","candidate":"K2","via":["SEARCH"]},
"notice":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C3","candidate":"D2","via":["NOTICE"]},
"direct":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C2","candidate":"N1","via":["URL"]},
"insta":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C1","candidate":"K5","via":["SEARCH"]},
"video":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C1","candidate":"K6","via":["SEARCH"]},
"forum":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C1","candidate":"K7","via":["SEARCH"]},
"url":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["URL"]},
"fakeUrl":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C3","candidate":"D1","via":["URL"]},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","via":["URL"]},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","via":["URL"]},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","via":["URL"]},
"F1":{"caseId":"C2","candidate":"N2","site":"META","service":"FACEBOOK","postId":"17","via":["URL"]},
"I1":{"caseId":"C3","candidate":"D4","site":"META","service":"INSTAGRAM","postId":"17","via":["URL"]},
"R1":{"caseId":"C3","candidate":"D5","site":"REDDIT","service":"REDDIT","postId":"62","via":["URL"]},
"pastFacebook":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C3","candidate":"D2","via":["PLATFORM_CHOICE"]},
"pastInstagram":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C3","candidate":"D3","via":["PLATFORM_CHOICE"]},
"pastYoutube":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C3","candidate":"D1","via":["PLATFORM_CHOICE"]},
"pastReddit":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C3","candidate":"D6","via":["PLATFORM_CHOICE"]}
}
```
