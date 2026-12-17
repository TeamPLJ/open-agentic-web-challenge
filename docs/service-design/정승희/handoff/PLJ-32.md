# PLJ-32　여러 요청을 담은 사건 파일 복원

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/restore/ · feat/plj-32-restore

## 구현 범위와 판정

save=true면 31.entries에서 site와 requestId만 순서대로 추출한다. 같은 쌍은 최초 한 번만 남긴다. PENDING과 UNKNOWN_OUTCOME을 포함하고 waiting은 제외한다. version=1, caseId, requests만 저장한다. save=false면 PLJ-31 없이 extra.file에서 이 세 키와 요청 두 키만 허용하고 version을 제외한 caseId와 requests를 반환한다. 중복·빈 번호·잘못된 타입·알 수 없는 출처·추가 키를 거부한다. 권한·답·한도·승인·접수 사실을 자동 복원하지 않는다.

저장할 때 extra.version은 정수 1이다. 복원은 extra.save=false와 extra.file만 받는다. 파일에 같은 site와 requestId가 두 번 오면 거절한다. 허용 site는 META, YOUTUBE, REDDIT이다.

## 복원 조회의 허용 범위

report_status는 원래 사이트 하나와 STATUS 목적 하나로 새로 위임한다. requestIds는 공백 없는 문자열을 담은 비어 있지 않은 배열이어야 한다. 목록 누락·빈 목록·번호 불일치·출처 혼합·목적 혼합이면 INVALID다. 04는 agree=true인 STATUS 단독 발급에 이 조건을 적용한다. 30은 28의 원래 번호를 검사한다. 13은 30의 결과를 그대로 받은 extra.body.requestId를 전송 직전에 다시 대조하고 실패 시 attempted=false를 반환한다. 복원 파일에서 권한이나 한도를 복구하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-31 | 사건 카드와 경과 보고 | caseId, entries, deletionVerified |
| extra | 별도 시험 입력과 사용자 답 | save, version |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-31": {
      "caseId": "C2",
      "entries": [
        {
          "site": "META",
          "requestId": "QH1",
          "receiptId": "TH1",
          "code": "PENDING",
          "next": "STATUS",
          "revision": 1
        },
        {
          "site": "REDDIT",
          "requestId": "QH2",
          "code": "UNKNOWN_OUTCOME",
          "next": "STATUS_ONLY"
        }
      ],
      "deletionVerified": false
    },
    "extra": {
      "save": true,
      "version": 1
    }
  },
  "expected": {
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
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-31": {
      "caseId": "string",
      "entries": [
        {
          "site": "string",
          "requestId": "string",
          "receiptId": "string",
          "code": "string",
          "next": "string",
          "revision": "integer"
        }
      ],
      "deletionVerified": "boolean"
    },
    "extra": {
      "save": "boolean",
      "version": "integer"
    }
  },
  "output": {
    "version": "integer",
    "caseId": "string",
    "requests": [
      {
        "site": "string",
        "requestId": "string"
      }
    ]
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-31 사건 카드와 경과 보고 | 통합 접수 | C4 · 첫 접수 · 접수 번호만 저장 (caseId, entries, waiting, deletionVerified) · C4 · 추가 승인 후 · 접수 번호만 저장 (caseId, entries, waiting, deletionVerified) |
| 받음 | PLJ-01 사건 시작과 재개 | 문서 참조 | 사건 파일 · 이전의 모든 요청 번호를 선택 저장하고 다시 연다. |
| 받음 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 복원한 요청 · 기존 사이트·요청 번호만 읽고 계정과 새 조회 권한은 별도로 다시 확인합니다. |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 기본 입력 | 기본 시험 입력 (version, caseId, requests) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 조건부 경로 | 새 탭에서 기존 번호만 복원 |
| 전달 | PLJ-04 목적별 동의와 위임 범위 관리 | 문서 참조 | 위임 · 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| 전달 | PLJ-01 사건 시작과 재개 | 문서 참조 | 접수 경로 · 처음 상담하는 사람과 진행 상황을 보러 온 사람을 구분한다. |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 문서 참조 | 출처 세션 · 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| 전달 | PLJ-36 가상 사이트 상태 응답 | 문서 참조 | 대상 복구 · 새 동의와 원래 번호를 거쳐 본인 신고의 대상만 다시 확인합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta QH1 · Reddit QH2 / 버전 1 · 요청 2건 | 복원 목록 · C2 · 요청 2건 |
| 지원하지 않는 파일 버전 | 파일 전체 거부 |
| 같은 사이트와 번호가 두 번 있음 | 복원 중지 · 중복 안내 |
| 예외 처리 | 중복·추가 필드·지원 밖 출처·잘못된 버전은 파일 전체를 거부한다. |
| 완료 기준 | 두 요청을 복원하고 필요한 사이트에 새 승인을 받기 전에는 요청하지 않는다. |
| 복원 뒤 대상 확인 | 위치·권한·남은 한도를 파일에서 읽지 않습니다. 본인이 다시 로그인한 사이트에서 원래 번호로만 조회합니다. 이력을 모르면 재시도는 0회입니다. |
| 새 탭에서 사건 복원 | 파일에는 version·caseId·requests만 둡니다. 각 요청의 site와 requestId로 새 로그인 뒤 본인 소유와 상태를 다시 확인합니다. 알 수 없는 잔여 한도는 0입니다. 위임·재시도 권리·접수증·등록 번호를 파일에서 신뢰하지 않습니다. |
| C4 | 접수한 두 번호만 저장합니다. 새 탭에서는 미전송 위치와 답변, 동의와 승인을 다시 확인합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-32","cases":[
{"name":"정상 기준","input":{"PLJ-31":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","next":"STATUS","revision":1},{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}],"deletionVerified":false},"extra":{"save":true,"version":1}},"expected":{"version":1,"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]}},
{"name":"새 탭 복원","input":{"extra":{"save":false,"file":{"version":1,"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]}}},"expected":{"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]}},
{"name":"복원 파일에 승인 섞임","input":{"extra":{"save":false,"file":{"version":1,"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}],"approved":true}}},"expected":{"code":"INVALID"}},
{"name":"버전 오류","input":{"PLJ-31":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","next":"STATUS","revision":1},{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}],"deletionVerified":false},"extra":{"save":true,"version":2}},"expected":{"code":"INVALID"}},
{"name":"대기 제외","input":{"PLJ-31":{"caseId":"C4","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","state":"NEED_INPUT","missing":["timeRange"]}],"deletionVerified":false},"extra":{"save":true,"version":1}},"expected":{"version":1,"caseId":"C4","requests":[{"site":"META","requestId":"Q41"},{"site":"REDDIT","requestId":"Q43"}]}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-32.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-32.md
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
"restored":{"caseId":"C2","site":"REDDIT","requestId":"QH2"},
"enrolled":{"version":1,"caseId":"C3","requests":[{"site":"YOUTUBE","requestId":"QP1"}]},
"cancelLost":{"version":1,"caseId":"C3","requests":[{"site":"YOUTUBE","requestId":"QP1"},{"site":"YOUTUBE","requestId":"QC1"}]},
"bad":{"code":"INVALID"},
"restoredList":{"caseId":"C2","requests":[{"site":"META","requestId":"QH1"},{"site":"REDDIT","requestId":"QH2"}]},
"q1":{"version":1,"caseId":"C1","requests":[{"site":"META","requestId":"Q1"}]},
"multiCard":{"version":1,"caseId":"C4","requests":[{"site":"META","requestId":"Q41"},{"site":"REDDIT","requestId":"Q43"}]},
"multiWait":{"version":1,"caseId":"C4","requests":[{"site":"META","requestId":"Q41"},{"site":"REDDIT","requestId":"Q43"}]},
"multiFinal":{"version":1,"caseId":"C4","requests":[{"site":"META","requestId":"Q41"},{"site":"REDDIT","requestId":"Q43"},{"site":"YOUTUBE","requestId":"Q42"}]}
}
```
