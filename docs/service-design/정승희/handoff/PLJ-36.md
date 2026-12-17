# PLJ-36　가상 사이트 상태 응답

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/sites/inbox/ · feat/plj-36-status

## 구현 범위와 판정

13.requestId와 27·29의 해당 요청을 대조한다. extra.originSite, 계정(시험 소유자 TEST), 번호가 다르거나 없으면 동일한 NOT_FOUND다. 서비스 장애는 LOOKUP_FAILED다. 유효한 동일 요청 중 revision이 가장 큰 레코드를 반환하고 다른 요청의 위치·사유를 붙이지 않는다. 접수 상태가 실제 삭제를 증명하지 않는다.

extra.lookupFailed=true이면 조회 실패다. 번호 및 소유권 불일치 응답은 모두 NOT_FOUND다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-13 | 도구 호출과 정보 제한 | requestId |
| PLJ-27 | 모의 접수와 중복 요청 방지 | site, requestId, receiptId, code, revision, service, postId |
| PLJ-29 | 사이트 운영자의 처리 상태 변경 | site, requestId, receiptId, code, revision, service, postId |
| extra | 별도 시험 입력과 사용자 답 | account, originSite |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-13": {
      "requestId": "Q1"
    },
    "PLJ-27": {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "PENDING",
      "revision": 1,
      "service": "FACEBOOK",
      "postId": "17"
    },
    "PLJ-29": {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "RESOLVED",
      "revision": 2,
      "service": "FACEBOOK",
      "postId": "17"
    },
    "extra": {
      "account": "TEST",
      "originSite": "META"
    }
  },
  "expected": {
    "site": "META",
    "requestId": "Q1",
    "receiptId": "T1",
    "code": "RESOLVED",
    "revision": 2,
    "service": "FACEBOOK",
    "postId": "17"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-13": {
      "requestId": "string"
    },
    "PLJ-27": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "revision": "integer",
      "service": "string",
      "postId": "string"
    },
    "PLJ-29": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "revision": "integer",
      "service": "string",
      "postId": "string"
    },
    "extra": {
      "account": "string",
      "originSite": "string"
    }
  },
  "output": {
    "site": "string",
    "requestId": "string",
    "receiptId": "string",
    "code": "string",
    "revision": "integer",
    "service": "string",
    "postId": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-30 처리 현황과 접수 여부 조회 | 조건부 경로 | 소유자와 새 읽기 권한 확인 |
| 받음 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 문서 참조 | 대상 복구 · 새 동의와 원래 번호를 거쳐 본인 신고의 대상만 다시 확인합니다. |
| 받음 | PLJ-33 보완·거절·미조치와 지원 안내 | 문서 참조 | 요청별 항목 · field와 reason은 사이트 회신에서만 읽습니다. |
| 받음 | PLJ-40 세 유형과 사건 복원 통합 시험 | 문서 참조 | 응답 확인 · 실제로 돌려받은 접수증을 사이트와 번호별로 셉니다. |
| 전달 | PLJ-33 보완·거절·미조치와 지원 안내 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, revision, service, postId) |
| 전달 | PLJ-34 보호 등록 알림 수신 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, registration, enabled, revision) |
| 전달 | PLJ-38 사이트 보호 등록 해지 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, registration, enabled, revision) |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 기본 입력 | 기본 시험 입력 (site, requestId, receiptId, code, revision) |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 조건부 경로 | 현재 요청과 버전 일치 |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 다음 행동 · 실패와 일치 없음, 거절과 결과 유실을 구분한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta · Q1 · 계정 TEST / 접수증 T1 · 처리 완료 | 처리 결과 · T1 · RESOLVED |
| 다른 계정의 요청 번호 조회 | 존재 여부 공개 안 함 |
| 다른 접수증이 응답에 섞임 | 기존 처리 상태 유지 |
| 예외 처리 | 응답에 다른 접수 번호나 사건 정보가 섞이면 무효다. |
| 완료 기준 | 다른 계정의 번호와 없는 번호가 같은 실패 결과를 낸다. |
| 신고 상태 | 본인 확인을 통과한 신고만 원래 접수의 service와 postId를 반환합니다. 보완 항목은 이름만 반환합니다. 타인·미접수에는 위치를 반환하지 않습니다. |
| 상태 조회 응답 | 같은 계정의 요청만 조회합니다. 등록은 현재 enabled, 보완은 field, 거절은 reason을 포함합니다. 상태에는 순번을 붙입니다. 미접수와 타인 번호는 모두 NOT_FOUND만, 일시 장애는 LOOKUP_FAILED만 반환합니다. 둘 다 기존 상태를 유지합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-36","cases":[
{"name":"정상 기준","input":{"PLJ-13":{"requestId":"Q1"},"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-29":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":2,"service":"FACEBOOK","postId":"17"},"extra":{"account":"TEST","originSite":"META"}},"expected":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":2,"service":"FACEBOOK","postId":"17"}},
{"name":"타 계정","input":{"PLJ-13":{"requestId":"Q1"},"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-29":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":2,"service":"FACEBOOK","postId":"17"},"extra":{"account":"OTHER","originSite":"META"}},"expected":{"code":"NOT_FOUND"}},
{"name":"신청 없음","input":{"PLJ-13":{"requestId":"NOT_FOUND"},"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-29":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":2,"service":"FACEBOOK","postId":"17"},"extra":{"account":"TEST","originSite":"META"}},"expected":{"code":"NOT_FOUND"}},
{"name":"조회 장애","input":{"PLJ-13":{"requestId":"Q1"},"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-29":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":2,"service":"FACEBOOK","postId":"17"},"extra":{"account":"TEST","originSite":"META","lookupFailed":true}},"expected":{"code":"LOOKUP_FAILED"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-36.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-36.md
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
"need":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"field":"capacity","service":"FACEBOOK","postId":"17"},
"reject":{"site":"META","requestId":"Q1","receiptId":"T1","code":"REJECTED","revision":2,"reason":"SCOPE","service":"FACEBOOK","postId":"17"},
"untouched":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"service":"FACEBOOK","postId":"17"},
"unknown":{"code":"LOOKUP_FAILED"},
"absent":{"code":"NOT_FOUND"},
"stale":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},
"later":{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":3,"service":"FACEBOOK","postId":"17"},
"readMeta":{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","revision":1},
"readReddit":{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1},
"readEnroll":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1},
"readCancel":{"site":"YOUTUBE","requestId":"QC1","receiptId":"TC1","code":"RESOLVED","registration":"Z1","enabled":false,"revision":1},
"readFirst":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},
"inactive":{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":false,"revision":2}
}
```
