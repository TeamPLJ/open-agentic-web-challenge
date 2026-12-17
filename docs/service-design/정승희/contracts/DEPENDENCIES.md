# 티켓 의존성 읽기

1. contracts/dependencies.json의 nodes에서 대상 번호를 찾습니다. inputs는 받는 연결, outputs는 전달하거나 영향을 주는 연결입니다. edges의 source에서 target 방향으로 읽습니다.
2. input은 기본 시험값이 어디서 왔는지 나타냅니다. sourcePointer와 targetPointer는 contracts 폴더 기준 파일과 JSON Pointer입니다. 둘의 값이 같아야 합니다. extra는 사용자 답과 시험 설정입니다.
3. intake는 C4, match는 서비스별 과거 대조, route는 조건부 실행, check는 코어 검증입니다. reference는 티켓의 관련 문서 연결이며 입력 의무가 없습니다. retry는 조건을 다시 확인하는 경로이며 stop에서는 해당 경로를 중단합니다. 한 번 방문한 번호는 참조로 남깁니다. 여러 연결을 모두 필수 작업으로 해석하지 않습니다.
4. PLJ-24를 변경할 때 PLJ-04·21·22·23·45의 입력을 확인합니다. 승인한 요청은 PLJ-26과 PLJ-13의 본문이 같아야 합니다. 시간대가 빠진 Y1은 PLJ-31의 대기 목록만 바뀝니다. 보완 후 별도 승인해야 PLJ-27 접수증이 생깁니다.
5. nodes[id].routes에서 사례 이름을 찾습니다. routes[이름].outputs를 순서대로 읽습니다. 같은 티켓이 반복될 수 있습니다. 각 pointer는 그 시점의 출력입니다. 사례의 순서는 필수 입력 관계와 구분합니다.
6. examples.json은 공통 티켓의 기본값·대안·검사 조건, intake.json은 C4의 순서와 잔여 한도, core.json은 대조 조건과 결과, extra.json은 추가 작업, plans.json은 분업 예시입니다. 개별 이슈 본문은 issues 폴더에 있습니다. 실제 구현과 담당자는 미정입니다.
