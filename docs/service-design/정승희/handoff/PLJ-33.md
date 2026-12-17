# PLJ-33　보완·거절·미조치와 지원 안내

**정승희 · 두 모델 교차검증 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/followup/ · feat/plj-33-supplement

## 구현 범위와 판정

36의 요청 번호와 22.previous, site·service·postId, confirmed 및 selected를 모두 검증한다. 다르면 previous와 CHECK_ON_SITE, transfer=false만 준다. NEEDS_INFO는 report_link와 field 이름만, NO_ACTION은 SUPPORT_OFFER로 연결한다. 직접 신고 화면을 선택하면 이전 번호와 위치로 이동한다. 대리 제출이나 외부 지원기관 자동 전송은 금지한다.

REJECTED는 reason과 REVIEW_REASON을 반환한다. extra.direct=true면 report_link로 이동한다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","write":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-36 | 가상 사이트 상태 응답 | site, requestId, receiptId, code, revision, service, postId |
| PLJ-22 | 플랫폼에서 후보별 확인과 제외 | caseId, site, service, postId, previous, confirmed |
| extra | 별도 시험 입력과 사용자 답 | selected |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-36": {
      "site": "META",
      "requestId": "Q1",
      "receiptId": "T1",
      "code": "NO_ACTION",
      "revision": 2,
      "service": "FACEBOOK",
      "postId": "17"
    },
    "PLJ-22": {
      "caseId": "C1",
      "site": "META",
      "service": "FACEBOOK",
      "postId": "17",
      "previous": "Q1",
      "confirmed": true
    },
    "extra": {
      "selected": true
    }
  },
  "expected": {
    "previous": "Q1",
    "next": "SUPPORT_OFFER",
    "transfer": false,
    "service": "FACEBOOK",
    "postId": "17"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-36": {
      "site": "string",
      "requestId": "string",
      "receiptId": "string",
      "code": "string",
      "revision": "integer",
      "service": "string",
      "postId": "string"
    },
    "PLJ-22": {
      "caseId": "string",
      "site": "string",
      "service": "string",
      "postId": "string",
      "previous": "string",
      "confirmed": "boolean"
    },
    "extra": {
      "selected": "boolean"
    }
  },
  "output": {
    "previous": "string",
    "next": "string",
    "transfer": "boolean",
    "service": "string",
    "postId": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 보완 요청 · 원래 요청과 서비스, 글 번호를 함께 대조합니다. |
| 전달 | PLJ-31 사건 카드와 경과 보고 | 문서 참조 | 사건 카드 · 한 번 설명한 사건에서 사이트마다 된 일과 다음 할 일을 보여 준다. |
| 전달 | PLJ-24 신고 초안 작성과 누락 검사 | 조건부 경로 | 기존 신고 보완 · field 선택 (previous, service, postId, next, transfer, field) |
| 전달 | PLJ-40 세 유형과 사건 복원 통합 시험 | 문서 참조 | 사건 시험 · 세 유형이 각각 접수·보류·경과 확인으로 이어지는지 재현한다. |
| 전달 | PLJ-36 가상 사이트 상태 응답 | 문서 참조 | 요청별 항목 · field와 reason은 사이트 회신에서만 읽습니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| Meta · Q1 · 조치 없음 / Facebook 글 17 | 지원 안내 · 자동 전달 없음 |
| 다른 요청의 결과를 받음 | 기존 상태 유지 |
| 보완 요청 또는 거절을 받음 | 보완·거절별로 안내 |
| 예외 처리 | 거절·미조치·결과 불명에 같은 신고를 자동 반복하지 않는다. |
| 완료 기준 | 보완은 다시 검토하고 조치가 없으면 선택한 위치의 지원 안내가 열린다. |
| 신고 위치 대조 | Q1의 service와 postId를 사용자가 재선택한 대상과 대조합니다. 둘 중 하나라도 없거나 다르면 report_link를 만들지 않습니다. |
| 보완·거절·미조치 | NEEDS_INFO의 field와 REJECTED의 reason은 사이트 응답에서만 읽습니다. 미조치는 지원 안내와 직접 신고 화면을 선택할 수 있습니다. 항목이나 사유가 없으면 추정하지 않고 사이트에서 확인합니다. 새 전송은 없습니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-33","cases":[
{"name":"정상 기준","input":{"PLJ-36":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"service":"FACEBOOK","postId":"17"},"PLJ-22":{"caseId":"C1","site":"META","service":"FACEBOOK","postId":"17","previous":"Q1","confirmed":true},"extra":{"selected":true}},"expected":{"previous":"Q1","next":"SUPPORT_OFFER","transfer":false,"service":"FACEBOOK","postId":"17"}},
{"name":"대상 변경","input":{"PLJ-36":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NO_ACTION","revision":2,"service":"FACEBOOK","postId":"17"},"PLJ-22":{"caseId":"C1","site":"META","service":"FACEBOOK","postId":"99","previous":"Q1","confirmed":true},"extra":{"selected":true}},"expected":{"previous":"Q1","next":"CHECK_ON_SITE","transfer":false}},
{"name":"보완","input":{"PLJ-36":{"site":"META","requestId":"Q1","receiptId":"T1","code":"NEEDS_INFO","revision":2,"service":"FACEBOOK","postId":"17","field":"capacity"},"PLJ-22":{"caseId":"C1","site":"META","service":"FACEBOOK","postId":"17","previous":"Q1","confirmed":true},"extra":{"selected":true}},"expected":{"previous":"Q1","field":"capacity","next":"report_link","transfer":false,"service":"FACEBOOK","postId":"17"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-33.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-33.md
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
"need":{"previous":"Q1","field":"capacity","next":"report_link","transfer":false,"service":"FACEBOOK","postId":"17"},
"rejected":{"previous":"Q1","reason":"SCOPE","next":"REVIEW_REASON","transfer":false},
"screen":{"previous":"Q1","next":"report_link","transfer":false,"service":"FACEBOOK","postId":"17"},
"bad":{"previous":"Q1","next":"CHECK_ON_SITE","transfer":false},
"noTarget":{"previous":"Q1","next":"CHECK_ON_SITE","transfer":false}
}
```
