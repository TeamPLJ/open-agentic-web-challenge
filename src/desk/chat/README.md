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
- 키는 설정에 싣지 않고 `configureModel({ settings, readKey })`의 `readKey()`로 읽어요. 키를 저장하면 화면이 같은 설정으로 `configureModel`을 다시 불러요.
