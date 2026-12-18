# 쓰는 모델과 라이선스

이 시연이 쓰는 모델은 모두 **상업적으로도 쓸 수 있는 라이선스**입니다.
파일이 커서 저장소에는 넣지 않습니다(`.gitignore`: `models/`, `*.onnx`). `tools/download_models.py`(또는 `tools/prepare.bat`)가 아래 공식 주소에서 `models/` 로 받고, 라이선스 원문은 `models/licenses/` 에 함께 저장합니다.

| 역할 | 모델 | 파일 (`models/`) | 라이선스 | 받는 곳 |
|---|---|---|---|---|
| 얼굴 찾기 + 5점 | YuNet 2023mar (OpenCV Zoo) | `face_detection_yunet_2023mar.onnx` (약 0.2MB) | MIT | https://huggingface.co/opencv/face_detection_yunet |
| 주 임베딩 (512차원) | AuraFace v1 (ResNet100, ArcFace 계열) | `auraface_glintr100.onnx` (약 249MB, 원래 이름 `glintr100.onnx`) | Apache-2.0 | https://huggingface.co/fal/AuraFace-v1 |
| 교차 확인 (128차원) | SFace (MobileFaceNet 계열, OpenCV Zoo) | `face_recognition_sface_2021dec.onnx` (약 37MB) | Apache-2.0 | https://huggingface.co/opencv/face_recognition_sface |
| 이미지 지문 | PDQ (Meta 공개 알고리즘을 옮긴 참고 구현) | `js/pdq.js` (코드) | — | https://github.com/facebook/ThreatExchange/tree/main/pdq |

## 주의

- **AuraFace 저장소에는 다른 파일도 들어 있습니다** (`scrfd_10g_bnkps.onnx` 같은 얼굴 찾기 모델). 이것들은 InsightFace 의 비상업 모델이라 받지 않습니다. 이 시연은 인식 모델 `glintr100.onnx` 만 받습니다.
- 예전에 쓰던 SCRFD(InsightFace), LVFace, AdaFace 는 가중치가 비상업용이라 더 이상 쓰지 않습니다.
- 이런 모델도 쓰지 않습니다: EdgeFace(출처마다 라이선스 표기가 다름), GhostFaceNet(연구용 데이터로 학습), dlib(ONNX 가 아님).
- 라이선스 원문: AuraFace는 `models/licenses/AuraFace-LICENSE.md`, SFace는 `models/licenses/SFace-LICENSE` 에 있습니다. YuNet 은 위 받는 곳의 MIT 표기를 따릅니다.
