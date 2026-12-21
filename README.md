# 얼굴 임베딩 교차 검증 시연

피해자 본인 사진으로 얼굴 임베딩·이미지 지문을 만들고, 원본 없이 암호화된 식별 레코드로 남긴 뒤 다른 이미지와 대조하는 시연입니다.
위키 5단계 중 **01 이미지 접수 ~ 03 식별 레코드**를 구현했고, 04 대조는 일괄 대조·실험 분석으로 확인합니다.

## 쓰는 기술 (프로젝트 조건)

| 조건 | 이 시연에서 |
|---|---|
| HTTPS 호스팅 | `index.html`, `js/`, `schemas/` 정적 파일만 올림 (GitHub Pages 등) |
| 브라우저 보안 경계 | 사진·임베딩·키가 탭 밖으로 나가지 않음. 키는 꺼낼 수 없는(non-extractable) WebCrypto 키 |
| CORS | 일괄 대조는 CORS 를 허용하는 허용 주소(GitHub 위키 raw, raw.githubusercontent.com, huggingface.co)만 |
| JavaScript 모듈 | `js/*.js` (아래 구성) · 모델은 onnxruntime-web(WASM)으로 워커에서 실행 |
| JSON Schema | `schemas/tools.json` — 도구마다 입력·출력 고정 |
| MCP | WebMCP `document.modelContext.registerTool()` 로 도구 10개 공개 |

새 전송 방식, 중앙 등록소, 서버 쪽 에이전트 런타임은 쓰지 않습니다.

## 구성

```
index.html            시연 화면 (01 → 02 → 03 → 04, 실험 분석)
js/
  models.js           모델 불러오기 (저장한 사본 → 사이트 models/ → 내가 고른 파일)
  infer-worker.js     onnxruntime-web 실행 워커
  face.js             YuNet 얼굴 찾기 · 5점 정렬 · AuraFace(512차원) / SFace(128차원) 임베딩
  imgops.js           이미지 연산 (OpenCV 와 같은 크기 변환·정렬)
  pdq.js              PDQ 방식 256비트 지문, 8방향 비교
  sscd.js             SSCD 사본 지문 512차원 (잘라 내거나 화질을 바꾼 사본, Pillow 와 같은 320×320 축소)
  quality.js          품질 확인 (해상도·선명도·얼굴 수·크기·탐지 신뢰도)
  metadata.js         메타데이터 항목 이름 읽기 (값은 읽지 않음)
  vault.js            사건별 AES-256-GCM 보관소 + SHA-256 해시 체인·서명 기록
  fetcher.js          허용 주소 일괄 대조 (CORS)
  experiment.js       등록 방식 비교 · 점수 분포 실험 · 사본 찾기 실험
  service.js          위 기능을 묶은 시연 기능 (화면과 도구가 함께 씀)
  webmcp.js           WebMCP 도구 등록 + JSON Schema 입력 검사
schemas/tools.json    에이전트 도구 정의 (이름·설명·입력·출력)
licenses/MODELS.md    쓰는 모델의 출처·라이선스·받는 주소
tools/                개발용 (사이트 실행에는 필요 없음)
  prepare.bat         [1] 모델 받기(download_models.py) → [2] OpenCV 기준값 만들기(make_reference.py)
  serve.bat           내 컴퓨터에서 시험할 때 쓰는 정적 호스팅
  check.html          브라우저 결과가 OpenCV(얼굴)·Pillow+onnxruntime(SSCD) 결과와 같은지 확인
```

## 모델 파일 (저장소에 올리지 않음)

네 모델 모두 상업적으로도 쓸 수 있는 라이선스(MIT · Apache-2.0)입니다. SSCD 는 선택이라, 없으면 PDQ 지문과 얼굴 대조만으로 판정합니다. 파일이 커서 저장소에는 넣지 않습니다. 출처와 라이선스는 [licenses/MODELS.md](licenses/MODELS.md) 에 있습니다.
사이트는 모델을 다음 순서로 찾습니다.

1. 이 브라우저에 저장해 둔 사본 (처음 한 번 고르면 다음부터 자동)
2. 사이트와 같은 곳의 `models/` 폴더
3. 화면의 **모델 파일 고르기**로 고른 내 컴퓨터의 파일

| 역할 | 파일 | 라이선스 |
|---|---|---|
| 얼굴 찾기 + 5점 | `face_detection_yunet_2023mar.onnx` (YuNet) | MIT |
| 주 임베딩 | `auraface_glintr100.onnx` (AuraFace v1, 원래 이름 `glintr100.onnx`) | Apache-2.0 |
| 교차 확인 | `face_recognition_sface_2021dec.onnx` (SFace) | Apache-2.0 |
| 사본 지문 (선택) | `sscd_disc_mixup_fp32.onnx` (Meta SSCD 를 ONNX 로 바꾼 것, 약 94MB) | MIT |

## 에이전트 도구 (WebMCP)

`face_models_status` · `face_case_create` · `face_intake_image` · `face_build_template` · `face_compare_image` ·
`face_batch_compare` · `face_case_status` · `face_audit_log` · `face_case_destroy` · `face_run_experiment`

- 사건 시작(민감정보 동의)은 에이전트가 대신할 수 없고, 화면에서 사람이 동의해야 진행됩니다.
- 어떤 도구도 사진·임베딩·키를 돌려주지 않습니다. 점수와 판정만 돌려줍니다.
- WebMCP 를 지원하지 않는 브라우저에서는 같은 도구를 `faceTools.call(이름, 입력)` 으로 부를 수 있습니다.

## 내 컴퓨터에서 시험하기

1. `tools/prepare.bat` (처음 한 번) — 네 모델을 `models/` 로 받고 OpenCV 기준값(`tools/reference.json`)을 만듦. `models/` 는 `.gitignore` 로 막혀 있어 저장소에 올라가지 않음
   - 파이썬 3.11 + numpy<2 · opencv-python 4.11 · onnxruntime · Pillow 필요 (이 폴더나 한 단계 위의 `.venv` 를 자동으로 씀)
   - 기준값용 테스트 사진은 `face/` 폴더(이 폴더나 한 단계 위)에서 읽음
2. `tools/serve.bat` — 사이트가 브라우저로 열림 (`http://localhost:8080/`)
3. 확인용: `tools/check.html` — OpenCV 와 결과 비교

## 판정 기준

판정은 두 단계입니다.

1. **사본 지문** — 접수한 사진의 사본이면 얼굴과 상관없이 **후보**입니다.
   - PDQ 거리 30 이하: 그대로 복사하거나 회전·반전·크기·화질만 바꾼 사본
   - 아니면 SSCD 유사도 0.75 이상: 일부를 잘라 내거나 여백을 붙인 사본 (SSCD 모델이 있을 때)
2. **얼굴 대조** — 두 모델이 모두 임계값을 넘으면 **후보**, 하나만 넘으면 **사람 확인**, 둘 다 못 넘으면 **불일치**입니다.

얼굴 임계값은 **AuraFace 0.31 / SFace 0.40** 입니다. 테스트 데이터셋 67장 실험에서 타인 사진이 후보로 올라가지 않으면서(오탐 0) 놓침이 가장 적은 값으로 정했습니다.
SSCD 임계값 **0.75** 는 공식 저장소가 밝힌 값(DISC2021 에서 정밀도 90%)이고, 아래 실험 4에서 다른 사람 사진을 사본으로 잘못 본 경우가 없었습니다.

## 검증 결과

### 브라우저 결과 vs OpenCV 공식 구현 (`tools/check.html`, 사진 6장)

| 항목 | 결과 |
|---|---|
| 얼굴 수 | 6장 모두 같음 |
| 5점 위치 차이 | 0.06px 이하 |
| 얼굴 상자 차이 | 1px 미만 (브라우저는 정수로 자름) |
| 탐지 점수 | 소수 셋째 자리까지 같음 |
| 임베딩 일치도 (코사인) | AuraFace 0.9994 이상 · SFace 0.9998 이상 |
| SSCD 사본 지문 일치도 (코사인) | 0.99999 이상 (Pillow 의 정수 계산을 그대로 옮겨 사실상 같음) |

기준: OpenCV 4.11 `cv2.FaceDetectorYN` · `cv2.FaceRecognizerSF`, AuraFace 는 onnxruntime + insightface ArcFace 와 같은 전처리, SSCD 는 Pillow `resize((320, 320), BILINEAR)` + onnxruntime.
같은 SSCD ONNX 파일이 Meta 공식 TorchScript 모델과 코사인 0.9998 이상으로 같다는 것은 박준 님 시연(`02-browser-face-search`)에서 확인했습니다.

### 테스트 데이터셋 67장 실험 (8명, 화면의 실험 분석)

| 항목 | AuraFace | SFace |
|---|---|---|
| 본인 점수 최저 / 중앙값 | 0.069 / 0.608 | 0.246 / 0.701 |
| 타인 점수 최고 | 0.306 | 0.457 |
| EER (같은 오류율) | 7.2% (임계값 0.184) | 3.5% (임계값 0.361) |
| 오탐 0일 때 본인을 찾는 비율 | 85.7% | 89.3% |
| 추천 3장 안 옆얼굴 (정면 한 장 / 세 장 평균 / 세 장 각각) | 10 / 11 / 11 (16장 중) | 11 / 12 / 11 (16장 중) |

교차 판정 (세 장 평균 등록, 임계값 0.31 / 0.40):

| | 후보 | 사람 확인 | 불일치 |
|---|---|---|---|
| 본인 사진 28건 | 24 | 2 | 2 (놓침) |
| 타인 사진 484건 | 0 (오탐 없음) | 4 | 480 |

놓친 2건은 모두 옆얼굴(−90°)입니다. 두 모델 모두 정면에 가까운 사진은 잘 구별하지만, 옆얼굴에서는 본인 점수가 크게 떨어집니다.
예전 모델(LVFace · AdaFace, 비상업용)보다 성능은 낮습니다. 예전에는 같은 실험에서 추천 3장 안 옆얼굴 13/16, 본인 놓침 0, 오탐 0이었습니다.
SFace 는 압축이 심한 이미지에서 약하다는 보고가 있습니다. 판정 규칙상 SFace 만 떨어지면 "사람 확인"이 되어 바로 놓치지는 않습니다.

### 사본 찾기 실험 (실험 4, 67장마다 사본 5가지 = 335장)

| 사본 종류 | PDQ 가 찾음 | SSCD 가 찾음 (0.75) | SSCD 최저 / 중앙값 |
|---|---|---|---|
| 가운데 70% 자르기 | 0 / 67 | 51 / 67 | 0.627 / 0.780 |
| 가운데 50% 자르기 | 0 / 67 | 0 / 67 | 0.359 / 0.586 |
| 왼쪽 위 60% 자르기 | 0 / 67 | 0 / 67 | 0.476 / 0.577 |
| 절반 크기 + JPEG 품질 50 | 67 / 67 | 67 / 67 | 0.848 / 0.908 |
| 둘레에 흰 여백 15% | 0 / 67 | 13 / 67 | 0.662 / 0.724 |

사본이 아닌 쌍: 다른 사람 22,572쌍 중 0.75 이상 **0쌍** (최고 0.733), 같은 사람의 다른 사진 1,617쌍 중 1쌍(정면과 웃는 정면, 0.800 — 얼굴 대조로도 후보라 판정은 같음).

- PDQ 는 잘라 낸 사본을 하나도 못 찾았고, SSCD 를 더하자 70% 자르기 51장 · 여백 13장을 더 찾았습니다.
- 절반 이하로 잘라 낸 사본은 SSCD 도 못 찾습니다. 이때는 얼굴이 남아 있으면 2단계 얼굴 대조가 찾습니다.
- 이 데이터셋은 같은 촬영장 배경이라 다른 사람 사진끼리도 SSCD 점수가 높게 나옵니다(최고 0.733). 임계값과의 차이가 작아서, 배경이 다양한 실제 게시물로 다시 확인해야 합니다.

속도: 노트북 CPU · WASM 단일 스레드에서 사진 1장(얼굴 찾기 + 임베딩 2종) 약 1.8초, SSCD 지문 약 1.2초, 모델 불러오기 약 5초(SSCD 는 그 뒤로 몇 초 더).
더 빠르게 하려면 WebGPU 실행이나 멀티스레드(COOP/COEP 헤더 필요)를 붙일 수 있습니다.
