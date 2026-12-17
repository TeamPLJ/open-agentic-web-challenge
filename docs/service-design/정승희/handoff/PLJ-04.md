# PLJ-04　목적별 동의와 위임 범위 관리

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/consent/ · feat/plj-04-grant

## 구현 범위와 판정

agree가 false면 caseId와 active=false만 반환하고, true일 때만 grant를 발급한다. 사이트와 목적은 빈 배열을 금지하고 중복을 제거하되 순서를 유지한다. ACCOUNT, PUBLIC, REPORT, STATUS, HASH, FACE_PAST, PROTECT, NOTICE, CANCEL은 서로 대체할 수 없다. STATUS 전용 재조회는 extra.requestIds에 해당하는 번호로 한정하고 CANCEL·NOTICE는 extra.registration에 묶는다. 선택한 범위를 그대로 돌려준다. 다른 사건, 다른 출처, 철회한 목적에는 재사용할 수 없다.

**번호 발급**　새 grant가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedGrant(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 복원 조회의 허용 범위

report_status는 원래 사이트 하나와 STATUS 목적 하나로 새로 위임한다. requestIds는 공백 없는 문자열을 담은 비어 있지 않은 배열이어야 한다. 목록 누락·빈 목록·번호 불일치·출처 혼합·목적 혼합이면 INVALID다. 04는 agree=true인 STATUS 단독 발급에 이 조건을 적용한다. 30은 28의 원래 번호를 검사한다. 13은 30의 결과를 그대로 받은 extra.body.requestId를 전송 직전에 다시 대조하고 실패 시 attempted=false를 반환한다. 복원 파일에서 권한이나 한도를 복구하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-02 | 피해 유형·대상·지역 확인 | caseId, type, region, subject |
| extra | 별도 시험 입력과 사용자 답 | purposes, sites, agree, issuedGrant |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-02": {
      "caseId": "C1",
      "type": "IMPERSONATION",
      "region": "KR",
      "subject": "SELF_ADULT"
    },
    "extra": {
      "purposes": [
        "ACCOUNT",
        "PUBLIC",
        "REPORT",
        "STATUS"
      ],
      "sites": [
        "META",
        "YOUTUBE",
        "REDDIT"
      ],
      "agree": true,
      "issuedGrant": "G1"
    }
  },
  "expected": {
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
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-02": {
      "caseId": "string",
      "type": "string",
      "region": "string",
      "subject": "string"
    },
    "extra": {
      "purposes": [
        "string"
      ],
      "sites": [
        "string"
      ],
      "agree": "boolean",
      "issuedGrant": "string"
    }
  },
  "output": {
    "caseId": "string",
    "grant": "string",
    "sites": [
      "string"
    ],
    "purposes": [
      "string"
    ],
    "active": "boolean"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-02 피해 유형·대상·지역 확인 | 통합 접수 | C4 · F1 · 사건과 대상별 위임 (caseId, type, region, subject) · C4 · Y1 · 사건과 대상별 위임 (caseId, type, region, subject) · C4 · R2 · 사건과 대상별 위임 (caseId, type, region, subject) |
| 받음 | PLJ-09 과거 찾기와 향후 보호 선택 | 문서 참조 | 위임 · 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| 받음 | PLJ-32 여러 요청을 담은 사건 파일 복원 | 문서 참조 | 위임 · 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| 받음 | PLJ-35 위임 철회와 종료 정리 | 문서 참조 | 위임 · 동의한 사건·상대·목적만 조사하고 언제든 철회할 수 있게 한다. |
| 전달 | PLJ-05 단서 입력과 경로 선택 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-07 화면 캡처에서 글자만 인계 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-08 사본 지문 만들기와 폐기 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-12 다른 출처의 에이전트 열기 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-18 출처별 후보 통합과 중복 제거 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-21 세 유형별 근거와 후보 연결 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-25 지문·보호 등록 초안 만들기 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-30 처리 현황과 접수 여부 조회 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, requestIds, active) |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-34 보호 등록 알림 수신 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, registration, active) |
| 전달 | PLJ-35 위임 철회와 종료 정리 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | PLJ-38 사이트 보호 등록 해지 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active, registration) |
| 전달 | PLJ-44 기기에서 기준 자료 준비와 해제 | 기본 입력 | 기본 시험 입력 (caseId, grant, sites, purposes, active) |
| 전달 | CORE-05 서버 보관 없이 대조 가능한지 시험 | 코어 검증 | 장기 보관을 끈 시험 환경 |
| 전달 | PLJ-05 단서 입력과 경로 선택 | 통합 접수 | C4 · F1 · 단서 사용 허용 (caseId, grant, sites, active, purposes) · C4 · Y1 · 단서 사용 허용 (caseId, grant, sites, active, purposes) · C4 · R2 · 단서 사용 허용 (caseId, grant, sites, active, purposes) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 통합 접수 | C4 · F1 · 조회 위임 유효 (caseId, grant, sites, active, purposes) · C4 · Y1 · 조회 위임 유효 (caseId, grant, sites, active, purposes) · C4 · R2 · 조회 위임 유효 (caseId, grant, sites, active, purposes) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · F1 · 위임과 신청 목적 (caseId, grant, sites, active, purposes) · C4 · Y1 · 위임과 신청 목적 (caseId, grant, sites, active, purposes) · C4 · R2 · 위임과 신청 목적 (caseId, grant, sites, active, purposes) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 통합 접수 | C4 · F1 · 목적과 권한 재확인 (caseId, grant, sites, active, purposes) · C4 · Y1 · 목적과 권한 재확인 (caseId, grant, sites, active, purposes) · C4 · R2 · 목적과 권한 재확인 (caseId, grant, sites, active, purposes) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 과거 대조 | FACEBOOK · 동의·기능·한도 충족 (caseId, grant, sites, purposes, active) · INSTAGRAM · 동의·기능·한도 충족 (caseId, grant, sites, purposes, active) · YOUTUBE · 동의·기능·한도 충족 (caseId, grant, sites, purposes, active) · REDDIT · 동의·기능·한도 충족 (caseId, grant, sites, purposes, active) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 사칭 · 성인 본인 / 세 사이트 · 신고 등 네 목적 | 위임 G1 · 선택한 범위만 |
| 목적을 고르지 않음 | 범위를 먼저 선택 |
| 신고만 거절 | 거절한 방법은 제외 |
| 예외 처리 | 거절·만료·철회한 범위에서는 이전 승인을 사용하지 않는다. |
| 완료 기준 | 과거 조회 동의만으로 보호 등록이나 전송이 열리지 않는다. |
| 동의 화면 | 국·영문에서 모든 항목은 미리 체크하지 않습니다. 항목·목적·전달처·보관 기간·거절 영향을 알리고 AI 직접 호출과 중계, 국외 이전을 구분합니다. 아동용 쉬운 설명과 보호자 확인을 제공합니다. |
| AI 전달 거절 · 공개 확인만 선택 | GM은 Meta의 PUBLIC만 열고 AI를 거치지 않는 직접 안내를 남깁니다. AI·생체·국외 이전 등 미동의 경로는 호출 0회입니다. 철회 즉시 기존 승인을 없앱니다. |
| 정승희 · 두 모델 교차검증 | 시연 기준으로 본인 사진을 두 장 이상 받습니다. 예시는 두 장입니다. 세 장 평균을 쓴 실험 조건은 별도로 기록합니다. 과거 대조는 별도 동의입니다. 거절해도 직접 준 주소는 따로 확인할 수 있습니다. |
| C4 · 세 게시물 신고 | 같은 답의 재사용과 각 사이트로 보낼 항목을 구분해 동의받습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-04","cases":[
{"name":"정상 기준","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"sites":["META","YOUTUBE","REDDIT"],"agree":true,"issuedGrant":"G1"}},"expected":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true}},
{"name":"동의 거절","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"sites":["META","YOUTUBE","REDDIT"],"agree":false}},"expected":{"caseId":"C1","active":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"sites":["META","YOUTUBE","REDDIT"],"agree":"false"}},"expected":{"code":"INVALID","write":false}},
{"name":"제한 위임","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["PUBLIC"],"sites":["META","META"],"agree":true,"issuedGrant":"G1"}},"expected":{"caseId":"C1","grant":"G1","sites":["META"],"purposes":["PUBLIC"],"active":true}},
{"name":"조회 범위 · 누락","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["STATUS"],"sites":["META"],"agree":true,"issuedGrant":"G1"}},"expected":{"code":"INVALID","write":false}},
{"name":"조회 범위 · 빈 목록","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["STATUS"],"sites":["META"],"agree":true,"issuedGrant":"G1","requestIds":[]}},"expected":{"code":"INVALID","write":false}},
{"name":"조회 범위 · 빈 번호","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["STATUS"],"sites":["META"],"agree":true,"issuedGrant":"G1","requestIds":[" "]}},"expected":{"code":"INVALID","write":false}},
{"name":"재조회 위임","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"extra":{"purposes":["STATUS"],"sites":["META"],"agree":true,"issuedGrant":"G1","requestIds":["Q9"]}},"expected":{"caseId":"C1","grant":"G1","sites":["META"],"purposes":["STATUS"],"active":true,"requestIds":["Q9"]}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-04.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-04.md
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
"copy":{"caseId":"C2","grant":"GH","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},
"fake":{"caseId":"C3","grant":"GD","sites":["YOUTUBE"],"purposes":["FACE_PAST","PUBLIC","REPORT","STATUS"],"active":true},
"protect":{"caseId":"C3","grant":"GP","sites":["YOUTUBE"],"purposes":["PROTECT","STATUS"],"active":true},
"cancel":{"caseId":"C3","grant":"GC","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1"},
"denied":{"caseId":"C1","active":false},
"direct":{"caseId":"C2","grant":"GN","sites":["REDDIT"],"purposes":["PUBLIC","REPORT","STATUS"],"active":true},
"noAI":{"caseId":"C1","grant":"GM","sites":["META"],"purposes":["PUBLIC"],"active":true},
"copyFake":{"caseId":"C3","grant":"GX","sites":["META","REDDIT"],"purposes":["HASH","STATUS"],"active":true},
"metaProtect":{"caseId":"C1","grant":"GMP","sites":["META"],"purposes":["PROTECT","STATUS"],"active":true},
"readMeta":{"caseId":"C2","grant":"GSQH1","sites":["META"],"purposes":["STATUS"],"requestIds":["QH1"],"active":true},
"readReddit":{"caseId":"C2","grant":"GSQH2","sites":["REDDIT"],"purposes":["STATUS"],"requestIds":["QH2"],"active":true},
"readEnroll":{"caseId":"C3","grant":"GSQP1","sites":["YOUTUBE"],"purposes":["STATUS"],"requestIds":["QP1"],"active":true},
"readCancel":{"caseId":"C3","grant":"GSQC1","sites":["YOUTUBE"],"purposes":["STATUS"],"requestIds":["QC1"],"active":true,"registration":"Z1"},
"readFirst":{"caseId":"C1","grant":"GSQ1","sites":["META"],"purposes":["STATUS"],"requestIds":["Q1"],"active":true},
"notify":{"caseId":"C3","grant":"GZ","sites":["YOUTUBE"],"purposes":["NOTICE"],"registration":"Z1","active":true},
"notifyOff":{"caseId":"C3","grant":"GZ","active":false},
"directFake":{"caseId":"C3","grant":"GA","sites":["YOUTUBE"],"purposes":["PUBLIC","REPORT","STATUS"],"active":true},
"forum":{"caseId":"C1","grant":"GR","sites":["REDDIT"],"purposes":["ACCOUNT","PUBLIC"],"active":true},
"video":{"caseId":"C1","grant":"GY","sites":["YOUTUBE"],"purposes":["ACCOUNT","PUBLIC"],"active":true},
"readAgain":{"caseId":"C2","grant":"GAR","sites":["REDDIT"],"purposes":["STATUS"],"requestIds":["QH2"],"active":true},
"no":{"caseId":"C3","active":false},
"checkMeta":{"caseId":"C1","grant":"G2M","sites":["META"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},
"restoreBlock":{"active":false,"caseId":"C2"},
"revokeOnce":{"caseId":"C3","grant":"GC2","sites":["YOUTUBE"],"purposes":["CANCEL"],"active":true,"registration":"Z1","requestIds":["QC1"]},
"multiF1":{"caseId":"C4","grant":"G41","sites":["META"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},
"multiY1":{"caseId":"C4","grant":"G42","sites":["YOUTUBE"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},
"multiR2":{"caseId":"C4","grant":"G43","sites":["REDDIT"],"active":true,"purposes":["PUBLIC","REPORT","STATUS"]},
"pastFacebook":{"caseId":"C3","grant":"GFP","sites":["META"],"purposes":["FACE_PAST"],"active":true},
"pastInstagram":{"caseId":"C3","grant":"GIP","sites":["META"],"purposes":["FACE_PAST"],"active":true},
"pastYoutube":{"caseId":"C3","grant":"GDP","sites":["YOUTUBE"],"purposes":["FACE_PAST"],"active":true},
"pastReddit":{"caseId":"C3","grant":"GRP","sites":["REDDIT"],"purposes":["FACE_PAST"],"active":true}
}
```
