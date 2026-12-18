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
  face.js             SCRFD-10GF 얼굴 찾기 · 5점 정렬 · LVFace-B / AdaFace R100 임베딩
  imgops.js           이미지 연산 (OpenCV 와 같은 크기 변환·정렬)
  pdq.js              PDQ 방식 256비트 지문, 8방향 비교
  quality.js          품질 확인 (해상도·선명도·얼굴 수·크기·탐지 신뢰도)
  metadata.js         메타데이터 항목 이름 읽기 (값은 읽지 않음)
  vault.js            사건별 AES-256-GCM 보관소 + SHA-256 해시 체인·서명 기록
  fetcher.js          허용 주소 일괄 대조 (CORS)
  experiment.js       등록 방식 비교 · 점수 분포 실험
  service.js          위 기능을 묶은 시연 기능 (화면과 도구가 함께 씀)
  webmcp.js           WebMCP 도구 등록 + JSON Schema 입력 검사
schemas/tools.json    에이전트 도구 정의 (이름·설명·입력·출력)
tools/                개발용 (사이트 실행에는 필요 없음)
  prepare.bat         AdaFace .ckpt → ONNX 변환 + 파이썬 기준값 만들기
  serve.bat           내 컴퓨터에서 시험할 때 쓰는 정적 호스팅
  check.html          브라우저 결과가 파이썬 결과와 같은지 확인
```

## 모델 파일 (저장소에 올리지 않음)

가중치는 모두 **비상업 연구용**이라 저장소·공개 사이트에 넣지 않습니다. 사이트는 모델을 다음 순서로 찾습니다.

1. 이 브라우저에 저장해 둔 사본 (처음 한 번 고르면 다음부터 자동)
2. 사이트와 같은 곳의 `models/` 폴더
3. 화면의 **모델 파일 고르기**로 고른 내 컴퓨터의 파일

| 파일 | 받는 곳 |
|---|---|
| `det_10g.onnx` | InsightFace buffalo_l (SCRFD-10GF) |
| `LVFace-B_Glint360K.onnx` | huggingface.co/bytedance-research/LVFace |
| `adaface_ir101_webface12m.onnx` | AdaFace R100 `.ckpt` 를 `tools/prepare.bat` 으로 변환 |

## 에이전트 도구 (WebMCP)

`face_models_status` · `face_case_create` · `face_intake_image` · `face_build_template` · `face_compare_image` ·
`face_batch_compare` · `face_case_status` · `face_audit_log` · `face_case_destroy` · `face_run_experiment`

- 사건 시작(민감정보 동의)은 에이전트가 대신할 수 없고, 화면에서 사람이 동의해야 진행됩니다.
- 어떤 도구도 사진·임베딩·키를 돌려주지 않습니다. 점수와 판정만 돌려줍니다.
- WebMCP 를 지원하지 않는 브라우저에서는 같은 도구를 `faceTools.call(이름, 입력)` 으로 부를 수 있습니다.

## 내 컴퓨터에서 시험하기

1. 이 폴더(또는 한 단계 위)에 `models/` 를 두고 모델 파일을 넣음 — `.gitignore` 로 막혀 있어 저장소에는 올라가지 않음
2. `tools/prepare.bat` (처음 한 번) — AdaFace `.ckpt` 를 ONNX 로 변환 (PyTorch 가 있는 파이썬 필요)
3. `tools/serve.bat` — 사이트가 브라우저로 열림 (`http://localhost:8080/`)
4. 확인용: `tools/check.html` — 파이썬 시연 코드와 결과 비교 (`prepare.bat` 이 만든 기준값 필요)

판정 임계값은 LVFace 0.3 / AdaFace 0.3 (임시값)입니다.

## 검증 결과 (파이썬 시연 코드와 비교)

| 항목 | 결과 |
|---|---|
| 사진 6장: 얼굴 상자 · PDQ 지문 | 같음 (상자 차이 0px, 지문 거리 0) |
| 사진 6장: 임베딩 일치도 (코사인) | LVFace-B 0.9992 이상 · AdaFace R100 0.9999 이상 |
| AdaFace ONNX 변환 (PyTorch 대비) | 1.000000 |
| 데이터셋 67장 실험 · 추천 3장 안 옆얼굴 | 모든 방식·모델 13/16 (파이썬과 같음) |
| 데이터셋 67장 실험 · 교차 판정 | 본인 27건: 후보 26 · 사람 확인 1 · 놓침 0 / 타인 477건: 오탐 0 (파이썬과 같음) |

LVFace 는 정렬이 0.5픽셀만 어긋나도 유사도가 0.955 까지 떨어질 만큼 정렬에 민감합니다. 그래서 크기 변환을 OpenCV 와 같은 정수 계산으로 맞췄습니다.

속도: 노트북 CPU · WASM 단일 스레드에서 사진 1장(얼굴 찾기 + 임베딩 2종) 약 7초, 모델 불러오기 약 8초.
더 빠르게 하려면 WebGPU 실행이나 멀티스레드(COOP/COEP 헤더 필요)를 붙일 수 있습니다.
