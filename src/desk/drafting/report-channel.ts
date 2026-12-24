import { standalone } from "../../site-config.ts";
import { envelope } from "../../platform/web/write-version.mjs";
import type { Preview, Ticket } from "./book.ts";
import type { SiteWindow } from "./preview.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import { exact } from "../../platform/common.ts";
import type { ReportBody } from "../write/send-write.ts";

// The checked window holds the tag. No account credentials or answers cross the port.
export function reportChannel(peer: SiteWindow) {
  const sessions = new WeakMap<Preview, ReturnType<typeof connect>>();

  function connect(view: Preview, lifetime: AbortSignal, prepare: () => boolean, ms: number) {
    const { site, service, postId, version, account, session, peer: target } = view;
    const current = () => target && !target.closed && peer(site) === target &&
      !lifetime.aborted && !view.signal.aborted;
    if (!current() || !target) return;
    const channel = new MessageChannel();
    const port = channel.port1;
    const id = crypto.randomUUID();
    let waiting: ((value: unknown) => void) | undefined;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      lifetime.removeEventListener("abort", close);
      view.signal.removeEventListener("abort", close);
      port.postMessage("close");
      port.close();
      waiting?.(undefined);
    }
    function exchange(type: string, signal: AbortSignal, start: () => void) {
      return new Promise<unknown>(resolve => {
        if (closed || signal.aborted || !current() || waiting) { close(); return resolve(undefined); }
        const timer = setTimeout(close, type === "number" ? Math.min(ms, 7000) : 7000);
        waiting = value => {
          clearTimeout(timer);
          waiting = undefined;
          resolve(value);
        };
        let requested = false;
        port.onmessage = ({data}) => {
          if (type === "number" && data?.id === id && data.type === "prepared" && current() && !requested) {
            if (!prepare()) return close();
            requested = true;
            port.postMessage({ id, type: "issue" });
            return;
          }
          if (type === "number" && !requested) return close();
          if (!current() || !waiting || !exact(data, ["id", "type", "value"]) ||
              data.id !== id || data.type !== type) return close();
          waiting(data.value);
        };
        signal.addEventListener("abort", close, { once: true });
        try { start(); } catch { close(); }
      });
    }
    port.onmessageerror = close;
    lifetime.addEventListener("abort", close, { once: true });
    view.signal.addEventListener("abort", close, { once: true });
    const ticket = exchange("number", lifetime, () => target.postMessage(envelope({
      type: "report-number", id, site, service, postId, version, account, session
    }, !standalone), siteOrigin(site), [channel.port2]));
    return { ticket, close, async open(requestId: string, signal: AbortSignal) {
      const ok = await exchange("ready", signal, () => port.postMessage({ id, requestId }));
      if (ok !== true || !current() || closed || signal.aborted) { close(); return; }
      return (body: ReportBody) => exchange("result", signal, () => port.postMessage({ id, body })).finally(close);
    }};
  }

  return {
    async number(view: Preview, signal: AbortSignal, prepare: () => boolean, ms: number): Promise<Ticket | undefined> {
      const connection = connect(view, signal, prepare, ms);
      if (!connection) return;
      const data = await connection.ticket;
      if (!exact(data, ["requestId", "expiresAt"]) || typeof data.requestId !== "string" ||
          typeof data.expiresAt !== "number") { connection.close(); return; }
      sessions.set(view, connection);
      return { requestId: data.requestId, expiresAt: data.expiresAt };
    },
    async open(view: Preview, requestId: string, signal: AbortSignal) {
      const connection = sessions.get(view);
      sessions.delete(view);
      return connection?.open(requestId, signal);
    }
  };
}
