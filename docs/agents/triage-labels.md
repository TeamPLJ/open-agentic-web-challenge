# Triage labels

스킬은 5개 역할로 말합니다. 이 repo에서는 역할 이름과 라벨 문자열을 같게 씁니다.

| 역할 | 라벨 문자열 | 뜻 |
| --- | --- | --- |
| `needs-triage` | `needs-triage` | 메인테이너가 검토해야 함 |
| `needs-info` | `needs-info` | 제보자의 추가 정보를 기다림 |
| `ready-for-agent` | `ready-for-agent` | 명세가 충분해 에이전트가 바로 작업할 수 있음 |
| `ready-for-human` | `ready-for-human` | 사람이 구현해야 함 |
| `wontfix` | `wontfix` | 처리하지 않음 |

## 로컬 이슈에서 적용하는 방법

로컬 티켓은 파일 상단의 `Status:` 줄에 라벨 문자열을 씁니다. 예: `Status: ready-for-agent`.

## GitHub에서 적용하는 방법

사람이 GitHub 등록을 고른 경우에만 같은 이름의 라벨을 `gh label create`로 만듭니다.
