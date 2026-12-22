# P01 · Weave와 Frame

Node.js 24에서 저장소 루트의 `node scripts/p01.ts`를 실행한다. 두 가상 사이트는 로컬 메모리에서만 동작한다. 종료는 Ctrl+C, 초기화는 재시작이다. 포트를 바꾸려면 `node scripts/p01.ts 4511`처럼 연속된 두 포트의 첫 번호를 준다.

Weave는 우측 상단 프로필에서 계정을 선택한다. Frame은 모바일에서 우측 하단 Account, 넓은 화면에서는 우측 상단 프로필을 누른다. Viewer는 @visitor와 @guest, Creator는 @demo와 @orbit, Moderator는 @mod다.

1. [Weave](http://127.0.0.1:4311)에서 [@demo의 열기구](http://127.0.0.1:4311/#post/PROFILE/17)와 [@tide의 등대](http://127.0.0.1:4311/#post/PHOTO/17)를 연다. 게시물 번호 17이 같아도 서비스와 작성자가 다르다.
2. [Frame의 Gaon Studio](http://127.0.0.1:4312/#channel/demo)에서 51, 52를 확인한다. Creator @demo → Upload → Post to @demo로 53을 추가한다. Viewer로 돌아와 같은 채널에서 오로라 영상을 열고 00:12로 이동한다.
3. 다른 탭에서 같은 사이트를 연다. Moderator로 바꾸면 같은 브라우저의 두 탭에서 역할이 바뀐다. 설명을 수정하면 매체는 유지되고 버전이 바뀐다.
4. Moderator @mod에서 Make private을 누른다. 게시물이 피드·채널·검색에서 빠지고 기존 공유 링크에는 비공개 안내만 표시된다. 계정 메뉴의 Private posts에서 게시물 번호를 선택한 뒤 Make public으로 다시 공개할 수 있다. 이전 사진·영상 주소는 계속 차단된다.
5. 공개 또는 비공개 게시물에서 Delete post를 선택하고 확인한다. 기존 공유 링크에는 삭제 안내만 남고, 다시 공개하거나 같은 번호로 게시할 수 없다.

서버는 실행 중에 공개 상태와 버전을 관리한다. 비공개 글은 다시 공개할 수 있도록 보관한다. 삭제하면 해당 게시물의 식별자와 마지막 버전으로 삭제 상태만 기록한다. 공용 시연 파일은 그대로 둔다. 재시작하면 전체 시연이 초기화된다.

계정과 게시물은 시연용이다. 풍경 일러스트와 무음 애니메이션은 프로젝트에서 직접 제작한 합성 자료다. 실제 업로드, 신고, 외부 조회 도구는 이 실행기에 포함되지 않는다. 두 사이트의 계정 상태는 서로 독립적이다.

저장소 루트에서 `npm ci`, `npm run typecheck`, `npm run build`, `npm test`로 검증한다. P01 시험만 실행하려면 `node --test "src/platform/**/*.test.ts"`를 쓴다.

Chrome이 설치된 환경에서 추가 탭 시험은 `npm install --no-save --package-lock=false playwright-core@1.66.1` 후 `node scripts/p01-browser.mjs`로 실행한다. 로컬 포트 4521·4522를 사용한다.
