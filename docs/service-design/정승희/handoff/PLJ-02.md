# PLJ-02　피해 유형·대상·지역 확인

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/intake/ · feat/plj-02-case-type

## 구현 범위와 판정

NEW에서만 사건을 시작한다. 지역은 대문자 국가 코드 두 글자, type은 IMPERSONATION · NCII · SYNTHETIC 중 하나다. SELF_ADULT는 새 caseId와 확인한 값 세 개를 반환한다. MINOR · PROXY · UNSURE는 subject만 03에 준다. 복합 피해는 extra.reasons 배열의 유효한 사유를 첫 등장 순으로 중복 제거하고 선택한 type을 포함시킨다. 자동 확정은 금지한다.

**번호 발급**　새 caseId가 필요한 성공 분기에서만 신뢰된 시험 실행기가 넣은 extra.issuedCaseId(선택, 공백 아닌 문자열)를 쓰고 이 키가 없으면 새 UUID 문자열을 발급한다. 사용자가 지정한 값은 받지 않는다. 기존 원장 결과를 되돌리는 경우에는 원래 번호를 유지한다. 번호의 접두사·숫자·사건 번호로 분기하거나 표를 만들어 대입하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-01 | 사건 시작과 재개 | entry |
| extra | 별도 시험 입력과 사용자 답 | type, subject, region, issuedCaseId |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-01": {
      "entry": "NEW"
    },
    "extra": {
      "type": "IMPERSONATION",
      "subject": "SELF_ADULT",
      "region": "KR",
      "issuedCaseId": "C1"
    }
  },
  "expected": {
    "caseId": "C1",
    "type": "IMPERSONATION",
    "region": "KR",
    "subject": "SELF_ADULT"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-01": {
      "entry": "string"
    },
    "extra": {
      "type": "string",
      "subject": "string",
      "region": "string",
      "issuedCaseId": "string"
    }
  },
  "output": {
    "caseId": "string",
    "type": "string",
    "region": "string",
    "subject": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 전달 | PLJ-03 별도 도움이 필요한 경우 안내 | 기본 입력 | 기본 시험 입력 (subject) |
| 전달 | PLJ-04 목적별 동의와 위임 범위 관리 | 기본 입력 | 기본 시험 입력 (caseId, type, region, subject) |
| 전달 | PLJ-05 단서 입력과 경로 선택 | 기본 입력 | 기본 시험 입력 (caseId, type, region, subject) |
| 전달 | PLJ-09 과거 찾기와 향후 보호 선택 | 기본 입력 | 기본 시험 입력 (caseId, type, region, subject) |
| 전달 | PLJ-21 세 유형별 근거와 후보 연결 | 기본 입력 | 기본 시험 입력 (caseId, type, region, subject) |
| 전달 | PLJ-23 서비스별 양식 9개와 지원 범위 | 기본 입력 | 기본 시험 입력 (caseId, type, region, subject) |
| 전달 | PLJ-04 목적별 동의와 위임 범위 관리 | 통합 접수 | C4 · F1 · 사건과 대상별 위임 (caseId, type, region, subject) · C4 · Y1 · 사건과 대상별 위임 (caseId, type, region, subject) · C4 · R2 · 사건과 대상별 위임 (caseId, type, region, subject) |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 신규 접수 · NEW / 사칭 · 성인 본인 · 한국 | 사건 C1 · 사칭 · 한국 |
| 적용 지역을 모름 | 모르는 항목만 다시 질문 |
| 미성년자 또는 대리 신청 | 보호·대리 안내 |
| 예외 처리 | 유형이나 지역이 불명확하면 추가 질문만 한다. |
| 완료 기준 | 세 유형을 각각 시작하고 미성년·대리·불명은 안내로 분기한다. |
| 복합 피해 | 한 글의 사칭과 합성 정황을 각각 보존합니다. 최종 선택 전까지 접수는 0건입니다. |
| 한 글에 사칭과 합성 정황이 함께 있음 | C1에서 사유를 따로 확인하고 같은 위치는 한 번만 선택합니다. 자격 불명은 안내로, 둘 다 미선택이면 쓰기 0회입니다. |
| C4 · 세 게시물 신고 | 유형·지역·본인 여부를 사건 안에서 한 번 확인합니다. 게시물 주소는 서비스마다 분리합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-02","cases":[
{"name":"정상 기준","input":{"PLJ-01":{"entry":"NEW"},"extra":{"type":"IMPERSONATION","subject":"SELF_ADULT","region":"KR","issuedCaseId":"C1"}},"expected":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"}},
{"name":"미성년 안내","input":{"PLJ-01":{"entry":"NEW"},"extra":{"type":"IMPERSONATION","subject":"MINOR","region":"KR"}},"expected":{"subject":"MINOR"}},
{"name":"대리 자격","input":{"PLJ-01":{"entry":"NEW"},"extra":{"type":"IMPERSONATION","subject":"PROXY","region":"KR"}},"expected":{"subject":"PROXY"}},
{"name":"다른 대상 또는 잘못된 입력","input":{"PLJ-01":{"entry":"NEW"},"extra":{"type":"IMPERSONATION","subject":"SELF_ADULT","region":""}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-02.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-02.md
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
"copy":{"caseId":"C2","type":"NCII","region":"US","subject":"SELF_ADULT"},
"fake":{"caseId":"C3","type":"SYNTHETIC","region":"KR","subject":"SELF_ADULT"},
"minor":{"subject":"MINOR"},
"proxy":{"subject":"PROXY"},
"unknown":{"subject":"UNSURE"},
"mixed":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT","reasons":["IMPERSONATION","SYNTHETIC"]},
"multi":{"caseId":"C4","type":"SYNTHETIC","region":"US","subject":"SELF_ADULT"}
}
```
