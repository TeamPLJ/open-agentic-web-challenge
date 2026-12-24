import { standalone } from "../../site-config.ts";
import { envelope } from "../../platform/web/write-version.mjs";
import { exact, positive, type Site } from "../../platform/common.ts";
import type { SiteWindow } from "../drafting/preview.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import type { StatusLogin } from "../restore/status-channel.ts";
import type { CancelBody } from "./send-write.ts";

type Action = { kind: "choose" } | { kind: "context" | "status"; requestId: string }
  | { kind: "claim"; ref: string; tag: string }
  | { kind: "show" | "ack"; ref: string; tag: string; id: string; token: string }
  | { kind: "withdraw"; ref: string }
  | { kind: "reserve"; ref: string; requestId: string; tag: string };
type Reservation = {
  expiresAt: number;
  send(body: CancelBody): Promise<unknown>;
  release(): Promise<void>;
};

export function protectionPort(peer: SiteWindow, login: StatusLogin, site: Site) {
  function open(action: Action, signal: AbortSignal, receive: (value: unknown) => void,
      reserved?: (hold: Reservation) => void) {
    const target = peer(site);
    if (!target || target.closed || signal.aborted || login.origin !== siteOrigin(site) || login.site !== site ||
        !(login.expires > Date.now())) return receive(undefined);
    const id = crypto.randomUUID();
    const { port1: port, port2 } = new MessageChannel();
    let done = false;
    let held = false;
    let used = false;
    let waiting = receive;
    const timer = setTimeout(close, action.kind === "choose" ? 120000 : 16000);
    const current = () => !done && !target.closed && target === peer(site) && Date.now() < login.expires;
    function close() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      port.postMessage("close");
      port.close();
      waiting(undefined);
    }
    // Once a reservation is in flight, let its owner receive the token for
    // release even if consent is withdrawn. An aborted signal cannot submit.
    function abort() {
      if (action.kind !== "reserve" || used) close();
    }
    signal.addEventListener("abort", abort, {once:true});
    function finish(body?: CancelBody): Promise<unknown> {
      return new Promise(resolve => {
        if (!current() || !held || used || action.kind !== "reserve") return resolve(undefined);
        if (body && (signal.aborted || !exact(body, ["kind", "ref", "requestId"]) ||
            body.kind !== "CANCEL" || body.requestId !== action.requestId || body.ref !== action.ref)) return resolve(undefined);
        used = true;
        waiting = resolve;
        port.postMessage(body ? { id, body } : { id, release: true });
      });
    }
    port.onmessageerror = close;
    port.onmessage = ({ data }) => {
      if (!current() || !exact(data, ["id", "type", "value"]) || data.id !== id) return close();
      const value = data.value;
      if (data.type === "result") {
        if (!reserved || used) waiting(value);
        return close();
      }
      if (data.type !== "reserved" || !reserved || held || action.kind !== "reserve" ||
          !exact(value, ["requestId", "registration", "expiresAt"]) ||
          value.registration !== action.ref || value.requestId !== action.requestId || !positive(value.expiresAt)) return close();
      held = true;
      reserved({ expiresAt: value.expiresAt, send: finish, release: async () => { await finish(); } });
    };
    try {
      target.postMessage(envelope({ id, type: "protection", site, account: login.account, session: login.session, action }, !standalone),
        siteOrigin(site), [port2]);
    } catch { close(); }
  }
  return {
    read: (action: Exclude<Action, { kind: "reserve" }>, signal: AbortSignal) =>
      new Promise<unknown>(resolve => open(action, signal, resolve)),
    reserve: ({ ref, requestId }: CancelBody, tag: string, signal: AbortSignal) =>
      new Promise<Reservation | undefined>(resolve => open({ kind: "reserve", ref, requestId, tag },
        signal, () => resolve(undefined), resolve)),
  };
}
