# PLJ-12　다른 출처의 에이전트 열기

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/session/ · feat/plj-12-origin

## 구현 범위와 판정

37.ready와 남은 횟수, 04의 사건·출처·목적 범위, 10.sites[site]와 extra.exact, 정확한 https://{소문자 site}.example을 대조한다. 출처나 정의 탐색 동의가 없으면 ORIGIN_DENIED, 정의 불일치는 INVALID다. 도구는 호출하지 않는다. 검증된 origin, network와 extra.account(가상 기본 TEST), 새 session을 묶고 11.remaining을 유지한다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

실패의 site는 계획의 site를 사용한다. 세션은 새 연결에서만 발급한다.

**번호 발급**　새 session가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedSession(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"site":"META","code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-11 | 데스크의 조사 계획 만들기 | caseId, site, action, remaining |
| PLJ-37 | 브라우저 실행과 기본 라우터 | network, router, ready, context |
| PLJ-10 | 사이트와 기능 목록 선언 | network, sites, version, tools |
| extra | 별도 시험 입력과 사용자 답 | manifestConsent, discoverConsent, exact, origin, issuedSession |

### 기준 입력과 출력

```json
{
  "input": {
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
    "PLJ-11": {
      "caseId": "C1",
      "site": "META",
      "action": "lookup_profile",
      "remaining": 6
    },
    "PLJ-37": {
      "network": "desk",
      "router": "default",
      "ready": true,
      "context": "private"
    },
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
      "manifestConsent": true,
      "discoverConsent": true,
      "exact": "meta_mock",
      "origin": "https://meta.example",
      "issuedSession": "S1"
    }
  },
  "expected": {
    "caseId": "C1",
    "grant": "G1",
    "site": "META",
    "origin": "https://meta.example",
    "network": "meta_mock",
    "session": "S1",
    "account": "TEST",
    "remaining": 6
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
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
    "PLJ-11": {
      "caseId": "string",
      "site": "string",
      "action": "string",
      "remaining": "integer"
    },
    "PLJ-37": {
      "network": "string",
      "router": "string",
      "ready": "boolean",
      "context": "string"
    },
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
      "manifestConsent": "boolean",
      "discoverConsent": "boolean",
      "exact": "string",
      "origin": "string",
      "issuedSession": "string"
    }
  },
  "output": {
    "caseId": "string",
    "grant": "string",
    "site": "string",
    "origin": "string",
    "network": "string",
    "session": "string",
    "account": "string",
    "remaining": "integer"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-11 데스크의 조사 계획 만들기 | 통합 접수 | C4 · F1 · 조회 한도 있음 (caseId, site, action, remaining) · C4 · Y1 · 조회 한도 있음 (caseId, site, action, remaining) · C4 · R2 · 조회 한도 있음 (caseId, site, action, remaining) · C4 · F1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, site, action, remaining) · C4 · Y1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, site, action, remaining) · C4 · R2 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, site, action, remaining) |
| 받음 | PLJ-11 데스크의 조사 계획 만들기 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (caseId, site, action, remaining) · INSTAGRAM · 동의·기능·한도 충족 (caseId, site, action, remaining) · YOUTUBE · 동의·기능·한도 충족 (caseId, site, action, remaining) · REDDIT · 동의·기능·한도 충족 (caseId, site, action, remaining) |
| 받음 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 출처 세션 · 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| 받음 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 문서 참조 | 출처 세션 · 상대 정의는 승인 뒤에 읽고 호출자 브라우저에서 실행한다. |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-18 출처별 후보 통합과 중복 제거 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 기본 입력 | 기본 시험 입력 (site, code) |
| 전달 | PLJ-25 지문·보호 등록 초안 만들기 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-34 보호 등록 알림 수신 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-38 사이트 보호 등록 해지 | 기본 입력 | 기본 시험 입력 (caseId, grant, site, origin, network, session, account, remaining) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 통합 접수 | C4 · F1 · 출처와 세션 검증 (caseId, grant, site, origin, account, session, network, remaining) · C4 · Y1 · 출처와 세션 검증 (caseId, grant, site, origin, account, session, network, remaining) · C4 · R2 · 출처와 세션 검증 (caseId, grant, site, origin, account, session, network, remaining) · C4 · F1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, grant, site, origin, account, session, network, remaining) · C4 · Y1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, grant, site, origin, account, session, network, remaining) · C4 · R2 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, grant, site, origin, account, session, network, remaining) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) · INSTAGRAM · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) · YOUTUBE · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) · REDDIT · 동의·기능·한도 충족 (caseId, grant, site, origin, network, session, account, remaining) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta · meta_mock / 위임 G1 · 정의 읽기와 탐색 | 연결 S1 · 계정 TEST |
| 출처 읽기를 거절 | 거절한 접촉 차단 |
| 실제 연결 이름이 다름 | 연결 거부 · INVALID |
| 예외 처리 | 이름·출처·응답 형식이 다르면 INVALID, 거절은 ORIGIN_DENIED로 알린다. |
| 완료 기준 | 거절한 곳은 첫 네트워크 요청조차 없고 다른 이름도 열지 않는다. |
| 연결 거부 | 이름·정의가 맞지 않으면 INVALID를 반환합니다. 해당 도구를 호출하지 않고 중단 이유를 알립니다. |
| 주소가 다른 출처로 바뀜 | 공개 GET은 자격을 싣지 않습니다. 새 출처와 목적을 제시하고 동의받은 뒤에만 읽습니다. 출처 거절·잘못된 이름·CORS 실패 시 대상 호출을 멈추고 이유를 표시합니다. |
| 정승희 · 두 모델 교차검증 | C3 단일 영상 예시는 GD·SD입니다. 다른 서비스는 해당 출처의 동의와 세션을 다시 확인합니다. 조건을 충족한 가상 사이트마다 match_past를 한 번씩 계산합니다. 서버 내부 판정과 선택은 추가 호출이 없습니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |
| C4 · 세 게시물 신고 | 가상 Meta와 Reddit의 출처 허용은 서로 대체할 수 없습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-12","cases":[
{"name":"정상 기준","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"PLJ-37":{"network":"desk","router":"default","ready":true,"context":"private"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"manifestConsent":true,"discoverConsent":true,"exact":"meta_mock","origin":"https://meta.example","issuedSession":"S1"}},"expected":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":6}},
{"name":"정의 읽기 거절","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"PLJ-37":{"network":"desk","router":"default","ready":true,"context":"private"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"manifestConsent":false,"discoverConsent":true,"exact":"meta_mock","origin":"https://meta.example"}},"expected":{"site":"META","code":"ORIGIN_DENIED"}},
{"name":"네트워크 불일치","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-11":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6},"PLJ-37":{"network":"desk","router":"default","ready":true,"context":"private"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"manifestConsent":true,"discoverConsent":true,"exact":"other","origin":"https://meta.example"}},"expected":{"site":"META","code":"INVALID"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-12.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-12.md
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
"hash":{"caseId":"C2","grant":"GH","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SH","account":"TEST","remaining":6},
"past":{"caseId":"C3","grant":"GD","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SD","account":"TEST","remaining":6},
"protect":{"caseId":"C3","grant":"GP","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SP","account":"TEST","remaining":6},
"cancel":{"caseId":"C3","grant":"GC","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC","account":"TEST","remaining":5},
"denied":{"site":"META","code":"ORIGIN_DENIED"},
"redditHash":{"caseId":"C2","grant":"GH","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SRH","account":"TEST","remaining":5},
"direct":{"caseId":"C2","grant":"GN","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SN","account":"TEST","remaining":6},
"second":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":2},
"metaProtect":{"caseId":"C1","grant":"GMP","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SMP","account":"TEST","remaining":6},
"readMeta":{"caseId":"C2","grant":"GSQH1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQH1","account":"TEST","remaining":1},
"readReddit":{"caseId":"C2","grant":"GSQH2","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SSQH2","account":"TEST","remaining":1},
"readEnroll":{"caseId":"C3","grant":"GSQP1","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SSQP1","account":"TEST","remaining":1},
"readCancel":{"caseId":"C3","grant":"GSQC1","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SSQC1","account":"TEST","remaining":1},
"readFirst":{"caseId":"C1","grant":"GSQ1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SSQ1","account":"TEST","remaining":1},
"queryFakeHash":{"caseId":"C3","grant":"GX","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SX","account":"TEST","remaining":6},
"notice":{"caseId":"C3","grant":"GZ","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SZ","account":"TEST","remaining":0},
"lookupYT":{"caseId":"C1","grant":"GY","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SY","account":"TEST","remaining":5},
"lookupR":{"caseId":"C1","grant":"GR","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SR","account":"TEST","remaining":4},
"readAgain":{"caseId":"C2","grant":"GAR","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SAR","account":"TEST","remaining":1},
"checkMeta":{"caseId":"C1","grant":"G2M","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S2M","account":"TEST","remaining":6},
"invalid":{"site":"META","code":"INVALID"},
"revokeOnce":{"caseId":"C3","grant":"GC2","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SC2","account":"TEST","remaining":1},
"readyFirst":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":4},
"readySecond":{"caseId":"C1","grant":"G1","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S1","account":"TEST","remaining":2},
"readyDirect":{"caseId":"C2","grant":"GN","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SN","account":"TEST","remaining":5},
"readyFake":{"caseId":"C3","grant":"GD","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SD","account":"TEST","remaining":4},
"readyIG":{"caseId":"C1","grant":"G2M","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S2M","account":"TEST","remaining":4},
"fromIG":{"caseId":"C1","grant":"G2M","site":"META","origin":"https://meta.example","network":"meta_mock","session":"S2M","account":"TEST","remaining":5},
"multiF1":{"caseId":"C4","grant":"G41","site":"META","origin":"https://meta.example","account":"TEST","session":"S41","network":"meta_mock","remaining":6},
"multiF1Write":{"caseId":"C4","grant":"G41","site":"META","origin":"https://meta.example","account":"TEST","session":"S41","network":"meta_mock","remaining":3},
"multiY1":{"caseId":"C4","grant":"G42","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"S42","network":"youtube_mock","remaining":5},
"multiY1ReadyWrite":{"caseId":"C4","grant":"G42","site":"YOUTUBE","origin":"https://youtube.example","account":"TEST","session":"S42","network":"youtube_mock","remaining":1},
"multiR2":{"caseId":"C4","grant":"G43","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"S43","network":"reddit_mock","remaining":4},
"multiR2Write":{"caseId":"C4","grant":"G43","site":"REDDIT","origin":"https://reddit.example","account":"TEST","session":"S43","network":"reddit_mock","remaining":2},
"pastFacebook":{"caseId":"C3","grant":"GFP","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SFP","account":"TEST","remaining":6},
"pastInstagram":{"caseId":"C3","grant":"GIP","site":"META","origin":"https://meta.example","network":"meta_mock","session":"SIP","account":"TEST","remaining":6},
"pastYoutube":{"caseId":"C3","grant":"GDP","site":"YOUTUBE","origin":"https://youtube.example","network":"youtube_mock","session":"SDP","account":"TEST","remaining":6},
"pastReddit":{"caseId":"C3","grant":"GRP","site":"REDDIT","origin":"https://reddit.example","network":"reddit_mock","session":"SRP","account":"TEST","remaining":6}
}
```
