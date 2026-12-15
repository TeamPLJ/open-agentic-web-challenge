# 모든 계산을 방문자의 브라우저에서 한다

심사위원이 제출 URL에서 자기 사진으로 직접 써 볼 수 있어야 하는데 팀은 서버를 운영할 수 없다. 그래서 Python 구현을 배포하지 않고, 정적 페이지가 ONNX Runtime Web(WASM)으로 방문자 기기에서 검출, 식별값, 지문을 모두 계산한다. 모델도 비상업 연구용(SCRFD, ArcFace, AdaFace, LVFace)을 버리고 상업 이용 조건이 적힌 것(YuNet, AuraFace, SSCD, PDQ)만 쓴다.

## Consequences

- 첫 접속 때 약 342MB를 내려받고, 데스크톱 브라우저가 필요할 수 있다.
- 사진과 식별값이 기기를 떠나지 않는다.
- 식별값 모델이 하나라서 "두 모델이 모두 동의" 규칙은 없다.
- 이전 Python 구현은 태그 `archive/02-python-attempt`에 남아 있다.
