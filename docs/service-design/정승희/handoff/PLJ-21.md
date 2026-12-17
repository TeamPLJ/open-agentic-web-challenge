# PLJ-21　세 유형별 근거와 후보 연결

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/agent/evidence/ · feat/plj-21-evidence

## 구현 범위와 판정

02·18·04의 사건, 18·45의 위치와 extra.version을 확인한다. 사칭은 suspectedMisuse=true이고 FALSE_BIO 또는 FALSE_ACCOUNT일 때만 신호를 basis로 쓴다. 이름만 같으면 caseId·candidate·review=HOLD다. NCII는 비동의 확인 후 NO_CONSENT, SYNTHETIC은 변경 설명 확인 후 CHANGE_DESCRIPTION이다. 두 근거가 있으면 reasons와 evidence를 같은 순서로 보존한다. 유형·근거·버전과 후보 식별 정보만 다음 작업에 준다.

다른 유형은 extra.suspectedMisuse 대신 NCII에 extra.nonConsent=true, SYNTHETIC에 extra.change(공백 아닌 문자열)를 사용한다. 근거가 없으면 HOLD다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-02 | 피해 유형·대상·지역 확인 | caseId, type, region, subject |
| PLJ-18 | 출처별 후보 통합과 중복 제거 | site, service, postId, caseId, candidate, via |
| PLJ-45 | 공개 글·프로필의 단서 확인 | site, service, postId, signal, version |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| extra | 별도 시험 입력과 사용자 답 | suspectedMisuse, version |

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
    "PLJ-18": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "caseId": "C1",
      "candidate": "K1",
      "via": [
        "SEARCH"
      ]
    },
    "PLJ-45": {
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "signal": "FALSE_BIO",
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
      "suspectedMisuse": true,
      "version": "V1"
    }
  },
  "expected": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "candidate": "K1",
    "type": "IMPERSONATION",
    "basis": "FALSE_BIO",
    "version": "V1"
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
    "PLJ-18": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "caseId": "string",
      "candidate": "string",
      "via": [
        "string"
      ]
    },
    "PLJ-45": {
      "site": "string",
      "service": "string",
      "postId": "string",
      "signal": "string",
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
      "suspectedMisuse": "boolean",
      "version": "string"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "postId": "string",
    "caseId": "string",
    "candidate": "string",
    "type": "string",
    "basis": "string",
    "version": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-18 출처별 후보 통합과 중복 제거 | 통합 접수 | C4 · F1 · 출처별 후보 유지 (site, service, postId, caseId, candidate, via) · C4 · Y1 · 출처별 후보 유지 (site, service, postId, caseId, candidate, via) · C4 · R2 · 출처별 후보 유지 (site, service, postId, caseId, candidate, via) |
| 받음 | PLJ-45 공개 글·프로필의 단서 확인 | 통합 접수 | C4 · F1 · 버전과 변경 근거 확인 (site, service, postId, signal, version) · C4 · Y1 · 버전과 변경 근거 확인 (site, service, postId, signal, version) · C4 · R2 · 버전과 변경 근거 확인 (site, service, postId, signal, version) |
| 받음 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 문서 참조 | 유형별 근거 · 각 후보마다 해당 피해를 뒷받침하는 자료를 묶는다. |
| 전달 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, type, basis, version) |
| 전달 | PLJ-23 서비스별 양식 9개와 지원 범위 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, type, basis, version) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 기본 입력 | 기본 시험 입력 (site, service, postId, caseId, candidate, type, basis, version) |
| 전달 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 통합 접수 | C4 · F1 · 신고 사유 확인 (site, service, postId, caseId, candidate, type, basis, version) · C4 · Y1 · 신고 사유 확인 (site, service, postId, caseId, candidate, type, basis, version) · C4 · R2 · 신고 사유 확인 (site, service, postId, caseId, candidate, type, basis, version) |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 통합 접수 | C4 · F1 · 변경 근거 (site, service, postId, caseId, candidate, type, basis, version) · C4 · Y1 · 변경 근거 (site, service, postId, caseId, candidate, type, basis, version) · C4 · R2 · 변경 근거 (site, service, postId, caseId, candidate, type, basis, version) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 글 17 · 허위 소개 · V1 / 사칭 · 위임 G1 | 사칭 근거 · FALSE_BIO |
| 다른 사건의 후보가 섞임 | 다른 대상의 근거 제외 |
| 글 19는 이름만 같음 | 이름만 같으면 보류 |
| 예외 처리 | 글 변경·다른 사건·근거 누락·형식 오류를 승인 대상으로 올리지 않는다. |
| 완료 기준 | 각각 근거가 있는 두 건을 모두 남기고 이름만 같은 건을 보류한다. |
| 사칭과 합성 정황 | 근거를 사유별로 저장합니다. Facebook 글 19에 이름 일치만 따로 준비하면 보류합니다. |
| 사유별로 확인하기 | 허위 소개와 본인 행세는 별개의 사칭 근거입니다. 비동의 진술과 합성 변경 설명도 대상별로 묶습니다. 이름만 같거나 버전이 다른 경우 보류합니다. |
| 정승희 · 두 모델 교차검증 | 가상 PASS 두 개와 유효한 선택이 있어야 영상 51이 후보 D1이 됩니다. 영상 51의 변경 설명이 따로 필요합니다. |
| C4 · 세 게시물 신고 | 같은 피해 설명을 써도 각 글의 정황과 버전을 확인합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-21","cases":[
{"name":"정상 기준","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-18":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["SEARCH"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"suspectedMisuse":true,"version":"V1"}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1"}},
{"name":"근거 미확인","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-18":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["SEARCH"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V1"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"suspectedMisuse":false,"version":"V1"}},"expected":{"caseId":"C1","candidate":"K1","review":"HOLD"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-18":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","via":["SEARCH"]},"PLJ-45":{"site":"META","service":"FACEBOOK","postId":"17","signal":"FALSE_BIO","version":"V9"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"suspectedMisuse":true,"version":"V1"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-21.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-21.md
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
"fake":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C3","candidate":"D1","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},
"copy":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C2","candidate":"N1","type":"NCII","basis":"NO_CONSENT","version":"V1"},
"hold":{"caseId":"C1","candidate":"K3","review":"HOLD"},
"second":{"site":"META","service":"FACEBOOK","postId":"18","caseId":"C1","candidate":"K2","type":"IMPERSONATION","basis":"FALSE_ACCOUNT","version":"V1"},
"F1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C2","candidate":"N2","type":"NCII","basis":"NO_CONSENT","version":"V1"},
"I1":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C3","candidate":"D4","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},
"I2":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C1","candidate":"K5","type":"IMPERSONATION","basis":"FALSE_ACCOUNT","version":"V1"},
"R1":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C3","candidate":"D5","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},
"insta":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C1","candidate":"K5","type":"IMPERSONATION","basis":"FALSE_ACCOUNT","version":"V1"},
"mixed":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","candidate":"K1","type":"IMPERSONATION","basis":"FALSE_BIO","version":"V1","reasons":["IMPERSONATION","SYNTHETIC"],"evidence":["FALSE_BIO","CHANGE_DESCRIPTION"]},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","candidate":"K41","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","candidate":"K42","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","candidate":"K43","type":"SYNTHETIC","basis":"CHANGE_DESCRIPTION","version":"V1"}
}
```
