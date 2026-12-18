# 통합 접수 설계

[위키에서 담당별 작업 보기](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/통합-접수-세부-명세) · [작업별 MD와 JSON](작업별) · [HTML ZIP 받기](https://github.com/TeamPLJ/open-agentic-web-challenge/archive/refs/heads/sbleeedu1-ai/service-design.zip)

ZIP을 푼 뒤 `docs/service-design/index.html`을 열면 전체 구조도와 작업 의존성을 볼 수 있습니다.

## 혼자 시작하기

1. 작업별/P07.md에서 설명을 읽습니다. 작업별/P07.json 한 장에는 앞뒤 조건과 시험이 들어 있습니다. 구현을 맡길 AI에는 필요한 작업 JSON만 줍니다. 연결을 맡길 때는 연결.json과 상대 작업 JSON도 줍니다.
2. Python 3.9 이상에서 `python3 check.py P07`로 해당 작업의 예시를 재현합니다. `python3 check.py`로 모든 예시를 확인할 수 있습니다. 외부 패키지가 필요 없습니다.
3. 새 파일에서 사전 하나를 받아 결과 사전을 돌려주는 `solve(x)`를 작성하면 `python3 check.py P07 solution.py`로 바꿔 시험할 수 있습니다. 신뢰하는 로컬 코드만 실행하세요.
4. 한 작업만 가져갈 때는 check.py와 작업별/P07.json, 예시/example_P07.py를 같은 폴더 구조로 복사합니다. 작업별/P07.md도 함께 읽을 수 있습니다.
5. 누락·철회·변경·중복처럼 해당 작업에 맞는 추가 시험을 만듭니다. 실제 연결 전에는 양쪽의 필드명·자료형·허용 범위를 비교하고 도구 호출·저장 여부를 확인합니다.

예시 함수는 설명한 일부 분기와 입출력을 확인하는 가상 코드입니다. 로그인·권한·모델·네트워크·데이터베이스·동시성·배포 검증을 대신하지 않습니다. 가상 발급기와 미리 확인한 조건은 실제 구현에서 신뢰할 수 있는 상태로 대체합니다. 작업 번호와 경로는 제안입니다. 실제 이슈나 브랜치를 만들지 않습니다.



## 모의 연결 시험

전체 폴더에서 `python3 journey.py`로 실행합니다. 가상 입력으로 연결.json의 각 경로에서 허용한 값을 꺼내고 수신 작업의 처리 결과를 확인합니다. 경로 사용 수는 시험한 분기 수와 다릅니다. 거절·응답 유실·복원·보완·위임 철회·카드 갱신과 제출 보류도 확인합니다. dependencies.html에서 변경한 작업을 선택하면 재시험할 작업을 볼 수 있습니다.
