## 할 일

- 정승희 · 두 모델 교차검증 가정 · 조정용 사례에서 양쪽 통과·한쪽 통과·양쪽 유효 미달·계산 실패를 각각 확인한다.

## 끝 조건 (이게 되면 Done)

- [ ] PASS / PASS · PASS / FAIL · FAIL / FAIL · ERROR → 후보·보류·제외·오류를 각각 반환
- [ ] ERROR를 FAIL로 변환 → 한쪽만 통과하면 보류합니다. 계산 실패나 누락은 INVALID로 처리하고 위치는 반환하지 않습니다.
- [ ] 조정용 사례에서 양쪽 통과·한쪽 통과·양쪽 유효 미달·계산 실패를 각각 확인한다.

## 담당 · 마감

- 담당: 미정
- 마감: 미정

- 제목　[W번호] CORE-07 두 결과를 합치는 규칙 대조
- 라벨　작업
- 보드　Todo → In Progress → Done
- 작업 위치　`packages/match/dual/core-07/` · `feat/core-07-d`
- 가상 자료만 독립적으로 준비하고 PR에 확인 근거와 재현 절차를 남깁니다.

| 방식 | 구현 예시 | 첫 검토 | 다른 역할로 인계 |
| --- | --- | --- | --- |
| 역할별 | 정승희 · 가상 플랫폼·접수함 | 데스크·에이전트 통합 | 같은 역할에서 확인 |
| 기능별 | 정승희 · 사건·접수 | 후보·신청 | 같은 역할에서 확인 |

```json
{
  "id": "CORE-07",
  "title": "두 결과를 합치는 규칙 대조",
  "core": "정승희 · 두 모델 교차검증",
  "source": "PLJ-46",
  "input": "PASS / PASS · PASS / FAIL · FAIL / FAIL · ERROR",
  "expected": "후보·보류·제외·오류를 각각 반환",
  "failure": "ERROR를 FAIL로 변환",
  "stop": "한쪽만 통과하면 보류합니다. 계산 실패나 누락은 INVALID로 처리하고 위치는 반환하지 않습니다.",
  "proof": "조정용 사례에서 양쪽 통과·한쪽 통과·양쪽 유효 미달·계산 실패를 각각 확인한다.",
  "next": "PLJ-20",
  "path": "packages/match/dual/core-07/",
  "branch": "feat/core-07-d",
  "plans": [
    [
      "역할별",
      "정승희 · 가상 플랫폼·접수함",
      "데스크·에이전트 통합",
      "같은 역할에서 확인"
    ],
    [
      "기능별",
      "정승희 · 사건·접수",
      "후보·신청",
      "같은 역할에서 확인"
    ]
  ],
  "handoff": {
    "ticket": "PLJ-20",
    "fields": [
      "result.lvFace",
      "result.adaFace"
    ],
    "kind": "fixture",
    "evidence": "core.json"
  }
}
```
