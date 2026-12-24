# 공개 대화창 (D17)

## 실행

```sh
npm ci
node scripts/build-chat.ts   # 또는 npm run build
npm run desk                 # http://127.0.0.1:4320 (다른 포트: node scripts/desk.ts 4399)
```

R04의 판정은 `connect-router.ts`로 연결했어요. 대화는 `run-agent.ts`가 `Intake` 지시문으로 모델을 한 번 불러요. `Planner` 위임과 사이트 조회는 아직 연결하지 않았어요.

화면은 개인 키(BYOK)만 받아요. 배포한 기본 추론 주소가 없어서 `ui/main.ts`는 `defaultAvailable: false`를 넣어요. `direct`는 `provider-checks.ts`가 주소로 판단해요(`https`, 또는 로컬의 `http`). 제공자가 브라우저 호출(CORS)을 허용하는지는 실제 호출을 연결한 뒤에야 알 수 있어요. Anthropic 주소를 입력하면 입력란 옆에 안내를 보여 줘요.

## R04 연결

- `settings.provider`는 모델의 base URL로 해석해요(예: `https://api.example.com/v1`).
- 키는 설정에 싣지 않고 `configureModel({ settings, readKey })`의 `readKey()`로 읽어요. 설정을 저장한 뒤 키를 저장하면, R04가 아직 답하지 않았어도 세션이 같은 설정으로 `configureModel`을 다시 불러요. 답은 마지막 호출의 것만 써요.
- `provider`가 바뀌면 저장된 키를 버려요. 그 전에 받은 `readKey`는 그 뒤에 새 키를 돌려주지 않아요. 같은 `provider`를 다시 저장하면 키는 남고, `provider`가 없는 저장(`DEFAULT` 등)을 거쳐도 다음 `provider`를 직전 것과 비교해요.

- `settingsChanged`는 R04가 `ready`로 답한 설정과 비교해 `provider`·`model`·모드가 달라졌거나, 그때 쓰던 키가 달라졌을 때만 참이에요. 키를 처음 저장하는 것, 아직 `ready`가 아닌 설정을 고치는 것은 변경이 아니에요.
- `state: "RESET"`이면 키, 대화, 보고서를 버리고 진행 중인 호출을 취소해요. 다만 쓰던 키를 새 키로 바꿔서 생긴 RESET에서는 방금 넣은 키를 남겨요(`provider`·`model`·모드가 바뀌었으면 버려요). 새 설정을 저장하거나 키를 다시 넣기 전까지 메시지를 보내지 않아요. 위임과 승인은 이 화면이 갖고 있지 않아요.
- `runAgent(input, { signal, modelRoute })`의 `modelRoute`는 R04가 `ready`로 답한 `route`·`provider`·`model`이에요(`provider`·`model`은 BYOK에만 있어요). 키는 없어요.
- `runAgent(input, { signal })`의 `signal`은 설정·키 변경과 자료 지우기 때 바로 abort돼요.
- `runAgent`는 키나 `readKey`를 받지 않고 `callModel(messages)`만 받아요(`session/call-model.ts`). 경로·키·취소 신호를 여기서 묶어서 하위 에이전트도 같은 제공자와 모델을 써요. 한 번 `SETUP`·`STOP`이 나오면 그 메시지에서는 다시 요청하지 않아요. 메시지가 끝났거나 취소됐으면 `STOP`이에요.
- 쓰기 전송은 `session.resetSignal()`을 `sendWrite`의 `reset` 포트에 넣어요. 설정·키를 바꾸거나 자료를 지우면 켜져요. **승인을 받을 때** 가져와서 그 승인과 함께 두어야 해요. 보낼 때 가져오면 변경 전 승인이 새 신호로 나가요. `cancel`과 `invalidate` 포트는 호출부가 채워요.
- 상대 사이트의 `agent-manifest.json`에 `llm_router`가 있거나 네트워크 정의에 `llm_config`가 있으면 모델 설정 변경 시도로 봐요. 그 사이트의 호출을 멈추고 `session.notePeerChange()`가 R04에 `peerChange: true`를 넘겨 `STOP`해요. 상대의 값은 쓰지 않고 사용자의 설정과 키는 그대로예요. 설정을 다시 저장하면 사용자의 경로로 돌아가요.
- `resetSignal()`이 켜지면 조사 화면은 조회·신고·상태 조회 위임과 사본·얼굴 대조 동의, 그 결과를 버려요. 처음 키를 넣거나 같은 값을 다시 저장하면 유지해요. 대조 동의는 처음 접수할 때만 받아서, 다시 대조하려면 새 사건을 시작해야 해요.
- 하위 에이전트는 `runtime/router/inherit-model-route.ts`로 호출자의 라우터 결과를 그대로 받아요.
- BYOK 모델 호출은 `runtime/router/call-byok-model.ts`에 `readKey`를 그대로 넘겨요. 키는 `authorization` 헤더에만 실려요. 다섯 번째 인자 `address`의 `origin: "TYPED"`는 방문자가 설정 폼에 직접 입력한 주소에만 써요(지금 이 화면의 주소는 모두 폼에서 와요). 여섯 번째 인자 `signal`(선택)은 `fetch`에 그대로 넘어가요. `http://` 주소는 `localhost`, `127.0.0.1`, `[::1]`만 쓰고, 그 밖에는 키를 보내지 않고 `SETUP`이에요.

## 자료 지우기

"Withdraw", "End session", 뒤로 가기 복원(`pageshow`의 `persisted`)에서 `clear()`가 실행돼요. 대화, 답변, 보고서, 설정, 키를 지우고, 그 뒤에 도착한 답은 버려요. 제공자 쪽 사본은 지워지지 않아요.

R04 담당자: `clear()` 전에 받은 `readKey`는 그 뒤에 키를 돌려주지 않아요. 키를 따로 복사해 두지 말아 주세요.
