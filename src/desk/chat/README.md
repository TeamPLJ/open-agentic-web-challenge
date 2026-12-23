# 공개 대화창 (D17)

## 실행

```sh
npm ci
node scripts/build-chat.ts   # 또는 npm run build
npm run desk                 # http://127.0.0.1:4320 (다른 포트: node scripts/desk.ts 4399)
```

R04·R05는 아직 연결하지 않았어요. `ui/fake-router.ts`와 `ui/fake-agent.ts`가 대신하고, 모델은 부르지 않아요.

## R04 담당자와 확인할 것

- `settings.provider`는 모델의 base URL로 해석해요(예: `https://api.example.com/v1`).
- 키는 설정에 싣지 않고 `configureModel({ settings, readKey })`의 `readKey()`로 읽어요. 설정을 저장한 뒤 키를 저장하면, R04가 아직 답하지 않았어도 세션이 같은 설정으로 `configureModel`을 다시 불러요. 답은 마지막 호출의 것만 써요.
- `provider`가 바뀌면 저장된 키를 버려요. 그 전에 받은 `readKey`는 그 뒤에 새 키를 돌려주지 않아요. 같은 `provider`를 다시 저장하면 키는 남고, `provider`가 없는 저장(`DEFAULT` 등)을 거쳐도 다음 `provider`를 직전 것과 비교해요.

- `configureModel`이 `state: "RESET"`을 답하면 세션은 키를 버리고, 새 설정을 저장하기 전까지 메시지를 보내지 않아요.
- BYOK 모델 호출은 `runtime/router/call-byok-model.ts`에 `readKey`를 그대로 넘겨요. 키는 `authorization` 헤더에만 실려요.

## 자료 지우기

"Withdraw", "End session", 뒤로 가기 복원(`pageshow`의 `persisted`)에서 `clear()`가 실행돼요. 대화, 답변, 보고서, 설정, 키를 지우고, 그 뒤에 도착한 답은 버려요. 제공자 쪽 사본은 지워지지 않아요.

R04 담당자: `clear()` 전에 받은 `readKey`는 그 뒤에 키를 돌려주지 않아요. 키를 따로 복사해 두지 말아 주세요.
