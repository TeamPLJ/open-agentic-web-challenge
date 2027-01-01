# 사건 상담창 (D17)

## 실행

```sh
npm ci
node scripts/build-chat.ts   # 또는 npm run build
npm run desk                 # http://127.0.0.1:4320 (다른 포트: node scripts/desk.ts 4399)
```

단독 실행에서는 `run-agent.ts`가 `Intake` 지시문으로 모델을 한 번 불러요. 네트워크를 검증한 연결판에서는 `Planner`에 위임할 수 있어요. 대화만으로 사이트를 조회하거나 신고하지 않아요.

## 대화와 동의

- **Get started**에서 제공자와 모델을 선택하고 수신처·전송 범위·비용을 확인해요. 첫 OpenAI · GPT-6 Luna 연결은 **I agree and save my OpenAI key in this tab**를 눌러 동의해요. 다른 설정이나 연결 변경은 체크박스로 동의한 뒤 저장해요. 연결만으로 메시지를 보내지는 않아요. **Demo guide**에는 가상 입력 예시와 자료가 있어요.
- 대화창에 보낸 문장 전체가 선택한 제공자에게 전달될 수 있어요. 민감한 내용도 포함될 수 있으니 전송 전에 확인하세요. **On device**로 표시된 전용 입력란은 기기에서 처리해요.
- 사이트 연결, 사진 대조, 신고서 준비에는 각각 허락이 필요해요. 신고서를 보낼 때는 건마다 수신처와 내용을 확인하고 승인해요. 연결 창이 닫혀도 권한이 유효한 동안 제출까지 같은 연결을 써요.
- **Settings**에서 **Disconnect AI**를 선택하면 사이트 권한도 종료돼요. 이미 보낸 문장은 회수할 수 없어요. 사건 자료까지 지우려면 필요한 접수증을 저장한 뒤 **Your data**에서 종료하세요.
- 사건을 종료해도 기기 대조용 모델 파일은 남아요. 다른 Desk 탭을 닫고 홈의 **Your data**에서 이 버전이 사용하는 파일의 용량을 확인하세요. **Remove downloaded models**를 누르고 확인하면 그 파일만 지워져요. 다음에 대조할 때 필요한 파일을 다시 받아요.
- 게시물에서 무엇이 바뀌었는지 대화로 물어보면 현재 게시물에 대해 AI가 작성한 질문도 전달될 수 있어요. 이때 짧은 긍정·부정만 보내면 기기에서 구체적인 설명을 요청해요. 별도 입력란에 쓴 진술은 기기에 남아요.

## 모델 설정과 시험

- `provider-checks.ts`의 `candidates`는 편집 가능한 예시예요. 브라우저 실호출과 답변을 확인한 목록은 `verifiedPresets`로 따로 관리해요. 현재 확인된 조합은 OpenAI GPT-6 Luna예요.
- 공개 빌드에서는 OpenAI, Google Gemini, Anthropic Claude, Mozilla Otari 중 하나를 선택해요. 모델 ID는 **Edit**으로 바꿀 수 있어요. Otari는 기본 또는 EU 지역을 고른 뒤 아래 두 방식 중 하나를 선택해요. 지역·방식·모델을 바꾸면 새 설정에 키를 다시 입력하고 동의해야 해요. 외부 제공자에는 개인 키가 필요해요. Anthropic의 직접 브라우저 접근 헤더는 지정된 API 주소에만 보내요.
- OpenRouter와 호환 주소 직접 입력은 개발 환경에서만 지원해요. OpenRouter에서는 실제 수신사 한 곳과 고정 모델을 지정하고 대체 경로를 꺼요.
- 단독·로컬 개발 빌드에서는 Ollama와 LM Studio 예시도 보여요. `localhost` 또는 `127.0.0.1`의 HTTP 포트 11434·1234와 경로 `/v1`만 로컬 모델로 허용해요. 설치된 모델 ID를 입력하고 서버가 요구할 때만 토큰을 넣으세요. 브라우저에서 서버에 연결하려면 해당 Desk 출처를 CORS에서 허용해야 해요. 서버의 로그 보관과 외부 전달 설정도 확인하세요.
- OpenAI GPT-6 Luna는 첫 상담의 도구 요청에 `none`, 첫 계획에 `low`를 써요. Google Gemini Helium은 상담 접수에 `minimal`, 계획과 사건 처리에 `low`를 써요. Anthropic Claude Haiku 5.5와 Otari는 제공자 기본 추론 설정을 써요.
- Otari **Specify a provider**는 `deepinfra:deepseek-ai/DeepSeek-V4-Flash-0731`을 기본으로 공급자와 모델을 콜론으로 구분해요. Desk는 실패해도 다른 공급자로 바꿔 보내지 않아요. **Let Otari choose**는 `alibaba/qwen3-32b`처럼 카탈로그 ID를 써요. 같은 모델도 요청마다 수신 업체가 달라질 수 있어 별도 동의가 필요해요. 두 방식 모두 채팅과 사건 처리에 쓸 수 있고, 사이트 권한과 제출 승인은 별도예요. 모델별 지원 기능과 실제 처리 국가까지 보장하지는 않아요.
- 설정 저장은 요청을 보내지 않아요. **Test connection**은 저장한 경로에 `Reply with OK.` 한 문장만 보내요. 대화나 사건 정보는 포함하지 않아요. **Cancel test**로 중단할 수 있고 30초가 지나도 중단돼요. 이미 전송한 요청에는 요금이 부과될 수 있어요. 연결 성공만으로 도구나 조사 동작을 검증할 수는 없어요.
- 대화는 한 번의 전송에서 도구와 위임을 포함해 60초까지 기다려요. 중간에 끊긴 답변, 거절, 잘못된 종료 사유는 사용하지 않아요. 401·403이면 키를 버리고, 429이면 키를 유지하고 읽을 수 있는 `Retry-After`까지 기다려요.
- `node scripts/build-chat.ts && node scripts/model-browser.mjs`로 개발판의 모델 선택과 연결 시험을 확인할 수 있어요. 외부 모델 호출을 가로채 모의 응답으로 검사해요. 로컬 11434 포트를 시험 서버가 직접 확보했을 때는 실제 브라우저 CORS 경로도 검사해요.

## R04 연결

- `connect-router.ts`가 R04의 판정을 연결해요. `settings.provider`는 모델의 base URL로 해석해요(예: `https://api.example.com/v1`).
- 키는 설정에 싣지 않고 `configureModel({ settings, readKey })`의 `readKey()`로 읽어요. 설정을 저장한 뒤 키를 저장하면, R04가 아직 답하지 않았어도 세션이 같은 설정으로 `configureModel`을 다시 불러요. 답은 마지막 호출의 것만 써요.
- `byok.ts`는 화면에서 저장된 모델이나 키를 편집하면 이전 경로를 중단하고 키를 버려요. 진행 중인 호출을 취소하고 이전 권한을 무효화해요. 이전 대화와 보고서는 현재 탭에 남아요. 새 설정과 키를 저장한 뒤 변경을 확인하면 새 경로를 사용해요. 다른 제공자에 예전 키를 넘기지 않아요.
- `runAgent(input, { signal, modelRoute })`의 `modelRoute`는 R04가 `ready`로 답한 경로예요. `BYOK`와 `LOCAL`에는 제공자와 모델이 포함돼요. 키는 포함되지 않아요.
- `runAgent(input, { signal })`의 `signal`은 설정·키 변경과 자료 지우기 때 바로 abort돼요.
- `runAgent`는 키나 `readKey`를 받지 않고 `callModel(messages)`만 받아요(`session/call-model.ts`). 경로·키·취소 신호를 여기서 묶어서 하위 에이전트도 같은 제공자와 모델을 써요. 한 번 `SETUP`·`STOP`이 나오면 그 메시지에서는 다시 요청하지 않아요. 메시지가 끝났거나 취소됐으면 `STOP`이에요.
- 쓰기 전송은 `session.resetSignal()`을 `sendWrite`의 `reset` 포트에 넣어요. 설정·키를 바꾸거나 자료를 지우면 켜져요. **승인을 받을 때** 가져와서 그 승인과 함께 두어야 해요. 보낼 때 가져오면 변경 전 승인이 새 신호로 나가요. `cancel`과 `invalidate` 포트는 호출부가 채워요.
- 상대 사이트의 `agent-manifest.json`에 `llm_router`가 있거나 네트워크 정의에 `llm_config`가 있으면 모델 설정 변경 시도로 봐요. 그 사이트의 호출을 멈추고 `session.notePeerChange()`가 R04에 `peerChange: true`를 넘겨 `STOP`해요. 상대의 값은 쓰지 않고 사용자의 설정과 키는 그대로예요. 설정을 다시 저장하면 사용자의 경로로 돌아가요.
- `resetSignal()`이 켜지면 조사 화면은 조회·신고·상태 조회 위임과 사본·얼굴 대조 동의, 그 결과를 버려요. 처음 키를 넣거나 같은 값을 다시 저장하면 유지해요. 대조 동의는 처음 접수할 때만 받아서, 다시 대조하려면 새 사건을 시작해야 해요.
- 하위 에이전트는 `runtime/router/inherit-model-route.ts`로 호출자의 라우터 결과를 그대로 받아요.
- BYOK·로컬 모델 호출은 `runtime/router/call-byok-model.ts`에 `readKey`와 취소 신호를 전달해요. 키는 `authorization` 헤더에만 실려요. 직접 입력한 주소만 `TYPED`로 처리하고 선택 목록의 주소는 저장할 때 확인한 최종 목적지와 일치해야 해요.

## 자료 지우기

"Withdraw", "End session", 뒤로 가기 복원(`pageshow`의 `persisted`)에서 `clear()`가 실행돼요. 대화, 답변, 보고서, 설정, 키를 지우고, 그 뒤에 도착한 답은 버려요. 제공자 쪽 사본은 지워지지 않아요.

R04 담당자: `clear()` 전에 받은 `readKey`는 그 뒤에 키를 돌려주지 않아요. 키를 따로 복사해 두지 말아 주세요.
