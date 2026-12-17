# PLJ-11　데스크의 조사 계획 만들기

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/plan/ · feat/plj-11-plan

## 구현 범위와 판정

같은 사건·활성 위임의 sites 중 10.sites에 존재하는 첫 허용 출처를 택한다. extra.site를 지정하면 그 출처만 허용한다. extra.budget은 남은 정수 횟수로 0이면 OVER_BUDGET을 반환한다. 계획 단계에서 차감하지 않는다. ACCOUNT→lookup_profile, URL→get_post_public, COPY→submit_hash. extra.action이 있으면 권한과 기능표를 대조해 그 동작을 사용한다. 중단·거절 후 같은 계획을 반복하지 않는다. 사용자 선택이나 대조 지원이 없으면 다른 단서로 재계획한다.

도구별 목적과 본문은 다음과 같다. 조회는 lookup_profile(ACCOUNT, alias), get_post_public(PUBLIC, service·postId), match_past(FACE_PAST, query·filter), report_status(STATUS, requestId)다. 쓰기는 submit_report(REPORT, postId·formId·category·requestId), submit_hash(HASH), enroll_protection(PROTECT), cancel_protection(CANCEL)다. 뒤 세 쓰기는 kind·ref·requestId만 받는다. 지문은 Meta와 Reddit, 합성 보호와 해지는 Meta와 YouTube, 사칭 보호는 Meta에 한정한다. 과거 대조는 해당 출처의 기능과 비교기·판정 기준·별도 동의·한도가 모두 있어야 한다. 가상 site의 origin은 https://소문자사이트.example, network는 소문자사이트_mock이다. 발송 권한과 조회 권한을 섞지 않는다.

front 한 장이 필수다. left와 right를 각각 한 장까지 더한다. 얼굴 수가 하나일 때만 AuraFace 추출 상태를 확인한다. 비교기와 판정 기준 미비로 실제 과거 대조 계획은 0건이다. result는 faceDescriptor(키 status만), comparatorReady=false, criteriaReady=false다. status가 ok, no_face, unmeasured 중 하나면 선택 여부와 무관하게 HOLD다. 그 밖은 INVALID다. 강제 MATCH는 절대 허용하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| PLJ-05 | 단서 입력과 경로 선택 | caseId, kind, alias |
| PLJ-10 | 사이트와 기능 목록 선언 | network, sites, version, tools |
| extra | 별도 시험 입력과 사용자 답 | budget |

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
    "PLJ-05": {
      "caseId": "C1",
      "kind": "ACCOUNT",
      "alias": "demo"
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
      "budget": 6
    }
  },
  "expected": {
    "caseId": "C1",
    "site": "META",
    "action": "lookup_profile",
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
    "PLJ-05": {
      "caseId": "string",
      "kind": "string",
      "alias": "string"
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
      "budget": "integer"
    }
  },
  "output": {
    "caseId": "string",
    "site": "string",
    "action": "string",
    "remaining": "integer"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-04 목적별 동의와 위임 범위 관리 | 통합 접수 | C4 · F1 · 조회 위임 유효 (caseId, grant, sites, active, purposes) · C4 · Y1 · 조회 위임 유효 (caseId, grant, sites, active, purposes) · C4 · R2 · 조회 위임 유효 (caseId, grant, sites, active, purposes) |
| 받음 | PLJ-04 목적별 동의와 위임 범위 관리 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (caseId, grant, sites, purposes, active) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (caseId, grant, sites, purposes, active) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (caseId, grant, sites, purposes, active) · REDDIT · 비교기 미준비 · 대조 호출 없음 (caseId, grant, sites, purposes, active) |
| 받음 | PLJ-10 사이트와 기능 목록 선언 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) · REDDIT · 비교기 미준비 · 대조 호출 없음 (site, service, tool, supported, ready) |
| 받음 | PLJ-44 기기에서 기준 자료 준비와 해제 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) · REDDIT · 비교기 미준비 · 대조 호출 없음 (caseId, kind, query, discarded) |
| 받음 | PLJ-19 실패 분류와 다음 행동 선택 | 재검토 | 재계획 가능하고 잔여 한도가 있을 때만 |
| 받음 | PLJ-35 위임 철회와 종료 정리 | 중단 | 위임을 철회한 경로 중단 |
| 받음 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 다음 계획 · 실제 시도 후 줄어든 잔여량만 계획에서 사용합니다. |
| 받음 | PLJ-06 링크에서 글 번호 읽기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 받음 | PLJ-07 화면 캡처에서 글자만 인계 | 조건부 경로 | 캡처에서 읽고 당사자가 수정한 글자만 사용 |
| 받음 | PLJ-08 사본 지문 만들기와 폐기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 받음 | PLJ-09 과거 찾기와 향후 보호 선택 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 받음 | PLJ-18 출처별 후보 통합과 중복 제거 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 받음 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 받음 | PLJ-30 처리 현황과 접수 여부 조회 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 받음 | PLJ-38 사이트 보호 등록 해지 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 기본 입력 | 기본 시험 입력 (caseId, site, action, remaining) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 기본 입력 | 기본 시험 입력 (caseId, site, action, remaining) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 기본 입력 | 기본 시험 입력 (caseId, site, action, remaining) |
| 전달 | PLJ-25 지문·보호 등록 초안 만들기 | 기본 입력 | 기본 시험 입력 (caseId, site, action, remaining) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 기본 입력 | 기본 시험 입력 (caseId, site, action, remaining) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 기본 입력 | 기본 시험 입력 (caseId, site, action, remaining) |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 통합 접수 | C4 · F1 · 조회 한도 있음 (caseId, site, action, remaining) · C4 · Y1 · 조회 한도 있음 (caseId, site, action, remaining) · C4 · R2 · 조회 한도 있음 (caseId, site, action, remaining) · C4 · F1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, site, action, remaining) · C4 · Y1 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, site, action, remaining) · C4 · R2 · 쓰기 직전 잔여 한도와 위임 재확인 (caseId, site, action, remaining) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) · REDDIT · 비교기 미준비 · 대조 호출 없음 (caseId, site, action, remaining) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| demo · 위임 G1 / Meta 계정 조회 · 잔여 6회 | Meta 조회 · lookup_profile |
| 위임 범위 밖의 사이트 선택 | 다른 방법 선택 |
| 남은 횟수 0회 | 현재까지의 결과만 보고 |
| 예외 처리 | 남은 수단이 없거나 예산이 소진되면 결과와 미확인 이유를 남긴다. |
| 완료 기준 | 한 곳이 거절해도 다른 허용 경로만 남는다. |
| 첫 글과 다음 글 | 검색 6→5, 글 17 확인 5→4, Q1 전송 4→3, 글 18 확인 3→2, Q2 전송 2→1입니다. 같은 조사에서는 한도가 늘지 않습니다. |
| 글 17 전송 후 글 18을 계획 | 글 17 신고 후 3회, 글 18 확인과 신고 후 1회가 남습니다. 재계획도 같은 잔여량을 읽습니다. 재개 시 이전 조사는 0회입니다. 상태 확인과 본인 등록 해지는 각각 새 권한을 확인합니다. |
| 박준 · 브라우저 특징 추출 | 비교기와 기준이 없는 상태에서는 실제 과거 대조 호출이 0회입니다. J1 내부 대조는 합성 자료로 경계를 확인하는 독립 시험입니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |
| C4 · 세 게시물 신고 | 필요한 양식만 모으고 미완료된 영상 요청과 보낼 수 있는 요청을 분리합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-11","cases":[
{"name":"정상 기준","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-05":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"budget":6}},"expected":{"caseId":"C1","site":"META","action":"lookup_profile","remaining":6}},
{"name":"한도 소진","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-05":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"budget":0}},"expected":{"caseId":"C1","remaining":0,"code":"OVER_BUDGET"}},
{"name":"다른 출처","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"PLJ-05":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"budget":2,"site":"REDDIT"}},"expected":{"caseId":"C1","site":"REDDIT","action":"lookup_profile","remaining":2}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":false},"PLJ-05":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"},"PLJ-10":{"network":"desk","sites":{"META":"meta_mock","YOUTUBE":"youtube_mock","REDDIT":"reddit_mock"},"version":1,"tools":["lookup_profile","get_post_public","submit_hash","enroll_protection","report_status","match_past","submit_report","cancel_protection"]},"extra":{"budget":6}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-11.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-11.md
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
"hash":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},
"post":{"caseId":"C1","site":"META","action":"get_post_public","remaining":5},
"report":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},
"past":{"caseId":"C3","site":"YOUTUBE","action":"match_past","remaining":6},
"protect":{"caseId":"C3","site":"YOUTUBE","action":"enroll_protection","remaining":6},
"cancel":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":5},
"status":{"caseId":"C1","site":"META","action":"report_status","remaining":1},
"redditHash":{"caseId":"C2","site":"REDDIT","action":"submit_hash","remaining":5},
"budget":{"caseId":"C1","remaining":0,"code":"OVER_BUDGET"},
"second":{"caseId":"C1","site":"META","action":"submit_report","remaining":2},
"metaProtect":{"caseId":"C1","site":"META","action":"enroll_protection","remaining":6},
"readMeta":{"caseId":"C2","site":"META","action":"report_status","remaining":1},
"readReddit":{"caseId":"C2","site":"REDDIT","action":"report_status","remaining":1},
"readEnroll":{"caseId":"C3","site":"YOUTUBE","action":"report_status","remaining":1},
"readCancel":{"caseId":"C3","site":"YOUTUBE","action":"report_status","remaining":1},
"readFirst":{"caseId":"C1","site":"META","action":"report_status","remaining":1},
"sendHashmeta":{"caseId":"C2","site":"META","action":"submit_hash","remaining":6},
"sendHashreddit":{"caseId":"C2","site":"REDDIT","action":"submit_hash","remaining":5},
"sendDirect":{"caseId":"C2","site":"REDDIT","action":"submit_report","remaining":5},
"sendFake":{"caseId":"C3","site":"YOUTUBE","action":"submit_report","remaining":5},
"sendFirst":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},
"sendSecond":{"caseId":"C1","site":"META","action":"submit_report","remaining":2},
"sendProtect":{"caseId":"C3","site":"YOUTUBE","action":"enroll_protection","remaining":6},
"sendCancel":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":5},
"queryFakeHash":{"caseId":"C3","site":"META","action":"submit_hash","remaining":6},
"lookupYT":{"caseId":"C1","site":"YOUTUBE","action":"lookup_profile","remaining":5},
"lookupR":{"caseId":"C1","site":"REDDIT","action":"lookup_profile","remaining":4},
"lock":{"caseId":"C3","remaining":0,"code":"OVER_BUDGET"},
"lockedC2":{"caseId":"C2","remaining":0,"code":"OVER_BUDGET"},
"revokeOnce":{"caseId":"C3","site":"YOUTUBE","action":"cancel_protection","remaining":1},
"readyIG":{"caseId":"C1","site":"META","action":"submit_report","remaining":4},
"getIG":{"caseId":"C1","site":"META","action":"get_post_public","remaining":5},
"multiF1":{"caseId":"C4","site":"META","action":"get_post_public","remaining":6},
"multiF1Write":{"caseId":"C4","site":"META","action":"submit_report","remaining":3},
"multiY1":{"caseId":"C4","site":"YOUTUBE","action":"get_post_public","remaining":5},
"multiY1ReadyWrite":{"caseId":"C4","site":"YOUTUBE","action":"submit_report","remaining":1},
"multiR2":{"caseId":"C4","site":"REDDIT","action":"get_post_public","remaining":4},
"multiR2Write":{"caseId":"C4","site":"REDDIT","action":"submit_report","remaining":2},
"pastFacebook":{"caseId":"C3","site":"META","action":"GUIDANCE","remaining":6},
"pastInstagram":{"caseId":"C3","site":"META","action":"GUIDANCE","remaining":6},
"pastYoutube":{"caseId":"C3","site":"YOUTUBE","action":"GUIDANCE","remaining":6},
"pastReddit":{"caseId":"C3","site":"REDDIT","action":"GUIDANCE","remaining":6}
}
```
