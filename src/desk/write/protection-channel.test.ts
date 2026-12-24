import assert from "node:assert/strict";
import test from "node:test";
import { selectedRegistration } from "../restore/protection-status.ts";
import { protectionPort } from "./protection-channel.ts";

const login = { site: "SOCIAL", account: "U1", tab: "T", space: 1, session: "S.2",
  origin: "https://social.example", expires: Date.now() + 120000 };
const choice = { site: login.site, registration: "Z1", requestId: "QP", receiptId: "RP", reason: "SYNTHETIC" };
const body = { kind: "CANCEL", requestId: "QC", ref: "Z1" } as const;

test("choice transfers a single reference without list, consent, state or another registration", () => {
  const read = (value: unknown) => selectedRegistration(value, login, "SOCIAL", "C1");
  assert.equal(read(choice)?.scope.epoch, 2);
  assert.equal(read({ ...choice, cancelRequestId: "QC" })?.scope.cancelRequestId, "QC");
  for (const extra of [{ rows: [] }, { enabled: true }, { active: true }, { site: "VIDEO" }, { cancelRequestId: "QP" },
    { registration: "REG-A" }, { registration: "Z3f2a-01" }, { requestId: "RQ_1" }, { reason: "NCII" }])
    assert.equal(read({ ...choice, ...extra }), undefined);
});

test("one reserved port accepts only its QC and releases a late hold after withdrawal", async () => {
  for (const abort of [true, false]) {
    const calls: unknown[] = [];
    const control = new AbortController();
    const target = {
      closed: false,
      postMessage({ id, action }: any, origin: string, [port]: MessagePort[]) {
        assert.equal(origin, login.origin);
        assert.deepEqual(action, { kind: "reserve", ref: "Z1", requestId: "QC", tag: "T1" });
        port.onmessage = ({ data }) => {
          if (data === "close") return port.close();
          calls.push(data.release ?? data.body);
          port.postMessage({ id, type: "result", value: true });
        };
        if (abort) control.abort();
        port.postMessage({ id, type: "reserved", value: { registration: "Z1", requestId: "QC", expiresAt: login.expires } });
      },
    } as unknown as Window;
    const hold = await protectionPort(() => target, login, "SOCIAL").reserve(body, "T1", control.signal);
    assert.ok(hold);
    assert.equal(await hold.send({ ...body, ref: "Z2" }), undefined);
    if (abort) {
      assert.equal(await hold.send(body), undefined);
      await hold.release();
    } else assert.equal(await hold.send(body), true);
    assert.equal(await hold.send(body), undefined);
    assert.deepEqual(calls, [abort ? true : body]);
  }
});
