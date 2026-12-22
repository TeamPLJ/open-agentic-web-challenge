# P06 · 신고 양식과 필요한 항목

[세 서비스의 화면과 구조도](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/39#issuecomment-7948491056) · [고정 사례 16건](cases.json) · [용어집](../../../GLOSSARY.md#신고-양식-선택-p06)

미국의 성인 본인이 Weave 프로필 17번과 사진 17번에서 사칭 피해를 신고하려 한다. 두 게시물에 대한 근거가 각각 확인되면 프로필에는 F2, 사진에는 I2를 준비한다. Frame의 영상 사칭은 지원하는 양식이 없어 해당 건에만 `{ state: "GUIDANCE" }`를 반환한다. 이 함수는 브라우저 안에서 질문 목록을 정한다. 답을 저장하거나 신고를 발송하지 않는다.

| 서비스와 선택한 사유 | 양식 | 공통 항목 `common` | 대상별 항목 `local` |
|---|---|---|---|
| 프로필 · 비동의 유포 또는 합성물 | F1 | capacity, kind, consent | ageAtCreation |
| 프로필 · 사칭 | F2 | 없음 | displayName, profile, capacity |
| 사진 · 비동의 유포 또는 합성물 | I1 | 없음 | subject, relationship, position |
| 사진 · 사칭 | I2 | 없음 | profile, userName, capacity |
| 영상 · 비동의 유포 또는 합성물 | Y1 | capacity, description | position, medium, 합성물일 때만 change, timeRange |

F1은 지역이 미국이고 당사자가 사적 이미지라고 확인한 경우에만 열린다. 이때 `intimate: true`는 사적인 이미지라는 답이다. 별도 질문인 `consent: false`는 공개에 동의하지 않았다는 답이므로 누락으로 처리하지 않는다.

## 데스크에서 한 건을 넘기는 순서

1. [D02](../../desk/eligibility/check-eligibility.ts)의 자격 확인 결과인 `Eligible`과 [D10](../../desk/selection/select-draft-target.ts)의 초안 대상인 `DraftTarget`을 준비한다. D02에 진술을 함께 넣었을 때 받는 `{ caseId, person, claim }`에는 자격 필드가 없다. 자격 결과를 별도로 유지한다. D02의 안내와 D10의 보류는 그 단계에서 처리한다.
2. 호출자는 같은 탭의 당사자, 유효한 신고 위임, 최신 글과 근거 버전을 확인한다. `selectForm(eligible, target)`은 같은 사건에서 D02의 허용 사유 목록에 있는 D10의 사유 하나를 사용한다. `qualified`는 근거 확인 결과다. 실제 전송은 별도 승인이 필요하다.
3. 양식이 있으면 [D11](../../desk/questions/share-answers.ts)의 대상에 `target`(예를 들어 `VIDEO/51`), `common`, `local`과 확인한 답만 추가한다. 같은 묶음의 두 영상에서 피해 설명은 공유할 수 있다. 장면 시작 시각은 영상별로 확인한다.
4. P07에는 양식 번호와 공통 항목 다음 대상별 항목 순서로 만든 `fields`를 넘긴다. `supports`로 지원 여부를 확인한 뒤 `required`를 호출한다. 지원하지 않는 조합에 `required`를 직접 호출하면 `RangeError`가 발생한다.

## 단독 시험과 연결 시험

[이슈 #39](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/39)의 `solve`는 독립 시험용 입력을 받는다. [공유 예시](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/bc3298ab6552bd2d67c4aa9ea7112180ce40bb22/docs/service-design/current/예시/example_P06.py)에서는 US·KR 중 F1만 US로 제한한다. 실제 데스크의 [D02 결정](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/7#issuecomment-7900956059)에 따라 KR은 조회 전에 멈춘다. 단독 결과로 이 제한을 풀지 않는다.

저장소 루트에서 Node.js 24로 실행한다.

```sh
npm ci
node --test "src/platform/forms/*.test.ts"
node --input-type=module -e "import {solve} from './src/platform/forms/index.ts'; console.log(solve({site:'VIDEO',service:'VIDEO',type:'SYNTHETIC',subject:'SELF_ADULT',region:'US',qualified:true}))"
```

예시 결과는 Y1이며 대상별 항목은 `position, medium, change, timeRange` 순서다. [연결 시험](desk.test.ts)은 가상 진술과 P01 목록을 써서 P05·D08·D09·D10·P06·D11 함수를 직접 호출한다. 미리보기 참조는 P01에서 가져오고 위임 상태와 답은 시험에서 제공한다. 실제 모델의 판단, 브라우저 화면, P07의 답 검사와 발송은 이 시험 범위에 포함하지 않는다.
