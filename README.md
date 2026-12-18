# 같은 사진일까, 같은 사람일까? · 로컬 시연판

[@sbleeedu1-ai](https://github.com/sbleeedu1-ai) · [공모전 위키 발표 1–10쪽](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/얼굴-임베딩으로-옆얼굴-찾기와-합성-흔적-검사)

> **이성빈 개인 실험**　공모전 팀 설계의 [사진 대조 기준](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80-%EB%9F%B0%ED%83%80%EC%9E%84%EA%B3%BC-%ED%86%B5%ED%95%A9-%EC%BD%94%EC%96%B4-%EC%9E%91%EC%97%85#k04)과 [기준 코드](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/61fa171d2219cae60ccf8193f7e77b53a2904716)는 별도로 확인할 수 있습니다.

**사진을 넣으면 파일 해시와 이미지 지문을 추출하고, 선택한 경우 얼굴 특징도 추출합니다.** 같은 사진을 잘라 올린 경우와 같은 사람을 옆에서 새로 찍은 경우를 따로 찾습니다. 얼굴이 보이지 않아도 사본 검색은 할 수 있습니다.

- `sbleeedu1-ai/face-search-core`는 다른 화면에서 호출할 수 있는 브라우저용 코드입니다.
- `sbleeedu1-ai/face-search-demo`는 같은 코어에 로컬 서버, 사진 선택 화면, 모델·위키 사진 받기 버튼을 더합니다.

> 사본 검색은 얼굴 가중치 없이 실행됩니다. 얼굴 검색에 쓰는 [KP-RPE + DFA](https://huggingface.co/openkiwi-ai/kprpe-vitb-dfa#licence-and-use)는 개인 비상업용으로 제한됩니다. 이 모델을 사용하는 공모전 출품과 가중치 재배포는 보류했습니다. 저장소에 원본·양자화 가중치와 사진은 없습니다.

## 바로 실행하기

Node.js 22.12 이상과 Chrome을 준비하세요. 얼굴 모델을 받으려면 [uv](https://docs.astral.sh/uv/getting-started/installation/)도 필요합니다.

```sh
npm ci
npm start
```

터미널에 표시된 `http://127.0.0.1:…` 주소를 Chrome에서 엽니다. [로컬 서버](scripts/server.mjs)는 화면과 실행 파일을 제공하고 버튼으로 요청한 자료만 받습니다. [화면 코드](src/app.mjs)는 아래의 코어 함수를 호출합니다. 사진을 외부로 전송하지 않습니다.

1. **사진 준비** · 직접 준비한 사진을 사용하거나 아래 자료별 조건을 확인하고 **위키 사진 67장 받기**를 누르세요. [다운로드 코드](scripts/samples.mjs)가 원출처에서 받아 SHA-256을 확인하고 `samples/`에 저장합니다. 이미 검증한 파일은 다시 받지 않습니다.
2. **사본만 확인** · 기준에 `031_1_front.jpg`, 비교에 같은 파일과 `crop_031.png`를 넣고 사본 검색을 누르세요. 동일 파일과 부분 사본 후보가 어떻게 구분되는지 확인합니다. 이 단계에는 얼굴 모델이 필요 없습니다.
3. **얼굴도 확인** · 사용 범위가 맞을 때만 **얼굴 모델 받기**를 누르세요. 원본 약 463 MB를 받아 이 기기에서 약 118 MB로 변환합니다. 기준에 `001_1_front.jpg`, `001_2_left.jpg`, `001_3_right.jpg`를 함께 넣고 정면을 지정합니다. 비교에 `001_4_profile-left.jpg`와 `003_1_front.jpg`를 넣고 **사본과 얼굴 검색**을 누르세요. 사본으로 잡히지 않은 새 사진도 얼굴이 닮았으면 후보가 될 수 있습니다.
4. **결과 확인** · 요약에서 기준 사진과 동일 파일, 편집·부분 사본 후보를 나란히 확인합니다. 얼굴 검색은 기준이 세 장이면 같은 사람으로 보이는 후보를 모두 표시합니다. 한두 장이면 유사도 상위 3장까지 먼저 보여주고 동일 인물 판정은 하지 않습니다. 사진을 누르면 크게 볼 수 있습니다.
5. **상세 근거** · 요약 아래의 사본 검색 상세와 얼굴 검색 상세를 펼치면 모든 비교 결과와 보류 사유를 볼 수 있습니다. 같은 파일은 얼굴 후보 집계에서 빠집니다. 한 사진이 여러 기준과 일치해도 각 요약 항목에서는 한 장으로 셉니다. 초기화하면 화면의 선택과 결과가 지워집니다. 내려받은 자료는 남습니다. 서버는 터미널에서 Ctrl+C로 종료하세요.

## 한 장에서 무엇을 얻나

| 결과 | 물어볼 수 있는 질문 | 읽는 방법 |
| --- | --- | --- |
| SHA-256 파일 해시 | 복사한 파일인가? | 파일 내용이 같으면 해시가 같습니다. JPEG로 다시 저장하면 달라질 수 있습니다. |
| PDQ 이미지 지문 | 크기나 압축을 바꾼 사본인가? | 사진 전체를 256비트로 표현합니다. 다른 비트 수가 적을수록 닮았습니다. |
| ORB 부분 대조 | 원본 일부만 남았나? | 두 사진에 공통으로 남은 점을 찾아 위치와 화소를 맞춰 봅니다. |
| 얼굴 임베딩 | 새로 찍은 사진에도 같은 인물이 있을까? | 한 얼굴을 숫자 512개로 표현합니다. 두 벡터의 방향이 가까울수록 유사도가 높습니다. |

## 사진을 검색하는 두 경로

```mermaid
flowchart TD
  A["기준 사진 1~3장 + 비교 사진"] --> S["SHA-256 · 파일 내용 확인"]
  S -->|같은 파일| I["동일 파일 표시 · 얼굴 비교 보류"]
  S -->|다른 파일| P["사진 전체의 PDQ 지문 비교"]
  P -->|품질 부족| U["사본 판단 보류"]
  P -->|원본 또는 회전·반전 일치| C["전체 사본 후보"]
  P -->|전체 불일치| O["ORB 대응점 → 겹친 부분 정렬 → 화소와 PDQ 확인"]
  O -->|통과| T["부분 사본 후보"]
  O -->|근거 부족| X["일치 근거 없음 또는 검사 미완료"]
  S -->|다른 파일 · 얼굴 검색 선택 시| Y["YuNet · 얼굴과 다섯 점 검출"]
  Y -->|한 얼굴| F["112 × 112 정렬 → DFA 위치 보정 → KP-RPE ViT-B"]
  Y -->|미검출 또는 여러 얼굴| H["비교 보류 · 기준 사진이면 등록 중단"]
  F --> V["사진마다 512차원 특징 추출"]
  V -->|기준 1~2장| R["평균 방향과 유사한 순서로 정렬"]
  V -->|기준 3장| B{"정면과 양쪽 사선의 평균 방향과 비교"}
  B -->|상한 초과| K["후보"]
  B -->|하한 미만| N["제외"]
  B -->|경계 구간| D["해당 사진만 112 → 40 → 112로 다시 추출"]
  D --> E{"정면과 더 가까운 사선으로 점수 보정"}
  E -->|높음| K
  E -->|낮음| N
  E -->|불확실 또는 실패| Z["보류"]
```

이 그림은 판정 기준을 보여줍니다. 사본과 얼굴 검색은 독립적으로 실행합니다. 사본을 못 찾아도 얼굴을 비교하고, 얼굴을 못 찾아도 사본 결과를 유지합니다. 같은 파일은 사본 쪽에 표시하고 얼굴 점수에서는 뺍니다.

## 화면에서 코어 호출하기

[공개 함수](src/index.mjs)는 Chrome에서 선택한 `File`을 받습니다. 아래의 `refs`와 `pool`은 각각 기준 사진과 비교 사진을 선택한 파일 입력 요소입니다.

```js
import { extractPhoto, findCopies, findFaces } from '/core.js'

const refs = document.querySelector('#refs').files
const pool = document.querySelector('#pool').files
const features = await extractPhoto(refs[0]) // sha256, pdq, quality, face = null
const copies = await findCopies(refs, pool) // 모든 기준과 비교 사진의 조합

// 얼굴 모델이 준비된 경우에만 실행
const withFace = await extractPhoto(refs[0], { face: true })
const faces = await findFaces(refs, pool) // 3장이면 첫 장을 정면으로 전달
```

- `extractPhoto`는 SHA-256과 PDQ를 16진수 문자열로 반환합니다. 얼굴을 요청하면 `face.vector`와 검출 정보도 받습니다. 검출 실패 시 `vector`는 null이고 `reason`에 사유가 있습니다. 원시 특징을 로그나 저장소에 남기지 마세요.
- `findCopies`는 기준별로 `referenceIndex`와 비교 사진의 `id`를 돌려줍니다. `identical`은 동일 파일, `possible`은 전체 사본 후보, `partial`은 부분 사본 후보입니다. `apart`는 일치 근거 부족, `uncertain`은 낮은 품질, `incomplete`는 부분 검사 미완료, `error`는 처리 실패입니다.
- `findFaces`는 같은 `id`로 결과를 연결합니다. `rank`는 직접 확인할 순위, `keep`은 후보, `out`은 제외, `hold`는 보류입니다. `score`는 1차 코사인 유사도이고 확률이 아닙니다. `second`는 재검사 시도 여부입니다. 기준 등록에 실패하면 호출이 실패합니다.
- 사진은 JPG·PNG, 한 장당 16 MiB·2천만 화소·긴 변 8192px 이하입니다. 기준 1~3장, 비교 1~120장을 받습니다. 세 번째 인자에 `{ signal, progress }`를 주면 중지와 진행률 표시를 연결할 수 있습니다.

## 위키 발표와 코드 연결하기

| 발표 | 질문과 근거 | 구현 범위 |
| --- | --- | --- |
| 1–2쪽 | 잘린 사본과 같은 사람의 새 사진을 어떻게 구분하나? | [파일 해시](src/input.ts), [PDQ](src/copy/pdq.ts), [회전·반전](src/copy/turns.ts), [ORB 부분 비교](src/copy/partial.ts)를 [얼굴 검색](src/search.mjs)과 따로 실행합니다. |
| 3쪽 | 다섯 점을 왜 두 번 찾나? | [YuNet 정렬](src/vision/geometry.ts)은 사진 전체에서 얼굴을 자릅니다. [추론](src/engine.ts)은 잘라낸 얼굴에서 DFA와 KP-RPE를 함께 실행합니다. |
| 4쪽 | 67장이 왜 208쌍인가? | [표본 구성](src/wiki.mjs)은 등록 8명 × 3장과 후보 26장을 사용합니다. 본인 26쌍과 타인 182쌍입니다. 셀카 15장과 크롭 2장은 얼굴 평가에서 제외했습니다. |
| 5쪽 | 왜 KP-RPE인가? | 긴 변 128px·JPEG 품질 65에서 발표 당시 SFace 14장, Buffalo_L 24장, KP-RPE 26장을 찾았습니다. 채택한 KP-RPE만 연결했습니다. [변환](scripts/models.py)은 가중치를 INT8로 저장해 약 118 MB로 줄입니다. 연산은 FP32입니다. |
| 6쪽 | 옆얼굴과 압축본은 어떻게 찾나? | [세 방향 특징](src/core/features.mjs) → [1차 분기](src/core/rule.mjs) → [선택적 재검사](src/core/guard.mjs) → [보정](src/core/rescue.mjs) 순서입니다. 상위 몇 장으로 제한하지 않습니다. |
| 7쪽 | 보류는 왜 필요한가? | 발표의 89가지 화질 조합에서 보류 22쌍은 본인과 타인 각 11쌍이었습니다. 같은 8명으로 반복한 과거 측정입니다. 이번 코드의 고정 표본 평가는 원본과 120px 압축본 두 조건입니다. |
| 8–9쪽 | 에이전트에 무엇을 전달하나? | [작업 스레드](src/worker.ts)는 기기에서 분석합니다. 사진과 특징은 기기에 두고 아래 예시처럼 필요한 결과만 전달하는 구상입니다. 공개 네트워크 연결, 신고·삭제 요청, 후속 보고는 제안 단계입니다. |
| 10쪽 | 합성 여부도 판단하나? | 별도 GenD 실험에서 실제 촬영본 26장 중 15장을 합성으로 잘못 표시했습니다. 합성본이 없어 탐지율은 알 수 없습니다. 합성 탐지기는 이 코어와 후보 판정에 포함하지 않았습니다. |

### 판정 기준을 읽는 법

[사본 기준](src/copy/policy.json)은 양쪽 PDQ 품질 50 이상, 지문 차이 31비트 이하입니다. 전체 사진과 회전·반전을 비교한 뒤 불일치하면 [부분 검사](src/copy/geometry.json)에서 ORB 점의 배치, 화소 차이, 상관도, 정렬한 영역의 PDQ를 확인합니다. 작은 조각은 놓칠 수 있습니다.

얼굴 기준 사진이 세 장이면 [1차 기준](src/search.mjs) 약 0.1258 미만은 제외, 약 0.3773 초과는 후보입니다. 경계에서는 정면과 더 닮은 사선 쪽을 보고 1차 점수와 재검사 점수를 3 대 1로 섞습니다. 검출 신뢰도와 얼굴 크기도 반영합니다. 후보는 사람이 검토할 대상입니다. 신원·피해·신고 여부를 확정하지 않습니다.

### 같은 표본으로 발표 6쪽 확인하기

[위키 사진](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/얼굴-임베딩-테스트용-데이터셋)에서 시연판이 저장한 파일명과 SHA-256을 [목록](scripts/photos.json)으로 확인합니다. 모델 준비 후 아래 함수에 67장을 전달하면 필요한 50장만 검증해 사용합니다. 압축은 비교 사진만 긴 변 120px, JPEG 품질 42로 변환합니다.

```js
import { evaluateWiki } from '/core.js'
const original = await evaluateWiki(files)
const compressed = await evaluateWiki(files, { compress: true })
console.table([original.metrics, compressed.metrics])
```

발표에서는 원본 26장, 압축본 23장을 찾았습니다. 압축본에서 본인 3쌍과 타인 2쌍을 보류했습니다. 새 사람에 대한 정확도는 검증되지 않았습니다.

### 에이전트에 전달할 최소 결과 예시

아래는 가상 번호로 만든 연동 예시입니다. 보류와 실패를 구분하고, 파일명·해시·얼굴 벡터는 제외합니다. 자동 전송은 없습니다.

```json
[
  { "id": "q0", "copy": "partial", "face": "hold" },
  { "id": "q1", "copy": "error", "face": "hold" }
]
```

## 모델을 교체한다면

[비교 코어](src/core/)는 같은 모델에서 얻은 512차원 특징을 받습니다. [모델 정보](models.json)와 [다운로드·변환](scripts/models.py), [입출력과 정렬](src/engine.ts)을 교체 모델의 형식에 맞춰야 합니다. 다른 차원은 [특징 검사](src/core/features.mjs)도 수정해야 합니다. 기준 사진과 비교 사진을 모두 다시 추출하고 [1차 기준](src/search.mjs)과 [재검사 보정값](src/core/rescue.mjs)을 새 모델로 검증하세요.

## 자료 출처와 범위

얼굴 특징 추출은 Kim 외, [KeyPoint Relative Position Encoding for Face Recognition](https://arxiv.org/abs/2403.14852) (CVPR 2024)의 [KP-RPE](https://huggingface.co/minchul/cvlface_adaface_vit_base_kprpe_webface12m)와 [DFA](https://huggingface.co/minchul/cvlface_DFA_mobilenet)를 OpenKiwi가 결합한 ONNX를 사용합니다. 원 가중치 배포자는 학습 데이터의 이용 조건을 따르도록 요청합니다. DFA 학습 자료의 조건은 확인되지 않았습니다.

- [YuNet](https://huggingface.co/opencv/face_detection_yunet)과 [KP-RPE ViT-B + DFA](https://huggingface.co/openkiwi-ai/kprpe-vitb-dfa#licence-and-use)를 사용합니다. 후자의 배포자는 개인 비상업용으로 제한합니다. [해당 버전의 이용 조건](https://huggingface.co/openkiwi-ai/kprpe-vitb-dfa/raw/4ea529d988cb478973b11a7baa02193114b87065/LICENSE)에서 상금이 있는 팀 공모전의 공개 시연과 양자화 가중치 재배포 허락은 확인되지 않았습니다.
- 각도·조명·표정 50장과 크롭 2장은 [Contardo 외, FRMDB](https://doi.org/10.3390/s23041939)의 [연구·교육용 자료](https://github.com/airtlab/face-recognition-from-mugshots-database#dataset-release-agreement)입니다. 셀카 15장은 [Axon Labs 공개 샘플](https://huggingface.co/datasets/AxonData/Selfie_and_Official_ID_Photo_Dataset)입니다. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 조건에 따라 출처를 표시하며 원본 내용은 그대로 두고 파일명만 바꿉니다.
- 사용 동의를 받은 사진으로만 확인하세요. 모델과 위키 사진은 각각 `.local/models/`, `samples/`에 보관합니다. 개인 사진·특징값·판정 결과는 업로드하지 않습니다.
- 사본 검색에는 [pdq-wasm 고지](notices/pdq-wasm.txt)와 [OpenCV.js 고지](notices/opencv-js.txt)가 적용됩니다. [로컬 빌드](scripts/feature-runtime.mjs)에서 OpenCV.js의 동적 함수 생성 부분을 정적 호출로 교체합니다. 의존성과 빌드 결과는 ZIP에 포함하지 않습니다.
