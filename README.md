# Open Agentic Web Challenge

피해자가 한 번 설명하면 에이전트가 가상의 소셜미디어와 동영상 플랫폼을 조사합니다. 근거가 충분한 건부터 신고서를 준비하고, 피해자가 건별로 승인하면 모의 신고를 접수합니다. 신고한 건이 없어도 조사 결과와 보류 이유를 알려 줍니다.

## 연결 시험과 가상 광고 검색

- Node 24와 Chrome을 준비하고 `npm ci` 후 `npm run test:local`로 기본 13건의 두 사이트와 상담·접수·복구를 확인합니다. [조사 한도](scripts/B09.md#b10-데스크-연결-확인)는 모든 구성에서 1,000회와 180초로 시작합니다.
- [얼굴 사진만으로 광고를 찾는 시험](scripts/face-search-browser.mjs)은 가상 사진 100장·영상 30편 중 예약 게시물 6건을 제외한 124건과 기본 13건을 함께 조회합니다. Weave 103건과 Frame 34건입니다. 영상은 대표 이미지만 대조합니다.
- 이 시험에는 저장소 밖의 승인된 가상 미디어와 기기 대조 모델이 필요합니다. `PLJ_MEDIA_DIR`은 [표본 목록](scripts/festival.ts)의 JPEG·MP4 폴더, `PLJ_LOCAL_RILEY`는 가상 성인 Riley의 face-1.jpg, face-2.jpg, face-3.jpg, original.jpg, scene.jpg 폴더, `PLJ_MODEL_ROOT`는 [모델 빌드](scripts/build-models.ts)로 만든 models 폴더의 상위 경로입니다. 기본 모델 경로는 `dist/desk`입니다. 개인 사진이나 API 키를 사용하지 마세요.
- 세 경로를 설정하고 `npm run test:expanded`를 실행합니다. 제공자 대화만 모의 응답으로 처리합니다. 링크·사본 입력 없이 얼굴 사진 3장으로 두 목록을 검사하고, 가상 광고에서 바뀐 부분을 확인한 뒤 그 한 건만 승인해 접수증을 확인합니다. 외부 표본과 모델은 Git에 추가하거나 일반 배포에 복사하지 않습니다.
- 직접 시연할 때는 같은 경로에서 `npm run demo:expanded`를 실행합니다. 새 Chrome에서 Demo guide의 Photo samples and protection을 열어 사진을 준비합니다. 대화에는 본인이 직접 입력한 키와 실제 제공자를 사용하며 요금이 발생할 수 있습니다. 제공자와 양쪽 사이트의 권한은 각각 확인합니다. Desk 탭을 닫으면 로컬 서버가 종료됩니다.

### 추가 시험과 팀 미리보기

- 세 사람의 [실습 자료와 대응표](samples/README.md)를 이용하려면 `PLJ_SAMPLES_DIR`을 Riley, Jordan, Casey 폴더의 상위 경로로 지정합니다. 이 경우 `PLJ_LOCAL_RILEY`는 생략할 수 있습니다. 로컬 빌드는 기준 해시를 확인한 15장만 안내 화면에서 제공합니다. 배포판에는 내려받기용 사진을 넣지 않습니다.
- `npm run test:flows`는 Chrome에서 모델 연결·취소, 직접 신고 안내, 초안, 조사와 철회, 화면 크기 10종, 기본·확장 피드와 팀 미리보기를 확인합니다. 별도 키나 유료 호출은 필요 없습니다. 공개 CI에서는 기존 미디어를 반복 사용해 137건의 목록과 6건의 새 게시를 검사합니다. 인물 식별 성능은 이 결과로 판단할 수 없습니다.
- 위 경로와 실제 자료를 준비하면 `npm run test:festival -- --cursor-wait`로 목록 만료·재동의, 사진·세로 영상·댓글과 예약 게시를 시험합니다. `npm run test:core`는 같은 137건에서 사본과 얼굴을 모두 대조하고, `npm run test:linked`는 주소가 있는 사건에서 모델 일부를 받지 못한 경우와 본인 계정 제외·사칭 신고를 확인합니다. `npm run test:parts`는 `dist/desk/models`에 설치된 모델 조각을 확인합니다.
- 기본 조사 시간은 180초입니다. 느린 환경에서 한도에 도달하면 기본 시험이 중단됩니다. `npm run test:core -- --allow-extension`은 시험에서만 화면의 60초 추가 승인을 최대 두 번 누르고 횟수를 출력합니다. `--scan`만 지정하면 사본, `--scan --faces`는 얼굴, `--scan --both`는 두 방법을 사용합니다. 세 경우 모두 외부 대화와 접수 없이 조사합니다.
- `npm run demo -- --festival --team`은 세 사이트만 열 수 있게 제한한 팀 미리보기입니다. 다른 시험과 함께 실행하려면 `PLJ_LOCAL_PORT`에 연속으로 쓸 수 있는 세 포트의 첫 번호를 지정합니다. 기본값은 4440입니다.
- 모델 설정의 연결 시험은 선택한 제공자에 고정된 짧은 요청을 한 번 보냅니다. 사용료가 발생할 수 있습니다. 목록은 설정 예시이며 제공자별 호환성을 보증하지 않습니다. Otari와 EU는 연결 시험만 가능하고 Ollama와 LM Studio는 개발 환경에서만 선택할 수 있습니다. [고지·판본·승인본 점검과 복구](scripts/B09.md)를 거친 뒤에만 공개 배포를 진행합니다.

## GitHub에서 설계 읽기

- [공모전 위키](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki)에서 기획, 공모전 규격과 기술 조사 자료를 확인합니다.
- [전체 구조도와 서비스 흐름](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%94%BC%ED%95%B4-%EC%9C%A0%ED%98%95%EB%B3%84-%ED%86%B5%ED%95%A9-%EC%A0%91%EC%88%98%EC%99%80-%EC%97%90%EC%9D%B4%EC%A0%84%ED%8A%B8-%EC%8B%A4%ED%96%89-%EC%84%A4%EA%B3%84)에서 사용자 브라우저와 두 사이트가 주고받는 요청을 살펴봅니다.
- [담당별 작업 51개](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%86%B5%ED%95%A9-%EC%A0%91%EC%88%98-%EC%84%B8%EB%B6%80-%EB%AA%85%EC%84%B8)에서 입출력과 예외 처리, [AI용 JSON 사용법](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%86%B5%ED%95%A9-%EC%A0%91%EC%88%98-%EC%84%B8%EB%B6%80-%EB%AA%85%EC%84%B8#ai)을 확인합니다.

AI가 팀 회의록을 바탕으로 작성한 명세입니다. 명세에 정한 입출력의 형식과 의미, 변수명과 함수명은 유지합니다. 세부 구현 방식은 각 담당자가 결정합니다.

| 담당 | 구현 범위 | 작업 |
|---|---|---|
| 박준 | 피해자 데스크, 조사 계획과 근거 판정, 승인과 결과 보고 | [D01–D17](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%94%BC%ED%95%B4%EC%9E%90-%EB%8D%B0%EC%8A%A4%ED%81%AC-%EC%9E%91%EC%97%85) |
| 이성빈 | 두 플랫폼 에이전트, 가상 사이트와 MCP, 신고 양식 | [P01–P15](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EA%B0%80%EC%83%81-%ED%94%8C%EB%9E%AB%ED%8F%BC%EA%B3%BC-MCP-%EC%9E%91%EC%97%85) |
| 정승희 | 브라우저 런타임, 공통 LLM 라우터와 사진 대조 | [R01–R11, K01–K05](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80-%EB%9F%B0%ED%83%80%EC%9E%84%EA%B3%BC-%ED%86%B5%ED%95%A9-%EC%BD%94%EC%96%B4-%EC%9E%91%EC%97%85) |
| 팀 | 통합 시험, 규격 확인, 제출과 시연 | [F01–F03](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%86%B5%ED%95%A9-%EC%8B%9C%ED%97%98%EA%B3%BC-%EA%B3%B5%EB%AA%A8%EC%A0%84-%EC%A0%9C%EC%B6%9C) |

사진 대조는 정승희 님이 구현한 [`61fa171` 버전](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/61fa171d2219cae60ccf8193f7e77b53a2904716)을 기준으로 설계했습니다. [K04](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80-%EB%9F%B0%ED%83%80%EC%9E%84%EA%B3%BC-%ED%86%B5%ED%95%A9-%EC%BD%94%EC%96%B4-%EC%9E%91%EC%97%85#k04)에서 찾은 사진은 조사 후보입니다. [D09](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%94%BC%ED%95%B4%EC%9E%90-%EB%8D%B0%EC%8A%A4%ED%81%AC-%EC%9E%91%EC%97%85#d09)에서 피해자의 진술과 게시물 정보를 대조해 신고 근거를 확인합니다.

## D06과 P02·P03 연결

[Weave 계정·사진](src/platform/social-agent/README.md)과 [Frame 채널·영상](src/platform/video-agent/README.md)에서 공개 조회에 바뀐 필드, 기존 예시와의 차이, 독립 시험 방법을 확인할 수 있습니다. 위키와 별도 설계 브랜치의 `D06 → P02·P03` 예시는 이전 `action` 형식입니다.

[Weave 공개 조회 서버 P04](src/platform/social-mcp/README.md)와 [Frame 영상 조회 서버 P05](src/platform/video-mcp/README.md)에서 도구를 직접 호출하고 공개 상태 변경 전후의 결과를 확인할 수 있습니다.

## 신고 양식 선택

[P06의 다섯 양식](src/platform/forms/README.md)에서 D02가 확인한 자격과 D10이 선택한 사유에 따라 D11에 넘길 질문이 어떻게 달라지는지 확인할 수 있습니다.

## HTML 공유본 열기

[별도 설계 브랜치](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/sbleeedu1-ai/service-design/docs/service-design)에서 [ZIP 파일](https://github.com/TeamPLJ/open-agentic-web-challenge/archive/refs/heads/sbleeedu1-ai/service-design.zip)을 내려받습니다. 압축을 풀고 `docs/service-design/index.html`을 열면 구조도의 작업 번호를 누르거나 의존성 화면에서 변경 영향을 확인할 수 있습니다.

작업별 예시는 가상 입력을 사용합니다. [독립 시험과 모의 연결 시험](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/sbleeedu1-ai/service-design/docs/service-design/current)의 실행 방법과 [실제 브라우저에서 확인할 항목](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%86%B5%ED%95%A9-%EC%8B%9C%ED%97%98%EA%B3%BC-%EA%B3%B5%EB%AA%A8%EC%A0%84-%EC%A0%9C%EC%B6%9C#f02)을 구분해 확인하세요.

[팀 위키](https://github.com/TeamPLJ/team/wiki) · [팀 보드](https://github.com/orgs/TeamPLJ/projects/1)
