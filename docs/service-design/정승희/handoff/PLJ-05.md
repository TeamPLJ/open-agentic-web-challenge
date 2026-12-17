# PLJ-05　단서 입력과 경로 선택

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/intake/ · feat/plj-05-clue

## 구현 범위와 판정

02와 04의 사건 및 유효한 위임을 확인한다. extra.kind에 따라 ACCOUNT는 alias, URL은 url, COPY와 SCREEN은 기기 내 localRef, NONE은 추가 필드 없이 caseId와 kind만 준다. 계정 또는 주소가 공백이면 NONE으로 돌린다. 본문, 파일, 원본 캡처를 전달하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-02 | 피해 유형·대상·지역 확인 | caseId, type, region, subject |
| PLJ-04 | 목적별 동의와 위임 범위 관리 | caseId, grant, sites, purposes, active |
| extra | 별도 시험 입력과 사용자 답 | kind, alias |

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
      "kind": "ACCOUNT",
      "alias": "demo"
    }
  },
  "expected": {
    "caseId": "C1",
    "kind": "ACCOUNT",
    "alias": "demo"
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
      "kind": "string",
      "alias": "string"
    }
  },
  "output": {
    "caseId": "string",
    "kind": "string",
    "alias": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-04 목적별 동의와 위임 범위 관리 | 통합 접수 | C4 · F1 · 단서 사용 허용 (caseId, grant, sites, active, purposes) · C4 · Y1 · 단서 사용 허용 (caseId, grant, sites, active, purposes) · C4 · R2 · 단서 사용 허용 (caseId, grant, sites, active, purposes) |
| 받음 | PLJ-19 실패 분류와 다음 행동 선택 | 문서 참조 | 단서 · 가진 자료에 따라 가능한 수단을 제시한다. |
| 받음 | PLJ-22 플랫폼에서 후보별 확인과 제외 | 문서 참조 | 단서 · 가진 자료에 따라 가능한 수단을 제시한다. |
| 전달 | PLJ-06 링크에서 글 번호 읽기 | 기본 입력 | 기본 시험 입력 (caseId, kind, url) |
| 전달 | PLJ-07 화면 캡처에서 글자만 인계 | 기본 입력 | 기본 시험 입력 (caseId, kind, localRef) |
| 전달 | PLJ-08 사본 지문 만들기와 폐기 | 기본 입력 | 기본 시험 입력 (caseId, kind, localRef) |
| 전달 | PLJ-09 과거 찾기와 향후 보호 선택 | 기본 입력 | 기본 시험 입력 (caseId, kind) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 기본 입력 | 기본 시험 입력 (caseId, kind, alias) |
| 전달 | PLJ-06 링크에서 글 번호 읽기 | 통합 접수 | C4 · F1 · 직접 제공한 주소 (caseId, kind, url) · C4 · Y1 · 직접 제공한 주소 (caseId, kind, url) · C4 · R2 · 직접 제공한 주소 (caseId, kind, url) |
| 전달 | PLJ-03 별도 도움이 필요한 경우 안내 | 문서 참조 | 보호 안내 · 미성년자와 대리 요청을 안전하게 접수해 필요한 설명을 먼저 보여 준다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 계정 조사 동의 G1 / 계정 별명 demo | 계정 별명 · demo |
| 계정·주소·사본이 없음 | 과거 찾기·보호 선택 |
| 별명 대신 사본을 선택 | 사본·주소·캡처로 분기 |
| 예외 처리 | 여러 단서는 각각 보존하고 원하지 않는 수단은 건너뛴다. |
| 완료 기준 | 계정만 받아도 검색하고 단서가 없으면 별도 선택을 기다린다. |
| 합성물 사본 L3 · 위임 GX | 보유한 사본은 지문 경로, 이미 아는 주소는 공개 글 확인으로 연결합니다. 동의 범위를 벗어나는 새 수단은 선택 전에 다시 묻습니다. |
| C4 | URL마다 서비스와 위치를 유지합니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-05","cases":[
{"name":"정상 기준","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"kind":"ACCOUNT","alias":"demo"}},"expected":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"}},
{"name":"단서 없음","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":true},"extra":{"kind":"ACCOUNT","alias":" "}},"expected":{"caseId":"C1","kind":"NONE"}},
{"name":"철회","input":{"PLJ-02":{"caseId":"C1","type":"IMPERSONATION","region":"KR","subject":"SELF_ADULT"},"PLJ-04":{"caseId":"C1","grant":"G1","sites":["META","YOUTUBE","REDDIT"],"purposes":["ACCOUNT","PUBLIC","REPORT","STATUS"],"active":false},"extra":{"kind":"ACCOUNT","alias":"demo"}},"expected":{"code":"INVALID","write":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-05.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-05.md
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
"copy":{"caseId":"C2","kind":"COPY","localRef":"L2"},
"none":{"caseId":"C3","kind":"NONE"},
"url":{"caseId":"C1","kind":"URL","url":"https://meta.example/facebook/17"},
"screen":{"caseId":"C1","kind":"SCREEN","localRef":"L1"},
"copyFake":{"caseId":"C3","kind":"COPY","localRef":"L3"},
"direct":{"caseId":"C2","kind":"URL","url":"https://reddit.example/post/62"},
"fakeUrl":{"caseId":"C3","kind":"URL","url":"https://youtube.example/watch/51"},
"mixed":{"caseId":"C1","kind":"ACCOUNT","alias":"demo"},
"multiF1":{"caseId":"C4","kind":"URL","url":"https://meta.example/facebook/post/17"},
"multiY1":{"caseId":"C4","kind":"URL","url":"https://youtube.example/watch/51"},
"multiR2":{"caseId":"C4","kind":"URL","url":"https://reddit.example/post/62"}
}
```
