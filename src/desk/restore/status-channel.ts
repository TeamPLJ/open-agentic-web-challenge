import type { Site } from "../../platform/common.ts";
import { approvedDefinition, checkResponse } from "../executor/public-peer.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import type { SiteWindow } from "../drafting/preview.ts";
import type { Context } from "../investigation/investigation.ts";

export type StatusLogin = Omit<Context, "caseId" | "person">;
export type LoginMap = Pick<ReadonlyMap<Site, StatusLogin>, "get" | "has">;

// No private status tool on public MCP. Only consult the approved site's public definition.
type Prepare = (stage: "manifest" | "definition") => boolean;
export async function verifySite(site: Site, signal: AbortSignal, prepare: Prepare) {
  const origin = siteOrigin(site);
  const definition = approvedDefinition(site, origin, signal);
  async function get(url: string) {
    signal.throwIfAborted();
    const init: RequestInit = { signal, mode: "cors", credentials: "omit", cache: "no-store",
      redirect: "error", referrerPolicy: "no-referrer" };
    const response = await fetch(url, init);
    const checked = checkResponse(response, url, init.mode);
    if (response.status !== 200 ||
        response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw Error();
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 1_048_576) throw Error();
    return { ...checked, raw: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  }
  if (!prepare("manifest")) throw Error();
  definition.manifest(await get(origin + "/agent-manifest.json"));
  if (!prepare("definition")) throw Error();
  await definition.read(async url => (await get(url)).raw);
}

export async function statusChannel(peer: SiteWindow, login: StatusLogin, site: Site, restored: boolean,
    signal: AbortSignal, prepare: Prepare, verify: () => boolean) {
  const target = peer(site);
  if (!target || target.closed || !verify()) return;
  const alive = () => !signal.aborted && !target.closed && target === peer(site) && verify();
  await verifySite(site, AbortSignal.any([signal, AbortSignal.timeout(6000)]), prepare);
  if (!alive()) return;
  const id = crypto.randomUUID();
  const {port1: port, port2} = new MessageChannel();
  let waiting: ((value: unknown) => void) | undefined;
  const timeout = setTimeout(close, 12000);
  function close() {
    clearTimeout(timeout);
    signal.removeEventListener("abort", close);
    port.postMessage("close");
    port.close();
    waiting?.(undefined);
  }
  signal.addEventListener("abort", close, {once:true});
  port.onmessageerror = close;
  const ready = await new Promise<boolean>(resolve => {
    waiting = () => resolve(false);
    port.onmessage = ({data}) => resolve(alive() && data?.id === id && data.type === "ready");
    try {
      target.postMessage({id, type:"report-status", site, restored, account:login.account, session:login.session},
        siteOrigin(site), [port2]);
    } catch { close(); }
  });
  if (!ready || !alive()) { close(); return; }
  return (requestId: string) => new Promise<unknown>(resolve => {
    waiting = resolve;
    port.onmessage = ({data}) => {
      resolve(alive() && data?.id === id && data.type === "status" ? data.value : undefined);
      close();
    };
    if (!alive()) return close();
    port.postMessage({id, requestId});
  });
}
