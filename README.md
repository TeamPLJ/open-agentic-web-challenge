# 옆얼굴도 찾을 수 있을까?

[@sbleeedu1-ai](https://github.com/sbleeedu1-ai)의 얼굴 검색 시연 · [12월 16일 팀 위키 발표](https://github.com/TeamPLJ/team/wiki/얼굴-임베딩으로-옆얼굴-찾기와-합성-흔적-검사)

> **공모전 채택 보류 · 로컬 연구용**
> KP-RPE ViT-B + DFA 가중치의 개인 비상업용 조건 때문에 팀 공모전 공개 시연과 재배포 허가를 확인하지 못했습니다. 모델 및 사진 파일은 포함하지 않았습니다. 아래 자료별 이용 조건이 본인의 용도에 맞는 경우에만 받으세요.

한 사람의 기준 사진을 **1~3장** 선택하세요. 한두 장이면 유사도순으로 보여줍니다. 정면과 양쪽 사선 세 장이면 위키에서 설명한 **후보·제외·보류** 판정과 근거도 볼 수 있습니다. 개인 비상업용 연구 시연입니다.

## 한 장의 사진이 판정으로 이어지는 과정

```mermaid
flowchart TD
  A["기준 사진 1~3장 + 비교할 사진"] --> B["YuNet · 얼굴 검출과 다섯 점 정렬"]
  B --> C["112 × 112 얼굴 → DFA가 눈·코·입 위치 보정"]
  C --> D["KP-RPE ViT-B · 사진마다 512차원 특징 추출"]
  D -->|기준 1~2장| S["평균 방향과의 유사도순으로 정렬 · 직접 확인"]
  D -->|기준 3장| E{"세 방향 평균과 비교한 유사도"}
  E -->|상한 초과| K["후보"]
  E -->|하한 미만| O["제외"]
  E -->|경계 구간| R["해당 쌍만 112 → 40 → 112로 다시 추출"]
  R --> J{"정면과 더 가까운 사선의 점수로 재판정"}
  J -->|충분히 높음| K
  J -->|충분히 낮음| O
  J -->|애매함 또는 실패| H["보류"]
  B -->|비교할 얼굴이 없거나 여러 명| H
  classDef keep fill:#ddf5ee,stroke:#006457,color:#104c43
  classDef hold fill:#fff2ce,stroke:#a05c00,color:#633900
  class K keep
  class H hold
```

## 모델 없이 먼저 확인하기

Node.js 22.12 이상에서 `node --test src/core/test.mjs`를 실행하세요. 패키지나 모델을 받지 않고 합성 벡터로 비교·보류·재검사 흐름을 확인할 수 있습니다. 실제 인식 정확도를 측정하는 테스트는 아닙니다.

## 내 컴퓨터에서 시연하기

실행 위치가 개인 컴퓨터여도 팀 공모전 준비에 대한 허가가 생기지는 않습니다. [원배포처의 사용 조건](https://huggingface.co/openkiwi-ai/kprpe-vitb-dfa#licence-and-use)을 먼저 확인하세요. 원본과 양자화 가중치, 위키 사진을 저장소나 공유 폴더에 올리지 마세요.

[Node.js](https://nodejs.org/) 22.12 이상, [uv](https://docs.astral.sh/uv/getting-started/installation/), Chrome을 준비하세요. 브랜치를 내려받은 폴더에서 실행합니다.

```sh
npm ci
npm start
```

1. 터미널에 표시된 `http://127.0.0.1:…` 주소를 Chrome에서 열고 **모델 받기**를 누릅니다. 최초 약 463 MB를 받아 이 컴퓨터에서 약 118 MB로 변환합니다. uv가 Python과 변환 패키지를 준비합니다.
2. 직접 준비한 사진을 쓰거나 **위키 사진 67장 받기**를 누릅니다. 버튼을 누르면 [팀 위키의 공통 사진](https://github.com/TeamPLJ/team/wiki/얼굴-임베딩-테스트용-데이터셋)을 원출처에서 받아 프로젝트의 `samples/` 폴더에 저장합니다. 다시 실행하면 검증된 파일을 재사용합니다.
3. **기준 사진 1~3장**에 같은 사람의 사진을 한 번에 선택합니다. 세 장을 넣으면 미리보기에서 정면을 지정하세요. 두 사선은 순서가 바뀌어도 됩니다. **비교할 사진**에는 다른 사진을 여러 장 선택하고 **분석 시작**을 누릅니다. 같은 파일을 양쪽에 넣으면 그 비교는 보류합니다.
4. 결과에서 사진별 1차 유사도와 판정 근거를 확인하세요. **초기화**는 화면의 사진 선택과 결과를 지웁니다. 내려받은 파일은 남습니다. 서버는 터미널에서 Ctrl+C로 종료합니다.

**처음 해볼 예시** · `samples/`에서 `001_1_front.jpg`, `001_2_left.jpg`, `001_3_right.jpg`를 등록하세요. 비교 사진으로 `001_4_profile-left.jpg`와 `003_1_front.jpg`를 골라 같은 사람의 옆얼굴과 다른 사람의 정면이 어떻게 구분되는지 확인하세요.

## 위키 발표와 코드 연결하기

| 발표 | 질문 | 코드에서 볼 곳 |
| --- | --- | --- |
| 1–2쪽 | 사진이 달라도 왜 비교할 수 있나? | [입력 확인](src/input.ts)에서 파일 해시는 중복 확인에 쓰고 [특징 비교](src/core/features.mjs)에서 얼굴끼리 비교합니다. |
| 3쪽 | 다섯 점은 왜 두 번 찾나? | [검출과 정렬](src/vision/geometry.ts)에서 YuNet이 사진 전체에서 눈·코·입을 찾습니다. [추론](src/engine.ts)에서 정렬한 얼굴을 DFA와 KP-RPE가 결합된 모델에 넣습니다. |
| 4쪽 | 67장 중 왜 208쌍인가? | [위키 사진 목록](scripts/photos.json) 중 발표 채점에는 8명 × 기준 3장과 비교 사진 26장을 썼습니다. 26장 × 8명은 본인 26쌍과 타인 182쌍입니다. 셀카 15장과 크롭 2장은 채점에서 뺐습니다. 화면에서는 한 번에 한 사람을 기준으로 비교합니다. |
| 5쪽 | 모델은 어떻게 작아졌나? | [변환 코드](scripts/models.py)가 가중치를 INT8로 저장합니다. 연산은 FP32입니다. [모델 목록](models.json)에 받은 원본과 변환 결과의 SHA-256이 있습니다. |
| 6–7쪽 | 옆얼굴을 놓치거나 잘못 고르는 일을 어떻게 줄이나? | [검색 흐름](src/search.mjs)에서 상위 몇 장으로 자르지 않고 [1차 분기](src/core/rule.mjs) → [재검사 대상 선택과 보류](src/core/guard.mjs) → [점수 보정](src/core/rescue.mjs)을 거칩니다. |
| 8–9쪽 | 사진과 특징은 어디로 가나? | [로컬 서버](scripts/server.mjs)는 화면·모델을 제공하고 정해진 다운로드만 실행합니다. [브라우저 작업 스레드](src/worker.ts)가 사진을 분석합니다. 외부 에이전트 연결과 신고는 발표에서 제안한 범위입니다. |
| 10쪽 | 합성 여부도 판단하나? | [판정 입력](src/core/selective.mjs)에 합성 탐지 점수는 없습니다. 얼굴이 닮았다는 결과만으로 합성 여부나 피해 사실을 판단할 수 없습니다. |

### 결과 읽기

- 1차 점수는 기준 특징의 평균 방향과 비교 사진 사이의 코사인 유사도입니다. 확률이 아닙니다. 한두 장으로 검색할 때는 아래 판정 기준을 쓰지 않습니다. 세 장일 때는 약 0.1258 미만은 제외, 약 0.3773 초과는 후보입니다. 실제 계산에는 [고정된 전체 자릿수](src/search.mjs)를 사용합니다.
- 세 방향 비교에서 경계 구간이면 해당 쌍의 기준 사진과 비교 사진을 다시 처리합니다. 정면과 두 사선 중 더 닮은 쪽을 함께 보고, 1차와 재검사 점수를 3 대 1로 섞습니다. 검출 신뢰도와 얼굴 크기 차이를 보정해도 근거가 약하면 보류합니다.
- 기준 사진이 잘못되면 등록 단계에서 멈춥니다. 비교 사진의 얼굴을 하나로 정할 수 없으면 그 사진만 보류합니다. 후보는 직접 검토해야 하며 새 인물에 대한 정확도는 확인되지 않았습니다.

## 모델을 교체한다면

[비교 코어](src/core/)는 같은 모델에서 얻은 512차원 특징을 받습니다. [모델 정보](models.json)와 [다운로드·변환](scripts/models.py), [입출력과 정렬](src/engine.ts)을 교체 모델의 형식에 맞춰야 합니다. 다른 차원은 [특징 검사](src/core/features.mjs)도 수정해야 합니다. 기준 사진과 비교 사진을 모두 다시 추출하고 [1차 기준](src/search.mjs)과 [재검사 보정값](src/core/rescue.mjs)을 새 모델로 검증하세요.

## 자료 출처와 범위

얼굴 특징 추출은 Kim 외, [KeyPoint Relative Position Encoding for Face Recognition](https://arxiv.org/abs/2403.14852) (CVPR 2024)의 [KP-RPE](https://huggingface.co/minchul/cvlface_adaface_vit_base_kprpe_webface12m)와 [DFA](https://huggingface.co/minchul/cvlface_DFA_mobilenet)를 OpenKiwi가 결합한 ONNX를 사용합니다. 원 가중치 배포자는 학습 데이터의 이용 조건을 따르도록 요청합니다. DFA 학습 자료의 조건은 확인되지 않았습니다.

- [YuNet](https://huggingface.co/opencv/face_detection_yunet)과 [KP-RPE ViT-B + DFA](https://huggingface.co/openkiwi-ai/kprpe-vitb-dfa#licence-and-use)를 사용합니다. 후자의 배포자는 개인 비상업용으로 제한합니다. [해당 버전의 이용 조건](https://huggingface.co/openkiwi-ai/kprpe-vitb-dfa/raw/4ea529d988cb478973b11a7baa02193114b87065/LICENSE)에서 상금이 있는 팀 공모전의 공개 시연과 양자화 가중치 재배포 허락은 확인되지 않았습니다.
- 각도·조명·표정 50장과 크롭 2장은 [Contardo 외, FRMDB](https://doi.org/10.3390/s23041939)의 [연구·교육용 자료](https://github.com/airtlab/face-recognition-from-mugshots-database#dataset-release-agreement)입니다. 셀카 15장은 [Axon Labs 공개 샘플](https://huggingface.co/datasets/AxonData/Selfie_and_Official_ID_Photo_Dataset)입니다. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 조건에 따라 출처를 표시하며 원본 내용은 그대로 두고 파일명만 바꿉니다.
- 사용 동의를 받은 사진으로만 확인하세요. 모델과 위키 사진은 각각 `.local/models/`, `samples/`에 보관합니다. 개인 사진·특징값·판정 결과는 업로드하지 않습니다.
