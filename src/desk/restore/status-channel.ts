import { record, type Site } from "../../platform/common.ts";
import { hasKey, validatedAgent } from "../executor/public-peer.ts";
import { siteOrigin } from "../executor/public-lookup.ts";
import type { SiteWindow } from "../drafting/preview.ts";
import type { Context } from "../investigation/investigation.ts";

export type StatusLogin = Omit<Context, "caseId" | "person">;
export type LoginMap = ReadonlyMap<Site, StatusLogin>;

// No private status tool on public MCP. Only consult the approved site's public definition.
type Prepare = (stage: "manifest" | "definition") => boolean;
export async function verifySite(site: Site, signal: AbortSignal, prepare: Prepare) {
  const origin = siteOrigin(site);
  async function get(path: string) {
    const response = await fetch(origin + path, { signal, credentials: "omit", cache: "no-store",
      redirect: "error", referrerPolicy: "no-referrer" });
    if (!response.ok) throw Error();
    return response.json();
  }
  if (!prepare("manifest")) throw Error();
  const manifest = await get("/agent-manifest.json");
  const hocon = site.toLowerCase() + ".network.json";
  const entry = manifest?.networks?.[0];
  if (!record(manifest) || hasKey(manifest, "llm_router") || !Array.isArray(manifest.networks) ||
      manifest.networks.length !== 1 || entry?.hocon !== hocon || entry.name !== site ||
      entry.front_man !== (site === "SOCIAL" ? "SocialAgent" : "VideoAgent")) throw Error();
  if (!prepare("definition")) throw Error();
  const definition = await get("/" + hocon);
  if (hasKey(definition, "llm_config")) throw Error();
  validatedAgent(manifest.networks, hocon, definition, site, origin + "/mcp");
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
