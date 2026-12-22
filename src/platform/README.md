# P01 · Weave와 Frame

[P01 용어집](../../GLOSSARY.md#가상-플랫폼-게시물-p01) · [이슈 #23](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/23) · [공유 명세와 시험 10건](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/bc3298ab6552bd2d67c4aa9ea7112180ce40bb22/docs/service-design/current/작업별/P01.md)

가상 SNS Weave와 영상 사이트 Frame에서 게시물을 올린 계정과 게시 위치를 확인한다. `service`와 `postId`로 게시물을 구별하고, `version`으로 수정과 공개 상태 변경을 추적한다.

## 실행과 확인 순서

Node.js 24에서 저장소 루트의 `node scripts/p01.ts`를 실행한다. 두 가상 사이트는 로컬 메모리에서만 동작한다. 종료는 Ctrl+C, 초기화는 재시작이다. 포트를 바꾸려면 `node scripts/p01.ts 4511`처럼 연속된 두 포트의 첫 번호를 준다.

Weave는 우측 상단 프로필에서 계정을 선택한다. Frame은 모바일에서 우측 하단 Account, 넓은 화면에서는 우측 상단 프로필을 누른다. Viewer는 `@visitor`와 `@guest`, Creator는 `@demo`와 `@orbit`, Moderator는 `@mod`다.

1. [Weave](http://127.0.0.1:4311)에서 [`@demo`의 열기구](http://127.0.0.1:4311/#post/PROFILE/17)와 [`@tide`의 등대](http://127.0.0.1:4311/#post/PHOTO/17)를 연다. 게시물 번호 17이 같아도 서비스와 작성자가 다르다.
2. [Frame의 Gaon Studio](http://127.0.0.1:4312/#channel/demo)에서 51, 52를 확인한다. Creator `@demo` → Upload → Post to `@demo`로 53을 추가한다. Viewer로 돌아와 같은 채널에서 오로라 영상을 열고 00:12로 이동한다.
3. 다른 탭에서 같은 사이트를 연다. Moderator로 바꾸면 같은 브라우저의 두 탭에서 역할이 바뀐다. 설명을 수정하면 매체는 유지되고 버전이 바뀐다.
4. Moderator `@mod`에서 Make private을 누른다. 게시물이 피드·채널·검색에서 빠지고 기존 공유 링크에는 비공개 안내만 표시된다. 계정 메뉴의 Private posts에서 게시물 번호를 선택한 뒤 Make public으로 다시 공개할 수 있다. 이전 사진·영상 주소는 계속 차단된다.
5. 공개 또는 비공개 게시물에서 Delete post를 선택하고 확인한다. 기존 공유 링크에는 삭제 안내만 남고, 다시 공개하거나 같은 번호로 게시할 수 없다.

서버는 실행 중에 공개 상태와 버전을 관리한다. 비공개 글은 다시 공개할 수 있도록 보관한다. 삭제하면 해당 게시물의 식별자와 마지막 버전으로 삭제 상태만 기록한다. 공용 시연 파일은 그대로 둔다. 재시작하면 전체 시연이 초기화된다.

계정과 게시물은 시연용이다. 풍경 일러스트와 무음 애니메이션은 프로젝트에서 직접 제작한 합성 자료다. 두 사이트의 로컬 MCP로 공개 게시물과 계정을 조회할 수 있다. 실제 파일 업로드와 외부 사이트로의 신고 발송은 지원하지 않는다. 두 사이트의 계정 상태는 서로 독립적이다.

### 로컬 모의 신고 확인

1. 시청자 계정에서 [P08 로컬 HTTP](inbox/README.md)로 예시 신고를 접수하고 원래 요청 번호를 기록한다. 화면에 신고를 작성해 보내는 메뉴는 없다.
2. 운영자 계정으로 바꾸고 계정 메뉴의 [Review reports](moderation/README.md)에서 보완 요청 또는 처리 결과를 선택한다. 처리 완료만으로 게시물이 삭제되지는 않는다.
3. 처음 신고한 시청자 계정으로 돌아가 [Check report status](status/README.md)에 원래 요청 번호를 입력한다. 같은 서버를 다시 시작하면 모의 접수 기록도 초기화된다.

## 시연 화면

| Frame · 게시 전 | Frame · 게시 후 |
|---|---|
| <img src="screenshots/frame-before.png" width="240" alt="Gaon Studio 채널에 영상 2편이 있다."> | <img src="screenshots/frame-after.png" width="240" alt="36초 오로라 영상이 추가돼 영상 3편이 보인다."> |

| Weave · `PROFILE/17` | Weave · `PHOTO/17` |
|---|---|
| <img src="screenshots/weave-profile-17.png" width="240" alt="demo 계정의 열기구 그림"> | <img src="screenshots/weave-photo-17.png" width="240" alt="tide 계정의 등대 사진"> |

[P04의 Weave 공개 조회](social-mcp/README.md)와 [P05의 Frame 영상 조회](video-mcp/README.md)는 각 사이트 화면과 같은 서버에서 실행된다.

## 시험

저장소 루트에서 `npm ci`, `npm run typecheck`, `npm run build`, `npm test`로 검증한다. P01 단독 시험은 `node --test src/platform/fixtures/fixtures.test.ts src/platform/fixtures/catalog.test.ts`로 실행한다. D03·D04 연결 확인은 [별도 시험](fixtures/desk.test.ts)에 있다.

Chrome이 설치된 환경에서 추가 탭 시험은 `npm install --no-save --package-lock=false playwright-core@1.66.1` 후 `node scripts/p01-browser.mjs`로 실행한다. 로컬 포트 4521·4522를 사용한다. 같은 환경에서 `node scripts/report-browser.mjs`로 두 사이트의 조회·심사 안내를 검증한다. 로컬 포트 4531·4532에서 상태 변경과 통신 실패 응답을 모의한다.
