import { exact, type Site } from "../../platform/common.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import type { Location, Preview } from "./book.ts";

export type SitePeer = Window | ReturnType<typeof import("./case-peer.ts").casePeer>;
export type SiteWindow = (site: Site) => SitePeer | null;

// A fresh MessageChannel is transferred to the pinned peer for this one request.
// No query string, answers, public-list payload, comparison ticket or image crosses this boundary.
export function readPreview(peer: SiteWindow, where: Location, stop: AbortSignal, lifetime: AbortSignal): Promise<Preview | undefined> {
  const { site, service, postId, version } = where;
  const target = peer(site);
  if (!target || target.closed || stop.aborted || lifetime.aborted) return Promise.resolve(undefined);
  const id = crypto.randomUUID();
  const channel = new MessageChannel();
  const local = channel.port1;
  const life = new AbortController();
  return new Promise(resolve => {
    let delivered = false;
    function close() {
      clearTimeout(timeout);
      clearInterval(interval);
      stop.removeEventListener("abort", close);
      lifetime.removeEventListener("abort", close);
      local.postMessage("close");
      local.close();
      life.abort();
      resolve(undefined);
    }
    const timeout = setTimeout(close, 5000);
    const interval = setInterval(() => {
      if (target!.closed || peer(site) !== target) close();
    }, 500);
    stop.addEventListener("abort", close, { once: true });
    lifetime.addEventListener("abort", close, { once: true });
    local.onmessageerror = close;
    local.onmessage = ({ data }) => {
      if (delivered || target.closed || peer(site) !== target || stop.aborted ||
          !exact(data, ["type", "id", "site", "service", "postId", "version", "account", "session", "space", "previewRef"]) ||
          data.type !== "preview" || data.id !== id || data.site !== site || data.service !== service ||
          data.postId !== postId || data.version !== version || typeof data.account !== "string" ||
          typeof data.session !== "string" || typeof data.space !== "number" ||
          data.previewRef !== "/preview/" + service + "/" + postId + "/" + version) return close();
      // The read budget ends with the response. The tab and permission still govern the reference.
      stop.removeEventListener("abort", close);
      delivered = true;
      clearTimeout(timeout);
      resolve({ ...where, peer: target, account: data.account, session: data.session, space: data.space,
        previewRef: data.previewRef, signal: life.signal });
    };
    try {
      target.postMessage({ type: "report-preview", id, site, service, postId, version }, siteOrigin(site), [channel.port2]);
    } catch { close(); }
  });
}
