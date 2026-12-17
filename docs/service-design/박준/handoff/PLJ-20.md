# PLJ-20　플랫폼 안에서 비교 결과 변환

**박준 · 브라우저 특징 추출 가정 · 독립 구현 명세 v4**　가상 시험 전용이며 선정과 배정은 미정이다. 파일 하나로 이 티켓의 로컬 함수와 시험을 작성할 수 있도록 구성했다.

packages/match/decision/ · feat/plj-20-decision

## 구현 범위와 판정

46의 서버 내부 작업만 처리한다. mockAllowed, grantValid, job과 currentVersion을 검증한다. 선택 여부는 정확한 불리언이다. 선택은 서버 안에서만 확인하고 작업과 다른 위치는 버린다. result는 지정된 키와 자료형만 허용한다. 형식 오류는 site와 code=INVALID, 보류는 site와 review=HOLD, 제외는 site와 code=NO_MATCH다. 일치하더라도 선택 전에는 site·code=MATCH·count만, 선택 후에는 site·service·postId·via=PLATFORM_CHOICE·code=MATCH만 내보낸다.

front 한 장이 필수다. left와 right를 각각 한 장까지 더한다. 얼굴 수가 하나일 때만 AuraFace 추출 상태를 확인한다. 비교기와 판정 기준 미비로 실제 과거 대조 계획은 0건이다. result는 faceDescriptor(키 status만), comparatorReady=false, criteriaReady=false다. status가 ok, no_face, unmeasured 중 하나면 선택 여부와 무관하게 HOLD다. 그 밖은 INVALID다. 강제 MATCH는 절대 허용하지 않는다.

서버 내부 합성 시험표는 site / service / postId / job / localItem / localTemplate / version 순이다. 영상 51은 하나의 예시다.

- META / FACEBOOK / 17 / J2 / LF17 / DEMO_AURA / V1
- META / INSTAGRAM / 17 / J3 / LI17 / DEMO_AURA / V1
- YOUTUBE / YOUTUBE / 51 / J1 / L51 / DEMO_AURA / V1
- REDDIT / REDDIT / 62 / J6 / LR62 / DEMO_AURA / V1

20의 입력은 PLJ-46과 PLJ-43 및 extra다. 46의 필드는 한 행과 정확히 일치해야 하며 job, currentVersion은 extra와 대조한다. extra.selectedOnSite가 true일 때 extra.selected가 있으면 {site,service,postId}가 정확히 해당 위치와 같아야 한다. 없으면 시험표 행이 서버가 이미 검증한 선택이다. 다른 위치나 철회·만료는 INVALID로 위치를 숨긴다. 서버 내부 MATCH 개수는 extra.count(양의 정수, 기본 2)다. 46의 filter는 YouTube VIDEO, 다른 서비스는 대문자 service 뒤에 _POST를 붙인다. 46은 위 합성 시험표에서만 작업을 생성한다. 비교기 미준비 안의 46은 경계 검사 전용이며 호출 권한을 뜻하지 않는다.

## 함수 경계

Python 3.9 이상에서 solution.py의 solve(inputs)가 JSON 객체 한 건을 받아 새 객체 한 건을 반환한다. 표준 라이브러리만으로 외부 통신·실자료·저장소 없이 시험한다. 입력을 변경하거나 예외를 호출자에게 넘기지 않는다. 실제 브라우저·플랫폼·모델 연동은 별도 작업이다.

입력은 아래 긴 번호 키를 사용한다. PLJ-xx는 최상위에서 두 자리 xx도 같은 뜻으로 읽되 두 표기가 함께 오면 거절한다. extra는 필수 객체다. 명시한 선택·조건부 키와 누락 검사 대상 외에는 기본 입력의 모든 키가 필수다. 아이디·글 번호는 문자열이며 예시값에 종속되지 않는다. 불리언은 문자열이나 정수와 다르다. 범위·위임·사건·대상·버전이 다르면 정상 결과를 만들지 않는다.

실패 시 분기별 반환값을 우선한다. 그 밖의 잘못된 입력은 `{"site":"YOUTUBE","code":"INVALID"}`로 끝낸다. 허용한 출력 키 외의 값, 원본·특징·내부 승인 자료를 외부 본문에 더하지 않는다.

| 키 | 출처 | 값 |
| --- | --- | --- |
| PLJ-46 | 플랫폼 서버의 대조 대상 연결 | site, job, localItem, localTemplate, version |
| PLJ-43 | 개발 전 사용 권한과 공개 범위 점검 | fixture, mockAllowed, realAllowed, release |
| extra | 별도 시험 입력과 사용자 답 | result, selectedOnSite, currentVersion, grantValid, job |

### 기준 입력과 출력

```json
{
  "input": {
    "PLJ-46": {
      "site": "YOUTUBE",
      "job": "J1",
      "localItem": "L51",
      "localTemplate": "DEMO_AURA",
      "version": "V1"
    },
    "PLJ-43": {
      "fixture": "demo",
      "mockAllowed": true,
      "realAllowed": false,
      "release": "HOLD"
    },
    "extra": {
      "result": {
        "faceDescriptor": {
          "status": "ok"
        },
        "comparatorReady": false,
        "criteriaReady": false
      },
      "selectedOnSite": false,
      "currentVersion": "V1",
      "grantValid": true,
      "job": "J1"
    }
  },
  "expected": {
    "site": "YOUTUBE",
    "review": "HOLD"
  }
}
```

### 자료형

기준 경로의 중첩 키와 타입이다. 배열은 항목 타입을 나타낸다. 다른 경로는 아래 완성된 사례와 분기 규칙을 따른다.

```json
{
  "input": {
    "PLJ-46": {
      "site": "string",
      "job": "string",
      "localItem": "string",
      "localTemplate": "string",
      "version": "string"
    },
    "PLJ-43": {
      "fixture": "string",
      "mockAllowed": "boolean",
      "realAllowed": "boolean",
      "release": "string"
    },
    "extra": {
      "result": {
        "faceDescriptor": {
          "status": "string"
        },
        "comparatorReady": "boolean",
        "criteriaReady": "boolean"
      },
      "selectedOnSite": "boolean",
      "currentVersion": "string",
      "grantValid": "boolean",
      "job": "string"
    }
  },
  "output": {
    "site": "string",
    "review": "string"
  }
}
```

## 다음 작업과 조건부 연결

기본 입력은 위 표에 있다. 아래 관련 문서와 재검토 경로를 무조건적인 선행 작업으로 해석하지 않는다.

| 방향 | 관련 작업 | 관계 | 조건과 값 |
| --- | --- | --- | --- |
| 받음 | CORE-02 플랫폼 안에서 실제 계산기 구동 | 코어 검증 | 실행 시간·메모리 기록과 종료 후 잔류 0건 (internal.job) |
| 받음 | CORE-05 등록과 후보 사이의 비교 구현 | 코어 검증 | 플랫폼 안에서 비교 가능한 쌍만 계산 (result.comparatorReady) |
| 받음 | CORE-06 판정과 보류 구간 결정 | 코어 검증 | 검증 전에는 HOLD만 허용 (result.criteriaReady) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 과거 대조 | FACEBOOK · 비교기 미준비 · 대조 호출 없음 (site, review) · INSTAGRAM · 비교기 미준비 · 대조 호출 없음 (site, review) · YOUTUBE · 비교기 미준비 · 대조 호출 없음 (site, review) · REDDIT · 비교기 미준비 · 대조 호출 없음 (site, review) |
| 전달 | PLJ-19 실패 분류와 다음 행동 선택 | 조건부 경로 | 보류·오류 시 위치 없이 안내 |
| 전달 | PLJ-18 출처별 후보 통합과 중복 제거 | 문서 참조 | 후보 통합 · 이 경로의 후보는 0건입니다. |
| 전달 | PLJ-06 링크에서 글 번호 읽기 | 문서 참조 | 주소 확인 · 당사자가 별도로 제공한 영상 주소만 확인합니다. |

## 완료와 통합 확인

기존 시나리오의 번호는 예시다. 이 표의 통합 확인 항목에는 호출자가 검증할 동작도 포함된다. 함수 반환값은 위 규칙과 아래 시험을 기준으로 한다.

| 조건 | 기대 결과 |
| --- | --- |
| 추출 ok · 기준 없음 | review=HOLD · PLJ-18 후보 0건 |
| 강제로 선택 값을 참으로 변경 | 위치 비공개 |
| 상태 미상·추가 필드 | INVALID |
| 철회·버전 변경 | 응답 폐기 |
| 직접 제공한 주소 | 별도 동의로 PLJ-06을 거쳐 확인합니다. |
| 박준 · 브라우저 특징 추출 | 얼굴 대조에서 넘어오는 후보는 0건입니다. 이 예시에서는 당사자가 준 URL로 영상 51을 별도 확인합니다. Meta·YouTube·Reddit은 각자 내부에서만 대조하도록 설계했습니다. 합성물 조사에서 해당 출처의 기능 선언, 비교기와 기준, 과거 대조 동의, 유효한 위임과 한도가 모두 필요합니다. 실제 사이트의 지원 여부는 미확인입니다. |

## 변경하지 않는 공통 시험

아래 JSON은 각 행에 입력과 기대 출력을 모두 넣었다. 시험 중 예시를 조회해서 반환하지 않는다. 번호·사건·위치·입력 순서가 달라져도 같은 규칙을 적용한다.

<!-- CASES -->
```json
{"version":4,"ticket":"PLJ-20","cases":[
{"name":"정상 기준","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"추출만 성공 · 미선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"추출만 성공 · 선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":true,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"얼굴 없음 · 미선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"no_face"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"얼굴 없음 · 선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"no_face"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":true,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"측정 실패 · 미선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"unmeasured"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"측정 실패 · 선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"unmeasured"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":true,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"상태 미상 · 미선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"unknown"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","code":"INVALID"}},
{"name":"상태 미상 · 선택","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"unknown"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":true,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","code":"INVALID"}},
{"name":"거절 · selectedOnSite","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":"false","currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","code":"INVALID"}},
{"name":"거절 · job","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J9"}},"expected":{"site":"YOUTUBE","code":"INVALID"}},
{"name":"거절 · grantValid","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":false,"job":"J1"}},"expected":{"site":"YOUTUBE","code":"INVALID"}},
{"name":"거절 · currentVersion","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V2","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","code":"INVALID"}},
{"name":"독립 시험 · FACEBOOK","input":{"PLJ-46":{"site":"META","job":"J2","localItem":"LF17","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J2"}},"expected":{"site":"META","review":"HOLD"}},
{"name":"독립 시험 · INSTAGRAM","input":{"PLJ-46":{"site":"META","job":"J3","localItem":"LI17","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J3"}},"expected":{"site":"META","review":"HOLD"}},
{"name":"독립 시험 · YOUTUBE","input":{"PLJ-46":{"site":"YOUTUBE","job":"J1","localItem":"L51","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J1"}},"expected":{"site":"YOUTUBE","review":"HOLD"}},
{"name":"독립 시험 · REDDIT","input":{"PLJ-46":{"site":"REDDIT","job":"J6","localItem":"LR62","localTemplate":"DEMO_AURA","version":"V1"},"PLJ-43":{"fixture":"demo","mockAllowed":true,"realAllowed":false,"release":"HOLD"},"extra":{"result":{"faceDescriptor":{"status":"ok"},"comparatorReady":false,"criteriaReady":false},"selectedOnSite":false,"currentVersion":"V1","grantValid":true,"job":"J6"}},"expected":{"site":"REDDIT","review":"HOLD"}}
]}
```

### 자체 검사 실행

아래 블록을 check.py에 복사하고 이 파일과 solution.py가 있는 디렉터리에서 `python3 check.py PLJ-20.md`를 실행한다. 실제 채점에는 별도 보관한 원본을 사용한다.

```python
# Python 3.9+ · python3 check.py PLJ-20.md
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
"error":{"site":"YOUTUBE","code":"INVALID"},
"pastFacebook":{"site":"META","review":"HOLD"},
"pastInstagram":{"site":"META","review":"HOLD"},
"pastYoutube":{"site":"YOUTUBE","review":"HOLD"},
"pastReddit":{"site":"REDDIT","review":"HOLD"}
}
```
