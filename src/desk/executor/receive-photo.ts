import { exact, positive, serviceAt, validId, type Site } from "../../platform/common.ts";
import { allowedImage, detailUnavailable, imageCap, scopePattern, ticketLifetime, ticketPattern, type Quality } from "../../platform/compare/contracts.ts";
import { checkBeforeSend } from "../../runtime/read/read-check.ts";
import { filterLookupRequest } from "../profile-filter/filter-lookup-request.ts";
import { discardWork, finding, type PhotoInput, type Ticket, type Verified } from "../investigation/photographs.ts";
import type { Desk, Access, Peer } from "./bound-read.ts";
import { Blocked, type ReadLedger } from "./read-ledger.ts";
import { bounded, PeerError } from "./public-peer.ts";

/** Returned by the site-window connector only after consent. Never part of a peer
 * definition, model context, D10 preview, operational log or persisted tab state. */
export type PhotoScope = {
  site: Site; origin: string; grant: string; space: number; session: string; expiresAt: number; scope: string;
};
export type ScopeReader = (site: Site) => PhotoScope | undefined;
type Source = {
  site: Site; desk: Desk; peer: Peer; ledger: ReadLedger; access: Access; scope: ScopeReader;
  permitted: () => boolean; paused: () => boolean; markers: readonly string[];
  rejected?: (site: Site) => void;
  renewable?: (site: Site) => boolean;
};
const failure = (code: "ERROR" | "HOLD"): Verified => ({ finding: { code, recheck: false }, same: false });

async function readLimited(reply: Response, cap: number, signal: AbortSignal) {
  const reader = reply.body?.getReader();
  if (!reader) throw new PeerError("ERROR");
  const bytes = new Uint8Array(cap);
  let size = 0;
  const cancel = () => { bytes.fill(0); void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      try {
        signal.throwIfAborted();
        if (value.byteLength > cap - size) throw new PeerError("ERROR");
        bytes.set(value, size);
        size += value.length;
      } finally { value.fill(0); }
    }
    signal.throwIfAborted();
    return bytes.slice(0, size);
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

/** The site enforces its own ticket expiry. This device only counts from when it
 * asked, so a slow or fast device clock does not reject or expire a fresh ticket. */
function parsePermission(bytes: Uint8Array, expires: number, asked: number): Ticket {
  let data: unknown;
  try { data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { throw new PeerError("ERROR"); }
  finally { bytes.fill(0); }
  if (!exact(data, ["ticket", "expiresAt"]) || typeof data.ticket !== "string" ||
      !ticketPattern.test(data.ticket) || !positive(data.expiresAt) ||
      data.expiresAt > expires) throw new PeerError("ERROR");
  return { ticket: data.ticket, expiresAt: Math.min(expires, asked + ticketLifetime) };
}

/** The K03 receiver is the only image fetcher. Checkpoints hold at most a
 * short-lived ticket or a distilled finding, never downloaded image bytes. */
export async function receivePhoto(source: Source, task: PhotoInput): Promise<Verified | "PAUSED"> {
  const { site, desk, peer, ledger, access, scope, permitted, paused, markers } = source;
  const { context, grant } = access;
  const { origin, session, space, account, caseId } = context;
  const { row, current, signal, receipt, engine, work } = task;
  const [, network, service, postId] = row.key;
  const { version } = row;
  const copy = receipt.scope.kind === "COPY";
  const compare = copy ? engine.compareCopy : engine.compareFaces;
  if (!compare || caseId !== row.key[0] || site !== network || !serviceAt(site, service) ||
      !validId(postId) || !positive(version) || !grant.purposes.includes("PUBLIC") || !current()) return failure("HOLD");
  const life = AbortSignal.any([signal, access.signal]);
  const original = scope(site);
  // A known expired photo grant leaves the same version pending. Do not
  // carry a ticket, a partial comparison or a DETAIL decision into renewal.
  // A revoked grant or a changed candidate cannot use this path.
  // A sibling's rejected scope can also signal expiry before this clock.
  const renewable = () => source.renewable?.(site) && !scope(site);
  function interrupted() {
    if (!life.aborted && current() && permitted() && renewable()) {
      discardWork(work);
      return "PAUSED" as const;
    }
    return failure("HOLD");
  }
  if (!original) return interrupted();
  if (!scopePattern.test(original.scope) || !positive(original.expiresAt)) return failure("HOLD");
  const token = original.scope;
  const expires = original.expiresAt;
  // The scope can also change while paused by the user or the budget.
  if (work.photoUntil !== undefined && work.photoUntil !== expires) discardWork(work);
  work.photoUntil = expires;
  function ready() {
    const live = scope(site);
    return !signal.aborted && !access.signal.aborted && live?.scope === token && live.site === site &&
      live.origin === origin && live.session === session && live.space === space && live.grant === grant.grant &&
      live.expiresAt === expires && Date.now() < expires && current() && permitted();
  }

  // Transport and protocol failures leave an unknown remote outcome. Keep
  // local comparison errors separate so they do not stop unrelated lookups.
  async function remoteResult<T>(pending: Promise<T>): Promise<T> {
    try { return await pending; }
    catch (error) {
      if (error instanceof Blocked || error instanceof PeerError) throw error;
      throw new PeerError("ERROR");
    }
  }

  async function request(path: "ticket" | "image", data: object, quality: Quality) {
    const url = origin + "/compare/" + path;
    const body = JSON.stringify(data);
    return bounded(life, ledger, async timeout => {
      if (!ready()) throw new PeerError("WITHDRAWN");
      let response!: Promise<Response>;
      const sent = ledger.remote(path === "ticket" ? "photo permission" : "photo", site, peer.delegate, () => {
        if (path === "image") work.permission = undefined;
        // Fetch's no-store mode also bypasses Chrome's CORS preflight cache.
        // Keep the one-use POST and its response no-store at the HTTP layer.
        response = fetch(url, { method: "POST", credentials: "omit", redirect: "error", cache: "default",
          referrerPolicy: "no-referrer", signal: timeout, headers: { "Content-Type": "application/json", "Cache-Control": "no-store",
            "X-Compare-Scope": token }, body });
        ledger.transfer(new TextEncoder().encode(body).length, 0);
      });
      if (!sent) throw new PeerError("WITHDRAWN");
      const reply = await response;
      const expected = path === "ticket" ? "application/json" : "image/jpeg";
      if (reply.url !== url || reply.redirected || reply.type === "opaqueredirect") {
        void reply.body?.cancel().catch(() => {});
        throw new PeerError("ERROR");
      }
      if (reply.status !== 200 || reply.headers.get("content-type")?.split(";")[0].trim() !== expected ||
          reply.headers.get("cache-control") !== "no-store") {
        void reply.body?.cancel().catch(() => {});
        if (quality === "DETAIL" && reply.status === detailUnavailable) return;
        if (reply.status === 429) throw PeerError.limited(reply);
        if (reply.status === 409 && ready()) desk.unavailable(row.candidate, version);
        if (reply.status === 409 || reply.status === 404) throw new PeerError("LOOKUP_FAILED");
        // A refused one-use image ticket does not establish that the
        // underlying permission was revoked. A denied scope request does.
        if ([401, 403, 410].includes(reply.status)) {
          if (Date.now() >= expires || renewable()) throw new PeerError("WITHDRAWN");
          if (path === "ticket" && ready()) source.rejected?.(site);
        }
        if (reply.status === 403) throw new PeerError("SITE_DENIED");
        throw new PeerError("ERROR");
      }
      // The site responded normally, but the tab may no longer be allowed
      // to receive these bytes. This is not an unknown transport outcome.
      if (!ready()) {
        void reply.body?.cancel().catch(() => {});
        throw new PeerError("WITHDRAWN");
      }
      const bytes = await readLimited(reply, path === "ticket" ? 1024 : imageCap[quality], timeout);
      ledger.transfer(0, bytes.length);
      if (!ready()) {
        bytes.fill(0);
        throw new PeerError("WITHDRAWN");
      }
      if (path === "image" && !allowedImage(bytes, quality)) {
        bytes.fill(0);
        throw new PeerError("ERROR");
      }
      return bytes;
    }, false);
  }

  try {
    if (!ready()) return interrupted();
    if (paused()) return "PAUSED";
    await remoteResult(peer.connect());
    const args = { service, postId };
    const checked = filterLookupRequest({ network: site, permitted: context.site, action: "get_post_public",
      fields: ["service", "postId"], args, privateMarkers: markers, freeText: false }, { port: { send() {} } });
    if ("state" in checked || !peer.accepts("get_post_public", args)) return failure("HOLD");
    while (!work.completed) {
      const { quality } = work;
      if (!ready()) return interrupted();
      if (paused()) return "PAUSED";
      if (!work.permission) {
        const asked = Date.now();
        const bytes = await remoteResult(request("ticket", { service, postId, version, purpose: "COMPARE", quality }, quality));
        if (!bytes) return failure("HOLD");
        const permission = parsePermission(bytes, expires, asked);
        if (!ready()) return interrupted();
        work.permission = permission;
      }
      if (paused()) return "PAUSED";
      if (work.permission.expiresAt <= Date.now()) {
        work.permission = undefined;
        if (work.expired) return failure("HOLD");
        work.expired = true;
        continue;
      }
      const bytes = await remoteResult(request("image", { ticket: work.permission.ticket }, quality));
      if (!bytes) return failure("HOLD");
      const clear = () => bytes.fill(0);
      life.addEventListener("abort", clear, { once: true });
      try {
        if (!ready()) return interrupted();
        ledger.internal("local");
        const outcome = await bounded(life, ledger, async timeout => {
          const same = copy && !!engine.identical && await engine.identical(bytes, structuredClone(receipt), timeout) === true;
          timeout.throwIfAborted();
          if (!ready()) throw new PeerError("WITHDRAWN");
          const raw = await compare(bytes, structuredClone(receipt), timeout, quality);
          timeout.throwIfAborted();
          const decision = finding(receipt, raw);
          return { decision, same, retry: raw.retry };
        }); // A local timeout can resume. The spent ticket and bytes cannot.
        if (!ready()) return interrupted();
        if (!copy && (outcome.retry === "SMALL_FACE" || outcome.retry === "LOW_QUALITY") &&
            outcome.decision.code !== "ERROR") {
          if (quality === "SMALL" && (outcome.decision.code !== "MATCH" || outcome.decision.recheck)) {
            // A larger frame can resolve image quality, but cannot certify
            // that every face under review was found again.
            work.pendingReview = outcome.decision.recheck || outcome.decision.code === "HOLD";
            work.quality = "DETAIL";
            continue;
          }
          // No third request. Keep a confirmed clue but never count this
          // check as a conclusive negative while quality is unresolved.
          if (outcome.decision.code !== "MATCH") return {
            finding: { code:"HOLD", recheck:false, review:outcome.decision.review ?? "QUALITY" }, same:false,
          };
          outcome.decision.recheck = true;
        }
        if (work.pendingReview) outcome.decision.recheck = true;
        if (outcome.decision.code === "HOLD" || outcome.decision.code === "ERROR") {
          return { finding: outcome.decision, same: false };
        }
        work.completed = { finding: outcome.decision, same: outcome.same };
      } finally {
        clear();
        life.removeEventListener("abort", clear);
      }
    }
    // Re-read the exact current public post after the local work. No made-up
    // version and no write grant. This is a separate, metered R08 request.
    if (paused() && ready()) return "PAUSED";
    ledger.preview("verify post", site, peer.delegate);
    if (!ready()) return interrupted();
    if (!checkBeforeSend({ caseId, account, session, site, ready: true, active: grant.active, bound: current(),
      action: "get_post_public", args, remaining: ledger.tab.quota.remaining, restored: ledger.budget().restored,
      discovery: true, execute: true, manifest: true, grantRecord: grant })) return failure("HOLD");
    let confirm!: ReturnType<Peer["call"]>;
    if (!ledger.remote("verify post", site, peer.delegate, () => { confirm = peer.call("get_post_public", args); })) {
      return failure("HOLD");
    }
    const publication = await remoteResult(confirm);
    if (!ready()) return interrupted();
    const confirmed = desk.confirmPublication(row, publication);
    if (confirmed === "UNKNOWN") throw new PeerError("ERROR");
    if (!confirmed) return failure("HOLD");
    if (!ready()) return interrupted();
    return work.completed;
  } catch (error) {
    if (error instanceof PeerError && error.code === "MODEL_CHANGE") throw error;
    if (error instanceof PeerError && error.code === "WITHDRAWN") return paused() && ready() ? "PAUSED" : interrupted();
    if (error instanceof Blocked && ledger.extension(error.reason.limit)) return ready() ? "PAUSED" : interrupted();
    if (!life.aborted && error instanceof PeerError &&
        (error.code === "RATE_LIMIT" || error.code === "SITE_DENIED" || error.code === "ERROR")) throw error;
    return failure(life.aborted ? "HOLD" : "ERROR");
  }
}
