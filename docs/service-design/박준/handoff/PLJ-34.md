# PLJ-34　보호 등록 알림 수신

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/notices/ · feat/plj-34-notice

## 구현 범위와 판정

04의 NOTICE 동의와 12의 grant·사건·site, 27과 36의 등록 번호와 enabled, 발신 사이트가 모두 일치해야 한다. extra.postId로 새 단서만 만들고 via는 NOTICE다. site=META는 extra.service로 FACEBOOK 또는 INSTAGRAM을 구분한다. 나머지는 site와 service가 같다. 해지·철회·불일치는 accepted=false다. 알림은 과거 대조나 신고 동의를 대신하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"accepted":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-27 | 모의 접수와 중복 요청 방지 | site, requestId, receiptId, code, registration, enabled, revision |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, registration, active |
| PLJ-36 | 가상 사이트 상태 응답 | site, requestId, receiptId, code, registration, enabled, revision |
| PLJ-12 | 다른 출처의 에이전트 열기 | caseId, grant, site, origin, network, session, account, remaining |
| extra | 별도 시험 입력과 사용자 답 | registration, sender, enabled, postId |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-27": {
      "site": "YOUTUBE",
      "requestId": "QP1",
      "receiptId": "TP1",
      "code": "RESOLVED",
      "registration": "Z1",
      "enabled": true,
      "revision": 1
    },
    "PLJ-04": {
      "caseId": "C3",
      "grant": "GZ",
      "sites": [
        "YOUTUBE"
      ],
      "purposes": [
        "NOTICE"
      ],
      "registration": "Z1",
      "active": true
    },
    "PLJ-36": {
      "site": "YOUTUBE",
      "requestId": "QP1",
      "receiptId": "TP1",
      "code": "RESOLVED",
      "registration": "Z1",
      "enabled": true,
      "revision": 1
    },
    "PLJ-12": {
      "caseId": "C3",
      "grant": "GZ",
      "site": "YOUTUBE",
      "origin": "https://youtube.example",
      "network": "youtube_mock",
      "session": "SZ",
      "account": "TEST",
      "remaining": 0
    },
    "extra": {
      "registration": "Z1",
      "sender": "YOUTUBE",
      "enabled": true,
      "postId": "52"
    }
  },
  "expected": {
    "site": "YOUTUBE",
    "service": "YOUTUBE",
    "postId": "52",
    "caseId": "C3",
    "via": "NOTICE"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-27": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "registration": "string",
      "enabled": "boolean",
      "revision": "integer"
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
      "registration": "string",
      "active": "boolean"
    },
    "PLJ-36": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "registration": "string",
      "enabled": "boolean",
      "revision": "integer"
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
      "registration": "string",
      "sender": "string",
      "enabled": "boolean",
      "postId": "string"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "postId": "string",
    "caseId": "string",
    "via": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-35 위임 철회와 종료 정리 | 문서 참조 | 알림 단서 · 보호 등록이 유효할 때 새 게시물 알림을 다음 확인으로 잇는다. |
| 전달 | PLJ-18 출처별 후보 통합과 중복 제거 | 조건부 경로 | 동의한 알림을 새 단서로 확인 |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 문서 참조 | 사건 시험 · 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| YouTube · 등록 Z1 / 영상 52 · 수신 위임 GZ | 새 단서 · YouTube · 52 |
| 등록과 다른 곳에서 알림 도착 | 알림 제외 |
| 해지 완료 뒤 늦게 알림 도착 | 해지·철회 후 반영 안 함 |
| 예외 처리 | 등록·계정·출처 불일치 또는 해지 완료 뒤에는 반영하지 않는다. |
| 완료 기준 | 철회 후 늦은 알림이 사건 카드에 추가되지 않는다. |
| 다시 연 등록 Z1의 새 알림 | 새 로그인 후 QP1 상태를 읽고 등록·계정·출처·현재 수신 동의를 확인합니다. 통과한 영상 52만 단서에 추가합니다. 상태 불명·위임 철회·해지 대기·비활성이면 수신과 노출 모두 0건입니다. |
| 박준 · 브라우저 특징 추출 | 새 알림은 독립된 단서입니다. 브라우저 특징 추출 결과나 신고 승인으로 바꾸지 않습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-34","cases":[
{"name":"정상 기준","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GZ","sites":["YOUTUBE"],"purposes":["NOTICE"],"registration":"Z1","active":true},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-12":{"caseId":"C3","grant":"GZ","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SZ","account":"TEST","remaining":0},"extra":{"registration":"Z1","sender":"YOUTUBE","enabled":true,"postId":"52"}},"expected":{"site":"YOUTUBE","service":"YOUTUBE","postId":"52","caseId":"C3","via":"NOTICE"}},
{"name":"해지됨","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GZ","sites":["YOUTUBE"],"purposes":["NOTICE"],"registration":"Z1","active":true},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-12":{"caseId":"C3","grant":"GZ","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SZ","account":"TEST","remaining":0},"extra":{"registration":"Z1","sender":"YOUTUBE","enabled":false,"postId":"52"}},"expected":{"accepted":false}},
{"name":"다른 출처","input":{"PLJ-27":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-04":{"caseId":"C3","grant":"GZ","sites":["YOUTUBE"],"purposes":["NOTICE"],"registration":"Z1","active":true},"PLJ-36":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},"PLJ-12":{"caseId":"C3","grant":"GZ","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SZ","account":"TEST","remaining":0},"extra":{"registration":"Z1","sender":"REDDIT","enabled":true,"postId":"52"}},"expected":{"accepted":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-34.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-34.md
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
"off":{"accepted":false}
}
```
