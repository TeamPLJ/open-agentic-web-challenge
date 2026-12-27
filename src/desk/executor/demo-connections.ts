import { exact, positive, validSite, type Site } from "../../platform/common.ts";
import { scopePattern } from "../../platform/compare/contracts.ts";
import type { StatusLogin } from "../restore/status-channel.ts";
import type { PhotoScope } from "./receive-photo.ts";
import type { DemoView } from "./public-peer.ts";
import { siteOrigin } from "./public-lookup.ts";

type Purpose = "lookup" | "login";
type State = "waiting" | "connected" | "blocked" | "ended";
type Listener = (site: Site, state: State, purpose: Purpose) => void;
type Link = {
  target: Window; purpose: Purpose; deadline: number; stop: () => void;
  login?: StatusLogin; view?: DemoView; photo?: Pick<PhotoScope, "scope" | "expiresAt"> & { grant?: string };
};
export type DemoConnections = ReturnType<typeof createDemoConnections>;

function permit(data: unknown, field: "view" | "scope") {
  if (!exact(data, [field, "expiresAt"]) || !positive(data.expiresAt) || data.expiresAt <= Date.now()) return;
  const token = data[field];
  const pattern = field === "view" ? /^view_[A-Za-z0-9_-]{43}$/ : scopePattern;
  if (typeof token === "string" && pattern.test(token)) return { token, expiresAt: data.expiresAt };
}

/** One window per site in this tab. Only the login projection reaches the case.
 * An origin-checked greeting pins the document before transferring a fresh port. */
export function createDemoConnections(host: Window = window) {
  const tab = crypto.randomUUID();
  const links = new Map<Site, Link>();
  const listeners = new Set<Listener>();
  const states = new Map<Site, State>();
  function notify(site: Site, state: State, purpose: Purpose) {
    states.set(site, state);
    for (const listener of listeners) listener(site, state, purpose);
  }
  function live(site: Site) {
    const link = links.get(site);
    if (link?.login && !link.target.closed && Date.now() < link.deadline) return link;
  }
  function disconnect(site: Site) { links.get(site)?.stop(); }
  function reset() {
    for (const site of links.keys()) disconnect(site);
    states.clear();
  }
  // Keep the verified login for the case report and separately consented STATUS.
  // Drop pending handshakes and all capability tokens issued for lookup or comparison.
  function changeSettings() {
    for (const [site, link] of links) {
      if (!live(site)) disconnect(site);
      else link.view = link.photo = undefined;
    }
  }
  host.addEventListener("pagehide", reset);

  function open(site: Site, purpose: Purpose, photo = false, reserve?: (send: () => void) => boolean) {
    if (!validSite(site) || (purpose !== "lookup" && (purpose !== "login" || photo))) return;
    disconnect(site);
    const origin = siteOrigin(site);
    const id = crypto.randomUUID();
    let target: Window | null;
    try { target = host.open(origin + "/#connect", "_blank"); } catch { target = null; }
    if (!target || target.closed) return notify(site, "blocked", purpose);
    const link: Link = { target, purpose, deadline: Date.now() + 60_000, stop };
    links.set(site, link);
    let port: MessagePort | undefined;
    function dispatch(send: () => void) {
      try {
        if (reserve) { if (!reserve(send)) stop(); }
        else send();
      } catch { stop(); }
    }
    const timer = setInterval(() => {
      if (!valid()) stop();
      if (link.photo && link.photo.expiresAt <= Date.now()) link.photo = undefined;
    }, 300);
    function valid() {
      return links.get(site) === link && !link.target.closed && Date.now() < link.deadline;
    }
    function stop() {
      if (links.get(site) !== link) return;
      links.delete(site);
      clearInterval(timer);
      host.removeEventListener("message", greeting);
      port?.postMessage("close");
      port?.close();
      link.login = link.view = link.photo = undefined;
      notify(site, "ended", purpose);
    }
    function greeting(event: MessageEvent) {
      if (event.origin !== origin || event.source !== link.target || event.data?.type !== "demo-ready") return;
      const x = event.data;
      if (!valid() || port || event.ports.length || !exact(x, ["type", "site", "nonce", "epoch"]) ||
          x.site !== site || !positive(x.epoch) || typeof x.nonce !== "string" ||
          !/^[a-f0-9-]{36}$/.test(x.nonce)) return stop();
      const { nonce, epoch } = x;
      const { port1, port2 } = new MessageChannel();
      port = port1;
      link.deadline = Date.now() + 12_000;
      port.onmessageerror = stop;
      port.addEventListener("close", stop);
      let photoSent = false;
      port.onmessage = ({ data, ports }) => {
        if (!valid() || link.login || ports.length) return stop();
        if (photo && !photoSent && exact(data, ["type", "id"]) && data.type === "demo-photo-ready" && data.id === id) {
          photoSent = true;
          return dispatch(() => port1.postMessage({ type: "demo-photo", id }));
        }
        if (photo !== photoSent ||
            !exact(data, ["type", "id", "site", "nonce", "epoch", "purpose", "account", "session", "space", "view", "photo"]) ||
            data.type !== "demo-connected" || data.id !== id || data.site !== site || data.purpose !== purpose ||
            data.nonce !== nonce || data.epoch !== epoch || !positive(data.space) ||
            (data.account !== "U1" && data.account !== "U2") || typeof data.session !== "string" ||
            !/^[A-Za-z0-9_-]{1,128}\.[1-9]\d*$/.test(data.session) || !data.session.endsWith("." + epoch)) return stop();
        if (purpose === "lookup") {
          const view = permit(data.view, "view");
          if (!view) return stop();
          link.view = Object.freeze({ site, origin, view: view.token, expiresAt: view.expiresAt });
        } else if (data.view !== null) return stop();
        if (photo) {
          const value = permit(data.photo, "scope");
          if (!value) return stop();
          link.photo = { scope: value.token, expiresAt: value.expiresAt };
        } else if (data.photo !== null) return stop();
        link.deadline = link.view?.expiresAt ?? Date.now() + 300_000;
        link.login = Object.freeze({ tab, site, origin, space: data.space, session: data.session,
          account: data.account, expires: link.deadline });
        notify(site, "connected", purpose);
      };
      dispatch(() => link.target.postMessage({ type: "demo-connect", id, site, nonce, epoch, purpose, photo },
        origin, [port2]));
    }
    host.addEventListener("message", greeting);
    notify(site, "waiting", purpose);
  }

  function bindPhoto(site: Site, grant: string, signal: AbortSignal) {
    const link = live(site);
    if (!link?.photo || link.photo.grant || signal.aborted || !grant) return;
    link.photo.grant = grant;
    signal.addEventListener("abort", () => { link.photo = undefined; }, { once: true });
  }
  function photoScope(site: Site): PhotoScope | undefined {
    const link = live(site);
    const photo = link?.photo;
    if (!link?.login || !photo?.grant || photo.expiresAt <= Date.now()) return;
    const { space, session, origin } = link.login;
    return { ...photo, site, origin, space, session, grant: photo.grant };
  }
  return { open, disconnect, reset, changeSettings, bindPhoto, photoScope,
    sessions: { get: (site: Site) => live(site)?.login, has: (site: Site) => !!live(site) },
    siteWindow: (site: Site) => live(site)?.target ?? null,
    demoView: (site: Site) => live(site)?.view,
    state: (site: Site) => states.get(site),
    subscribe(listener: Listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
