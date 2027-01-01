import { casePeer } from "../drafting/case-peer.ts";
import { decidingWithdrawal, onPendingConnection } from "../decision.ts";
import { exact, positive, validSite, type Site } from "../../platform/common.ts";
import { photoLifetime, scopePattern } from "../../platform/compare/contracts.ts";
import type { StatusLogin } from "../restore/status-channel.ts";
import type { PhotoScope } from "./receive-photo.ts";
import type { DemoView } from "./public-peer.ts";
import { siteOrigin } from "./public-lookup.ts";

type Purpose = "lookup" | "login";
type State = "waiting" | "connected" | "blocked" | "ended";
export type ConnectionEnd = "expired" | "withdrawn" | "cancelled" | "changed" | "rejected" | "mismatch";
type Listener = (site: Site, state: State, purpose: Purpose, reason?: ConnectionEnd) => void;
type Owner = Pick<StatusLogin, "account" | "space">;
type Link = {
  target: Window; deadline: number; stop: (reason?: ConnectionEnd) => void;
  reports?: ReturnType<typeof casePeer>;
  renewal?: string; expiredAt?: number; serverExpiry?: number; binding?: {grant:string; signal:AbortSignal};
  deferred?: boolean; renewing?: AbortController; schedule?: () => void;
  login?: StatusLogin; view?: DemoView; photo?: Pick<PhotoScope, "scope" | "expiresAt"> & { grant?: string };
};
type Connector = ReturnType<typeof createDemoConnections>;
type Renewal = "photoState" | "startPhoto" | "canRenewPhoto" | "renewPhoto" | "onPhotoChange" | "rejectPhoto";
export type DemoConnections = Omit<Connector, Renewal> & Partial<Pick<Connector, Renewal>>;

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
  const photoListeners = new Set<(site:Site)=>void>();
  function changed(site: Site) { for (const listener of photoListeners) listener(site); }
  function sendRenewal(origin:string, token:string, body:unknown, signal?:AbortSignal) {
    return fetch(origin + "/compare/renew", {
      method:"POST", credentials:"omit", cache:"no-store", redirect:"error", referrerPolicy:"no-referrer",
      headers:{"Content-Type":"application/json","X-Photo-Renewal":token},
      body:JSON.stringify(body), signal, keepalive: !signal,
    });
  }
  function clearPhoto(link:Link) {
    const token = link.renewal;
    link.deferred = false;
    link.renewal = link.photo = link.binding = link.expiredAt = link.serverExpiry = undefined;
    link.renewing?.abort();
    link.renewing = undefined;
    if (token && link.login && Date.now() < link.deadline)
      void sendRenewal(link.login.origin,token,{close:true}).catch(()=>{});
  }
  const states = new Map<Site, State>();
  function notify(site: Site, state: State, purpose: Purpose, reason?: ConnectionEnd) {
    states.set(site, state);
    for (const listener of listeners) listener(site, state, purpose, reason);
  }
  function live(site: Site) {
    const link = links.get(site);
    if (link?.login && Date.now() < link.deadline) return link;
  }
  function disconnect(site: Site, reason: ConnectionEnd = "withdrawn") {
    const link = links.get(site);
    link?.stop(!link.login && reason === "withdrawn" ? "cancelled" : reason);
  }
  function reset() {
    for (const site of links.keys()) disconnect(site);
    states.clear();
  }
  // Keep the verified login for the case report and separately consented STATUS.
  // Drop pending handshakes and all capability tokens issued for lookup or comparison.
  function changeSettings() {
    for (const [site, link] of links) {
      if (!live(site)) disconnect(site);
      else { clearPhoto(link); link.view = undefined; }
    }
  }
  host.addEventListener("pagehide", reset);

  function open(site: Site, purpose: Purpose, photo = false, reserve?: (send: () => void) => boolean, owner?: Owner) {
    if (decidingWithdrawal() || !validSite(site) || (purpose !== "lookup" && (purpose !== "login" || photo))) return;
    disconnect(site, "changed");
    const origin = siteOrigin(site);
    const id = crypto.randomUUID();
    let target: Window | null;
    try { target = host.open(origin + "/#connect", "_blank"); } catch { target = null; }
    if (!target || target.closed) return notify(site, "blocked", purpose);
    const link: Link = { target, deadline: Date.now() + 60_000, stop };
    links.set(site, link);
    const stopWaiting = onPendingConnection(() => { if (!link.login) stop("cancelled"); });
    let port: MessagePort | undefined;
    let renewableNonce: string | undefined;
    let deferredNonce: string | undefined;
    link.schedule = checkLifetime;
    function dispatch(send: () => void) {
      let sent = false;
      const once = () => {
        if (sent || !valid() || link.login) return;
        sent = true;
        send();
      };
      try {
        if (reserve) { if (!reserve(once)) stop(); }
        else once();
      } catch { stop(); }
    }
    let timer = setTimeout(checkLifetime, 300);
    function checkLifetime() {
      clearTimeout(timer);
      if (!valid()) return stop();
      const now = Date.now();
      if (link.photo && link.photo.expiresAt <= now) {
        link.expiredAt = link.photo.expiresAt;
        link.photo = undefined;
        changed(site);
        if (!valid()) return;
      }
      // Poll the popup only while waiting. Confirmed grants have absolute
      // deadlines and are also checked synchronously on every access.
      const next = Math.min(link.deadline, link.photo?.expiresAt ?? Infinity);
      timer = setTimeout(checkLifetime, link.login ? Math.max(1, next - now) : 300);
    }
    function valid() {
      return links.get(site) === link && (!!link.login || !link.target.closed) && Date.now() < link.deadline;
    }
    let awaiting: { attempt: string; check: () => void; clear: () => void } | undefined;
    function observeReturn(attempt: string) {
      if (awaiting?.attempt === attempt) { awaiting.check(); return; }
      awaiting?.clear();
      const doc = host.document;
      const timeout = setTimeout(clear, 1600);
      function clear() {
        clearTimeout(timeout);
        host.removeEventListener("focus", check);
        doc.removeEventListener?.("visibilitychange", check);
        if (awaiting?.attempt === attempt) awaiting = undefined;
      }
      function check() {
        if (awaiting?.attempt !== attempt || live(site) !== link || link.target.closed) return clear();
        if (doc.visibilityState !== "visible" || !doc.hasFocus()) return;
        clear();
        try { link.target.postMessage({type:"demo-focused", id, attempt, focused:true}, origin); } catch { /* Manual return. */ }
      }
      awaiting = {attempt,check,clear};
      host.addEventListener("focus", check);
      doc.addEventListener?.("visibilitychange", check);
      check();
      if (awaiting?.attempt === attempt) {
        try { link.target.postMessage({type:"demo-focused", id, attempt, focused:false}, origin); } catch { clear(); }
      }
    }
    function stop(reason: ConnectionEnd = "cancelled") {
      if (links.get(site) !== link) return;
      stopWaiting();
      awaiting?.clear();
      links.delete(site);
      clearTimeout(timer);
      host.removeEventListener("message", greeting);
      if (link.login && !link.target.closed) {
        try { link.target.postMessage({ type: "demo-disconnect", id }, origin); } catch { /* already gone */ }
      }
      port?.postMessage("close");
      port?.close();
      if (link.login && Date.now() >= link.deadline && reason !== "withdrawn") reason = "expired";
      clearPhoto(link);
      link.reports?.revoke();
      link.reports = undefined;
      link.login = link.view = link.photo = undefined;
      notify(site, "ended", purpose, reason);
    }
    function greeting(event: MessageEvent) {
      if (event.origin !== origin || event.source !== link.target) return;
      const x = event.data;
      if (link.login) {
        if (event.ports.length || x?.id !== id) return;
        if (x.type === "demo-ended" && exact(x, ["type", "id"])) return stop("changed");
        if (x.type === "demo-return" && exact(x, ["type","id","attempt"]) &&
            typeof x.attempt === "string" && /^[a-f0-9-]{36}$/.test(x.attempt) &&
            live(site) === link && !link.target.closed) observeReturn(x.attempt);
        return;
      }
      if (photo && !port && !event.ports.length &&
          (x?.type === "demo-renewable" || x?.type === "demo-deferred-photo") && x.site === site &&
          exact(x,["type","site","nonce","epoch"]) && typeof x.nonce === "string") {
        if (x.type==="demo-deferred-photo") deferredNonce = x.nonce;
        else renewableNonce = x.nonce;
        return;
      }
      if (x?.type !== "demo-ready") return;
      if (!valid() || port || event.ports.length || !exact(x, ["type", "site", "nonce", "epoch"]) ||
          x.site !== site || !positive(x.epoch) || typeof x.nonce !== "string" ||
          !/^[a-f0-9-]{36}$/.test(x.nonce)) return stop();
      const { nonce, epoch } = x;
      const defer = photo && renewableNonce===nonce && deferredNonce===nonce;
      const { port1, port2 } = new MessageChannel();
      port = port1;
      link.deadline = Date.now() + 12_000;
      const lost = () => { if (!link.login) stop(); };
      port.onmessageerror = lost;
      port.addEventListener("close", lost);
      let photoOwner: { account: string; space: number; session: string } | undefined;
      function identity(data: Record<string, unknown>) {
        if ((data.account !== "U1" && data.account !== "U2") || !positive(data.space) ||
            typeof data.session !== "string" || !/^[A-Za-z0-9_-]{1,128}\.[1-9]\d*$/.test(data.session) ||
            !data.session.endsWith("." + epoch)) return;
        if (owner && (owner.space !== data.space || owner.account !== data.account)) return;
        return { account: data.account, space: data.space, session: data.session };
      }
      port.onmessage = ({ data, ports }) => {
        if (link.login || links.get(site) !== link) return;
        if (decidingWithdrawal() || !valid() || ports.length) return stop();
        if (photo && !photoOwner && exact(data, ["type", "id", "account", "space", "session"]) &&
            data.type === "demo-photo-ready" && data.id === id) {
          photoOwner = identity(data);
          if (!photoOwner) return stop("mismatch");
          return dispatch(() => port1.postMessage({ type: "demo-photo", id,
            ...(renewableNonce === nonce && {renew:true}), ...(defer && {defer:true}) }));
        }
        const paired = purpose==="lookup" && typeof data?.reportLink==="string" && /^case_[A-Za-z0-9_-]{43}$/.test(data.reportLink);
        const renew = photo && renewableNonce === nonce && typeof data?.renewal === "string" &&
          /^renew_[A-Za-z0-9_-]{43}$/.test(data.renewal);
        if (photo !== !!photoOwner ||
            !exact(data, ["type", "id", "site", "nonce", "epoch", "purpose", "account", "session", "space", "view", "photo", ...(paired ? ["reportLink"] : []), ...(renew ? ["renewal"] : [])]) ||
            data.type !== "demo-connected" || data.id !== id || data.site !== site || data.purpose !== purpose ||
            data.nonce !== nonce || data.epoch !== epoch) return stop();
        const viewer = identity(data);
        if (!viewer || (photoOwner && (viewer.space !== photoOwner.space || viewer.account !== photoOwner.account ||
            viewer.session !== photoOwner.session))) return stop("mismatch");
        if (purpose === "lookup") {
          const view = permit(data.view, "view");
          if (!view) return stop();
          link.view = Object.freeze({ site, origin, view: view.token, expiresAt: view.expiresAt });
        } else if (data.view !== null) return stop();
        if (photo) {
          if (defer) {
            if (!renew || !exact(data.photo,["deferred","expiresAt"]) || data.photo.deferred!==true ||
                !link.view || data.photo.expiresAt!==link.view.expiresAt) return stop();
            link.deferred = true;
          } else {
            const value = permit(data.photo, "scope");
            if (!value) return stop();
            link.photo = { scope: value.token, expiresAt: value.expiresAt };
          }
          if (renew && typeof data.renewal === "string") link.renewal = data.renewal;
        } else if (data.photo !== null) return stop();
        link.deadline = link.view?.expiresAt ?? (Date.now() + 300_000);
        stopWaiting();
        link.login = Object.freeze({ tab, site, origin, ...viewer, expires: link.deadline });
        if (paired && typeof data.reportLink==="string") {
          link.reports=casePeer(link.login,data.reportLink,()=>live(site)===link,()=>stop("expired"));
        }
        checkLifetime();
        if (!link.login) return;
        // A synchronous consumer may reject the case binding. Only acknowledge a
        // still-current grant. No capability or heartbeat travels over this port again.
        notify(site, "connected", purpose);
        if (live(site) !== link) return stop();
        port1.postMessage({ type: "demo-accepted", id });
        port1.onmessage = port1.onmessageerror = null;
        port1.removeEventListener("close", lost);
        port1.close();
        port = undefined;
      };
      dispatch(() => link.target.postMessage({ type: "demo-connect", id, site, nonce, epoch, purpose, photo },
        origin, [port2]));
    }
    host.addEventListener("message", greeting);
    notify(site, "waiting", purpose);
  }

  function bindPhoto(site: Site, grant: string, signal: AbortSignal) {
    const link = live(site);
    if (!link || (!link.photo && !link.deferred) || link.binding || signal.aborted || !grant) return;
    if (link.photo) link.photo.grant = grant;
    const binding = link.binding = {grant,signal};
    signal.addEventListener("abort", () => {
      if (link.binding === binding) clearPhoto(link);
    }, { once: true });
  }
  function photoScope(site: Site): PhotoScope | undefined {
    const link = live(site);
    const photo = link?.photo;
    if (!link?.login || !photo?.grant || photo.expiresAt <= Date.now()) return;
    const { space, session, origin } = link.login;
    return { ...photo, site, origin, space, session, grant: photo.grant };
  }
  function rejectPhoto(site:Site) {
    const link = live(site);
    if (!link?.photo?.grant || !link.binding || link.binding.signal.aborted || link.renewing) return;
    // The site's ticket endpoint can observe expiry before the local clock.
    // Retain the one-use deadline, never the rejected scope or any ticket.
    link.expiredAt = link.serverExpiry ?? link.photo.expiresAt;
    link.photo = undefined;
    link.schedule?.();
    changed(site);
  }
  function photoState(site:Site): "deferred"|"starting"|"expired"|"active"|"renewing"|"unavailable" {
    const link = live(site);
    if (!link?.binding || link.binding.signal.aborted || !link.view) return "unavailable";
    if (link.renewing) return link.deferred ? "starting" : "renewing";
    if (link.deferred) return "deferred";
    if (link.expiredAt || (link.photo && link.photo.expiresAt <= Date.now())) return "expired";
    return link.photo ? "active" : "unavailable";
  }
  function canRenewPhoto(site:Site) {
    // A pending withdrawal blocks dispatch below. It does not revoke the
    // pair, so a check interrupted by expiry can still wait for a decision.
    return photoState(site) === "expired" && !!live(site)?.renewal;
  }
  async function requestPhoto(site:Site, start:boolean, signal?:AbortSignal) {
    const link = live(site);
    if ((start ? photoState(site)!=="deferred" : !canRenewPhoto(site)) ||
        !link?.login || !link.renewal || !link.binding || signal?.aborted || decidingWithdrawal()) return false;
    const previousExpiry = start ? 0 : link.serverExpiry ?? link.expiredAt ?? link.photo?.expiresAt;
    if (previousExpiry===undefined || (!start && !previousExpiry)) return false;
    const binding = link.binding, token = link.renewal, origin = link.login.origin;
    const pending = link.renewing = new AbortController();
    const until = AbortSignal.any([pending.signal,binding.signal,AbortSignal.timeout(5000),...(signal ? [signal] : [])]);
    let denied = false, sent = false;
    changed(site);
    try {
      if (until.aborted || decidingWithdrawal()) return false;
      const localLimit = Date.now() + photoLifetime;
      sent = true;
      const response = await sendRenewal(origin, token, start ? {start:true,consented:true} : {previousExpiry,consented:true}, until);
      // A 409 means the site still considers the old scope active. It must
      // not extend local access or consume the user's next renewal option.
      denied = response.status === 401 || response.status === 403;
      if (response.status !== 200 || response.redirected || response.url !== origin + "/compare/renew" ||
          response.headers.get("cache-control") !== "no-store" ||
          response.headers.get("content-type")?.split(";")[0] !== "application/json") {
        void response.body?.cancel().catch(()=>{});
        return false;
      }
      const value = permit(await response.json(),"scope");
      if (!value || value.expiresAt > link.deadline || value.expiresAt <= previousExpiry ||
          until.aborted || decidingWithdrawal() || live(site)!==link || link.binding!==binding ||
          link.renewing!==pending || link.renewal!==token) return false;
      // A slow device clock must not reject a valid grant. Never extend local
      // use past 15 minutes; the server's exact deadline identifies the next request.
      link.serverExpiry = value.expiresAt;
      link.deferred = false;
      link.photo = {scope:value.token, expiresAt:Math.min(localLimit,value.expiresAt), grant:binding.grant};
      link.expiredAt = undefined;
      link.schedule?.();
      return true;
    } catch { return false; }
    finally {
      if (link.renewing === pending) {
        link.renewing = undefined;
        // A transient failure leaves only the expired grant. Another explicit
        // approval uses the same one-use server deadline, never an automatic retry.
        // Never replay a first activation with an unknown outcome. Its
        // matching scope, if issued, is retired with this exact pair.
        if (denied || (sent && start && link.deferred)) clearPhoto(link);
        changed(site);
      }
    }
  }
  return { open, disconnect, reset, changeSettings, bindPhoto, photoScope,
    photoState, canRenewPhoto, rejectPhoto,
    startPhoto:(site:Site, signal:AbortSignal)=>requestPhoto(site,true,signal),
    renewPhoto:(site:Site, signal?:AbortSignal)=>requestPhoto(site,false,signal),
    onPhotoChange(listener:(site:Site)=>void) { photoListeners.add(listener); return ()=>{photoListeners.delete(listener);}; },
    sessions: { get: (site: Site) => live(site)?.login, has: (site: Site) => !!live(site) },
    siteWindow(site: Site) {
      const target = live(site)?.target;
      return target && !target.closed ? target : null;
    },
    reportPeer: (site: Site) => live(site)?.reports,
    demoView: (site: Site) => live(site)?.view,
    state: (site: Site) => states.get(site),
    subscribe(listener: Listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}
