import { randomBytes } from "node:crypto";
import { exact, type Site } from "../common.ts";
import type { Library, Session } from "../fixtures/catalog.ts";
import { digest, type Resolve } from "./manifest.ts";
import {
  allowedImage, detailUnavailable, photoLifetime, scopePattern, ticketLifetime, ticketPattern, validTicketRequest, type ComparisonAction, type Quality, type TicketRequest,
} from "./contracts.ts";

type Scope = { session: Session; epoch: number; expires: number };
type Ticket = TicketRequest & { owner: string; site: Site; media: string; asset: string; expires: number };
type Usage = { at: number; step: "attempt" | "issue" | "send"; quality?: Quality; length: number };
const hour = 3_600_000;
const max = {
  // Issuing a ticket and redeeming it each consume one attempt.
  attempts: 1200, issued: 600, sent: 600, bytes: 64 * 1024 * 1024,
  // Small faces may need a second image. Keep a bounded subset of the
  // 600 pairs and 64 MiB for those separately ticketed checks.
  detailIssued: 48, detailSent: 40, detailBytes: 8 * 1024 * 1024,
};
const error = <T extends number>(status: T) => ({ status } as const);

/** Owned by a single local site's space. Never serialize sessions or scope values.
 * The transient maps start empty on a local server restart. A restarted site
 * cannot consume any old ticket. B10 supplies the persistent space boundary. */
export function comparisonAuthority(db: Library, resolve: Resolve) {
  const scopes = new Map<string, Scope>();
  const tickets = new Map<string, Ticket>();
  const usage: Usage[] = [];

  function cleanup() {
    const now = Date.now();
    for (const [id, s] of scopes) if (s.epoch !== s.session.epoch || s.expires <= now) scopes.delete(id);
    for (const [id, t] of tickets) if (t.expires <= now || !scopes.has(t.owner)) tickets.delete(id);
    while (usage.length && usage[0].at <= now - hour) usage.shift();
    return now;
  }

  function authorize(session: Session, customScope?: string, until=Infinity) {
    const now = cleanup();
    if (scopes.size >= 128) return;
    const scope = customScope ?? ("cmp_" + randomBytes(32).toString("base64url"));
    if (!scopePattern.test(scope) || scopes.has(digest(scope))) return;
    const expiresAt = Math.min(now + photoLifetime,until);
    if (!(expiresAt>now)) return;
    scopes.set(digest(scope), { session, epoch: session.epoch, expires: expiresAt });
    return { scope, expiresAt };
  }

  function charge(step: Usage["step"], quality?: Quality, length = 0) {
    const events = usage.filter(u => u.step === step);
    if (events.length >= (step === "attempt" ? max.attempts : step === "issue" ? max.issued : max.sent)) return 429;
    if (events.reduce((sum, e) => sum + e.length, length) > max.bytes) return 429;
    if (quality === "DETAIL") {
      const detail = events.filter(u => u.quality === quality);
      if (detail.length >= (step === "issue" ? max.detailIssued : max.detailSent) ||
          detail.reduce((sum, e) => sum + e.length, length) > max.detailBytes) return detailUnavailable;
    }
    usage.push({ at: Date.now(), step, quality, length });
    return 0;
  }

  // Calculate the earliest retry from this space's rolling window. The
  // browser still needs an explicit resume and a fresh server-side check.
  function throttled(step: Usage["step"], length = 0) {
    const rows = usage.filter(u => u.step === step);
    const cap = step === "attempt" ? max.attempts : step === "issue" ? max.issued : max.sent;
    let bytes = rows.reduce((sum, e) => sum + e.length, length);
    for (let i = 0; i < rows.length; i++) {
      bytes -= rows[i].length;
      if (rows.length - i - 1 < cap && bytes <= max.bytes) {
        const seconds = Math.ceil((rows[i].at + hour - Date.now()) / 1000);
        return { status: 429, retryAfter: Math.max(0, seconds) } as const;
      }
    }
    return error(429);
  }

  function current(t: Ticket) {
    if (db.site !== t.site || t.purpose !== "COMPARE" || !scopes.has(t.owner) || t.expires <= Date.now()) return;
    const row = db.find(t);
    if (!row || row.version !== t.version || row.fixture !== t.media) return;
    const asset = resolve(t.media, t.quality);
    if (asset?.id === t.asset) return asset;
  }

  async function request(path: ComparisonAction, raw: string, data: unknown) {
    const now = cleanup();
    if (!scopePattern.test(raw)) return error(403);
    const owner = digest(raw);
    const scope = scopes.get(owner);
    if (!scope) return error(403);
    if (charge("attempt")) return throttled("attempt");
    if (path === "ticket" || path === "fetch") {
      if (!validTicketRequest(db.site, data)) return error(400);
      const row = db.find(data);
      if (!row || row.version !== data.version || !row.fixture) return error(409);
      const asset = resolve(row.fixture, data.quality);
      if (!asset) return error(404);
      const denied = charge("issue", data.quality);
      if (denied === 429) return throttled("issue");
      if (denied) return error(denied);
      const expiresAt = Math.min(now + ticketLifetime, scope.expires);
      const grant: Ticket = { ...data, owner, media: row.fixture, site: db.site, asset: asset.id, expires: expiresAt };
      if (path === "fetch") {
        // Redeem immediately under the same lock and quotas. This ticket
        // never leaves the call or becomes available for a second use.
        if (charge("attempt")) return throttled("attempt");
        return consume(grant);
      }
      const ticket = "img_" + randomBytes(32).toString("base64url");
      tickets.set(digest(ticket), grant);
      return { status: 200, value: { ticket, expiresAt } } as const;
    }
    if (path !== "image" || !exact(data, ["ticket"]) || typeof data.ticket !== "string" ||
        !ticketPattern.test(data.ticket)) return error(400);
    const id = digest(data.ticket);
    const t = tickets.get(id);
    if (!t || t.owner !== owner) return error(403);
    // No await between validation, consumption and charging the fixed size.
    tickets.delete(id);
    return consume(t);
  }

  async function consume(t: Ticket) {
    const asset = current(t);
    if (!asset) return error(409);
    const denied = charge("send", t.quality, asset.length);
    if (denied === 429) return throttled("send", asset.length);
    if (denied) return error(denied);
    let bytes: Uint8Array;
    try { bytes = await asset.load(); } catch { return error(404); }
    cleanup();
    if (!current(t) || bytes.byteLength !== asset.length || !allowedImage(bytes, t.quality) || digest(bytes) !== asset.id) {
      bytes.fill(0);
      return error(409);
    }
    return { status: 200, bytes } as const;
  }

  function close() {
    scopes.clear();
    tickets.clear();
    usage.length = 0;
  }
  // Throttling survives restarts. Scopes, tickets and image data never do.
  function snapshot() {
    cleanup();
    return usage.map(row => ({ ...row }));
  }
  function restore(data: unknown) {
    if (!Array.isArray(data)) throw Error("Invalid usage ledger");
    close();
    for (const row of data) {
      if (!Number.isSafeInteger(row?.at) || !Number.isSafeInteger(row.length) || row.length < 0 ||
          !["attempt", "issue", "send"].includes(row.step)) throw Error("Invalid usage record");
      usage.push({ at: row.at, step: row.step, quality: row.quality, length: row.length });
    }
    cleanup();
  }
  return { authorize, request, close, snapshot, restore };
}
