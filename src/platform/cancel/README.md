# P14 · 보호 해지 초안

[이슈 #47](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/47) · [공유 사례 7건](https://github.com/TeamPLJ/open-agentic-web-challenge/blob/bc3298ab6552bd2d67c4aa9ea7112180ce40bb22/docs/service-design/current/작업별/P14.json)

Frame의 보호 등록 Z1을 해지하는 상황입니다. 등록 신청 때 사용한 요청 번호는 QP1입니다. 해지에 따로 동의하고 전용 권한이 확인되면 다음과 같이 새 요청 한 건을 준비합니다.

```json
{ "kind": "CANCEL", "ref": "Z1", "requestId": "QC1" }
```

```mermaid
flowchart TD
 A["P10 · 현재 계정의 활성 등록 확인"] --> B{"해지 동의와 전용 권한 확인, 미결 없음"}
 B -->|예| C["P14 · 해지 초안 QC1"]
 B -->|아니요| D["새 번호 발급 중단"]
 C --> E["D12 · 한 건 승인, R09 · 시도 기록 후 전송"]
 E -->|응답 유실| F["원래 해지 번호 QC1로 조회"]
 E -->|접수증| G{"QC1·Z1·사이트 일치, 처리 완료와 비활성 확인"}
 F --> G
 G -->|예| H["해지 완료"]
 G -->|미확인| I["완료 표시 보류"]
```

## 입력과 책임

- solve는 고정 사례에서만 owner와 account로 사이트의 소유권 확인을 모의합니다. issued도 시험값입니다. confirmation이 있으면 결과만 판정합니다. 동의 철회는 새 발급을 막습니다. 이미 보낸 시도의 일치하는 결과는 새 동의를 받지 않고 확인할 수 있습니다. 상태를 새로 조회할 때는 별도 STATUS 권한이 필요합니다.
- cancellationFromDesk는 현재 계정에서 P10으로 다시 확인한 활성 등록과 탭이 보관한 원래 요청·접수증·등록 번호를 대조합니다. 해지 권한의 사건·계정·세션·사이트·대상도 같아야 합니다. 해지에 명시적으로 동의하고 pending이 false일 때만 발급기를 호출합니다. 탭이 제공하는 발급기는 새 요청마다 고유한 번호를 만들어야 합니다. 등록 번호는 P13과 같은 시연용 Z 형식을 씁니다.
- confirmationFromDesk는 탭에 기록한 해지 시도와 응답을 대조합니다. 현재 계정·사건·사이트와 목적·대상·해지 요청 번호가 맞아야 합니다. 같은 등록이 RESOLVED이고 enabled가 false인 유효한 해지 접수증만 CLOSED입니다. QP1의 비활성 조회 결과만으로 QC1의 처리를 확정하지 않습니다.
- 해지 처리 중 새 초안을 만들지 않습니다. 응답이 끊기면 QC1로 조회합니다. 조회 실패와 미발견 모두 완료 근거가 없습니다. 서버의 명시적 거절과 통신 유실을 구분하고 다른 미결 시도를 유지하는 일은 R10과 호출자가 담당합니다. P14의 STOP은 이번 호출에서 초안을 내거나 완료를 확인할 수 없다는 뜻입니다. 자동 재발송하지 않습니다.

## 현재 연결 범위

[D05 논의](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/10#issuecomment-7903902822)에 따라 P14가 직접 해지 동의를 받습니다. [D12](https://github.com/TeamPLJ/open-agentic-web-challenge/issues/17#issuecomment-7941001459)는 CANCEL이 있는 위임을 요구하고 현재 D05는 이를 발급하지 않습니다. 권한 발급·검증 주체와 D12·R09 연결은 미정입니다. 전용 권한이 없으면 발급을 중단합니다. 일반 보호 등록이나 알림 권한은 해지에 쓰지 않습니다.

Node.js 24에서 `node --test src/platform/cancel/*.test.ts`로 확인합니다. D05·P10·P13·D12 함수를 직접 호출합니다. 전용 권한과 승인 성공, 등록부·시도·회신은 시험 입력입니다. 실제 화면·서버 전송, 장기 미발견 시 재신청, 두 탭의 미결 동기화는 후속 검토 범위입니다.
