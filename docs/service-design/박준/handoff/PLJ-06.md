# PLJ-06　링크에서 글 번호 읽기

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

apps/desk/intake/ · feat/plj-06-post-url

## 구현 범위와 판정

05.kind=URL이며 enabled와 confirmed가 모두 true일 때만 실제 요청 없이 주소를 해석한다. HTTPS와 정확한 호스트를 검사하고 계정정보·포트·우회 경로를 거부한다. meta.example의 /facebook/번호, /facebook/post/번호, /instagram/번호, youtube.example의 /watch/번호, reddit.example의 /post/번호를 허용한다. 번호는 숫자 문자열 그대로 두고 쿼리·조각은 버린다. via=URL. 실패 시 attempted=false인 INVALID다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"code":"INVALID","attempted":false}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-05 | 단서 입력과 경로 선택 | caseId, kind, url |
| extra | 별도 시험 입력과 사용자 답 | enabled, confirmed |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-05": {
      "caseId": "C1",
      "kind": "URL",
      "url": "https://meta.example/facebook/17"
    },
    "extra": {
      "enabled": true,
      "confirmed": true
    }
  },
  "expected": {
    "site": "META",
    "service": "FACEBOOK",
    "postId": "17",
    "caseId": "C1",
    "via": "URL"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-05": {
      "caseId": "string",
      "kind": "string",
      "url": "string"
    },
    "extra": {
      "enabled": "boolean",
      "confirmed": "boolean"
    }
  },
  "output": {
    "site": "string",
    "service": "string",
    "postId": "string",
    "caseId": "string",
    "via": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | PLJ-05 단서 입력과 경로 선택 | 통합 접수 | C4 · F1 · 직접 제공한 주소 (caseId, kind, url) · C4 · Y1 · 직접 제공한 주소 (caseId, kind, url) · C4 · R2 · 직접 제공한 주소 (caseId, kind, url) |
| 받음 | PLJ-20 플랫폼 안에서 비교 결과 변환 | 문서 참조 | 주소 확인 · 당사자가 별도로 제공한 영상 주소만 확인합니다. |
| 전달 | PLJ-18 출처별 후보 통합과 중복 제거 | 통합 접수 | C4 · F1 · 주소 확인 (site, service, postId, caseId, via) · C4 · Y1 · 주소 확인 (site, service, postId, caseId, via) · C4 · R2 · 주소 확인 (site, service, postId, caseId, via) |
| 전달 | PLJ-11 데스크의 조사 계획 만들기 | 문서 참조 | 실행 계획 · 단서와 남은 한도로 허용된 기능만 고른다. |
| 전달 | PLJ-13 도구 호출과 정보 제한 | 문서 참조 | 도구 본문 · 승인된 필드만 보내고 시도 횟수를 한 곳에서 관리한다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| meta.example/facebook/17 / 기능 켬 · 사용자 확인 | 글 위치 · Facebook · 17 |
| 허용하지 않은 주소 입력 | 방문 없이 중단 |
| 사용자가 위치를 확인하지 않음 | 위치 다시 확인 |
| 예외 처리 | 출처·서비스·형식 불일치는 방문 없이 종료한다. |
| 완료 기준 | 사이트가 다른 같은 번호와 허용하지 않은 주소를 구별한다. |
| Reddit 주소 /post/62 | 주소에서 REDDIT·62만 남깁니다. C2의 별도 공개 확인 권한 GN으로 후보 N1을 생성합니다. 사이트·서비스·경로 중 하나가 다르면 네트워크 접촉 0회입니다. |
| C4 | 서로 다른 서비스의 글 번호가 같아도 별개입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-06","cases":[
{"name":"정상 기준","input":{"PLJ-05":{"caseId":"C1","kind":"URL","url":"https://meta.example/facebook/17"},"extra":{"enabled":true,"confirmed":true}},"expected":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C1","via":"URL"}},
{"name":"인스타그램","input":{"PLJ-05":{"caseId":"C1","kind":"URL","url":"https://meta.example/instagram/17"},"extra":{"enabled":true,"confirmed":true}},"expected":{"site":"META","service":"INSTAGRAM","postId":"17","caseId":"C1","via":"URL"}},
{"name":"출처 위조","input":{"PLJ-05":{"caseId":"C1","kind":"URL","url":"https://meta.example.invalid/facebook/17"},"extra":{"enabled":true,"confirmed":true}},"expected":{"code":"INVALID","attempted":false}},
{"name":"미확인","input":{"PLJ-05":{"caseId":"C1","kind":"URL","url":"https://meta.example/facebook/17"},"extra":{"enabled":true,"confirmed":false}},"expected":{"code":"INVALID","attempted":false}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-06.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-06.md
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
"direct":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C2","via":"URL"},
"bad":{"code":"INVALID","attempted":false},
"fakeUrl":{"caseId":"C3","site":"YOUTUBE","service":"YOUTUBE","postId":"51","via":"URL"},
"multiF1":{"site":"META","service":"FACEBOOK","postId":"17","caseId":"C4","via":"URL"},
"multiY1":{"site":"YOUTUBE","service":"YOUTUBE","postId":"51","caseId":"C4","via":"URL"},
"multiR2":{"site":"REDDIT","service":"REDDIT","postId":"62","caseId":"C4","via":"URL"}
}
```
