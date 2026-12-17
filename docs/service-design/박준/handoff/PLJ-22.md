# PLJ-22　플랫폼에서 후보별 확인과 제외

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/confirm/ · feat/plj-22-masked-choice

## 구현 범위와 판정

21과 활성 04의 사건과 출처를 점검한다. YES만 confirmed=true로 처리하고 NO는 confirmed=false로 버전을 제외한다. 복합 사유는 extra.selected가 reasons 안에 있어야 한다. 후보 식별자, 확인, 버전 및 해당하는 reasons·selected만 전달한다. 여러 후보는 건별 처리하며 승인과 분리한다. 보완 시 기존 previous와 서비스·위치를 다시 확인하고 새 요청은 만들지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-21 | 세 유형별 근거와 후보 연결 | site, service, postId, caseId, candidate, type, basis, version |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| extra | 별도 시험 입력과 사용자 답 | choice |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-21": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "caseId": "C1",
      "candidate": "K1",
      "type": "IMPERSONATION",
      "basis": "FALSE_BIO",
      "version": "V1"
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
      "choice": "YES"
    }
  },
  "expected": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "confirmed": true,
    "version": "V1"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-21": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "caseId": "string",
      "candidate": "string",
      "type": "string",
      "basis": "string",
      "version": "string"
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
      "choice": "string"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "postId": "string",
    "caseId": "string",
    "candidate": "string",
    "confirmed": "boolean",
    "version": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-21 세 유형별 근거와 후보 연결 | 통합 접수 | C4 · F1 · 신고 사유 확인 (site, service, postId, caseId, candidate, type, basis, version) · C4 · Y1 · 신고 사유 확인 (site, service, postId, caseId, candidate, type, basis, version) · C4 · R2 · 신고 사유 확인 (site, service, postId, caseId, candidate, type, basis, version) |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, confirmed, version) |
| 전달 | PLJ-23 서비스별 양식 9개와 지원 범위 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, confirmed, version) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, confirmed, version) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, confirmed, version) |
| 전달 | PLJ-33 보완·거절·미조치와 지원 안내 | 기본 입력 | 기본 시험 입력 (caseId, site, service, postId, previous, confirmed) |
| 전달 | PLJ-23 서비스별 양식 9개와 지원 범위 | 통합 접수 | C4 · F1 · 신고할 대상 선택 (site, service, postId, caseId, candidate, version, confirmed) · C4 · Y1 · 신고할 대상 선택 (site, service, postId, caseId, candidate, version, confirmed) · C4 · R2 · 신고할 대상 선택 (site, service, postId, caseId, candidate, version, confirmed) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · F1 · 대상과 버전 확인 (site, service, postId, caseId, candidate, version, confirmed) · C4 · Y1 · 대상과 버전 확인 (site, service, postId, caseId, candidate, version, confirmed) · C4 · R2 · 대상과 버전 확인 (site, service, postId, caseId, candidate, version, confirmed) |
| 전달 | PLJ-26 목적지와 본문을 건별 승인 | 통합 접수 | C4 · F1 · 승인 직전 대상 고정 (site, service, postId, caseId, candidate, version, confirmed) · C4 · Y1 · 승인 직전 대상 고정 (site, service, postId, caseId, candidate, version, confirmed) · C4 · R2 · 승인 직전 대상 고정 (site, service, postId, caseId, candidate, version, confirmed) |
| 전달 | PLJ-05 단서 입력과 경로 선택 | 문서 참조 | 단서 · 가진 자료에 따라 가능한 수단을 제시한다. |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 글 17 · 허위 소개 · V1 / 위임 G1 · 대상 확인 | 확인된 글 · 17 · V1 |
| 확인 중 글의 버전이 바뀜 | 이전 확인 무효화 |
| 이 글을 신고 대상에서 뺌 | 해당 글 제외 · 전송 없음 |
| 예외 처리 | 후보·버전·근거가 바뀌면 확인을 무효화한다. |
| 완료 기준 | 여러 건 선택과 모두 제외를 구별하고 자동 제출하지 않는다. |
| 같은 위치에 사유 두 개 | 작업 중인 글과 버전을 확인하고 당사자가 고른 사유를 고정합니다. 확인을 철회하면 두 사유 모두 전송하지 않습니다. |
| 두 후보 중 선택 0건 | confirmed=false이면 사건에 보류와 지원 선택지만 남깁니다. 후보가 없거나 모두 제외하면 초안·승인·신고가 모두 0건입니다. |
| 박준 · 브라우저 특징 추출 | 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. 신고 전 매체·근거·버전을 다시 확인합니다. |
| C4 · 세 게시물 신고 | 신고할 대상과 사유를 하나씩 확인합니다. 제외한 대상만 목록에서 뺍니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-22","cases":[
{"name":"정상 기준","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"choice":"YES"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1"}},
{"name":"제외","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"choice":"NO"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":false}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-21":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":false},"extra":{"choice":"YES"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-22.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-22.md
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
"no":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":false},
"fake":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C3","candidate":"D1","confirmed":true,"version":"V1"},
"direct":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C2","candidate":"N1","confirmed":true,"version":"V1"},
"second":{"site":"META","service":"FACEBOOK","postId":"18","caseId":"C1","candidate":"K2","confirmed":true,"version":"V1"},
"allNo":{"caseId":"C1","confirmed":false,"next":"GUIDANCE"},
"F1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C2","candidate":"N2","confirmed":true,"version":"V1"},
"I1":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C3","candidate":"D4","confirmed":true,"version":"V1"},
"I2":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C1","candidate":"K5","confirmed":true,"version":"V1"},
"R1":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C3","candidate":"D5","confirmed":true,"version":"V1"},
"reselect":{"caseId":"C1","site":"META","service":"FACEBOOK","postId":"17","previous":"Q1","confirmed":true},
"mixed":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","confirmed":true,"version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"selected":"IMPERSONATION"},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","version":"V1","confirmed":true},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","version":"V1","confirmed":true},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","version":"V1","confirmed":true}
}
```
