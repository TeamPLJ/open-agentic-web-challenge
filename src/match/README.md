# 사진 대조 (K00 · K02 · K04-2)

본인 사진 두 장 이상으로 얼굴 기준을 만들고, 피해자 데스크가 받아 온 게시물 사진과 비교합니다. 사진, 얼굴 특징값, 점수는 이 탭 밖으로 나가지 않습니다. 데스크에는 `MATCH` 같은 답만 넘깁니다.

얼굴 대조만 있습니다. 퍼 간 사진 찾기(K01 사본 대조)는 아직 없어 화면에 `module unavailable`로 나옵니다.

| 폴더 | 하는 일 |
|---|---|
| `engine` | 이미지 계산과 모델 실행. [시연 `dc87865`](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/dc87865/js)의 계산을 그대로 옮김 |
| `face` | 판정 규칙, 암호화 보관소, 데스크의 `FaceCore`에 맞춘 함수 |
| `cores.ts` | 승인한 판본만 데스크에 연결 |

## 판정

| 시연 | 데스크 | 조건 |
|---|---|---|
| 후보 | `MATCH` | AuraFace 0.31 이상이고 SFace 0.40 이상 |
| 사람 확인 | `HOLD` | 옆얼굴이 SFace만 넘거나, 옆얼굴을 여러 번 다시 재서 SFace가 넘음 |
| 불일치 | `NO_MATCH` | 나머지. 다시 재도 못 넘은 옆얼굴에는 `recheck: true` |
| 얼굴 없음 | `NO_FACE` | 얼굴을 찾지 못함 |

`MATCH`는 "닮은 얼굴을 찾았다"는 뜻이고 본인이라는 증명이 아닙니다. 처음 보는 31명으로 시험했을 때 다른 사람 5,610건 가운데 47건이 후보로 잘못 나왔고, 본인 94건 가운데 6건을 놓쳤습니다([시험 결과](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/얼굴-임베딩-교차검증-재확인-및-SSCD-PDQ-기반-분석·지문-처리-결과-시연#처음-보는-31명으로-다시-시험-187장)). 결과는 사람이 확인해야 합니다.

## 켜는 방법

`face/release.ts`의 `validated`가 `true`이고 모델과 임계값이 `modelVersion`과 같을 때만 연결됩니다. K05-3 최종 시험이 남아 있어 지금은 `false`입니다.

모델 파일은 저장소에 없습니다. 네 파일을 준비해 `npm run build` 뒤에 `npm run build:models -- <YuNet> <AuraFace> <SFace> <SSCD>`를 실행합니다. 계산 엔진 `onnxruntime-web` 1.22.0(MIT)은 빌드할 때 `ort` 폴더로 복사되고, 데스크와 같은 주소에서만 불러옵니다.

## 시험

```
node --test src/match/face/face-core.test.ts
```
