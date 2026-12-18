# 통합 접수 설계

[위키에서 담당별 작업 보기](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/통합-접수-세부-명세) · [작업별 MD와 JSON](작업별) · [HTML ZIP 받기](https://github.com/TeamPLJ/open-agentic-web-challenge/archive/refs/heads/sbleeedu1-ai/service-design.zip)

ZIP을 푼 뒤 `docs/service-design/index.html`을 열면 전체 구조도와 작업 의존성을 볼 수 있습니다.

**명세 작성 기준**　이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다.

- **고정 사항**　명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다.
- **담당자 재량**　세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다.

[전체 구조도](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%94%BC%ED%95%B4-%EC%9C%A0%ED%98%95%EB%B3%84-%ED%86%B5%ED%95%A9-%EC%A0%91%EC%88%98%EC%99%80-%EC%97%90%EC%9D%B4%EC%A0%84%ED%8A%B8-%EC%8B%A4%ED%96%89-%EC%84%A4%EA%B3%84) · [HTML 설계 브랜치](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/sbleeedu1-ai/service-design/docs/service-design) · [ZIP 다운로드](https://github.com/TeamPLJ/open-agentic-web-challenge/archive/refs/heads/sbleeedu1-ai/service-design.zip)

## 혼자 시작하기

1. 작업별/P07.md에서 설명을 읽습니다. 작업별/P07.json 한 장에는 앞뒤 조건과 시험이 들어 있습니다. 구현을 맡길 AI에는 필요한 작업 JSON만 줍니다. 연결을 맡길 때는 연결.json과 상대 작업 JSON도 줍니다.
2. Python 3.9 이상에서 `python3 check.py P07`로 해당 작업의 예시를 재현합니다. `python3 check.py`로 모든 예시를 확인할 수 있습니다. 외부 패키지가 필요 없습니다.
3. 새 파일에서 사전 하나를 받아 결과 사전을 돌려주는 `solve(x)`를 작성하면 `python3 check.py P07 solution.py`로 바꿔 시험할 수 있습니다. 신뢰하는 로컬 코드만 실행하세요.
4. 한 작업만 가져갈 때는 check.py와 작업별/P07.json, 예시/example_P07.py를 같은 폴더 구조로 복사합니다. 작업별/P07.md도 함께 읽을 수 있습니다.
5. 누락·철회·변경·중복처럼 해당 작업에 맞는 추가 시험을 만듭니다. 실제 연결 전에는 양쪽의 필드명·자료형·허용 범위를 비교하고 도구 호출·저장 여부를 확인합니다.

예시 함수는 설명한 일부 분기와 입출력을 확인하는 가상 코드입니다. 로그인·권한·모델·네트워크·데이터베이스·동시성·배포 검증을 대신하지 않습니다. 가상 발급기와 미리 확인한 조건은 실제 구현에서 신뢰할 수 있는 상태로 대체합니다. 작업 번호와 경로는 제안입니다. 실제 이슈나 브랜치를 만들지 않습니다.



## 모의 연결 시험

전체 폴더에서 `python3 journey.py`로 실행합니다. 가상 입력으로 연결.json의 각 경로에서 허용한 값을 꺼내고 수신 작업의 처리 결과를 확인합니다. 경로 사용 수는 시험한 분기 수와 다릅니다. 거절·응답 유실·복원·보완·위임 철회·카드 갱신과 제출 보류도 확인합니다. dependencies.html에서 변경한 작업을 선택하면 재시험할 작업을 볼 수 있습니다.


## 사진 대조와 위임

### 정승희 님의 사진 대조 시연과 연결

[구현 기준](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/61fa171d2219cae60ccf8193f7e77b53a2904716) · [도구 정의](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/61fa171d2219cae60ccf8193f7e77b53a2904716/schemas/tools.json) · [호출 코드](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/61fa171d2219cae60ccf8193f7e77b53a2904716/js/webmcp.js)

**현재 시연에서 가능한 일**

1. 브라우저에서 face_models_status로 YuNet·AuraFace·SFace를 확인합니다. WebMCP를 지원하지 않으면 같은 페이지의 faceTools.call을 사용합니다.
2. face_case_create는 화면에서 사람이 동의할 때까지 기다립니다. 코어의 case_id는 16자리 소문자 16진수이고 ttl_sec는 3600입니다. 데스크 사건 번호 C6과 분리해 탭에서만 연결합니다.
3. face_intake_image에 본인 사진을 한 장씩 넣습니다. accepted와 original_destroyed를 확인합니다. 통과한 레코드가 두 개 이상이어야 face_build_template을 호출합니다.
4. face_case_status에서 남은 시간을 확인합니다. face_compare_image에는 case_id와 허용된 image_url 또는 기기에서 준비한 image_base64 중 하나를 전달합니다. 임의 가상 사이트 주소를 허용 목록에 넣지 않습니다.
5. face_case_destroy로 철회·종료를 처리합니다. face_audit_log는 탭에서 점검할 때만 사용합니다. face_batch_compare와 face_run_experiment는 시험 도구입니다.

**서비스에서 연결할 부분**

가상 플랫폼이 공개 위치와 버전, 허용한 시험 첨부를 확인하고 브라우저가 같은 버전의 자료를 로컬 도구에 연결합니다. 이미지 바이트를 모델의 인자나 다른 사이트의 MCP에 전달하지 않습니다. 두 가상 사이트에서 기준 사진을 받는 기능은 이 브랜치에 없습니다.

PDQ 거리 30 이하면 얼굴이 없어도 candidate가 될 수 있습니다. 이는 접수 사진 가운데 유사 자료가 있다는 뜻입니다. 개별 레코드의 피해 범위까지 확인할 수 없습니다. 다른 경우에는 AuraFace와 SFace가 각각 0.31과 0.40 이상이면 얼굴 후보입니다. 하나만 통과하면 human_review로 보류합니다. no_match는 불일치, no_face는 얼굴 미검출, error는 처리 실패입니다. 점수는 탭에서만 읽습니다.

임계값은 이 시연판의 기준입니다. 모델과 평가 결과는 K05에서 별도로 검증합니다. 이 도구가 단독 사본 검색, 영상 장면 추적, 합성 판별, 신고 또는 보호 등록을 수행하지는 않습니다. 별도 사본 경로는 검증 전까지 끕니다.

### 에이전트가 초안을 준비할 때

| 피해 유형 | 확인할 사실 | 보류할 예 |
|---|---|---|
| 비동의 성적 이미지 | 당사자가 지목한 자료와 공개를 허락하지 않은 범위, 현재 게시물의 관계 | 일반 셀카만 비슷하거나 허락한 계정인지 모름 |
| 합성물 | 본인이 설명한 변경 부분과 대상의 연결 또는 이미 지목한 합성본의 재게시 근거 | 단순 편집 표시만 있거나 변경 설명이 ‘모름’ |
| 사칭 | 해당 인물임을 자처하는 공개 표현과 본인·대리 운영 권한에 대한 부인 | 동명이인, 팬 소개, 계정 탈취 의심 |

제보와 공개 조회 결과, 사진 대조 단서를 구분합니다. 계정명은 선택 단서입니다. 현재 로그인 계정과의 관계는 플랫폼이 허용된 범위에서만 비교합니다. 본인이 지목했거나 실제 근거로 연결한 대상에만 진술을 적용합니다. 피해 자료가 없으면 주소·본문부터 조사합니다.

여러 사유가 있으면 모두 보존합니다. 같은 글은 한 번에 한 사유만 준비합니다. 우선할 근거가 없고 선택에 따라 전송값이 바뀐다면 승인 화면에서 차이를 설명합니다. 지원하지 않는 양식은 안내로 남깁니다. 조사할 수 없는 건도 결과 보고서에 포함합니다.
