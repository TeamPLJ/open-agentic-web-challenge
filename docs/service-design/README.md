# 피해 유형별 통합 접수 서비스 설계

같은 피해에 대한 설명은 한 번 받고, 각 글과 영상은 따로 승인합니다. 에이전트는 두 가상 플랫폼의 모의 접수증과 신고하지 못한 이유를 한 장으로 보고합니다.

**명세 작성 기준**　이 명세는 AI가 팀 회의록을 바탕으로 작성했습니다.

- **고정 사항**　명세에 정한 입력과 출력의 형식과 의미, 변수명과 함수명은 그대로 유지합니다.
- **담당자 재량**　세부 구현 방식은 각 담당자가 필요에 따라 바꿀 수 있습니다.

사진 대조는 정승희 님이 구현한 [`61fa171` 버전](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/61fa171d2219cae60ccf8193f7e77b53a2904716)을 기준으로 설계했습니다. [K04](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80-%EB%9F%B0%ED%83%80%EC%9E%84%EA%B3%BC-%ED%86%B5%ED%95%A9-%EC%BD%94%EC%96%B4-%EC%9E%91%EC%97%85#k04)에서 찾은 사진은 조사 후보입니다. [D09](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%94%BC%ED%95%B4%EC%9E%90-%EB%8D%B0%EC%8A%A4%ED%81%AC-%EC%9E%91%EC%97%85#d09)에서 피해자의 진술과 게시물 정보를 대조해 신고 근거를 확인합니다.

## 브라우저에서 HTML 열기

1. **[브랜치 ZIP 다운로드](https://github.com/TeamPLJ/open-agentic-web-challenge/archive/refs/heads/sbleeedu1-ai/service-design.zip)** 후 압축을 풉니다.
2. `docs → service-design → index.html`을 엽니다. 설치나 서버 없이 이용할 수 있습니다.
3. 전체 구조도에서 번호를 누르면 구현 범위, 전달 필드, 독립 시험과 이슈용 MD·AI용 JSON이 열립니다. 의존성 화면에서는 변경한 작업의 앞뒤를 확인할 수 있습니다.

## GitHub에서 읽기

[위키 구조도와 서비스 흐름](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/피해-유형별-통합-접수와-에이전트-실행-설계) · [위키 담당별 명세](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/통합-접수-세부-명세) · [작업별 파일](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/sbleeedu1-ai/service-design/docs/service-design/current/작업별) · [예시 실행 방법](https://github.com/TeamPLJ/open-agentic-web-challenge/tree/sbleeedu1-ai/service-design/docs/service-design/current)

| 담당 | 영역 | 작업 |
|---|---|---|
| 박준 | 피해자 데스크 · 접수, 조사와 근거 판정, 질문, 승인, 결과 보고 | [D01–D17](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%94%BC%ED%95%B4%EC%9E%90-%EB%8D%B0%EC%8A%A4%ED%81%AC-%EC%9E%91%EC%97%85) |
| 이성빈 | 소셜미디어·동영상 에이전트와 MCP, 가상 사이트와 신고 양식 | [P01–P15](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EA%B0%80%EC%83%81-%ED%94%8C%EB%9E%AB%ED%8F%BC%EA%B3%BC-MCP-%EC%9E%91%EC%97%85) |
| 정승희 | 브라우저 런타임과 공통 모델 연결, 통합 검색 코어 | [R01–R11, K01–K05](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%EB%B8%8C%EB%9D%BC%EC%9A%B0%EC%A0%80-%EB%9F%B0%ED%83%80%EC%9E%84%EA%B3%BC-%ED%86%B5%ED%95%A9-%EC%BD%94%EC%96%B4-%EC%9E%91%EC%97%85) |
| 팀 | 통합 시험, 공모전 규격 확인, 제출과 시연 | [F01–F03](https://github.com/TeamPLJ/open-agentic-web-challenge/wiki/%ED%86%B5%ED%95%A9-%EC%8B%9C%ED%97%98%EA%B3%BC-%EA%B3%B5%EB%AA%A8%EC%A0%84-%EC%A0%9C%EC%B6%9C) |

작업 번호와 브랜치명은 설계에 쓰는 제안입니다. 실제 이슈와 검토자, 기한은 별도로 정합니다. 예시 시험은 가상 입력을 사용합니다.
