# P06 · 신고 양식과 필요한 항목

[세 서비스의 화면과 구조도](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/39#issuecomment-7948491056) · [고정 사례 16건](cases.json) · [용어집](../../../GLOSSARY.md#신고-양식-선택-p06)

미국의 성인 본인이 Weave 프로필 17번과 사진 17번에서 사칭 피해를 신고하려 한다. 두 게시물에 대한 근거가 각각 확인되면 프로필에는 F2, 사진에는 I2를 준비한다. Frame의 영상 사칭은 지원하는 양식이 없어 해당 건에만 `{ state: "GUIDANCE" }`를 반환한다. 이 함수는 브라우저 안에서 질문 목록을 정한다. 답을 저장하거나 신고를 발송하지 않는다.

아래 다섯 양식은 공모전 시연용이다.

| 서비스와 선택한 사유 | 양식 | 공통 항목 `common` | 대상별 항목 `local` |
|---|---|---|---|
| 프로필 · 비동의 유포 또는 합성물 | F1 | capacity, kind, consent | ageAtCreation |
| 프로필 · 사칭 | F2 | 없음 | displayName, profile, capacity |
| 사진 · 비동의 유포 또는 합성물 | I1 | 없음 | subject, relationship, position |
| 사진 · 사칭 | I2 | 없음 | profile, userName, capacity |
| 영상 · 비동의 유포 또는 합성물 | Y1 | capacity, description | position, medium, 합성물일 때만 change, timeRange |

F1은 지역이 미국이고 당사자가 사적 이미지라고 확인한 경우에만 열린다. 이때 `intimate: true`는 사적인 이미지라는 답이다. 별도 질문인 `consent: false`는 공개에 동의하지 않았다는 답이므로 누락으로 처리하지 않는다.

## 영상이나 채널을 사칭하면 어디로 안내하나요?

Frame의 Y1은 영상 한 편의 비동의 유포와 합성물을 다룬다. 사칭만 확인했다면 이 양식을 쓰지 않는다. [팀의 플랫폼 조사](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/플랫폼별-삭제-요청-기준)에는 YouTube의 채널 신고 경로가 있다. 실제 서비스의 신고 수단과 이번 시연에서 자동으로 준비할 수 있는 양식은 범위가 다르다.

| 실제 YouTube에서 문제인 대상 | 컴퓨터에서 직접 진행하는 방법 |
|---|---|
| 본인인 것처럼 꾸민 채널 | 로그인 후 해당 채널의 설명에서 더보기 → 사용자 신고를 열고 해당 사유를 선택한다. |
| 특정 동영상의 내용 | 그 동영상 아래 더보기 → 신고로 진행한다. 채널을 신고해도 개별 영상의 위반 여부는 따로 검토를 요청해야 한다. |

[YouTube 명의 도용 정책](https://support.google.com/youtube/answer/2801947?hl=ko) · [공식 채널·동영상 신고 절차](https://support.google.com/youtube/answer/2802027?co=GENIE.Platform%3DDesktop&hl=ko)

P06은 `GUIDANCE`만 반환한다. [결과 보고 단계](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/18#issuecomment-7941205431)에 연결할 때 호출자가 대상과 중단 이유를 보존해야 한다. 사칭 양식 미지원이라면 자동 제출이 없었다는 점과 해당 사이트에서 직접 진행할 경로를 함께 보여 준다. 자격이나 근거가 확인되지 않은 경우에는 그 이유를 구분한다. 이 표는 실제 서비스의 참고 예시이며, 가상 Frame의 자료를 외부 신고 창구에 전송하지 않는다.

### 안내 결과를 보고서에 연결할 때

- 영상 사칭처럼 지원 양식이 없는 건은 D13의 `assessments`에서 빼고 `investigation`에 한 번만 넣는다. 근거가 확인됐다는 사실만 넘기면 `READY`로 표시될 수 있다. [연결 시험](desk.test.ts)의 `UNAVAILABLE`과 `NO_SUPPORTED_FORM`은 이 조합을 위한 예시다. 실제 화면의 사유 코드와 안내 문구는 통합 때 맞춘다.
- 사적 이미지 여부 미확인, 명시적 부정, 다른 사건의 입력도 같은 `GUIDANCE`가 나올 수 있다. 미확인 답은 확인할 필요가 있는지 살피고, 서로 다른 사건의 자료는 함께 쓰지 않는다. 이 경우까지 사칭 신고 경로로 안내하지 않는다.
- 자격·사유·답이 바뀌면 기존 초안과 승인을 더 이상 쓰지 않고 다시 판정한다. 같은 Y1이라도 비동의 유포에서 합성물로 사유가 바뀌면 `change`가 추가된다.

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

예시 결과는 Y1이며 대상별 항목은 `position, medium, change, timeRange` 순서다.

[연결 시험](desk.test.ts)에서 사용한 자료와 실제 호출한 함수를 구분한다.

- 영상 두 편은 P01의 가상 목록과 미리보기 참조를 사용한다. D02 자격·진술 확인, P05 채널 조회, D08·D09·D10 판정, P06 선택, D11 질문 통합을 직접 호출한다.
- Weave 네 양식과 영상 사칭은 시험에서 근거와 미리보기 참조를 만들어 D10에 넣는다. Weave는 D11까지, 영상 사칭은 P06 안내를 확인한 뒤 시험에서 만든 보고 항목으로 D13을 호출한다.
- 권한 상태와 답은 가상 입력이다. 실제 모델의 판단, 브라우저 안내 화면, P07의 답 검사와 발송은 포함하지 않는다.
