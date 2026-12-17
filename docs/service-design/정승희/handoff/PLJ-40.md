# PLJ-40　세 유형과 사건 복원 통합 시험

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

tests/journeys/ · test/plj-40-journeys

## 구현 범위와 판정

32.requests의 서로 다른 쌍 수를 writes로, 31.entries 중 해당 접수증이 있는 쌍 수를 receipts로 센다. 28과 30은 같은 번호여야 한다. 36과 카드 양쪽에서 유실된 접수증이 확인되면 recovered=true, NOT_FOUND면 false다. resends는 실제 추가 쓰기 수이며 정상 0이다. 조회 횟수와 구분한다. 통합 사건은 미전송 waiting을 별도로 센다.

extra.retryCount는 읽기 재시도 횟수다. 쓰기는 별도 extra.resends(없으면 0)로 확인한다.

## 통합 시험에서 별도로 실행할 흐름

기존 결과 집계 함수와 별도로 같은 양식 두 건과 다른 양식 한 건을 새 사건에서 선택한다. 23에서 같은 설명을 한 번만 묻고, 다른 사람·목적·사실의 답은 분리한다. 대상별 24 → 26 → 13 → 27 → 31을 실행한다. 32로 저장하고 다시 열어 30 → 13 → 36에서 원래 번호만 확인한다. 미입력 한 건, 답 변경, 승인 뒤 사유 변경, 철회, 중복 클릭, 저장 전후 응답 유실을 독립적으로 시험한다. 미승인 쓰기와 중복 전송, 범위 밖 조회는 0건이어야 한다. 원본 Y1은 변조 설명 없이 진행하고 합성 Y1만 change가 필요하다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-14 | 가상 게시물과 계정 데이터 준비 | sites, alias, byService, emptyAlias, mockQueries |
| PLJ-31 | 사건 카드와 경과 보고 | caseId, entries, deletionVerified |
| PLJ-28 | 응답 유실과 중복 방지 | site, requestId, code |
| PLJ-32 | 여러 요청을 담은 사건 파일 복원 | version, caseId, requests |
| PLJ-36 | 가상 사이트 상태 응답 | site, requestId, receiptId, code, revision |
| PLJ-30 | 처리 현황과 접수 여부 조회 | requestId |
| extra | 별도 시험 입력과 사용자 답 | retryCount |

### 기준 입력과 출력

```json
{
  "input": {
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
    "PLJ-31": {
      "caseId": "C2",
      "entries": [
        {
          "site": "META",
          "requestId": "QH1",
          "receiptId": "TH1",
          "code": "PENDING",
          "revision": 1,
          "next": "STATUS"
        },
        {
          "site": "REDDIT",
          "requestId": "QH2",
          "receiptId": "TH2",
          "code": "PENDING",
          "revision": 1,
          "next": "STATUS"
        }
      ],
      "deletionVerified": false
    },
    "PLJ-28": {
      "site": "REDDIT",
      "requestId": "QH2",
      "code": "UNKNOWN_OUTCOME"
    },
    "PLJ-32": {
      "version": 1,
      "caseId": "C2",
      "requests": [
        {
          "site": "META",
          "requestId": "QH1"
        },
        {
          "site": "REDDIT",
          "requestId": "QH2"
        }
      ]
    },
    "PLJ-36": {
      "site": "REDDIT",
      "requestId": "QH2",
      "receiptId": "TH2",
      "code": "PENDING",
      "revision": 1
    },
    "PLJ-30": {
      "requestId": "QH2"
    },
    "extra": {
      "retryCount": 0
    }
  },
  "expected": {
    "caseId": "C2",
    "writes": 2,
    "receipts": 2,
    "recovered": true,
    "resends": 0
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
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
    "PLJ-31": {
      "caseId": "string",
      "entries": [
        {
          "site": "string",
          "requestId": "string",
          "receiptId": "string",
          "code": "string",
          "revision": "integer",
          "next": "string"
        }
      ],
      "deletionVerified": "boolean"
    },
    "PLJ-28": {
      "site": "string",
      "requestId": "string",
      "code": "string"
    },
    "PLJ-32": {
      "version": "integer",
      "caseId": "string",
      "requests": [
        {
          "site": "string",
          "requestId": "string"
        }
      ]
    },
    "PLJ-36": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "revision": "integer"
    },
    "PLJ-30": {
      "requestId": "string"
    },
    "extra": {
      "retryCount": "integer"
    }
  },
  "output": {
    "caseId": "string",
    "writes": "integer",
    "receipts": "integer",
    "recovered": "boolean",
    "resends": "integer"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-31 사건 카드와 경과 보고 | 통합 접수 | C4 · 첫 접수 · 부분 접수와 중복 검사 (caseId, entries, waiting, deletionVerified) · C4 · 추가 승인 후 · 부분 접수와 중복 검사 (caseId, entries, waiting, deletionVerified) |
| 받음 | PLJ-33 보완·거절·미조치와 지원 안내 | 문서 참조 | 사건 시험 · 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다. |
| 받음 | PLJ-34 보호 등록 알림 수신 | 문서 참조 | 사건 시험 · 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다. |
| 전달 | PLJ-41 공모전 상호운용 7개 검사 | 기본 입력 | 기본 시험 입력 (caseId, writes, receipts, recovered, resends) |
| 전달 | PLJ-42 공모전 제출물과 시연 인계 | 기본 입력 | 기본 시험 입력 (caseId, writes, receipts, recovered, resends) |
| 전달 | CORE-03 분리한 표본에서 선택한 버전 평가 | 코어 검증 | 조정에 쓰지 않은 본인·타인 쌍 |
| 전달 | PLJ-36 가상 사이트 상태 응답 | 문서 참조 | 응답 확인 · 실제로 돌려받은 접수증을 사이트와 번호별로 셉니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 두 사이트 저장 후 Reddit 응답 유실 / 복원한 두 번호로 조회 | TH1과 TH2 수신 · 추가 발송 0회 |
| 복원한 사건에서 QH2가 빠짐 | 복원 실패 구간 기록 |
| 저장 횟수가 전송 수를 초과 | 요청·저장 건수 대조 |
| 예외 처리 | 한 유형만 연결되거나 접수 수와 전송 수가 다르면 구간별로 보류한다. |
| 완료 기준 | 두 곳 중 한 곳만 답이 끊겨도 재발송 없이 기존 접수증을 찾는다. |
| 두 사이트에 한 번씩 제출 | 새 세션에서 원래 번호로 조회한 응답에서 TH1과 TH2를 읽습니다. 쓰기 2회·저장 2건·다시 쓰기 0회입니다. Reddit 저장 전 유실이면 접수증은 1건입니다. 미접수를 성공으로 세지 않습니다. |
| 정승희 · 두 모델 교차검증 | 한쪽이 FAIL이면 다른 쪽의 PASS와 합쳐 HOLD로 둡니다. ERROR와 FAIL을 구분합니다. 가상 PASS 두 개와 유효한 선택이 있어야 영상 51이 후보 D1이 됩니다. |
| C4 · 세 게시물 신고 | 세 요청 중 둘만 승인하고 하나는 시간대 보완 대기로 둡니다. 카드 하나, 쓰기 두 번, 중복 접수 0건을 확인합니다. |
| 시간대 입력 후 승인 전과 후 | 승인 전 쓰기 0회, 승인 후 Q42만 한 번. 누적 쓰기 3회, 재발송 0회, 잔여 0회입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-40","cases":[
{"name":"정상 기준","input":{"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-31":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1,"next":"STATUS"}],"deletionVerified":false},"PLJ-28":{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME"},"PLJ-32":{"version":1,"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]},"PLJ-36":{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1},"PLJ-30":{"requestId":"QH2"},"extra":{"retryCount":0}},"expected":{"caseId":"C2","writes":2,"receipts":2,"recovered":true,"resends":0}},
{"name":"저장 전 유실","input":{"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-31":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","next":"STATUS","revision":1},{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}],"deletionVerified":false},"PLJ-28":{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME"},"PLJ-32":{"version":1,"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]},"PLJ-36":{"code":"NOT_FOUND"},"PLJ-30":{"requestId":"QH2"},"extra":{"retryCount":0}},"expected":{"caseId":"C2","writes":2,"receipts":1,"recovered":false,"resends":0}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-14":{"sites":["META","YOUTUBE","REDDIT"],"alias":"demo","byService":{"FACEBOOK":["17","18","19","20"],"INSTAGRAM":["17"],"YOUTUBE":["51","52"],"REDDIT":["17","62"]},"emptyAlias":"empty","mockQueries":["HASH_DEMO","PAST_DEMO","FUTURE_DEMO"]},"PLJ-31":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1,"next":"STATUS"}],"deletionVerified":false},"PLJ-28":{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME"},"PLJ-32":{"version":1,"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]},"PLJ-36":{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1},"PLJ-30":{"requestId":"other"},"extra":{"retryCount":0}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-40.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-40.md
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
"missing":{"caseId":"C2","writes":2,"receipts":1,"recovered":false,"resends":0},
"multiCard":{"caseId":"C4","writes":2,"receipts":2,"waiting":1,"resends":0,"remaining":1},
"multiWait":{"caseId":"C4","writes":2,"receipts":2,"waiting":1,"resends":0,"remaining":1},
"multiFinal":{"caseId":"C4","writes":3,"receipts":3,"waiting":0,"resends":0,"remaining":0}
}
```
