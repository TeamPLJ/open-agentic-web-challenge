# PLJ-31　사건 카드와 경과 보고

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/report/ · feat/plj-31-timeline

## 구현 범위와 판정

04의 사건에 현재 요청별 결과를 합친다. 27의 접수, 28의 UNKNOWN_OUTCOME, 36의 상태를 구분한다. 동일 site·requestId는 더 큰 revision만 반영하며 유실에는 가짜 접수증을 만들지 않는다. extra.entries는 이전 항목 배열, extra.waiting은 발송 전 대기 배열이다. 새 결과에 맞는 service와 postId를 대기에서 제외한다. PENDING은 STATUS, UNKNOWN_OUTCOME은 STATUS_ONLY, NEEDS_INFO는 CHECK_ON_SITE다. 삭제 실증 없이는 deletionVerified=false다. 대기는 입력된 경우에만 waiting으로 탭에 남긴다.

사건별 한 응답을 처리한다. 27 대신 PLJ-28 또는 PLJ-36을 한 번에 하나만 받는다. RESOLVED는 VERIFY, REJECTED는 REVIEW_REASON, NO_ACTION은 SUPPORT_OFFER다. 이미 확인한 요청을 같은 순번 이하의 늦은 응답으로 바꾸지 않는다. 요청과 같은 site가 04.sites에 있어야 한다. 추가 대기 정보는 site·service·postId·state와 선택적 missing만 보관한다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-27 | 모의 접수와 중복 요청 방지 | site, requestId, receiptId, code, revision, service, postId |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| extra | 별도 시험 입력과 사용자 답 | now |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-27": {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "PENDING",
      "revision": 1,
      "service": "FACEBOOK",
      "postId": "17"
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
    "extra": {
      "now": "T0"
    }
  },
  "expected": {
    "caseId": "C1",
    "entries": [
      {
        "site": "META",
        "requestId": "Q1",
        "receiptId": "T1",
        "code": "PENDING",
        "next": "STATUS",
        "revision": 1,
        "service": "FACEBOOK",
        "postId": "17"
      }
    ],
    "deletionVerified": false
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
      "revision": "integer",
      "service": "string",
      "postId": "string"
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
    "extra": {
      "now": "string"
    }
  },
  "output": {
    "caseId": "string",
    "entries": [
      {
        "site": "string",
        "requestId": "string",
        "receiptId": "string",
        "code": "string",
        "next": "string",
        "revision": "integer",
        "service": "string",
        "postId": "string"
      }
    ],
    "deletionVerified": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-27 모의 접수와 중복 요청 방지 | 통합 접수 | C4 · F1 · 접수증 수신 (site, service, postId, requestId, receiptId, code, revision) · C4 · Y1 · 접수증 수신 (site, service, postId, requestId, receiptId, code, revision) · C4 · R2 · 접수증 수신 (site, service, postId, requestId, receiptId, code, revision) |
| 받음 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · 시간대 미입력 시 탭에 대기 표시 (site, service, postId, write, state, formId, reuse, required, missing) |
| 받음 | PLJ-26 목적지와 본문을 건별 승인 | 통합 접수 | C4 · 보완 후에도 승인 전에는 전송 0회 (caseId, site, approved, once) |
| 받음 | PLJ-36 가상 사이트 상태 응답 | 조건부 경로 | 현재 요청과 버전 일치 |
| 받음 | PLJ-03 별도 도움이 필요한 경우 안내 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 받음 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | CHECK_ON_SITE · 이미 진행 중인 경우 기존 카드에 확인 방법만 표시합니다. |
| 받음 | PLJ-23 서비스별 양식 9개와 지원 범위 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 받음 | PLJ-28 응답 유실과 중복 방지 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 받음 | PLJ-33 보완·거절·미조치와 지원 안내 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 받음 | PLJ-34 보호 등록 알림 수신 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 받음 | PLJ-35 위임 철회와 종료 정리 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 전달 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 기본 입력 | 기본 시험 입력 (caseId, entries, deletionVerified) |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 기본 입력 | 기본 시험 입력 (caseId, entries, deletionVerified) |
| 전달 | PLJ-42 공모전 제출물과 시연 인계 | 기본 입력 | 기본 시험 입력 (caseId, entries, deletionVerified) |
| 전달 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 통합 접수 | C4 · 첫 접수 · 접수 번호만 저장 (caseId, entries, waiting, deletionVerified) · C4 · 추가 승인 후 · 접수 번호만 저장 (caseId, entries, waiting, deletionVerified) |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 통합 접수 | C4 · 첫 접수 · 부분 접수와 중복 검사 (caseId, entries, waiting, deletionVerified) · C4 · 추가 승인 후 · 부분 접수와 중복 검사 (caseId, entries, waiting, deletionVerified) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 조회 요청 · 기존 접수와 유실·복원 건을 원래 번호로 재확인한다. |
| 전달 | PLJ-09 과거 찾기와 향후 보호 선택 | 문서 참조 | 찾기 선택 · 이미 올라간 글과 앞으로 올라올 글의 처리를 분리한다. |
| 전달 | PLJ-33 보완·거절·미조치와 지원 안내 | 문서 참조 | 보완 요청 · 원래 요청과 서비스, 글 번호를 함께 대조합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta · Q1 · 처리 대기 / C1 · 위임 G1 · 시점 T0 | 사건 카드 · Q1 · 처리 대기 |
| 다른 사건의 접수증 도착 | 다른 사건의 응답 제외 |
| 더 오래된 처리 결과 도착 | 직전 상태 유지 |
| 예외 처리 | 지연·중복·다른 사건 응답으로 기존 상태를 덮지 않는다. |
| 완료 기준 | 두 사이트의 접수·결과 불명과 경과를 나란히 표시하고 미확인을 보존한다. |
| 진행 중 또는 보완 | IN_PROGRESS는 기존 카드만 보존하고 확인 방법을 표시합니다. 보완은 본인 응답의 서비스·글 번호가 일치할 때만 엽니다. |
| QH1 대기와 QH2 유실 | 각 행에 원래 요청을 보존합니다. 조회 성공 시 동일 사이트·계정·번호만 갱신합니다. 최신 순번과 종료 상태를 지킵니다. 늦은 응답과 다른 사건은 버립니다. 해지 확인 이후의 활성 알림은 폐기합니다. |
| C4 · 세 게시물 신고 | 한 사건 카드 안에서 F1·R2는 접수 후 처리 대기, Y1은 시간대 확인 대기로 나눕니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-31","cases":[
{"name":"정상 기준","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"now":"T0"}},"expected":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","next":"STATUS","revision":1,"service":"FACEBOOK","postId":"17"}],"deletionVerified":false}},
{"name":"추가 확인","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-36":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"field":"capacity","service":"FACEBOOK","postId":"17"},"extra":{"now":"T0"}},"expected":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"field":"capacity","next":"CHECK_ON_SITE","service":"FACEBOOK","postId":"17"}],"deletionVerified":false}},
{"name":"미조치","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-36":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"service":"FACEBOOK","postId":"17"},"extra":{"now":"T0"}},"expected":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"next":"SUPPORT_OFFER","service":"FACEBOOK","postId":"17"}],"deletionVerified":false}},
{"name":"거절","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-36":{"site":"META","requestId":"Q1","receiptId":"T1","code":"REJECTED","revision":2,"reason":"SCOPE","service":"FACEBOOK","postId":"17"},"extra":{"now":"T0"}},"expected":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"REJECTED","revision":2,"reason":"SCOPE","next":"REVIEW_REASON","service":"FACEBOOK","postId":"17"}],"deletionVerified":false}},
{"name":"늦은 응답","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"now":"T0","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","next":"VERIFY","revision":2,"service":"FACEBOOK","postId":"17"}]}},"expected":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","next":"VERIFY","revision":2,"service":"FACEBOOK","postId":"17"}],"deletionVerified":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-27":{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","revision":1,"service":"FACEBOOK","postId":"17"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"now":"T0"}},"expected":{"code":"INVALID","write":false}},
{"name":"부분 접수 multiCard","input":{"PLJ-04":{"caseId":"C4","grant":"G43","sites":["REDDIT"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"PLJ-27":{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1},"extra":{"now":"T0","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","state":"NEED_INPUT","missing":["timeRange"]}]}},"expected":{"caseId":"C4","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","state":"NEED_INPUT","missing":["timeRange"]}],"deletionVerified":false}},
{"name":"부분 접수 multiFinal","input":{"PLJ-04":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},"PLJ-27":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","requestId":"Q42","receiptId":"T42","code":"PENDING","revision":1},"extra":{"now":"T0","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","state":"NEED_INPUT","missing":["timeRange"]}]}},"expected":{"caseId":"C4","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"},{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","requestId":"Q42","receiptId":"T42","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[],"deletionVerified":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-31.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-31.md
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
"mixed":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","next":"STATUS","revision":1},{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}],"deletionVerified":false},
"closed":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","next":"VERIFY","revision":2,"service":"FACEBOOK","postId":"17"}],"deletionVerified":false},
"fake":{"caseId":"C3","entries":[{"site":"YOUTUBE","requestId":"QD1","receiptId":"TD1","code":"PENDING","next":"STATUS","revision":1,"service":"YOUTUBE","postId":"51"}],"deletionVerified":false},
"two":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"PENDING","next":"STATUS","revision":1,"service":"FACEBOOK","postId":"17"},{"site":"META","requestId":"Q2","receiptId":"T2","code":"PENDING","next":"STATUS","revision":1,"service":"FACEBOOK","postId":"18"}],"deletionVerified":false},
"direct":{"caseId":"C2","entries":[{"site":"REDDIT","requestId":"QN1","receiptId":"TN1","code":"PENDING","next":"STATUS","revision":1,"service":"REDDIT","postId":"62"}],"deletionVerified":false},
"onlyMeta":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","next":"STATUS","revision":1}],"deletionVerified":false},
"recovered":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","requestId":"QH2","receiptId":"TH2","code":"PENDING","revision":1,"next":"STATUS"}],"deletionVerified":false},
"enrolled":{"caseId":"C3","entries":[{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1,"next":"MANAGE"}],"deletionVerified":false},
"enrollLost":{"caseId":"C3","entries":[{"site":"YOUTUBE","requestId":"QP1","code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}],"deletionVerified":false},
"cancelLost":{"caseId":"C3","entries":[{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1,"next":"MANAGE"},{"site":"YOUTUBE","requestId":"QC1","code":"UNKNOWN_OUTCOME","next":"STATUS_ONLY"}],"deletionVerified":false},
"cancelled":{"caseId":"C3","entries":[{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1,"next":"HISTORY"},{"site":"YOUTUBE","requestId":"QC1","receiptId":"TC1","code":"RESOLVED","registration":"Z1","enabled":false,"revision":1,"next":"CLOSED"}],"deletionVerified":false},
"help":{"caseId":"C1","entries":[],"next":"GUIDANCE","deletionVerified":false},
"later":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":3,"next":"VERIFY","service":"FACEBOOK","postId":"17"}],"deletionVerified":false},
"helpOnly":{"entries":[],"next":"GUIDANCE","deletionVerified":false},
"queryFakeHash":{"caseId":"C3","entries":[{"site":"META","requestId":"QX1","receiptId":"TX1","code":"PENDING","next":"STATUS","revision":1}],"deletionVerified":false},
"pendingHelp":{"caseId":"C2","entries":[{"site":"META","requestId":"QH1","receiptId":"TH1","code":"PENDING","next":"STATUS","revision":1},{"site":"REDDIT","requestId":"QH2","code":"UNKNOWN_OUTCOME","next":"CHECK_MAIL"}],"deletionVerified":false},
"need":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"field":"capacity","next":"CHECK_ON_SITE","service":"FACEBOOK","postId":"17"}],"deletionVerified":false},
"reject":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"REJECTED","revision":2,"reason":"SCOPE","next":"REVIEW_REASON","service":"FACEBOOK","postId":"17"}],"deletionVerified":false},
"untouched":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"next":"SUPPORT_OFFER","service":"FACEBOOK","postId":"17"}],"deletionVerified":false},
"notice":{"caseId":"C3","entries":[{"site":"YOUTUBE","requestId":"QP1","receiptId":"TP1","code":"RESOLVED","registration":"Z1","enabled":true,"revision":1,"next":"MANAGE"}],"next":"REVIEW_NOTICE","deletionVerified":false},
"late":{"caseId":"C1","entries":[{"site":"META","requestId":"Q1","receiptId":"T1","code":"RESOLVED","revision":3,"next":"VERIFY","service":"FACEBOOK","postId":"17"}],"deletionVerified":false},
"empty":{"entries":[],"next":"GUIDANCE","deletionVerified":false},
"progress":{"caseId":"C1","entries":[],"code":"IN_PROGRESS","next":"CHECK_ON_SITE","deletionVerified":false},
"multiCard":{"caseId":"C4","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","state":"NEED_INPUT","missing":["timeRange"]}],"deletionVerified":false},
"multiWait":{"caseId":"C4","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","state":"AWAIT_APPROVAL"}],"deletionVerified":false},
"multiFinal":{"caseId":"C4","entries":[{"site":"META","service":"FACEBOOK","postId":"17","requestId":"Q41","receiptId":"T41","code":"PENDING","revision":1,"next":"STATUS"},{"site":"REDDIT","service":"REDDIT","postId":"62","requestId":"Q43","receiptId":"T43","code":"PENDING","revision":1,"next":"STATUS"},{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","requestId":"Q42","receiptId":"T42","code":"PENDING","revision":1,"next":"STATUS"}],"waiting":[],"deletionVerified":false}
}
```
