# 공개 대화창 (D17)

## 실행

```sh
npm ci
node scripts/build-chat.ts   # 또는 npm run build
npm run desk                 # http://127.0.0.1:4320 (다른 포트: node scripts/desk.ts 4399)
```

R04·R05는 아직 연결하지 않았어요. `ui/fake-router.ts`와 `ui/fake-agent.ts`가 대신하고, 모델은 부르지 않아요.
