import test from "node:test";
import assert from "node:assert/strict";
import { referenceChannel } from "./reference-channel.ts";

const login = { account: "U1", session: "S", space: 1, tab: "tab", site: "SOCIAL",
  origin: "https://social.example", expires: Date.now() + 120000 };
const body = { kind: "PROTECT", ref: "T2", requestId: "R1" } as const;

function setup(overrides = {}) {
  const life = new AbortController();
  const calls: unknown[] = [];
  let target: Window | null = {
    closed: false,
    postMessage(message: { id: string }, origin: string, [port]: MessagePort[]) {
      const { id } = message;
      assert.equal(origin, login.origin);
      assert.deepEqual(message, { id, type: "reference-context", site: "SOCIAL", purpose: "PROTECT",
        account: "U1", session: "S" });
      port.onmessage = ({ data }) => {
        if (data === "close") return port.close();
        calls.push(data.body);
        port.postMessage({ id, type: "result", value: { code: "INVALID", stored: 0 } });
      };
      port.postMessage({ id, type: "context", value: {
        site: "SOCIAL", purpose: "PROTECT", account: "U1", session: "S", tag: "tag", rows: [], ...overrides,
      } });
    },
  } as unknown as Window;
  return { calls, life, detach() { target = null; },
    open: () => referenceChannel(() => target, login, "SOCIAL", "PROTECT", life.signal) };
}

test("one port is pinned to one site, login and purpose and transfers only three values once", async () => {
  const job = setup();
  const channel = await job.open();
  assert.ok(channel);
  assert.equal(await channel.send({ ...body, kind: "HASH" }), undefined);
  const extra = { ...body, note: "private" };
  assert.equal(await channel.send(extra), undefined);
  const first = channel.send(body);
  assert.equal(await channel.send(body), undefined);
  assert.deepEqual(await first, { code: "INVALID", stored: 0 });
  assert.deepEqual(job.calls, [body]);
});

test("a different owner, session, site or purpose cannot supply a context", async () => {
  for (const change of [{ account: "U2" }, { session: "new" }, { site: "VIDEO" }, { purpose: "HASH" }, { tag: "" }]) {
    assert.equal(await setup(change).open(), undefined);
  }
});

test("withdrawal or window replacement before writing sends nothing", async () => {
  for (const stop of ["abort", "replace"]) {
    const job = setup();
    const channel = await job.open();
    assert.ok(channel);
    if (stop === "abort") job.life.abort();
    else job.detach();
    assert.equal(await channel.send(body), undefined);
    channel.close();
    assert.deepEqual(job.calls, []);
  }
});
