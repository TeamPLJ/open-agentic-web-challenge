import { standalone } from "../../site-config.ts";
import { envelope } from "../../platform/web/write-version.mjs";
import { exact, type Site } from "../../platform/common.ts";
import type { SiteWindow } from "../drafting/preview.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import type { StatusLogin } from "../restore/status-channel.ts";
import type { Context, Purpose } from "./material.ts";
import type { HashBody, ProtectBody } from "./send-write.ts";

export type Channel = {
  context: Context;
  close(): void;
  send(body: HashBody | ProtectBody): Promise<unknown>;
};

// Reopen for each recheck. Only the final, still-current channel is used for submission.
export function referenceChannel(peer: SiteWindow, login: StatusLogin, site: Site, purpose: Purpose,
    signal: AbortSignal): Promise<Channel | undefined> {
  const target = peer(site);
  if (!target || target.closed || signal.aborted) return Promise.resolve(undefined);
  const { account, session } = login;
  const id = crypto.randomUUID();
  const { port1: port, port2 } = new MessageChannel();
  return new Promise(resolve => {
    let done = false;
    let sent = false;
    let waiting: ((value: unknown) => void) | undefined;
    const timer = setTimeout(close, 12000);
    const current = () => !done && !signal.aborted && !target.closed && target === peer(site);
    function close() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", close);
      port.postMessage("close");
      port.close();
      resolve(undefined);
      waiting?.(undefined);
    }
    signal.addEventListener("abort", close, {once:true});
    port.onmessageerror = close;
    port.onmessage = ({data}) => {
      if (!current() || !exact(data, ["id", "type", "value"]) || data.id !== id) return close();
      const x = data.value;
      if (sent && data.type === "result") {
        waiting?.(x);
        return close();
      }
      if (sent || data.type !== "context" || !exact(x, ["site", "purpose", "account", "session", "tag", "rows"]) ||
          x.site !== site || x.account !== account || x.purpose !== purpose || x.session !== session ||
          typeof x.tag !== "string" || !x.tag || !Array.isArray(x.rows)) return close();
      const context = { site, account, purpose, session, tag: x.tag, rows: x.rows };
      resolve({ context, close, send: body => new Promise(reply => {
        if (!current() || sent || body.kind !== purpose || !exact(body, ["kind", "ref", "requestId"])) return reply(undefined);
        sent = true;
        waiting = reply;
        port.postMessage({ id, body });
      }) });
    };
    try {
      target.postMessage(envelope({ id, type: "reference-context", site, account, session, purpose }, !standalone), siteOrigin(site), [port2]);
    } catch { close(); }
  });
}
